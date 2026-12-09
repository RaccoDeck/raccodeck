import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const requiredFieldChecklistManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'clipboard',
  keywords: ['required', 'mandatory', 'fields', 'checklist', 'form'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'required-field-checklist',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureRequiredFieldChecklistName',
  descriptionKey: 'featureRequiredFieldChecklistDescription',
  categoryKey: 'categoryDevTools',
  pack: 'fields',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'supported' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
};
