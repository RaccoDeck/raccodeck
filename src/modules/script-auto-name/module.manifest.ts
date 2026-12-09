import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';

export const scriptAutoNameManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'file-code',
  keywords: ["script-auto-name","scripting","categoryProductivity"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-auto-name',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureScriptAutoNameName',
  descriptionKey: 'featureScriptAutoNameDescription',
  categoryKey: 'categoryProductivity',
  pack: 'scripting',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/scripting/script.nl*',
  ),
  settings: [],
};
