import type { RaccoDeckExportConfig } from '../feature-presets';
import type { FeatureSettings, FeatureToggles } from './feature-toggles';
import { isSafeLegacyStorageKey, serializePresetRawState } from './feature-storage-validation';
import {
  migrateFeatureSettingsState, isFeatureSettingsMigrationBlocked,
  type FeatureSettingsMigrationDefinition, type FeatureSettingsVersionState,
} from '../../platform/runtime/feature-settings-migration';
import { isModuleSettingValueCompatible } from '../../platform/contracts/module-settings';

export interface PreferencesImportRawState {
  featureToggles?: FeatureToggles;
  featureSettings?: FeatureSettings;
  featureSettingsVersions?: FeatureSettingsVersionState;
  featureToggleMigrationVersion?: number;
}
export interface PreferencesImportPresence { present: boolean; value?: unknown }
export interface PreferencesImportSlot {
  kind: 'value' | 'container';
  path: readonly string[];
  before: PreferencesImportPresence;
  after: PreferencesImportPresence;
}
export interface PreferencesImportWarning {
  code: 'unknown-owner' | 'unknown-setting'; featureId: string; settingKey?: string;
}
export type PreferencesImportSettingSource = 'imported' | 'migrated' | 'default' | 'restore';
export type PreferencesImportSettingSources = Record<string, Record<string, PreferencesImportSettingSource>>;
export interface PreparedPreferencesImport {
  toggleUpdates: FeatureToggles;
  settings: FeatureSettings;
  versions: FeatureSettingsVersionState;
  explicitKeys: Readonly<Record<string, readonly string[]>>;
  warnings: readonly PreferencesImportWarning[];
  settingSources: PreferencesImportSettingSources;
}
export interface PreferencesImportPlan {
  next: PreferencesImportRawState;
  slots: readonly PreferencesImportSlot[];
  warnings: readonly PreferencesImportWarning[];
  settingSources: PreferencesImportSettingSources;
}

const keys = ['featureToggles', 'featureSettings', 'featureSettingsVersions', 'featureToggleMigrationVersion'] as const;
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
  && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const scalar = (value: unknown) => typeof value === 'boolean' || typeof value === 'string'
  || (typeof value === 'number' && Number.isFinite(value));

/** Complete raw snapshot, including absent containers and inert legacy owners/versions. */
export function validatePreferencesImportRaw(raw: unknown): PreferencesImportRawState {
  if (!record(raw) || Object.keys(raw).some(key => !(keys as readonly string[]).includes(key))) throw new Error('Invalid import raw state.');
  for (const key of keys.slice(0, 3)) {
    if (!own(raw, key)) continue;
    const map = raw[key];
    if (!record(map) || Object.keys(map).some(id => !isSafeLegacyStorageKey(id))) throw new Error('Invalid preference map.');
    if (key === 'featureToggles' && Object.values(map).some(value => typeof value !== 'boolean')) throw new Error('Invalid saved toggle.');
    if (key === 'featureSettings') for (const values of Object.values(map)) {
      if (!record(values) || Object.entries(values).some(([name, value]) => !isSafeLegacyStorageKey(name) || !scalar(value))) throw new Error('Invalid saved settings.');
    }
  }
  if (own(raw, 'featureToggleMigrationVersion') && (typeof raw.featureToggleMigrationVersion !== 'number'
    || !Number.isInteger(raw.featureToggleMigrationVersion) || raw.featureToggleMigrationVersion < 0
    || raw.featureToggleMigrationVersion > 2)) throw new Error('Invalid toggle migration version.');
  const serialized = serializePresetRawState(raw);
  if (new TextEncoder().encode(serialized).length > 1_000_000) throw new Error('Import raw state exceeds size limit.');
  return structuredClone(raw) as PreferencesImportRawState;
}

export function samePreferencesImportRaw(a: PreferencesImportRawState, b: PreferencesImportRawState): boolean {
  return serializePresetRawState(a) === serializePresetRawState(b);
}

