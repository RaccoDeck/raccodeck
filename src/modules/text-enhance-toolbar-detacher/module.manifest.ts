import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const textEnhanceToolbarDetacherManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'sparkles',
  keywords: ["text-enhance-toolbar-detacher","netsuite-ui-qol","categoryUi"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'text-enhance-toolbar-detacher',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureTextEnhanceToolbarDetacherName',
  descriptionKey: 'featureTextEnhanceToolbarDetacherDescription',
  categoryKey: 'categoryUi',
  pack: 'netsuite-ui-qol',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 29,
  nativeImportantJustification: 'Overrides inline editor-toolbar coordinates during detachable placement.',
  frameSupport: 'all',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
