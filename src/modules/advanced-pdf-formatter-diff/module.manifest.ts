import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const advancedPdfFormatterDiffManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'code',
  keywords: ['pdf', 'template', 'freemarker', 'bfo', 'diff', 'format', 'xml'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'advanced-pdf-formatter-diff',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureAdvancedPdfFormatterDiffName',
  descriptionKey: 'featureAdvancedPdfFormatterDiffDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  surface: 'inline',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document', 'overlay-host'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'indentSize',
      labelKey: 'settingPdfIndentSizeLabel',
      descriptionKey: 'settingPdfIndentSizeDesc',
      control: 'number',
      defaultValue: 2,
    },
    {
      key: 'formatFreeMarkerDirectives',
      labelKey: 'settingPdfFormatFreeMarkerLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
