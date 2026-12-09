import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: { id: 'preset-transaction-test', sendMessage: vi.fn() },
  permissions: { contains: vi.fn(), request: vi.fn(), remove: vi.fn() },
  storage: { local: { get: vi.fn(), set: vi.fn() } },
}));
const support = vi.hoisted(() => ({ chromium: true, firefox: false, safari: false }));
vi.mock('wxt/browser', () => ({ browser: browserMock }));
vi.mock('../src/core/browser/capabilities', async (original) => ({
  ...await original<typeof import('../src/core/browser/capabilities')>(),
  getBrowserSupport: async () => ({ ...support }),
}));

import {
  createFeatureStorageMutationRequest,
  isFeatureStorageMutationRequest,
  isFeatureStorageMutationResponse,
  FEATURE_STORAGE_MUTATION_MAX_BYTES,
  type FeaturePresetPreview,
  type FeaturePresetCommit,
} from '../src/core/messaging/feature-storage-mutations';
import { runFeaturePresetTransaction } from '../src/core/storage/feature-storage-client';
import {
  FeatureStorageMutationExecutor,
  runFeatureStorageMutationInBackground,
} from '../src/core/storage/feature-storage-background';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import {
  FEATURE_TOGGLES_STORAGE_KEY as TOGGLES,
  FEATURE_SETTINGS_STORAGE_KEY as SETTINGS,
  FEATURE_SETTINGS_VERSIONS_STORAGE_KEY as VERSIONS,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY as MIGRATION,
  FEATURE_TOGGLE_MIGRATION_VERSION,
} from '../src/core/storage/feature-storage-keys';

const definitions: readonly FeatureActivationDefinition[] = [
  { id: 'base', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false },
  { id: 'dependent', requiredFeatureIds: ['base'], riskLevel: 'read', defaultEnabled: false },
  { id: 'other', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false },
  { id: 'sensitive', requiredFeatureIds: [], riskLevel: 'write', defaultEnabled: false,
    optionalPermissions: ['contextMenus'] },
];
const completeOff = { base: false, dependent: false, other: false, sensitive: false };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Mirrors browser.storage.local: requested keys only; set acknowledges after state changes. */
function storageHarness(initial: Record<string, unknown> = {}) {
  let state: Record<string, unknown> = clone({ [MIGRATION]: FEATURE_TOGGLE_MIGRATION_VERSION, ...initial });
  let failRead = false;
  let failWrite = false;
  let failAfterAcknowledgement = false;
  let rejectAfterCommit = false;
  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (failRead) { failRead = false; throw new Error('native read unavailable'); }
      const requested = keys === undefined ? Object.keys(state) : Array.isArray(keys) ? keys : [keys];
      return clone(Object.fromEntries(requested.filter(key => Object.prototype.hasOwnProperty.call(state, key))
        .map(key => [key, state[key]])));
    }),
    set: vi.fn(async (updates: Record<string, unknown>) => {
      if (failWrite) { failWrite = false; throw new Error('native write unavailable'); }
      state = { ...state, ...clone(updates) };
      if (rejectAfterCommit) { rejectAfterCommit = false; throw new Error('native write reply unavailable'); }
      if (failAfterAcknowledgement) { failAfterAcknowledgement = false; failRead = true; }
    }),
  };
  return {
    storage,
    read: () => clone(state),
    patch: (updates: Record<string, unknown>) => { state = { ...state, ...clone(updates) }; },
    remove: (key: string) => { delete state[key]; },
    failNextRead: () => { failRead = true; },
    failNextWrite: () => { failWrite = true; },
    failVerificationRead: () => { failAfterAcknowledgement = true; },
    rejectWriteReplyAfterCommit: () => { rejectAfterCommit = true; },
  };
}
function executorFor(harness: ReturnType<typeof storageHarness>, defs = definitions,
  checker = vi.fn(async () => true), now: () => number = () => 10_000) {
  return new FeatureStorageMutationExecutor(harness.storage, defs, checker, [], { now });
}
async function preview(executor: FeatureStorageMutationExecutor, updates: Record<string, boolean>) {
  const result = await executor.execute({ type: 'feature.preset-preview', updates });
  expect(result).toMatchObject({ kind: 'preview' });
  return result as FeaturePresetPreview;
}
async function apply(executor: FeatureStorageMutationExecutor, token: string, approvals: string[] = []) {
  const result = await executor.execute({
    type: 'feature.preset-apply', previewToken: token, approvedRiskFeatureIds: approvals,
  });
  expect(result).toMatchObject({ kind: 'commit' });
  return result as FeaturePresetCommit;
}
async function restorePreview(executor: FeatureStorageMutationExecutor, receiptToken: string) {
  const result = await executor.execute({ type: 'feature.preset-restore-preview', receiptToken });
  expect(result).toMatchObject({ kind: 'preview' });
  return result as FeaturePresetPreview;
}
function receipt(commit: FeaturePresetCommit) {
  expect(commit.receiptToken).toEqual(expect.any(String));
  return commit.receiptToken!;
}

