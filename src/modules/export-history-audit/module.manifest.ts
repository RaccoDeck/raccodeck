import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const exportHistoryAuditManifest: ModuleManifest = {
  experimental: false,
  keywords: ['export', 'audit', 'history', 'privacy', 'logs', 'tracker'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'export-history-audit',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureExportHistoryAuditName',
  descriptionKey: 'featureExportHistoryAuditDescription',
  categoryKey: 'categorySavedSearches',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: [],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: false,
  groupKey: 'saved-searches',
  surface: 'launcher',
  iconKey: 'history',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
