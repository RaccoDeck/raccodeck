import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const mfaTrustDeviceManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'shield',
  keywords: ['mfa', 'trust device', 'login'],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'mfa-trust-device',
  version: '0.2.0', author: 'RaccoDeck maintainers', contributors: moduleContributors, license: 'MIT',
  nameKey: 'featureMfaTrustDeviceName', descriptionKey: 'featureMfaTrustDeviceDescription',
  categoryKey: 'categoryNavigation', pack: 'navigation', type: 'manual', runtime: 'content', defaultEnabled: false,
  riskLevel: 'read', netSuiteApis: ['url'], browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' },
  requiredUiCapabilities: [],
  cleanupRequired: false, matchPatterns: NETSUITE_MATCH_PATTERNS,
};
