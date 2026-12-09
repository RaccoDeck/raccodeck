import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const bundleFolderNamesManifest: ModuleManifest = {
  id: 'bundle-folder-names',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'bundleFolderNamesName',
  descriptionKey: 'bundleFolderNamesDescription',
  categoryKey: 'categoryProductivity',
  groupKey: 'file-cabinet',
  pack: 'admin',
  iconKey: 'folder',
  keywords: ['bundle', 'folder', 'suiteapp', 'file cabinet', 'media'],
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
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
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  requiredFeatureIds: [],
  experimental: true,
};
