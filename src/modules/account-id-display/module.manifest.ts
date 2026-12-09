import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const accountIdDisplayManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'navigation',
  iconKey: 'badge',
  keywords: ["account-id-display","navigation","categoryNavigation"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'account-id-display',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureAccountIdDisplayName',
  descriptionKey: 'featureAccountIdDisplayDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 1,
  nativeImportantJustification: 'Reserves space for the detached copy control in a NetSuite-owned menu row.',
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
    key: 'detachedCopyButton',
    labelKey: 'settingDetachedCopyButtonLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const,
};
