import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recordExporterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-viewing',
  iconKey: 'clipboard',
  keywords: ["record-exporter","read-only-dev-tools","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'record-exporter',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecordExporterName',
  descriptionKey: 'featureRecordExporterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url', 'page-context', 'nlapi'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'supported' },
  requiredUiCapabilities: ['content-document', 'record-fields-read', 'record-sublists-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
