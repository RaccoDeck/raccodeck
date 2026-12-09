import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const recordVisualTaggerManifest: ModuleManifest = {
  experimental: true,
  keywords: ['tags', 'badges', 'vip', 'hold', 'status', 'labels'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'record-visual-tagger',
  version: '1.1.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureRecordVisualTaggerName',
  descriptionKey: 'featureRecordVisualTaggerDescription',
  categoryKey: 'categoryUi',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'shadow',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  groupKey: 'record-viewing',
  surface: 'inline',
  iconKey: 'badge',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  settings: [{
    key: 'enableBuiltinRules',
    control: 'toggle',
    defaultValue: true,
    labelKey: 'settingRecordVisualTaggerBuiltinLabel',
    descriptionKey: 'settingRecordVisualTaggerBuiltinDescription',
  }],
};
