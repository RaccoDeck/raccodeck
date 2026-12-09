import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const browserContextMenuManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'core-surfaces',
  iconKey: 'command',
  keywords: ["browser-context-menu","navigation","categoryNavigation"],
  recommended: false,
  surface: undefined,
  requiredFeatureIds: [],
  id: 'browser-context-menu',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureBrowserContextMenuName',
  descriptionKey: 'featureBrowserContextMenuDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'background',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: [],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  optionalPermissions: ['contextMenus'],
};
