import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';
import type { ModuleManifest } from '../../core/feature-contract';

export const nativeCodeEditorManifest: ModuleManifest = {
  experimental: false,
  groupKey: 'developer-tools',
  iconKey: 'code',
  keywords: ["native-code-editor","categoryScriptsFiles"],
  recommended: false,
  surface: 'inline',
  requiredFeatureIds: [],
  id: 'native-code-editor',
  version: '0.1.0',
  author: 'RaccoDeck maintainers',
  license: 'MIT',
  nameKey: 'featureName_nativeCodeEditor',
  descriptionKey: 'featureNativeCodeEditorDescription',
  categoryKey: 'categoryScriptsFiles',
  type: 'manual',
  runtime: 'content',
  contentLifecycle: true,
  defaultEnabled: false,
  riskLevel: 'read',
  uiIsolation: 'native-bridge',
  nativeImportantBudget: 3,
  nativeImportantJustification: 'Overrides font metrics on the synchronized code overlay to match the underlying textarea.',
  netSuiteApis: ['dom'],
  uiSupport: {
    classic: 'supported',
    redwood: 'supported',
    next: 'needs-uat',
  },
  requiredUiCapabilities: ['content-document', 'route-lifecycle'],
  browserSupport: { chromium: true, firefox: true, safari: true },
  cleanupRequired: true,
  contributors: moduleContributors,
  inspirations: moduleInspirations,
};
