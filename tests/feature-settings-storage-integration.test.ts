import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: { id: 'netsuite-powertoys-settings-test' },
  storage: { local: { get: vi.fn(), set: vi.fn() } },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import {
  FEATURE_SETTINGS_STORAGE_KEY,
  FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  FEATURE_TOGGLES_STORAGE_KEY,
} from '../src/core/storage/feature-storage-keys';
import type { FeatureSettingsMigrationDefinition } from '../src/platform/runtime/feature-settings-migration';

const FEATURE_ID = 'in-search-preview';
const activationDefinitions: readonly FeatureActivationDefinition[] = [
  { id: FEATURE_ID, requiredFeatureIds: [], riskLevel: 'read' },
];
const settingsDefinitions: readonly FeatureSettingsMigrationDefinition[] = [
  {
    id: FEATURE_ID,
    settingDefinitions: [{
      control: 'select',
      defaultValue: 'docked',
      key: 'previewMode',
      labelKey: 'previewModeLabel',
      options: [
        { labelKey: 'dockedLabel', value: 'docked' },
        { labelKey: 'splitLabel', value: 'split' },
      ],
    }],
    contract: {
      version: 1,
      migrations: [{
        fromVersion: 0,
        toVersion: 1,
        operations: [{ type: 'set-default', key: 'previewMode' }],
      }],
    },
  },
];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createHarness(initial: Record<string, unknown> = {}) {
  let state = clone(initial);
  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (keys === undefined) return clone(state);
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(
        requested
          .filter((key) => Object.prototype.hasOwnProperty.call(state, key))
          .map((key) => [key, clone(state[key])]),
      );
    }),
    set: vi.fn(async (updates: Record<string, unknown>) => {
      state = { ...state, ...clone(updates) };
    }),
  };
  return { read: () => clone(state), storage };
}

function createExecutor(harness: ReturnType<typeof createHarness>) {
  return new FeatureStorageMutationExecutor(
    harness.storage,
    activationDefinitions,
    async () => true,
    settingsDefinitions,
  );
}

