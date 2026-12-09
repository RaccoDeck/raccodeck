import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fixedSublistColumnsManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'columns',
  keywords: ['sublist', 'sticky', 'header', 'freeze', 'columns', 'scroll'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'fixed-sublist-columns',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFixedSublistColumnsName',
  descriptionKey: 'featureFixedSublistColumnsDescription',
  categoryKey: 'categoryUi',
  pack: 'form-layout',
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 15,
  nativeImportantJustification: 'Overrides native inline sublist dimensions and sticky-positioning surfaces.',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'freezeHeader',
      labelKey: 'settingSublistFreezeHeaderLabel',
      descriptionKey: 'settingSublistFreezeHeaderDesc',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'freezeFirstColumn',
      labelKey: 'settingSublistFreezeColumnLabel',
      descriptionKey: 'settingSublistFreezeColumnDesc',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'maxSublistHeightVh',
      labelKey: 'settingSublistMaxHeightLabel',
      descriptionKey: 'settingSublistMaxHeightDesc',
      control: 'number',
      defaultValue: 70,
    },
  ],
};
