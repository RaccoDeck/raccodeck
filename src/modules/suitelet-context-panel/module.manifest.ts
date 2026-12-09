import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const suiteletContextPanelManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'route',
  keywords: ['suitelet', 'restlet', 'url', 'deployment', 'script'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: ["command-palette"],
  id: 'suitelet-context-panel',
  version: '0.2.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureSuiteletContextPanelName',
  descriptionKey: 'featureSuiteletContextPanelDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts-files',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'destructive',
  netSuiteApis: ['dom', 'url', 'page-context', 'N/search'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
