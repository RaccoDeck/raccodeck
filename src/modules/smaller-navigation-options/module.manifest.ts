import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const smallerNavigationOptionsManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["smaller-navigation-options","ergonomics","categoryErgonomics"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'smaller-navigation-options',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSmallerNavigationOptionsName',
  descriptionKey: 'featureSmallerNavigationOptionsDescription',
  categoryKey: 'categoryErgonomics',
  pack: 'ergonomics',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 2,
  nativeImportantJustification: 'Overrides inline navigation menu sizing.',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'navigation-pixel-height',
      labelKey: 'setting_smallerNavigationOptions_height',
      control: 'number',
      defaultValue: 30
    }
  ],
};
