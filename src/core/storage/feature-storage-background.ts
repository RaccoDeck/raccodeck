import { browser } from 'wxt/browser';
import type { ManagedOptionalPermission } from '../feature-contract';
import { getBrowserSupport, isFeatureSupported } from '../browser/capabilities';
import {
  featureActivationDefinitions,
  featureSettingsMigrationDefinitions,
  featurePreferencesImportSettingsDefinitions,
} from '../feature-runtime-metadata';
import {
  createFeatureActivationPolicy,
  validateFeaturePresetCandidate,
  type FeatureActivationDefinition,
  type FeatureActivationPlan,
} from '../feature-activation-policy';
import {
  FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
  FEATURE_STORAGE_MUTATION_SOURCE,
  isFeatureSettingValue,
  isFeatureSettingsValue, isFeatureTogglesValue, isFeaturePresetResult,
  createFeatureStorageMutationRequest,
  type FeaturePresetMutation, type FeaturePresetResult, type FeaturePresetPreview, type FeaturePresetSlot,
  isPreferencesImportResult, type PreferencesImportMutation, type PreferencesImportResult, type PreferencesImportPreview,
  isFeatureStorageMutationRequest,
  isSafeLegacyStorageKey,
  type FeatureStorageMutation,
  type FeatureStorageMutationResponse,
} from '../messaging/feature-storage-mutations';
import {
  FEATURE_TOGGLE_OWNER_MIGRATIONS,
  getFeatureToggles,
  isFeatureEnabled,
  migrateFeatureStorageState,
  type FeatureSettings,
  type FeatureToggles,
} from './feature-toggles';
import {
  installLocalFeatureStorageMutationExecutor,
  runFeatureStorageMutation,
} from './feature-storage-client';
import { containsBrowserPermissions } from '../permissions/browser-permission-broker';
import {
  FEATURE_SETTINGS_STORAGE_KEY,
  FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
  FEATURE_TOGGLE_MIGRATION_VERSION,
  FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
  FEATURE_TOGGLES_STORAGE_KEY,
} from './feature-storage-keys';
import {
  ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
} from '../../platform/domains/services/account-switcher-grouping';
import {
  isUiLanguagePreference,
  UI_LANGUAGE_PREFERENCE_STORAGE_KEY,
} from './ui-language-preference-schema';
import {
  isUiThemePreference,
  UI_THEME_PREFERENCE_STORAGE_KEY,
} from './ui-theme-preference-schema';
import {
  findFeatureSettingsMigrationOutcome,
  isFeatureSettingsMigrationBlocked,
  migrateFeatureSettingsState,
  type FeatureSettingsMigrationDefinition,
  type FeatureSettingsMigrationOutcome,
  type FeatureSettingsVersionState,
} from '../../platform/runtime/feature-settings-migration';
import { isModuleSettingValueCompatible } from '../../platform/contracts/module-settings';

import { serializePresetRawState } from './feature-storage-validation';
import {
  preparePreferencesImport, planPreferencesImport, planPreferencesImportRestore,
  validatePreferencesImportRaw, samePreferencesImportRaw,
  type PreferencesImportRawState, type PreferencesImportPlan, type PreferencesImportSlot,
} from './feature-preferences-import';

const ACTIVATION_CONSENT_RISK_LEVELS = new Set([
  'write',
  'destructive',
  'debug',
  'session',
]);

const ACCOUNT_SWITCHER_GROUPING_FEATURE_ID = 'role-account-switcher';

export async function disableFeatureTogglesInBackground(
  updates: FeatureToggles,
): Promise<{ toggles: FeatureToggles }> {
  await runFeatureStorageMutation({
    approvedRiskFeatureIds: [],
    type: 'feature.activation-merge',
    updates,
  });
  return { toggles: await getFeatureToggles() };
}

interface FeatureStorageArea {
  get(keys?: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
  remove?(keys: string[]): Promise<void>;
}

function createDefaultFeatureStorageArea(): FeatureStorageArea {
  const resolveStorage = () => {
    const storage = browser?.storage?.local;
    if (!storage) throw new Error('Feature storage is unavailable in this runtime.');
    return storage;
  };
  return {
    async get(keys) {
      return await resolveStorage().get(keys) as Record<string, unknown>;
    },
    async set(values) {
      await resolveStorage().set(values);
    },
    async remove(keys) { await resolveStorage().remove(keys); },
  };
}

export type FeatureOptionalPermissionChecker = (
  permissions: readonly ManagedOptionalPermission[],
) => Promise<boolean>;

export interface FeatureStorageSnapshot {
  featureSettings: FeatureSettings;
  featureSettingsVersions: FeatureSettingsVersionState;
  featureToggles: FeatureToggles;
  migrationVersion?: number;
}

interface PreparedFeatureStorageState extends FeatureStorageSnapshot {
  hasStoredState: boolean;
  legacyMigrationApplied: boolean;
  migrationApplied: boolean;
  settingsMigrationApplied: boolean;
  settingsMigrationOutcomes: readonly FeatureSettingsMigrationOutcome[];
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function copyToggles(value: unknown): FeatureToggles {
  if (!isRecord(value)) return {};
  const toggles: FeatureToggles = {};
  for (const [featureId, enabled] of Object.entries(value)) {
    if (isSafeLegacyStorageKey(featureId) && typeof enabled === 'boolean') {
      toggles[featureId] = enabled;
    }
  }
  return toggles;
}

function copySettings(value: unknown): FeatureSettings {
  if (!isRecord(value)) return {};
  const settings: FeatureSettings = {};

  for (const [featureId, featureSettings] of Object.entries(value)) {
    if (!isSafeLegacyStorageKey(featureId) || !isRecord(featureSettings)) continue;
    const safeFeatureSettings: FeatureSettings[string] = {};
    for (const [settingKey, settingValue] of Object.entries(featureSettings)) {
      if (isSafeLegacyStorageKey(settingKey) && isFeatureSettingValue(settingValue)) {
        safeFeatureSettings[settingKey] = settingValue;
      }
    }
    settings[featureId] = safeFeatureSettings;
  }

  return settings;
}

function copySettingsVersions(value: unknown): FeatureSettingsVersionState {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([featureId]) => isSafeLegacyStorageKey(featureId)),
  );
}

