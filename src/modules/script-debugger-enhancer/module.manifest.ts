import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const scriptDebuggerEnhancerManifest: ModuleManifest = {
  id: 'script-debugger-enhancer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'scriptDebuggerEnhancerName',
  descriptionKey: 'scriptDebuggerEnhancerDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  groupKey: 'developer-tools',
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  iconKey: 'wrench',
  keywords: ['script', 'debugger', 'suitescript-2-1', 'execution-log', 'qol'],
  netSuiteApis: ['dom', 'url'],
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptdebugger.nl*'),
  experimental: false,
};
