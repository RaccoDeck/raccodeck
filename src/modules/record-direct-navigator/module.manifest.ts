import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const recordDirectNavigatorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'route',
  keywords: ['record', 'navigate', 'internal id', 'customer', 'transaction'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'record-direct-navigator',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureRecordDirectNavigatorName',
  descriptionKey: 'featureRecordDirectNavigatorDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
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
