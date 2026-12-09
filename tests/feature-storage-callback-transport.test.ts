import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
  FEATURE_STORAGE_MUTATION_SOURCE,
  createFeatureStorageMutationRequest,
} from '../src/core/messaging/feature-storage-mutations';
import { installLocalFeatureStorageMutationExecutor, runFeatureStorageMutation } from '../src/core/storage/feature-storage-client';

// Primary contract checked 2026-11-01:
// https://developer.chrome.com/docs/extensions/develop/concepts/messaging#responses
// Promise listener responses require Chrome148 plus rollout availability.
// This exercises the documented callback-only mode, not the installed engine.
type Listener = (message: unknown, sender: { id: string }, respond: (value: unknown) => void) => unknown;
const fixture = vi.hoisted(() => {
  const captured = { listener: undefined as Listener | undefined };
  const stopStartup = Error('Stop unrelated startup after capturing actual registration');
  const data: Record<string, unknown> = {};
  const event = { addListener: vi.fn() };
  return {
    captured, stopStartup, data,
    browser: {
      runtime: { id: 'feature-callback-transport-test', onInstalled: event, sendMessage: vi.fn(),
        onMessage: { addListener: vi.fn((listener: Listener) => { captured.listener = listener; throw stopStartup; }) } },
      tabs: { onUpdated: event, onRemoved: event, onActivated: event },
      storage: { local: {
        get: vi.fn(async (keys?: string | string[]) => Object.fromEntries(
          (typeof keys === 'string' ? [keys] : keys ?? Object.keys(data)).map(key => [key, structuredClone(data[key])]),
        )),
        set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, structuredClone(values)); }),
      } },
    },
  };
});
vi.mock('wxt/browser', () => ({ browser: fixture.browser }));

