import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const customizationQuickFinderManifest: ModuleManifest = {
  id: 'customization-quick-finder',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'customizationQuickFinderName',
  descriptionKey: 'customizationQuickFinderDescription',
  categoryKey: 'categoryDeveloper',
  groupKey: 'developer-tools',
  pack: 'admin-developer',
  iconKey: 'search',
  keywords: ['customization', 'finder', 'search', 'fields', 'scripts', 'workflows', 'records', 'suiteql'],
  surface: 'launcher',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url', 'N/query'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  uiIsolation: 'shadow',
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  requiredFeatureIds: ['command-palette'],
  experimental: true,
};
