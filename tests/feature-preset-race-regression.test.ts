import { describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({ runtime: { id: 'preset-race', getBrowserInfo: async () => ({ name: 'Chrome' }) } }));
vi.mock('wxt/browser', () => ({ browser: browserMock }));
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import type { FeaturePresetCommit, FeaturePresetPreview } from '../src/core/messaging/feature-storage-mutations';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';

const definitions: FeatureActivationDefinition[] = [
  { id: 'capability', riskLevel: 'read', requiredFeatureIds: [], defaultEnabled: true, optionalPermissions: ['contextMenus'] },
  { id: 'target', riskLevel: 'read', requiredFeatureIds: [], defaultEnabled: false },
  { id: 'other', riskLevel: 'read', requiredFeatureIds: [], defaultEnabled: false },
];
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  let state: Record<string, unknown> = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
    featureToggles: { capability: true, other: false } };
  let hold: { entered: ReturnType<typeof deferred>; release: ReturnType<typeof deferred> } | undefined;
  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      const requested = keys === undefined ? Object.keys(state) : Array.isArray(keys) ? keys : [keys];
      return structuredClone(Object.fromEntries(requested.filter(key => Object.hasOwn(state, key)).map(key => [key, state[key]])));
    }),
    set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(state, structuredClone(values)); }),
  };
  const executor = new FeatureStorageMutationExecutor(storage, definitions, async () => {
    if (hold) { hold.entered.resolve(); await hold.release.promise; }
    return true;
  }, []);
  return {
    executor, storage,
    patch(values: Record<string, unknown>) { Object.assign(state, structuredClone(values)); },
    read() { return structuredClone(state); },
    holdChecks() { hold = { entered: deferred(), release: deferred() }; return hold; },
  };
}
const preview = (f: ReturnType<typeof fixture>, updates: Record<string, boolean>) =>
  f.executor.execute({ type: 'feature.preset-preview', updates }) as Promise<FeaturePresetPreview>;
const apply = (f: ReturnType<typeof fixture>, token: string) =>
  f.executor.execute({ type: 'feature.preset-apply', previewToken: token, approvedRiskFeatureIds: [] }) as Promise<FeaturePresetCommit>;

describe('preset raw drift while the real executor awaits native grants', () => {
  const patches: [string, Record<string, unknown>][] = [
    ['newer known toggle', { featureToggles: { other: true } }],
    ['newer unknown toggle', { featureToggles: { future: true } }],
    ['new settings container', { featureSettings: { future: { value: 'new' } } }],
    ['empty versus absent container', { featureSettings: {} }],
    ['new settings versions', { featureSettingsVersions: { future: 2 } }],
  ];
  it.each(patches)('rejects %s without writing or replaying the consumed token', async (_label, patch) => {
    const f = fixture();
    const p = await preview(f, { target: true });
    const hold = f.holdChecks();
    const pending = apply(f, p.token).then(value => ({ value }), error => ({ error }));
    await hold.entered.promise;
    f.patch(patch);
    const newest = f.read();
    hold.release.resolve();
    const outcome = await pending;
    expect(outcome).toHaveProperty('error');
    expect(f.storage.set).not.toHaveBeenCalled();
    expect(f.read()).toEqual(newest);
    await expect(apply(f, p.token)).rejects.toThrow(/expired|unavailable/);
  });
  it('rejects settings value drift inside an existing container', async () => {
    const f = fixture(); f.patch({ featureSettings: { future: { value: 'old' } } });
    const p = await preview(f, { target: true }); const hold = f.holdChecks();
    const pending = apply(f, p.token).then(value => ({ value }), error => ({ error }));
    await hold.entered.promise; f.patch({ featureSettings: { future: { value: 'new' } } });
    const newest = f.read(); hold.release.resolve();
    expect(await pending).toHaveProperty('error'); expect(f.read()).toEqual(newest);
    expect(f.storage.set).not.toHaveBeenCalled();
  });
  it.each([
    ['affected restore slot', { target: false }],
    ['unrelated restore slot', { target: true, other: true, future: true }],
  ])('rejects drift of %s during held checks without a second set', async (_label, toggles) => {
    const f = fixture(); const p = await preview(f, { target: true }); const committed = await apply(f, p.token);
    const undo = await f.executor.execute({ type: 'feature.preset-restore-preview', receiptToken: committed.receiptToken! }) as FeaturePresetPreview;
    f.storage.set.mockClear(); const hold = f.holdChecks();
    const pending = apply(f, undo.token).then(value => ({ value }), error => ({ error }));
    await hold.entered.promise; f.patch({ featureToggles: toggles });
    const newest = f.read(); hold.release.resolve();
    expect(await pending).toHaveProperty('error'); expect(f.storage.set).not.toHaveBeenCalled();
    expect(f.read()).toEqual(newest);
  });
  it('accepts unrelated state present before restore commit checks and deletes an originally absent slot', async () => {
    const f = fixture(); const p = await preview(f, { target: true }); const committed = await apply(f, p.token);
    const undo = await f.executor.execute({ type: 'feature.preset-restore-preview', receiptToken: committed.receiptToken! }) as FeaturePresetPreview;
    f.patch({ featureToggles: { capability: true, target: true, other: true, future: false }, featureSettings: { future: { value: 'keep' } } });
    expect(await apply(f, undo.token)).toMatchObject({ status: 'applied', verification: 'verified', acknowledged: true });
    expect(f.read().featureToggles).toEqual({ capability: true, other: true, future: false });
    expect(f.read().featureSettings).toEqual({ future: { value: 'keep' } });
  });
  it('keeps a no-op from falsely claiming verified after raw drift', async () => {
    const f = fixture(); f.patch({ featureToggles: { capability: true, other: false, target: false } }); const p = await preview(f, { target: false });
    const hold = f.holdChecks(); const pending = apply(f, p.token).then(value => ({ value }), error => ({ error }));
    await hold.entered.promise; f.patch({ featureToggles: { target: true } }); hold.release.resolve();
    expect(await pending).toHaveProperty('error'); expect(f.storage.set).not.toHaveBeenCalled();
    expect(f.read().featureToggles).toEqual({ target: true });
  });
});
