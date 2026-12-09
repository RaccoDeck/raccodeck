import { moduleRuntimeMetadata, type RuntimeFeatureManifest } from '../composition/module-runtime-metadata.generated';
import type { FeatureActivationDefinition } from './feature-activation-policy';
import type { FeatureSettingsMigrationDefinition } from '../platform/runtime/feature-settings-migration';

export const featureRuntimeManifests: readonly RuntimeFeatureManifest[] = Object.freeze(
  moduleRuntimeMetadata.map((definition) => definition.manifest).sort((a, b) => a.id.localeCompare(b.id)),
);

export const featureActivationDefinitions: readonly FeatureActivationDefinition[] = Object.freeze(
  featureRuntimeManifests.map((manifest) => ({
    id: manifest.id,
    defaultEnabled: manifest.defaultEnabled,
    browserSupport: manifest.browserSupport,
    optionalPermissions: manifest.optionalPermissions,
    requiredFeatureIds: manifest.requiredFeatureIds ?? [],
    riskLevel: manifest.riskLevel,
  })),
);

/** Settings contracts are projected without importing any content loader. */
export const featureSettingsMigrationDefinitions: readonly FeatureSettingsMigrationDefinition[] = Object.freeze(
  moduleRuntimeMetadata
    .filter((definition) => definition.settings)
    .map((definition) => Object.freeze({
      contract: definition.settings!,
      id: definition.manifest.id,
      settingDefinitions: definition.manifest.settings ?? [],
    })),
);

/** Manifest validation for unversioned owners; imports invent no migration/version. */
export const featurePreferencesImportSettingsDefinitions: readonly Pick<FeatureSettingsMigrationDefinition, 'id' | 'settingDefinitions'>[] = Object.freeze(
  featureRuntimeManifests.filter(manifest => (manifest.settings?.length ?? 0) > 0
    && !featureSettingsMigrationDefinitions.some(definition => definition.id === manifest.id))
    .map(manifest => ({ id: manifest.id, settingDefinitions: manifest.settings ?? [] })),
);
