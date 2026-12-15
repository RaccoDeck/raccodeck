import { browser } from 'wxt/browser';
import { migrateFeatureSettingsState } from '../../platform/runtime/feature-settings-migration';
import { FeatureMigrationReplyLost, runFeatureStorageMutation } from './feature-storage-client';
import {
  FEATURE_SETTINGS_STORAGE_KEY,
  FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  FEATURE_TOGGLES_STORAGE_KEY,
} from './feature-storage-keys';
import type { RegisteredFeatureDefinition } from '../feature-contract';

// Build-only policy: portable distributions start opt-in without changing
// manifest defaults or overwriting explicit preferences on install/update.
declare const __RACCODECK_FEATURE_DEFAULTS__: 'off' | 'manifest';

export type FeatureToggles = Record<string, boolean>;
export type FeatureSettingValue = string | number | boolean;
export type FeatureSettings = Record<string, Record<string, FeatureSettingValue>>;

export {
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
} from './feature-storage-keys';

type FeatureToggleOwnerMigration = {
  canonicalId: string;
  legacyIds: readonly string[];
};

export const FEATURE_TOGGLE_OWNER_MIGRATIONS: readonly FeatureToggleOwnerMigration[] = [
  { canonicalId: 'script-file-lab', legacyIds: ['script-upload'] },
  { canonicalId: 'in-search-preview', legacyIds: ['saved-search-split-view'] },
  {
    canonicalId: 'advanced-pdf-template-documenter',
    legacyIds: ['advanced-pdf-editor-enhancements'],
  },
  { canonicalId: 'workflow-field-finder', legacyIds: ['workflow-searcher', 'wf-coloured-transitions', 'workflow'] },
  { canonicalId: 'csv-import-status-exporter', legacyIds: ['csv-response-viewer'] },
  { canonicalId: 'console-module-loader', legacyIds: ['load-n-module', 'record-to-console'] },
  { canonicalId: 'contextual-actions-toolbar', legacyIds: ['more-record-actions'] },
  {
    canonicalId: 'role-account-switcher',
    legacyIds: ['role-finder', 'account-switcher-grouping', 'account-switcher-collapse'],
  },
  { canonicalId: 'record-direct-navigator', legacyIds: ['quick-load-record'] },
  { canonicalId: 'saved-search-exporter', legacyIds: ['saved-search-templates'] },
  { canonicalId: 'suitelet-context-panel', legacyIds: ['suitelet-actions'] },
  {
    canonicalId: 'fixed-sublist-headers',
    legacyIds: [
      'coloured-field-groups',
      'fixed-sublist-column',
      'fixed-tabs',
      'smaller-dropdown-options',
      'smaller-navigation-options',
      'smaller-sublist-headers',
    ],
  },
];

const HIGH_RISK_LEVELS = new Set(['write', 'destructive', 'session', 'debug']);
let pendingMigration: Promise<void> | undefined;

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function getExplicitToggle(toggles: FeatureToggles, featureId: string): boolean | undefined {
  const value = toggles[featureId];
  return typeof value === 'boolean' ? value : undefined;
}

function copySettings(settings: FeatureSettings): FeatureSettings {
  return Object.fromEntries(
    Object.entries(settings).map(([featureId, values]) => [
      featureId,
      values && typeof values === 'object' && !Array.isArray(values) ? { ...values } : {},
    ]),
  );
}

function setMigratedSetting(
  settings: FeatureSettings,
  featureId: string,
  settingKey: string,
  value: FeatureSettingValue | undefined,
): void {
  if (value === undefined) return;
  const featureSettings = settings[featureId] ?? {};
  if (hasOwn(featureSettings, settingKey)) return;
  featureSettings[settingKey] = value;
  settings[featureId] = featureSettings;
}

function getLegacySetting(
  settings: FeatureSettings,
  featureId: string,
  settingKey: string,
): FeatureSettingValue | undefined {
  const featureSettings = settings[featureId];
  if (!featureSettings || !hasOwn(featureSettings, settingKey)) return undefined;
  return featureSettings[settingKey];
}

