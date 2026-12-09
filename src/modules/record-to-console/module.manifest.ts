import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recordToConsoleManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["record-to-console","developer","categoryDeveloper"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'record-to-console',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecordToConsoleName',
  descriptionKey: 'featureRecordToConsoleDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'debug',
  netSuiteApis: [],
  uiSupport: {
    classic: 'not-applicable',
    redwood: 'not-applicable',
    next: 'not-applicable',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
