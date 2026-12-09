import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const accountBadgesManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'navigation',
  iconKey: 'badge',
  keywords: ["account-badges","navigation","categoryNavigation"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'account-badges',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureAccountBadgesName',
  descriptionKey: 'featureAccountBadgesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: ['host-document'],
  defaultEnabled: false,
  settings: [
  {
    key: 'annotateMyRoles',
    labelKey: 'settingAnnotateMyRolesLabel',
    control: 'toggle',
    defaultValue: true,
  },
  {
    key: 'showSyntheticBadges',
    labelKey: 'settingShowSyntheticBadgesLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const,
};
