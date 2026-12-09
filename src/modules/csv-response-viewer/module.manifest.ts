import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const csvResponseViewerManifest: ModuleManifest = {
  experimental: false,
  groupKey: "record-viewing",
  iconKey: "database",
  keywords: ["csv-response-viewer","developer","categoryDeveloper"],
  recommended: false,
  surface: "inline",
  requiredFeatureIds: [],
  id: 'csv-response-viewer',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureCsvResponseViewerName',
  descriptionKey: 'featureCsvResponseViewerDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'developer',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: [],
  uiSupport: {
    classic: 'not-applicable',
    redwood: 'not-applicable',
    next: 'not-applicable',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/setup/*'),
  settings: [],
};