describe('preset transaction authoritative storage boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.unstubAllGlobals();
    support.chromium = true; support.firefox = false; support.safari = false;
  });

  it('previews raw absence, dependencies and materialized choices without prompting or writing', async () => {
    const h = storageHarness({ [SETTINGS]: { unknown: { retained: 'value' } } });
    const checker = vi.fn(async () => true);
    const p = await preview(executorFor(h, definitions, checker), { dependent: true });
    expect(p.slots).toEqual(expect.arrayContaining([
      { featureId: 'base', before: null, after: true },
      { featureId: 'dependent', before: null, after: true },
      { featureId: 'other', before: null, after: false },
    ]));
    expect(p.enableFeatureIds).toEqual(['base', 'dependent']);
    expect(p.disableFeatureIds).toEqual([]);
    expect(p.expiresAt).toBe(310_000);
    expect(h.storage.set).not.toHaveBeenCalled();
    expect(browserMock.permissions.request).not.toHaveBeenCalled();
    expect(browserMock.permissions.remove).not.toHaveBeenCalled();
  });

  it('allows fresh absence without inventing migration, settings or version containers', async () => {
    const h = storageHarness(); h.remove(MIGRATION); const executor = executorFor(h);
    const p = await preview(executor, { base: true });
    expect(await apply(executor, p.token)).toMatchObject({ status: 'applied', acknowledged: true });
    expect(Object.keys(h.read())).toEqual([TOGGLES]);
    expect(Object.keys(h.storage.set.mock.calls[0][0])).toEqual([TOGGLES]);
  });

  it('reports sensitive dependency approvals and browser permission requirements without grants', async () => {
    const defs: readonly FeatureActivationDefinition[] = [
      ...definitions, { id: 'consumer', requiredFeatureIds: ['sensitive'], riskLevel: 'read', defaultEnabled: false },
    ];
    const h = storageHarness();
    const executor = executorFor(h, defs);
    const p = await preview(executor, { consumer: true });
    expect(p.pendingConsentFeatureIds).toContain('sensitive');
    expect(p.enableOptionalPermissions).toContain('contextMenus');
    expect(browserMock.permissions.request).not.toHaveBeenCalled();
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('keeps explicit false distinct from an absent legacy default-on effective choice', async () => {
    const defs: readonly FeatureActivationDefinition[] = [
      { id: 'legacy-on', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: true },
    ];
    const h = storageHarness();
    const p = await preview(executorFor(h, defs), { 'legacy-on': false });
    expect(p.slots).toEqual([{ featureId: 'legacy-on', before: null, after: false }]);
    expect(p.disableFeatureIds).toEqual(['legacy-on']);
    const explicit = storageHarness({ [TOGGLES]: { 'legacy-on': false } });
    const q = await preview(executorFor(explicit, defs), { 'legacy-on': false });
    expect(q.disableFeatureIds).toEqual([]);
    expect(q.slots).toEqual([]);
  });

  it('respects compiled all-off defaults when resolving absent effective transitions', async () => {
    vi.stubGlobal('__RACCODECK_FEATURE_DEFAULTS__', 'off');
    const defs: readonly FeatureActivationDefinition[] = [
      { id: 'legacy-on', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: true },
    ];
    const p = await preview(executorFor(storageHarness(), defs), { 'legacy-on': false });
    expect(p.disableFeatureIds).toEqual([]);
    expect(p.slots).toEqual([{ featureId: 'legacy-on', before: null, after: false }]);
  });

  it('lists unsupported activation intent without presenting it as browser activity', async () => {
    const defs: readonly FeatureActivationDefinition[] = [{
      id: 'unsupported', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false,
      browserSupport: { chromium: false, firefox: true, safari: false },
    }];
    const p = await preview(executorFor(storageHarness(), defs), { unsupported: true });
    expect(p.unsupportedFeatureIds).toEqual(['unsupported']);
  });

  it.each(['toggle', 'settings', 'unknown-toggle', 'container-presence', 'versions'])(
    'rejects %s drift before writing the previewed transaction', async kind => {
      const h = storageHarness({ [TOGGLES]: completeOff });
      const executor = executorFor(h);
      const p = await preview(executor, { base: true });
      if (kind === 'toggle') h.patch({ [TOGGLES]: { ...completeOff, other: true } });
      if (kind === 'settings') h.patch({ [SETTINGS]: { other: { chosen: 'newer' } } });
      if (kind === 'unknown-toggle') h.patch({ [TOGGLES]: { ...completeOff, 'unknown-kept': true } });
      if (kind === 'container-presence') h.patch({ [SETTINGS]: {} });
      if (kind === 'versions') h.patch({ [VERSIONS]: { other: 2 } });
      const newer = h.read();
      await expect(apply(executor, p.token)).rejects.toThrow();
      expect(h.storage.set).not.toHaveBeenCalled();
      expect(h.read()).toEqual(newer);
    },
  );

  it('rejects grant drift before writing and leaves shared grants untouched', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff });
    const checker = vi.fn(async () => true);
    const executor = executorFor(h, definitions, checker);
    const p = await preview(executor, { sensitive: true });
    checker.mockResolvedValue(false);
    await expect(apply(executor, p.token, ['sensitive'])).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
    expect(browserMock.permissions.remove).not.toHaveBeenCalled();
  });

  it('rechecks real native grants through the permission broker before acknowledgement', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff });
    browserMock.permissions.contains.mockResolvedValue(true);
    const executor = new FeatureStorageMutationExecutor(h.storage, definitions, undefined, [], { now: () => 1 });
    const p = await preview(executor, { sensitive: true });
    browserMock.permissions.contains.mockResolvedValue(false);
    await expect(apply(executor, p.token, ['sensitive'])).rejects.toThrow();
    expect(browserMock.permissions.contains).toHaveBeenCalledWith({ permissions: ['contextMenus'] });
    expect(h.storage.set).not.toHaveBeenCalled();
    expect(browserMock.permissions.request).not.toHaveBeenCalled();
    expect(browserMock.permissions.remove).not.toHaveBeenCalled();
  });

  it('rejects changed browser effects rather than silently applying an obsolete preview', async () => {
    const defs: readonly FeatureActivationDefinition[] = [{
      id: 'supported-here', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false,
      browserSupport: { chromium: true, firefox: false, safari: false },
    }];
    const h = storageHarness(); const executor = executorFor(h, defs);
    const p = await preview(executor, { 'supported-here': true });
    support.chromium = false; support.firefox = true;
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('returns unchanged for a raw no-op without acknowledging a native write', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff });
    const executor = executorFor(h);
    const p = await preview(executor, { base: false });
    expect(await apply(executor, p.token)).toMatchObject({
      status: 'unchanged', acknowledged: false, verification: 'verified',
    });
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('restores affected absence only and preserves newer unrelated settings and unknown choices', async () => {
    const original = { dependent: false, other: false, sensitive: false, 'unknown-kept': true };
    const h = storageHarness({ [TOGGLES]: original, [SETTINGS]: { other: { chosen: 'old' } } });
    const executor = executorFor(h);
    const p = await preview(executor, { base: true });
    const commit = await apply(executor, p.token);
    expect(commit).toMatchObject({ status: 'applied', acknowledged: true, verification: 'verified' });
    h.patch({ [TOGGLES]: { ...original, base: true, other: true, 'unknown-newer': false },
      [SETTINGS]: { other: { chosen: 'newer' } }, [VERSIONS]: { other: 7 } });
    const undo = await restorePreview(executor, receipt(commit));
    expect(undo.slots).toEqual([{ featureId: 'base', before: true, after: null }]);
    const restored = await apply(executor, undo.token);
    expect(restored).toMatchObject({ status: 'applied', verification: 'verified' });
    expect(h.read()).toMatchObject({ [TOGGLES]: { ...original, other: true, 'unknown-newer': false },
      [SETTINGS]: { other: { chosen: 'newer' } }, [VERSIONS]: { other: 7 } });
    expect(h.read()[TOGGLES]).not.toHaveProperty('base');
    for (const [write] of h.storage.set.mock.calls) expect(Object.keys(write)).toEqual([TOGGLES]);
  });

  it('rejects an affected choice conflict without overwriting the newer user choice', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const commit = await apply(executor, (await preview(executor, { base: true })).token);
    h.patch({ [TOGGLES]: completeOff }); h.storage.set.mockClear();
    await expect(restorePreview(executor, receipt(commit))).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('rejects restore that would disable a prerequisite of a newly enabled dependent', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const commit = await apply(executor, (await preview(executor, { base: true })).token);
    h.patch({ [TOGGLES]: { ...completeOff, base: true, dependent: true } });
    h.storage.set.mockClear();
    await expect(restorePreview(executor, receipt(commit))).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('restoring absence of a sensitive default requires fresh approval and grants', async () => {
    const defs: readonly FeatureActivationDefinition[] = [{
      id: 'sensitive', requiredFeatureIds: [], riskLevel: 'write', defaultEnabled: true,
      optionalPermissions: ['contextMenus'],
    }];
    const h = storageHarness(); const executor = executorFor(h, defs);
    const commit = await apply(executor, (await preview(executor, { sensitive: false })).token);
    const undo = await restorePreview(executor, receipt(commit));
    expect(undo.pendingConsentFeatureIds).toContain('sensitive');
    expect(undo.enableOptionalPermissions).toContain('contextMenus');
    h.storage.set.mockClear();
    await expect(apply(executor, undo.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('expires preview tokens and loses them across a background restart', async () => {
    let now = 1; const h = storageHarness({ [TOGGLES]: completeOff });
    const executor = executorFor(h, definitions, undefined, () => now);
    const p = await preview(executor, { base: true });
    now += 300_001;
    await expect(apply(executor, p.token)).rejects.toThrow();
    await expect(apply(executorFor(h), p.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('expires restore receipts without changing current preferences', async () => {
    let now = 1; const h = storageHarness({ [TOGGLES]: completeOff });
    const executor = executorFor(h, definitions, undefined, () => now);
    const commit = await apply(executor, (await preview(executor, { base: true })).token);
    const token = receipt(commit); const current = h.read(); h.storage.set.mockClear();
    now += 300_001;
    await expect(restorePreview(executor, token)).rejects.toThrow();
    expect(h.read()).toEqual(current); expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('bounds ephemeral preview count without accepting more than 16 outstanding tokens', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const p = await preview(executor, { base: true });
    for (let index = 1; index < 16; index++) await preview(executor, { base: true });
    // The documented cap may refuse creation or evict the oldest token; it cannot retain both.
    let refused = false;
    try { await preview(executor, { base: true }); } catch { refused = true; }
    if (!refused) await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it.each([
    { [TOGGLES]: { base: 'yes' } },
    { [SETTINGS]: { other: { nested: { unsupported: true } } } },
    { [TOGGLES]: [] },
    { [MIGRATION]: 0, [TOGGLES]: { 'script-upload': true } },
    { [SETTINGS]: { other: { large: 'x'.repeat(FEATURE_STORAGE_MUTATION_MAX_BYTES + 1) } } },
  ])('refuses malformed, pending-migration or oversized raw state without sanitation writes', async initial => {
    const h = storageHarness(initial); const before = h.read();
    await expect(preview(executorFor(h), { base: true })).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled(); expect(h.read()).toEqual(before);
  });

  it('serializes preview and ordinary activation through the same FIFO before stale apply', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const pending = preview(executor, { base: true });
    const later = executor.execute({ type: 'feature.activation-merge', updates: { other: true },
      approvedRiskFeatureIds: [] });
    const p = await pending; await later; h.storage.set.mockClear();
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
    expect(h.read()[TOGGLES]).toMatchObject({ other: true, base: false });
  });

  it('consumes one preview exactly once when two callers enqueue the same apply', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const p = await preview(executor, { base: true });
    const results = await Promise.allSettled([apply(executor, p.token), apply(executor, p.token)]);
    expect(results.map(result => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(h.storage.set).toHaveBeenCalledTimes(1);
    expect(h.read()[TOGGLES]).toMatchObject({ base: true });
  });

  it('does not write after a read failure and recovers the queue', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    h.failNextRead();
    await expect(preview(executor, { base: true })).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
    expect(await preview(executor, { base: true })).toMatchObject({ kind: 'preview' });
  });

  it('rejects malformed native read envelopes without fabricating verified empty preferences', async () => {
    const h = storageHarness();
    h.storage.get.mockResolvedValueOnce([] as unknown as Record<string, unknown>);
    await expect(preview(executorFor(h), { base: true })).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('never reports a rejected write as acknowledged and consumes ambiguous apply tokens', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const p = await preview(executor, { base: true }); h.failNextWrite();
    const request = createFeatureStorageMutationRequest({ type: 'feature.preset-apply',
      previewToken: p.token, approvedRiskFeatureIds: [] });
    const result = await runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor);
    expect(result).toMatchObject({ ok: true, presetResult: {
      kind: 'commit', status: 'uncertain', acknowledged: false, verification: 'unknown',
    } });
    if (result.ok) expect(result.presetResult).not.toHaveProperty('receiptToken');
    expect(h.read()[TOGGLES]).toEqual(completeOff);
    await expect(apply(executor, p.token)).rejects.toThrow();
  });

  it('reports unconfirmed outcome when native set changed storage then rejected its reply', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const p = await preview(executor, { base: true }); h.rejectWriteReplyAfterCommit();
    const commit = await apply(executor, p.token);
    expect(commit).toMatchObject({ status: 'uncertain', acknowledged: false, verification: 'unknown' });
    expect(commit).not.toHaveProperty('receiptToken');
    expect(h.read()[TOGGLES]).toMatchObject({ base: true });
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).toHaveBeenCalledTimes(1);
  });

  it('distinguishes acknowledged write with failed verification from an empty verified state', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const p = await preview(executor, { base: true }); h.failVerificationRead();
    const commit = await apply(executor, p.token);
    expect(commit).toMatchObject({ status: 'applied', acknowledged: true, verification: 'unknown' });
    expect(commit).not.toHaveProperty('receiptToken');
    expect(h.read()[TOGGLES]).toMatchObject({ base: true });
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).toHaveBeenCalledTimes(1);
  });
});

describe('preset transaction wire protocol', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.unstubAllGlobals(); });
  it('round-trips the actual executor result through strict same-extension runtime validation', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    const request = createFeatureStorageMutationRequest({ type: 'feature.preset-preview', updates: { base: true } });
    expect(isFeatureStorageMutationRequest(request)).toBe(true);
    const response = await runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor);
    expect(response).toMatchObject({ ok: true, correlationId: request.correlationId,
      presetResult: { kind: 'preview' } });
    expect(isFeatureStorageMutationResponse(response)).toBe(true);
    expect(response).not.toHaveProperty('snapshot'); expect(response).not.toHaveProperty('featureSettings');
    expect(isFeatureStorageMutationResponse({ ...response, unboundedSnapshot: h.read() })).toBe(false);
    if (response.ok) expect(isFeatureStorageMutationResponse({ ...response,
      presetResult: { ...response.presetResult, slots: [{ featureId: '__proto__', before: null, after: true }] },
    })).toBe(false);
  });

  it('rejects foreign senders before native reads', async () => {
    const h = storageHarness(); const executor = executorFor(h);
    const request = createFeatureStorageMutationRequest({ type: 'feature.preset-preview', updates: { base: true } });
    expect(await runFeatureStorageMutationInBackground(request, { id: 'foreign' }, executor))
      .toMatchObject({ ok: false, error: expect.stringMatching(/authorized/i) });
    expect(h.storage.get).not.toHaveBeenCalled(); expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('uses the actual runtime client, handler and executor for preview and acknowledged apply', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    browserMock.runtime.sendMessage.mockImplementation(request =>
      runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor));
    const p = await runFeaturePresetTransaction({ type: 'feature.preset-preview', updates: { base: true } });
    expect(p.kind).toBe('preview');
    if (p.kind !== 'preview') throw new Error('Expected actual preview');
    const commit = await runFeaturePresetTransaction({ type: 'feature.preset-apply',
      previewToken: p.token, approvedRiskFeatureIds: [] });
    expect(commit).toMatchObject({ kind: 'commit', status: 'applied', acknowledged: true, verification: 'verified' });
    expect(h.read()[TOGGLES]).toMatchObject({ base: true });
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('rejects a correlation mismatch in an actual background response', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    browserMock.runtime.sendMessage.mockImplementation(async request => ({
      ...await runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor),
      correlationId: 'another-request',
    }));
    await expect(runFeaturePresetTransaction({ type: 'feature.preset-preview', updates: { base: true } }))
      .rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled();
  });

  it('does not reinterpret a lost apply reply as a verified no-op or replay the consumed token', async () => {
    const h = storageHarness({ [TOGGLES]: completeOff }); const executor = executorFor(h);
    browserMock.runtime.sendMessage.mockImplementation(request =>
      runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor));
    const p = await runFeaturePresetTransaction({ type: 'feature.preset-preview', updates: { base: true } });
    if (p.kind !== 'preview') throw new Error('Expected actual preview');
    browserMock.runtime.sendMessage.mockImplementation(async request => {
      await runFeatureStorageMutationInBackground(request, { id: browserMock.runtime.id }, executor);
      throw new Error('native reply lost after delivery');
    });
    await expect(runFeaturePresetTransaction({ type: 'feature.preset-apply', previewToken: p.token,
      approvedRiskFeatureIds: [] })).rejects.toThrow();
    expect(h.read()[TOGGLES]).toMatchObject({ base: true });
    expect(h.storage.set).toHaveBeenCalledTimes(1);
    await expect(apply(executor, p.token)).rejects.toThrow();
    expect(h.storage.set).toHaveBeenCalledTimes(1);
  });

  it.each([
    { type: 'feature.preset-preview', updates: { base: 'true' } },
    { type: 'feature.preset-preview', updates: { base: true }, extra: true },
    { type: 'feature.preset-preview', updates: Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`id-${i}`, true])) },
    { type: 'feature.preset-apply', previewToken: '', approvedRiskFeatureIds: [] },
    { type: 'feature.preset-apply', previewToken: 'valid', approvedRiskFeatureIds: ['sensitive', 'sensitive'] },
    { type: 'feature.preset-restore-preview', receiptToken: 'x'.repeat(FEATURE_STORAGE_MUTATION_MAX_BYTES + 1) },
  ])('rejects malformed or over-limit requests before native reads', async mutation => {
    const h = storageHarness(); const executor = executorFor(h);
    const envelope = { source: 'netsuite-powertoys-feature-storage', schemaVersion: 1,
      correlationId: 'invalid-test', mutation };
    expect(isFeatureStorageMutationRequest(envelope)).toBe(false);
    expect(await runFeatureStorageMutationInBackground(envelope, { id: browserMock.runtime.id }, executor))
      .toMatchObject({ ok: false });
    expect(h.storage.get).not.toHaveBeenCalled(); expect(h.storage.set).not.toHaveBeenCalled();
  });
});
