import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const recordXmlViewerManifest: ModuleManifest = {
  experimental: false,
  keywords: ["record-xml-viewer","categoryScripts"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'record-xml-viewer',
  version: '1.1.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureRecordXmlViewerName',
  descriptionKey: 'featureRecordXmlViewerDescription',
  categoryKey: 'categoryScripts',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'not-applicable',
  },
  requiredUiCapabilities: ['host-document', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'developer-tools',
  surface: 'inline',
  iconKey: 'braces',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
