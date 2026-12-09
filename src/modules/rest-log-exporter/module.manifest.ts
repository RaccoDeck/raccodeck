import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const restLogExporterManifest: ModuleManifest = {
  experimental: true,
  groupKey: 'developer-tools',
  iconKey: 'table',
  keywords: ['rest', 'logs', 'api', 'export', 'json', 'csv', 'integration'],
  recommended: false,
  requiredFeatureIds: [],
  id: 'rest-log-exporter',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureRestLogExporterName',
  descriptionKey: 'featureRestLogExporterDescription',
  categoryKey: 'categoryDeveloper',
  pack: 'admin-developer',
  surface: 'inline',
  uiIsolation: 'shadow-with-native-bridge',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'export',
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
      key: 'autoFormatJsonPayloads',
      labelKey: 'settingRestAutoFormatLabel',
      descriptionKey: 'settingRestAutoFormatDesc',
      control: 'toggle',
      defaultValue: true,
    },
    {
      key: 'defaultStatusFilter',
      labelKey: 'settingRestDefaultStatusLabel',
      control: 'select',
      defaultValue: 'all',
      options: [
        { labelKey: 'settingRestStatusAll', value: 'all' },
        { labelKey: 'settingRestStatusErrors', value: 'errors' },
        { labelKey: 'settingRestStatusSuccess', value: 'success' },
      ],
    },
  ],
};
