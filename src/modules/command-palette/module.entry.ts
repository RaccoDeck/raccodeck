import { contentFeatureRegistry } from '../../core/content-feature-registry';
import { getUrlOrigin as getOrigin } from '../../core/utils/url';
import type {
  FeatureContext,
  FeatureEntry,
  FeaturePanelHelpers,
  RegisteredFeatureDefinition,
} from '../../core/feature-contract';
import { launchFeature } from '../../core/content-orchestrator';
import { createDataTable } from '../../core/ui-kit/data-table';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { subscribeToLocale, t, translatePlural } from '../../ui/i18n';
import {
  getContextualQuickActions,
  getSearchAllCommandsAction,
  type QuickActionDefinition,
} from '../../core/quick-actions';
import { openUatCompanion } from '../../core/ui-kit/uat-companion';
import { canOfferRecordEditAndSave, getNetSuiteRecordActionContext, getRecordIdFromUrl } from '../../core/netsuite/record-context';
import { NEXT_DENSITY_COMMAND_ID, resolveNextDensityTarget } from '../../core/netsuite/next-density-target';
import { createNextCompactDensityControl } from '../../core/ui-kit/next-compact-density-control';
import { toggleNextCompactDensity } from '../../core/next-compact-density-toggle';

export interface CommandPaletteDescriptor {
  description: string;
  group: 'open' | 'copy' | 'navigate' | 'current-page';
  id: string;
  keywords: string[];
  shortcut?: string;
  title: string;
}

interface CommandPaletteCommand extends CommandPaletteDescriptor {
  run: () => Promise<void> | void;
  densityContext?: FeatureContext;
}

interface PaletteHelpers extends FeaturePanelHelpers {
  addRenderCleanup: (cleanup: () => void) => void;
  clearRenderResources: () => void;
  bindLocale: (node: HTMLElement, refresh: () => void) => void;
  setLocaleStatus: (read: () => Parameters<FeaturePanelHelpers['setStatus']>[0]) => void;
  commandLabel: (id: string, field: 'title' | 'description', fallback: string) => string;
  quickActionLabel: (id: string, field: 'label' | 'description', fallback: string) => string;
}

function paletteText<T extends HTMLElement>(node: T, key: string, fallback: string, helpers: PaletteHelpers): T {
  helpers.bindLocale(node, () => { node.textContent = t(key, fallback); });
  return node;
}

function paletteStatus(key: string, fallback: string, title: string): string {
  return t(key, fallback).replace('{title}', () => title);
}

function paletteGroupLabel(group: CommandPaletteDescriptor['group']): string {
  const labels = {
    copy: ['commandPaletteGroupCopy', 'Copy'],
    'current-page': ['commandPaletteGroupCurrentPage', 'Current page'],
    navigate: ['commandPaletteGroupNavigate', 'Navigate'],
    open: ['commandPaletteGroupOpen', 'Open'],
  } as const;
  const [key, fallback] = labels[group];
  return t(key, fallback);
}

const LEGACY_FEATURE_ID_BY_COMMAND_ID: Readonly<Record<string, string>> = {
  'open-field-id-overlay': 'field-id-overlay',
  'open-field-highlighter': 'field-highlighter',
  'open-field-option-inspector': 'field-option-inspector',
  'open-multiselect-toolkit': 'multiselect-resizer',
  'open-record-inspector': 'record-inspector',
  'open-record-editor-power-mode': 'record-editor-power-mode',
  'open-customization-dependency-map': 'customization-dependency-map',
  'open-record-exporter': 'record-exporter',
  'open-record-script-workflow-viewer': 'record-script-workflow-viewer',
  'open-form-field-documentation-generator': 'form-field-documentation-generator',
  'open-role-permission-exporter': 'role-permission-exporter',
  'open-workflow-documentation-generator': 'workflow-documentation-generator',
  'open-script-deployment-summary': 'script-deployment-summary',
  'open-script-log-exporter': 'script-log-exporter',
  'open-script-deployment-url-helper': 'script-deployment-url-helper',
  'open-script-workspace-helper': 'script-workspace-helper',
  'open-code-field-viewer': 'code-field-viewer',
  'open-suitelet-context-panel': 'suitelet-context-panel',
  'open-script-id-auditor': 'script-id-auditor',
  'open-bundle-suiteapp-inventory': 'bundle-suiteapp-inventory',
  'open-dataset-workbook-report-exporter': 'dataset-workbook-report-exporter',
  'open-visible-table-exporter': 'visible-table-exporter',
  'open-sublist-workbench': 'sublist-workbench',
  'open-csv-import-status-exporter': 'csv-import-status-exporter',
  'open-file-cabinet-navigator': 'file-cabinet-navigator',
  'open-suitescript-visible-file-search': 'suitescript-visible-file-search',
  'open-formula-helper-documenter': 'formula-helper-documenter',
  'open-workflow-field-finder': 'workflow-field-finder',
  'open-advanced-pdf-template-documenter': 'advanced-pdf-template-documenter',
  'open-email-template-documenter': 'email-template-documenter',
  'open-mass-update-documenter': 'mass-update-documenter',
  'open-related-records-tree-lite': 'related-records-tree-lite',
  'open-required-field-checklist': 'required-field-checklist',
  'open-system-notes-exporter': 'system-notes-exporter',
  'open-page-diagnostics': 'page-diagnostics',
  'open-environment-context-banner': 'environment-context-banner',
  'open-field-sublist-metadata': 'field-sublist-metadata',
  'open-advanced-field-help-panel': 'advanced-field-help-panel',
  'open-page-local-index': 'page-local-index',
  'open-page-snapshot-exporter': 'page-snapshot-exporter',
  'open-suiteql-scratchpad': 'suiteql-scratchpad-readonly',
  'open-script-analyzer': 'script-analyzer-lite',
  'open-suitescript-converter': 'suitescript-converter',
  'open-suitescript-module-navigator': 'suitescript-module-navigator',
  'open-json-field-inspector': 'json-field-inspector',
  'open-form-switcher-readonly': 'form-switcher-readonly',
  'open-recent-pages': 'recent-netsuite-pages',
  'open-quick-search-palette': 'quick-search-palette',
  'open-global-shortcuts-manager': 'global-shortcuts-manager',
  'open-url-context-tools': 'url-context-tools',
  'open-split-view-shell': 'split-view-shell',
  'open-snippet-library': 'snippet-library',
  'open-feature-credits-center': 'feature-credits-center',
  'open-compatibility-matrix': 'compatibility-matrix',
  'open-saved-search-exporter': 'saved-search-exporter',
  'open-search-result-column-inspector': 'search-result-column-inspector',
  'open-search-result-exporter': 'search-result-exporter',
  'open-recursive-bom-tree': 'recursive-bom-tree',
  'open-rest-log-exporter': 'rest-log-exporter',
  'open-script-performance-analyser': 'script-performance-analyser',
  'open-external-order-lookup': 'external-order-lookup',
  'open-advanced-pdf-formatter-diff': 'advanced-pdf-formatter-diff',
  'open-fixed-sublist-columns': 'fixed-sublist-columns',
  'open-csv-template-generator': 'csv-template-generator',
  'open-stock-lens-hover': 'stock-lens-hover',
  'open-excel-export-styler': 'excel-export-styler',
  'open-transaction-journey-map': 'transaction-journey-map',
};

