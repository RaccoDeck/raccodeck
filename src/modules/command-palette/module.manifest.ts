import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const commandPaletteManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'core-surfaces',
  iconKey: 'command',
  keywords: ['launcher', 'quick search', 'commands'],
  recommended: true,
  surface: 'launcher',
  requiredFeatureIds: [],
  id: 'command-palette',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureCommandPaletteName',
  descriptionKey: 'featureCommandPaletteDescription',
  categoryKey: 'categoryNavigation',
  pack: 'navigation',
  type: 'manual',
  runtime: 'content',
  defaultEnabled: false,
  riskLevel: 'export',
  netSuiteApis: ['dom', 'url'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'supported',
  },
  requiredUiCapabilities: ['host-document', 'content-document', 'route-lifecycle'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: NETSUITE_MATCH_PATTERNS,
  settings: [
    {
      key: 'keyboardShortcut',
      labelKey: 'settingCommandPaletteShortcutLabel',
      control: 'toggle',
      defaultValue: true,
    },
  ],
};
