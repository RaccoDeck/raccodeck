import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const multiselectHierarchyTreeManifest: ModuleManifest = {
  id: 'multiselect-hierarchy-tree',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'multiselectHierarchyTreeName',
  descriptionKey: 'multiselectHierarchyTreeDescription',
  categoryKey: 'categoryProductivity',
  groupKey: 'qol',
  pack: 'records',
  iconKey: 'list-tree',
  keywords: ['multiselect', 'hierarchy', 'tree', 'indentation', 'dropdown', 'counter'],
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
