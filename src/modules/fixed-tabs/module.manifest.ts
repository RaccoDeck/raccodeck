import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fixedTabsManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["fixed-tabs","ergonomics","categoryErgonomics"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'fixed-tabs',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFixedTabsName',
  descriptionKey: 'featureFixedTabsDescription',
  categoryKey: 'categoryErgonomics',
  pack: 'ergonomics',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 4,
  nativeImportantJustification: 'Overrides inline tab-strip positioning while scrolling.',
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
