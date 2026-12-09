import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchBatchFiltersManifest: ModuleManifest = {
  id: 'saved-search-batch-filters',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'savedSearchBatchFiltersName',
  descriptionKey: 'savedSearchBatchFiltersDescription',
  categoryKey: 'categorySearch',
  groupKey: 'saved-searches',
  iconKey: 'search',
  keywords: ['saved search', 'filter', 'batch', 'apply', 'search results'],
  recommended: false,
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/search/*'),
    // Host activation is necessary to follow a late/replaced Classic iframe.
    // The implementation still rejects native Next/JET and unknown content.
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/next/*'),
  ],
  requiredFeatureIds: [],
  experimental: true,
};
