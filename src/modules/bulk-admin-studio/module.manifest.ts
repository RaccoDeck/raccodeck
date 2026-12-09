import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const bulkAdminStudioManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'shield',
  keywords: ['bulk', 'admin', 'submitFields', 'delete', 'mass update'],
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'bulk-admin-studio',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureBulkAdminStudioName',
  descriptionKey: 'featureBulkAdminStudioDescription',
  categoryKey: 'categoryRecord',
  pack: 'record',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
  riskLevel: 'destructive',
  defaultEnabled: false,
  netSuiteApis: ['dom', 'nlapi', 'N/record'],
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
  surface: 'launcher',
};
