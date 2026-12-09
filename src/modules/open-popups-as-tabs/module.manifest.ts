import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const openPopupsAsTabsManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'navigation',
  keywords: ['open-popups-as-tabs', 'navigation', 'popups', 'tabs', 'categoryNavigation'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'open-popups-as-tabs',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureOpenPopupsAsTabsName',
  descriptionKey: 'featureOpenPopupsAsTabsDescription',
  categoryKey: 'categoryNavigation',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  frameSupport: 'top',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  surface: 'inline',
  iconKey: 'external-link',
};
