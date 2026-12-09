import type { ModuleManifest } from '../../platform/contracts';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const nextCompactDensityManifest: ModuleManifest = {
  id: 'next-compact-density', version: '0.1.0', author: 'RaccoDeck maintainers', license: 'MIT',
  nameKey: 'nextCompactDensityName', descriptionKey: 'nextCompactDensityDescription', categoryKey: 'categoryUi',
  type: 'auto', runtime: 'content', defaultEnabled: false, riskLevel: 'read',
  netSuiteApis: ['dom', 'url'], requiredUiCapabilities: ['host-document', 'content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'not-applicable', redwood: 'not-applicable', next: 'needs-uat' },
  uiIsolation: 'native-bridge', nativeImportantBudget: 3,
  nativeImportantJustification: 'Only vertical padding on individually marked native JET data cells and bottom margin on qualified, individually marked hybrid readonly fields override native stylesheets with important spacing rules.',
  cleanupRequired: true, contributors: moduleContributors, requiredFeatureIds: [],
  surface: 'inline', groupKey: 'qol', iconKey: 'table', experimental: true,
  keywords: ['next', 'compact', 'density', 'jet', 'forms', 'tables'], pack: 'ergonomics',
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
