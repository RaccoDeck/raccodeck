import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const recordTabPresetsManifest: ModuleManifest = {
  experimental: false,
  keywords: ['tabs', 'presets', 'workspaces', 'sessions', 'restore'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'record-tab-presets',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureRecordTabPresetsName',
  descriptionKey: 'featureRecordTabPresetsDescription',
  categoryKey: 'categoryNavigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['url', 'dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  contentLifecycle: true,
  groupKey: 'navigation',
  surface: 'launcher',
  iconKey: 'layout',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
