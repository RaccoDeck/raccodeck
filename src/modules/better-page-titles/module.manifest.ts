import type { ModuleManifest } from '../../core/feature-contract';
import { moduleContributors } from './module.contributors';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';

export const betterPageTitlesManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'navigation',
  iconKey: 'text-cursor',
  keywords: ["better-page-titles","navigation","categoryNavigation"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'better-page-titles',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  license: 'MIT',
  nameKey: 'featureBetterPageTitlesName',
  descriptionKey: 'featureBetterPageTitlesDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'auto',
  runtime: 'content',
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document', 'content-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  defaultEnabled: false,
  settings: [
  {
    key: 'includeRecordId',
    labelKey: 'settingIncludeRecordIdLabel',
    control: 'toggle',
    defaultValue: true,
  },
] as const,
};
