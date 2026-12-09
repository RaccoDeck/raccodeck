import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const compatibilityMatrixManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'table',
  keywords: ["compatibility-matrix","contributor-platform","categoryDevTools"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'compatibility-matrix',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureCompatibilityMatrixName',
  descriptionKey: 'featureCompatibilityMatrixDescription',
  categoryKey: 'categoryDevTools',
  pack: 'contributor-platform',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: [],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: ['overlay-host'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
