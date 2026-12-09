import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recordInspectorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'database',
  keywords: ['record-inspector', 'read-only-dev-tools', 'categoryDevTools', 'schema', 'values-omitted', 'suitelook', 'record-explorer'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'record-inspector',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecordInspectorName',
  descriptionKey: 'featureRecordInspectorDescription',
  categoryKey: 'categoryDevTools',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'url', 'page-context', 'N/currentRecord', 'N/record'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'limited' },
  requiredUiCapabilities: ['content-document', 'record-fields-read', 'record-sublists-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
