import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const sublistWorkbenchManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-viewing',
  iconKey: 'table',
  keywords: ['sublist', 'rows', 'columns', 'line numbers'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'sublist-workbench',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSublistWorkbenchName',
  descriptionKey: 'featureSublistWorkbenchDescription',
  categoryKey: 'categoryDevTools',
  pack: 'record-fields',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
  requiredUiCapabilities: ['content-document', 'record-sublists-read'],
  settings: [
    {
      key: 'showNativeLineNumbers',
      labelKey: 'settingSublistWorkbenchShowNativeLineNumbersName',
      descriptionKey: 'settingSublistWorkbenchShowNativeLineNumbersDescription',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'showXmlOnlyColumns',
      labelKey: 'settingSublistWorkbenchShowXmlOnlyColumnsName',
      descriptionKey: 'settingSublistWorkbenchShowXmlOnlyColumnsDescription',
      control: 'toggle',
      defaultValue: false,
    },
  ],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
