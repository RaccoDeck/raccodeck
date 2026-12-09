import type { ModuleManifest } from '../../core/feature-contract';
import { NETSUITE_MATCH_PATTERNS } from '../../core/netsuite/hosts';
import { moduleContributors } from './module.contributors';
import { moduleInspirations } from './module.inspirations';

export const savedSearchDraftEditorManifest: ModuleManifest = {
  id: 'saved-search-draft-editor', version: '0.1.0', author: 'RaccoDeck maintainers', license: 'MIT',
  contributors: moduleContributors, inspirations: moduleInspirations,
  nameKey: 'featureSavedSearchDraftEditorName', descriptionKey: 'featureSavedSearchDraftEditorDescription',
  categoryKey: 'categoryDevTools', groupKey: 'saved-searches', pack: 'fields',
  iconKey: 'edit', keywords: ['saved search', 'draft', 'field finder', 'columns', 'criteria'],
  experimental: true, recommended: false, surface: 'inline', type: 'auto', runtime: 'content',
  defaultEnabled: false, riskLevel: 'write', netSuiteApis: ['dom', 'page-context'],
  uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
  requiredUiCapabilities: ['content-document'], requiredFeatureIds: ['field-option-inspector'],
  browserSupport: { chromium: true, firefox: true, safari: false },
  cleanupRequired: true, matchPatterns: NETSUITE_MATCH_PATTERNS,
};
