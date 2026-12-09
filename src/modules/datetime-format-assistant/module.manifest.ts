import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const datetimeFormatAssistantManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'text-cursor',
  keywords: ['date', 'time', 'format', 'datetime'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'datetime-format-assistant',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureDatetimeFormatAssistantName',
  descriptionKey: 'featureDatetimeFormatAssistantDescription',
  categoryKey: 'categoryUi',
  pack: 'ui-qol',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