const LEGACY_COMMAND_ID_BY_FEATURE_ID = new Map(
  Object.entries(LEGACY_FEATURE_ID_BY_COMMAND_ID)
    .map(([commandId, featureId]) => [featureId, commandId] as const),
);

function getFeatureCommandId(featureId: string): string {
  return LEGACY_COMMAND_ID_BY_FEATURE_ID.get(featureId) ?? `open-${featureId}`;
}

const FEATURE_ID_BY_COMMAND_ID = new Map<string, string>([
  ...Object.entries(LEGACY_FEATURE_ID_BY_COMMAND_ID),
  ...contentFeatureRegistry
    .filter((feature) => feature.surface === 'launcher')
    .map((feature) => [getFeatureCommandId(feature.id), feature.id] as const),
]);

export function getCommandFeatureId(commandId: string): string | undefined {
  return FEATURE_ID_BY_COMMAND_ID.get(commandId);
}

export interface CommandShortcutRow {
  description: string;
  group: CommandPaletteDescriptor['group'];
  id: string;
  shortcut: string;
  title: string;
}

function getRecordId(urlLike: string): string | undefined {
  return getRecordIdFromUrl(urlLike);
}

function getOwnerDocument(root: ParentNode): Document {
  return root.nodeType === 9 ? root as Document : (root as Node).ownerDocument ?? document;
}

function commonNavigationCommands(context: NetSuiteUrlContext): CommandPaletteDescriptor[] {
  const origin = getOrigin(context.url);
  return [
    {
      id: 'open-saved-search-list',
      title: 'Open saved searches',
      description: `${origin}/app/common/search/savedsearchlist.nl`,
      group: 'navigate',
      keywords: ['saved', 'search', 'list'],
    },
    {
      id: 'open-script-list',
      title: 'Open scripts',
      description: `${origin}/app/common/scripting/scriptlist.nl`,
      group: 'navigate',
      keywords: ['script', 'deployment', 'suitelet', 'mapreduce'],
    },
    {
      id: 'open-role-list',
      title: 'Open roles',
      description: `${origin}/app/setup/rolelist.nl`,
      group: 'navigate',
      keywords: ['role', 'permission', 'security'],
    },
  ];
}

function createRegistryFeatureDescriptor(
  feature: RegisteredFeatureDefinition,
): CommandPaletteDescriptor {
  return {
    description: t(
      feature.descriptionKey,
      `Open ${t(feature.nameKey, feature.id)} in the Command Center.`,
    ),
    group: 'open',
    id: getFeatureCommandId(feature.id),
    keywords: Array.from(new Set([
      feature.id,
      feature.groupKey,
      feature.riskLevel,
      ...feature.keywords,
    ])),
    title: t(feature.nameKey, feature.id),
  };
}

function completeLauncherDescriptors(
  descriptors: CommandPaletteDescriptor[],
): CommandPaletteDescriptor[] {
  const knownCommandIds = new Set(descriptors.map((descriptor) => descriptor.id));
  for (const feature of contentFeatureRegistry) {
    if (feature.surface !== 'launcher') continue;
    const commandId = getFeatureCommandId(feature.id);
    if (knownCommandIds.has(commandId)) continue;
    descriptors.push(createRegistryFeatureDescriptor(feature));
    knownCommandIds.add(commandId);
  }
  return descriptors;
}

