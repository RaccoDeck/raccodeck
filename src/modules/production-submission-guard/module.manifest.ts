import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const productionSubmissionGuardManifest: ModuleManifest = {
  id: 'production-submission-guard',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'productionSubmissionGuardName',
  descriptionKey: 'productionSubmissionGuardDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  groupKey: 'developer-tools',
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  iconKey: 'shield',
  keywords: ['production', 'guard', 'safeguard', 'submit', 'delete', 'confirmation', 'modal'],
  netSuiteApis: ['dom', 'url'],
  requiredUiCapabilities: ['content-document', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'confirmOnSave',
      labelKey: 'settingProdGuardConfirmOnSaveLabel',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'confirmOnDelete',
      labelKey: 'settingProdGuardConfirmOnDeleteLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
  experimental: false,
};
