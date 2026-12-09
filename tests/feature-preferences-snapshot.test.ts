import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ value: {} as Record<string, unknown>, get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: (...args: unknown[]) => fixture.get(...args), set: (...args: unknown[]) => fixture.set(...args) } } } }));
import { getFeaturePreferencesSnapshot, FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';

const executor = new FeatureStorageMutationExecutor({ get: (...args: unknown[]) => fixture.get(...args), set: (...args: unknown[]) => fixture.set(...args) });
installLocalFeatureStorageMutationExecutor(mutation => executor.execute(mutation));
beforeEach(() => {
  fixture.value = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION };
  fixture.get.mockReset().mockImplementation(async () => ({ ...fixture.value }));
  fixture.set.mockReset().mockImplementation(async (values: object) => { Object.assign(fixture.value, values); });
});
describe('strict UI preference snapshot through actual migration/storage', () => {
  it('reads both preference keys together after migration, preserving explicit and unknown valid settings', async () => {
    fixture.value.featureToggles = { 'command-palette': true, 'future-owner': false };
    fixture.value.featureSettings = { 'future-owner': { future: 'kept', count: 3, flag: false } };
    expect(await getFeaturePreferencesSnapshot()).toEqual({ toggles: fixture.value.featureToggles, settings: fixture.value.featureSettings });
    expect(fixture.get.mock.calls.at(-1)?.[0]).toEqual(['featureToggles', 'featureSettings']);
  });
  it('accepts absent keys as verified empty maps', async () => {
    expect(await getFeaturePreferencesSnapshot()).toEqual({ toggles: {}, settings: {} });
  });
  it('propagates migration failure instead of manufacturing empty preferences', async () => {
    fixture.get.mockRejectedValue(new Error('Synthetic unavailable storage'));
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Synthetic unavailable storage');
  });
  it('propagates the final read failure after successful migration', async () => {
    fixture.get.mockResolvedValueOnce({ ...fixture.value }).mockRejectedValue(new Error('Synthetic final read failure'));
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Synthetic final read failure');
  });
  it.each([
    { featureToggles: [] }, { featureToggles: { future: 'sensitive-malformed-value' } },
    { featureSettings: [] }, { featureSettings: { future: null } },
    { featureSettings: { future: { nested: { private: 'sensitive-malformed-value' } } } },
    { featureSettings: { future: { number: Number.NaN } } },
  ])('rejects malformed maps without exposing stored values: %j', async (invalid) => {
    Object.assign(fixture.value, invalid);
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Invalid preference snapshot');
  });
});
