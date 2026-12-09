import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'netsuite-powertoys-test',
    sendMessage: vi.fn(),
  },
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({
  browser: browserMock,
}));

import {
  FEATURE_STORAGE_MUTATION_MAX_BYTES,
  FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
  FEATURE_STORAGE_MUTATION_SOURCE,
  createFeatureStorageMutationRequest,
  isFeatureStorageMutationResponse,
} from '../src/core/messaging/feature-storage-mutations';
import {
  FeatureStorageMutationExecutor,
  runFeatureStorageMutationInBackground,
  type FeatureOptionalPermissionChecker,
} from '../src/core/storage/feature-storage-background';
import {
  FEATURE_SETTINGS_STORAGE_KEY,
  FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  FEATURE_TOGGLES_STORAGE_KEY,
} from '../src/core/storage/feature-storage-keys';
import { runFeatureStorageMutation } from '../src/core/storage/feature-storage-client';
import type { FeatureActivationDefinition } from '../src/core/feature-activation-policy';
import {
  createDefaultAccountSwitcherGroupingConfig,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
} from '../src/modules/account-switcher-grouping/config';
import { UI_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../src/core/storage/ui-language-preference-schema';
import { tabGroupingManifest } from '../src/modules/tab-grouping/module.manifest';
import { isFeatureSupported } from '../src/core/browser/capabilities';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import { disableFeaturesMissingBrowserPermissions } from '../src/core/permissions/background-permission-reconciler';

const ACCOUNT_SWITCHER_GROUPING_FEATURE_ID = 'role-account-switcher';
const ACCOUNT_SWITCHER_GROUPING_SETTING_KEY = 'configJson';

const TEST_ACTIVATION_DEFINITIONS: readonly FeatureActivationDefinition[] = [
  ...Array.from({ length: 50 }, (_, index) => ({
    id: `feature-${index.toString().padStart(2, '0')}`,
    requiredFeatureIds: [],
    riskLevel: 'read' as const,
  })),
  ...[
    'after-replace',
    'command-center',
    'first-feature',
    'new-feature',
    'replacement-feature',
    'round-trip-feature',
    'script-file-lab',
    'second-feature',
    'small-delta',
  ].map((id) => ({ id, requiredFeatureIds: [], riskLevel: 'read' as const })),
  {
    id: 'launcher-tool',
    requiredFeatureIds: ['command-center'],
    riskLevel: 'read',
  },
  {
    id: 'browser-menu',
    optionalPermissions: ['contextMenus'],
    requiredFeatureIds: [],
    riskLevel: 'read',
  },
  { id: 'write-tool', requiredFeatureIds: [], riskLevel: 'write' },
];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createStorage(initial: Record<string, unknown> = {}) {
  let state = clone(initial);
  let nextGetError: Error | undefined;
  let nextSetError: Error | undefined;

  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (nextGetError) {
        const error = nextGetError;
        nextGetError = undefined;
        throw error;
      }
      if (keys === undefined) return clone(state);
      const requestedKeys = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(
        requestedKeys
          .filter((key) => Object.prototype.hasOwnProperty.call(state, key))
          .map((key) => [key, clone(state[key])]),
      );
    }),
    set: vi.fn(async (updates: Record<string, unknown>) => {
      if (nextSetError) {
        const error = nextSetError;
        nextSetError = undefined;
        throw error;
      }
      state = { ...state, ...clone(updates) };
    }),
  };

  return {
    failNextGet(error = new Error('storage read failed')) {
      nextGetError = error;
    },
    failNextSet(error = new Error('storage write failed')) {
      nextSetError = error;
    },
    readState() {
      return clone(state);
    },
    storage,
  };
}

function createExecutor(
  harness: ReturnType<typeof createStorage>,
  definitions: readonly FeatureActivationDefinition[] = TEST_ACTIVATION_DEFINITIONS,
  optionalPermissionChecker: FeatureOptionalPermissionChecker = async () => true,
): FeatureStorageMutationExecutor {
  return new FeatureStorageMutationExecutor(
    harness.storage,
    definitions,
    optionalPermissionChecker,
  );
}

function favoriteToggleMutation(groupKey: string) {
  return {
    fallbackConfig: serializeAccountSwitcherGroupingConfig({
      ...createDefaultAccountSwitcherGroupingConfig(),
      favorites: [groupKey],
    }),
    groupKey,
    type: 'account-grouping.favorite-toggle' as const,
  };
}

