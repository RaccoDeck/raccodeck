import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const recursiveBomTreeManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'record-viewing',
  iconKey: 'list-tree',
  keywords: ['bom', 'bill of materials', 'assembly', 'components', 'tree', 'stock'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'recursive-bom-tree',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRecursiveBomTreeName',
  descriptionKey: 'featureRecursiveBomTreeDescription',
  categoryKey: 'categoryRecordViewing',
  pack: 'record-fields',
  surface: 'inline',
  uiIsolation: 'shadow-with-native-bridge',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'host-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'maxExplosionDepth',
      labelKey: 'settingBomMaxDepthLabel',
      descriptionKey: 'settingBomMaxDepthDesc',
      control: 'number',
      defaultValue: 10,
    },
    {
      key: 'showStockAvailability',
      labelKey: 'settingBomShowStockLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
