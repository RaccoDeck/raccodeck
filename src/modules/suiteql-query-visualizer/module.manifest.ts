import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';

export const suiteqlQueryVisualizerManifest: ModuleManifest = {
  id: 'suiteql-query-visualizer',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'suiteqlQueryVisualizerName',
  descriptionKey: 'suiteqlQueryVisualizerDescription',
  categoryKey: 'categoryDevTools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  uiIsolation: 'native-bridge',
  netSuiteApis: ['dom'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  cleanupRequired: true,
  contributors: moduleContributors,
  requiredFeatureIds: [],
  surface: 'launcher',
  groupKey: 'saved-searches',
  iconKey: 'database',
  experimental: false,
};
