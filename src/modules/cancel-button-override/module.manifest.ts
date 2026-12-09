import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const cancelButtonOverrideManifest: ModuleManifest = {
  id: 'cancel-button-override',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  nameKey: 'cancelButtonOverrideName',
  descriptionKey: 'cancelButtonOverrideDescription',
  categoryKey: 'categoryNavigation',
  groupKey: 'record-editing',
  pack: 'records',
  iconKey: 'refresh',
  keywords: ['cancel', 'navigation', 'edit mode', 'view mode', 'record'],
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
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
