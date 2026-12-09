import type {
  FeatureSettingValue,
  FeatureSettings,
  FeatureToggles,
} from '../storage/feature-toggles';
import { parseAccountSwitcherGroupingConfigJson } from '../../platform/domains/services/account-switcher-grouping';
import {
  isSafeLegacyStorageKey,
  isValidFeatureStorageId,
} from '../storage/feature-storage-validation';
import {
  isUiLanguagePreference,
  type UiLanguagePreference,
} from '../storage/ui-language-preference-schema';
import {
  isUiThemePreference,
  type UiThemePreference,
} from '../storage/ui-theme-preference-schema';
import type { RaccoDeckExportConfig } from '../feature-presets';
import type { PreferencesImportSlot, PreferencesImportWarning } from '../storage/feature-preferences-import';

export { isSafeLegacyStorageKey, isValidFeatureStorageId };

export const FEATURE_STORAGE_MUTATION_SOURCE = 'netsuite-powertoys-feature-storage';
export const FEATURE_STORAGE_MUTATION_SCHEMA_VERSION = 1;
export const FEATURE_STORAGE_MUTATION_MAX_BYTES = 1_000_000;

export type FeatureStorageMutation =
  | FeaturePresetMutation
  | PreferencesImportMutation
  | {
      bucketKey: string;
      fallbackConfig: string;
      groupKey: string;
      type: 'account-grouping.bucket-assign';
    }
  | {
      fallbackConfig: string;
      groupKey: string;
      type: 'account-grouping.favorite-toggle';
    }
  | { type: 'feature.migrate' }
  | {
      approvedRiskFeatureIds: readonly string[];
      type: 'feature.activation-merge';
      updates: FeatureToggles;
    }
  | {
      featureId: string;
      settingKey: string;
      type: 'feature.setting-set';
      value: FeatureSettingValue;
    }
  | { featureId: string; type: 'feature.settings-reset' }
  | { type: 'ui.language-set'; value: UiLanguagePreference }
  | { type: 'ui.theme-set'; value: UiThemePreference }
  | {
      approvedRiskFeatureIds: readonly string[];
      featureSettings: FeatureSettings;
      featureToggles: FeatureToggles;
      type: 'feature.activation-state-replace';
    };

export interface FeatureStorageMutationRequest {
  correlationId: string;
  mutation: FeatureStorageMutation;
  schemaVersion: typeof FEATURE_STORAGE_MUTATION_SCHEMA_VERSION;
  source: typeof FEATURE_STORAGE_MUTATION_SOURCE;
}

export type FeatureStorageMutationResponse =
  | {
      correlationId: string;
      ok: true;
      presetResult?: FeaturePresetResult;
      importResult?: PreferencesImportResult;
      schemaVersion: typeof FEATURE_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof FEATURE_STORAGE_MUTATION_SOURCE;
    }
  | {
      correlationId: string;
      error: string;
      ok: false;
      schemaVersion: typeof FEATURE_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof FEATURE_STORAGE_MUTATION_SOURCE;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key));
}

function isValidSettingKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(value);
}

export function isFeatureSettingValue(value: unknown): value is FeatureSettingValue {
  return typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    typeof value === 'boolean';
}

/** Compatibility schema for complete imported or stored state. */
export function isFeatureTogglesValue(value: unknown): value is FeatureToggles {
  return isRecord(value) && Object.entries(value).every(([featureId, enabled]) =>
    isSafeLegacyStorageKey(featureId) && typeof enabled === 'boolean',
  );
}

/** Compatibility schema for complete imported or stored state. */
export function isFeatureSettingsValue(value: unknown): value is FeatureSettings {
  if (!isRecord(value)) return false;
  return Object.entries(value).every(([featureId, settings]) =>
    isSafeLegacyStorageKey(featureId) &&
    isRecord(settings) &&
    Object.entries(settings).every(([settingKey, settingValue]) =>
      isSafeLegacyStorageKey(settingKey) && isFeatureSettingValue(settingValue),
    ),
  );
}