/** Imported settings alone migrate from v0; current merged settings never do. */
export function preparePreferencesImport(
  config: RaccoDeckExportConfig,
  knownFeatureIds: ReadonlySet<string>,
  definitions: readonly FeatureSettingsMigrationDefinition[],
  unversionedDefinitions: readonly Pick<FeatureSettingsMigrationDefinition, 'id' | 'settingDefinitions'>[] = [],
): PreparedPreferencesImport {
  if (!record(config) || !record(config.toggles)
    || (config.settings !== undefined && !record(config.settings))) throw new Error('Invalid import configuration.');
  if (config.version !== '0.1.0') throw new Error('Unsupported import format version.');
  const warnings: PreferencesImportWarning[] = [];
  const toggleUpdates: FeatureToggles = {};
  const imported: FeatureSettings = {};
  const explicitKeys: Record<string, readonly string[]> = {};
  for (const [id, enabled] of Object.entries(config.toggles)) {
    if (!isSafeLegacyStorageKey(id) || typeof enabled !== 'boolean') throw new Error('Invalid imported toggle.');
    if (knownFeatureIds.has(id)) toggleUpdates[id] = enabled;
    else warnings.push({ code: 'unknown-owner', featureId: id });
  }
  for (const [id, values] of Object.entries(config.settings ?? {})) {
    if (!isSafeLegacyStorageKey(id) || !record(values)
      || Object.entries(values).some(([key, value]) => !isSafeLegacyStorageKey(key) || !scalar(value))) throw new Error('Invalid imported settings.');
    if (!knownFeatureIds.has(id)) { warnings.push({ code: 'unknown-owner', featureId: id }); continue; }
    if (Object.keys(values).length === 0) continue;
    imported[id] = { ...values };
    explicitKeys[id] = Object.keys(values);
  }
  const migrated = migrateFeatureSettingsState(imported, {}, definitions.filter(def => own(imported, def.id)), {
    explicitKeys, validateKnownValues: true,
  });
  if (migrated.outcomes.some(isFeatureSettingsMigrationBlocked)) throw new Error('Imported settings migration blocked.');
  for (const [id, values] of Object.entries(migrated.settings)) {
    const schema = definitions.find(def => def.id === id) ?? unversionedDefinitions.find(def => def.id === id);
    if (schema && Object.entries(values).some(([key, value]) => {
      const setting = schema.settingDefinitions.find(candidate => candidate.key === key);
      return setting && !isModuleSettingValueCompatible(setting, value, { enforceBounds: true });
    })) throw new Error('Imported setting value is invalid.');
    const known = new Set(schema?.settingDefinitions.map(setting => setting.key) ?? []);
    for (const key of Object.keys(values)) if (!known.has(key)) {
      warnings.push({ code: 'unknown-setting', featureId: id, settingKey: key });
      delete values[key];
    }
    const marked = (migrated.explicitKeys?.[id] ?? explicitKeys[id] ?? []).filter(key => known.has(key));
    if (migrated.explicitKeys) (migrated.explicitKeys as Record<string, readonly string[]>)[id] = marked;
    else explicitKeys[id] = marked;
    // An entirely unknown import must not seed unrelated defaults/version metadata.
    if (marked.length === 0) { delete migrated.settings[id]; delete migrated.versions[id]; }
  }
  const marks = migrated.explicitKeys ?? explicitKeys;
  const settingSources: PreferencesImportSettingSources = {};
  for (const [id, values] of Object.entries(migrated.settings)) {
    const explicit = new Set(marks[id] ?? []);
    settingSources[id] = Object.fromEntries(Object.keys(values).map((key): [string, PreferencesImportSettingSource] => [key,
      own(imported[id] ?? {}, key) ? 'imported' : explicit.has(key) ? 'migrated' : 'default']));
  }
  return { toggleUpdates, settings: migrated.settings, versions: migrated.versions,
    explicitKeys: marks, warnings, settingSources };
}

function presence(value: unknown, key: string): PreferencesImportPresence {
  return record(value) && own(value, key) ? { present: true, value: value[key] } : { present: false };
}

/** Map presence is separate from value leaves, so sibling choices remain independent. */
export function diffPreferencesImportRaw(before: PreferencesImportRawState, after: PreferencesImportRawState): PreferencesImportSlot[] {
  const slots: PreferencesImportSlot[] = [];
  const visit = (a: unknown, b: unknown, key: string, path: string[], depth: number) => {
    const left = presence(a, key), right = presence(b, key);
    if (depth > 0) {
      if (left.present !== right.present) slots.push({ kind: 'container', path, before: { present: left.present }, after: { present: right.present } });
      const names = new Set([...Object.keys(record(left.value) ? left.value : {}), ...Object.keys(record(right.value) ? right.value : {})]);
      for (const name of [...names].sort()) visit(left.value, right.value, name, [...path, name], depth - 1);
    } else if (serializePresetRawState(left) !== serializePresetRawState(right)) slots.push({ kind: 'value', path, before: left, after: right });
  };
  for (const key of keys) visit(before, after, key, [key], key === 'featureSettings' ? 2 : key === 'featureToggleMigrationVersion' ? 0 : 1);
  return slots;
}

