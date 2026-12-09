import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const workflowFieldFinderManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'search',
  keywords: ["workflow-field-finder","record-fields","categoryDevTools"],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'workflow-field-finder',
  version: '1.0.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureWorkflowFieldFinderName',
  descriptionKey: 'featureWorkflowFieldFinderDescription',
  categoryKey: 'categoryDevTools',
  pack: 'record-fields',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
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
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/workflow/*'),
};
