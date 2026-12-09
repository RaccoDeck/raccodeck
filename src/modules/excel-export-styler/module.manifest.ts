import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const excelExportStylerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'table',
  keywords: ['excel', 'spreadsheet', 'export', 'style', 'format', 'xlsx', 'autofit'],
  recommended: true,
  id: 'excel-export-styler',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureExcelExportStylerName',
  descriptionKey: 'featureExcelExportStylerDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'export-tools',
  surface: 'inline',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  requiredFeatureIds: ['command-palette', 'contextual-actions-toolbar'],
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'applyHeaderStyle',
      labelKey: 'settingExcelApplyHeaderStyleLabel',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'enableFreezeHeader',
      labelKey: 'settingExcelFreezeHeaderLabel',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'autoFitColumns',
      labelKey: 'settingExcelAutoFitLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
