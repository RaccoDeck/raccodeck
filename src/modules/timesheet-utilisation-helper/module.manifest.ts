import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const timesheetUtilisationHelperManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'qol',
  iconKey: 'table',
  keywords: ['timesheet', 'utilisation', 'utilization', 'billable', 'hours', 'timer', 'stopwatch', 'openair', 'decimal-hours'],
  recommended: false,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'timesheet-utilisation-helper',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureTimesheetUtilisationHelperName',
  descriptionKey: 'featureTimesheetUtilisationHelperDescription',
  categoryKey: 'categoryUi',
  pack: 'time-entry-safe-ui',
  type: 'manual',
  runtime: 'content',
  uiIsolation: 'shadow',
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
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
