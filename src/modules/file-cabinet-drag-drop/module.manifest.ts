import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const fileCabinetDragDropManifest: ModuleManifest = {
  experimental: false,
  keywords: ["file-cabinet-drag-drop","categoryUi"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'file-cabinet-drag-drop',
  version: '1.0.0',
  author: 'RaccoDeck',
  license: 'MIT',
  nameKey: 'featureFileCabinetDragDropName',
  descriptionKey: 'featureFileCabinetDragDropDescription',
  categoryKey: 'categoryUi',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  groupKey: 'file-cabinet',
  surface: 'inline',
  iconKey: 'panel',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