interface PresetPreviewRecord {
  kind: 'preview'; raw: string; next: FeatureToggles; preview: FeaturePresetPreview;
  browser: string; grants: Record<string, boolean>; restoreSlots?: readonly FeaturePresetSlot[];
}
interface PresetReceiptRecord { kind: 'receipt'; slots: readonly FeaturePresetSlot[]; expiresAt: number }
type PresetRecord = PresetPreviewRecord | PresetReceiptRecord;
interface ImportPreviewRecord {
  kind: 'preview'; current: PreferencesImportRawState; plan: PreferencesImportPlan;
  preview: PreferencesImportPreview; browser: string; grants: Record<string, boolean>;
  rawPlan?: FeatureActivationPlan; restoreSlots?: readonly PreferencesImportSlot[];
}
interface ImportReceiptRecord { kind: 'receipt'; slots: readonly PreferencesImportSlot[]; expiresAt: number }
type ImportRecord = ImportPreviewRecord | ImportReceiptRecord;
export interface FeaturePresetTransactionOptions { now?: () => number }
function isPresetMutation(mutation: FeatureStorageMutation): mutation is FeaturePresetMutation {
  return mutation.type === 'feature.preset-preview' || mutation.type === 'feature.preset-restore-preview'
    || mutation.type === 'feature.preset-apply';
}
function isImportMutation(mutation: FeatureStorageMutation): mutation is PreferencesImportMutation {
  return mutation.type === 'feature.preferences-import-preview' || mutation.type === 'feature.preferences-import-restore-preview'
    || mutation.type === 'feature.preferences-import-apply';
}
export class FeatureStorageMutationExecutor {
  private readonly presetRecords = new Map<string, PresetRecord>();
  private readonly importRecords = new Map<string, ImportRecord>();

  private tail: Promise<unknown> = Promise.resolve();
  private readonly activationDefinitions: ReadonlyMap<string, FeatureActivationDefinition>;
  private readonly activationPolicy: ReturnType<typeof createFeatureActivationPolicy>;
  private readonly knownStateFeatureIds: ReadonlySet<string>;
  private readonly settingsDefinitionsById: ReadonlyMap<string, FeatureSettingsMigrationDefinition>;

  constructor(
    private readonly storage: FeatureStorageArea = createDefaultFeatureStorageArea(),
    activationDefinitions: readonly FeatureActivationDefinition[] = featureActivationDefinitions,
    private readonly optionalPermissionChecker: FeatureOptionalPermissionChecker =
      containsBrowserPermissions,
    private readonly settingsMigrationDefinitions: readonly FeatureSettingsMigrationDefinition[] =
      featureSettingsMigrationDefinitions,
    private readonly presetOptions: FeaturePresetTransactionOptions = {},
  ) {
    this.activationPolicy = createFeatureActivationPolicy(activationDefinitions);
    this.activationDefinitions = new Map(
      activationDefinitions.map((definition) => [definition.id, definition]),
    );

    const knownStateFeatureIds = new Set(this.activationPolicy.featureIds);
    for (const migration of FEATURE_TOGGLE_OWNER_MIGRATIONS) {
      if (!knownStateFeatureIds.has(migration.canonicalId)) continue;
      for (const legacyId of migration.legacyIds) {
        knownStateFeatureIds.add(legacyId);
      }
    }
    this.knownStateFeatureIds = knownStateFeatureIds;
    this.settingsDefinitionsById = new Map(
      settingsMigrationDefinitions.map((definition) => [definition.id, definition]),
    );
  }

  private async assertOptionalPermissions(plan: FeatureActivationPlan): Promise<void> {
    if (plan.enabledOptionalPermissions.length === 0) return;
    const browserSupport = await getBrowserSupport();
    const supportedPermissions = [...new Set(plan.enabledFeatureIds.flatMap((id) => {
      const definition = this.activationDefinitions.get(id)!;
      return isFeatureSupported(definition.browserSupport, browserSupport)
        ? definition.optionalPermissions ?? [] : [];
    }))];
    if (supportedPermissions.length === 0) return;
    const available = await this.optionalPermissionChecker(
      supportedPermissions,
    ).catch(() => false);
    if (!available) {
      throw new Error(
        `Optional browser permission is required: ${supportedPermissions.join(', ')}.`,
      );
    }
  }
  private assertKnownReplacementState(
    featureToggles: FeatureToggles,
    featureSettings: FeatureSettings,
  ): void {
    for (const featureId of [
      ...Object.keys(featureToggles),
      ...Object.keys(featureSettings),
    ]) {
      if (this.knownStateFeatureIds.has(featureId)) continue;
      throw new Error(`Activation state references unknown feature "${featureId}".`);
    }
  }

  private assertApprovedRiskActivations(
    plan: FeatureActivationPlan,
    approvedRiskFeatureIds: readonly string[],
  ): void {
    for (const featureId of approvedRiskFeatureIds) {
      const definition = this.activationDefinitions.get(featureId);
      if (!definition || !ACTIVATION_CONSENT_RISK_LEVELS.has(definition.riskLevel)) {
        throw new Error(`Activation approval references invalid risk feature "${featureId}".`);
      }
    }

    const approvedFeatureIds = new Set(approvedRiskFeatureIds);
    const missingConsent = plan.pendingConsentFeatureIds.filter(
      (featureId) => !approvedFeatureIds.has(featureId),
    );
    if (missingConsent.length > 0) {
      throw new Error(`Activation consent is required for: ${missingConsent.join(', ')}.`);
    }
  }

