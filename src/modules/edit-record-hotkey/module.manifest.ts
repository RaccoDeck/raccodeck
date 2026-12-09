import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const editRecordHotkeyManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'keyboard',
  keywords: ["edit-record-hotkey","tampermonkey-safe-ui","categoryNavigation"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'edit-record-hotkey',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureEditRecordHotkeyName',
  descriptionKey: 'featureEditRecordHotkeyDescription',
  categoryKey: 'categoryNavigation',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'shortcutKey',
      labelKey: 'settingEditRecordShortcutKeyLabel',
      control: 'text',
      defaultValue: 'e',
    },
  ],
};
