import { moduleContributors } from './module.contributors';
import type { ModuleManifest } from '../../core/feature-contract';

export const smartRecordPermalinkCopyManifest: ModuleManifest = {
  experimental: false,
  keywords: ['permalink', 'copy', 'smart link', 'markdown', 'record', 'share', 'rich text'],
  recommended: true,
  requiredFeatureIds: ['command-palette'],
  id: 'smart-record-permalink-copy',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureSmartRecordPermalinkCopyName',
  descriptionKey: 'featureSmartRecordPermalinkCopyDescription',
  categoryKey: 'categoryNavigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url', 'page-context'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  contentLifecycle: true,
  groupKey: 'navigation',
  surface: 'inline',
  iconKey: 'link',
  contributors: moduleContributors,
};
