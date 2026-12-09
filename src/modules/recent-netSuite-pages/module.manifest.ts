import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recentNetSuitePagesManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'navigation',
  iconKey: 'history',
  keywords: ["recent-netsuite-pages","navigation","categoryNavigation","context-stack","breadcrumbs","journey"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'recent-netsuite-pages',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecentNetSuitePagesName',
  descriptionKey: 'featureRecentNetSuitePagesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'export',
  uiIsolation: 'shadow',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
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
  settings: [
    {
      key: 'limit',
      labelKey: 'settingRecentPagesLimitLabel',
      control: 'number',
      defaultValue: 30,
    },
  ],
};
