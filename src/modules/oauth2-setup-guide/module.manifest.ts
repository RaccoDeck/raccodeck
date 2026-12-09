import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const oauth2SetupGuideManifest: ModuleManifest = {
  experimental: false,
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'oauth2-setup-guide',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureOauth2SetupGuideName',
  descriptionKey: 'featureOauth2SetupGuideDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  groupKey: 'navigation',
  iconKey: 'route',
  keywords: ['oauth', 'oauth2', 'integration', 'tokens', 'setup', 'suitecloud'],
  surface: 'launcher',
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
