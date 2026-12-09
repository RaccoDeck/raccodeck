import type { FeatureSettingDefinition } from '../../core/feature-contract';

export type ModuleSettingValue = NonNullable<FeatureSettingDefinition['defaultValue']>;
/** Optional declared bounds; existing definitions and stored compatibility stay unchanged. */
export type ModuleSettingDefinition = FeatureSettingDefinition & { readonly min?: number; readonly max?: number };

export type ModuleSettingMigrationOperation =
  | Readonly<{ type: 'copy'; from: string; to: string }>
  | Readonly<{ type: 'rename'; from: string; to: string }>
  | Readonly<{ type: 'set-default'; key: string }>;

export interface ModuleSettingMigration {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly operations: readonly ModuleSettingMigrationOperation[];
}

/**
 * Versioned transformations for one module's settings.
 *
 * Field definitions, value types, select choices and defaults remain owned by
 * `manifest.settings`; this contract only describes how an older shape reaches
 * the current version.
 */
export interface ModuleSettingsContractV1 {
  readonly version: number;
  readonly migrations: readonly ModuleSettingMigration[];
}

export function freezeModuleSettingsContract(
  contract: ModuleSettingsContractV1,
): ModuleSettingsContractV1 {
  return Object.freeze({
    ...contract,
    migrations: Object.freeze(contract.migrations.map((migration) => Object.freeze({
      ...migration,
      operations: Object.freeze(
        migration.operations.map((operation) => Object.freeze({ ...operation })),
      ),
    }))),
  });
}

export function isModuleSettingValueCompatible(
  definition: ModuleSettingDefinition,
  value: unknown,
  options: { readonly enforceBounds?: boolean } = {},
): value is ModuleSettingValue {
  switch (definition.control) {
    case 'toggle':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        && (!options.enforceBounds || (
          (definition.min === undefined || (Number.isFinite(definition.min) && value >= definition.min))
          && (definition.max === undefined || (Number.isFinite(definition.max) && value <= definition.max))
        ));
    case 'select':
      return typeof value === 'string'
        && (!definition.options || definition.options.some((option) => option.value === value));
    case 'text':
    case 'textarea':
      return typeof value === 'string';
  }
}

/** Runtime-safe validation; callers can reject one bad module without failing all others. */
export function validateModuleSettingsContract(
  settingDefinitions: readonly FeatureSettingDefinition[],
  contract: ModuleSettingsContractV1,
): readonly string[] {
  const errors: string[] = [];
  const definitionsByKey = new Map<string, FeatureSettingDefinition>();

  for (const definition of settingDefinitions) {
    if (definitionsByKey.has(definition.key)) {
      errors.push(`Duplicate manifest setting key "${definition.key}".`);
    }
    definitionsByKey.set(definition.key, definition);
    if (
      definition.defaultValue !== undefined
      && !isModuleSettingValueCompatible(definition, definition.defaultValue)
    ) {
      errors.push(`Manifest default for "${definition.key}" does not match its control.`);
    }
  }

  if (!Number.isInteger(contract.version) || contract.version < 1) {
    errors.push('Settings version must be a positive integer.');
  }
  if (settingDefinitions.length === 0) {
    errors.push('A settings contract requires manifest.settings definitions.');
  }
  if (!Array.isArray(contract.migrations)) {
    errors.push('Settings migrations must be an array.');
    return errors;
  }

  const fromVersions = new Set<number>();
  for (const migration of contract.migrations) {
    if (!Number.isInteger(migration.fromVersion) || migration.fromVersion < 0) {
      errors.push('Migration fromVersion must be a non-negative integer.');
    }
    if (
      !Number.isInteger(migration.toVersion)
      || migration.toVersion !== migration.fromVersion + 1
      || migration.toVersion > contract.version
    ) {
      errors.push(
        `Migration ${migration.fromVersion}->${migration.toVersion} must advance exactly one version within the contract.`,
      );
    }
    if (fromVersions.has(migration.fromVersion)) {
      errors.push(`Duplicate migration from version ${migration.fromVersion}.`);
    }
    fromVersions.add(migration.fromVersion);

    if (!Array.isArray(migration.operations)) {
      errors.push(`Migration from version ${migration.fromVersion} has no operations array.`);
      continue;
    }
    for (const operation of migration.operations) {
      if (!operation || typeof operation !== 'object' || typeof operation.type !== 'string') {
        errors.push(`Migration from version ${migration.fromVersion} has an invalid operation.`);
        continue;
      }
      if (operation.type === 'set-default') {
        const definition = definitionsByKey.get(operation.key);
        if (!definition) {
          errors.push(`set-default targets unknown manifest setting "${operation.key}".`);
        } else if (definition.defaultValue === undefined) {
          errors.push(`set-default target "${operation.key}" has no manifest default.`);
        }
        continue;
      }
      if (operation.type !== 'copy' && operation.type !== 'rename') {
        errors.push(`Unsupported setting migration operation "${operation.type}".`);
        continue;
      }
      if (!operation.from || !operation.to) {
        errors.push(`${operation.type} requires non-empty from and to keys.`);
      } else if (operation.from === operation.to) {
        errors.push(`${operation.type} source and target must differ.`);
      }
      if (!definitionsByKey.has(operation.to)) {
        errors.push(`${operation.type} targets unknown manifest setting "${operation.to}".`);
      }
    }
  }

  return errors;
}
