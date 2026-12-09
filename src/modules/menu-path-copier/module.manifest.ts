import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const menuPathCopierManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'route',
  keywords: ['menu', 'path', 'breadcrumb', 'copy', 'navigation', 'url', 'slack'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'menu-path-copier',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'menu_path_copier_name',
  descriptionKey: 'menu_path_copier_desc',
  categoryKey: 'categoryNavigation',
  pack: 'navigation-tools',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  uiIsolation: 'shadow-with-native-bridge',
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