function isFeatureToggleUpdatesValue(value: unknown): value is FeatureToggles {
  if (!isRecord(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= 500 && entries.every(([featureId, enabled]) =>
    isValidFeatureStorageId(featureId) && typeof enabled === 'boolean',
  );
}

function isApprovedRiskFeatureIdsValue(value: unknown): value is readonly string[] {
  if (!Array.isArray(value) || value.length > 500) return false;
  if (!value.every(isValidFeatureStorageId)) return false;
  return new Set(value).size === value.length;
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

function isMutation(value: unknown): value is FeatureStorageMutation {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'feature.preferences-import-preview':
      return hasOnlyKeys(value, ['type', 'config']) && isRecord(value.config)
        && hasOnlyKeys(value.config, ['version', 'exportDate', 'toggles', 'settings'])
        && value.config.version === '0.1.0' && typeof value.config.exportDate === 'string'
        && value.config.exportDate.length <= 128 && isFeatureTogglesValue(value.config.toggles)
        && (value.config.settings === undefined || isFeatureSettingsValue(value.config.settings));
    case 'feature.preferences-import-restore-preview':
      return hasOnlyKeys(value, ['type', 'receiptToken']) && isCorrelationId(value.receiptToken);
    case 'feature.preferences-import-apply':
      return hasOnlyKeys(value, ['type', 'previewToken', 'approvedRiskFeatureIds'])
        && isCorrelationId(value.previewToken) && isApprovedRiskFeatureIdsValue(value.approvedRiskFeatureIds);
    case 'feature.preset-preview':
      return hasOnlyKeys(value, ['type', 'updates']) && isFeatureToggleUpdatesValue(value.updates);
    case 'feature.preset-restore-preview':
      return hasOnlyKeys(value, ['type', 'receiptToken']) && isCorrelationId(value.receiptToken);
    case 'feature.preset-apply':
      return hasOnlyKeys(value, ['type', 'previewToken', 'approvedRiskFeatureIds'])
        && isCorrelationId(value.previewToken) && isApprovedRiskFeatureIdsValue(value.approvedRiskFeatureIds);
    case 'account-grouping.bucket-assign':
      return hasOnlyKeys(value, ['type', 'groupKey', 'bucketKey', 'fallbackConfig']) &&
        isSafeLegacyStorageKey(value.groupKey) &&
        isSafeLegacyStorageKey(value.bucketKey) &&
        typeof value.fallbackConfig === 'string' &&
        value.fallbackConfig.length > 0 &&
        value.fallbackConfig.length <= FEATURE_STORAGE_MUTATION_MAX_BYTES &&
        parseAccountSwitcherGroupingConfigJson(value.fallbackConfig) !== null;
    case 'account-grouping.favorite-toggle':
      return hasOnlyKeys(value, ['type', 'groupKey', 'fallbackConfig']) &&
        isSafeLegacyStorageKey(value.groupKey) &&
        typeof value.fallbackConfig === 'string' &&
        value.fallbackConfig.length > 0 &&
        value.fallbackConfig.length <= FEATURE_STORAGE_MUTATION_MAX_BYTES &&
        parseAccountSwitcherGroupingConfigJson(value.fallbackConfig) !== null;
    case 'feature.migrate':
      return hasOnlyKeys(value, ['type']);
    case 'feature.activation-merge':
      return hasOnlyKeys(value, ['type', 'updates', 'approvedRiskFeatureIds']) &&
        isFeatureToggleUpdatesValue(value.updates) &&
        isApprovedRiskFeatureIdsValue(value.approvedRiskFeatureIds);
    case 'feature.setting-set':
      return hasOnlyKeys(value, ['type', 'featureId', 'settingKey', 'value']) &&
        isValidFeatureStorageId(value.featureId) &&
        isValidSettingKey(value.settingKey) &&
        isFeatureSettingValue(value.value);
    case 'feature.settings-reset':
      return hasOnlyKeys(value, ['type', 'featureId']) && isValidFeatureStorageId(value.featureId);
    case 'ui.language-set':
      return hasOnlyKeys(value, ['type', 'value']) && isUiLanguagePreference(value.value);
    case 'ui.theme-set':
      return hasOnlyKeys(value, ['type', 'value']) && isUiThemePreference(value.value);
    case 'feature.activation-state-replace':
      return hasOnlyKeys(
        value,
        ['type', 'featureSettings', 'featureToggles', 'approvedRiskFeatureIds'],
      ) &&
        isFeatureSettingsValue(value.featureSettings) &&
        isFeatureTogglesValue(value.featureToggles) &&
        isApprovedRiskFeatureIdsValue(value.approvedRiskFeatureIds);
    default:
      return false;
  }
}

function isWithinPayloadLimit(value: unknown): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <= FEATURE_STORAGE_MUTATION_MAX_BYTES;
  } catch {
    return false;
  }
}

