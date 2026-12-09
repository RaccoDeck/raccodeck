import { afterEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ runtime: { id: 'import-owner-fixture', sendMessage: vi.fn() },
  storage: { local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() } } }));
vi.mock('wxt/browser', () => ({ browser: native }));
vi.mock('../src/core/browser/capabilities', async original => ({
  ...await original<typeof import('../src/core/browser/capabilities')>(),
  getBrowserSupport: async () => ({ chromium: true, firefox: false, safari: false }),
}));
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { createFeatureStorageMutationRequest, isFeatureStorageMutationRequest, isFeatureStorageMutationResponse,
  isPreferencesImportResult, type PreferencesImportPreview } from '../src/core/messaging/feature-storage-mutations';
import { installLocalFeatureStorageMutationExecutor, runPreferencesImportTransaction, PreferencesImportTransportError } from '../src/core/storage/feature-storage-client';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import type { FeatureSettingsMigrationDefinition } from '../src/platform/runtime/feature-settings-migration';
import type { RaccoDeckExportConfig } from '../src/core/feature-presets';
import { featureActivationDefinitions } from '../src/core/feature-runtime-metadata';

const definitions: FeatureActivationDefinition[] = [
  { id: 'base', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false },
  { id: 'dependent', requiredFeatureIds: ['base'], riskLevel: 'read', defaultEnabled: false },
  { id: 'other', requiredFeatureIds: [], riskLevel: 'read', defaultEnabled: false },
  { id: 'sensitive', requiredFeatureIds: [], riskLevel: 'write', defaultEnabled: false, optionalPermissions: ['contextMenus'] },
];
const settings: FeatureSettingsMigrationDefinition[] = [{ id: 'base',
  settingDefinitions: [{ key: 'label', labelKey: 'label', control: 'text', defaultValue: 'default' }],
  contract: { version: 1, migrations: [{ fromVersion: 0, toVersion: 1, operations: [{ type: 'rename', from: 'oldLabel', to: 'label' }] }] },
}];
const config = (toggles: Record<string, boolean> = {}, values?: Record<string, Record<string, string | boolean | number>>): RaccoDeckExportConfig =>
  ({ version: '0.1.0', exportDate: '2026-10-03T00:00:00Z', toggles, ...(values ? { settings: values } : {}) });