beforeEach(async () => {
  vi.clearAllMocks();
  fixture.browser.storage.local.get.mockReset().mockImplementation(async keys => Object.fromEntries(
    (typeof keys === 'string' ? [keys] : keys ?? Object.keys(fixture.data)).map(key => [key, structuredClone(fixture.data[key])]),
  ));
  fixture.browser.storage.local.set.mockReset().mockImplementation(async values => { Object.assign(fixture.data, structuredClone(values)); });
  for (const key of Object.keys(fixture.data)) delete fixture.data[key];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(fixture.stopStartup);
  // Production content/background have separate realms. Remove the shortcut
  // installed by background in this single-realm test, forcing real messaging.
  installLocalFeatureStorageMutationExecutor(async () => undefined)();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function connect(supportsPromise: boolean) {
  const responses = vi.fn(), returns: unknown[] = [];
  const finished: Promise<unknown>[] = [];
  fixture.browser.runtime.sendMessage.mockImplementation((message: unknown) => new Promise((resolve, reject) => {
    let open = true, answered = false;
    const returned = fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, response => {
      responses(response);
      if (open && !answered) { answered = true; resolve(response); }
    });
    returns.push(returned);
    if (returned instanceof Promise) {
      // Drain for cleanup only. Callback-only mode never uses this as a reply.
      finished.push(returned.then(() => undefined, () => undefined));
      if (supportsPromise) { returned.then(resolve, reject); return; }
    }
    if (returned !== true) { open = false; if (!answered) resolve(undefined); }
  }));
  return { responses, returns, finished };
}

it('acknowledges feature.migrate exactly once through the registered callback-only dispatcher', async () => {
  const wire = connect(false);
  const outcome = await runFeatureStorageMutation({ type: 'feature.migrate' })
    .then(() => ({ ok: true }), (error: Error) => ({ ok: false, error: error.message }));
  await Promise.all(wire.finished);
  // Empty synthetic storage is not a fabricated preference configuration.
  // Prove the actual executor read it, independently of transport assertions.
  expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1);
  expect(fixture.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  expect(fixture.browser.runtime.sendMessage.mock.calls[0][0].mutation).toEqual({ type: 'feature.migrate' });
  expect(outcome).toEqual({ ok: true });
  expect(wire.returns).toEqual([true]);
  expect(wire.responses).toHaveBeenCalledTimes(1);
  expect(wire.responses).toHaveBeenCalledWith({
    correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId,
    ok: true, schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION, source: FEATURE_STORAGE_MUTATION_SOURCE,
  });
});

it('control: the same real registration acknowledges migration when Promise replies are supported', async () => {
  const wire = connect(true);
  await expect(runFeatureStorageMutation({ type: 'feature.migrate' })).resolves.toBeUndefined();
  await Promise.all(wire.finished);
  expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1);
  expect(fixture.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  const returned = wire.returns[0];
  // The control also accepts a callback-compatible implementation, if repaired.
  if (returned instanceof Promise) {
    expect(await returned).toEqual({
      correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId,
      ok: true, schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION, source: FEATURE_STORAGE_MUTATION_SOURCE,
    });
  } else expect(wire.responses).toHaveBeenCalledTimes(1);
});

it.each([
  { label: 'foreign sender', sender: 'foreign-extension', mutation: { type: 'feature.migrate' }, error: /not authorized/i },
  { label: 'malformed mutation', sender: 'feature-callback-transport-test', mutation: { type: 'feature.unknown' }, error: /invalid/i },
])('rejects a recognized $label once without storage IO', async ({ sender, mutation, error }) => {
  const request = { ...createFeatureStorageMutationRequest({ type: 'feature.migrate' }), mutation };
  const response = vi.fn();
  expect(fixture.captured.listener!(request, { id: sender }, response)).toBe(true);
  await vi.waitFor(() => expect(response).toHaveBeenCalledTimes(1));
  expect(response).toHaveBeenCalledWith({
    correlationId: request.correlationId, ok: false, error: expect.stringMatching(error),
    schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION, source: FEATURE_STORAGE_MUTATION_SOURCE,
  });
  expect(fixture.browser.storage.local.get).not.toHaveBeenCalled();
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('delivers the real executor rejection once without retrying the mutation', async () => {
  fixture.browser.storage.local.get.mockRejectedValueOnce(Error('fixture read unavailable'));
  const wire = connect(false);
  await expect(runFeatureStorageMutation({ type: 'feature.migrate' })).rejects.toThrow('fixture read unavailable');
  expect(fixture.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1);
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  expect(wire.responses).toHaveBeenCalledTimes(1);
  expect(wire.responses).toHaveBeenCalledWith(expect.objectContaining({ ok: false,
    correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId }));
});

it('does not replay or send a second reply when the actual response channel throws', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const response = vi.fn(() => { throw Error('fixture channel closed'); });
  const request = createFeatureStorageMutationRequest({ type: 'feature.migrate' });
  expect(fixture.captured.listener!(request, { id: fixture.browser.runtime.id }, response)).toBe(true);
  await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
  expect(response).toHaveBeenCalledTimes(1);
  expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledWith('[background] Feature storage response channel unavailable.');
});

it('keeps a timed-out migration unknown while its real queued read finishes once later', async () => {
  vi.useFakeTimers();
  let release!: (value: Record<string, unknown>) => void;
  fixture.browser.storage.local.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  const wire = connect(false);
  const pending = runFeatureStorageMutation({ type: 'feature.migrate' });
  const rejected = expect(pending).rejects.toThrow('Feature storage mutation timed out.');
  await vi.waitFor(() => expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1));
  await vi.advanceTimersByTimeAsync(10_000);
  await rejected;
  expect(wire.responses).not.toHaveBeenCalled();
  expect(fixture.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  release({});
  await vi.waitFor(() => expect(wire.responses).toHaveBeenCalledTimes(1));
  expect(fixture.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  expect(fixture.browser.storage.local.get).toHaveBeenCalledTimes(1);
  expect(wire.responses).toHaveBeenCalledWith(expect.objectContaining({ ok: true,
    correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId }));
});
