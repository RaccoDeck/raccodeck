import type { ModuleManifest } from '../../platform/contracts';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const advancedFieldHelpPanelManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'file-search',
  keywords: ["advanced-field-help-panel","record-fields","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'advanced-field-help-panel',
  version: '0.4.1',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureAdvancedFieldHelpPanelName',
  descriptionKey: 'featureAdvancedFieldHelpPanelDescription',
  categoryKey: 'categoryDevTools',
  pack: 'record-fields',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url', 'nlapi', 'N/currentRecord'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
