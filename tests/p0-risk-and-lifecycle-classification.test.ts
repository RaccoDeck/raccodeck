import { describe, expect, it } from 'vitest';
import { copyRecordIdManifest } from '../src/modules/copy-record-id/module.manifest';
import { globalShortcutsManagerManifest } from '../src/modules/global-shortcuts-manager/module.manifest';
import { newSearchFavoritesManifest } from '../src/modules/new-search-favorites/module.manifest';
import { recordInspectorManifest } from '../src/modules/record-inspector/module.manifest';
import { recordXmlViewerManifest } from '../src/modules/record-xml-viewer/module.manifest';
import { savedSearchExporterManifest } from '../src/modules/saved-search-exporter/module.manifest';
import { savedSearchNativeActionsManifest } from '../src/modules/saved-search-native-actions/module.manifest';

describe('P0 risk and lifecycle classification', () => {
  it('uses the highest capability risk for merged or inline write/session features', () => {
    expect(recordInspectorManifest.riskLevel).toBe('write');
    expect(recordInspectorManifest.netSuiteApis).toContain('N/record');
    expect(savedSearchExporterManifest.riskLevel).toBe('export');
    expect(savedSearchNativeActionsManifest.riskLevel).toBe('write');
    expect(savedSearchNativeActionsManifest.defaultEnabled).toBe(false);
    expect(globalShortcutsManagerManifest.riskLevel).toBe('session');
  });

  it('runs onPageLoad-only inline modules through auto orchestration', () => {
    expect([
      copyRecordIdManifest.type,
      newSearchFavoritesManifest.type,
      recordXmlViewerManifest.type,
    ]).toEqual(['auto', 'auto', 'auto']);
  });
});
