import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const externalOrderLookupManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'route',
  keywords: ['shopify', 'amazon', 'ecommerce', 'order', 'external', 'lookup', 'celigo', 'integrator.io', 'ipaas', 'walmart'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'external-order-lookup',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureExternalOrderLookupName',
  descriptionKey: 'featureExternalOrderLookupDescription',
  categoryKey: 'categoryNavigation',
  pack: 'record-fields',
  surface: 'inline',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'record-fields-read'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'shopifyStoreDomain',
      labelKey: 'settingShopifyStoreDomainLabel',
      descriptionKey: 'settingShopifyStoreDomainDesc',
      control: 'text',
      defaultValue: '',
    },
    {
      key: 'autoDetectMarketplaces',
      labelKey: 'settingAutoDetectMarketplacesLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
