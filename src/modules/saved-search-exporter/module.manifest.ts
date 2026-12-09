import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchExporterManifest: ModuleManifest = {
  experimental: true,
  iconKey: 'file-code',
  keywords: ["saved-search-exporter","read-only-dev-tools","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'saved-search-exporter',
  version: '0.4.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSavedSearchExporterName',
  descriptionKey: 'featureSavedSearchExporterDescription',
  categoryKey: 'categoryDevTools',
  groupKey: 'saved-searches',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  // The Command Center owns the ShadowRoot containing this manual panel.
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url', 'N/search'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
