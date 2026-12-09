import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
  COLLECTION_STORAGE_MUTATION_SOURCE,
  createCollectionStorageMutationRequest,
} from '../src/core/messaging/collection-storage-mutations';
import {
  installLocalCollectionStorageMutationExecutor,
  runCollectionStorageMutation,
} from '../src/core/storage/collection-storage-client';

// Chrome's callback-only onMessage contract does not await listener Promises.
// https://developer.chrome.com/docs/extensions/develop/concepts/messaging?hl=en
// Checked 2026-10-25: Promise responses require Chrome148 and gradual rollout.
type Listener = (message: unknown, sender: { id: string }, respond: (value: unknown) => void) => unknown;
const fixture = vi.hoisted(() => {
  const captured = { listener: undefined as Listener | undefined };
  const capturedListener = new Error('Stop unrelated startup after capturing the real dispatcher');
  const data: Record<string, unknown> = {};
  const event = { addListener: vi.fn() };
  return {
    captured,
    capturedListener,
    data,
    browser: {
      runtime: {
        id: 'collection-callback-transport-test',
        onInstalled: event,
        onMessage: {
          addListener: vi.fn((listener: Listener) => {
            captured.listener = listener;
            throw capturedListener;
          }),
        },
        sendMessage: vi.fn(),
      },
      tabs: { onUpdated: event, onRemoved: event, onActivated: event },
      storage: {
        local: {
          get: vi.fn(async (key: string) => ({ [key]: data[key] })),
          set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, values); }),
        },
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: fixture.browser }));

beforeEach(async () => {
  vi.clearAllMocks();
  for (const key of Object.keys(fixture.data)) delete fixture.data[key];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  // WXT's entrypoint helper is build supplied. Keep the actual dispatcher intact.
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(fixture.capturedListener);
  // Background and content are separate realms in production. This test shares
  // modules, so remove the background's local shortcut before testing its client.
  installLocalCollectionStorageMutationExecutor(async () => undefined)();
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('delivers the real collection ACK through callback-only native messaging', async () => {
  const responses = vi.fn();
  let listenerReturn: unknown;
  fixture.browser.runtime.sendMessage.mockImplementation((message: unknown) =>
    new Promise((resolve) => {
      let channelOpen = true;
      let answered = false;
      const returned = fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, (value) => {
        responses(value);
        if (channelOpen && !answered) { answered = true; resolve(value); }
      });
      listenerReturn = returned;
      // Only literal true keeps the callback valid on callback-only engines.
      // Never await the returned Promise: that would invent a native adapter.
      if (returned !== true) {
        channelOpen = false;
        if (!answered) resolve(undefined);
      }
    }),
  );

  const outcome = await runCollectionStorageMutation({ type: 'recent-pages.clear' })
    .then(() => ({ ok: true }), (error: Error) => ({ ok: false, error: error.message }));
  // Prove actual handler/FIFO execution as well as transport-level success.
  await vi.waitFor(() => expect(fixture.browser.storage.local.set).toHaveBeenCalledWith({ recentNetSuitePages: [] }));
  expect(fixture.data.recentNetSuitePages).toEqual([]);
  expect(outcome).toEqual({ ok: true });
  expect(listenerReturn).toBe(true);
  expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1);
  expect(responses).toHaveBeenCalledTimes(1);
  expect(responses).toHaveBeenCalledWith({
    correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId,
    ok: true,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  });
});

