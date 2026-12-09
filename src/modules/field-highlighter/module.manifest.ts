import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fieldHighlighterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-viewing',
  iconKey: 'paintbrush',
  keywords: ['field', 'highlight', 'finder'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'field-highlighter',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFieldHighlighterName',
  descriptionKey: 'featureFieldHighlighterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'record-fields',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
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
      key: 'highlightProfile',
      labelKey: 'settingFieldHighlighterProfileLabel',
      control: 'select',
      defaultValue: 'review',
      options: [
        { value: 'review', labelKey: 'settingFieldHighlighterProfileReview' },
        { value: 'warning', labelKey: 'settingFieldHighlighterProfileWarning' },
        { value: 'success', labelKey: 'settingFieldHighlighterProfileSuccess' },
        { value: 'contrast', labelKey: 'settingFieldHighlighterProfileContrast' },
      ],
    },
  ],
};