function getFiniteNumber(value: FeatureSettingValue | undefined): number | undefined {
  if (value === '' || value === false || value === true || value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export interface FeatureStorageMigrationResult {
  settings: FeatureSettings;
  toggles: FeatureToggles;
}

export function migrateFeatureStorageState(
  toggles: FeatureToggles,
  settings: FeatureSettings = {},
): FeatureStorageMigrationResult {
  const migratedToggles = { ...toggles };
  const migratedSettings = copySettings(settings);

  for (const migration of FEATURE_TOGGLE_OWNER_MIGRATIONS) {
    const legacyValues = migration.legacyIds
      .map((legacyId) => getExplicitToggle(toggles, legacyId))
      .filter((value): value is boolean => value !== undefined);
    if (getExplicitToggle(migratedToggles, migration.canonicalId) === undefined && legacyValues.length) {
      migratedToggles[migration.canonicalId] = legacyValues.some(Boolean);
    }
    for (const legacyId of migration.legacyIds) {
      if (getExplicitToggle(toggles, legacyId) !== undefined) {
        migratedToggles[legacyId] = false;
      }
    }
  }

  const splitToggle = getExplicitToggle(toggles, 'saved-search-split-view');
  setMigratedSetting(
    migratedSettings,
    'role-account-switcher',
    'configJson',
    getLegacySetting(settings, 'account-switcher-grouping', 'configJson'),
  );
  setMigratedSetting(
    migratedSettings,
    'role-account-switcher',
    'defaultCollapseMode',
    getLegacySetting(settings, 'account-switcher-collapse', 'defaultCollapseMode'),
  );
  setMigratedSetting(
    migratedSettings,
    'role-account-switcher',
    'collapsePolicyJson',
    getLegacySetting(settings, 'account-switcher-collapse', 'collapsePolicyJson'),
  );
  const legacyAdvancedPdfSettings = settings['advanced-pdf-editor-enhancements'];
  if (legacyAdvancedPdfSettings && typeof legacyAdvancedPdfSettings === 'object') {
    for (const [settingKey, value] of Object.entries(legacyAdvancedPdfSettings)) {
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'boolean'
      ) {
        setMigratedSetting(migratedSettings, 'advanced-pdf-template-documenter', settingKey, value);
      }
    }
  }

  const dockedToggle = getExplicitToggle(toggles, 'in-search-preview');
  if (splitToggle !== undefined) {
    setMigratedSetting(migratedSettings, 'in-search-preview', 'previewMode', splitToggle ? 'split' : 'docked');
  } else if (dockedToggle === true) {
    setMigratedSetting(migratedSettings, 'in-search-preview', 'previewMode', 'docked');
  }

  const ergonomicToggleSettings: readonly [string, string][] = [
    ['stickyTabs', 'fixed-tabs'],
    ['colorFieldGroups', 'coloured-field-groups'],
    ['freezeFirstColumn', 'fixed-sublist-column'],
    ['constrainSublistHeight', 'fixed-sublist-column'],
    ['compactNavigation', 'smaller-navigation-options'],
    ['compactDropdownOptions', 'smaller-dropdown-options'],
    ['nowrapHeaders', 'smaller-sublist-headers'],
  ];
  for (const [canonicalSetting, legacyFeatureId] of ergonomicToggleSettings) {
    setMigratedSetting(
      migratedSettings,
      'fixed-sublist-headers',
      canonicalSetting,
      getExplicitToggle(toggles, legacyFeatureId),
    );
  }

  setMigratedSetting(
    migratedSettings,
    'fixed-sublist-headers',
    'navigationPixelHeight',
    getFiniteNumber(getLegacySetting(settings, 'smaller-navigation-options', 'navigation-pixel-height')),
  );
  setMigratedSetting(
    migratedSettings,
    'fixed-sublist-headers',
    'dropdownPixelHeight',
    getFiniteNumber(getLegacySetting(settings, 'smaller-dropdown-options', 'dropdown-pixel-height')),
  );

  if (getExplicitToggle(migratedToggles, 'search-result-exporter') === true) {
    if (getExplicitToggle(migratedToggles, 'contextual-actions-toolbar') !== false) {
      migratedToggles['contextual-actions-toolbar'] = true;
    }
    if (getExplicitToggle(migratedToggles, 'command-palette') !== false) {
      migratedToggles['command-palette'] = true;
    }
  }

  return { settings: migratedSettings, toggles: migratedToggles };
}

async function runFeatureStorageMigration(): Promise<void> {
  await runFeatureStorageMutation({ type: 'feature.migrate' });
}

export async function migrateFeatureStorage(): Promise<void> {
  if (!pendingMigration) {
    pendingMigration = runFeatureStorageMigration().finally(() => {
      pendingMigration = undefined;
    });
  }
  await pendingMigration;
}

function isPlainPreferenceMap(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

async function readPreferenceMigrationState() {
  const raw = await browser.storage.local.get([
    FEATURE_TOGGLES_STORAGE_KEY,
    FEATURE_SETTINGS_STORAGE_KEY,
    FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
    FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  ]);
  if (!isPlainPreferenceMap(raw)) throw new Error('Invalid preference snapshot');
  const hasMaps = [FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY, FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]
    .some(key => hasOwn(raw, key));
  const marker = Number(raw[FEATURE_TOGGLE_MIGRATION_VERSION_KEY]);
  if (hasMaps && (!Number.isInteger(marker) || marker < FEATURE_TOGGLE_MIGRATION_VERSION)) {
    return { raw, pending: true };
  }
  const settings = isPlainPreferenceMap(raw[FEATURE_SETTINGS_STORAGE_KEY]) ? raw[FEATURE_SETTINGS_STORAGE_KEY] : {};
  const versions = isPlainPreferenceMap(raw[FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]) ? raw[FEATURE_SETTINGS_VERSIONS_STORAGE_KEY] : {};
  const owners = Object.keys(settings).filter(id => isPlainPreferenceMap(settings[id]));
  if (!owners.length && !Object.keys(versions).length) return { raw, pending: false };
  const { featureSettingsMigrationDefinitions } = await import('../feature-runtime-metadata');
  // Local migration eligibility depends on the contract, stored version and
  // presence of settings. Values are validated separately by the strict reader.
  const { changed } = migrateFeatureSettingsState({}, versions, featureSettingsMigrationDefinitions, { initializeFeatureIds: owners });
  return { raw, pending: changed };
}

/** These historical accessors read independent keys. One owner's malformed
 * settings cannot erase explicit off switches in an otherwise valid toggle map. */
async function readLegacyPreferenceMap<T>(key: string): Promise<T> {
  try {
    let state = await readPreferenceMigrationState();
    if (state.pending) {
      let lostReply: unknown;
      try {
        await migrateFeatureStorage();
      } catch (error) {
        if (!isFeaturePreferenceChannelClosed(error)) throw error;
        lostReply = error;
      }
      state = await readPreferenceMigrationState();
      if (state.pending && lostReply) throw lostReply;
    }
    return (state.raw[key] && typeof state.raw[key] === 'object' ? state.raw[key] : {}) as T;
  } catch {
    return {} as T;
  }
}

export function getFeatureToggles(): Promise<FeatureToggles> {
  return readLegacyPreferenceMap<FeatureToggles>(FEATURE_TOGGLES_STORAGE_KEY);
}

export async function getMigratedFeaturePreferencesSnapshot(): Promise<{ toggles: FeatureToggles; settings: FeatureSettings } | undefined> {
  const { raw: result, pending } = await readPreferenceMigrationState();
  if (pending) return undefined;
  const safeKey = (key: string) => key.length > 0 && key.length <= 256
    && !/[\u0000-\u001f\u007f]/.test(key) && !['__proto__', 'constructor', 'prototype'].includes(key);
  const invalid = () => new Error('Invalid preference snapshot');
  const toggles = result[FEATURE_TOGGLES_STORAGE_KEY] === undefined ? {} : result[FEATURE_TOGGLES_STORAGE_KEY];
  const settings = result[FEATURE_SETTINGS_STORAGE_KEY] === undefined ? {} : result[FEATURE_SETTINGS_STORAGE_KEY];
  if (!isPlainPreferenceMap(toggles) || !isPlainPreferenceMap(settings)) throw invalid();
  if (Object.entries(toggles).some(([key, value]) => !safeKey(key) || typeof value !== 'boolean')) throw invalid();
  const entries = Object.entries(settings).map(([featureId, values]) => {
    if (!safeKey(featureId) || !isPlainPreferenceMap(values)) throw invalid();
    if (Object.entries(values).some(([key, value]) => !safeKey(key)
      || !(typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))))) throw invalid();
    return [featureId, { ...values }];
  });
  const snapshot = { toggles: { ...toggles } as FeatureToggles, settings: Object.fromEntries(entries) as FeatureSettings };
  const marker = result[FEATURE_TOGGLE_MIGRATION_VERSION_KEY];
  if (marker !== undefined && (typeof marker !== 'number' || !Number.isSafeInteger(marker)
    || marker < 0 || marker > FEATURE_TOGGLE_MIGRATION_VERSION)) throw invalid();
  return snapshot;
}

