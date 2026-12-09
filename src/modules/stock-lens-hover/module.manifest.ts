import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const stockLensHoverManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'search',
  keywords: ['stock', 'inventory', 'location', 'available', 'committed', 'hover'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'stock-lens-hover',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureStockLensHoverName',
  descriptionKey: 'featureStockLensHoverDescription',
  categoryKey: 'categoryNavigation',
  pack: 'record-fields',
  surface: 'inline',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  uiIsolation: 'shadow-with-native-bridge',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url', 'page-context', 'N/runtime', 'N/query'],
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
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'triggerMode',
      labelKey: 'settingStockTriggerModeLabel',
      control: 'select',
      defaultValue: 'hover',
      options: [
        { labelKey: 'settingStockTriggerHover', value: 'hover' },
        { labelKey: 'settingStockTriggerClick', value: 'click' },
      ],
    },
    {
      key: 'showLocationBreakdown',
      labelKey: 'settingStockShowLocationsLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
