import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const suiteQlSchemaExplorerLiteManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'saved-searches',
  iconKey: 'database',
  keywords: ["suiteql-schema-explorer-lite","suitepreferences-clean-room","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'suiteql-schema-explorer-lite',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSuiteQlSchemaExplorerLiteName',
  descriptionKey: 'featureSuiteQlSchemaExplorerLiteDescription',
  categoryKey: 'categoryDevTools',
  pack: 'suitepreferences-clean-room',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: [],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
