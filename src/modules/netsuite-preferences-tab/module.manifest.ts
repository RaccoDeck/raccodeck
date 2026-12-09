import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_USER_PREFERENCES_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const netsuitePreferencesTabManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'core-surfaces',
  iconKey: 'wrench',
  keywords: ["netsuite-preferences-tab","platform","categoryUi"],
  recommended: true,
  surface: 'options',
  requiredFeatureIds: [],
  id: 'netsuite-preferences-tab',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureNetSuitePreferencesTabName',
  descriptionKey: 'featureNetSuitePreferencesTabDescription',
  categoryKey: 'categoryUi',
  pack: 'platform',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 1,
  nativeImportantJustification: 'Overrides NetSuite tab visibility set inline by the preferences shell.',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_USER_PREFERENCES_MATCH_PATTERNS,
};
