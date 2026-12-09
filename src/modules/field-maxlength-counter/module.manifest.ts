import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const fieldMaxlengthCounterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'ui-enhancements',
  iconKey: 'clipboard',
  keywords: ['maxlength', 'characters', 'counter', 'limit', 'input', 'textarea'],
  recommended: true,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'field-maxlength-counter',
  version: '1.0.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureFieldMaxlengthCounterName',
  descriptionKey: 'featureFieldMaxlengthCounterDescription',
  categoryKey: 'categoryUi',
  pack: 'ui',
  type: 'auto',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
