import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';

export const fileCabinetFolderDownloadManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'file-cabinet',
  iconKey: 'download',
  keywords: ["file-cabinet-folder-download","scripting","categoryProductivity"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'file-cabinet-folder-download',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureFileCabinetFolderDownloadName',
  descriptionKey: 'featureFileCabinetFolderDownloadDescription',
  categoryKey: 'categoryProductivity',
  pack: 'scripting',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
  settings: [],
};
