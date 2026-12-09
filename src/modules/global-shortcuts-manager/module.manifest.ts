import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import {
  DEFAULT_GLOBAL_SHORTCUTS_JSON,
  GLOBAL_SHORTCUTS_MANAGER_ID,
  GLOBAL_SHORTCUTS_SETTING_KEY,
} from './shortcuts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const globalShortcutsManagerManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "command",
  keywords: ["navigation","categoryNavigation"],
  recommended: false,
  surface: "launcher",
  requiredFeatureIds: ["command-palette"],
  id: GLOBAL_SHORTCUTS_MANAGER_ID,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureGlobalShortcutsManagerName',
  descriptionKey: 'featureGlobalShortcutsManagerDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  settings: [
    {
      key: GLOBAL_SHORTCUTS_SETTING_KEY,
      labelKey: 'settingGlobalShortcutsManagerShortcutsJsonName',
      descriptionKey: 'settingGlobalShortcutsManagerShortcutsJsonDescription',
      control: 'textarea',
      defaultValue: DEFAULT_GLOBAL_SHORTCUTS_JSON,
    },
  ],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: false,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
