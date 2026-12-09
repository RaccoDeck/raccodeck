import inlineUiQolGuide from '../../docs/guides/inline-ui-qol.md?raw';
import navigationPlatformRoleGuide from '../../docs/guides/navigation-platform-role.md?raw';
import recordFieldsGuide from '../../docs/guides/record-fields.md?raw';
import scriptsAdminFilesGuide from '../../docs/guides/scripts-admin-files.md?raw';
import searchExportSuiteqlGuide from '../../docs/guides/search-export-suiteql.md?raw';
import type { FeatureGroupKey, RegisteredFeatureDefinition } from './feature-contract';

export interface DomainGuide {
  groupKeys: readonly FeatureGroupKey[];
  id: string;
  markdown: string;
  screenshotFocus: string;
  summary: string;
  title: string;
}

export const domainGuides: readonly DomainGuide[] = [
  {
    groupKeys: ['record-editing', 'record-viewing'],
    id: 'record-editing',
    markdown: recordFieldsGuide,
    screenshotFocus: 'For a problem report, capture only the relevant control and remove record IDs and business values.',
    summary: 'Record inspector, fields, sublists, page diagnostics, JSON, workflows, bundle/SuiteApp inventory.',
    title: 'Record Editing',
  },
  {
    groupKeys: ['saved-searches'],
    id: 'search-export-suiteql',
    markdown: searchExportSuiteqlGuide,
    screenshotFocus: 'For a problem report, use synthetic examples or a redacted capture of the relevant panel.',
    summary: 'Saved searches, visible tables, SuiteQL, formulas, datasets/workbooks/reports, CSV import status.',
    title: 'Search, Export & SuiteQL',
  },
  {
    groupKeys: ['developer-tools', 'file-cabinet'],
    id: 'scripts-admin-files',
    markdown: scriptsAdminFilesGuide,
    screenshotFocus: 'Before sharing a screenshot, remove confidential source, account details and log values.',
    summary: 'Script pages, execution logs, File Cabinet helpers, templates, deployments, and admin/export tools.',
    title: 'Scripts, Admin & File Cabinet',
  },
  {
    groupKeys: ['qol', 'ui-enhancements'],
    id: 'inline-ui-qol',
    markdown: inlineUiQolGuide,
    screenshotFocus: 'A redacted before/after screenshot can help explain a layout or cleanup problem.',
    summary: 'Resizers, sticky controls, toolbar detacher, fixed headers, title helpers, and safe UI quality-of-life modules.',
    title: 'Inline UI / QoL',
  },
  {
    groupKeys: ['core-surfaces', 'navigation', 'experimental'],
    id: 'navigation-platform-role',
    markdown: navigationPlatformRoleGuide,
    screenshotFocus: 'Capture only the relevant navigation control; remove account information and session values.',
    summary: 'Command Center, popup/options, context menu, quick search, recent pages, session recovery, role/account modules.',
    title: 'Navigation, Platform & Role',
  },
];

export function getDomainGuidesForFeature(feature: Pick<RegisteredFeatureDefinition, 'groupKey'>): readonly DomainGuide[] {
  return domainGuides.filter((guide) => guide.groupKeys.includes(feature.groupKey));
}