export function isFeatureStorageMutationEnvelope(value: unknown): value is Record<string, unknown> & {
  source: typeof FEATURE_STORAGE_MUTATION_SOURCE;
} {
  return isRecord(value) && value.source === FEATURE_STORAGE_MUTATION_SOURCE;
}

export function isFeatureStorageMutationRequest(value: unknown): value is FeatureStorageMutationRequest {
  return isFeatureStorageMutationEnvelope(value) &&
    hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'mutation']) &&
    value.schemaVersion === FEATURE_STORAGE_MUTATION_SCHEMA_VERSION &&
    isCorrelationId(value.correlationId) &&
    isMutation(value.mutation) &&
    isWithinPayloadLimit(value);
}

export function isFeatureStorageMutationResponse(value: unknown): value is FeatureStorageMutationResponse {
  if (!isRecord(value) ||
    value.source !== FEATURE_STORAGE_MUTATION_SOURCE ||
    value.schemaVersion !== FEATURE_STORAGE_MUTATION_SCHEMA_VERSION ||
    !isCorrelationId(value.correlationId) ||
    typeof value.ok !== 'boolean' ||
    !isWithinPayloadLimit(value)) {
    return false;
  }

  if (value.ok) {
    return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok', 'presetResult', 'importResult'])
      && !(hasOwnResult(value, 'presetResult') && hasOwnResult(value, 'importResult'))
      && (!hasOwnResult(value, 'presetResult') || isFeaturePresetResult(value.presetResult))
      && (!hasOwnResult(value, 'importResult') || isPreferencesImportResult(value.importResult));
  }

  return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok', 'error']) &&
    typeof value.error === 'string' &&
    value.error.length > 0 &&
    value.error.length <= 500;
}

