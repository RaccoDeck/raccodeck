import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const newSearchFavoritesManifest: ModuleManifest = {
  experimental: false,
  keywords: ["new-search-favorites","categorySearches"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'new-search-favorites',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureNewSearchFavoritesName',
  descriptionKey: 'featureNewSearchFavoritesDescription',
  categoryKey: 'categorySearches',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'saved-searches',
  surface: 'inline',
  iconKey: 'search',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