export function getCommandPaletteDescriptors(
  url: string,
  root: ParentNode = document,
  densityHost?: Document,
): CommandPaletteDescriptor[] {
  const context = getNetSuiteUrlContext(url, root);
  const contentDocument = getOwnerDocument(root);
  const recordId = getRecordId(url)
    ?? (root && 'querySelector' in root ? (root as ParentNode).querySelector<HTMLIFrameElement>('iframe#classicIframe')?.src ? getRecordIdFromUrl((root as ParentNode).querySelector<HTMLIFrameElement>('iframe#classicIframe')!.src) : undefined : undefined);
  const descriptors: CommandPaletteDescriptor[] = [
    {
      id: 'open-command-palette',
      title: 'Open Command Center',
      description: t('featureCommandPaletteDescription', 'Open the RaccoDeck command launcher.'),
      group: 'open',
      keywords: ['command', 'palette', 'launcher', 'shortcut'],
      shortcut: 'Ctrl/Cmd+Shift+K',
    },
    {
      id: 'open-power-toys-shortcuts',
      title: 'Show RaccoDeck Shortcuts',
      description: t('commandPaletteShortcutsDescription', 'Review commands and active keyboard shortcuts generated from the command registry.'),
      group: 'open',
      keywords: ['shortcut', 'keyboard', 'help', 'commands'],
    },
    {
      id: 'open-uat-companion',
      title: 'Open In-Page UAT Companion',
      description: t('commandPaletteUatCompanionDescription', 'Interactive acceptance testing checklist partitioned by UI style (Classic, Redwood, Next).'),
      group: 'open',
      keywords: ['uat', 'test', 'companion', 'qa', 'checklist', 'dummy', 'dummies'],
    },
    {
      id: 'open-field-id-overlay',
      title: 'Open Field ID Overlay',
      description: 'Show and search visible NetSuite field IDs.',
      group: 'open',
      keywords: ['field', 'id', 'overlay'],
    },
    {
      id: 'open-field-highlighter',
      title: 'Open Field Highlighter',
      description: 'Highlight visible fields by ID, label, or visible value.',
      group: 'open',
      keywords: ['field', 'highlight', 'finder', 'label', 'value'],
    },
    {
      id: 'open-field-option-inspector',
      title: 'Open Field Option Inspector',
      description: 'Inspect visible select and NetSuite multiselect options.',
      group: 'open',
      keywords: ['field', 'options', 'select', 'multiselect', 'dropdown'],
    },
    {
      id: 'open-multiselect-toolkit',
      title: 'Open Multiselect Toolkit',
      description: 'Summarize visible NetSuite multiselect option and selected counts.',
      group: 'open',
      keywords: ['field', 'options', 'select', 'multiselect', 'count', 'hierarchy'],
    },
    {
      id: 'open-record-inspector',
      title: 'Open Record Inspector',
      description: 'Inspect visible body fields and sublists.',
      group: 'open',
      keywords: ['record', 'inspector', 'fields', 'sublists'],
    },
    {
      id: 'open-record-editor-power-mode',
      title: t('quickActionRecordEditorTitle', 'Open Record Editor'),
      description: t('quickActionRecordEditorDescription', 'Edit one validated field or sublist cell after an explicit action.'),
      group: 'open',
      keywords: ['record', 'editor', 'write', 'edit'],
    },
    {
      id: 'open-customization-dependency-map',
      title: 'Open Customization Dependency Map',
      description: 'Classify visible customization links and copy JSON or Mermaid.',
      group: 'open',
      keywords: ['customization', 'dependency', 'scripted', 'records', 'mermaid'],
    },
    {
      id: 'open-record-exporter',
      title: 'Open Record Exporter',
      description: 'Export visible record fields and sublists as JSON or CSV.',
      group: 'open',
      keywords: ['record', 'export', 'json', 'csv', 'fields'],
    },
    {
      id: 'open-record-script-workflow-viewer',
      title: 'Open Scripted Records',
      description: 'Show scripts and workflows related to the current record type.',
      group: 'open',
      keywords: ['record', 'scripted', 'scripts', 'workflows', 'deployments'],
    },
    {
      id: 'open-form-field-documentation-generator',
      title: 'Open Form Documentation',
      description: 'Generate Markdown documentation for visible fields and sublists.',
      group: 'open',
      keywords: ['form', 'field', 'documentation', 'markdown'],
    },
    {
      id: 'open-role-permission-exporter',
      title: 'Open Role Permission Exporter',
      description: 'Export visible role permission tables as Markdown.',
      group: 'open',
      keywords: ['role', 'permission', 'security', 'export'],
    },
    {
      id: 'open-workflow-documentation-generator',
      title: 'Open Workflow Documentation',
      description: 'Generate a visible workflow documentation sketch.',
      group: 'open',
      keywords: ['workflow', 'state', 'action', 'mermaid'],
    },
    {
      id: 'open-script-deployment-summary',
      title: 'Open Script Deployment Summary',
      description: 'Summarize visible script and deployment fields.',
      group: 'open',
      keywords: ['script', 'deployment', 'parameter', 'audience'],
    },
    {
      id: 'open-script-log-exporter',
      title: 'Open Script Log Exporter',
      description: 'Export visible script/log tables as JSON, CSV, or Markdown.',
      group: 'open',
      keywords: ['script', 'log', 'execution', 'notes', 'export', 'csv'],
    },
    {
      id: 'open-script-deployment-url-helper',
      title: 'Open Script Deployment URL Helper',
      description: 'Inspect visible Suitelet/RESTlet deployment URLs without executing them.',
      group: 'open',
      keywords: ['script', 'deployment', 'url', 'suitelet', 'restlet'],
    },
    {
      id: 'open-script-workspace-helper',
      title: 'Open Script Workspace Helper',
      description: 'Summarize visible script, deployment, and File Cabinet workspace context.',
      group: 'open',
      keywords: ['script', 'workspace', 'file cabinet', 'deployment', 'source'],
    },
    {
      id: 'open-code-field-viewer',
      title: 'Open Code Field Viewer',
      description: 'Preview visible JSON, XML, CSV, SQL, SuiteScript, and template blocks.',
      group: 'open',
      keywords: ['code', 'json', 'xml', 'csv', 'sql', 'suitescript', 'freemarker'],
    },
    {
      id: 'open-suitelet-context-panel',
      title: 'Open Suitelet Context Panel',
      description: 'Inspect visible Suitelet and RESTlet URL context without opening generated links.',
      group: 'open',
      keywords: ['suitelet', 'restlet', 'script', 'deployment', 'url', 'context'],
    },
    {
      id: 'open-script-id-auditor',
      title: 'Open Script ID Auditor',
      description: 'Find visible NetSuite script and customization IDs on this page.',
      group: 'open',
      keywords: ['script', 'id', 'customscript', 'customdeploy', 'custbody', 'custrecord'],
    },
    {
      id: 'open-bundle-suiteapp-inventory',
      title: 'Open Bundle/SuiteApp Inventory',
      description: 'Export visible bundle and SuiteApp inventory tables.',
      group: 'open',
      keywords: ['bundle', 'suiteapp', 'inventory', 'version'],
    },
    {
      id: 'open-dataset-workbook-report-exporter',
      title: 'Open Dataset/Workbook/Report Exporter',
      description: 'Export visible SuiteAnalytics and report tables as Markdown.',
      group: 'open',
      keywords: ['dataset', 'workbook', 'report', 'export', 'analytics'],
    },
    {
      id: 'open-visible-table-exporter',
      title: 'Open Visible Table Exporter',
      description: 'Export visible NetSuite tables as JSON, CSV, or Markdown.',
      group: 'open',
      keywords: ['table', 'sublist', 'list', 'export', 'csv', 'markdown'],
    },
    {
      id: 'open-sublist-workbench',
      title: 'Open Sublist Workbench',
      description: t('featureSublistWorkbenchDescription', 'Summarize visible sublist rows, columns, and line-numbered previews.'),
      group: 'open',
      keywords: ['table', 'sublist', 'line', 'rows', 'columns'],
    },
    {
      id: 'open-csv-import-status-exporter',
      title: 'Open CSV Import Status Exporter',
      description: 'Export visible CSV import status and result tables.',
      group: 'open',
      keywords: ['csv', 'import', 'status', 'result', 'error'],
    },
    {
      id: 'open-file-cabinet-navigator',
      title: 'Open File Cabinet Navigator',
      description: 'List visible File Cabinet file, folder, and media links.',
      group: 'open',
      keywords: ['file', 'cabinet', 'media', 'folder'],
    },
    {
      id: 'open-suitescript-visible-file-search',
      title: 'Open SuiteScript Visible File Search',
      description: 'Search visible SuiteScript source blocks on the current page.',
      group: 'open',
      keywords: ['script', 'file', 'search', 'dependency'],
    },
    {
      id: 'open-formula-helper-documenter',
      title: 'Open Formula Helper Documenter',
      description: 'Document visible NetSuite formula fields and expressions.',
      group: 'open',
      keywords: ['formula', 'saved search', 'case when', 'field'],
    },
    {
      id: 'open-workflow-field-finder',
      title: 'Open Workflow Field Finder',
      description: 'Search visible workflow fields, states, actions, and transitions.',
      group: 'open',
      keywords: ['workflow', 'field', 'state', 'action', 'transition'],
    },
    {
      id: 'open-advanced-pdf-template-documenter',
      title: 'Open Advanced PDF RaccoDeck',
      description: 'Document visible PDF/FreeMarker template variables and directives.',
      group: 'open',
      keywords: ['pdf', 'template', 'freemarker', 'advanced'],
    },
    {
      id: 'open-email-template-documenter',
      title: 'Open Email Template Documenter',
      description: 'Document visible email template variables, directives, and merge fields.',
      group: 'open',
      keywords: ['email', 'template', 'freemarker', 'merge', 'subject'],
    },
    {
      id: 'open-mass-update-documenter',
      title: 'Open Mass Update Documenter',
      description: 'Document visible mass update fields and tables without running updates.',
      group: 'open',
      keywords: ['mass', 'update', 'bulk', 'criteria', 'fields'],
    },
    {
      id: 'open-related-records-tree-lite',
      title: 'Open Related Records Tree Lite',
      description: 'List related NetSuite links found on the visible page.',
      group: 'open',
      keywords: ['related', 'records', 'transaction', 'tree'],
    },
    {
      id: 'open-required-field-checklist',
      title: 'Open Required Field Checklist',
      description: 'List visible required fields and identify empty values.',
      group: 'open',
      keywords: ['required', 'mandatory', 'fields', 'empty', 'checklist'],
    },
    {
      id: 'open-system-notes-exporter',
      title: 'Open System Notes Exporter',
      description: 'Export visible System Notes, User Notes, and audit-like tables.',
      group: 'open',
      keywords: ['system notes', 'notes', 'audit', 'history', 'export'],
    },
    {
      id: 'open-page-diagnostics',
      title: 'Open Page Diagnostics',
      description: 'Show detected account, environment, UI mode, and page type.',
      group: 'open',
      keywords: ['diagnostics', 'mode', 'redwood', 'classic'],
    },
    {
      id: 'open-environment-context-banner',
      title: 'Open Environment Context',
      description: 'Review safe account, environment, page-state, and role context.',
      group: 'open',
      keywords: ['environment', 'account', 'role', 'login', 'notice', 'permission'],
    },
    {
      id: 'open-field-sublist-metadata',
      title: 'Open Field/Sublist Metadata',
      description: 'View field and sublist metadata for the current page.',
      group: 'open',
      keywords: ['metadata', 'field', 'sublist', 'columns'],
    },
    {
      id: 'open-advanced-field-help-panel',
      title: 'Open Advanced Field Help',
      description: 'Index visible fields and native field help markers.',
      group: 'open',
      keywords: ['field', 'help', 'metadata', 'label'],
    },
    {
      id: 'open-page-local-index',
      title: 'Open Page Local Index',
      description: 'Index visible fields, buttons, tabs, links, and sublists.',
      group: 'open',
      keywords: ['page', 'index', 'fields', 'buttons', 'tabs', 'links'],
    },
    {
      id: 'open-page-snapshot-exporter',
      title: 'Open Page Snapshot Exporter',
      description: 'Copy a Markdown or JSON snapshot of the visible NetSuite page.',
      group: 'open',
      keywords: ['page', 'snapshot', 'export', 'markdown', 'documentation'],
    },
    {
      id: 'open-suiteql-scratchpad',
      title: 'Open SuiteQL Scratchpad',
      description: 'Run read-only SELECT/WITH SuiteQL statements.',
      group: 'open',
      keywords: ['N/query', 'query', 'select'],
    },
    {
      id: 'open-script-analyzer',
      title: 'Open Script Analyzer Lite',
      description: 'Analyze pasted or visible SuiteScript locally.',
      group: 'open',
      keywords: ['script', 'analyzer', 'suitescript'],
    },
    {
      id: 'open-suitescript-converter',
      title: 'Open SuiteScript Converter',
      description: 'Convert JavaScript or SuiteScript 1.0 snippets into a SuiteScript 2.x starter.',
      group: 'open',
      keywords: ['script', 'converter', 'suitescript', 'nlapi'],
    },
    {
      id: 'open-suitescript-module-navigator',
      title: 'Open SuiteScript Module Navigator',
      description: 'Parse visible SuiteScript dependencies and entry points.',
      group: 'open',
      keywords: ['script', 'modules', 'dependencies', 'suitescript'],
    },
    {
      id: 'open-json-field-inspector',
      title: 'Open JSON Field Inspector',
      description: 'Inspect valid JSON fields and blocks without replacing the page UI.',
      group: 'open',
      keywords: ['json', 'field', 'textarea', 'pretty'],
    },
    {
      id: 'open-form-switcher-readonly',
      title: 'Open Form Switcher Read-only',
      description: 'List native custom form selector options without activating inactive forms.',
      group: 'open',
      keywords: ['form', 'switch', 'customform', 'cf'],
    },
    {
      id: 'open-recent-pages',
      title: 'Open Recent NetSuite Pages',
      description: 'Show local account-scoped recent NetSuite pages.',
      group: 'open',
      keywords: ['recent', 'history', 'pages'],
    },
    {
      id: 'open-quick-search-palette',
      title: 'Open Quick Search Palette',
      description: 'Open same-account NetSuite search and navigation shortcuts.',
      group: 'open',
      keywords: ['quick', 'search', 'global', 'shortcut'],
    },
    {
      id: 'open-global-shortcuts-manager',
      title: 'Open Global Shortcuts Manager',
      description: 'Open session-gated local same-host NetSuite shortcuts.',
      group: 'open',
      keywords: ['shortcut', 'global', 'navigation', 'session'],
    },
    {
      id: 'open-url-context-tools',
      title: 'Open URL Context Tools',
      description: 'Clean, inspect, and copy NetSuite URLs and current record links.',
      group: 'open',
      keywords: ['url', 'copy', 'record id', 'parameters', 'context', 'edit link'],
    },
    {
      id: 'open-split-view-shell',
      title: 'Open Split View Shell',
      description: 'Compare two same-origin NetSuite pages side by side.',
      group: 'open',
      keywords: ['split', 'view', 'compare', 'iframe'],
    },
    {
      id: 'open-snippet-library',
      title: 'Open Snippet Library',
      description: 'Browse declarative, tested NetSuite snippets.',
      group: 'open',
      keywords: ['snippet', 'library', 'contributor', 'samples'],
    },
    {
      id: 'open-feature-credits-center',
      title: 'Open Feature Credits Center',
      description: 'Review module contributors, contact links, and funding links.',
      group: 'open',
      keywords: ['credits', 'contributors', 'funding', 'author', 'buy me a coffee'],
    },
    {
      id: 'open-compatibility-matrix',
      title: 'Open Compatibility Matrix',
      description: 'Review Classic, Redwood, and Next readiness for modules.',
      group: 'open',
      keywords: ['compatibility', 'classic', 'redwood', 'next', 'uat'],
    },
    {
      id: 'open-recursive-bom-tree',
      title: 'Explode Assembly BOM Tree',
      description: 'Explore multi-level assembly item components, multipliers, and live stock availability.',
      group: 'open',
      keywords: ['bom', 'assembly', 'components', 'tree', 'stock', 'explosion'],
    },
    {
      id: 'open-rest-log-exporter',
      title: 'Open REST Web Services Log Exporter',
      description: 'Inspect, pretty-print, filter, and export NetSuite REST execution logs to JSON/CSV.',
      group: 'open',
      keywords: ['rest', 'logs', 'api', 'export', 'json', 'csv', 'integration'],
    },
    {
      id: 'open-script-performance-analyser',
      title: 'Open Script & Page Performance Analyser',
      description: 'Profile page load times, client scripts, sublists, and server response metrics.',
      group: 'open',
      keywords: ['performance', 'speed', 'profiler', 'timing', 'scripts', 'bottlenecks'],
    },
    {
      id: 'open-external-order-lookup',
      title: 'Open External Order Lookup',
      description: 'Correlate and inspect Shopify, Amazon, and marketplace external order references.',
      group: 'open',
      keywords: ['shopify', 'amazon', 'order', 'external', 'lookup', 'ecommerce'],
    },
    {
      id: 'open-advanced-pdf-formatter-diff',
      title: 'Open Advanced PDF Template Formatter & Diff',
      description: 'Format XML, BFO, and FreeMarker template code with live visual diff.',
      group: 'open',
      keywords: ['pdf', 'template', 'freemarker', 'xml', 'diff', 'formatter'],
    },
    {
      id: 'open-fixed-sublist-columns',
      title: 'Freeze Sublist Headers & Sticky Columns',
      description: 'Freeze sublist header rows and primary item columns for smooth table scrolling.',
      group: 'open',
      keywords: ['sublist', 'freeze', 'sticky', 'header', 'column', 'scroll'],
    },
    {
      id: 'open-csv-template-generator',
      title: 'Generate CSV Import Template',
      description: 'Generate ready-to-use CSV import templates with field IDs and current record samples.',
      group: 'open',
      keywords: ['csv', 'template', 'import', 'generator', 'fields', 'sample'],
    },
    {
      id: 'open-stock-lens-hover',
      title: 'Inspect Stock Lens (Inventory)',
      description: 'Inspect real-time available, on-hand, committed, and multi-location inventory levels.',
      group: 'open',
      keywords: ['stock', 'inventory', 'location', 'available', 'committed', 'lens'],
    },
    {
      id: 'open-excel-export-styler',
      title: 'Export Styled Excel Spreadsheet',
      description: 'Export and upgrade NetSuite table data into styled, modern Excel spreadsheets.',
      group: 'open',
      keywords: ['excel', 'spreadsheet', 'export', 'style', 'format', 'xlsx'],
    },
    {
      id: 'open-transaction-journey-map',
      title: 'Open Transaction Journey Map (O2C & P2P)',
      description: 'Inspect Order-to-Cash and Procure-to-Pay workflow graphs and transaction lifecycles.',
      group: 'open',
      keywords: ['journey', 'map', 'o2c', 'p2p', 'order to cash', 'procure to pay', 'transaction', 'graph'],
    },
    {
      id: 'copy-current-url',
      title: 'Copy current URL',
      description: context.url,
      group: 'current-page',
      keywords: ['copy', 'url', 'link'],
    },
    {
      id: 'copy-page-context',
      title: 'Copy page context JSON',
      description: `${context.pageType} | ${context.environment} | ${contentDocument.body.dataset.pageTheme}`,
      group: 'current-page',
      keywords: ['copy', 'context', 'account', 'environment'],
    },
    ...commonNavigationCommands(context),
  ];

  if (recordId) {
    descriptors.push({
      id: 'copy-record-id',
      title: 'Copy record internal ID',
      description: recordId,
      group: 'current-page',
      keywords: ['copy', 'record', 'internalid', 'id'],
    });
    if (canOfferRecordEditAndSave(getNetSuiteRecordActionContext(url, root))) descriptors.push({
      id: 'execute-edit-and-save-record',
      title: t('commandPaletteEditAndSaveRecordTitle', 'Edit and Save Record'),
      description: t('commandPaletteEditAndSaveRecordDescription', 'Resave this record through the API and refresh after confirmation. Server scripts/workflows depend on context filters; form Client Scripts are not run.'),
      group: 'current-page',
      keywords: ['edit', 'save', 'record', 'workflow', 'script', 're-save', 'trigger'],
    });
  }

  if (context.pageType === 'saved-search') {
    descriptors.push(
      {
        id: 'open-saved-search-exporter',
        title: 'Open Saved Search Exporter',
        description: 'Generate a SuiteScript 2.1 starter snippet.',
        group: 'open',
        keywords: ['saved', 'search', 'export', 'script'],
      },
      {
        id: 'open-search-result-column-inspector',
        title: 'Open Search Result Column Inspector',
        description: 'Inspect saved search result columns.',
        group: 'open',
        keywords: ['saved', 'search', 'columns', 'results'],
      },
      {
        id: 'open-search-result-exporter',
        title: 'Open Search Result Exporter',
        description: 'Export visible saved search rows as JSON, CSV, or Markdown.',
        group: 'open',
        keywords: ['saved', 'search', 'results', 'export', 'csv', 'json', 'markdown'],
      },
    );
  }

  if (resolveNextDensityTarget({ url }, densityHost ?? contentDocument)) {
    descriptors.push({
      id: NEXT_DENSITY_COMMAND_ID,
      title: t('nextCompactDensityName', 'Next compact density'),
      description: t('nextCompactDensityDescription', 'Reduce spacing in supported Next forms, tables and hybrid record views. Experimental.'),
      group: 'current-page', keywords: ['next', 'compact', 'density', 'toggle', 'forms', 'tables'],
    });
  }
  return completeLauncherDescriptors(descriptors);
}