describe('versioned settings storage broker', () => {
  beforeEach(() => vi.clearAllMocks());

  it('runs the legacy fusion before the declarative module migration without overwriting it', async () => {
    const harness = createHarness({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { preservedUnknown: 'keep' },
      },
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        [FEATURE_ID]: true,
        'saved-search-split-view': true,
      },
    });
    const executor = createExecutor(harness);

    await executor.execute({ type: 'feature.migrate' });

    expect(harness.read()).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { previewMode: 'split', preservedUnknown: 'keep' },
      },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    });
    expect(harness.storage.set).toHaveBeenCalledTimes(1);
  });

  it('migrates imported settings as v0 while preserving explicit and unknown values', async () => {
    const harness = createHarness();
    const executor = createExecutor(harness);

    await executor.execute({
      approvedRiskFeatureIds: [],
      featureSettings: {
        [FEATURE_ID]: { previewMode: 'split', preservedUnknown: true },
      },
      featureToggles: { [FEATURE_ID]: true },
      type: 'feature.activation-state-replace',
    });

    expect(harness.read()).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { previewMode: 'split', preservedUnknown: true },
      },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
    });
  });

  it('does not rewrite a future settings version or its feature data', async () => {
    const initial = {
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { futureOnly: 'value', previewMode: 'split' },
      },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 2 },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: { [FEATURE_ID]: true },
    };
    const harness = createHarness(initial);
    const executor = createExecutor(harness);

    await expect(executor.execute({ type: 'feature.migrate' })).resolves.toMatchObject({
      featureSettings: initial[FEATURE_SETTINGS_STORAGE_KEY],
      featureSettingsVersions: { [FEATURE_ID]: 2 },
    });
    expect(harness.read()).toEqual(initial);
    expect(harness.storage.set).not.toHaveBeenCalled();

    await expect(executor.execute({
      featureId: FEATURE_ID,
      settingKey: 'previewMode',
      type: 'feature.setting-set',
      value: 'docked',
    })).rejects.toThrow('cannot be changed');
    expect(harness.read()).toEqual(initial);
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('validates new values from manifest settings and initializes the version atomically', async () => {
    const harness = createHarness();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      featureId: FEATURE_ID,
      settingKey: 'previewMode',
      type: 'feature.setting-set',
      value: 'unsupported',
    })).rejects.toThrow('invalid value');
    expect(harness.storage.set).not.toHaveBeenCalled();

    await executor.execute({
      featureId: FEATURE_ID,
      settingKey: 'previewMode',
      type: 'feature.setting-set',
      value: 'split',
    });
    expect(harness.read()).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: { [FEATURE_ID]: { previewMode: 'split' } },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
    });
  });

  it('resets settings and their version marker together', async () => {
    const harness = createHarness({
      [FEATURE_SETTINGS_STORAGE_KEY]: { [FEATURE_ID]: { previewMode: 'split' } },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    });
    const executor = createExecutor(harness);

    await executor.execute({ featureId: FEATURE_ID, type: 'feature.settings-reset' });

    expect(harness.read()[FEATURE_SETTINGS_STORAGE_KEY]).toEqual({});
    expect(harness.read()[FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]).toEqual({});
  });

  it('runs a settings-only migration without rewriting toggle state', async () => {
    const harness = createHarness({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { preservedUnknown: 'keep' },
      },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: { [FEATURE_ID]: true },
    });
    const executor = createExecutor(harness);

    await executor.execute({ type: 'feature.migrate' });

    expect(harness.storage.set).toHaveBeenCalledWith({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [FEATURE_ID]: { previewMode: 'docked', preservedUnknown: 'keep' },
      },
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
    });
    expect(harness.read()[FEATURE_TOGGLES_STORAGE_KEY]).toEqual({ [FEATURE_ID]: true });
  });

  it('rejects an unknown manifest setting without rewriting storage', async () => {
    const harness = createHarness();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      featureId: FEATURE_ID,
      settingKey: 'unknownSetting',
      type: 'feature.setting-set',
      value: true,
    })).rejects.toThrow('Unknown setting');

    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.read()).toEqual({});
  });

  it.each([
    { label: 'future', marker: 2, storedSettings: true },
    { label: 'invalid', marker: 'one', storedSettings: false },
  ])('rejects reset for a $label settings version without normalizing it', async ({ marker, storedSettings }) => {
    const initial = {
      ...(storedSettings
        ? { [FEATURE_SETTINGS_STORAGE_KEY]: { [FEATURE_ID]: { previewMode: 'split' } } }
        : {}),
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: marker },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    };
    const harness = createHarness(initial);
    const executor = createExecutor(harness);

    await expect(executor.execute({
      featureId: FEATURE_ID,
      type: 'feature.settings-reset',
    })).rejects.toThrow('cannot be changed');

    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.read()).toEqual(initial);
  });

  it('clears an orphaned current version marker without inventing settings', async () => {
    const harness = createHarness({
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: { [FEATURE_ID]: 1 },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    });
    const executor = createExecutor(harness);

    await executor.execute({ featureId: FEATURE_ID, type: 'feature.settings-reset' });

    expect(harness.storage.set).toHaveBeenCalledWith({
      [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: {},
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    });
    expect(harness.read()[FEATURE_SETTINGS_STORAGE_KEY]).toBeUndefined();
  });

  it('treats reset of an absent settings state as an idempotent no-op', async () => {
    const harness = createHarness();
    const executor = createExecutor(harness);

    const snapshot = await executor.execute({
      featureId: FEATURE_ID,
      type: 'feature.settings-reset',
    });

    expect(snapshot.featureSettings).toEqual({});
    expect(snapshot.featureSettingsVersions).toEqual({});
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('fails closed when a setting initialization discovers an incomplete migration contract', async () => {
    const incompleteDefinitions: readonly FeatureSettingsMigrationDefinition[] = [{
      id: FEATURE_ID,
      settingDefinitions: settingsDefinitions[0].settingDefinitions,
      contract: {
        version: 2,
        migrations: [{
          fromVersion: 0,
          toVersion: 1,
          operations: [{ type: 'set-default', key: 'previewMode' }],
        }],
      },
    }];
    const harness = createHarness();
    const executor = new FeatureStorageMutationExecutor(
      harness.storage,
      activationDefinitions,
      async () => true,
      incompleteDefinitions,
    );

    await expect(executor.execute({
      featureId: FEATURE_ID,
      settingKey: 'previewMode',
      type: 'feature.setting-set',
      value: 'split',
    })).rejects.toThrow('cannot be changed');

    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.read()).toEqual({});
  });
});
