import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
  AUDIT_STORAGE_MUTATION_SOURCE,
  createAuditStorageMutationRequest,
} from '../src/core/messaging/audit-storage-mutations';
import { installLocalAuditStorageMutationExecutor, runAuditStorageMutation } from '../src/core/storage/audit-storage-client';
import { beginHighRiskAction, completeHighRiskAction, HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';

type Listener = (message: unknown, sender: { id: string }, respond: (value: unknown) => void) => unknown;
const fixture = vi.hoisted(() => {
  const captured = { listener: undefined as Listener | undefined };
  const stopStartup = new Error('Stop unrelated startup after capturing the real dispatcher');
  const data: Record<string, unknown> = {};
  const event = { addListener: vi.fn() };
  return {
    captured, stopStartup, data,
    browser: {
      runtime: { id: 'audit-callback-transport-test', onInstalled: event, sendMessage: vi.fn(),
        onMessage: { addListener: vi.fn((listener: Listener) => { captured.listener = listener; throw stopStartup; }) } },
      tabs: { onUpdated: event, onRemoved: event, onActivated: event },
      storage: { local: {
        get: vi.fn(async (key: string) => ({ [key]: structuredClone(data[key]) })),
        set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(data, structuredClone(values)); }),
      } },
    },
  };
});
vi.mock('wxt/browser', () => ({ browser: fixture.browser }));