export function getCommandShortcutRows(url: string, root: ParentNode = document, densityHost?: Document): CommandShortcutRow[] {
  return getCommandPaletteDescriptors(url, root, densityHost).map((descriptor) => ({
    description: descriptor.description,
    group: descriptor.group,
    id: descriptor.id,
    shortcut: descriptor.shortcut ?? 'Command Center',
    title: descriptor.title,
  }));
}

function openNetSuitePath(path: string, sourceUrl = location.href, ownerWindow: Window = window): void {
  ownerWindow.open(`${getOrigin(sourceUrl)}${path}`, '_blank', 'noopener');
}

function buildCommands(panelContext: FeatureContext): CommandPaletteCommand[] {
  const actionUrl = panelContext.url || location.href;
  const contentDocument = panelContext.uiAdapter?.contentDocument ?? document;
  const hostWindow = panelContext.uiAdapter?.hostDocument.defaultView ?? window;
  const frame = panelContext.frame ?? { isTopFrame: hostWindow.top === hostWindow };
  const pageContext = getNetSuiteUrlContext(actionUrl, contentDocument);
  const launch = async (
    featureId: string,
    panelInput?: FeatureContext['panelInput'],
  ): Promise<void> => {
    const result = await launchFeature(featureId, actionUrl, frame, {
      activateIfDisabled: true,
      confirmActivation: (message) => hostWindow.confirm(message),
      panelInput,
    });
    if (!result.ok) throw new Error(result.error || `Could not open ${featureId}.`);
  };

  return getCommandPaletteDescriptors(actionUrl, contentDocument, panelContext.uiAdapter?.hostDocument ?? document).map((descriptor) => ({
    ...descriptor,
    densityContext: descriptor.id === NEXT_DENSITY_COMMAND_ID ? panelContext : undefined,
    run: async () => {
      if (descriptor.id === NEXT_DENSITY_COMMAND_ID) {
        await toggleNextCompactDensity(panelContext);
        return;
      }
      const featureId = getCommandFeatureId(descriptor.id);
      if (featureId) {
        await launch(featureId);
        return;
      }
      switch (descriptor.id) {
        case 'open-power-toys-shortcuts':
          return launch('command-palette', { commandPaletteView: 'shortcuts' });
        case 'open-uat-companion':
          openUatCompanion({ document: contentDocument });
          return;
        case 'copy-current-url':
          return hostWindow.navigator.clipboard?.writeText(actionUrl);
        case 'copy-page-context':
          return hostWindow.navigator.clipboard?.writeText(JSON.stringify(pageContext, null, 2));
        case 'copy-record-id':
          return hostWindow.navigator.clipboard?.writeText(getRecordId(actionUrl) ?? '');
        case 'execute-edit-and-save-record': {
          return launch('save-and-edit-button', { nativeRecordAction: 'edit-and-save' });
        }
        case 'open-saved-search-list':
          return openNetSuitePath('/app/common/search/savedsearchlist.nl', actionUrl, hostWindow);
        case 'open-script-list':
          return openNetSuitePath('/app/common/scripting/scriptlist.nl', actionUrl, hostWindow);
        case 'open-role-list':
          return openNetSuitePath('/app/setup/rolelist.nl', actionUrl, hostWindow);
        default:
          return undefined;
      }
    },
  }));
}

