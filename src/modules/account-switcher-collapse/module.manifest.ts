import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const accountSwitcherCollapseManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "route",
  keywords: ["account-switcher-collapse","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'account-switcher-collapse',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureAccountSwitcherCollapseName',
  descriptionKey: 'featureAccountSwitcherCollapseDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  requiredUiCapabilities: ['host-document'],
  defaultEnabled: false,
  settings: [
  {
    key: 'placementMode',
    labelKey: 'settingPlacementModeLabel',
    control: 'select',
    defaultValue: 'auto',
    options: [
      { value: 'auto', labelKey: 'settingPlacementModeAutoLabel' },
      { value: 'top', labelKey: 'settingPlacementModeTopLabel' },
    ],
  },
  {
    key: 'defaultCollapseMode',
    labelKey: 'settingAccountSwitcherCollapseDefaultModeLabel',
    control: 'select',
    defaultValue: 'current-context',
    options: [
      { value: 'current-context', labelKey: 'settingAccountSwitcherCollapseModeCurrentContextLabel' },
      { value: 'all-collapsed', labelKey: 'settingAccountSwitcherCollapseModeAllCollapsedLabel' },
      { value: 'favorites-open', labelKey: 'settingAccountSwitcherCollapseModeFavoritesOpenLabel' },
      { value: 'all-expanded', labelKey: 'settingAccountSwitcherCollapseModeAllExpandedLabel' },
    ],
  },
  {
    key: 'collapsePolicyJson',
    labelKey: 'settingAccountSwitcherCollapsePolicyJsonLabel',
    descriptionKey: 'settingAccountSwitcherCollapsePolicyJsonDescription',
    control: 'textarea',
    defaultValue: '',
  },
] as const,
};
