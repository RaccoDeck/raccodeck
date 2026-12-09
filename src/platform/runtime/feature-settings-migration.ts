import {
  isModuleSettingValueCompatible,
  validateModuleSettingsContract,
  type ModuleSettingValue,
  type ModuleSettingsContractV1,
  type ModuleSettingDefinition,
} from '../contracts/module-settings';

export type FeatureSettingsState = Record<string, Record<string, ModuleSettingValue>>;

/**
 * Values are intentionally unknown while reading storage. A malformed or
 * future marker must survive unchanged instead of being normalized to v0.
 */
export type FeatureSettingsVersionState = Record<string, unknown>;

export interface FeatureSettingsMigrationDefinition {
  readonly id: string;
  readonly settingDefinitions: readonly ModuleSettingDefinition[];
  readonly contract: ModuleSettingsContractV1;
}

export type FeatureSettingsMigrationStatus =
  | 'not-present'
  | 'current'
  | 'migrated'
  | 'future-version'
  | 'invalid-version'
  | 'invalid-contract'
  | 'invalid-value'
  | 'missing-migration';

export interface FeatureSettingsMigrationOutcome {
  readonly featureId: string;
  readonly status: FeatureSettingsMigrationStatus;
  readonly fromVersion?: number;
  readonly toVersion?: number;
  readonly reason?: string;
}

export interface FeatureSettingsMigrationResult {
  readonly changed: boolean;
  readonly outcomes: readonly FeatureSettingsMigrationOutcome[];
  readonly settings: FeatureSettingsState;
  readonly versions: FeatureSettingsVersionState;
  readonly explicitKeys?: Readonly<Record<string, readonly string[]>>;
}

export interface FeatureSettingsMigrationOptions {
  /** Explicit IDs are initialized even when no stored settings exist yet. */
  readonly initializeFeatureIds?: readonly string[];
  /** Import-only provenance; defaults never become explicit assignments. */
  readonly explicitKeys?: Readonly<Record<string, readonly string[]>>;
  readonly validateKnownValues?: boolean;
}

