import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const environmentContextBannerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'badge',
  keywords: ['environment', 'account', 'role', 'login', 'notice', 'release preview'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'environment-context-banner',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureEnvironmentContextBannerName',
  descriptionKey: 'featureEnvironmentContextBannerDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'overlay-host'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