it.each([
  { label: 'malformed mutation', senderId: 'collection-callback-transport-test', mutation: { type: 'recent-pages.invalid' }, error: /invalid/i },
  { label: 'foreign sender', senderId: 'foreign-extension', mutation: { type: 'recent-pages.clear' }, error: /not authorized/i },
])('responds once to a recognized $label without storage IO', async ({ senderId, mutation, error }) => {
  const message = { ...createCollectionStorageMutationRequest({ type: 'recent-pages.clear' }), mutation };
  const respond = vi.fn();
  expect(fixture.captured.listener!(message, { id: senderId }, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond).toHaveBeenCalledWith({
    correlationId: message.correlationId,
    error: expect.stringMatching(error),
    ok: false,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  });
  expect(fixture.browser.storage.local.get).not.toHaveBeenCalled();
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('returns the real broker storage failure exactly once without replaying the mutation', async () => {
  fixture.browser.storage.local.set.mockRejectedValueOnce(new Error('Synthetic storage failure'));
  const message = createCollectionStorageMutationRequest({ type: 'recent-pages.clear' });
  const respond = vi.fn();
  expect(fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond).toHaveBeenCalledWith({
    correlationId: message.correlationId,
    error: 'Synthetic storage failure',
    ok: false,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  });
  expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1);
  expect(fixture.data.recentNetSuitePages).toBeUndefined();
});

it('keeps the callback pending until the actual storage write completes', async () => {
  let finishWrite!: () => void;
  const writeFinished = new Promise<void>((resolve) => { finishWrite = resolve; });
  fixture.browser.storage.local.set.mockImplementationOnce(async (values) => {
    await writeFinished;
    Object.assign(fixture.data, values);
  });
  const message = createCollectionStorageMutationRequest({ type: 'recent-pages.clear' });
  const respond = vi.fn();
  expect(fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, respond)).toBe(true);
  await vi.waitFor(() => expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1));
  expect(respond).not.toHaveBeenCalled();
  finishWrite();
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond.mock.calls[0][0]).toMatchObject({ correlationId: message.correlationId, ok: true });
});

it('returns a generic correlated failure when a browser API unexpectedly rejects the handler', async () => {
  const message = createCollectionStorageMutationRequest({ type: 'recent-pages.clear' });
  const respond = vi.fn();
  const runtime = fixture.browser.runtime;
  const runtimeId = runtime.id;
  // Fault injection is confined to the browser API double; the broker is real.
  let idReads = 0;
  Object.defineProperty(runtime, 'id', { configurable: true, get() {
    if (++idReads === 1) return runtimeId; // The dispatcher's unrelated frame check.
    throw new Error('Synthetic private exception detail');
  } });
  try {
    expect(fixture.captured.listener!(message, { id: runtimeId }, respond)).toBe(true);
  } finally {
    Object.defineProperty(runtime, 'id', { configurable: true, writable: true, value: runtimeId });
  }
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond).toHaveBeenCalledWith({
    correlationId: message.correlationId,
    error: 'Collection storage mutation failed.',
    ok: false,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  });
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('does not retry the mutation or callback after a response channel closes', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const respond = vi.fn(() => { throw new Error('Synthetic closed response channel'); });
  const message = createCollectionStorageMutationRequest({ type: 'recent-pages.clear' });
  expect(fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  // Flush the reply continuation so accidental catch-and-respond-twice is visible.
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  expect(respond).toHaveBeenCalledTimes(1);
  expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1);
  expect(fixture.data.recentNetSuitePages).toEqual([]);
  expect(warning).toHaveBeenCalledWith('[background] Collection storage response channel unavailable.');
});

it('declines unknown messages synchronously without owning their response channel', () => {
  const respond = vi.fn();
  expect(fixture.captured.listener!({ source: 'unrelated-source', type: 'unrelated-request' }, { id: fixture.browser.runtime.id }, respond)).toBeUndefined();
  expect(respond).not.toHaveBeenCalled();
  expect(fixture.browser.storage.local.get).not.toHaveBeenCalled();
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('leaves noncollection Promise routing unchanged', async () => {
  const respond = vi.fn();
  const returned = fixture.captured.listener!({ action: 'NSP_RESIZE_POPUP_WINDOW' }, { id: fixture.browser.runtime.id }, respond);
  expect(returned).toBeInstanceOf(Promise);
  await expect(returned).resolves.toEqual({ ok: false, error: 'No tab window ID found.' });
  expect(respond).not.toHaveBeenCalled();
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});
