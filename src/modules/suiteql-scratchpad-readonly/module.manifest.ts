import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const suiteQlScratchpadReadonlyManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'saved-searches',
  iconKey: 'terminal',
  keywords: ["suiteql-scratchpad-readonly","read-only-dev-tools","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'suiteql-scratchpad-readonly',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSuiteQlScratchpadReadonlyName',
  descriptionKey: 'featureSuiteQlScratchpadReadonlyDescription',
  categoryKey: 'categoryDevTools',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['page-context', 'N/query'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
