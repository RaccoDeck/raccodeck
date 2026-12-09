import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const csvTemplateGeneratorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'table',
  keywords: ['csv', 'template', 'import', 'generator', 'fields', 'sample'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'csv-template-generator',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureCsvTemplateGeneratorName',
  descriptionKey: 'featureCsvTemplateGeneratorDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'record-fields',
  surface: 'inline',
  type: 'manual',
  contentLifecycle: true,
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url', 'N/currentRecord'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['record-fields-read', 'record-sublists-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'headerMode',
      labelKey: 'settingCsvHeaderModeLabel',
      control: 'select',
      defaultValue: 'fieldIds',
      options: [
        { labelKey: 'settingCsvHeaderFieldIds', value: 'fieldIds' },
        { labelKey: 'settingCsvHeaderLabels', value: 'labels' },
      ],
    },
    {
      key: 'includeSampleData',
      labelKey: 'settingCsvIncludeSampleDataLabel',
      control: 'toggle',
      defaultValue: false,
    },
  ],
};
