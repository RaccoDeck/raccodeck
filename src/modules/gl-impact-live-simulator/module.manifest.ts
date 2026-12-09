import { moduleContributors } from './module.contributors';
import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';

export const glImpactLiveSimulatorManifest: ModuleManifest = {
  experimental: true,
  keywords: [
    'gl impact',
    'simulation',
    'general ledger',
    'debit',
    'credit',
    'pre-save',
    'accounting',
    'finance',
    'balance',
    'realtime',
  ],
  recommended: true,
  requiredFeatureIds: [],
  id: 'gl-impact-live-simulator',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'glImpactLiveSimulatorName',
  descriptionKey: 'glImpactLiveSimulatorDescription',
  categoryKey: 'categoryFinance',
  type: 'manual',
  runtime: 'content',
  // The Workbench owns and renders this panel inside its ShadowRoot.
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'read',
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
  groupKey: 'record-editing',
  surface: 'launcher',
  iconKey: 'activity',
  contributors: moduleContributors,
};
