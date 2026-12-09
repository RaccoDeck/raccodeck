import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const workflowDocumentationGeneratorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'route',
  keywords: ["workflow-documentation-generator","admin-export","categoryDevTools"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'workflow-documentation-generator',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureWorkflowDocumentationGeneratorName',
  descriptionKey: 'featureWorkflowDocumentationGeneratorDescription',
  categoryKey: 'categoryDevTools',
  pack: 'admin-export',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
