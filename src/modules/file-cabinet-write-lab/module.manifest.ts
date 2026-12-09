import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const fileCabinetWriteLabManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'file-cabinet',
  iconKey: 'folder-code',
  keywords: ['file cabinet', 'write', 'disposable', 'uat'],
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'file-cabinet-write-lab',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureFileCabinetWriteLabName',
  descriptionKey: 'featureFileCabinetWriteLabDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts',
  type: 'manual',
  runtime: 'content',
  riskLevel: 'destructive',
  defaultEnabled: false,
  netSuiteApis: ['dom', 'page-context', 'N/file'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  surface: 'launcher',
};
