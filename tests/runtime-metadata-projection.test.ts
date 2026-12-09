import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { moduleMetadata } from '../src/composition/module-metadata.generated';
import { moduleRuntimeMetadata } from '../src/composition/module-runtime-metadata.generated';
import { featureRuntimeManifests, featureSettingsMigrationDefinitions,
  featurePreferencesImportSettingsDefinitions } from '../src/core/feature-runtime-metadata';

describe('runtime metadata retains production contracts without importing catalogue data', () => {
  it('matches every active definition, including complete schemas, bounds, defaults and migration operations', () => {
    const keys = ['id', 'defaultEnabled', 'browserSupport', 'optionalPermissions', 'requiredFeatureIds', 'riskLevel', 'settings', 'experimental'];
    const expected = moduleMetadata.filter(definition => definition.status !== 'absorbed').map(definition => ({
      manifest: Object.fromEntries(keys.filter(key => Object.hasOwn(definition.manifest, key))
        .map(key => [key, definition.manifest[key as keyof typeof definition.manifest]])),
      ...(definition.settings ? { settings: definition.settings } : {}),
    }));
    expect(moduleRuntimeMetadata).toEqual(expected);
    expect(new Set(moduleRuntimeMetadata.map(row => row.manifest.id)).size).toBe(expected.length);
    expect(moduleRuntimeMetadata.length).toBeGreaterThan(180);
  });
  it('keeps versioned and unversioned schemas distinct without manufacturing contracts', () => {
    for (const definition of moduleMetadata.filter(row => row.status !== 'absorbed')) {
      const runtime = featureRuntimeManifests.find(row => row.id === definition.manifest.id)!;
      expect(runtime.settings).toEqual(definition.manifest.settings);
      const migration = featureSettingsMigrationDefinitions.find(row => row.id === runtime.id);
      expect(migration?.contract).toEqual(definition.settings);
      const unversioned = featurePreferencesImportSettingsDefinitions.find(row => row.id === runtime.id);
      if (!definition.settings && (runtime.settings?.length ?? 0) > 0) expect(unversioned?.settingDefinitions).toEqual(runtime.settings);
      else expect(unversioned).toBeUndefined();
    }
  });
  it('has no runtime imports or contributor, catalogue and loader fields in the generated projection', () => {
    const source = readFileSync('src/composition/module-runtime-metadata.generated.ts', 'utf8');
    expect(source).not.toMatch(/from ['"].*module\.manifest/);
    expect(source.split('\n').filter(line => /^import /.test(line)).every(line => /^import type /.test(line))).toBe(true);
    for (const row of moduleRuntimeMetadata) {
      expect(Object.keys(row.manifest)).not.toEqual(expect.arrayContaining(['contributors']));
      for (const key of ['contributors', 'inspirations', 'keywords', 'nameKey', 'descriptionKey', 'uiSupport', 'loaders']) expect(row.manifest).not.toHaveProperty(key);
    }
  });
});
