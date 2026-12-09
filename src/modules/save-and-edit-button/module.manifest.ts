import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const saveAndEditButtonManifest: ModuleManifest = {
  experimental: false,
  keywords: ["save-and-edit-button","categoryUi"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'save-and-edit-button',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureSaveAndEditButtonName',
  descriptionKey: 'featureSaveAndEditButtonDescription',
  categoryKey: 'categoryUi',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'write',
  netSuiteApis: ['dom', 'page-context', 'N/runtime', 'N/currentRecord', 'N/record'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'record-editing',
  surface: 'inline',
  iconKey: 'panel',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