function matchesFilter(command: CommandPaletteDescriptor, filter: string): boolean {
  const normalized = filter.trim().toLowerCase();
  if (!normalized) return true;
  return [command.title, command.description, command.group, ...command.keywords].join(' ').toLowerCase().includes(normalized);
}

function createCommandButton(
  command: CommandPaletteCommand,
  helpers: PaletteHelpers,
  ownerDocument: Document,
  titleText = command.title,
  descriptionText = command.description,
  signal?: AbortSignal,
  readers?: { title: () => string; description: () => string },
): HTMLElement {
  if (command.densityContext) {
    const control = createNextCompactDensityControl(ownerDocument, command.densityContext, 'palette');
    helpers.addRenderCleanup(control.dispose);
    return control.host;
  }
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.style.display = 'grid';
  button.style.gap = '2px';
  button.style.justifyItems = 'start';
  button.dataset.commandId = command.id;

  const readTitle = readers?.title ?? (() => helpers.commandLabel(command.id, 'title', titleText));
  const readDescription = readers?.description ?? (() => helpers.commandLabel(command.id, 'description', descriptionText));
  const title = ownerDocument.createElement('strong');
  helpers.bindLocale(title, () => {
    const text = readTitle();
    if (title.textContent !== text) title.textContent = text;
  });
  const description = ownerDocument.createElement('span');
  description.className = 'muted';
  helpers.bindLocale(description, () => {
    const text = command.shortcut ? `${readDescription()} (${command.shortcut})` : readDescription();
    if (description.textContent !== text) description.textContent = text;
  });
  button.append(title, description);
  button.addEventListener('click', async () => {
    if (signal?.aborted) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    helpers.setBusy(true);
    helpers.setLocaleStatus(() => paletteStatus('commandPaletteRunning', 'Running {title}...', readTitle()));
    try {
      await command.run();
      if (signal?.aborted) return;
      helpers.setLocaleStatus(() => command.id === 'execute-edit-and-save-record'
        ? { text: t('recordEditSaveBackendSaved', 'Record saved through the API. Client Scripts were not run.'), tone: 'success' }
        : { text: paletteStatus('commandPaletteComplete', '{title} complete.', readTitle()), tone: 'success' });
    } catch (error) {
      if (signal?.aborted) return;
      if (error instanceof Error) helpers.setStatus({ text: error.message, tone: 'error' });
      else helpers.setLocaleStatus(() => ({ text: paletteStatus('commandPaletteFailed', '{title} failed.', readTitle()), tone: 'error' }));
    } finally {
      if (!signal?.aborted) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
        helpers.setBusy(false);
      }
    }
  });
  return button;
}

