import { moduleContributors } from './module.contributors';
import type { ModuleManifest } from '../../core/feature-contract';

export const activeScriptsHudManifest: ModuleManifest = {
  experimental: false,
  keywords: ['active scripts', 'workflows', 'hud', 'client script', 'user event', 'developer', 'admin'],
  recommended: true,
  requiredFeatureIds: ['command-palette'],
  id: 'active-scripts-hud',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureActiveScriptsHudName',
  descriptionKey: 'featureActiveScriptsHudDescription',
  categoryKey: 'categoryDevTools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url', 'page-context', 'nlapi', 'N/currentRecord'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  contentLifecycle: true,
  groupKey: 'developer-tools',
  surface: 'inline',
  iconKey: 'script',
  contributors: moduleContributors,
};
