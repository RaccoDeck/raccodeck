import { beforeEach, describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  runtime: { id: 'preset-outcome', sendMessage: vi.fn(), getBrowserInfo: async () => ({ name: 'Chrome' }) },
  storage: { local: { get: vi.fn(), set: vi.fn() } },
}));
vi.mock('wxt/browser', () => ({ browser: mock }));
import { createFeatureActivationService } from '../src/core/feature-activation-service';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import { createBrowserPermissionReservationCoordinator } from '../src/core/permissions/browser-permission-reservations';
import { isFeaturePresetResult, isFeatureStorageMutationResponse, FEATURE_STORAGE_MUTATION_SCHEMA_VERSION, FEATURE_STORAGE_MUTATION_SOURCE } from '../src/core/messaging/feature-storage-mutations';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';

const definitions: FeatureActivationDefinition[] = [
  { id: 'writer', riskLevel: 'write', requiredFeatureIds: [], defaultEnabled: false, optionalPermissions: ['contextMenus'] },
];
let state: Record<string, unknown>;
let session: Record<string, unknown>;
let granted: boolean;
let failRelease: boolean;
let executor: FeatureStorageMutationExecutor;
function createNativePermissions() {
  return {
    contains: vi.fn(async () => granted),
    request: vi.fn(() => { granted = true; return Promise.resolve(true); }),
    remove: vi.fn(async () => { granted = false; return true; }),
  };
}
let nativePermissions: ReturnType<typeof createNativePermissions>;
let service: ReturnType<typeof createFeatureActivationService>;
const ownerGet = async (keys?: string | string[]) => {
  const requested = keys === undefined ? Object.keys(state) : Array.isArray(keys) ? keys : [keys];
  return structuredClone(Object.fromEntries(requested.filter(key => Object.hasOwn(state, key)).map(key => [key, state[key]])));
};
beforeEach(() => {
  state = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION }; session = {}; granted = false; failRelease = false;
  vi.clearAllMocks(); mock.storage.local.get.mockImplementation(ownerGet);
  mock.storage.local.set.mockImplementation(async (values: Record<string, unknown>) => { Object.assign(state, structuredClone(values)); });
  nativePermissions = createNativePermissions();
  const broker = createBrowserPermissionBroker(nativePermissions, { getInstallTimePermissions: () => [] });
  const reservations = createBrowserPermissionReservationCoordinator({
    get: async () => structuredClone(session),
    set: async values => { Object.assign(session, structuredClone(values)); },
    remove: async keys => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        if (failRelease && key.startsWith('nsp.optional-permission-reservation.')) throw new Error('private native session release detail');
        delete session[key];
      }
    },
  });
  executor = new FeatureStorageMutationExecutor(mock.storage.local, definitions, permissions => broker.contains(permissions), []);
  mock.runtime.sendMessage.mockImplementation(request => runFeatureStorageMutationInBackground(request, { id: mock.runtime.id }, executor));
  service = createFeatureActivationService({ definitions, permissionBroker: broker, permissionReservations: reservations,
    readToggles: async () => ({ ...(state.featureToggles as Record<string, boolean> | undefined) }) });
});
describe('preset outcome survives a real reservation release failure', () => {
  it('retains acknowledged verified commit and usable receipt, exposing only bounded cleanup metadata', async () => {
    const p = await service.previewFeaturePreset({ writer: true });
    failRelease = true;
    const result = await service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true });
    expect(result).toMatchObject({ kind: 'commit', status: 'applied', acknowledged: true, verification: 'verified', cleanupWarning: 'reservation-release-failed' });
    expect(result.receiptToken).toEqual(expect.any(String));
    expect(isFeaturePresetResult(result)).toBe(true);
    expect(state.featureToggles).toEqual({ writer: true }); expect(mock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(Object.keys(result).sort()).toEqual(['acknowledged', 'cleanupWarning', 'kind', 'receiptToken', 'status', 'verification']);
    expect(await service.previewFeaturePresetRestore(result.receiptToken!)).toMatchObject({ kind: 'preview', slots: [{ featureId: 'writer', before: true, after: null }] });
    await expect(service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true })).rejects.toThrow(/expired|unavailable/);
    expect(mock.storage.local.set).toHaveBeenCalledTimes(1); expect(nativePermissions.remove).not.toHaveBeenCalled();
  });
  it('keeps acknowledged commit with unknown verification separate from cleanup warning', async () => {
    const p = await service.previewFeaturePreset({ writer: true }); failRelease = true;
    mock.storage.local.set.mockImplementationOnce(async values => { Object.assign(state, structuredClone(values)); mock.storage.local.get.mockRejectedValueOnce(new Error('verification read unavailable')); });
    expect(await service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true })).toEqual({
      kind: 'commit', status: 'applied', verification: 'unknown', acknowledged: true, cleanupWarning: 'reservation-release-failed',
    });
  });
  it('keeps a lost committed reply uncertain with no receipt or replay despite release failure', async () => {
    const p = await service.previewFeaturePreset({ writer: true }); failRelease = true;
    mock.runtime.sendMessage.mockImplementationOnce(async request => { await runFeatureStorageMutationInBackground(request, { id: mock.runtime.id }, executor); throw new Error('lost runtime reply'); });
    expect(await service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true })).toEqual({
      kind: 'commit', status: 'uncertain', verification: 'unknown', acknowledged: false, cleanupWarning: 'reservation-release-failed',
    });
    expect(mock.storage.local.set).toHaveBeenCalledTimes(1); expect(nativePermissions.remove).not.toHaveBeenCalled();
  });
  it('preserves original precommit failure when reservation cleanup also fails', async () => {
    const p = await service.previewFeaturePreset({ writer: true }); failRelease = true;
    state.featureSettings = { future: { value: 'newer' } };
    await expect(service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true })).rejects.toThrow(/preferences changed/);
    expect(mock.storage.local.set).not.toHaveBeenCalled(); expect(nativePermissions.remove).not.toHaveBeenCalled();
    expect(granted).toBe(true); expect(Object.keys(session).some(key => key.startsWith('nsp.optional-permission-reservation.'))).toBe(true);
  });
  it.each([false, true])('keeps a rejected native set uncertain (committed before rejection: %s)', async committed => {
    const p = await service.previewFeaturePreset({ writer: true }); failRelease = true;
    mock.storage.local.set.mockImplementationOnce(async values => {
      if (committed) Object.assign(state, structuredClone(values));
      throw new Error('native set acknowledgement unavailable');
    });
    expect(await service.applyFeaturePresetFromUserGesture(p, { confirmActivation: () => true })).toEqual({
      kind: 'commit', status: 'uncertain', verification: 'unknown', acknowledged: false, cleanupWarning: 'reservation-release-failed',
    });
    expect(mock.storage.local.set).toHaveBeenCalledTimes(1); expect(nativePermissions.remove).not.toHaveBeenCalled();
    expect(state.featureToggles).toEqual(committed ? { writer: true } : undefined);
  });
  it('does not invent a cleanup warning when no reservation was required', async () => {
    state.featureToggles = { writer: true }; granted = true;
    const p = await service.previewFeaturePreset({ writer: true });
    // This preview has no enabling permissions and creates no reservation; no warning is invented.
    failRelease = true;
    expect(await service.applyFeaturePresetFromUserGesture(p)).toEqual({ kind: 'commit', status: 'unchanged', verification: 'verified', acknowledged: false });
    expect(mock.storage.local.set).not.toHaveBeenCalled();
  });
  it('retains legacy activation rejection on postcommit release failure', async () => {
    failRelease = true;
    await expect(service.setFeatureEnabledFromUserGesture('writer', true, {}, { confirmActivation: () => true })).rejects.toThrow('private native session release detail');
    expect((state.featureToggles as Record<string, boolean>).writer).toBe(true);
  });
  it('validates only the bounded additive cleanup code without loosening commit invariants', () => {
    const valid = { kind: 'commit', status: 'applied', acknowledged: true, verification: 'verified', receiptToken: 'preset-123', cleanupWarning: 'reservation-release-failed' };
    expect(isFeaturePresetResult(valid)).toBe(true);
    expect(isFeatureStorageMutationResponse({ source: FEATURE_STORAGE_MUTATION_SOURCE, schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION, correlationId: 'test-1', ok: true, presetResult: valid })).toBe(true);
    for (const cleanupWarning of ['arbitrary-private-error', {}, null, 42]) expect(isFeaturePresetResult({ ...valid, cleanupWarning })).toBe(false);
    expect(isFeaturePresetResult({ ...valid, status: 'uncertain', acknowledged: false, verification: 'unknown' })).toBe(false);
    expect(isFeaturePresetResult({ ...valid, acknowledged: false })).toBe(false);
    expect(isFeaturePresetResult({ ...valid, snapshot: { account: 'private' } })).toBe(false);
  });
});
