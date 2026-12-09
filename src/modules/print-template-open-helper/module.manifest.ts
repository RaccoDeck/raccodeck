import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const printTemplateOpenHelperManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'file-search',
  keywords: ["print-template-open-helper","tampermonkey-safe-ui","categoryUi"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'print-template-open-helper',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featurePrintTemplateOpenHelperName',
  descriptionKey: 'featurePrintTemplateOpenHelperDescription',
  categoryKey: 'categoryUi',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/custom/custform.nl*',
  ),
};
