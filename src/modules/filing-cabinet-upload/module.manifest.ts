import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const filingCabinetUploadManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'file-cabinet',
  iconKey: 'upload',
  keywords: ['file cabinet', 'upload', 'drag and drop', 'multiple files'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'filing-cabinet-upload',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFilingCabinetUploadName',
  descriptionKey: 'featureFilingCabinetUploadDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
  settings: [],
};
