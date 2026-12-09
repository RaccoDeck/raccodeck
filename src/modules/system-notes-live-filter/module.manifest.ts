import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const systemNotesLiveFilterManifest: ModuleManifest = {
  experimental: false,
  keywords: ['system notes', 'audit', 'filter', 'live', 'history', 'changes'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'system-notes-live-filter',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureSystemNotesLiveFilterName',
  descriptionKey: 'featureSystemNotesLiveFilterDescription',
  categoryKey: 'categoryUi',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'record-viewing',
  surface: 'inline',
  iconKey: 'history',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