function harness(initial: Record<string, unknown> = {}) {
  let state = structuredClone(initial);
  let failRead = false, loseSetReply = false, failRemove = false, mismatch = false;
  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (failRead) { failRead = false; throw new Error('read rejected'); }
      const selected = keys === undefined ? Object.keys(state) : typeof keys === 'string' ? [keys] : keys;
      return structuredClone(Object.fromEntries(selected.filter(key => Object.hasOwn(state, key)).map(key => [key, state[key]])));
    }),
    set: vi.fn(async (values: Record<string, unknown>) => {
      Object.assign(state, structuredClone(values));
      if (mismatch) state.featureToggles = { base: false };
      if (loseSetReply) { loseSetReply = false; throw new Error('reply lost after write'); }
    }),
    remove: vi.fn(async (keys: string[]) => { if (failRemove) throw new Error('remove failed'); for (const key of keys) delete state[key]; }),
  };
  return { storage, read: () => structuredClone(state), patch: (values: Record<string, unknown>) => Object.assign(state, structuredClone(values)),
    failRead: () => { failRead = true; }, loseSetReply: () => { loseSetReply = true; }, failRemove: () => { failRemove = true; }, mismatch: () => { mismatch = true; } };
}
function owner(h: ReturnType<typeof harness>, checker = vi.fn(async () => true), clock: () => number = () => Date.now()) {
  return new FeatureStorageMutationExecutor(h.storage, definitions, checker, settings, { now: clock });
}
async function review(executor: FeatureStorageMutationExecutor, input = config({ base: true })) {
  const result = await executor.execute({ type: 'feature.preferences-import-preview', config: input });
  expect(isPreferencesImportResult(result)).toBe(true); expect(result.kind).toBe('import-preview');
  return result as PreferencesImportPreview;
}
const apply = async (executor: FeatureStorageMutationExecutor, preview: PreferencesImportPreview, approvals: string[] = []) => {
  const result = await executor.execute({ type: 'feature.preferences-import-apply', previewToken: preview.token, approvedRiskFeatureIds: approvals });
  if (result.kind !== 'import-commit') throw new Error('Expected actual owner commit result.');
  return result;
};
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('preferences import real storage owner', () => {
  it('imports unrelated settings against the complete production graph without enabling legacy default dependencies', async () => {
    expect(featureActivationDefinitions.find(feature => feature.id === 'copy-smart-link')).toMatchObject({
      defaultEnabled: true, requiredFeatureIds: ['command-palette'],
    });
    expect(featureActivationDefinitions.find(feature => feature.id === 'command-palette')?.defaultEnabled).toBe(false);
    const h = harness(); const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    const preview = await review(executor, config({ 'color-theme': true, 'unrecognized-synthetic-module': true }, { 'color-theme': { themeMode: 'light' } }));
    expect(preview.enableFeatureIds).toContain('color-theme');
    expect(preview.enableFeatureIds).not.toContain('command-palette');
    expect(preview.enableFeatureIds).not.toContain('copy-smart-link');
    expect(h.storage.set).not.toHaveBeenCalled();
    const committed = await apply(executor, preview); expect(committed.status).toBe('applied-verified');
    expect(h.read()).toMatchObject({ featureToggles: { 'color-theme': true }, featureSettings: { 'color-theme': { themeMode: 'light' } } });
    expect(Object.keys(h.read().featureToggles as object)).toEqual(['color-theme']);
    const restoration = await executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! });
    expect(await apply(executor, restoration as PreferencesImportPreview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read()).toEqual({});
  });
  it('preserves saved unavailable intent and explicit false in the production graph during an unrelated import', async () => {
    const initial = { featureToggles: { 'copy-smart-link': true, 'command-palette': false } };
    const h = harness(initial); const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    const preview = await review(executor, config({ 'color-theme': false }));
    expect(preview.enableFeatureIds).not.toContain('command-palette');
    expect(await apply(executor, preview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read().featureToggles).toEqual({ ...initial.featureToggles, 'color-theme': false });
  });
  it('still reviews and enables required production dependencies when the consumer is explicitly requested', async () => {
    const h = harness(); const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    const preview = await review(executor, config({ 'copy-smart-link': true }));
    expect(preview.enableFeatureIds).toContain('command-palette');
    expect(preview.enableFeatureIds).toContain('copy-smart-link');
    expect(await apply(executor, preview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read().featureToggles).toEqual({ 'copy-smart-link': true, 'command-palette': true });
  });
  it('rejects disabling a production dependency retained by an explicitly enabled consumer', async () => {
    const h = harness({ featureToggles: { 'copy-smart-link': true, 'command-palette': true } });
    const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    await expect(review(executor, config({ 'command-palette': false }))).rejects.toThrow('still required');
    expect(h.storage.set).not.toHaveBeenCalled(); expect(h.storage.remove).not.toHaveBeenCalled();
  });
  it('rejects restoring a prerequisite after another production consumer became available', async () => {
    const h = harness({ featureToggles: { 'copy-smart-link': false } });
    const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    const committed = await apply(executor, await review(executor, config({ 'command-palette': true })));
    h.patch({ featureToggles: { 'command-palette': true, 'copy-smart-link': true } });
    h.storage.set.mockClear(); h.storage.remove.mockClear();
    await expect(executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! })).rejects.toThrow();
    expect(h.storage.set).not.toHaveBeenCalled(); expect(h.storage.remove).not.toHaveBeenCalled();
  });
  it('accepts explicitly disabling both a production dependency and its retained consumer', async () => {
    const explicit = Object.fromEntries(featureActivationDefinitions.map(feature => [feature.id, false]));
    const h = harness({ featureToggles: { ...explicit, 'command-palette': true, 'copy-smart-link': true } });
    const executor = new FeatureStorageMutationExecutor(h.storage, undefined, async () => true);
    const preview = await review(executor, config({ 'command-palette': false, 'copy-smart-link': false }));
    expect(preview.disableFeatureIds).toEqual(expect.arrayContaining(['command-palette', 'copy-smart-link']));
    expect(await apply(executor, preview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read().featureToggles).toEqual(explicit);
  });
  it('previews settings and dependencies without native writes; imports sparse explicit false', async () => {
    const h = harness({ featureToggles: { other: true }, featureSettings: { base: { label: 'saved', retained: 'legacy' } },
      featureSettingsVersions: { base: 1 }, featureToggleMigrationVersion: 2 });
    const executor = owner(h); const p = await review(executor, config({ dependent: true, other: false }, { base: { oldLabel: 'imported' } }));
    expect(h.storage.set).not.toHaveBeenCalled(); expect(h.storage.remove).not.toHaveBeenCalled();
    expect(p.settingSources.base.label).toBe('migrated');
    expect(await apply(executor, p)).toMatchObject({ status: 'applied-verified', acknowledged: true });
    expect(h.read()).toMatchObject({ featureToggles: { base: true, dependent: true, other: false },
      featureSettings: { base: { label: 'imported', retained: 'legacy' } }, featureSettingsVersions: { base: 1 } });
    expect(h.read().featureToggles).not.toHaveProperty('sensitive');
  });
  it('keeps unknown import owners unapplied and stored unknown owners intact', async () => {
    const h = harness({ featureToggles: { old: false }, featureSettings: { old: { legacy: 5 } }, featureSettingsVersions: { old: { future: 10 } } });
    const executor = owner(h); const p = await review(executor, config({ unknown: true }, { unknown: { label: 'ignored' } }));
    expect(p.warnings).toContainEqual({ code: 'unknown-owner', featureId: 'unknown' });
    expect(await apply(executor, p)).toMatchObject({ status: 'unchanged' });
    expect(h.read()).toEqual({ featureToggles: { old: false }, featureSettings: { old: { legacy: 5 } }, featureSettingsVersions: { old: { future: 10 } } });
  });
  it('restores all receipt-created map absences with the real remove contract', async () => {
    const h = harness(); const executor = owner(h); const committed = await apply(executor, await review(executor, config({ base: true }, { base: { label: 'new' } })));
    const p = await executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! });
    expect(await apply(executor, p as PreferencesImportPreview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read()).toEqual({}); expect(h.storage.remove).toHaveBeenCalled();
  });
  it('selectively restores while preserving later unrelated siblings and their metadata', async () => {
    const h = harness(); const executor = owner(h); const committed = await apply(executor, await review(executor, config({ base: true }, { base: { label: 'new' } })));
    h.patch({ featureToggles: { base: true, other: true }, featureSettings: { base: { label: 'new', later: 'keep' } } });
    const p = await executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! });
    expect(await apply(executor, p as PreferencesImportPreview)).toMatchObject({ status: 'applied-verified' });
    expect(h.read()).toEqual({ featureToggles: { other: true }, featureSettings: { base: { later: 'keep' } },
      featureSettingsVersions: { base: 1 }, featureToggleMigrationVersion: 2 });
  });
  it('rejects affected receipt drift before any restoring write', async () => {
    const h = harness(); const executor = owner(h); const committed = await apply(executor, await review(executor));
    h.patch({ featureToggles: { base: false } }); h.storage.set.mockClear();
    await expect(executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! })).rejects.toThrow('changed');
    expect(h.storage.set).not.toHaveBeenCalled();
  });
  it.each(['featureToggles', 'featureSettings', 'featureSettingsVersions', 'featureToggleMigrationVersion'])('detects %s drift before apply', async key => {
    const h = harness(); const executor = owner(h); const p = await review(executor);
    h.patch({ [key]: key === 'featureToggles' ? { other: false } : key === 'featureSettings' ? { other: { later: true } }
      : key === 'featureSettingsVersions' ? { other: 0 } : 2 });
    expect(await apply(executor, p)).toMatchObject({ status: 'conflict', acknowledged: false }); expect(h.storage.set).not.toHaveBeenCalled();
  });
  it('detects changes during awaited grants and consumes the token before writing', async () => {
    const h = harness(); let shouldChange = false;
    const executor = owner(h, vi.fn(async () => { if (shouldChange) h.patch({ featureToggles: { other: true } }); return true; }));
    const p = await review(executor, config({ sensitive: true })); shouldChange = true;
    expect(await apply(executor, p, ['sensitive'])).toMatchObject({ status: 'conflict' });
    expect(await apply(executor, p, ['sensitive'])).toMatchObject({ status: 'rejected' }); expect(h.storage.set).not.toHaveBeenCalled();
  });
  it('requires sensitive approval and an actual optional grant', async () => {
    const h = harness(); const executor = owner(h, vi.fn(async () => false)); const p = await review(executor, config({ sensitive: true }));
    expect(await apply(executor, p, ['sensitive'])).toMatchObject({ status: 'rejected' }); expect(h.storage.set).not.toHaveBeenCalled();
    const allowed = owner(h); const noConsent = await review(allowed, config({ sensitive: true }));
    expect(await apply(allowed, noConsent)).toMatchObject({ status: 'rejected' }); expect(h.storage.set).not.toHaveBeenCalled();
  });
  it('never labels a lost write acknowledgement verified and never replays it', async () => {
    const h = harness(); const executor = owner(h); const p = await review(executor); h.loseSetReply();
    expect(await apply(executor, p)).toEqual({ kind: 'import-commit', status: 'uncertain', acknowledged: false });
    expect(h.read()).toMatchObject({ featureToggles: { base: true } });
    expect(await apply(executor, p)).toMatchObject({ status: 'rejected' }); expect(h.storage.set).toHaveBeenCalledTimes(1);
  });
  it('reports an acknowledged readback mismatch without a restore receipt', async () => {
    const h = harness(); const executor = owner(h); const p = await review(executor); h.mismatch();
    expect(await apply(executor, p)).toEqual({ kind: 'import-commit', status: 'applied-unknown', acknowledged: true });
  });
  it('reports failed native removal as uncertain rather than restoring success', async () => {
    const h = harness(); const executor = owner(h); const committed = await apply(executor, await review(executor));
    const p = await executor.execute({ type: 'feature.preferences-import-restore-preview', receiptToken: committed.receiptToken! }); h.failRemove();
    expect(await apply(executor, p as PreferencesImportPreview)).toEqual({ kind: 'import-commit', status: 'uncertain', acknowledged: false });
  });
  it('bounds tokens together with existing presets and expires previews', async () => {
    const h = harness(); let now = 1000; const executor = owner(h, vi.fn(async () => true), () => now);
    const p = await review(executor); for (let i = 0; i < 15; i++) await executor.execute({ type: 'feature.preset-preview', updates: {} });
    await expect(review(executor)).rejects.toThrow('token limit'); now = 301001;
    expect(await apply(executor, p)).toMatchObject({ status: 'rejected' }); expect(h.storage.set).not.toHaveBeenCalled();
  });
  it('uses the actual authorized runtime handler and strict exclusive result envelope', async () => {
    const h = harness(); const executor = owner(h); const request = createFeatureStorageMutationRequest({ type: 'feature.preferences-import-preview', config: config() });
    expect(isFeatureStorageMutationRequest(request)).toBe(true);
    const unauthorized = await runFeatureStorageMutationInBackground(request, { id: 'foreign' }, executor); expect(unauthorized.ok).toBe(false);
    const response = await runFeatureStorageMutationInBackground(request, { id: native.runtime.id }, executor);
    expect(isFeatureStorageMutationResponse(response)).toBe(true); expect(response.ok && response.importResult?.kind).toBe('import-preview');
    expect(isFeatureStorageMutationResponse({ ...response, presetResult: {} })).toBe(false);
    expect(isFeatureStorageMutationRequest({ ...request, mutation: { ...request.mutation, unexpected: true } })).toBe(false);
  });
  it('bounds a held local dispatch without pretending timeout cancels the owner', async () => {
    vi.useFakeTimers(); let finish!: (value: unknown) => void;
    const uninstall = installLocalFeatureStorageMutationExecutor(() => new Promise(resolve => { finish = resolve; }));
    try {
      const pending = runPreferencesImportTransaction({ type: 'feature.preferences-import-apply', previewToken: 'import-held', approvedRiskFeatureIds: [] });
      const assertion = expect(pending).rejects.toBeInstanceOf(PreferencesImportTransportError);
      await vi.advanceTimersByTimeAsync(10000); await assertion;
      finish({ kind: 'import-commit', status: 'applied-verified', acknowledged: true, receiptToken: 'import-late' });
      await vi.advanceTimersByTimeAsync(0);
    } finally { uninstall(); }
  });
});