  private planMerge(current: FeatureToggles, updates: FeatureToggles): FeatureActivationPlan {
    const entries = Object.entries(updates);
    const disableFeatureIds = entries
      .filter(([, enabled]) => !enabled)
      .map(([featureId]) => featureId);
    const enableFeatureIds = entries
      .filter(([, enabled]) => enabled)
      .map(([featureId]) => featureId);

    return this.activationPolicy.plan(current, {
      disableFeatureIds,
      enableFeatureIds,
      mode: 'merge',
    });
  }

  private planReplacement(
    current: FeatureToggles,
    replacement: FeatureToggles,
  ): FeatureActivationPlan {
    const enableFeatureIds: string[] = [];
    const disableFeatureIds: string[] = [];
    for (const featureId of this.activationPolicy.featureIds) {
      if (replacement[featureId] === true) enableFeatureIds.push(featureId);
      if (hasOwn(replacement, featureId) && replacement[featureId] === false) {
        disableFeatureIds.push(featureId);
      }
    }

    return this.activationPolicy.plan(current, {
      disableFeatureIds,
      enableFeatureIds,
      mode: 'replace',
    });
  }

  private assertSettingMutationSupported(
    state: PreparedFeatureStorageState,
    featureId: string,
  ): void {
    const outcome = findFeatureSettingsMigrationOutcome(
      state.settingsMigrationOutcomes,
      featureId,
    );
    if (isFeatureSettingsMigrationBlocked(outcome)) {
      throw new Error(
        `Settings for "${featureId}" cannot be changed: ${outcome?.reason ?? outcome?.status}.`,
      );
    }
  }

  private assertValidSettingValue(
    featureId: string,
    settingKey: string,
    value: unknown,
  ): void {
    const migrationDefinition = this.settingsDefinitionsById.get(featureId);
    if (!migrationDefinition) return;
    const settingDefinition = migrationDefinition.settingDefinitions.find(
      (candidate) => candidate.key === settingKey,
    );
    if (!settingDefinition) {
      throw new Error(`Unknown setting "${settingKey}" for "${featureId}".`);
    }
    if (!isModuleSettingValueCompatible(settingDefinition, value)) {
      throw new Error(`Setting "${featureId}.${settingKey}" has an invalid value.`);
    }
  }

  execute(mutation: FeaturePresetMutation): Promise<FeaturePresetResult>;
  execute(mutation: PreferencesImportMutation): Promise<PreferencesImportResult>;
  execute(mutation: Exclude<FeatureStorageMutation, FeaturePresetMutation | PreferencesImportMutation>): Promise<FeatureStorageSnapshot>;
  execute(mutation: FeatureStorageMutation): Promise<FeatureStorageSnapshot | FeaturePresetResult | PreferencesImportResult>;
  execute(mutation: FeatureStorageMutation): Promise<FeatureStorageSnapshot | FeaturePresetResult | PreferencesImportResult> {
    if (isPresetMutation(mutation) || isImportMutation(mutation)) {
      createFeatureStorageMutationRequest(mutation);
      mutation = structuredClone(mutation);
    }
    const result = this.tail.then(
      () => this.executeNow(mutation),
      () => this.executeNow(mutation),
    );
    this.tail = result.catch(() => undefined);
    return result;
  }


