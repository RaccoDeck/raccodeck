import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const formValidationFocusManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'record-editing',
  iconKey: 'target',
  keywords: ['validation', 'focus', 'error', 'form', 'scroll', 'subtab', 'field'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'form-validation-focus',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'formValidationFocusName',
  descriptionKey: 'formValidationFocusDescription',
  categoryKey: 'categoryRecordEditing',
  pack: 'record-fields',
  surface: 'inline',
  type: 'auto',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'write',
  uiIsolation: 'shadow-with-native-bridge',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'record-fields-read', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'enableSmoothScroll',
      labelKey: 'settingFormValidationSmoothScrollLabel',
      descriptionKey: 'settingFormValidationSmoothScrollDesc',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
