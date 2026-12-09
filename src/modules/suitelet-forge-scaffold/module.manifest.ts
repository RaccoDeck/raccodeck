import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const suiteletForgeScaffoldManifest: ModuleManifest = {
  experimental: false,
  keywords: ['suitelet', 'forge', 'scaffold', 'serverwidget', 'form', 'api', 'wizard'],
  recommended: true,
  requiredFeatureIds: ["command-palette"],
  id: 'suitelet-forge-scaffold',
  version: '1.0.0',
  author: 'RaccoDeck Maintainers',
  license: 'MIT',
  nameKey: 'featureSuiteletForgeScaffoldName',
  descriptionKey: 'featureSuiteletForgeScaffoldDescription',
  categoryKey: 'categoryDeveloper',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: true,
  riskLevel: 'read',
  netSuiteApis: [],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: [],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: false,
  groupKey: 'developer-tools',
  surface: 'launcher',
  iconKey: 'code',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
