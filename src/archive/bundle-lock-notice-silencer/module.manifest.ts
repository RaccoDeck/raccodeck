import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const bundleLockNoticeSilencerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'sparkles',
  keywords: ['bundle', 'lock', 'silencer', 'tooltip', 'hide', 'clean'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'bundle-lock-notice-silencer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'bundle_lock_notice_silencer_name',
  descriptionKey: 'bundle_lock_notice_silencer_desc',
  categoryKey: 'categoryUi',
  pack: 'qol',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/bundler/*'),
};