  private presetNow(): number { return this.presetOptions.now?.() ?? Date.now(); }
  private expirePresetRecords(): void {
    for (const [id, record] of this.presetRecords) {
      if ((record.kind === 'preview' ? record.preview.expiresAt : record.expiresAt) <= this.presetNow()) this.presetRecords.delete(id);
    }
    for (const [id, record] of this.importRecords) {
      if ((record.kind === 'preview' ? record.preview.expiresAt : record.expiresAt) <= this.presetNow()) this.importRecords.delete(id);
    }
  }
  private savePresetRecord(record: PresetRecord): string {
    this.expirePresetRecords();
    if (this.presetRecords.size + this.importRecords.size >= 16) throw new Error('Preference token limit reached.');
    const token = 'preset-' + crypto.randomUUID();
    this.presetRecords.set(token, record);
    return token;
  }
  private saveImportRecord(record: ImportRecord): string {
    this.expirePresetRecords();
    if (this.presetRecords.size + this.importRecords.size >= 16) throw new Error('Preference token limit reached.');
    const token = 'import-' + crypto.randomUUID();
    this.importRecords.set(token, record);
    return token;
  }
  private async readImportRaw(): Promise<PreferencesImportRawState> {
    // Reuse the exact four-map read and refuse pending migrations before planning.
    const stored = await this.readPresetRaw();
    return validatePreferencesImportRaw(JSON.parse(stored.raw));
  }
  private async describeImport(current: PreferencesImportRawState, plan: PreferencesImportPlan,
    mode: 'import' | 'restore', rawPlan?: FeatureActivationPlan) {
    const described = await this.describePreset(current.featureToggles ?? {}, plan.next.featureToggles ?? {}, rawPlan);
    const { kind: _kind, slots, ...activation } = described.preview;
    const preview: PreferencesImportPreview = { ...activation, kind: 'import-preview', mode,
      toggleSlots: slots, preferenceSlots: plan.slots, warnings: plan.warnings, settingSources: plan.settingSources };
    if (!isPreferencesImportResult(preview)) throw new Error('Import review exceeds protocol limits.');
    return { preview, browser: described.browser, grants: described.grants };
  }
  private async readPresetRaw(): Promise<{ raw: string; toggles: FeatureToggles }> {
    const stored = await this.storage.get([FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY,
      FEATURE_SETTINGS_VERSIONS_STORAGE_KEY, FEATURE_TOGGLE_MIGRATION_VERSION_KEY]);
    if (!isRecord(stored)) throw new Error('Invalid raw preset preferences.');
    const toggles = hasOwn(stored, FEATURE_TOGGLES_STORAGE_KEY) ? stored[FEATURE_TOGGLES_STORAGE_KEY] : {};
    const settings = hasOwn(stored, FEATURE_SETTINGS_STORAGE_KEY) ? stored[FEATURE_SETTINGS_STORAGE_KEY] : {};
    if (!isFeatureTogglesValue(toggles) || !isFeatureSettingsValue(settings)) throw new Error('Invalid raw preset preferences.');
    const raw = serializePresetRawState(stored);
    if (new TextEncoder().encode(raw).length > 1_000_000) throw new Error('Preset raw state limit exceeded.');
    const marker = stored[FEATURE_TOGGLE_MIGRATION_VERSION_KEY];
    if (hasOwn(stored, FEATURE_TOGGLE_MIGRATION_VERSION_KEY)
      && (typeof marker !== 'number' || !Number.isInteger(marker) || marker < 0 || marker > FEATURE_TOGGLE_MIGRATION_VERSION)) {
      throw new Error('Invalid preset migration metadata.');
    }
    const migrated = migrateFeatureStorageState(toggles, settings);
    const settingsVersions = stored[FEATURE_SETTINGS_VERSIONS_STORAGE_KEY] ?? {};
    if (!isRecord(settingsVersions)) throw new Error('Invalid preset settings versions.');
    const settingsMigration = migrateFeatureSettingsState(settings, settingsVersions, this.settingsMigrationDefinitions);
    if (serializePresetRawState(migrated.toggles) !== serializePresetRawState(toggles)
      || serializePresetRawState(migrated.settings) !== serializePresetRawState(settings) || settingsMigration.changed
      || settingsMigration.outcomes.some(isFeatureSettingsMigrationBlocked)) {
      throw new Error('Preset preferences require separate migration.');
    }
    return { raw, toggles: structuredClone(toggles) };
  }
  private presetEffective(toggles: FeatureToggles, retainActive?: FeatureToggles): FeatureToggles {
    const effective: FeatureToggles = {};
    // The policy orders dependencies before consumers. Saved/default-on intent
    // is unavailable while a prerequisite is off, matching content lifecycle.
    for (const id of this.activationPolicy.featureIds) {
      const definition = this.activationDefinitions.get(id)!;
      effective[id] = isFeatureEnabled({ id, defaultEnabled: definition.defaultEnabled ?? false }, toggles)
        && (retainActive?.[id] === true || (definition.requiredFeatureIds ?? []).every(required => effective[required] === true));
    }
    return effective;
  }
  private presetRestore(current: FeatureToggles, slots: readonly FeaturePresetSlot[]): FeatureToggles {
    const next = { ...current };
    for (const slot of slots) {
      const value = hasOwn(current, slot.featureId) ? current[slot.featureId] : null;
      if (value !== slot.after) throw new Error('Preset restore affected preference changed.');
      if (slot.before === null) delete next[slot.featureId];
      else next[slot.featureId] = slot.before;
    }
    return next;
  }
  private async describePreset(current: FeatureToggles, next: FeatureToggles,
    rawPlan?: FeatureActivationPlan): Promise<{ preview: FeaturePresetPreview; browser: string; grants: Record<string, boolean> }> {
    const currentEffective = this.presetEffective(current);
    // Keep a currently available, still-intended consumer in validation so that
    // removing its prerequisite is rejected rather than silently disabling it.
    const effectivePlan = validateFeaturePresetCandidate(this.activationPolicy,
      currentEffective, this.presetEffective(next, currentEffective));
    const browserSupport = await getBrowserSupport();
    const pendingConsentFeatureIds = [...new Set([...(rawPlan?.pendingConsentFeatureIds ?? []), ...effectivePlan.pendingConsentFeatureIds])];
    const enabling = [...new Set([...(rawPlan?.enableFeatureIds ?? []), ...effectivePlan.enableFeatureIds])];
    const enabled = effectivePlan.enabledFeatureIds;
    const permissions = (ids: readonly string[]) => [...new Set(ids.flatMap(id => {
      const definition = this.activationDefinitions.get(id)!;
      return isFeatureSupported(definition.browserSupport, browserSupport) ? definition.optionalPermissions ?? [] : [];
    }))];
    const grants: Record<string, boolean> = {};
    for (const permission of permissions(enabled)) grants[permission] = await this.optionalPermissionChecker([permission]);
    const slots = this.activationPolicy.featureIds.map(featureId => ({ featureId,
      before: hasOwn(current, featureId) ? current[featureId] : null,
      after: hasOwn(next, featureId) ? next[featureId] : null,
    })).filter(slot => slot.before !== slot.after);
    if (slots.length > 500) throw new Error('Preset affected slot limit exceeded.');
    const preview: FeaturePresetPreview = { kind: 'preview', token: 'pending', expiresAt: this.presetNow() + 300_000,
      slots, enableFeatureIds: effectivePlan.enableFeatureIds, disableFeatureIds: effectivePlan.disableFeatureIds,
      pendingConsentFeatureIds, enableOptionalPermissions: permissions(enabling),
      unsupportedFeatureIds: enabled.filter(id => !isFeatureSupported(this.activationDefinitions.get(id)!.browserSupport, browserSupport)),
    };
    if (!isFeaturePresetResult(preview)) throw new Error('Preset preview exceeds protocol limits.');
    return { preview, browser: serializePresetRawState(browserSupport), grants };
  }
  private async executePresetNow(mutation: FeaturePresetMutation): Promise<FeaturePresetResult> {
    this.expirePresetRecords();
    const current = await this.readPresetRaw();
    if (mutation.type !== 'feature.preset-apply') {
      let next: FeatureToggles;
      let restoreSlots: readonly FeaturePresetSlot[] | undefined;
      let rawPlan: FeatureActivationPlan | undefined;
      if (mutation.type === 'feature.preset-preview') {
        rawPlan = this.planMerge(current.toggles, mutation.updates);
        next = { ...current.toggles, ...rawPlan.nextState };
      } else {
        const receipt = this.presetRecords.get(mutation.receiptToken);
        if (!receipt || receipt.kind !== 'receipt') throw new Error('Preset receipt expired or unavailable.');
        restoreSlots = receipt.slots;
        next = this.presetRestore(current.toggles, restoreSlots);
      }
      const described = await this.describePreset(current.toggles, next, rawPlan);
      const record: PresetPreviewRecord = { kind: 'preview', raw: current.raw, next, ...described, restoreSlots };
      record.preview.token = this.savePresetRecord(record);
      return structuredClone(record.preview);
    }
    const record = this.presetRecords.get(mutation.previewToken);
    if (!record || record.kind !== 'preview' || record.preview.expiresAt <= this.presetNow()) throw new Error('Preset preview expired or unavailable.');
    this.presetRecords.delete(mutation.previewToken); // Single use, also when a later write loses acknowledgement.
    if (!record.restoreSlots && current.raw !== record.raw) throw new Error('Preset preview preferences changed.');
    const next = record.restoreSlots ? this.presetRestore(current.toggles, record.restoreSlots) : record.next;
    const rawPlan = record.restoreSlots ? undefined : this.planMerge(current.toggles,
      Object.fromEntries(this.activationPolicy.featureIds.map(id => [id, next[id] === true])));
    const described = await this.describePreset(current.toggles, next, rawPlan);
    const effects = (preview: FeaturePresetPreview) => serializePresetRawState({ ...preview, token: 'same', expiresAt: 0 });
    if (described.browser !== record.browser || effects(described.preview) !== effects(record.preview)) throw new Error('Preset preview effects changed.');
    if (record.preview.expiresAt <= this.presetNow()) throw new Error('Preset preview expired.');
    for (const [permission, granted] of Object.entries(described.grants)) {
      if (!granted || (record.grants[permission] === false && !record.preview.enableOptionalPermissions.includes(permission as ManagedOptionalPermission))) {
        throw new Error('Preset browser grants changed or unavailable.');
      }
    }
    for (const id of mutation.approvedRiskFeatureIds) {
      if (!this.activationDefinitions.has(id) || !ACTIVATION_CONSENT_RISK_LEVELS.has(this.activationDefinitions.get(id)!.riskLevel)) throw new Error('Invalid preset activation consent.');
    }
    if (record.preview.pendingConsentFeatureIds.some(id => !mutation.approvedRiskFeatureIds.includes(id))) throw new Error('Preset activation consent required.');
    // Native browser/grant checks above can yield while another context changes preferences.
    // Compare raw state again after all async checks, directly before the native set.
    // This guards stale state; native changes after this read are not cross-API atomic.
    const commitCurrent = await this.readPresetRaw();
    if (commitCurrent.raw !== current.raw) throw new Error('Preset preferences changed during commit checks.');
    if (record.preview.expiresAt <= this.presetNow()) throw new Error('Preset preview expired.');
    if (record.preview.slots.length === 0) return { kind: 'commit', status: 'unchanged', verification: 'verified', acknowledged: false };
    try {
      await this.storage.set({ [FEATURE_TOGGLES_STORAGE_KEY]: next });
    } catch {
      return { kind: 'commit', status: 'uncertain', verification: 'unknown', acknowledged: false };
    }
    // Never manufacture a verified state from the pre-write plan after a failed read.
    try {
      const observed = await this.readPresetRaw();
      if (serializePresetRawState(observed.toggles) !== serializePresetRawState(next)) return { kind: 'commit', status: 'applied', verification: 'unknown', acknowledged: true };
      const receiptToken = this.savePresetRecord({ kind: 'receipt', slots: record.preview.slots, expiresAt: this.presetNow() + 300_000 });
      return { kind: 'commit', status: 'applied', verification: 'verified', acknowledged: true, receiptToken };
    } catch {
      return { kind: 'commit', status: 'applied', verification: 'unknown', acknowledged: true };
    }
  }

