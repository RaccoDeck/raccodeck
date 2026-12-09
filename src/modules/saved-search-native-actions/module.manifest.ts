import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchNativeActionsManifest: ModuleManifest = {
  id: 'saved-search-native-actions',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'featureSavedSearchNativeActionsName',
  descriptionKey: 'featureSavedSearchNativeActionsDescription',
  categoryKey: 'categoryDevTools',
  groupKey: 'saved-searches',
  pack: 'saved-search-power-tools',
  iconKey: 'external-link',
  keywords: ['saved search', 'native actions', 'preview', 'run', 'save', 'new search'],
  experimental: true,
  recommended: false,
  surface: 'launcher',
  uiIsolation: 'shadow',
  type: 'manual',
  contentLifecycle: true,
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  requiredFeatureIds: ['command-palette'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
