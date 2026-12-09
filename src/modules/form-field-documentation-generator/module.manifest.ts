import type { ModuleManifest } from '../../platform/contracts';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const formFieldDocumentationGeneratorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-viewing',
  iconKey: 'clipboard',
  keywords: ["form-field-documentation-generator","record-fields","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'form-field-documentation-generator',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFormFieldDocumentationGeneratorName',
  descriptionKey: 'featureFormFieldDocumentationGeneratorDescription',
  categoryKey: 'categoryDevTools',
  pack: 'record-fields',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'limited' },
  // The panel explains unknown/partial structures; missing sublists must not
  // prevent documenting a recognized form that simply has none loaded.
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  uiIsolation: 'shadow',
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
