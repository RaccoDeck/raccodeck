import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const SESSION_HEALTH_DIAGNOSTICS_ID = 'session-health-diagnostics';

export const sessionHealthDiagnosticsManifest: ModuleManifest = {
  experimental: false,
  groupKey: "navigation",
  iconKey: "command",
  keywords: ["navigation","categoryNavigation"],
  recommended: false,
  surface: "launcher",
  requiredFeatureIds: ["command-palette"],
  id: SESSION_HEALTH_DIAGNOSTICS_ID,
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureSessionHealthDiagnosticsName',
  descriptionKey: 'featureSessionHealthDiagnosticsDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'session',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['content-document', 'host-document'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: false,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
};
