import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const smallerSublistHeadersManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["smaller-sublist-headers","ergonomics","categoryErgonomics"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'smaller-sublist-headers',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSmallerSublistHeadersName',
  descriptionKey: 'featureSmallerSublistHeadersDescription',
  categoryKey: 'categoryErgonomics',
  pack: 'ergonomics',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 1,
  nativeImportantJustification: 'Overrides inline NetSuite sublist header sizing.',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
