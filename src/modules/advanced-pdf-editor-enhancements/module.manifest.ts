import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_ADVANCED_PDF_TEMPLATE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const advancedPdfEditorEnhancementsManifest: ModuleManifest = {
  experimental: false,
  iconKey: "database",
  keywords: ["advanced-pdf-editor-enhancements","suitepreferences-clean-room","categoryDeveloper"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'advanced-pdf-editor-enhancements',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureAdvancedPdfEnhancementsName',
  descriptionKey: 'featureAdvancedPdfEnhancementsDescription',
  categoryKey: 'categoryDeveloper',
  groupKey: 'developer-tools',
  pack: 'suitepreferences-clean-room',
  type: 'auto',
  runtime: 'content',
  frameSupport: 'all',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: true,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_ADVANCED_PDF_TEMPLATE_MATCH_PATTERNS,
};
