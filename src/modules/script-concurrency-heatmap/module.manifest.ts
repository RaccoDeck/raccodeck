import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const scriptConcurrencyHeatmapManifest: ModuleManifest = {
  id: 'script-concurrency-heatmap',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'scriptConcurrencyHeatmapName',
  descriptionKey: 'scriptConcurrencyHeatmapDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  groupKey: 'developer-tools',
  surface: 'launcher',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  iconKey: 'activity',
  keywords: ['script', 'concurrency', 'heatmap', 'scheduled', 'map-reduce', 'runtime', 'workbench'],
  netSuiteApis: ['dom', 'url'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  experimental: false,
};
