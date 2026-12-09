import type { ModuleManifest } from '../../core/feature-contract';
import {
  getNetSuitePathMatchPatterns,
  NETSUITE_BUILD_PROFILE,
} from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const scriptNotesFormatterManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'braces',
  keywords: ["script-notes-formatter","scripts-files","categoryDevTools"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'script-notes-formatter',
  version: '0.3.0',
  author: 'RaccoDeck maintainers',
  contributors: moduleContributors,
  inspirations: moduleInspirations,
  license: 'MIT',
  nameKey: 'featureScriptNotesFormatterName',
  descriptionKey: 'featureScriptNotesFormatterDescription',
  categoryKey: 'categoryDevTools',
  pack: 'scripts-files',
  type: 'auto',
  runtime: 'content',
  uiIsolation: 'native-bridge',
  defaultEnabled: false,
  riskLevel: 'read',
  netSuiteApis: ['dom', 'url'],
  uiSupport: { classic: 'supported', redwood: 'limited', next: 'not-applicable' },
  requiredUiCapabilities: ['content-document'],
  browserSupport: {
    chromium: true,
    firefox: true,
    safari: false,
  },
  cleanupRequired: true,
  matchPatterns: [
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/script.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptrecord.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptdeployment.nl*'),
    ...getNetSuitePathMatchPatterns(NETSUITE_BUILD_PROFILE, '/app/common/scripting/scriptnotearchive.nl*'),
  ],
  settings: [
    {
      key: 'defaultView',
      labelKey: 'settingScriptNotesFormatterDefaultViewLabel',
      control: 'select',
      defaultValue: 'pretty',
      options: [
        { value: 'pretty', labelKey: 'settingScriptNotesFormatterDefaultViewPrettyLabel' },
        { value: 'raw', labelKey: 'settingScriptNotesFormatterDefaultViewRawLabel' },
      ],
    },
  ],
};