function readFavoritesFromSettings(
  featureSettings: Record<string, Record<string, unknown>> | undefined,
): string[] {
  const configJson = featureSettings?.[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID]?.[
    ACCOUNT_SWITCHER_GROUPING_SETTING_KEY
  ];
  return parseAccountSwitcherGroupingConfigJson(configJson)?.favorites ?? [];
}

function readStoredFavorites(harness: ReturnType<typeof createStorage>): string[] {
  const state = harness.readState();
  return readFavoritesFromSettings(
    state[FEATURE_SETTINGS_STORAGE_KEY] as
      | Record<string, Record<string, unknown>>
      | undefined,
  );
}

describe('feature storage mutation broker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retains a real validated Chromium import when its permission owner is unavailable on Firefox', async () => {
    const nativeContains = vi.fn(async () => true);
    const broker = createBrowserPermissionBroker({ contains: nativeContains }, { getInstallTimePermissions: () => [] });
    const harness = createStorage({ [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION });
    const executor = new FeatureStorageMutationExecutor(harness.storage, [tabGroupingManifest], permissions => broker.contains(permissions), []);
    await executor.execute({
      approvedRiskFeatureIds: ['tab-grouping'],
      featureSettings: { 'tab-grouping': { useAccountInitials: false, importedFutureSetting: 'keep this value' } },
      featureToggles: { 'tab-grouping': true },
      type: 'feature.activation-state-replace',
    });
    expect(nativeContains).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
    const importedState = harness.readState();
    harness.storage.set.mockClear(); nativeContains.mockClear();
    const snapshot = await executor.execute({ type: 'feature.migrate' });
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => {
      const next = await executor.execute({ approvedRiskFeatureIds: [], type: 'feature.activation-merge', updates });
      return { toggles: next.featureToggles };
    });
    const firefox = { chromium: false, firefox: true, safari: false };
    await expect(disableFeaturesMissingBrowserPermissions(snapshot.featureToggles, firefox, {
      containsPermissions: permissions => broker.contains(permissions), definitions: [tabGroupingManifest], disableFeatures,
      knownRevokedPermissions: ['tabGroups'],
    })).resolves.toEqual({ 'tab-grouping': true });
    expect(isFeatureSupported(tabGroupingManifest.browserSupport, firefox)).toBe(false);
    expect(nativeContains).not.toHaveBeenCalled(); expect(disableFeatures).not.toHaveBeenCalled();
    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.readState()).toEqual(importedState);
  });

  it('preserves stored explicit false and legacy unknown preferences/settings during unsupported reconciliation', async () => {
    const initial = {
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'tab-grouping': false, 'legacy-unknown-on': true, 'legacy-unknown-off': false },
      [FEATURE_SETTINGS_STORAGE_KEY]: { 'tab-grouping': { futurePreference: 'exact imported value' }, 'legacy-unknown-on': { oldOption: false } },
    };
    const harness = createStorage(initial);
    const checker = vi.fn(async () => false);
    const executor = new FeatureStorageMutationExecutor(harness.storage, [tabGroupingManifest], checker, []);
    const snapshot = await executor.execute({ type: 'feature.migrate' });
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => {
      const next = await executor.execute({ approvedRiskFeatureIds: [], type: 'feature.activation-merge', updates });
      return { toggles: next.featureToggles };
    });
    await expect(disableFeaturesMissingBrowserPermissions(snapshot.featureToggles, { chromium: false, firefox: true, safari: false }, {
      containsPermissions: checker, definitions: [tabGroupingManifest], disableFeatures,
    })).resolves.toEqual(initial[FEATURE_TOGGLES_STORAGE_KEY]);
    expect(checker).not.toHaveBeenCalled(); expect(disableFeatures).not.toHaveBeenCalled();
    expect(harness.storage.set).not.toHaveBeenCalled(); expect(harness.readState()).toEqual(initial);
  });

  it('atomically disables the real supported owner on authoritative Chromium revocation while preserving unknown state', async () => {
    const initial = {
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'tab-grouping': true, 'legacy-unknown-on': true, 'legacy-unknown-off': false },
      [FEATURE_SETTINGS_STORAGE_KEY]: { 'tab-grouping': { futurePreference: 'retain' }, 'legacy-unknown-on': { oldOption: false } },
    };
    const harness = createStorage(initial);
    const nativeContains = vi.fn(async () => true);
    const broker = createBrowserPermissionBroker({ contains: nativeContains }, { getInstallTimePermissions: () => [] });
    const executor = new FeatureStorageMutationExecutor(harness.storage, [tabGroupingManifest], permissions => broker.contains(permissions), []);
    const snapshot = await executor.execute({ type: 'feature.migrate' });
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => {
      const next = await executor.execute({ approvedRiskFeatureIds: [], type: 'feature.activation-merge', updates });
      return { toggles: next.featureToggles };
    });
    await expect(disableFeaturesMissingBrowserPermissions(snapshot.featureToggles, { chromium: true, firefox: false, safari: false }, {
      containsPermissions: permissions => broker.contains(permissions), definitions: [tabGroupingManifest], disableFeatures,
      knownRevokedPermissions: ['tabGroups'],
    })).resolves.toEqual({ ...initial[FEATURE_TOGGLES_STORAGE_KEY], 'tab-grouping': false });
    expect(disableFeatures).toHaveBeenCalledExactlyOnceWith({ 'tab-grouping': false });
    expect(nativeContains).not.toHaveBeenCalled();
    expect(harness.storage.set).toHaveBeenCalledOnce();
    expect(harness.readState()[FEATURE_SETTINGS_STORAGE_KEY]).toEqual(initial[FEATURE_SETTINGS_STORAGE_KEY]);
  });

  it('persists a validated global UI language without changing feature state', async () => {
    const harness = createStorage({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'command-center': true },
    });
    const executor = createExecutor(harness);

    const snapshot = await executor.execute({ type: 'ui.language-set', value: 'fr' });

    expect(harness.readState()[UI_LANGUAGE_PREFERENCE_STORAGE_KEY]).toBe('fr');
    expect(snapshot.featureToggles).toEqual({ 'command-center': true });
    expect(harness.storage.set).toHaveBeenCalledWith({
      [UI_LANGUAGE_PREFERENCE_STORAGE_KEY]: 'fr',
    });
  });

  it('rejects unsupported UI languages at the mutation boundary', () => {
    expect(() => createFeatureStorageMutationRequest({
      type: 'ui.language-set',
      value: 'de',
    } as never)).toThrow('Feature storage mutation payload is invalid');
  });

  it('preserves 50 distinct concurrent toggle mutations without losing updates', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        executor.execute({
          approvedRiskFeatureIds: [],
          type: 'feature.activation-merge',
          updates: { [`feature-${index.toString().padStart(2, '0')}`]: index % 2 === 0 },
        }),
      ),
    );

    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toMatchObject(
      Object.fromEntries(
        Array.from({ length: 50 }, (_, index) => [
          `feature-${index.toString().padStart(2, '0')}`,
          index % 2 === 0,
        ]),
      ),
    );
  });

  it('preserves concurrent settings mutations without losing updates', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await Promise.all(
      Array.from({ length: 40 }, (_, index) =>
        executor.execute({
          featureId: 'command-center',
          settingKey: `setting-${index}`,
          type: 'feature.setting-set',
          value: index,
        }),
      ),
    );

    expect(harness.readState()[FEATURE_SETTINGS_STORAGE_KEY]).toEqual({
      'command-center': Object.fromEntries(
        Array.from({ length: 40 }, (_, index) => [`setting-${index}`, index]),
      ),
    });
  });

  it('preserves two distinct concurrent account-switcher favorite toggles', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await Promise.all([
      executor.execute(favoriteToggleMutation('account-11111')),
      executor.execute(favoriteToggleMutation('account-22222')),
    ]);

    expect(readStoredFavorites(harness)).toEqual([
      'account-11111',
      'account-22222',
    ]);
  });

  it('applies concurrent toggles for the same account-switcher favorite in FIFO order', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    const [afterFirstToggle, afterSecondToggle] = await Promise.all([
      executor.execute(favoriteToggleMutation('account-11111')),
      executor.execute(favoriteToggleMutation('account-11111')),
    ]);

    expect(readFavoritesFromSettings(afterFirstToggle.featureSettings)).toEqual([
      'account-11111',
    ]);
    expect(readFavoritesFromSettings(afterSecondToggle.featureSettings)).not.toContain(
      'account-11111',
    );
    expect(readStoredFavorites(harness)).not.toContain('account-11111');
  });

  it('merges a quick account-group assignment into the latest stored configuration', async () => {
    const storedConfig = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      favorites: ['account-11111'],
    };
    const harness = createStorage({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        [ACCOUNT_SWITCHER_GROUPING_FEATURE_ID]: {
          [ACCOUNT_SWITCHER_GROUPING_SETTING_KEY]: serializeAccountSwitcherGroupingConfig(storedConfig),
        },
      },
    });
    const executor = createExecutor(harness);
    const fallbackConfig = {
      ...createDefaultAccountSwitcherGroupingConfig(),
      bucketAssignments: { 'account-11111': 'demo' },
    };

    await executor.execute({
      bucketKey: 'demo',
      fallbackConfig: serializeAccountSwitcherGroupingConfig(fallbackConfig),
      groupKey: 'account-11111',
      type: 'account-grouping.bucket-assign',
    });

    const settings = harness.readState()[FEATURE_SETTINGS_STORAGE_KEY] as Record<string, Record<string, unknown>>;
    const config = parseAccountSwitcherGroupingConfigJson(
      settings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID][ACCOUNT_SWITCHER_GROUPING_SETTING_KEY],
    );
    expect(config?.bucketAssignments['account-11111']).toBe('demo');
    expect(config?.favorites).toEqual(['account-11111']);
  });

  it('preserves an account-switcher favorite alongside another feature setting mutation', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await Promise.all([
      executor.execute(favoriteToggleMutation('account-11111')),
      executor.execute({
        featureId: 'command-center',
        settingKey: 'placement',
        type: 'feature.setting-set',
        value: 'top',
      }),
    ]);

    expect(readStoredFavorites(harness)).toEqual(['account-11111']);
    expect(harness.readState()[FEATURE_SETTINGS_STORAGE_KEY]).toMatchObject({
      'command-center': { placement: 'top' },
    });
  });

  it('does not write after an account favorite read failure and recovers the FIFO queue', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    harness.failNextGet();

    await expect(
      executor.execute(favoriteToggleMutation('account-failed')),
    ).rejects.toThrow('storage read failed');
    expect(harness.storage.set).not.toHaveBeenCalled();

    await expect(
      executor.execute(favoriteToggleMutation('account-recovered')),
    ).resolves.toMatchObject({
      featureSettings: {
        [ACCOUNT_SWITCHER_GROUPING_FEATURE_ID]: expect.any(Object),
      },
    });

    expect(readStoredFavorites(harness)).toEqual(['account-recovered']);
    expect(harness.storage.set).toHaveBeenCalledTimes(1);
  });

  it('applies settings reset then set in call order', async () => {
    const harness = createStorage({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'command-center': { obsolete: true, theme: 'old' },
      },
    });
    const executor = createExecutor(harness);

    await Promise.all([
      executor.execute({
        featureId: 'command-center',
        type: 'feature.settings-reset',
      }),
      executor.execute({
        featureId: 'command-center',
        settingKey: 'theme',
        type: 'feature.setting-set',
        value: 'new',
      }),
    ]);

    expect(harness.readState()[FEATURE_SETTINGS_STORAGE_KEY]).toEqual({
      'command-center': { theme: 'new' },
    });
  });

  it('applies state replacement then a later toggle mutation in call order', async () => {
    const harness = createStorage({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'before-replace': true },
    });
    const executor = createExecutor(harness);

    await Promise.all([
      executor.execute({
        approvedRiskFeatureIds: [],
        featureSettings: { 'command-center': { placement: 'top' } },
        featureToggles: { 'replacement-feature': true },
        type: 'feature.activation-state-replace',
      }),
      executor.execute({
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { ['after-replace']: true },
      }),
    ]);

    expect(harness.readState()).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'command-center': { placement: 'top' },
      },
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        'after-replace': true,
        'replacement-feature': true,
      },
    });
  });

  it('continues processing the queue after a rejected storage write', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    harness.failNextSet();

    const rejected = executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['first-feature']: true },
    });
    const recovered = executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['second-feature']: true },
    });

    await expect(rejected).rejects.toThrow('storage write failed');
    await expect(recovered).resolves.toMatchObject({
      featureToggles: { 'second-feature': true },
    });
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toMatchObject({
      'second-feature': true,
    });
  });

  it('preserves valid legacy entries and combines migration with the mutation in one write', async () => {
    const harness = createStorage({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'legacy.feature': {
          'legacy setting': 'preserved',
          invalid: { nested: true },
        },
      },
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        'broken-feature': 'yes',
        'legacy feature': true,
        'script-upload': true,
      },
    });
    const executor = createExecutor(harness);

    await executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['new-feature']: true },
    });

    expect(harness.storage.set).toHaveBeenCalledTimes(1);
    expect(harness.readState()).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'legacy.feature': { 'legacy setting': 'preserved' },
      },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        'legacy feature': true,
        'new-feature': true,
        'script-file-lab': true,
        'script-upload': false,
      },
    });
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).not.toHaveProperty('broken-feature');
  });

  it('enables required features atomically with a launcher activation', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    const snapshot = await executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'launcher-tool': true },
    });

    expect(snapshot.featureToggles).toMatchObject({
      'command-center': true,
      'launcher-tool': true,
    });
    expect(harness.storage.set).toHaveBeenCalledTimes(1);
  });

  it('rejects disabling a prerequisite still used by an enabled feature', async () => {
    const initialToggles = {
      'command-center': true,
      'launcher-tool': true,
    };
    const harness = createStorage({
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: initialToggles,
    });
    const executor = createExecutor(harness);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'command-center': false },
    })).rejects.toThrow(/still required/i);

    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toEqual(initialToggles);
  });

  it('requires consent evidence for a high-risk off-to-on transition', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'write-tool': true },
    })).rejects.toThrow(/consent is required/i);
    expect(harness.storage.set).not.toHaveBeenCalled();

    await expect(executor.execute({
      approvedRiskFeatureIds: ['write-tool'],
      type: 'feature.activation-merge',
      updates: { 'write-tool': true },
    })).resolves.toMatchObject({
      featureToggles: { 'write-tool': true },
    });
  });

  it('requires consent evidence for a high-risk replacement transition', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    const replacement = {
      featureSettings: {},
      featureToggles: { 'write-tool': true },
    };

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      ...replacement,
      type: 'feature.activation-state-replace',
    })).rejects.toThrow(/consent is required/i);
    expect(harness.storage.set).not.toHaveBeenCalled();

    await expect(executor.execute({
      approvedRiskFeatureIds: ['write-tool'],
      ...replacement,
      type: 'feature.activation-state-replace',
    })).resolves.toMatchObject({
      featureToggles: { 'write-tool': true },
    });
  });
  it('rejects invalid or low-risk activation approvals', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      approvedRiskFeatureIds: ['command-center'],
      type: 'feature.activation-merge',
      updates: { 'command-center': true },
    })).rejects.toThrow(/invalid risk feature/i);

    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('rejects unknown activation targets without writing', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'unknown-feature': true },
    })).rejects.toThrow(/unknown feature/i);

    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('rejects a contradictory replacement atomically', async () => {
    const initialToggles = { 'command-center': true };
    const harness = createStorage({
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: initialToggles,
    });
    const executor = createExecutor(harness);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      featureSettings: {},
      featureToggles: {
        'command-center': false,
        'launcher-tool': true,
      },
      type: 'feature.activation-state-replace',
    })).rejects.toThrow(/disabled and required|contradictory/i);

    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toEqual(initialToggles);
  });

  it('rejects unknown replacement state containers', async () => {
    const replacements: Array<{
      featureSettings: Record<string, Record<string, string>>;
      featureToggles: Record<string, boolean>;
    }> = [
      { featureSettings: {}, featureToggles: { 'unknown-feature': true } },
      { featureSettings: { 'unknown-feature': { mode: 'x' } }, featureToggles: {} },
    ];

    for (const replacement of replacements) {
      const harness = createStorage();
      const executor = createExecutor(harness);

      await expect(executor.execute({
        approvedRiskFeatureIds: [],
        ...replacement,
        type: 'feature.activation-state-replace',
      })).rejects.toThrow(/unknown feature/i);

      expect(harness.storage.set).not.toHaveBeenCalled();
    }
  });

  it('migrates an allowed legacy replacement before policy evaluation', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    const snapshot = await executor.execute({
      approvedRiskFeatureIds: [],
      featureSettings: { 'script-upload': { mode: 'legacy' } },
      featureToggles: { 'script-upload': true },
      type: 'feature.activation-state-replace',
    });

    expect(snapshot.featureToggles).toMatchObject({
      'script-file-lab': true,
      'script-upload': false,
    });
    expect(snapshot.featureSettings).toMatchObject({
      'script-upload': { mode: 'legacy' },
    });
  });

  it('plans queued activation mutations against the latest committed state', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    const [enabled, blocked] = await Promise.allSettled([
      executor.execute({
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { 'launcher-tool': true },
      }),
      executor.execute({
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { 'command-center': false },
      }),
    ]);

    expect(enabled.status).toBe('fulfilled');
    expect(blocked.status).toBe('rejected');
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toMatchObject({
      'command-center': true,
      'launcher-tool': true,
    });
  });

  it('round-trips through the runtime message contract', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    browserMock.runtime.sendMessage.mockImplementation((request: unknown) =>
      runFeatureStorageMutationInBackground(
        request,
        { id: browserMock.runtime.id },
        executor,
      ),
    );

    await runFeatureStorageMutation({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['round-trip-feature']: true },
    });

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toMatchObject({
      'round-trip-feature': true,
    });
  });

  it('round-trips an account favorite through the runtime message contract', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    browserMock.runtime.sendMessage.mockImplementation((request: unknown) =>
      runFeatureStorageMutationInBackground(
        request,
        { id: browserMock.runtime.id },
        executor,
      ),
    );

    await runFeatureStorageMutation(favoriteToggleMutation('account-runtime'));

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(readStoredFavorites(harness)).toEqual(['account-runtime']);
  });

  it('returns a bounded success envelope when existing settings exceed the request limit', async () => {
    const harness = createStorage({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'legacy.large': { payload: 'x'.repeat(FEATURE_STORAGE_MUTATION_MAX_BYTES + 1) },
      },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: {},
    });
    const executor = createExecutor(harness);
    const request = createFeatureStorageMutationRequest({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['small-delta']: true },
    });

    const response = await runFeatureStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      executor,
    );

    expect(response).toMatchObject({ ok: true });
    expect(isFeatureStorageMutationResponse(response)).toBe(true);
    expect(response).not.toHaveProperty('snapshot');
  });
  it('rejects a mutation from a foreign extension sender', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);
    const request = createFeatureStorageMutationRequest({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { ['command-center']: true },
    });

    await expect(
      runFeatureStorageMutationInBackground(request, { id: 'foreign-extension' }, executor),
    ).resolves.toMatchObject({
      correlationId: request.correlationId,
      error: expect.stringMatching(/not authorized/i),
      ok: false,
    });
    expect(harness.storage.get).not.toHaveBeenCalled();
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it.each([
    {
      correlationId: 'unknown-operation',
      mutation: { type: 'feature.unknown-operation' },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'non-plain-mutation',
      mutation: new Date(0),
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'invalid-payload',
      mutation: {
        approvedRiskFeatureIds: [],
        type: 'feature.activation-merge',
        updates: { ['command-center']: 'yes' },
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'retired-direct-toggle-operation',
      mutation: {
        enabled: true,
        featureId: 'command-center',
        type: 'feature.toggle-set',
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'missing-activation-approval-field',
      mutation: {
        type: 'feature.activation-merge',
        updates: { 'command-center': true },
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'duplicate-activation-approvals',
      mutation: {
        approvedRiskFeatureIds: ['write-tool', 'write-tool'],
        type: 'feature.activation-merge',
        updates: { 'write-tool': true },
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'activation-extra-key',
      mutation: {
        approvedRiskFeatureIds: [],
        extra: true,
        type: 'feature.activation-merge',
        updates: { 'command-center': true },
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'invalid-account-grouping-config',
      mutation: {
        fallbackConfig: '{"schemaVersion":999}',
        groupKey: 'account-11111',
        type: 'account-grouping.favorite-toggle',
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'account-grouping-extra-key',
      mutation: {
        extra: true,
        fallbackConfig: serializeAccountSwitcherGroupingConfig(
          createDefaultAccountSwitcherGroupingConfig(),
        ),
        groupKey: 'account-11111',
        type: 'account-grouping.favorite-toggle',
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'account-grouping-dangerous-key',
      mutation: {
        fallbackConfig: serializeAccountSwitcherGroupingConfig(
          createDefaultAccountSwitcherGroupingConfig(),
        ),
        groupKey: '__proto__',
        type: 'account-grouping.favorite-toggle',
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
    {
      correlationId: 'account-grouping-oversized-config',
      mutation: {
        fallbackConfig: serializeAccountSwitcherGroupingConfig({
          ...createDefaultAccountSwitcherGroupingConfig(),
          labels: { oversized: 'x'.repeat(FEATURE_STORAGE_MUTATION_MAX_BYTES) },
        }),
        groupKey: 'account-11111',
        type: 'account-grouping.favorite-toggle',
      },
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    },
  ])('rejects an invalid or unknown mutation request', async (request) => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(
      runFeatureStorageMutationInBackground(
        request,
        { id: browserMock.runtime.id },
        executor,
      ),
    ).resolves.toMatchObject({
      correlationId: request.correlationId,
      error: expect.stringMatching(/invalid/i),
      ok: false,
    });
    expect(harness.storage.get).not.toHaveBeenCalled();
    expect(harness.storage.set).not.toHaveBeenCalled();
  });
  it('fails closed before merge storage writes when an enabled optional permission is absent', async () => {
    const harness = createStorage();
    const checker = vi.fn(async () => false);
    const executor = createExecutor(harness, TEST_ACTIVATION_DEFINITIONS, checker);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'browser-menu': true },
    })).rejects.toThrow('Optional browser permission is required: contextMenus.');

    expect(checker).toHaveBeenCalledWith(['contextMenus']);
    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toBeUndefined();
  });

  it('fails closed before replacement writes when optional permission validation throws', async () => {
    const harness = createStorage();
    const checker = vi.fn(async () => {
      throw new Error('permission API unavailable');
    });
    const executor = createExecutor(harness, TEST_ACTIVATION_DEFINITIONS, checker);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      featureSettings: {},
      featureToggles: { 'browser-menu': true },
      type: 'feature.activation-state-replace',
    })).rejects.toThrow('Optional browser permission is required: contextMenus.');

    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('revalidates permissions for all enabled features, not only the requested delta', async () => {
    const harness = createStorage({
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        'browser-menu': true,
        'small-delta': false,
      },
    });
    const checker = vi.fn(async () => false);
    const executor = createExecutor(harness, TEST_ACTIVATION_DEFINITIONS, checker);

    await expect(executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'small-delta': true },
    })).rejects.toThrow('Optional browser permission is required: contextMenus.');

    expect(checker).toHaveBeenCalledWith(['contextMenus']);
    expect(harness.storage.set).not.toHaveBeenCalled();
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toEqual({
      'browser-menu': true,
      'small-delta': false,
    });
  });

  it('writes only after the authoritative optional permission check succeeds', async () => {
    const harness = createStorage();
    const checker = vi.fn(async () => true);
    const executor = createExecutor(harness, TEST_ACTIVATION_DEFINITIONS, checker);

    await executor.execute({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'browser-menu': true },
    });

    expect(checker).toHaveBeenCalledWith(['contextMenus']);
    expect(harness.storage.set).toHaveBeenCalledTimes(1);
    expect(harness.readState()[FEATURE_TOGGLES_STORAGE_KEY]).toMatchObject({
      'browser-menu': true,
    });
  });

  it('resolves default browser storage lazily and fails clearly when it is unavailable', async () => {
    browserMock.storage.local.get.mockResolvedValueOnce({});
    const availableExecutor = new FeatureStorageMutationExecutor();

    await expect(availableExecutor.execute({ type: 'feature.migrate' })).resolves.toMatchObject({
      featureSettings: {},
      featureToggles: {},
    });
    expect(browserMock.storage.local.get).toHaveBeenCalledOnce();

    const storageContainer = browserMock.storage as {
      local?: typeof browserMock.storage.local;
    };
    const localStorage = storageContainer.local;
    Reflect.deleteProperty(storageContainer, 'local');
    try {
      const unavailableExecutor = new FeatureStorageMutationExecutor();
      await expect(unavailableExecutor.execute({ type: 'feature.migrate' }))
        .rejects.toThrow('Feature storage is unavailable');
    } finally {
      storageContainer.local = localStorage;
    }
  });

  it('sanitizes malformed stored setting containers before returning a snapshot', async () => {
    const harness = createStorage({
      [FEATURE_SETTINGS_STORAGE_KEY]: {
        'command-center': {
          constructor: 'discarded',
          nested: { unsafe: true },
          placement: 'top',
        },
        constructor: { unsafe: true },
        malformed: 'not-an-object',
      },
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
    });
    const executor = new FeatureStorageMutationExecutor(
      harness.storage,
      TEST_ACTIVATION_DEFINITIONS,
      async () => true,
      [],
    );

    const snapshot = await executor.execute({ type: 'feature.migrate' });

    expect(snapshot.featureSettings).toEqual({
      'command-center': { placement: 'top' },
    });
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('treats a non-record storage response as empty state', async () => {
    const storage = {
      get: vi.fn(async () => [] as unknown as Record<string, unknown>),
      set: vi.fn(async () => undefined),
    };
    const executor = new FeatureStorageMutationExecutor(
      storage,
      TEST_ACTIVATION_DEFINITIONS,
      async () => true,
      [],
    );

    await expect(executor.execute({ type: 'feature.migrate' })).resolves.toMatchObject({
      featureSettings: {},
      featureSettingsVersions: {},
      featureToggles: {},
    });
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('rejects an invalid language even when the executor is called directly', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(executor.execute({
      type: 'ui.language-set',
      value: 'de',
    } as never)).rejects.toThrow('Language preference is invalid');
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('persists a legacy-only migration without inventing settings version state', async () => {
    const harness = createStorage({
      [FEATURE_TOGGLES_STORAGE_KEY]: { 'script-upload': true },
    });
    const executor = new FeatureStorageMutationExecutor(
      harness.storage,
      TEST_ACTIVATION_DEFINITIONS,
      async () => true,
      [],
    );

    await executor.execute({ type: 'feature.migrate' });

    const write = harness.storage.set.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(write).toMatchObject({
      [FEATURE_SETTINGS_STORAGE_KEY]: {},
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: FEATURE_TOGGLE_MIGRATION_VERSION,
      [FEATURE_TOGGLES_STORAGE_KEY]: {
        'script-file-lab': true,
        'script-upload': false,
      },
    });
    expect(write).not.toHaveProperty(FEATURE_SETTINGS_VERSIONS_STORAGE_KEY);
  });

  it('uses the validated fallback for a first account-group bucket assignment', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await executor.execute({
      bucketKey: 'demo',
      fallbackConfig: serializeAccountSwitcherGroupingConfig(
        createDefaultAccountSwitcherGroupingConfig(),
      ),
      groupKey: 'account-first',
      type: 'account-grouping.bucket-assign',
    });

    const settings = harness.readState()[FEATURE_SETTINGS_STORAGE_KEY] as Record<string, Record<string, unknown>>;
    const config = parseAccountSwitcherGroupingConfigJson(
      settings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID][ACCOUNT_SWITCHER_GROUPING_SETTING_KEY],
    );
    expect(config?.bucketAssignments['account-first']).toBe('demo');
  });

  it.each([
    {
      bucketKey: 'demo',
      fallbackConfig: '{"schemaVersion":999}',
      groupKey: 'account-invalid',
      type: 'account-grouping.bucket-assign' as const,
    },
    {
      fallbackConfig: '{"schemaVersion":999}',
      groupKey: 'account-invalid',
      type: 'account-grouping.favorite-toggle' as const,
    },
  ])('rejects invalid fallback configuration in a direct $type execution', async (mutation) => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    await expect(executor.execute(mutation)).rejects.toThrow('fallback configuration is invalid');
    expect(harness.storage.set).not.toHaveBeenCalled();
  });

  it('normalizes missing and malformed correlation identifiers on invalid requests', async () => {
    const harness = createStorage();
    const executor = createExecutor(harness);

    for (const message of [null, { correlationId: 'contains whitespace' }]) {
      await expect(runFeatureStorageMutationInBackground(
        message,
        { id: browserMock.runtime.id },
        executor,
      )).resolves.toMatchObject({ correlationId: 'invalid', ok: false });
    }
    expect(harness.storage.get).not.toHaveBeenCalled();
  });

  it('returns a stable non-empty error when execution rejects pathologically', async () => {
    const request = createFeatureStorageMutationRequest({
      approvedRiskFeatureIds: [],
      type: 'feature.activation-merge',
      updates: { 'command-center': true },
    });
    const executor = {
      execute: vi.fn()
        .mockRejectedValueOnce(new Error(''))
        .mockRejectedValueOnce('non-error rejection'),
    } as unknown as FeatureStorageMutationExecutor;

    await expect(runFeatureStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      executor,
    )).resolves.toMatchObject({
      correlationId: request.correlationId,
      error: 'Feature storage mutation failed.',
      ok: false,
    });
    await expect(runFeatureStorageMutationInBackground(
      request,
      { id: browserMock.runtime.id },
      executor,
    )).resolves.toMatchObject({
      correlationId: request.correlationId,
      error: 'Feature storage mutation failed.',
      ok: false,
    });
  });
});