function getRecommendedCommandPairs(
  commands: CommandPaletteCommand[],
  context: FeatureContext,
): Array<{ action: QuickActionDefinition; command: CommandPaletteCommand }> {
  const byId = new Map(commands.map((command) => [command.id, command]));
  return getContextualQuickActions(
    context.url,
    context.uiAdapter?.contentDocument ?? document,
    { limit: 7 },
  )
    .map((action) => {
      const command = action.commandId ? byId.get(action.commandId) : undefined;
      return command ? { action, command } : undefined;
    })
    .filter((pair): pair is { action: QuickActionDefinition; command: CommandPaletteCommand } => Boolean(pair));
}

interface AutosuggestItem {
  description: string;
  key: string;
  title: string;
}

interface AutosuggestController {
  cancel: () => void;
  dispose: () => void;
  schedule: (query: string, target: HTMLElement) => void;
}

function parseAutosuggestItems(value: unknown): AutosuggestItem[] {
  if (!value || typeof value !== 'object') return [];
  const autofill = (value as { autofill?: unknown }).autofill;
  if (!Array.isArray(autofill)) return [];

  return autofill.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const item = candidate as { descr?: unknown; key?: unknown; sname?: unknown };
    if (typeof item.key !== 'string' || typeof item.sname !== 'string') return [];
    return [{
      description: typeof item.descr === 'string' && item.descr.trim()
        ? item.descr
        : 'NetSuite Record',
      key: item.key,
      title: item.sname,
    }];
  });
}

