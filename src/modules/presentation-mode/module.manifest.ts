import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const presentationModeManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "route",
  keywords: ["presentation-mode","navigation","categoryNavigation"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'presentation-mode',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featurePresentationModeName',
  descriptionKey: 'featurePresentationModeDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: true,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