function hasOwn(value: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function copySettings(settings: Readonly<FeatureSettingsState>): FeatureSettingsState {
  return Object.fromEntries(
    Object.entries(settings).map(([featureId, values]) => [featureId, { ...values }]),
  );
}

function applyOperations(
  source: Readonly<Record<string, ModuleSettingValue>>,
  settingDefinitions: readonly ModuleSettingDefinition[],
  operations: ModuleSettingsContractV1['migrations'][number]['operations'],
  explicit?: Set<string>,
  strict = false,
): Record<string, ModuleSettingValue> {
  const next = { ...source };
  const definitionsByKey = new Map(
    settingDefinitions.map((definition) => [definition.key, definition]),
  );

  for (const operation of operations) {
    if (operation.type === 'set-default') {
      const definition = definitionsByKey.get(operation.key);
      if (
        definition
        && !hasOwn(next, operation.key)
        && definition.defaultValue !== undefined
      ) {
        next[operation.key] = definition.defaultValue;
      }
      continue;
    }

    if (!hasOwn(next, operation.from) || hasOwn(next, operation.to)) continue;
    const definition = definitionsByKey.get(operation.to);
    const value = next[operation.from];
    if (!definition || !isModuleSettingValueCompatible(definition, value, { enforceBounds: strict })) continue;

    next[operation.to] = value;
    if (explicit?.has(operation.from)) explicit.add(operation.to);
    if (operation.type === 'rename') { delete next[operation.from]; explicit?.delete(operation.from); }
  }

  return next;
}

/**
 * Migrates each module atomically and independently. A bad marker or missing
 * step leaves that module byte-for-byte equivalent while other modules can
 * still advance.
 */
export function migrateFeatureSettingsState(
  settings: Readonly<FeatureSettingsState>,
  versions: Readonly<FeatureSettingsVersionState>,
  definitions: readonly FeatureSettingsMigrationDefinition[],
  options: FeatureSettingsMigrationOptions = {},
): FeatureSettingsMigrationResult {
  const nextSettings = copySettings(settings);
  const nextVersions: FeatureSettingsVersionState = { ...versions };
  const outcomes: FeatureSettingsMigrationOutcome[] = [];
  const initializeFeatureIds = new Set(options.initializeFeatureIds ?? []);
  const explicitKeys = options.explicitKeys === undefined ? undefined : Object.fromEntries(
    Object.entries(options.explicitKeys).map(([id, keys]) => [id, [...keys]]),
  );
  let changed = false;

  for (const definition of definitions) {
    const hasStoredSettings = hasOwn(settings, definition.id);
    const hasStoredVersion = hasOwn(versions, definition.id);
    if (!hasStoredSettings && !hasStoredVersion && !initializeFeatureIds.has(definition.id)) {
      outcomes.push({ featureId: definition.id, status: 'not-present' });
      continue;
    }

    const rawVersion = hasStoredVersion ? versions[definition.id] : 0;
    if (typeof rawVersion !== 'number' || !Number.isInteger(rawVersion) || rawVersion < 0) {
      outcomes.push({
        featureId: definition.id,
        reason: 'Stored settings version must be a non-negative integer.',
        status: 'invalid-version',
      });
      continue;
    }
    const storedVersion = rawVersion as number;
    if (storedVersion > definition.contract.version) {
      outcomes.push({
        featureId: definition.id,
        fromVersion: storedVersion,
        reason: `Stored settings require version ${storedVersion}; this build supports ${definition.contract.version}.`,
        status: 'future-version',
      });
      continue;
    }

    const contractErrors = validateModuleSettingsContract(
      definition.settingDefinitions,
      definition.contract,
    );
    if (contractErrors.length > 0) {
      outcomes.push({
        featureId: definition.id,
        fromVersion: storedVersion,
        reason: contractErrors.join(' '),
        status: 'invalid-contract',
      });
      continue;
    }
    const invalidValue = (values: Readonly<Record<string, ModuleSettingValue>>) => options.validateKnownValues
      && definition.settingDefinitions.some(setting => hasOwn(values, setting.key)
        && !isModuleSettingValueCompatible(setting, values[setting.key], { enforceBounds: true }));
    if (invalidValue(settings[definition.id] ?? {})) {
      outcomes.push({ featureId: definition.id, fromVersion: storedVersion, status: 'invalid-value', reason: 'Invalid known setting value.' });
      continue;
    }
    if (storedVersion === definition.contract.version) {
      outcomes.push({
        featureId: definition.id,
        fromVersion: storedVersion,
        toVersion: storedVersion,
        status: 'current',
      });
      continue;
    }

    const migrationsByVersion = new Map(
      definition.contract.migrations.map((migration) => [migration.fromVersion, migration]),
    );
    let candidateSettings = { ...(settings[definition.id] ?? {}) };
    const candidateExplicit = explicitKeys && new Set(explicitKeys[definition.id] ?? []);
    let candidateVersion = storedVersion;
    let missingMigration = false;
    while (candidateVersion < definition.contract.version) {
      const migration = migrationsByVersion.get(candidateVersion);
      if (!migration) {
        outcomes.push({
          featureId: definition.id,
          fromVersion: storedVersion,
          reason: `No migration is declared from settings version ${candidateVersion}.`,
          status: 'missing-migration',
        });
        missingMigration = true;
        break;
      }
      candidateSettings = applyOperations(
        candidateSettings,
        definition.settingDefinitions,
        migration.operations,
        candidateExplicit,
        options.validateKnownValues,
      );
      candidateVersion = migration.toVersion;
    }
    if (missingMigration) continue;
    if (invalidValue(candidateSettings)) {
      outcomes.push({ featureId: definition.id, fromVersion: storedVersion, status: 'invalid-value', reason: 'Invalid migrated setting value.' });
      continue;
    }

    nextSettings[definition.id] = candidateSettings;
    nextVersions[definition.id] = definition.contract.version;
    if (explicitKeys && candidateExplicit) explicitKeys[definition.id] = [...candidateExplicit];
    changed = true;
    outcomes.push({
      featureId: definition.id,
      fromVersion: storedVersion,
      toVersion: definition.contract.version,
      status: 'migrated',
    });
  }

  return {
    changed,
    outcomes: Object.freeze(outcomes),
    settings: nextSettings,
    versions: nextVersions,
    ...(explicitKeys === undefined ? {} : { explicitKeys }),
  };
}

export function findFeatureSettingsMigrationOutcome(
  outcomes: readonly FeatureSettingsMigrationOutcome[],
  featureId: string,
): FeatureSettingsMigrationOutcome | undefined {
  return outcomes.find((outcome) => outcome.featureId === featureId);
}

export function isFeatureSettingsMigrationBlocked(
  outcome: FeatureSettingsMigrationOutcome | undefined,
): boolean {
  return outcome?.status === 'future-version'
    || outcome?.status === 'invalid-version'
    || outcome?.status === 'invalid-contract'
    || outcome?.status === 'invalid-value'
    || outcome?.status === 'missing-migration';
}