  private async readState(): Promise<FeatureStorageSnapshot & { hasStoredState: boolean }> {
    const result = await this.storage.get([
      FEATURE_TOGGLES_STORAGE_KEY,
      FEATURE_SETTINGS_STORAGE_KEY,
      FEATURE_SETTINGS_VERSIONS_STORAGE_KEY,
      FEATURE_TOGGLE_MIGRATION_VERSION_KEY,
    ]);
    const stored = isRecord(result) ? result : {};
    const storedVersion = Number(stored[FEATURE_TOGGLE_MIGRATION_VERSION_KEY]);

    return {
      featureSettings: copySettings(stored[FEATURE_SETTINGS_STORAGE_KEY]),
      featureSettingsVersions: copySettingsVersions(
        stored[FEATURE_SETTINGS_VERSIONS_STORAGE_KEY],
      ),
      featureToggles: copyToggles(stored[FEATURE_TOGGLES_STORAGE_KEY]),
      hasStoredState:
        hasOwn(stored, FEATURE_TOGGLES_STORAGE_KEY)
        || hasOwn(stored, FEATURE_SETTINGS_STORAGE_KEY)
        || hasOwn(stored, FEATURE_SETTINGS_VERSIONS_STORAGE_KEY),
      migrationVersion: Number.isInteger(storedVersion) && storedVersion >= 0 ? storedVersion : undefined,
    };
  }

  private async prepareState(): Promise<PreparedFeatureStorageState> {
    const current = await this.readState();
    let featureSettings = current.featureSettings;
    let featureToggles = current.featureToggles;
    let migrationVersion = current.migrationVersion;
    let legacyMigrationApplied = false;

    if (
      current.hasStoredState
      && (current.migrationVersion ?? 0) < FEATURE_TOGGLE_MIGRATION_VERSION
    ) {
      const migrated = migrateFeatureStorageState(featureToggles, featureSettings);
      featureSettings = copySettings(migrated.settings);
      featureToggles = copyToggles(migrated.toggles);
      migrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
      legacyMigrationApplied = true;
    }

    const settingsMigration = migrateFeatureSettingsState(
      featureSettings,
      current.featureSettingsVersions,
      this.settingsMigrationDefinitions,
    );
    for (const outcome of settingsMigration.outcomes) {
      if (!isFeatureSettingsMigrationBlocked(outcome)) continue;
      if (hasOwn(current.featureSettings, outcome.featureId)) {
        settingsMigration.settings[outcome.featureId] = {
          ...current.featureSettings[outcome.featureId],
        };
      } else {
        delete settingsMigration.settings[outcome.featureId];
      }
    }
    return {
      featureSettings: copySettings(settingsMigration.settings),
      featureSettingsVersions: copySettingsVersions(settingsMigration.versions),
      featureToggles,
      hasStoredState: current.hasStoredState,
      legacyMigrationApplied,
      migrationApplied: legacyMigrationApplied || settingsMigration.changed,
      migrationVersion,
      settingsMigrationApplied: settingsMigration.changed,
      settingsMigrationOutcomes: settingsMigration.outcomes,
    };
  }

