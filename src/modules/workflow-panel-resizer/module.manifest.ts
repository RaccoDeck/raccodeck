import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const workflowPanelResizerManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'qol',
  iconKey: 'layout',
  keywords: ['workflow', 'resize', 'pane', 'panel'],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'workflow-panel-resizer',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureWorkflowPanelResizerName',
  descriptionKey: 'featureWorkflowPanelResizerDescription',
  categoryKey: 'categoryUi',
  pack: 'admin',
  type: 'auto',
  runtime: 'content',
  frameSupport: 'all',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/workflow/*'),
  settings: [
    {
      key: 'minWidth',
      labelKey: 'settingWorkflowPanelResizerMinWidthLabel',
      control: 'number',
      defaultValue: 240,
    },
  ],
};
