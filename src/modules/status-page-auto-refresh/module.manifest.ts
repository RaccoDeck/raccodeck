import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const statusPageAutoRefreshManifest: ModuleManifest = {
  id: 'status-page-auto-refresh',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'statusPageAutoRefreshName',
  descriptionKey: 'statusPageAutoRefreshDescription',
  categoryKey: 'categoryProductivity',
  groupKey: 'qol',
  pack: 'admin',
  iconKey: 'timer',
  keywords: ['status', 'refresh', 'auto', 'scriptstatus', 'csvstatus', 'timer'],
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  requiredFeatureIds: [],
  experimental: true,
};
