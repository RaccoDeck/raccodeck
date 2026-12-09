import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const cacheInvalidationChecklistManifest: ModuleManifest = {
  experimental: false,
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'cache-invalidation-checklist',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureCacheInvalidationChecklistName',
  descriptionKey: 'featureCacheInvalidationChecklistDescription',
  categoryKey: 'categoryDevTools',
  pack: 'admin',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  groupKey: 'developer-tools',
  iconKey: 'clipboard',
  keywords: ['cache', 'invalidation', 'clear cache', 'commerce', 'suitecommerce', 'cdn'],
  surface: 'launcher',
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
