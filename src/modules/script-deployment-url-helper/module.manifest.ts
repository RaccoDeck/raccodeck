import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const scriptDeploymentUrlHelperManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'route',
  keywords: ['suitelet', 'restlet', 'deployment', 'url', 'script'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'script-deployment-url-helper',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureScriptDeploymentUrlHelperName',
  descriptionKey: 'featureScriptDeploymentUrlHelperDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts',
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
};
