import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const consoleModuleLoaderManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'terminal',
  keywords: ["console-module-loader","scripting","categoryProductivity"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'console-module-loader',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureConsoleModuleLoaderName',
  descriptionKey: 'featureConsoleModuleLoaderDescription',
  categoryKey: 'categoryProductivity',
  pack: 'scripting',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'debug',
  netSuiteApis: ['dom', 'page-context', 'N/currentRecord', 'N/record'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'blocked',
  },
  requiredUiCapabilities: ['host-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
