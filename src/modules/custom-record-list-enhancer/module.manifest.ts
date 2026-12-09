import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const customRecordListEnhancerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'columns',
  keywords: ["custom-record-list-enhancer","tampermonkey-safe-ui","categoryUi"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'custom-record-list-enhancer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureCustomRecordListEnhancerName',
  descriptionKey: 'featureCustomRecordListEnhancerDescription',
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
    '/app/common/custom/custrecords.nl*',
  ),
  settings: [
    {
      key: 'targetColumn',
      labelKey: 'settingCustomRecordListTargetColumnLabel',
      control: 'number',
      defaultValue: 3,
    },
  ],
};
