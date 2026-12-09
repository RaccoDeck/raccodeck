import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const featureCreditsCenterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'core-surfaces',
  iconKey: 'badge',
  keywords: ['credits', 'contributors', 'funding', 'buy me a coffee'],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'feature-credits-center',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureCreditsCenterName',
  descriptionKey: 'featureCreditsCenterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'contributor-platform',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: [],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: [],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
};
