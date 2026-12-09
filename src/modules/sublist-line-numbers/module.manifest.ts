import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const sublistLineNumbersManifest: ModuleManifest = {
  experimental: false,
  keywords: ["sublist-line-numbers","categoryUi"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'sublist-line-numbers',
  version: '1.1.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureSublistLineNumbersName',
  descriptionKey: 'featureSublistLineNumbersDescription',
  categoryKey: 'categoryUi',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'supported' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'qol',
  surface: 'inline',
  iconKey: 'list-tree',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
