import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fieldOptionInspectorManifest: ModuleManifest = {
  experimental: false,
  iconKey: 'list-tree',
  keywords: ['saved search', 'field finder', 'field', 'options', 'select', 'multiselect', 'dropdown'],
  recommended: true,
  surface: 'inline',
  id: 'field-option-inspector',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFieldOptionInspectorName',
  descriptionKey: 'featureFieldOptionInspectorDescription',
  categoryKey: 'categoryDevTools',
  groupKey: 'saved-searches',
  pack: 'fields',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'page-context'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  requiredFeatureIds: [],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
