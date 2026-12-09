import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const pageDiagnosticsManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'shield',
  keywords: ["page-diagnostics","read-only-dev-tools","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'page-diagnostics',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featurePageDiagnosticsName',
  descriptionKey: 'featurePageDiagnosticsDescription',
  categoryKey: 'categoryDevTools',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: ['record-fields-read', 'record-sublists-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
