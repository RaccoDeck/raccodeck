import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const navManagerManifest: ModuleManifest = {
  id: 'nav-manager',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'navManagerName',
  descriptionKey: 'navManagerDescription',
  categoryKey: 'categoryNavigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  uiIsolation: 'native-bridge',
  netSuiteApis: ['dom'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  requiredFeatureIds: [],
  surface: 'inline',
  groupKey: 'navigation',
  iconKey: 'compass',
  settings: [
    {
      key: 'preset',
      labelKey: 'settingNavManagerPresetLabel',
      control: 'select',
      defaultValue: 'custom',
      options: [
        { value: 'custom', labelKey: 'settingNavManagerPresetCustomLabel' },
        { value: 'developer', labelKey: 'settingNavManagerPresetDeveloperLabel' },
        { value: 'finance', labelKey: 'settingNavManagerPresetFinanceLabel' },
        { value: 'minimal', labelKey: 'settingNavManagerPresetMinimalLabel' },
      ],
    },
    {
      key: 'compactMode',
      labelKey: 'settingNavManagerCompactModeLabel',
      control: 'toggle',
      defaultValue: false,
    },
    {
      key: 'hiddenTabsList',
      labelKey: 'settingNavManagerHiddenTabsLabel',
      control: 'text',
      defaultValue: '',
    },
  ],
  experimental: false,
};
