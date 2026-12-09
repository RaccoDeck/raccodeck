import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const suiteRunnerGatedManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'terminal',
  keywords: ['suiteql', 'suitescript', 'runner', 'console', 'gated'],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'suite-runner-gated',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSuiteRunnerGatedName',
  descriptionKey: 'featureSuiteRunnerGatedDescription',
  categoryKey: 'categoryDevTools',
  pack: 'write-gated-dev-tools',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'debug',
  netSuiteApis: ['page-context', 'nlapi', 'N/query', 'N/record', 'N/file'],
  uiSupport: {
    classic: 'supported',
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
};
