import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const scriptDeploymentSummaryManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'file-code',
  keywords: ["script-deployment-summary","scripts-files","categoryDevTools"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'script-deployment-summary',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureScriptDeploymentSummaryName',
  descriptionKey: 'featureScriptDeploymentSummaryDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts-files',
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
