import type { ModuleManifest } from '../../platform/contracts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const setPreferencesFinderManifest: ModuleManifest = {
  id: "set-preferences-finder", version: '0.1.0', author: 'RaccoDeck Contributors', license: 'MIT',
  nameKey: "setPreferencesFinderName", descriptionKey: "setPreferencesFinderDescription", categoryKey: 'categoryUi',
  type: 'auto', runtime: 'content', defaultEnabled: false, riskLevel: 'read', uiIsolation: 'native-bridge',
  netSuiteApis: ['dom'], requiredUiCapabilities: ['content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  cleanupRequired: true, contributors: moduleContributors, inspirations: moduleInspirations, requiredFeatureIds: [],
  surface: 'inline', groupKey: 'qol', iconKey: 'search', experimental: true,
};

