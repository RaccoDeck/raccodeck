import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';
import { NETSUITE_HELP_PATH_PATTERNS, ORACLE_NETSUITE_HELP_PATTERN } from '../../core/netsuite/help-routes';

export const helpCenterEnhancerManifest: ModuleManifest = {
  id: "help-center-enhancer", version: '0.1.0', author: 'RaccoDeck maintainers', license: 'MIT',
  nameKey: "helpCenterEnhancerName", descriptionKey: "helpCenterEnhancerDescription", categoryKey: 'categoryUi',
  type: 'auto', runtime: 'content', defaultEnabled: false, riskLevel: 'read',
  netSuiteApis: ['dom'], requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true, contributors: moduleContributors, requiredFeatureIds: [],
  uiIsolation: 'native-bridge',
  // Width constraints on the owned article and its content; no document-wide rules.
  nativeImportantBudget: 7,
  nativeImportantJustification: 'Overrides native Help article width constraints only on the owned article and its descendants.',
  surface: 'inline', groupKey: 'qol', iconKey: 'search', experimental: true,
  matchPatterns: [...NETSUITE_HELP_PATH_PATTERNS.flatMap(path => getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, path)), ORACLE_NETSUITE_HELP_PATTERN],
  inspirations: [{ sourceId: 'suitepreferences-for-netsuite' }],
  settings: [{ key: 'wide', labelKey: 'helpCenterWideLabel', control: 'toggle', defaultValue: true }],
};
