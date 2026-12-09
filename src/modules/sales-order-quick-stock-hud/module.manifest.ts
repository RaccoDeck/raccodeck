import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';

export const salesOrderQuickStockHudManifest: ModuleManifest = {
  id: 'sales-order-quick-stock-hud',
  version: '0.1.0',
  author: 'RaccoDeck Contributors',
  license: 'MIT',
  nameKey: 'salesOrderQuickStockHudName',
  descriptionKey: 'salesOrderQuickStockHudDescription',
  categoryKey: 'categorySales',
  type: 'auto',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'read',
  uiIsolation: 'shadow',
  netSuiteApis: ['dom', 'url', 'page-context', 'N/runtime', 'N/query'],
  requiredUiCapabilities: ['content-document', 'record-sublists-read', 'route-lifecycle', 'overlay-host'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true,
  contributors: moduleContributors,
  requiredFeatureIds: [],
  surface: 'inline',
  groupKey: 'record-editing',
  iconKey: 'package',
  experimental: true,
};
