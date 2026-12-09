import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const rolePermissionInspectorManifest: ModuleManifest = {
  id: "role-permission-inspector", version: '0.1.0', author: 'RaccoDeck Contributors', license: 'MIT',
  nameKey: "rolePermissionInspectorName", descriptionKey: "rolePermissionInspectorDescription", categoryKey: 'categoryDevTools',
  type: 'manual', runtime: 'content', defaultEnabled: false, riskLevel: 'read', uiIsolation: 'native-bridge',
  netSuiteApis: ['dom', 'url'], requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true, contributors: moduleContributors, inspirations: moduleInspirations, requiredFeatureIds: [],
  surface: 'launcher', groupKey: 'developer-tools', iconKey: 'shield', experimental: false,
};

