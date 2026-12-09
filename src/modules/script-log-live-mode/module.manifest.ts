import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { getNetSuitePathMatchPatterns, NETSUITE_BUILD_PROFILE } from '../../core/netsuite/hosts';

export const scriptLogLiveModeManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'activity',
  keywords: ["script-log-live-mode","scripting","categoryProductivity"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-log-live-mode',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureScriptLogLiveModeName',
  descriptionKey: 'featureScriptLogLiveModeDescription',
  categoryKey: 'categoryProductivity',
  pack: 'scripting',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/script.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptrecord.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptdeploy.nl*'),
  ],
  settings: [],
};
