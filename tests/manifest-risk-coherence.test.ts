import { describe, expect, it } from 'vitest';
import type { ModuleManifest } from '../src/core/feature-contract';
import { featureRegistry } from '../src/core/feature-registry';
import { advancedFieldHelpPanelManifest } from '../src/modules/advanced-field-help-panel/module.manifest';
import { bulkAdminStudioManifest } from '../src/modules/bulk-admin-studio/module.manifest';
import { fileCabinetWriteLabManifest } from '../src/modules/file-cabinet-write-lab/module.manifest';
import { recordEditorPowerModeManifest } from '../src/modules/record-editor-power-mode/module.manifest';
import { scriptFileLabManifest } from '../src/modules/script-file-lab/module.manifest';
import { suiteRunnerGatedManifest } from '../src/modules/suite-runner-gated/module.manifest';

const writeCapableManifests: ModuleManifest[] = [
  advancedFieldHelpPanelManifest,
  bulkAdminStudioManifest,
  fileCabinetWriteLabManifest,
  recordEditorPowerModeManifest,
  scriptFileLabManifest,
  suiteRunnerGatedManifest,
];
const highRiskLevels = ['write', 'destructive', 'debug', 'session'];
const writeCapableDeclaredApis = ['N/file', 'N/record'];

describe('manifest risk coherence', () => {
  it('does not classify known write-capable modules as read/export', () => {
    for (const manifest of writeCapableManifests) {
      expect(highRiskLevels).toContain(manifest.riskLevel);
    }
  });

  it('does not let declared write-capable APIs sit under read/export risk', () => {
    for (const feature of featureRegistry) {
      const declaredWriteApi = feature.netSuiteApis.find((api) => writeCapableDeclaredApis.includes(api));
      if (!declaredWriteApi) continue;
      expect(highRiskLevels, `${feature.id} declares ${declaredWriteApi}`).toContain(feature.riskLevel);
    }
  });

  it('classifies Advanced Field Help ephemeral form mutation as write risk', () => {
    expect(advancedFieldHelpPanelManifest.riskLevel).toBe('write');
    expect(advancedFieldHelpPanelManifest.netSuiteApis).toEqual(expect.arrayContaining(['nlapi', 'N/currentRecord']));
  });
});
