import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';

export const quickCashApplicationHelperManifest: ModuleManifest = {
  experimental: false,
  keywords: ['cash application', 'payment', 'invoices', 'apply', 'fifo', 'custpymt'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'quick-cash-application-helper',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureQuickCashApplicationHelperName',
  descriptionKey: 'featureQuickCashApplicationHelperDescription',
  categoryKey: 'categoryUi',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/accounting/transactions/custpymt.nl*',
  ),
  groupKey: 'record-editing',
  surface: 'inline',
  iconKey: 'table',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
