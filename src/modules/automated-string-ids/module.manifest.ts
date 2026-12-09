import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const AUTOMATED_STRING_IDS_PREFIX_SETTING_KEY = 'prefix';

export const automatedStringIdsManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'text-cursor',
  keywords: ['script id', 'string id', 'custom id', 'generate id'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'automated-string-ids',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureAutomatedStringIdsName',
  descriptionKey: 'featureAutomatedStringIdsDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'nlapi', 'N/currentRecord'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: AUTOMATED_STRING_IDS_PREFIX_SETTING_KEY,
      labelKey: 'settingAutomatedStringIdsPrefixLabel',
      descriptionKey: 'settingAutomatedStringIdsPrefixDescription',
      control: 'text',
      defaultValue: '',
    },
  ],
};
