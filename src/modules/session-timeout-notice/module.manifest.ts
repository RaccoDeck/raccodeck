import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const sessionTimeoutNoticeManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'history',
  keywords: ['session', 'timeout', 'expiry'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'session-timeout-notice',
  version: '0.1.0', author: 'RaccoDeck maintainers', contributors: moduleContributors, license: 'MIT',
  nameKey: 'featureSessionTimeoutNoticeName', descriptionKey: 'featureSessionTimeoutNoticeDescription',
  categoryKey: 'categoryNavigation', pack: 'navigation', type: 'auto', runtime: 'content', uiIsolation: 'shadow', defaultEnabled: false,
  riskLevel: 'session', netSuiteApis: ['dom', 'url'], browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'supported', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['host-document'],
  cleanupRequired: true, matchPatterns: NETSUITE_MATCH_PATTERNS,
};
