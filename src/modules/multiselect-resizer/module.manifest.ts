import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const multiselectResizerManifest: ModuleManifest = {
  experimental: false,
  groupKey: "qol",
  iconKey: "wrench",
  keywords: ["multiselect-resizer","tampermonkey-safe-ui","categoryUi"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'multiselect-resizer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureMultiselectResizerName',
  descriptionKey: 'featureMultiselectResizerDescription',
  categoryKey: 'categoryUi',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  frameSupport: 'all',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'minWidth',
      labelKey: 'settingMultiselectResizerMinWidthLabel',
      control: 'number',
      defaultValue: 180,
    },
    {
      key: 'minHeight',
      labelKey: 'settingMultiselectResizerMinHeightLabel',
      control: 'number',
      defaultValue: 96,
    },
  ],
};
