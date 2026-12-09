import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const searchResultExporterManifest: ModuleManifest = {
  experimental: false,
  iconKey: 'table',
  keywords: ["search-result-exporter","read-only-dev-tools","categoryDevTools"],
  recommended: true,
  surface: 'launcher',
  id: 'search-result-exporter',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSearchResultExporterName',
  descriptionKey: 'featureSearchResultExporterDescription',
  categoryKey: 'categoryDevTools',
  groupKey: 'saved-searches',
  pack: 'read-only-dev-tools',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  contentLifecycle: true,
  requiredFeatureIds: ['command-palette', 'contextual-actions-toolbar'],
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/search/*',
  ),
};
