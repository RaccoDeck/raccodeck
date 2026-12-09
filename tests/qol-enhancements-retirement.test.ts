import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { activeModuleDefinitions, moduleCatalog } from '../src/composition/module-catalog';
import { moduleMetadata } from '../src/composition/module-metadata.generated';
import metadata from '../src/core/chrome-web-store-metadata.json';
import { featureRegistry } from '../src/core/feature-registry';
import { SOURCE_CREDIT_PROFILES } from '../src/core/source-credit-profiles';
import { moduleInspirations as fileCabinetNavigatorInspirations } from '../src/modules/file-cabinet-navigator/module.inspirations';

const RETIRED_MODULE_IDS = [
  'bundle-lock-notice-silencer',
  'form-validation-focus',
] as const;

describe('respectful NetSuite QoL Enhancements retirement', () => {
  it('keeps the retired modules out of every active registry while preserving their source archive', () => {
    const catalogIds = moduleCatalog.map((definition) => definition.manifest.id);
    const activeIds = activeModuleDefinitions.map((definition) => definition.manifest.id);
    const featureIds = featureRegistry.map((feature) => feature.id);
    const metadataIds = moduleMetadata.map((definition) => definition.manifest.id);

    for (const id of RETIRED_MODULE_IDS) {
      expect(catalogIds, id).not.toContain(id);
      expect(activeIds, id).not.toContain(id);
      expect(featureIds, id).not.toContain(id);
      expect(metadataIds, id).not.toContain(id);
      expect(existsSync(join('src', 'archive', id, 'module.entry.ts')), id).toBe(true);
    }
  });

  it('removes the declined source from active credits and retained navigator inspirations', () => {
    expect(SOURCE_CREDIT_PROFILES.map((profile) => profile.id)).not.toContain('qol-enhancements');
    expect('qol-enhancements' in metadata).toBe(false);
    expect(fileCabinetNavigatorInspirations.map((inspiration) => inspiration.sourceId))
      .not.toContain('qol-enhancements');
  });
});
