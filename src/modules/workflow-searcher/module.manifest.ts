import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_WORKFLOW_EDITOR_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const workflowSearcherManifest: ModuleManifest = {
  experimental: false,
  keywords: ["workflow-searcher","categoryDeveloper"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'workflow-searcher',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  contributors: moduleContributors,
  nameKey: 'featureWorkflowSearcherName',
  descriptionKey: 'featureWorkflowSearcherDescription',
  categoryKey: 'categoryDeveloper',
  groupKey: 'developer-tools',
  iconKey: 'search',
  type: 'auto',
  runtime: 'content',
  surface: 'inline',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: [
    'content-document',
    'host-document',
    'overlay-host',
    'record-fields-read',
    'route-lifecycle',
  ],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: true,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_WORKFLOW_EDITOR_MATCH_PATTERNS,
};
