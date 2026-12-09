import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';

export const fileCabinetExplorerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'file-cabinet',
  iconKey: 'folder-code',
  keywords: ['file cabinet', 'explorer', 'finder', 'files', 'upload', 'drag and drop'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'file-cabinet-explorer',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '1.0.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureFileCabinetExplorerName',
  descriptionKey: 'featureFileCabinetExplorerDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  surface: 'inline',
  uiIsolation: 'native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'rest', 'suiteql'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
  settings: [],
};
