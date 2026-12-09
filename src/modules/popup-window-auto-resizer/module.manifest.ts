import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const popupWindowAutoResizerManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  keywords: ["popup-window-auto-resizer","tampermonkey-safe-ui","categoryNavigation"],
  recommended: false,
  requiredFeatureIds: [],
  id: 'popup-window-auto-resizer',
  version: '1.0.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featurePopupWindowAutoResizerName',
  descriptionKey: 'featurePopupWindowAutoResizerDescription',
  categoryKey: 'categoryNavigation',
  pack: 'tampermonkey-safe-ui',
  type: 'auto',
  runtime: 'content',
  frameSupport: 'top',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: false,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  surface: 'inline',
  iconKey: 'panel-open',
};