function hasOwnResult(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

let correlationSequence = 0;

export function createFeatureStorageMutationRequest(
  mutation: FeatureStorageMutation,
): FeatureStorageMutationRequest {
  correlationSequence += 1;
  const request: FeatureStorageMutationRequest = {
    correlationId: `fsm-${Date.now().toString(36)}-${correlationSequence.toString(36)}`,
    mutation,
    schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
    source: FEATURE_STORAGE_MUTATION_SOURCE,
  };

  if (!isFeatureStorageMutationRequest(request)) {
    throw new Error('Feature storage mutation payload is invalid or too large.');
  }
  return request;
}

/** Opt-in preset transactions. Tokens live only in the background instance:
 * at most 16 tokens, 5 minute TTL, 1MB raw state each. Restart loses tokens.
 * Apply consumes a preview before writing; ambiguous writes cannot be replayed.
 */
export type FeaturePresetSlot = { featureId: string; before: boolean | null; after: boolean | null };
export interface FeaturePresetPreview {
  kind: 'preview'; token: string; expiresAt: number;
  slots: readonly FeaturePresetSlot[];
  enableFeatureIds: readonly string[]; disableFeatureIds: readonly string[];
  pendingConsentFeatureIds: readonly string[];
  enableOptionalPermissions: readonly import('../feature-contract').ManagedOptionalPermission[];
  unsupportedFeatureIds: readonly string[];
}
export interface FeaturePresetCommit {
  kind: 'commit'; status: 'applied' | 'unchanged' | 'cancelled' | 'uncertain';
  verification: 'verified' | 'unknown'; acknowledged: boolean; receiptToken?: string;
  /** Bounded service cleanup metadata; does not alter commit acknowledgement. */
  cleanupWarning?: 'reservation-release-failed';
}
export type FeaturePresetResult = FeaturePresetPreview | FeaturePresetCommit;
export type FeaturePresetMutation =
  | { type: 'feature.preset-preview'; updates: FeatureToggles }
  | { type: 'feature.preset-restore-preview'; receiptToken: string }
  | { type: 'feature.preset-apply'; previewToken: string; approvedRiskFeatureIds: readonly string[] };

export function isFeaturePresetResult(value: unknown): value is FeaturePresetResult {
  if (!isRecord(value)) return false;
  if (value.kind === 'commit') {
    return hasOnlyKeys(value, ['kind', 'status', 'verification', 'acknowledged', 'receiptToken', 'cleanupWarning'])
      && (value.cleanupWarning === undefined || value.cleanupWarning === 'reservation-release-failed')
      && ['applied', 'unchanged', 'cancelled', 'uncertain'].includes(String(value.status))
      && ['verified', 'unknown'].includes(String(value.verification))
      && typeof value.acknowledged === 'boolean'
      && (value.receiptToken === undefined || isCorrelationId(value.receiptToken))
      && (value.status !== 'applied' || value.acknowledged === true)
      && (value.status === 'applied' || (value.acknowledged === false && value.receiptToken === undefined))
      && (value.status !== 'unchanged' || value.verification === 'verified')
      && (!['cancelled', 'uncertain'].includes(String(value.status)) || value.verification === 'unknown')
      && (value.verification !== 'unknown' || value.receiptToken === undefined);
  }
  const ids = (input: unknown) => Array.isArray(input) && input.length <= 500
    && input.every(isValidFeatureStorageId) && new Set(input).size === input.length;
  if (value.kind !== 'preview' || !hasOnlyKeys(value, ['kind', 'token', 'expiresAt', 'slots',
    'enableFeatureIds', 'disableFeatureIds', 'pendingConsentFeatureIds', 'enableOptionalPermissions', 'unsupportedFeatureIds'])) return false;
  return isCorrelationId(value.token) && typeof value.expiresAt === 'number' && Number.isFinite(value.expiresAt)
    && ids(value.enableFeatureIds) && ids(value.disableFeatureIds) && ids(value.pendingConsentFeatureIds)
    && ids(value.unsupportedFeatureIds) && Array.isArray(value.enableOptionalPermissions)
    && value.enableOptionalPermissions.length <= 2
    && value.enableOptionalPermissions.every(permission => permission === 'contextMenus' || permission === 'tabGroups')
    && new Set(value.enableOptionalPermissions).size === value.enableOptionalPermissions.length
    && Array.isArray(value.slots) && value.slots.length <= 500
    && value.slots.every(slot => isRecord(slot) && hasOnlyKeys(slot, ['featureId', 'before', 'after'])
      && isValidFeatureStorageId(slot.featureId)
      && (slot.before === null || typeof slot.before === 'boolean')
      && (slot.after === null || typeof slot.after === 'boolean') && slot.before !== slot.after)
    && new Set(value.slots.map(slot => slot.featureId)).size === value.slots.length;
}

export type PreferencesImportMutation =
  | { type: 'feature.preferences-import-preview'; config: RaccoDeckExportConfig }
  | { type: 'feature.preferences-import-restore-preview'; receiptToken: string }
  | { type: 'feature.preferences-import-apply'; previewToken: string; approvedRiskFeatureIds: readonly string[] };
export type PreferencesImportSettingSource = 'imported' | 'migrated' | 'default' | 'restore';
export interface PreferencesImportPreview extends Omit<FeaturePresetPreview, 'kind' | 'slots'> {
  kind: 'import-preview'; mode: 'import' | 'restore';
  toggleSlots: readonly FeaturePresetSlot[];
  preferenceSlots: readonly PreferencesImportSlot[];
  warnings: readonly PreferencesImportWarning[];
  settingSources: Readonly<Record<string, Readonly<Record<string, PreferencesImportSettingSource>>>>;
}
export interface PreferencesImportCommit {
  kind: 'import-commit';
  status: 'applied-verified' | 'applied-unknown' | 'unchanged' | 'cancelled' | 'conflict' | 'rejected' | 'uncertain';
  acknowledged: boolean; receiptToken?: string;
  cleanupWarning?: 'reservation-release-failed';
}
export type PreferencesImportResult = PreferencesImportPreview | PreferencesImportCommit;

export function isPreferencesImportResult(value: unknown): value is PreferencesImportResult {
  if (!isRecord(value)) return false;
  if (value.kind === 'import-commit') {
    return hasOnlyKeys(value, ['kind', 'status', 'acknowledged', 'receiptToken', 'cleanupWarning'])
      && ['applied-verified', 'applied-unknown', 'unchanged', 'cancelled', 'conflict', 'rejected', 'uncertain'].includes(String(value.status))
      && typeof value.acknowledged === 'boolean'
      && (value.acknowledged === ['applied-verified', 'applied-unknown'].includes(String(value.status)))
      && (value.receiptToken === undefined || (value.status === 'applied-verified' && isCorrelationId(value.receiptToken)))
      && (value.cleanupWarning === undefined || value.cleanupWarning === 'reservation-release-failed');
  }
  if (value.kind !== 'import-preview' || !hasOnlyKeys(value, ['kind', 'mode', 'token', 'expiresAt', 'toggleSlots',
    'preferenceSlots', 'warnings', 'settingSources', 'enableFeatureIds', 'disableFeatureIds',
    'pendingConsentFeatureIds', 'enableOptionalPermissions', 'unsupportedFeatureIds'])) return false;
  const { mode, toggleSlots, preferenceSlots, warnings, settingSources, ...preset } = value;
  if (!['import', 'restore'].includes(String(mode)) || !isFeaturePresetResult({ ...preset, kind: 'preview', slots: toggleSlots })) return false;
  const presence = (item: unknown, container: boolean) => isRecord(item)
    && hasOnlyKeys(item, ['present', 'value']) && typeof item.present === 'boolean'
    && (container || !item.present ? !hasOwnResult(item, 'value') : hasOwnResult(item, 'value'));
  if (!Array.isArray(preferenceSlots) || preferenceSlots.length > 5000 || !preferenceSlots.every(slot => {
    if (!isRecord(slot) || !hasOnlyKeys(slot, ['kind', 'path', 'before', 'after'])
      || !['value', 'container'].includes(String(slot.kind)) || !Array.isArray(slot.path)
      || !slot.path.every(isSafeLegacyStorageKey) || !presence(slot.before, slot.kind === 'container')
      || !presence(slot.after, slot.kind === 'container')) return false;
    const path = slot.path;
    return path[0] === 'featureSettings' ? path.length === (slot.kind === 'container' ? 1 : 3)
      || (slot.kind === 'container' && path.length === 2)
      : path[0] === 'featureToggles' || path[0] === 'featureSettingsVersions'
        ? path.length === (slot.kind === 'container' ? 1 : 2)
        : path[0] === 'featureToggleMigrationVersion' && path.length === 1 && slot.kind === 'value';
  }) || new Set(preferenceSlots.map(slot => JSON.stringify(slot.path))).size !== preferenceSlots.length) return false;
  return Array.isArray(warnings) && warnings.length <= 5000 && warnings.every(warning => isRecord(warning)
    && hasOnlyKeys(warning, ['code', 'featureId', 'settingKey']) && isSafeLegacyStorageKey(warning.featureId)
    && (warning.code === 'unknown-owner' ? warning.settingKey === undefined
      : warning.code === 'unknown-setting' && isSafeLegacyStorageKey(warning.settingKey)))
    && isRecord(settingSources) && Object.entries(settingSources).every(([id, settings]) => isSafeLegacyStorageKey(id)
      && isRecord(settings) && Object.entries(settings).every(([key, source]) => isSafeLegacyStorageKey(key)
        && ['imported', 'migrated', 'default', 'restore'].includes(String(source))))
    && isWithinPayloadLimit(value);
}
