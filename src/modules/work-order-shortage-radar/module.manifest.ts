import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';

export const workOrderShortageRadarManifest: ModuleManifest = {
  id: 'work-order-shortage-radar',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'workOrderShortageRadarName',
  descriptionKey: 'workOrderShortageRadarDescription',
  categoryKey: 'categoryOperations',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  uiIsolation: 'native-bridge',
  netSuiteApis: ['dom'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  contributors: moduleContributors,
  requiredFeatureIds: [],
  surface: 'inline',
  groupKey: 'record-editing',
  iconKey: 'package',
  experimental: true,
};
