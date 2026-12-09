import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const scriptLogExporterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'table',
  keywords: ['script', 'log', 'execution', 'export', 'csv', 'markdown'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'script-log-exporter',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureScriptLogExporterName',
  descriptionKey: 'featureScriptLogExporterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
};