function createAutosuggestController(
  context: FeatureContext,
  helpers: PaletteHelpers,
  ownerDocument: Document,
): AutosuggestController {
  const ownerWindow = ownerDocument.defaultView ?? window;
  let activeRequest: AbortController | undefined;
  let debounceTimer: number | undefined;
  let disposed = false;
  let requestSequence = 0;

  const cancel = () => {
    requestSequence += 1;
    if (debounceTimer !== undefined) {
      ownerWindow.clearTimeout(debounceTimer);
      debounceTimer = undefined;
    }
    activeRequest?.abort();
    activeRequest = undefined;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancel();
  };

  context.scope?.add(dispose);

  return {
    cancel,
    dispose,
    schedule(query, target) {
      cancel();
      const normalizedQuery = query.trim();
      if (disposed || normalizedQuery.length < 2) return;
      const sequence = requestSequence;

      debounceTimer = ownerWindow.setTimeout(async () => {
        debounceTimer = undefined;
        if (disposed || sequence !== requestSequence) return;

        const request = new AbortController();
        activeRequest = request;
        try {
          const autosuggestUrl = new URL('/app/common/autosuggest.nl', context.url);
          autosuggestUrl.searchParams.set('cur_val', normalizedQuery);
          autosuggestUrl.searchParams.set('mapkey', 'uberautosuggest');
          autosuggestUrl.searchParams.set('circid', '1');
          const response = await fetch(
            autosuggestUrl.href,
            {
              headers: { accept: 'application/json' },
              signal: request.signal,
            },
          );
          if (!response.ok) return;
          const items = parseAutosuggestItems(await response.json());
          if (
            disposed ||
            request.signal.aborted ||
            sequence !== requestSequence ||
            !target.isConnected
          ) return;

          target.textContent = '';
          if (!items.length) return;
          const title = ownerDocument.createElement('strong');
          paletteText(title, 'commandPaletteAutosuggestHeading', 'Global Search (Autosuggest)', helpers);
          title.style.display = 'block';
          title.style.margin = '6px 0';
          target.appendChild(title);

          for (const [index, item] of items.entries()) {
            const path = item.key.startsWith('/') ? item.key : `/${item.key}`;
            target.appendChild(createCommandButton({
              description: item.description,
              group: 'navigate',
              id: `autosuggest-${index}`,
              keywords: [],
              run: () => openNetSuitePath(path, context.url, ownerWindow),
              title: item.title,
            }, helpers, ownerDocument, item.title, item.description, context.scope?.signal));
          }
        } catch (error) {
          if (!(error instanceof DOMException && error.name === 'AbortError')) {
            // NetSuite autosuggest is optional; local commands remain available.
          }
        } finally {
          if (activeRequest === request) activeRequest = undefined;
        }
      }, 300);
    },
  };
}

function renderFocusView(
  root: HTMLElement,
  commands: CommandPaletteCommand[],
  context: FeatureContext,
  helpers: PaletteHelpers,
  autosuggest: AutosuggestController,
): void {
  const ownerDocument = root.ownerDocument;
  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  list.style.marginTop = '10px';

  const title = ownerDocument.createElement('strong');
  paletteText(title, 'commandPaletteRecommendedHeading', 'Recommended for this page', helpers);
  list.appendChild(title);

  const recommended = getRecommendedCommandPairs(commands, context);
  const density = commands.find(command => command.id === NEXT_DENSITY_COMMAND_ID);
  if (density) list.append(createCommandButton(density, helpers, ownerDocument));
  if (!recommended.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'muted';
    paletteText(empty, 'commandPaletteSearchHint', 'Search to find tools for this page.', helpers);
    list.appendChild(empty);
  }

  for (const { action, command } of recommended) {
    list.appendChild(createCommandButton(
      command,
      helpers,
      ownerDocument,
      action.label,
      action.description,
      context.scope?.signal,
      {
        title: () => helpers.quickActionLabel(action.id, 'label', action.label),
        description: () => helpers.quickActionLabel(action.id, 'description', action.description),
      },
    ));
  }

  const browse = ownerDocument.createElement('button');
  browse.type = 'button';
  browse.dataset.commandId = getSearchAllCommandsAction().id;
  paletteText(browse, 'commandPaletteBrowseAll', 'Browse all commands', helpers);
  browse.style.marginTop = '4px';
  browse.addEventListener('click', () =>
    renderCommandPalette(root.parentElement as HTMLElement, context, helpers, autosuggest, '', true));
  list.appendChild(browse);

  const shortcuts = ownerDocument.createElement('button');
  shortcuts.type = 'button';
  shortcuts.dataset.commandId = 'open-power-toys-shortcuts';
  paletteText(shortcuts, 'commandPaletteShowShortcuts', 'Show shortcuts', helpers);
  shortcuts.addEventListener('click', () =>
    renderShortcutOverlay(root.parentElement as HTMLElement, context, helpers, autosuggest));
  list.appendChild(shortcuts);

  const hint = ownerDocument.createElement('p');
  hint.className = 'muted';
  paletteText(hint, 'commandPaletteDiscoveryHint', 'Use search to discover features; use the RaccoDeck page button for one-click shortcuts.', helpers);
  list.appendChild(hint);
  root.appendChild(list);
}

function renderCommandPalette(
  container: HTMLElement,
  context: FeatureContext,
  helpers: PaletteHelpers,
  autosuggest: AutosuggestController,
  filterText = '',
  browseAll = false,
): void {
  helpers.clearRenderResources();
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  const commands = buildCommands(context);

  const input = ownerDocument.createElement('input');
  input.type = 'search';
  helpers.bindLocale(input, () => {
    input.setAttribute('aria-label', t('commandPaletteSearchLabel', 'Search commands'));
    input.placeholder = t('commandPaletteSearchPlaceholder', 'Search commands...');
  });
  input.value = filterText;
  input.addEventListener('input', () =>
    renderCommandPalette(
      container,
      context,
      helpers,
      autosuggest,
      input.value,
      browseAll || Boolean(input.value.trim()),
    ));
  root.appendChild(input);

  if (!browseAll && !filterText.trim()) {
    autosuggest.cancel();
    renderFocusView(root, commands, context, helpers, autosuggest);
    container.textContent = '';
    container.appendChild(root);
    input.focus();
    return;
  }

  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  list.style.marginTop = '10px';

  const filteredCommands = commands.filter((candidate) => matchesFilter(candidate, filterText));
  for (const group of ['open', 'current-page', 'copy', 'navigate'] as const) {
    const groupedCommands = filteredCommands.filter((command) => command.group === group);
    if (!groupedCommands.length) continue;

    const title = ownerDocument.createElement('strong');
    helpers.bindLocale(title, () => { title.textContent = paletteGroupLabel(group); });
    title.style.marginTop = group === 'open' ? '0' : '6px';
    list.appendChild(title);

    for (const command of groupedCommands) {
      list.appendChild(createCommandButton(
        command,
        helpers,
        ownerDocument,
        command.title,
        command.description,
        context.scope?.signal,
      ));
    }
  }

  const autosuggestContainer = ownerDocument.createElement('div');
  autosuggestContainer.id = 'nsp-autosuggest-container';
  list.appendChild(autosuggestContainer);

  root.appendChild(list);
  container.textContent = '';
  container.appendChild(root);
  input.focus();
  autosuggest.schedule(filterText, autosuggestContainer);
}

