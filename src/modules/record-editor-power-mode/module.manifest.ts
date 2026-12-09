import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';

export const recordEditorPowerModeManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'record-editing',
  iconKey: 'wrench',
  keywords: ['record editor', 'edit', 'write', 'field'],
  recommended: false,
  requiredFeatureIds: ["command-palette"],
  id: 'record-editor-power-mode',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureRecordEditorPowerModeName',
  descriptionKey: 'featureRecordEditorPowerModeDescription',
  categoryKey: 'categoryRecord',
  pack: 'record',
  type: 'manual',
  runtime: 'content',
  // The editor is rendered exclusively inside the Command Center ShadowRoot;
  // it does not style or mutate a NetSuite-owned surface.
  uiIsolation: 'shadow',
  riskLevel: 'write',
  defaultEnabled: false,
  netSuiteApis: ['dom', 'nlapi', 'N/currentRecord', 'N/record'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  surface: 'launcher',
};