export function isFeaturePreferenceChannelClosed(error: unknown): boolean {
  return error instanceof FeatureMigrationReplyLost;
}

/** Read current preferences directly. A lost migration reply allows verification, never replay. */
export async function getFeaturePreferencesSnapshot(
  shouldContinueReading?: () => boolean,
): Promise<{ toggles: FeatureToggles; settings: FeatureSettings }> {
  const initial = await getMigratedFeaturePreferencesSnapshot();
  if (initial) return initial;
  if (shouldContinueReading && !shouldContinueReading()) {
    throw new DOMException('Preference reader retired', 'AbortError');
  }
  try {
    await migrateFeatureStorage();
  } catch (error) {
    if (!isFeaturePreferenceChannelClosed(error)) throw error;
    const observed = await getMigratedFeaturePreferencesSnapshot();
    if (observed) return observed;
    // The worker may still commit after its reply port closes. Only observe
    // storage, and stop as soon as the requesting document is superseded.
    if (shouldContinueReading) {
      for (const delay of [150, 500, 1500]) {
        if (!shouldContinueReading()) break;
        await new Promise<void>(resolve => setTimeout(resolve, delay));
        if (!shouldContinueReading()) break;
        const committed = await getMigratedFeaturePreferencesSnapshot();
        if (committed) return committed;
      }
    }
    throw error;
  }
  const observed = await getMigratedFeaturePreferencesSnapshot();
  if (!observed) throw new Error('Preference migration could not be confirmed.');
  return observed;
}

