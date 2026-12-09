import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_SAVED_SEARCH_EDITOR_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchSplitViewManifest: ModuleManifest = {
  experimental: false,
  iconKey: "route",
  keywords: ["saved-search-split-view","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'saved-search-split-view',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSavedSearchSplitViewName',
  descriptionKey: 'featureSavedSearchSplitViewDescription',
  categoryKey: 'categoryNavigation',
  groupKey: 'saved-searches',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_SAVED_SEARCH_EDITOR_MATCH_PATTERNS,
};
