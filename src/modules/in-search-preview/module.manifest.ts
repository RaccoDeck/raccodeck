import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_SAVED_SEARCH_EDITOR_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const inSearchPreviewManifest: ModuleManifest = {
  experimental: false,
  iconKey: "database",
  keywords: ["in-search-preview","developer","categoryDeveloper"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'in-search-preview',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureInSearchPreviewName',
  descriptionKey: 'featureInSearchPreviewDescription',
  categoryKey: 'categoryDeveloper',
  groupKey: 'saved-searches',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  nativeImportantBudget: 1,
  nativeImportantJustification: 'The preview iframe must hide NetSuite-owned header and action chrome that can carry inline display styles.',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: true,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_SAVED_SEARCH_EDITOR_MATCH_PATTERNS,
  settings: [
    {
      key: 'previewMode',
      labelKey: 'settingInSearchPreviewModeLabel',
      control: 'select',
      defaultValue: 'docked',
      options: [
        { value: 'docked', labelKey: 'settingInSearchPreviewModeDockedLabel' },
        { value: 'split', labelKey: 'settingInSearchPreviewModeSplitLabel' },
      ],
    },
  ],
};
