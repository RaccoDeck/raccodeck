import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const dashboardPortletRefresherManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'qol',
  iconKey: 'refresh',
  keywords: ["dashboard-portlet-refresher","suitepreferences-clean-room","categoryUi","portlet"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'dashboard-portlet-refresher',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureDashboardPortletRefresherName',
  descriptionKey: 'featureDashboardPortletRefresherDescription',
  categoryKey: 'categoryUi',
  pack: 'suitepreferences-clean-room',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  uiIsolation: 'shadow',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/center/card.nl*'),
  settings: [
    {
      key: 'intervalSeconds',
      labelKey: 'settingDashboardPortletRefresherIntervalLabel',
      control: 'number',
      defaultValue: 60,
    },
    {
      key: 'showCountdown',
      labelKey: 'settingDashboardPortletRefresherCountdownLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