beforeEach(async () => {
  vi.clearAllMocks(); fixture.browser.storage.local.set.mockReset();
  fixture.browser.storage.local.set.mockImplementation(async values => { Object.assign(fixture.data, structuredClone(values)); });
  for (const key of Object.keys(fixture.data)) delete fixture.data[key];
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(fixture.stopStartup);
  // Actual background/content modules share a realm in this harness. Remove
  // background's local executor so the actual client must cross messaging.
  installLocalAuditStorageMutationExecutor(async () => undefined)();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function connectCallbackOnly() {
  const responses = vi.fn(), returns: unknown[] = [];
  fixture.browser.runtime.sendMessage.mockImplementation((message: unknown) => new Promise(resolve => {
    let channelOpen = true, answered = false;
    const returned = fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, response => {
      responses(response);
      if (channelOpen && !answered) { answered = true; resolve(response); }
    });
    returns.push(returned);
    // Native callback-only contract: do NOT await a returned Promise or invent
    // an adapter for it. Only literal true retains asynchronous sendResponse.
    if (returned !== true) { channelOpen = false; if (!answered) resolve(undefined); }
  }));
  return { responses, returns };
}

it('acknowledges the real durable Summary intent exactly once through callback-only messaging', async () => {
  const wire = connectCallbackOnly();
  const outcome = await beginHighRiskAction({
    featureId: 'saved-search-summary-mass-setter', actionId: 'apply-visible-summary-controller', operation: 'savedSearchSummaryApply',
    riskLevel: 'write', pageUrl: 'https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F',
    targetUrl: 'https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F', target: 'visible-summary-rows:18',
    safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
      payload: { hash: `sha256:${'a'.repeat(64)}`, marker: 'summary-controller:group' } },
  }).then(intent => ({ ok: true as const, intent }), (error: Error) => ({ ok: false as const, error: error.message }));
  await vi.waitFor(() => expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1));
  const entries = fixture.data[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { id: string; status: string }[];
  expect(entries).toHaveLength(1); expect(entries[0].status).toBe('intent-recorded');
  expect(outcome).toMatchObject({ ok: true });
  if (!outcome.ok) throw Error('Intent acknowledgement was lost');
  expect(entries[0].id).toBe(outcome.intent.id);
  expect(wire.returns).toEqual([true]);
  expect(wire.responses).toHaveBeenCalledExactlyOnceWith({ correlationId: fixture.browser.runtime.sendMessage.mock.calls[0][0].correlationId,
    ok: true, schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION, source: AUDIT_STORAGE_MUTATION_SOURCE });
  await completeHighRiskAction(outcome.intent, { status: 'success', result: 'Synthetic visible Summary sequence verified; no server save.' });
  expect((fixture.data[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[])[0].status).toBe('success');
  expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(2);
  expect(wire.returns).toEqual([true, true]); expect(wire.responses).toHaveBeenCalledTimes(2);
});

it.each([
  { label: 'malformed mutation', sender: 'audit-callback-transport-test', mutation: { type: 'audit.invalid' }, error: /invalid/i },
  { label: 'foreign sender', sender: 'foreign-extension', mutation: { type: 'audit.clear-high-risk' }, error: /not authorized/i },
])('returns one correlated rejection for a recognized $label without storage IO', async ({ sender, mutation, error }) => {
  const message = { ...createAuditStorageMutationRequest({ type: 'audit.clear-high-risk' }), mutation };
  const respond = vi.fn();
  expect(fixture.captured.listener!(message, { id: sender }, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond).toHaveBeenCalledWith({ correlationId: message.correlationId, error: expect.stringMatching(error), ok: false,
    schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION, source: AUDIT_STORAGE_MUTATION_SOURCE });
  expect(fixture.browser.storage.local.get).not.toHaveBeenCalled(); expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('propagates actual storage failure through the real client without replaying the mutation', async () => {
  const wire = connectCallbackOnly(); fixture.browser.storage.local.set.mockRejectedValueOnce(Error('Synthetic storage unavailable'));
  await expect(runAuditStorageMutation({ type: 'audit.clear-high-risk' })).rejects.toThrow('Synthetic storage unavailable');
  expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1); expect(fixture.data[HIGH_RISK_AUDIT_LOG_STORAGE_KEY]).toBeUndefined();
  expect(wire.responses).toHaveBeenCalledTimes(1); expect(wire.returns).toEqual([true]);
});

it('retains FIFO and replies only after each actual storage write completes', async () => {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  fixture.browser.storage.local.set.mockImplementationOnce(async values => { await pending; Object.assign(fixture.data, structuredClone(values)); });
  const first = createAuditStorageMutationRequest({ type: 'audit.clear-high-risk' });
  const second = createAuditStorageMutationRequest({ type: 'audit.clear-write' });
  const respondFirst = vi.fn(), respondSecond = vi.fn();
  try {
    expect(fixture.captured.listener!(first, { id: fixture.browser.runtime.id }, respondFirst)).toBe(true);
    expect(fixture.captured.listener!(second, { id: fixture.browser.runtime.id }, respondSecond)).toBe(true);
    await vi.waitFor(() => expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1));
    expect(respondFirst).not.toHaveBeenCalled(); expect(respondSecond).not.toHaveBeenCalled();
  } finally { release(); }
  await vi.waitFor(() => expect(respondFirst).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(respondSecond).toHaveBeenCalledTimes(1));
  expect(fixture.browser.storage.local.set.mock.calls.map(([value]) => Object.keys(value))).toEqual([
    [HIGH_RISK_AUDIT_LOG_STORAGE_KEY], ['writeAuditLog'],
  ]);
  expect(respondFirst.mock.calls[0][0]).toMatchObject({ correlationId: first.correlationId, ok: true });
  expect(respondSecond.mock.calls[0][0]).toMatchObject({ correlationId: second.correlationId, ok: true });
});

it('returns a generic correlated failure if a browser API rejects before the handler catches it', async () => {
  const message = createAuditStorageMutationRequest({ type: 'audit.clear-high-risk' }), respond = vi.fn();
  const runtime = fixture.browser.runtime, id = runtime.id; let reads = 0;
  Object.defineProperty(runtime, 'id', { configurable: true, get() { if (++reads === 1) return id; throw Error('Private synthetic API detail'); } });
  try { expect(fixture.captured.listener!(message, { id }, respond)).toBe(true); }
  finally { Object.defineProperty(runtime, 'id', { configurable: true, writable: true, value: id }); }
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  expect(respond).toHaveBeenCalledWith({ correlationId: message.correlationId, error: 'Audit storage mutation failed.', ok: false,
    schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION, source: AUDIT_STORAGE_MUTATION_SOURCE });
  expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('does not replay or respond twice when the callback channel has closed', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const message = createAuditStorageMutationRequest({ type: 'audit.clear-high-risk' });
  const respond = vi.fn(() => { throw Error('Closed channel'); });
  expect(fixture.captured.listener!(message, { id: fixture.browser.runtime.id }, respond)).toBe(true);
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(respond).toHaveBeenCalledTimes(1); expect(fixture.browser.storage.local.set).toHaveBeenCalledTimes(1);
  expect(fixture.data[HIGH_RISK_AUDIT_LOG_STORAGE_KEY]).toEqual([]);
  expect(warn).toHaveBeenCalledWith('[background] Audit storage response channel unavailable.');
});

it('declines unrelated messages without owning the reply channel', () => {
  const respond = vi.fn();
  expect(fixture.captured.listener!({ source: 'unrelated', type: 'unknown' }, { id: fixture.browser.runtime.id }, respond)).toBeUndefined();
  expect(respond).not.toHaveBeenCalled(); expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});

it('leaves unrelated Promise routes unchanged', async () => {
  const respond = vi.fn();
  const returned = fixture.captured.listener!({ action: 'NSP_RESIZE_POPUP_WINDOW' }, { id: fixture.browser.runtime.id }, respond);
  expect(returned).toBeInstanceOf(Promise);
  await expect(returned).resolves.toEqual({ ok: false, error: 'No tab window ID found.' });
  expect(respond).not.toHaveBeenCalled(); expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
});
