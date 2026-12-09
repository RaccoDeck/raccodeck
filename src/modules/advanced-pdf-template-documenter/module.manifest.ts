import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_ADVANCED_PDF_TEMPLATE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const advancedPdfTemplateDocumenterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'file-search',
  keywords: ["advanced-pdf-template-documenter","scripts-files","categoryDevTools"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'advanced-pdf-template-documenter',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureAdvancedPdfTemplateDocumenterName',
  descriptionKey: 'featureAdvancedPdfTemplateDocumenterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts-files',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow',
  frameSupport: 'all',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  settings: [
    {
      key: 'sidePreviewByDefault',
      labelKey: 'advancedPdfSidePreviewDefaultSetting',
      control: 'toggle',
      defaultValue: false,
    },
    {
      key: 'livePreviewByDefault',
      labelKey: 'advancedPdfLivePreviewDefaultSetting',
      control: 'toggle',
      defaultValue: false,
    },
    {
      key: 'livePreviewDelayMs',
      labelKey: 'advancedPdfLivePreviewDelaySetting',
      control: 'number',
      defaultValue: 3000,
    },
    {
      key: 'previewWidthPercent',
      labelKey: 'advancedPdfPreviewWidthSetting',
      control: 'number',
      defaultValue: 45,
    },
  ],
  matchPatterns: NETSUITE_ADVANCED_PDF_TEMPLATE_MATCH_PATTERNS,
};
