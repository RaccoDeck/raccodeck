import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const scriptPerformanceAnalyserManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'activity',
  keywords: ['performance', 'speed', 'navigation-timing', 'timing', 'scripts', 'long-tasks', 'longtask', 'ui-blocking'],
  recommended: true,
  requiredFeatureIds: [],
  id: 'script-performance-analyser',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureScriptPerformanceAnalyserName',
  descriptionKey: 'featureScriptPerformanceAnalyserDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  surface: 'inline',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'needs-uat',
    redwood: 'needs-uat',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'slowPageThresholdMs',
      labelKey: 'settingPerfSlowThresholdLabel',
      descriptionKey: 'settingPerfSlowThresholdDesc',
      control: 'number',
      defaultValue: 3000,
    },
    {
      key: 'showBadgeInHeader',
      labelKey: 'settingPerfShowBadgeLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