function renderShortcutOverlay(
  container: HTMLElement,
  context: FeatureContext,
  helpers: PaletteHelpers,
  autosuggest: AutosuggestController,
  filterText = '',
): void {
  helpers.clearRenderResources();
  autosuggest.cancel();
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  const input = ownerDocument.createElement('input');
  input.type = 'search';
  helpers.bindLocale(input, () => {
    input.setAttribute('aria-label', t('commandPaletteShortcutsFilterLabel', 'Filter shortcuts and commands'));
    input.placeholder = t('commandPaletteShortcutsFilterPlaceholder', 'Filter shortcuts and commands...');
  });
  input.value = filterText;

  const rows = getCommandShortcutRows(
    context.url || location.href,
    context.uiAdapter?.contentDocument ?? document,
    context.uiAdapter?.hostDocument ?? document,
  ).filter((row) => {
    const query = filterText.trim().toLowerCase();
    if (!query) return true;
    return [row.title, row.description, row.group, row.id, row.shortcut].join(' ').toLowerCase().includes(query);
  });

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const back = ownerDocument.createElement('button');
  back.type = 'button';
  paletteText(back, 'commandPaletteBack', 'Back to commands', helpers);
  back.addEventListener('click', () => renderCommandPalette(container, context, helpers, autosuggest));
  toolbar.append(back);

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  helpers.bindLocale(summary, () => {
    summary.textContent = translatePlural({ zero: 'commandPaletteRowsZero', one: 'commandPaletteRowsOne', other: 'commandPaletteRowsOther' }, rows.length);
  });

  const { table, body } = createDataTable(['Command', 'Shortcut', 'Group', 'Description'], {
    caption: 'RaccoDeck command shortcuts',
    document: ownerDocument,
  });
  const headingLabels = [
    ['commandPaletteColumnCommand', 'Command'], ['commandPaletteColumnShortcut', 'Shortcut'],
    ['commandPaletteColumnGroup', 'Group'], ['commandPaletteColumnDescription', 'Description'],
  ];
  table.querySelectorAll<HTMLElement>('th').forEach((node, index) => paletteText(node, headingLabels[index][0], headingLabels[index][1], helpers));
  const caption = table.querySelector<HTMLElement>('caption');
  if (caption) paletteText(caption, 'commandPaletteShortcutsCaption', 'RaccoDeck command shortcuts', helpers);
  for (const row of rows) {
    const tr = ownerDocument.createElement('tr');
    for (const [index, value] of [row.title, row.shortcut, row.group, row.description].entries()) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      if (index === 0 || index === 3) helpers.bindLocale(cell, () => {
        cell.textContent = helpers.commandLabel(row.id, index === 0 ? 'title' : 'description', value);
      });
      else if (index === 2) helpers.bindLocale(cell, () => { cell.textContent = paletteGroupLabel(row.group); });
      tr.append(cell);
    }
    body.append(tr);
  }
  input.addEventListener('input', () =>
    renderShortcutOverlay(container, context, helpers, autosuggest, input.value));
  root.append(input, toolbar, summary, table);
  container.textContent = '';
  container.append(root);
  input.focus();
}

const entry: FeatureEntry = {
  onAction(context) {
    return openCommandCenter(context);
  },
  renderPanel(container, context, helpers) {
    const renderCleanups = new Set<() => void>();
    const clearRenderResources = () => { for (const cleanup of renderCleanups) cleanup(); renderCleanups.clear(); };
    context.scope?.add(clearRenderResources);
    // Refresh presentation on existing nodes; locale changes never refilter,
    // recreate an input, repeat an autosuggest request or dispatch a command.
    const bindings = new WeakMap<HTMLElement, () => void>();
    let readStatus: (() => Parameters<FeaturePanelHelpers['setStatus']>[0]) | undefined;
    let commandLabels = new Map<string, CommandPaletteDescriptor>();
    let quickActionLabels = new Map<string, QuickActionDefinition>();
    const refreshLabelSources = () => {
      const contentDocument = context.uiAdapter?.contentDocument ?? document;
      commandLabels = new Map(getCommandPaletteDescriptors(context.url || location.href, contentDocument, context.uiAdapter?.hostDocument ?? document).map(command => [command.id, command]));
      quickActionLabels = new Map(getContextualQuickActions(context.url, contentDocument, { limit: 7 }).map(action => [action.id, action]));
    };
    refreshLabelSources();
    const localizedHelpers: PaletteHelpers = {
      ...helpers,
      addRenderCleanup: cleanup => { renderCleanups.add(cleanup); },
      clearRenderResources,
      bindLocale(node, refresh) {
        node.dataset.nspPaletteLocale = '1'; bindings.set(node, refresh); refresh();
      },
      setStatus(status) { readStatus = undefined; helpers.setStatus(status); },
      setLocaleStatus(read) { readStatus = read; helpers.setStatus(read()); },
      commandLabel: (id, field, fallback) => commandLabels.get(id)?.[field] ?? fallback,
      quickActionLabel: (id, field, fallback) => quickActionLabels.get(id)?.[field] ?? fallback,
    };
    if (context.scope) context.scope.add(subscribeToLocale(() => {
      if (context.scope?.signal.aborted || !container.isConnected) return;
      refreshLabelSources();
      container.querySelectorAll<HTMLElement>('[data-nsp-palette-locale="1"]').forEach(node => bindings.get(node)?.());
      if (readStatus) helpers.setStatus(readStatus());
    }));
    const autosuggest = createAutosuggestController(context, localizedHelpers, container.ownerDocument);
    if (
      context.panelInput?.commandPaletteView === 'shortcuts' ||
      context.settings?.commandPaletteView === 'shortcuts'
    ) {
      renderShortcutOverlay(container, context, localizedHelpers, autosuggest);
      return;
    }
    renderCommandPalette(container, context, localizedHelpers, autosuggest);
  },
};

export default entry;
async function openCommandCenter(context?: FeatureContext): Promise<void> {
  const { openWorkbench } = await import('../../core/ui-kit/workbench');
  openWorkbench({ initialFeatureId: 'command-palette', context: context ?? { url: location.href } });
}
