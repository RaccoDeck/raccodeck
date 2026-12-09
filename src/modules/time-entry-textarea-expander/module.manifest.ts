import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const timeEntryTextareaExpanderManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'qol',
  iconKey: 'text-cursor',
  keywords: ['time entry', 'textarea', 'description', 'resize', 'time-entry', 'template', 'manual copy'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'time-entry-textarea-expander',
  version: '0.2.1',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureTimeEntryTextareaExpanderName',
  descriptionKey: 'featureTimeEntryTextareaExpanderDescription',
  categoryKey: 'categoryUi',
  pack: 'time-entry-safe-ui',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/timebill.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/timesheet.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/timeentry.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/timesheetentry.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/transaction.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/accounting/transactions/record.nl*'),
  ],
  settings: [
    {
      key: 'minHeight',
      labelKey: 'settingTimeEntryTextareaExpanderMinHeightLabel',
      control: 'number',
      defaultValue: 120,
    },
  ],
};
