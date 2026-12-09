import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';

export const scriptEditorNewTabManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'external-link',
  keywords: ["script-editor-new-tab","scripting","categoryProductivity"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-editor-new-tab',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureScriptEditorNewTabName',
  descriptionKey: 'featureScriptEditorNewTabDescription',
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
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitem.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/script.nl*'),
  ],
  settings: [],
};
