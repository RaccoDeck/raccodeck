import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const fieldIdOverlayManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'record-viewing',
  iconKey: 'search',
  keywords: ['fields', 'ids', 'labels'],
  recommended: false,
  surface: 'launcher',
  uiIsolation: 'shadow',
  requiredFeatureIds: ["command-palette"],
  id: 'field-id-overlay',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureFieldIdOverlayName',
  descriptionKey: 'featureFieldIdOverlayDescription',
  categoryKey: 'categoryDevTools',
  pack: 'read-only-dev-tools',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom'],
  uiSupport: { classic: 'supported', redwood: 'supported', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'visibility',
      labelKey: 'featureFieldIdOverlaySettingVisibility',
      control: 'select',
      defaultValue: 'show_all',
      options: [
        { value: 'show_all', labelKey: 'featureFieldIdOverlaySettingVisibilityShowAll' },
        { value: 'shift_click_only', labelKey: 'featureFieldIdOverlaySettingVisibilityShiftClick' },
        { value: 'hide', labelKey: 'featureFieldIdOverlaySettingVisibilityHide' },
      ],
    },
    {
      key: 'copyFormat',
      labelKey: 'featureFieldIdOverlaySettingCopyFormat',
      control: 'select',
      defaultValue: 'field_id',
      options: [
        { value: 'field_id', labelKey: 'featureFieldIdOverlaySettingCopyFormatFieldId' },
        { value: 'suitescript_get', labelKey: 'featureFieldIdOverlaySettingCopyFormatSuiteScriptGet' },
        { value: 'suitescript_set', labelKey: 'featureFieldIdOverlaySettingCopyFormatSuiteScriptSet' },
      ],
    },
  ],
};
