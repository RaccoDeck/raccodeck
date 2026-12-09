import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const bundleDropdownEnhancerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'list-tree',
  keywords: ['bundle-dropdown-enhancer', 'tampermonkey-safe-ui', 'categoryUi', 'suitebundler', 'bundlefilter'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'bundle-dropdown-enhancer',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureBundleDropdownEnhancerName',
  descriptionKey: 'featureBundleDropdownEnhancerDescription',
  categoryKey: 'categoryUi',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 65,
  nativeImportantJustification:
    'Overrides NetSuite inline dropdown width, left alignment, match highlighting, and popup sticky search styles.',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/bundler/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/workflow/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/custom/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/search/*'),
  ],
};
