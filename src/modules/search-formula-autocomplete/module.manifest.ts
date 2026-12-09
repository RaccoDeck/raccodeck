import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const searchFormulaAutocompleteManifest: ModuleManifest = {
  experimental: false,
  iconKey: "route",
  keywords: ["search-formula-autocomplete","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'search-formula-autocomplete',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSearchFormulaAutocompleteName',
  descriptionKey: 'featureSearchFormulaAutocompleteDescription',
  categoryKey: 'categoryNavigation',
  groupKey: 'saved-searches',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/search/search.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/custom/entitycustfield.nl*'),
  ],
  settings: [],
};
