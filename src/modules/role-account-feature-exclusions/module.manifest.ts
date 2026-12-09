import type { ModuleManifest } from '../../core/feature-contract';
import {
  DEFAULT_FEATURE_EXCLUSION_POLICY_JSON,
  FEATURE_EXCLUSION_POLICY_SETTING_KEY,
} from '../../core/storage/feature-exclusions';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const roleAccountFeatureExclusionsManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'shield',
  keywords: ['role', 'account', 'environment', 'exclusions', 'session'],
  recommended: false,
  surface: 'options',
  requiredFeatureIds: [],
  id: 'role-account-feature-exclusions',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRoleAccountFeatureExclusionsName',
  descriptionKey: 'featureRoleAccountFeatureExclusionsDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  settings: [
    {
      key: FEATURE_EXCLUSION_POLICY_SETTING_KEY,
      labelKey: 'settingRoleAccountFeatureExclusionsPolicyJsonName',
      descriptionKey: 'settingRoleAccountFeatureExclusionsPolicyJsonDescription',
      control: 'textarea',
      defaultValue: DEFAULT_FEATURE_EXCLUSION_POLICY_JSON,
    },
  ],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: false,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
