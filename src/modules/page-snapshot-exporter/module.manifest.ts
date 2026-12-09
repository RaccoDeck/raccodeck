import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const pageSnapshotExporterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'saved-searches',
  iconKey: 'clipboard',
  keywords: ['snapshot', 'markdown', 'page', 'export', 'documentation'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'page-snapshot-exporter',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featurePageSnapshotExporterName',
  descriptionKey: 'featurePageSnapshotExporterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'export',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'supported' },
  requiredUiCapabilities: ['content-document', 'record-fields-read', 'record-sublists-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
};
