import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const scriptUploadManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'upload',
  keywords: ["script-upload","developer","categoryDeveloper"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-upload',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureScriptUploadName',
  descriptionKey: 'featureScriptUploadDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'destructive',
  netSuiteApis: [],
  uiSupport: {
    classic: 'not-applicable',
    redwood: 'not-applicable',
    next: 'not-applicable',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitem.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/script.nl*'),
  ],
  settings: [],
};
