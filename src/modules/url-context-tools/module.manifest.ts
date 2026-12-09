import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const urlContextToolsManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'route',
  keywords: ['url', 'copy', 'record id', 'parameters', 'context'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'url-context-tools',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureUrlContextToolsName',
  descriptionKey: 'featureUrlContextToolsDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
};
