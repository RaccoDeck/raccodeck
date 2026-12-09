import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const scriptLogViewerUiManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'activity',
  keywords: ['script-log-viewer-ui', 'scripting', 'categoryDeveloper', 'json-pretty-print', 'execution-logs'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-log-viewer-ui',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureScriptLogViewerUiName',
  descriptionKey: 'featureScriptLogViewerUiDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'scripting',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'N/query'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [],
};
