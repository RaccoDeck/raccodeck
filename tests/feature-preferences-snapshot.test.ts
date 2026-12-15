import { beforeEach, describe, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ value: {} as Record<string, unknown>, get: vi.fn(), set: vi.fn(), send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { sendMessage: fixture.send }, storage: { local: { get: (...args: unknown[]) => fixture.get(...args), set: (...args: unknown[]) => fixture.set(...args) } } } }));
import { getFeaturePreferencesSnapshot, getFeatureSettings, getFeatureToggles, getMigratedFeaturePreferencesSnapshot, isFeaturePreferenceChannelClosed, FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';

const executor = new FeatureStorageMutationExecutor({ get: (...args: unknown[]) => fixture.get(...args), set: (...args: unknown[]) => fixture.set(...args) });
let disposeLocal: () => void;
beforeEach(() => {
  disposeLocal = installLocalFeatureStorageMutationExecutor(mutation => executor.execute(mutation));
  fixture.send.mockReset();
  fixture.value = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION };
  fixture.get.mockReset().mockImplementation(async () => ({ ...fixture.value }));
  fixture.set.mockReset().mockImplementation(async (values: object) => { Object.assign(fixture.value, values); });
});
describe('strict UI preference snapshot through actual migration/storage', () => {
  it('reads both preference keys together after migration, preserving explicit and unknown valid settings', async () => {
    fixture.value.featureToggles = { 'command-palette': true, 'future-owner': false };
    fixture.value.featureSettings = { 'future-owner': { future: 'kept', count: 3, flag: false } };
    expect(await getFeaturePreferencesSnapshot()).toEqual({ toggles: fixture.value.featureToggles, settings: fixture.value.featureSettings });
    expect(fixture.get.mock.calls.at(-1)?.[0]).toEqual(['featureToggles', 'featureSettings', 'featureSettingsVersions', 'featureToggleMigrationVersion']);
  });
  it('accepts absent keys as verified empty maps', async () => {
    expect(await getFeaturePreferencesSnapshot()).toEqual({ toggles: {}, settings: {} });
  });
  it('propagates migration failure instead of manufacturing empty preferences', async () => {
    fixture.get.mockRejectedValue(new Error('Synthetic unavailable storage'));
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Synthetic unavailable storage');
  });
  it('propagates the final read failure after successful migration', async () => {
    fixture.value = { featureToggles: { 'future-owner': true } };
    fixture.get.mockResolvedValueOnce({ ...fixture.value }).mockResolvedValueOnce({ ...fixture.value }).mockRejectedValue(new Error('Synthetic final read failure'));
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Synthetic final read failure');
  });
  it('reads already-current data without waking the mutation listener', async () => {
    disposeLocal();
    fixture.value.featureSettings = { 'in-search-preview': { previewMode: 'docked' } };
    const { featureSettingsMigrationDefinitions } = await import('../src/core/feature-runtime-metadata');
    const version = featureSettingsMigrationDefinitions.find(definition => definition.id === 'in-search-preview')!.contract.version;
    fixture.value.featureSettingsVersions = { 'in-search-preview': version };
    expect((await getFeaturePreferencesSnapshot()).settings).toEqual(fixture.value.featureSettings);
    expect(fixture.send).not.toHaveBeenCalled();
    expect(fixture.get).toHaveBeenCalledOnce();
  });
  it.each([true, false])('checks storage once after the migration reply is lost (committed=%s)', async committed => {
    disposeLocal();
    fixture.value = { featureToggles: { 'future-owner': false } };
    fixture.send.mockImplementationOnce(async () => {
      if (committed) fixture.value.featureToggleMigrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
      throw new Error('A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received');
    });
    const read = getFeaturePreferencesSnapshot();
    if (committed) await expect(read).resolves.toEqual({ toggles: { 'future-owner': false }, settings: {} });
    else await expect(read).rejects.toThrow('message channel closed');
    expect(fixture.send).toHaveBeenCalledOnce();
    expect(fixture.get).toHaveBeenCalledTimes(2);
  });
  it('rechecks only storage while the original migration is unconfirmed', async () => {
    disposeLocal();
    fixture.value = { featureToggles: { 'future-owner': false } };
    expect(await getMigratedFeaturePreferencesSnapshot()).toBeUndefined();
    fixture.send.mockRejectedValue(new Error('The message port closed before a response was received.'));
    const error = await getFeaturePreferencesSnapshot().catch(reason => reason);
    expect(isFeaturePreferenceChannelClosed(error)).toBe(true);
    expect(isFeaturePreferenceChannelClosed(new Error('Permission denied'))).toBe(false);
    expect(await getMigratedFeaturePreferencesSnapshot()).toBeUndefined();
    fixture.value.featureToggleMigrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
    expect(await getMigratedFeaturePreferencesSnapshot()).toEqual({ toggles: { 'future-owner': false }, settings: {} });
    expect(fixture.send).toHaveBeenCalledOnce();
  });
  it('requires module settings migration even when the global marker is current', async () => {
    disposeLocal();
    fixture.value.featureSettings = { 'in-search-preview': { previewMode: 'docked' } };
    fixture.send.mockRejectedValue(new Error('The message port closed before a response was received.'));
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('message port closed');
    expect(fixture.send).toHaveBeenCalledOnce();
  });
  it.each(['late commit', 'document replaced', 'unconfirmed'] as const)('observes storage after a lost reply: %s', async outcome => {
    disposeLocal();
    vi.useFakeTimers();
    try {
      fixture.value = { featureToggles: { 'future-owner': false } };
      fixture.send.mockRejectedValue(new Error('The message port closed before a response was received.'));
      let current = true;
      const reading = getFeaturePreferencesSnapshot(() => current).then(
        value => value, (error: Error) => error.message,
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.send).toHaveBeenCalledOnce();
      const readsBeforeDelay = fixture.get.mock.calls.length;
      if (outcome === 'document replaced') current = false;
      if (outcome === 'late commit') fixture.value.featureToggleMigrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
      await vi.runAllTimersAsync();
      if (outcome === 'late commit') {
        expect(await reading).toEqual({ toggles: { 'future-owner': false }, settings: {} });
      } else {
        expect(await reading).toMatch(/message port closed/);
      }
      const extraReads = fixture.get.mock.calls.length - readsBeforeDelay;
      if (outcome === 'document replaced') expect(extraReads).toBe(0);
      if (outcome === 'unconfirmed') expect(extraReads).toBe(3);
      expect(fixture.send).toHaveBeenCalledOnce();
      expect(fixture.set).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('does not request migration when the calling document has already retired', async () => {
    disposeLocal();
    fixture.value = { featureToggles: { 'future-owner': false } };
    await expect(getFeaturePreferencesSnapshot(() => false)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fixture.send).not.toHaveBeenCalled();
  });
  it('retains explicit off switches when another preference map is malformed', async () => {
    disposeLocal();
    fixture.value.featureToggles = { 'future-owner': false };
    fixture.value.featureSettings = { unrelated: null };
    expect(await getFeatureToggles()).toEqual({ 'future-owner': false });
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Invalid preference snapshot');
    fixture.value.featureToggles = { bad: 'invalid' };
    fixture.value.featureSettings = { unrelated: { label: 'keep' } };
    expect(await getFeatureSettings()).toEqual({ unrelated: { label: 'keep' } });
    await expect(getFeaturePreferencesSnapshot()).rejects.toThrow('Invalid preference snapshot');
    expect(fixture.send).not.toHaveBeenCalled();
  });
  it.each([100, -1, 0.5, 'unknown', null])('preserves a blocked owner and isolates its version %j from other modules', async version => {
    disposeLocal();
    fixture.value.featureToggles = { enabled: true, disabled: false };
    fixture.value.featureSettings = { 'in-search-preview': { future: 'kept' }, other: { mode: 'existing' } };
    fixture.value.featureSettingsVersions = { 'in-search-preview': version };
    const stored = structuredClone(fixture.value);
    const expected = { toggles: stored.featureToggles, settings: stored.featureSettings };
    expect(await getFeatureToggles()).toEqual(expected.toggles);
    expect(await getFeatureSettings()).toEqual(expected.settings);
    expect(await getMigratedFeaturePreferencesSnapshot()).toEqual(expected);
    expect(await getFeaturePreferencesSnapshot()).toEqual(expected);
    expect(fixture.value).toEqual(stored);
    expect(fixture.send).not.toHaveBeenCalled();
    expect(fixture.set).not.toHaveBeenCalled();
  });
  it('migrates an eligible owner alongside a blocked owner, then reads without another mutation', async () => {
    fixture.value.featureToggles = { enabled: true, disabled: false };
    fixture.value.featureSettings = { 'in-search-preview': { future: 'kept' }, 'field-id-overlay': {} };
    fixture.value.featureSettingsVersions = { 'in-search-preview': 100 };
    expect(await getMigratedFeaturePreferencesSnapshot()).toBeUndefined();
    const migrated = await getFeaturePreferencesSnapshot();
    expect(migrated.toggles).toEqual({ enabled: true, disabled: false });
    expect(migrated.settings['in-search-preview']).toEqual({ future: 'kept' });
    expect(fixture.value.featureSettingsVersions).toMatchObject({ 'in-search-preview': 100, 'field-id-overlay': expect.any(Number) });
    expect(await getFeaturePreferencesSnapshot()).toEqual(migrated);
    expect(fixture.set).toHaveBeenCalledOnce();
  });
  it('normalizes malformed values through the existing migration before returning a strict snapshot', async () => {
    fixture.value = { featureToggles: { 'future-owner': false, bad: 'invalid' },
      featureSettings: { unrelated: { label: 'keep', bad: { nested: true } } } };
    expect(await getMigratedFeaturePreferencesSnapshot()).toBeUndefined();
    expect(fixture.set).not.toHaveBeenCalled();
    const migrated = await getFeaturePreferencesSnapshot();
    expect(migrated).toEqual({ toggles: { 'future-owner': false }, settings: { unrelated: { label: 'keep' } } });
    expect(fixture.set).toHaveBeenCalledOnce();
    expect(await getFeatureSettings()).toEqual(migrated.settings);
    expect(await getFeatureToggles()).toEqual(migrated.toggles);
    expect(fixture.set).toHaveBeenCalledOnce();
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
