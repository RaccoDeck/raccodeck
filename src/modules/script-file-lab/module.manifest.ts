import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const scriptFileLabManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'file-code',
  keywords: ['script', 'file cabinet', 'write', 'disposable', 'uat'],
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'script-file-lab',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureScriptFileLabName',
  descriptionKey: 'featureScriptFileLabDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'destructive',
  defaultEnabled: false,
  netSuiteApis: ['dom', 'page-context', 'N/file'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitem.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/media/mediaitemfolders.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/script.nl*'),
  ],
  surface: 'launcher',
};
