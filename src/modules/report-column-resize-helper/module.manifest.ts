import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const reportColumnResizeHelperManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'columns',
  keywords: ['report', 'financial statement', 'first column', 'resize'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'report-column-resize-helper',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureReportColumnResizeHelperName',
  descriptionKey: 'featureReportColumnResizeHelperDescription',
  categoryKey: 'categoryUi',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  frameSupport: 'all',
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/reporting/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/report/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/reports/*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/report.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/reportrunner.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/financialreport.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/financialstatement.nl*'),
  ],
  settings: [
    {
      key: 'minWidth',
      labelKey: 'settingReportColumnResizeMinWidthLabel',
      control: 'number',
      defaultValue: 160,
    },
  ],
};
