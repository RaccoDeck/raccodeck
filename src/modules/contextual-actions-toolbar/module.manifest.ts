import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const contextualActionsToolbarManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'core-surfaces',
  iconKey: 'command',
  keywords: ['actions', 'raccodeck', 'quick actions', 'more actions'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'contextual-actions-toolbar',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureContextualActionsToolbarName',
  descriptionKey: 'featureContextualActionsToolbarDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  frameSupport: 'all',
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'overlay-host'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
