import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const lineIdOverlayManifest: ModuleManifest = {
  experimental: false,
  keywords: ["line-id-overlay","categoryScripts"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'line-id-overlay',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureLineIdOverlayName',
  descriptionKey: 'featureLineIdOverlayDescription',
  categoryKey: 'categoryScripts',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  uiIsolation: 'shadow',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'nlapi'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'record-viewing',
  surface: 'inline',
  iconKey: 'table',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
