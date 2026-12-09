import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const copySmartLinkManifest: ModuleManifest = {
  experimental: false,
  keywords: ['copy', 'smart link', 'link', 'markdown', 'jira', 'url', 'slack'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'copy-smart-link',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureCopySmartLinkName',
  descriptionKey: 'featureCopySmartLinkDescription',
  categoryKey: 'categoryUi',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document', 'content-document', 'record-fields-read'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: false,
  groupKey: 'qol',
  surface: 'launcher',
  iconKey: 'copy',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
