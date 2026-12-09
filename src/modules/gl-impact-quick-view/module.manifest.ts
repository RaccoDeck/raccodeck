import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';

export const glImpactQuickViewManifest: ModuleManifest = {
  experimental: true,
  keywords: ['gl impact', 'general ledger', 'debit', 'credit', 'posting', 'accounting', 'quick view'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'gl-impact-quick-view',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureGlImpactQuickViewName',
  descriptionKey: 'featureGlImpactQuickViewDescription',
  categoryKey: 'categoryUi',
  type: 'auto',
  runtime: 'content',
  // Workbench panel plus the owned native-page trigger and GL drawer.
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'host-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/accounting/transactions/*',
  ),
  groupKey: 'record-viewing',
  surface: 'inline',
  iconKey: 'table',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
