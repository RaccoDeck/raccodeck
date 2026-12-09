import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const formSwitcherReadonlyManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-viewing',
  iconKey: 'route',
  keywords: ["form-switcher-readonly","record-fields","categoryUi"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'form-switcher-readonly',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFormSwitcherReadonlyName',
  descriptionKey: 'featureFormSwitcherReadonlyDescription',
  categoryKey: 'categoryUi',
  pack: 'record-fields',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