export function getFeatureSettings(): Promise<FeatureSettings> {
  return readLegacyPreferenceMap<FeatureSettings>(FEATURE_SETTINGS_STORAGE_KEY);
}

export async function setFeatureSetting(
  featureId: string,
  settingKey: string,
  value: FeatureSettingValue,
): Promise<void> {
  await runFeatureStorageMutation({ featureId, settingKey, type: 'feature.setting-set', value });
}

export async function resetFeatureSettings(featureId: string): Promise<void> {
  await runFeatureStorageMutation({ featureId, type: 'feature.settings-reset' });
}

export interface FeatureStorageChanges {
  nextToggles?: FeatureToggles;
  settingsChanged: boolean;
  togglesChanged: boolean;
}

export function subscribeToFeatureStorage(
  callback: (changes: FeatureStorageChanges) => void,
): () => void {
  const listener = (changes: Record<string, unknown>, area: string) => {
    if (area !== 'local') return;

    const toggleChange = (changes as Record<string, unknown>).featureToggles as
      | { newValue?: unknown }
      | undefined;
    const togglesChanged = Boolean(toggleChange);
    const settingsChanged = Boolean((changes as Record<string, unknown>).featureSettings);
    if (!togglesChanged && !settingsChanged) return;

    const candidateToggles = toggleChange?.newValue;
    const nextToggles =
      candidateToggles &&
      typeof candidateToggles === 'object' &&
      !Array.isArray(candidateToggles)
        ? candidateToggles as FeatureToggles
        : togglesChanged
          ? {}
          : undefined;
    callback({ nextToggles, togglesChanged, settingsChanged });
  };

  browser.storage.onChanged.addListener(listener as any);

  return () => {
    browser.storage.onChanged.removeListener(listener as any);
  };
}

export function getResolvedFeatureSettings(
  feature: RegisteredFeatureDefinition,
  settings: FeatureSettings,
): Record<string, FeatureSettingValue> {
  const storedValues = settings[feature.id] ?? {};
  const resolved: Record<string, FeatureSettingValue> = { ...storedValues };

  for (const definition of feature.settings ?? []) {
    if (!(definition.key in resolved) && definition.defaultValue !== undefined) {
      resolved[definition.key] = definition.defaultValue;
    }
  }

  return resolved;
}

export function isFeatureEnabled(feature: Pick<RegisteredFeatureDefinition, 'id' | 'defaultEnabled'>, toggles: FeatureToggles): boolean {
  if (typeof toggles[feature.id] === 'boolean') {
    return !!toggles[feature.id];
  }

  return typeof __RACCODECK_FEATURE_DEFAULTS__ === 'undefined'
    || __RACCODECK_FEATURE_DEFAULTS__ === 'manifest'
    ? feature.defaultEnabled
    : false;
}

export function requiresFeatureActivationConsent(feature: Pick<RegisteredFeatureDefinition, 'riskLevel'>): boolean {
  return HIGH_RISK_LEVELS.has(feature.riskLevel);
}
