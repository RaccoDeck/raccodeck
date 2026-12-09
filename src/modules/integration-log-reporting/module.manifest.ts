import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';

export const integrationLogReportingManifest: ModuleManifest = {
  id: 'integration-log-reporting', version: '0.2.0', author: 'RaccoDeck maintainers', license: 'MIT',
  contributors: moduleContributors,
  nameKey: 'featureIntegrationLogReportingName', descriptionKey: 'featureIntegrationLogReportingDescription', categoryKey: 'categoryDeveloper',
  groupKey: 'developer-tools', iconKey: 'table', keywords: ['integration', 'web services', 'soap', 'rest', 'restlet', 'mcp', 'logs', 'reporting'],
  pack: 'admin-developer', surface: 'launcher', type: 'manual', runtime: 'content', defaultEnabled: false, riskLevel: 'export',
  netSuiteApis: ['dom', 'url'], uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document', 'overlay-host', 'route-lifecycle'], browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true, uiIsolation: 'shadow', matchPatterns: NETSUITE_MATCH_PATTERNS, requiredFeatureIds: ['command-palette'], experimental: true,
};
