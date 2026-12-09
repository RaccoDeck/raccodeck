import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const rolePermissionDiffViewerManifest: ModuleManifest = {
  experimental: false,
  keywords: ['role', 'permissions', 'diff', 'compare', 'matrix', 'sox', 'access'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'role-permission-diff-viewer',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureRolePermissionDiffViewerName',
  descriptionKey: 'featureRolePermissionDiffViewerDescription',
  categoryKey: 'categoryDevTools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: false,
  groupKey: 'developer-tools',
  surface: 'launcher',
  iconKey: 'shield',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