/** Owner supplies only approved changes/dependencies, never unrelated materialized defaults. */
export function planPreferencesImport(
  currentRaw: PreferencesImportRawState,
  prepared: PreparedPreferencesImport,
  resolvedToggleUpdates: FeatureToggles = prepared.toggleUpdates,
): PreferencesImportPlan {
  const current = validatePreferencesImportRaw(currentRaw), next = structuredClone(current);
  if (Object.entries(resolvedToggleUpdates).some(([id, enabled]) => !isSafeLegacyStorageKey(id) || typeof enabled !== 'boolean')) throw new Error('Invalid resolved import updates.');
  if (Object.keys(resolvedToggleUpdates).length) next.featureToggles = { ...next.featureToggles, ...resolvedToggleUpdates };
  for (const [id, values] of Object.entries(prepared.settings)) {
    if (!own(prepared.versions, id) && own(current.featureSettingsVersions ?? {}, id)
      && current.featureSettingsVersions![id] !== 0) throw new Error('Affected unversioned settings metadata is blocked.');
    if (own(prepared.versions, id) && own(current.featureSettingsVersions ?? {}, id)) {
      const stored = current.featureSettingsVersions![id], importedVersion = prepared.versions[id];
      if (typeof stored !== 'number' || !Number.isInteger(stored) || stored < 0
        || typeof importedVersion !== 'number' || stored > importedVersion) throw new Error('Affected settings version is blocked.');
    }
    const latest = { ...(next.featureSettings?.[id] ?? {}) }, explicit = new Set(prepared.explicitKeys[id] ?? []);
    for (const [key, value] of Object.entries(values)) if (explicit.has(key) || !own(latest, key)) latest[key] = value;
    next.featureSettings = { ...next.featureSettings, [id]: latest };
    if (own(prepared.versions, id)) next.featureSettingsVersions = { ...next.featureSettingsVersions, [id]: prepared.versions[id] };
  }
  if (!samePreferencesImportRaw(current, next)) next.featureToggleMigrationVersion = 2;
  validatePreferencesImportRaw(next);
  const slots = diffPreferencesImportRaw(current, next);
  const settingSources: PreferencesImportSettingSources = {};
  for (const slot of slots) if (slot.kind === 'value' && slot.path[0] === 'featureSettings' && slot.path.length === 3) {
    const source = prepared.settingSources[slot.path[1]]?.[slot.path[2]];
    if (source) (settingSources[slot.path[1]] ??= {})[slot.path[2]] = source;
  }
  return { next, slots, warnings: prepared.warnings, settingSources };
}

function atPath(raw: PreferencesImportRawState, path: readonly string[]): PreferencesImportPresence {
  let parent: unknown = raw;
  for (const key of path.slice(0, -1)) parent = record(parent) ? parent[key] : undefined;
  return presence(parent, path[path.length - 1]);
}
function assignPath(raw: PreferencesImportRawState, path: readonly string[], value: PreferencesImportPresence) {
  let parent = raw as Record<string, unknown>;
  for (const key of path.slice(0, -1)) {
    if (!record(parent[key])) parent[key] = {};
    parent = parent[key] as Record<string, unknown>;
  }
  if (value.present) parent[path[path.length - 1]] = structuredClone(value.value);
  else delete parent[path[path.length - 1]];
}

/** Validate affected values first; restore into latest without undoing unrelated siblings. */
export function planPreferencesImportRestore(currentRaw: PreferencesImportRawState, slots: readonly PreferencesImportSlot[]): PreferencesImportPlan {
  const current = validatePreferencesImportRaw(currentRaw), next = structuredClone(current);
  for (const slot of slots) {
    if (!slot.path.length || !keys.includes(slot.path[0] as typeof keys[number]) || slot.path.some(key => !isSafeLegacyStorageKey(key))) throw new Error('Invalid import receipt slot.');
    const actual = atPath(current, slot.path);
    if (slot.kind === 'value' ? serializePresetRawState(actual) !== serializePresetRawState(slot.after)
      : actual.present !== slot.after.present || (actual.present && !record(actual.value))) throw new Error('Affected import preferences changed.');
  }
  for (const slot of slots.filter(slot => slot.kind === 'value'
    && slot.path[0] !== 'featureToggleMigrationVersion' && slot.path[0] !== 'featureSettingsVersions')) assignPath(next, slot.path, slot.before);
  for (const slot of slots.filter(slot => slot.kind === 'value' && slot.path[0] === 'featureSettingsVersions')) {
    const retained = next.featureSettings?.[slot.path[1]];
    if (slot.before.present || !retained || Object.keys(retained).length === 0) assignPath(next, slot.path, slot.before);
  }
  for (const slot of slots.filter(slot => slot.kind === 'container').sort((a, b) => b.path.length - a.path.length)) {
    const actual = atPath(next, slot.path);
    if (!slot.before.present && actual.present && record(actual.value) && Object.keys(actual.value).length === 0) assignPath(next, slot.path, { present: false });
    else if (slot.before.present && !actual.present) assignPath(next, slot.path, { present: true, value: {} });
  }
  for (const slot of slots.filter(slot => slot.kind === 'value' && slot.path[0] === 'featureToggleMigrationVersion')) {
    const hasRetainedPreferences = Object.keys(next.featureToggles ?? {}).length > 0
      || Object.values(next.featureSettings ?? {}).some(values => Object.keys(values).length > 0)
      || Object.keys(next.featureSettingsVersions ?? {}).length > 0;
    if (slot.before.present || !hasRetainedPreferences) assignPath(next, slot.path, slot.before);
  }
  validatePreferencesImportRaw(next);
  const settingSources: PreferencesImportSettingSources = {};
  for (const slot of slots) if (slot.kind === 'value' && slot.path[0] === 'featureSettings' && slot.path.length === 3) {
    (settingSources[slot.path[1]] ??= {})[slot.path[2]] = 'restore';
  }
  return { next, slots: diffPreferencesImportRaw(current, next), warnings: [], settingSources };
}
