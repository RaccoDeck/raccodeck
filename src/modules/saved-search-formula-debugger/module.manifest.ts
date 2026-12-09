import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';

export const savedSearchFormulaDebuggerManifest: ModuleManifest = {
  id: 'saved-search-formula-debugger',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'savedSearchFormulaDebuggerName',
  descriptionKey: 'savedSearchFormulaDebuggerDescription',
  categoryKey: 'categoryDevTools',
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
  groupKey: 'saved-searches',
  iconKey: 'function',
  experimental: true,
};
