import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const binFormOrganizerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'layout',
  keywords: ["bin-form-organizer","tampermonkey-safe-ui","categoryUi"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'bin-form-organizer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureBinFormOrganizerName',
  descriptionKey: 'featureBinFormOrganizerDescription',
  categoryKey: 'categoryUi',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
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
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/inventory/bin.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/inventory/binnumberrecord.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/item/bin.nl*'),
  ],
};
