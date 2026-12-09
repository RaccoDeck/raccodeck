import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const roleFinderManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "route",
  keywords: ["role-finder","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'role-finder',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureRoleFinderName',
  descriptionKey: 'featureRoleFinderDescription',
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
] as const,
};