  private async executeNow(mutation: FeatureStorageMutation): Promise<FeatureStorageSnapshot | FeaturePresetResult | PreferencesImportResult> {
    if (isPresetMutation(mutation)) return this.executePresetNow(mutation);
    if (isImportMutation(mutation)) {
      this.expirePresetRecords();
      let record: ImportPreviewRecord | undefined;
      if (mutation.type === 'feature.preferences-import-apply') {
        const candidate = this.importRecords.get(mutation.previewToken);
        if (!candidate || candidate.kind !== 'preview') return { kind: 'import-commit', status: 'rejected', acknowledged: false };
        this.importRecords.delete(mutation.previewToken); // Consume before any awaited read or write.
        record = candidate;
      }
      const current = await this.readImportRaw();
      if (mutation.type !== 'feature.preferences-import-apply') {
        let plan: PreferencesImportPlan;
        let rawPlan: FeatureActivationPlan | undefined;
        let restoreSlots: readonly PreferencesImportSlot[] | undefined;
        if (mutation.type === 'feature.preferences-import-preview') {
          const unversioned = featurePreferencesImportSettingsDefinitions.filter(definition => this.activationDefinitions.has(definition.id));
          const prepared = preparePreferencesImport(mutation.config, new Set(this.activationPolicy.featureIds), this.settingsMigrationDefinitions, unversioned);
          rawPlan = this.planMerge(current.featureToggles ?? {}, prepared.toggleUpdates);
          const changedIds = new Set([...Object.keys(prepared.toggleUpdates), ...rawPlan.enableFeatureIds, ...rawPlan.disableFeatureIds]);
          const updates = Object.fromEntries([...changedIds].map(id => [id, rawPlan!.nextState[id] === true]));
          plan = planPreferencesImport(current, prepared, updates);
        } else {
          const receipt = this.importRecords.get(mutation.receiptToken);
          if (!receipt || receipt.kind !== 'receipt') throw new Error('Import receipt expired or unavailable.');
          restoreSlots = receipt.slots;
          plan = planPreferencesImportRestore(current, restoreSlots);
        }
        const described = await this.describeImport(current, plan, restoreSlots ? 'restore' : 'import', rawPlan);
        if (!samePreferencesImportRaw(await this.readImportRaw(), current)) throw new Error('Import preferences changed during review.');
        const previewRecord: ImportPreviewRecord = { kind: 'preview', current, plan, ...described, rawPlan, restoreSlots };
        previewRecord.preview.token = this.saveImportRecord(previewRecord);
        return structuredClone(previewRecord.preview);
      }
      if (!record) throw new Error('Import review unavailable.');
      if (record.preview.expiresAt <= this.presetNow()) return { kind: 'import-commit', status: 'rejected', acknowledged: false };
      if (!record.restoreSlots && !samePreferencesImportRaw(current, record.current)) return { kind: 'import-commit', status: 'conflict', acknowledged: false };
      let plan: PreferencesImportPlan;
      try { plan = record.restoreSlots ? planPreferencesImportRestore(current, record.restoreSlots) : record.plan; }
      catch { return { kind: 'import-commit', status: 'conflict', acknowledged: false }; }
      const described = await this.describeImport(current, plan, record.preview.mode, record.rawPlan);
      const effects = (preview: PreferencesImportPreview) => serializePresetRawState({
        enable: preview.enableFeatureIds, disable: preview.disableFeatureIds, consent: preview.pendingConsentFeatureIds,
        permissions: preview.enableOptionalPermissions, unsupported: preview.unsupportedFeatureIds,
      });
      if (described.browser !== record.browser || effects(described.preview) !== effects(record.preview)) {
        return { kind: 'import-commit', status: 'conflict', acknowledged: false };
      }
      for (const [permission, granted] of Object.entries(described.grants)) {
        if (!granted || (record.grants[permission] === false
          && !record.preview.enableOptionalPermissions.includes(permission as ManagedOptionalPermission))) {
          return { kind: 'import-commit', status: 'rejected', acknowledged: false };
        }
      }
      for (const id of mutation.approvedRiskFeatureIds) {
        if (!this.activationDefinitions.has(id) || !ACTIVATION_CONSENT_RISK_LEVELS.has(this.activationDefinitions.get(id)!.riskLevel)) {
          return { kind: 'import-commit', status: 'rejected', acknowledged: false };
        }
      }
      if (record.preview.pendingConsentFeatureIds.some(id => !mutation.approvedRiskFeatureIds.includes(id))) {
        return { kind: 'import-commit', status: 'rejected', acknowledged: false };
      }
      // All four maps are checked after async capabilities/grants and before each native mutation.
      if (!samePreferencesImportRaw(await this.readImportRaw(), current) || record.preview.expiresAt <= this.presetNow()) {
        return { kind: 'import-commit', status: 'conflict', acknowledged: false };
      }
      if (plan.slots.length === 0) return { kind: 'import-commit', status: 'unchanged', acknowledged: false };
      const writes: Record<string, unknown> = {};
      const removals: string[] = [];
      for (const key of ['featureToggles', 'featureSettings', 'featureSettingsVersions', 'featureToggleMigrationVersion'] as const) {
        if (serializePresetRawState(hasOwn(current, key) ? { value: current[key] } : {})
          === serializePresetRawState(hasOwn(plan.next, key) ? { value: plan.next[key] } : {})) continue;
        if (hasOwn(plan.next, key)) writes[key] = plan.next[key];
        else removals.push(key);
      }
      if (removals.length && !this.storage.remove) return { kind: 'import-commit', status: 'rejected', acknowledged: false };
      try {
        if (Object.keys(writes).length) await this.storage.set(writes);
        if (removals.length) {
          const intermediate = { ...current, ...writes } as PreferencesImportRawState;
          if (!samePreferencesImportRaw(await this.readImportRaw(), intermediate) || record.preview.expiresAt <= this.presetNow()) {
            return { kind: 'import-commit', status: Object.keys(writes).length ? 'uncertain' : 'conflict', acknowledged: false };
          }
          await this.storage.remove!(removals);
        }
      } catch { return { kind: 'import-commit', status: 'uncertain', acknowledged: false }; }
      // Native APIs are not a CAS transaction; only a complete readback qualifies the result.
      try {
        if (!samePreferencesImportRaw(await this.readImportRaw(), plan.next)) return { kind: 'import-commit', status: 'applied-unknown', acknowledged: true };
        const receiptToken = this.saveImportRecord({ kind: 'receipt', slots: plan.slots, expiresAt: this.presetNow() + 300_000 });
        return { kind: 'import-commit', status: 'applied-verified', acknowledged: true, receiptToken };
      } catch { return { kind: 'import-commit', status: 'applied-unknown', acknowledged: true }; }
    }
    const current = await this.prepareState();

    if (mutation.type === 'ui.language-set') {
      if (!isUiLanguagePreference(mutation.value)) {
        throw new Error('Language preference is invalid.');
      }
      await this.storage.set({
        [UI_LANGUAGE_PREFERENCE_STORAGE_KEY]: mutation.value,
      });
      return {
        featureSettings: copySettings(current.featureSettings),
        featureSettingsVersions: copySettingsVersions(current.featureSettingsVersions),
        featureToggles: copyToggles(current.featureToggles),
        migrationVersion: current.migrationVersion,
      };
    }

    if (mutation.type === 'ui.theme-set') {
      if (!isUiThemePreference(mutation.value)) {
        throw new Error('Theme preference is invalid.');
      }
      await this.storage.set({
        [UI_THEME_PREFERENCE_STORAGE_KEY]: mutation.value,
      });
      return {
        featureSettings: copySettings(current.featureSettings),
        featureSettingsVersions: copySettingsVersions(current.featureSettingsVersions),
        featureToggles: copyToggles(current.featureToggles),
        migrationVersion: current.migrationVersion,
      };
    }

    if (mutation.type === 'feature.activation-state-replace') {
      this.assertKnownReplacementState(
        mutation.featureToggles,
        mutation.featureSettings,
      );
      const migrated = migrateFeatureStorageState(
        copyToggles(mutation.featureToggles),
        copySettings(mutation.featureSettings),
      );
      const settingsMigration = migrateFeatureSettingsState(
        migrated.settings,
        {},
        this.settingsMigrationDefinitions,
      );
      const plan = this.planReplacement(current.featureToggles, migrated.toggles);
      this.assertApprovedRiskActivations(plan, mutation.approvedRiskFeatureIds);
      await this.assertOptionalPermissions(plan);

      const featureToggles = copyToggles(migrated.toggles);
      Object.assign(featureToggles, plan.nextState);
      const snapshot: FeatureStorageSnapshot = {
        featureSettings: copySettings(settingsMigration.settings),
        featureSettingsVersions: copySettingsVersions(settingsMigration.versions),
        featureToggles,
        migrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      };
      await this.storage.set({
        [FEATURE_SETTINGS_STORAGE_KEY]: snapshot.featureSettings,
        [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: snapshot.featureSettingsVersions,
        [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: snapshot.migrationVersion,
        [FEATURE_TOGGLES_STORAGE_KEY]: snapshot.featureToggles,
      });
      return snapshot;
    }

    const base: FeatureStorageSnapshot = {
      featureSettings: copySettings(current.featureSettings),
      featureSettingsVersions: copySettingsVersions(current.featureSettingsVersions),
      featureToggles: copyToggles(current.featureToggles),
      migrationVersion: current.migrationVersion,
    };

    if (mutation.type === 'feature.migrate') {
      if (current.migrationApplied) {
        await this.storage.set({
          [FEATURE_SETTINGS_STORAGE_KEY]: base.featureSettings,
          ...(current.settingsMigrationApplied
            ? { [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: base.featureSettingsVersions }
            : {}),
          ...(current.legacyMigrationApplied
            ? {
                [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: base.migrationVersion,
                [FEATURE_TOGGLES_STORAGE_KEY]: base.featureToggles,
              }
            : {}),
        });
      }
      return base;
    }

    let writeSettings = false;
    let writeSettingsVersions = false;
    let writeToggles = false;

    switch (mutation.type) {
      case 'account-grouping.bucket-assign': {
        const currentSettings =
          base.featureSettings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID] ?? {};
        const storedConfig = parseAccountSwitcherGroupingConfigJson(
          currentSettings[ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY],
        );
        const fallbackConfig = parseAccountSwitcherGroupingConfigJson(
          mutation.fallbackConfig,
        );
        if (!fallbackConfig) {
          throw new Error('Account grouping fallback configuration is invalid.');
        }

        const sourceConfig = storedConfig ?? fallbackConfig;
        const nextConfig = {
          ...sourceConfig,
          bucketAssignments: {
            ...sourceConfig.bucketAssignments,
            [mutation.groupKey]: mutation.bucketKey,
          },
        };
        base.featureSettings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID] = {
          ...currentSettings,
          [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]:
            serializeAccountSwitcherGroupingConfig(nextConfig),
        };
        writeSettings = true;
        break;
      }
      case 'account-grouping.favorite-toggle': {
        const currentSettings =
          base.featureSettings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID] ?? {};
        const storedConfig = parseAccountSwitcherGroupingConfigJson(
          currentSettings[ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY],
        );
        const fallbackConfig = parseAccountSwitcherGroupingConfigJson(
          mutation.fallbackConfig,
        );
        if (!fallbackConfig) {
          throw new Error('Account grouping fallback configuration is invalid.');
        }

        let nextConfig = fallbackConfig;
        if (storedConfig) {
          const favorites = new Set(storedConfig.favorites);
          if (favorites.has(mutation.groupKey)) {
            favorites.delete(mutation.groupKey);
          } else {
            favorites.add(mutation.groupKey);
          }
          nextConfig = {
            ...storedConfig,
            favorites: Array.from(favorites),
          };
        }

        base.featureSettings[ACCOUNT_SWITCHER_GROUPING_FEATURE_ID] = {
          ...currentSettings,
          [ACCOUNT_SWITCHER_GROUPING_CONFIG_SETTING_KEY]:
            serializeAccountSwitcherGroupingConfig(nextConfig),
        };
        writeSettings = true;
        break;
      }
      case 'feature.activation-merge': {
        const plan = this.planMerge(base.featureToggles, mutation.updates);
        this.assertApprovedRiskActivations(plan, mutation.approvedRiskFeatureIds);
        await this.assertOptionalPermissions(plan);
        Object.assign(base.featureToggles, plan.nextState);
        writeToggles = true;
        break;
      }
      case 'feature.setting-set': {
        this.assertSettingMutationSupported(current, mutation.featureId);
        this.assertValidSettingValue(
          mutation.featureId,
          mutation.settingKey,
          mutation.value,
        );
        base.featureSettings[mutation.featureId] = {
          ...(base.featureSettings[mutation.featureId] ?? {}),
          [mutation.settingKey]: mutation.value,
        };
        const settingsMigration = migrateFeatureSettingsState(
          base.featureSettings,
          base.featureSettingsVersions,
          this.settingsMigrationDefinitions,
          { initializeFeatureIds: [mutation.featureId] },
        );
        const outcome = findFeatureSettingsMigrationOutcome(
          settingsMigration.outcomes,
          mutation.featureId,
        );
        if (isFeatureSettingsMigrationBlocked(outcome)) {
          throw new Error(
            `Settings for "${mutation.featureId}" cannot be changed: ${outcome?.reason ?? outcome?.status}.`,
          );
        }
        base.featureSettings = copySettings(settingsMigration.settings);
        base.featureSettingsVersions = copySettingsVersions(settingsMigration.versions);
        writeSettings = true;
        writeSettingsVersions = settingsMigration.changed;
        break;
      }
      case 'feature.settings-reset':
        this.assertSettingMutationSupported(current, mutation.featureId);
        if (mutation.featureId in base.featureSettings) {
          delete base.featureSettings[mutation.featureId];
          writeSettings = true;
        }
        if (mutation.featureId in base.featureSettingsVersions) {
          delete base.featureSettingsVersions[mutation.featureId];
          writeSettingsVersions = true;
        }
        if (!writeSettings && !writeSettingsVersions && !current.migrationApplied) {
          return base;
        }
        break;
    }

    base.migrationVersion = Math.max(
      current.migrationVersion ?? 0,
      FEATURE_TOGGLE_MIGRATION_VERSION,
    );
    await this.storage.set({
      ...(current.migrationApplied || writeSettings
        ? { [FEATURE_SETTINGS_STORAGE_KEY]: base.featureSettings }
        : {}),
      ...(current.settingsMigrationApplied || writeSettingsVersions
        ? { [FEATURE_SETTINGS_VERSIONS_STORAGE_KEY]: base.featureSettingsVersions }
        : {}),
      [FEATURE_TOGGLE_MIGRATION_VERSION_KEY]: base.migrationVersion,
      ...(current.legacyMigrationApplied || writeToggles
        ? { [FEATURE_TOGGLES_STORAGE_KEY]: base.featureToggles }
        : {}),
    });
    return base;
  }
}

export const featureStorageMutationExecutor = new FeatureStorageMutationExecutor();

function responseCorrelationId(message: unknown): string {
  if (message && typeof message === 'object') {
    const correlationId = (message as { correlationId?: unknown }).correlationId;
    if (typeof correlationId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(correlationId)) {
      return correlationId;
    }
  }
  return 'invalid';
}

function errorResponse(message: unknown, error: string): FeatureStorageMutationResponse {
  return {
    correlationId: responseCorrelationId(message),
    error: error.slice(0, 500) || 'Feature storage mutation failed.',
    ok: false,
    schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
    source: FEATURE_STORAGE_MUTATION_SOURCE,
  };
}

export async function runFeatureStorageMutationInBackground(
  message: unknown,
  sender: { id?: string },
  executor: FeatureStorageMutationExecutor = featureStorageMutationExecutor,
): Promise<FeatureStorageMutationResponse> {
  if (!isFeatureStorageMutationRequest(message)) {
    return errorResponse(message, 'Invalid feature storage mutation request.');
  }
  if (!sender.id || sender.id !== browser.runtime.id) {
    return errorResponse(message, 'Feature storage mutation sender is not authorized.');
  }

  try {
    const result = await executor.execute(message.mutation);
    return {
      correlationId: message.correlationId,
      ok: true,
      ...(isPresetMutation(message.mutation) && isFeaturePresetResult(result) ? { presetResult: result } : {}),
      ...(isImportMutation(message.mutation) && isPreferencesImportResult(result) ? { importResult: result } : {}),
      schemaVersion: FEATURE_STORAGE_MUTATION_SCHEMA_VERSION,
      source: FEATURE_STORAGE_MUTATION_SOURCE,
    };
  } catch (error) {
    return errorResponse(
      message,
      error instanceof Error ? error.message : 'Feature storage mutation failed.',
    );
  }
}

export function installFeatureStorageBackgroundExecutor(): () => void {
  return installLocalFeatureStorageMutationExecutor((mutation) =>
    featureStorageMutationExecutor.execute(mutation),
  );
}
