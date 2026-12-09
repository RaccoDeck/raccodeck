import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const sessionBrowserStudioManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'shield',
  keywords: ['session', 'settings', 'dashboard', 'meeting mode'],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'session-browser-studio',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureSessionBrowserStudioName',
  descriptionKey: 'featureSessionBrowserStudioDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
