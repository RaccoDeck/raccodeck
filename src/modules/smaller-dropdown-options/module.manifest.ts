import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const smallerDropdownOptionsManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["smaller-dropdown-options","ergonomics","categoryErgonomics"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'smaller-dropdown-options',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSmallerDropdownOptionsName',
  descriptionKey: 'featureSmallerDropdownOptionsDescription',
  categoryKey: 'categoryErgonomics',
  pack: 'ergonomics',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 7,
  nativeImportantJustification: 'Overrides inline dropdown option sizing in NetSuite menus.',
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
      key: 'dropdown-pixel-height',
      labelKey: 'setting_smallerDropdownOptions_height',
      control: 'number',
      defaultValue: 0
    }
  ],
};
