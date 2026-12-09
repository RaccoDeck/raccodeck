import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const advancedPdfBfoLinterManifest: ModuleManifest = {
  experimental: false,
  keywords: ['pdf', 'bfo', 'freemarker', 'linter', 'template', 'xml', 'autofix'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'advanced-pdf-bfo-linter',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureAdvancedPdfBfoLinterName',
  descriptionKey: 'featureAdvancedPdfBfoLinterDescription',
  categoryKey: 'categoryDevTools',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: ['overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: false,
  groupKey: 'developer-tools',
  surface: 'launcher',
  iconKey: 'file-search',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
