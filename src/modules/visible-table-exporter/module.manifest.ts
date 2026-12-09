import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const visibleTableExporterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'saved-searches',
  iconKey: 'table',
  keywords: ['table', 'sublist', 'list', 'csv', 'markdown', 'export'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'visible-table-exporter',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureVisibleTableExporterName',
  descriptionKey: 'featureVisibleTableExporterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'export',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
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
