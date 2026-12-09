import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const turboModeManifest: ModuleManifest = {
  experimental: false,
  keywords: ["turbo-mode","categoryUi"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'turbo-mode',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureTurboModeName',
  descriptionKey: 'featureTurboModeDescription',
  categoryKey: 'categoryUi',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 6,
  nativeImportantJustification: 'Overrides native loading and transition display styles.',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'qol',
  surface: 'inline',
  iconKey: 'sparkles',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
