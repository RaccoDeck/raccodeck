import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const copyRecordIdManifest: ModuleManifest = {
  experimental: false,
  keywords: ["copy-record-id","categoryUi"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'copy-record-id',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureCopyRecordIdName',
  descriptionKey: 'featureCopyRecordIdDescription',
  categoryKey: 'categoryUi',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'qol',
  surface: 'inline',
  iconKey: 'clipboard',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
