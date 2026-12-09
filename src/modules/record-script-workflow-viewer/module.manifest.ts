import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recordScriptWorkflowViewerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'route',
  keywords: ["record-script-workflow-viewer","suitepreferences-clean-room","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'record-script-workflow-viewer',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecordScriptWorkflowViewerName',
  descriptionKey: 'featureRecordScriptWorkflowViewerDescription',
  categoryKey: 'categoryDevTools',
  pack: 'suitepreferences-clean-room',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['page-context', 'nlapi', 'N/currentRecord', 'N/search', 'N/query'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    // Recorded Next evidence covers embedded Classic records, not native JET.
    next: 'limited',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
