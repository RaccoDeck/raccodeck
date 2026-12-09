import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const erdSchemaVisualizerManifest: ModuleManifest = {
  experimental: false,
  keywords: ['erd', 'schema', 'suiteql', 'tables', 'joins', 'relationships'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'erd-schema-visualizer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureErdSchemaVisualizerName',
  descriptionKey: 'featureErdSchemaVisualizerDescription',
  categoryKey: 'categorySavedSearches',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: false,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  groupKey: 'saved-searches',
  surface: 'launcher',
  iconKey: 'database',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
