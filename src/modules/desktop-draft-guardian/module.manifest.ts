import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';

export const desktopDraftGuardianManifest: ModuleManifest = {
  id: 'desktop-draft-guardian',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'desktopDraftGuardianName',
  descriptionKey: 'desktopDraftGuardianDescription',
  categoryKey: 'categoryQol',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  uiIsolation: 'native-bridge',
  netSuiteApis: ['dom'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  contributors: moduleContributors,
  requiredFeatureIds: [],
  surface: 'inline',
  groupKey: 'qol',
  iconKey: 'timer',
  experimental: true,
};
