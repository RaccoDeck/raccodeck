import { moduleContributors } from './module.contributors';
import type { ModuleManifest } from '../../core/feature-contract';

export const savedSearchFilterPermalinksManifest: ModuleManifest = {
  experimental: false,
  keywords: ['saved search', 'filter', 'permalink', 'share', 'search', 'url', 'query'],
  recommended: true,
  requiredFeatureIds: ['command-palette'],
  id: 'saved-search-filter-permalinks',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureSavedSearchFilterPermalinksName',
  descriptionKey: 'featureSavedSearchFilterPermalinksDescription',
  categoryKey: 'categorySearch',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url', 'page-context'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  contentLifecycle: true,
  groupKey: 'saved-searches',
  surface: 'inline',
  iconKey: 'filter',
  contributors: moduleContributors,
};
