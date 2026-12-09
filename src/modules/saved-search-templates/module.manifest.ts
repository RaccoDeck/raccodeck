import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchTemplatesManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "route",
  keywords: ["saved-search-templates","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'saved-search-templates',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSavedSearchTemplatesName',
  descriptionKey: 'featureSavedSearchTemplatesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: [],
  uiSupport: {
    classic: 'not-applicable',
    redwood: 'not-applicable',
    next: 'not-applicable',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/search/*',
  ),
  settings: [],
};
