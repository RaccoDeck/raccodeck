import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const suitescriptReplStudioManifest: ModuleManifest = {
  id: 'suitescript-repl-studio',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'suitescriptReplStudioName',
  descriptionKey: 'suitescriptReplStudioDescription',
  categoryKey: 'categoryDeveloper',
  groupKey: 'developer-tools',
  pack: 'admin-developer',
  iconKey: 'terminal',
  keywords: ['suitescript', 'repl', 'console', 'javascript', 'runner', 'code', 'devtools', 'requirejs', 'console-helper', 'developer-shortcuts'],
  surface: 'launcher',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'debug',
  netSuiteApis: ['page-context', 'nlapi', 'N/currentRecord', 'N/search'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  requiredFeatureIds: ['command-palette'],
  recommended: false,
  experimental: true,
};
