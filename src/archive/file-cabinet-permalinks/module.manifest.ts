import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fileCabinetPermalinksManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'file-cabinet',
  iconKey: 'link',
  keywords: ['file cabinet', 'folder', 'permalink', 'history', 'navigation', 'url', 'hash'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'file-cabinet-permalinks',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'fileCabinetPermalinksName',
  descriptionKey: 'fileCabinetPermalinksDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'scripts-files',
  surface: 'launcher',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  uiIsolation: 'shadow',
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
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
  settings: [],
};
