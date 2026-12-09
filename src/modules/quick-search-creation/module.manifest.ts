import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const quickSearchCreationManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "route",
  keywords: ["quick-search-creation","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'quick-search-creation',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureQuickSearchCreationName',
  descriptionKey: 'featureQuickSearchCreationDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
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
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/search/search.nl*',
  ),
  settings: [],
};
