import type { FeatureGroupKey, FeatureIconKey, FeatureRiskLevel } from './feature-contract';
import { getJourneyNextTarget, isJourneyNextRecordType } from './netsuite/journey-target';
import { isKnownRecordEditRoute } from './netsuite/record-action-route';
import { isHighRiskLevel } from './permissions/permission-gates';
import { t } from '../ui/i18n';
import { detectNetSuitePageType, getNetSuiteUrlContext, resolveSiblingEnvironmentUrl, type NetSuitePageType } from './netsuite/detector';
import {
  getNetSuiteRecordActionContext,
  canOfferRecordEditAndSave,
  getRecordIdFromUrl,
  isTransactionPageUrl,
  type RecordActionFamily,
} from './netsuite/record-context';

export type QuickActionKind =
  | 'copy-current-url'
  | 'copy-menu-path'
  | 'copy-page-context'
  | 'copy-record-id'
  | 'edit-and-save-record'
  | 'feature'
  | 'open-command-center'
  | 'open-record-xml'
  | 'open-url';
export type QuickActionSection = 'dashboard' | 'more-actions' | 'navigation' | 'tools' | 'view-data';

export interface QuickSubActionDefinition {
  description?: string;
  iconKey?: FeatureIconKey;
  id: string;
  label: string;
}

export interface QuickActionDefinition {
  commandId?: string;
  description: string;
  featureId?: string;
  groupKey: FeatureGroupKey;
  iconKey: FeatureIconKey;
  id: string;
  kind: QuickActionKind;
  label: string;
  openFeatures?: string;
  openTarget?: string;
  pageTypes: readonly NetSuitePageType[];
  priority: number;
  /** Essential actions remain visible even when the compact menu is capped. */
  priorityAction?: boolean;
  recordFamilies?: readonly RecordActionFamily[];
  resolveUrl?: (context: QuickActionContext) => string | undefined;
  /** Optional route-level guard for specialized record actions. */
  isAvailable?: (context: QuickActionContext) => boolean;
  requiresRecordId?: boolean;
  requiresTransaction?: boolean;
  requiresUrlParams?: readonly ('customtype' | 'id' | 'rectype')[];
  riskLevel: FeatureRiskLevel;
  section: QuickActionSection;
  subActions?: readonly QuickSubActionDefinition[];
}

export interface QuickActionContext {
  customtype?: string;
  hasNativeActionsBar: boolean;
  isFsmConfiguration?: boolean;
  isEligibleRecordPage: boolean;
  isTransaction: boolean;
  pageType: NetSuitePageType;
  recordFamily: RecordActionFamily;
  recordId?: string;
  recordType?: string;
  rectype?: string;
  url: string;
}

export interface QuickActionOptions {
  enabledFeatureIds?: readonly string[] | Set<string>;
  limit?: number;
}

const DEFAULT_LIMIT = 7;

export { getRecordIdFromUrl, isTransactionPageUrl };

export function getQuickActionContext(url: string, root: ParentNode = document): QuickActionContext {
  const detected = getNetSuiteUrlContext(url, root);
  const recordContext = getNetSuiteRecordActionContext(url, root);
  const detectedPageType = detected.pageType || detectNetSuitePageType(url);
  return {
    isFsmConfiguration: detected.isNetSuite && recordContext.recordFamily === 'custom-record-entry' &&
      Boolean(root.querySelector('textarea[name="custrecord_nx_json"], input[name="custrecord_nx_json"], #custrecord_nx_json_fs')),
    customtype: recordContext.customtype,
    hasNativeActionsBar: recordContext.hasNativeActionsBar,
    isEligibleRecordPage: recordContext.isEligibleRecordPage,
    isTransaction: recordContext.isTransaction || isTransactionPageUrl(url),
    pageType: detectedPageType === 'record' && recordContext.recordFamily === 'unknown' ? 'unknown' : detectedPageType,
    recordFamily: recordContext.recordFamily,
    recordId: recordContext.recordId ?? getRecordIdFromUrl(url),
    recordType: recordContext.recordType,
    rectype: recordContext.rectype,
    url,
  };
}

function buildNetSuitePathUrl(context: QuickActionContext, path: string, params: Record<string, string>): string | undefined {
  try {
    const url = new URL(path, context.url);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

export const quickActionDefinitions: readonly QuickActionDefinition[] = [
  {
    commandId: 'open-nextservice-config-json',
    description: t('featureNextServiceConfigJsonDescription', 'Choose an account configuration, edit its JSON, save with a backup, create inactive versions and review activation. Experimental.'),
    featureId: 'nextservice-config-json',
    groupKey: 'record-editing',
    iconKey: 'braces',
    id: 'nextservice-config-json',
    isAvailable: (context) => context.isFsmConfiguration === true,
    kind: 'feature',
    label: t('featureNextServiceConfigJsonName', 'FSM Configuration Studio'),
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'workflow', 'record-catalog', 'unknown'],
    priority: 11,
    riskLevel: 'write',
    section: 'tools',
  },
  {
    commandId: 'open-integration-log-reporting',
    description: 'Open a consolidated report for this integration execution logs.',
    featureId: 'integration-log-reporting',
    groupKey: 'developer-tools',
    iconKey: 'table',
    id: 'integration-log-reporting',
    isAvailable: (context) => /\/app\/common\/integration\/integrapp\.nl$/i.test(new URL(context.url).pathname),
    kind: 'feature',
    label: 'Integration log report',
    pageTypes: ['record'],
    priority: 21,
    requiresRecordId: true,
    riskLevel: 'export',
    section: 'view-data',
  },
  {
    commandId: 'open-quick-search-palette',
    description: 'Open same-account search and navigation shortcuts.',
    featureId: 'quick-search-palette',
    groupKey: 'navigation',
    iconKey: 'search',
    id: 'quick-search',
    kind: 'feature',
    label: 'Quick Search',
    pageTypes: ['home', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 10,
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    commandId: 'open-recent-pages',
    description: 'Open local recent NetSuite pages.',
    featureId: 'recent-netsuite-pages',
    groupKey: 'navigation',
    iconKey: 'history',
    id: 'recent-pages',
    kind: 'feature',
    label: 'Recent Pages',
    pageTypes: ['home'],
    priority: 20,
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Apply the configured dark theme palette.',
    featureId: 'color-theme',
    groupKey: 'qol',
    iconKey: 'sparkles',
    id: 'color-theme',
    kind: 'feature',
    label: 'Color Theme',
    pageTypes: ['home'],
    priority: 40,
    riskLevel: 'read',
    section: 'dashboard',
  },
  {
    description: 'Enable the local dashboard portlet refresh widget.',
    featureId: 'dashboard-portlet-refresher',
    groupKey: 'qol',
    iconKey: 'history',
    id: 'dashboard-portlet-refresher',
    kind: 'feature',
    label: 'Portlet Refresher',
    pageTypes: ['home'],
    priority: 50,
    riskLevel: 'read',
    section: 'dashboard',
  },
  {
    description: 'Open the current record XML view in a new tab.',
    groupKey: 'record-editing',
    iconKey: 'braces',
    id: 'record-xml-view',
    kind: 'open-record-xml',
    label: 'View XML',
    pageTypes: ['record'],
    priority: 8,
    priorityAction: true,
    requiresRecordId: true,
    riskLevel: 'read',
    section: 'view-data',
  },
  {
    commandId: 'execute-edit-and-save-record',
    description: t('quickActionEditAndSaveDescription', 'Resave this record through the API and refresh after confirmation. Server scripts/workflows depend on context filters; form Client Scripts are not run.'),
    featureId: 'save-and-edit-button',
    groupKey: 'record-editing',
    iconKey: 'save',
    id: 'edit-and-save-record',
    kind: 'edit-and-save-record',
    label: t('quickActionEditAndSaveLabel', 'Edit and Save'),
    pageTypes: ['record'],
    priority: 15,
    priorityAction: true,
    requiresRecordId: true,
    riskLevel: 'write',
    section: 'more-actions',
    isAvailable: canOfferRecordEditAndSave,
  },
  {
    description: 'Copy the visible NetSuite navigation path.',
    groupKey: 'navigation',
    iconKey: 'route',
    id: 'copy-menu-path',
    kind: 'copy-menu-path',
    label: 'Copy path',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 6,
    priorityAction: true,
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    commandId: 'open-field-id-overlay',
    description: 'Show and copy visible NetSuite field IDs.',
    featureId: 'field-id-overlay',
    groupKey: 'record-editing',
    iconKey: 'search',
    id: 'field-id-overlay',
    kind: 'feature',
    label: 'Field IDs',
    pageTypes: ['record'],
    priority: 40,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    commandId: 'open-field-highlighter',
    description: 'Find and highlight visible fields.',
    featureId: 'field-highlighter',
    groupKey: 'record-editing',
    iconKey: 'paintbrush',
    id: 'field-highlighter',
    kind: 'feature',
    label: 'Field Highlighter',
    pageTypes: ['record'],
    priority: 50,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    commandId: 'open-record-inspector',
    description: 'Inspect visible body fields and sublists.',
    featureId: 'record-inspector',
    groupKey: 'record-editing',
    iconKey: 'database',
    id: 'record-inspector',
    kind: 'feature',
    label: 'Inspector',
    pageTypes: ['record'],
    priority: 14,
    riskLevel: 'export',
    section: 'view-data',
  },
  {
    description: 'Open the custom record type definition for this record.',
    groupKey: 'record-editing',
    iconKey: 'database',
    id: 'open-custom-record-type',
    kind: 'open-url',
    label: 'Open Custom Record',
    pageTypes: ['record'],
    priority: 16,
    recordFamilies: ['custom-record-entry'],
    requiresUrlParams: ['rectype'],
    resolveUrl: (context) => context.rectype
      ? buildNetSuitePathUrl(context, '/app/common/custom/custrecord.nl', { e: 'T', id: context.rectype })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    description: 'Open NetSuite custom field setup for this custom record type.',
    groupKey: 'record-editing',
    iconKey: 'clipboard',
    id: 'add-custom-record-field',
    kind: 'open-url',
    label: 'Add Field',
    openFeatures: 'width=760,height=720,resizable=yes,scrollbars=yes,noopener',
    openTarget: 'nsp-custom-record-field',
    pageTypes: ['record'],
    priority: 17,
    recordFamilies: ['custom-record-entry'],
    requiresUrlParams: ['rectype'],
    resolveUrl: (context) => context.rectype
      ? buildNetSuitePathUrl(context, '/app/common/custom/custreccustfield.nl', { l: 'T', rectype: context.rectype })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    commandId: 'open-record-editor-power-mode',
    description: t('quickActionRecordEditorDescription', 'Edit one validated field or sublist cell after an explicit action.'),
    featureId: 'record-editor-power-mode',
    groupKey: 'record-editing',
    iconKey: 'wrench',
    id: 'record-editor-power-mode',
    kind: 'feature',
    label: t('quickActionRecordEditorLabel', 'Edit record'),
    pageTypes: ['record'],
    priority: 18,
    requiresRecordId: true,
    riskLevel: 'write',
    section: 'more-actions',
  },
  {
    description: 'Open the custom transaction type definition for this transaction.',
    groupKey: 'record-editing',
    iconKey: 'database',
    id: 'open-custom-transaction-type',
    kind: 'open-url',
    label: 'Open Custom Transaction',
    pageTypes: ['record'],
    priority: 19,
    recordFamilies: ['custom-transaction'],
    requiresUrlParams: ['customtype'],
    resolveUrl: (context) => context.customtype
      ? buildNetSuitePathUrl(context, '/app/common/custom/custtransactiontype.nl', { e: 'T', id: context.customtype })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    description: 'Open NetSuite body field setup for this custom transaction type.',
    groupKey: 'record-editing',
    iconKey: 'clipboard',
    id: 'add-custom-transaction-field',
    kind: 'open-url',
    label: 'Add Field',
    openFeatures: 'width=760,height=720,resizable=yes,scrollbars=yes,noopener',
    openTarget: 'nsp-custom-transaction-field',
    pageTypes: ['record'],
    priority: 20,
    recordFamilies: ['custom-transaction'],
    requiresUrlParams: ['customtype'],
    resolveUrl: (context) => context.customtype
      ? buildNetSuitePathUrl(context, '/app/common/custom/bodycustfield.nl', { customtype: context.customtype })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    description: 'Open NetSuite column field setup for this custom transaction type.',
    groupKey: 'record-editing',
    iconKey: 'columns',
    id: 'add-custom-transaction-column',
    kind: 'open-url',
    label: 'Add Column',
    openFeatures: 'width=760,height=720,resizable=yes,scrollbars=yes,noopener',
    openTarget: 'nsp-custom-transaction-column',
    pageTypes: ['record'],
    priority: 21,
    recordFamilies: ['custom-transaction'],
    requiresUrlParams: ['customtype'],
    resolveUrl: (context) => context.customtype
      ? buildNetSuitePathUrl(context, '/app/common/custom/columncustfield.nl', { customtype: context.customtype })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    commandId: 'open-record-exporter',
    description: 'Export visible record fields and sublists.',
    featureId: 'record-exporter',
    groupKey: 'record-editing',
    iconKey: 'clipboard',
    id: 'record-exporter',
    kind: 'feature',
    label: 'JSON / CSV',
    pageTypes: ['record'],
    priority: 12,
    riskLevel: 'export',
    section: 'view-data',
  },
  {
    commandId: 'open-record-script-workflow-viewer',
    description: 'Show scripts and workflows related to this record type.',
    featureId: 'record-script-workflow-viewer',
    groupKey: 'developer-tools',
    iconKey: 'route',
    id: 'record-script-workflow-viewer',
    priorityAction: true,
    kind: 'feature',
    label: t('featureRecordScriptWorkflowViewerName', 'Record Scripts & Workflows'),
    pageTypes: ['record'],
    priority: 20,
    riskLevel: 'export',
    section: 'more-actions',
  },
  {
    description: 'Open NetSuite dependent records for this custom record entry.',
    groupKey: 'record-editing',
    iconKey: 'list-tree',
    id: 'custom-record-dependent-records',
    kind: 'open-url',
    label: 'View Dependent Records',
    pageTypes: ['record'],
    priority: 31,
    recordFamilies: ['custom-record-entry'],
    requiresRecordId: true,
    requiresUrlParams: ['rectype'],
    resolveUrl: (context) => context.recordId && context.rectype
      ? buildNetSuitePathUrl(context, '/core/pages/childrecords.nl', {
          id: context.recordId,
          rectype: context.rectype,
          t: 'CustomRecordEntry',
        })
      : undefined,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    commandId: 'open-required-field-checklist',
    description: 'List visible required fields and empty values.',
    featureId: 'required-field-checklist',
    groupKey: 'record-editing',
    iconKey: 'clipboard',
    id: 'required-field-checklist',
    kind: 'feature',
    label: 'Required Fields',
    pageTypes: ['record'],
    priority: 60,
    riskLevel: 'read',
    section: 'more-actions',
  },
  {
    commandId: 'open-related-records-tree-lite',
    description: 'List related links visible on this page.',
    featureId: 'related-records-tree-lite',
    groupKey: 'record-editing',
    iconKey: 'list-tree',
    id: 'related-records-tree-lite',
    kind: 'feature',
    label: 'Related Records',
    pageTypes: ['record'],
    priority: 30,
    riskLevel: 'export',
    section: 'more-actions',
  },
  {
    description: t('tjmOpenDrawer', 'Open transaction journey'),
    featureId: 'transaction-journey-map',
    groupKey: 'record-editing',
    iconKey: 'route',
    id: 'transaction-journey-map',
    kind: 'feature',
    label: t('featureTransactionJourneyMapName', 'Transaction Journey Map'),
    pageTypes: ['record'],
    priority: 16,
    priorityAction: true,
    requiresTransaction: true,
    requiresRecordId: true,
    isAvailable: context => {
      const route = /^https:\/\/[^/]+\/next\/([a-z-]+)\//i.exec(context.url);
      if (route && isJourneyNextRecordType(route[1].replace(/-/g, ''))) return !!getJourneyNextTarget(context.url);
      return !isKnownRecordEditRoute(context.url);
    },
    riskLevel: 'destructive',
    section: 'tools',
  },
  {
    commandId: 'open-gl-impact-live-simulator',
    description: 'Pre-save audit and live simulation of general ledger debit/credit postings.',
    featureId: 'gl-impact-live-simulator',
    groupKey: 'record-editing',
    iconKey: 'activity',
    id: 'gl-impact-live-simulator',
    isAvailable: (context) => context.isTransaction && !context.customtype,
    kind: 'feature',
    label: 'Live GL Impact',
    pageTypes: ['record'],
    priority: 15,
    requiresTransaction: true,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    description: 'Copy the current record internal ID.',
    groupKey: 'record-editing',
    iconKey: 'clipboard',
    id: 'copy-record-id',
    kind: 'copy-record-id',
    label: 'Copy ID',
    pageTypes: ['record'],
    priority: 9,
    priorityAction: true,
    requiresRecordId: true,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    description: 'Generate a CSV mapping reference from visible fields and sublists.',
    featureId: 'csv-template-generator',
    groupKey: 'record-editing',
    iconKey: 'table',
    id: 'generate-csv-template',
    kind: 'feature',
    label: 'Generate CSV Template',
    pageTypes: ['record'],
    priority: 10,
    priorityAction: true,
    riskLevel: 'export',
    section: 'view-data',
  },
  {
    commandId: 'open-search-result-exporter',
    description: 'Export visible saved search rows.',
    featureId: 'search-result-exporter',
    groupKey: 'saved-searches',
    iconKey: 'table',
    id: 'search-result-exporter',
    kind: 'feature',
    label: 'Export Results',
    pageTypes: ['saved-search'],
    priority: 10,
    riskLevel: 'export',
    section: 'tools',
    subActions: [
      { id: 'export-xlsx', label: 'Download Excel (.xlsx)', iconKey: 'table', description: 'Download visible search results as .xlsx' },
      { id: 'export-csv', label: 'Download CSV (.csv)', iconKey: 'table', description: 'Download visible search results as .csv' },
      { id: 'export-json', label: 'Download JSON (.json)', iconKey: 'code', description: 'Download visible search results as .json' },
      { id: 'copy-csv', label: 'Copy CSV', iconKey: 'copy', description: 'Copy visible search results as CSV to clipboard' },
      { id: 'copy-json', label: 'Copy JSON', iconKey: 'copy', description: 'Copy visible search results as JSON to clipboard' },
    ],
  },
  {
    commandId: 'open-search-result-column-inspector',
    description: 'Inspect visible result columns.',
    featureId: 'search-result-column-inspector',
    groupKey: 'saved-searches',
    iconKey: 'columns',
    id: 'search-result-column-inspector',
    kind: 'feature',
    label: 'Column Inspector',
    pageTypes: ['saved-search'],
    priority: 20,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    commandId: 'open-field-option-inspector',
    description: 'Find Saved Search fields, IDs, and visible options.',
    featureId: 'field-option-inspector',
    groupKey: 'saved-searches',
    iconKey: 'list-tree',
    id: 'saved-search-field-finder',
    kind: 'feature',
    label: 'Field Finder',
    pageTypes: ['saved-search'],
    priority: 25,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-formula-helper-documenter',
    description: 'Browse, copy, and insert local Saved Search formulas.',
    featureId: 'formula-helper-documenter',
    groupKey: 'saved-searches',
    iconKey: 'braces',
    id: 'saved-search-formula-library',
    kind: 'feature',
    label: 'Formula Library',
    pageTypes: ['saved-search'],
    priority: 26,
    riskLevel: 'write',
    section: 'tools',
  },
  {
    commandId: 'open-saved-search-exporter',
    description: 'Generate a saved-search SuiteScript scaffold.',
    featureId: 'saved-search-exporter',
    groupKey: 'saved-searches',
    iconKey: 'file-code',
    id: 'saved-search-exporter',
    kind: 'feature',
    label: 'Saved Search Exporter',
    pageTypes: ['saved-search'],
    priority: 30,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-visible-table-exporter',
    description: 'Export bounded visible tables as JSON, CSV, Markdown, XLSX, or XLS.',
    featureId: 'visible-table-exporter',
    groupKey: 'saved-searches',
    iconKey: 'table',
    id: 'visible-table-exporter',
    kind: 'feature',
    label: 'Visible Tables',
    pageTypes: ['saved-search'],
    priority: 40,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-suiteql-query-visualizer',
    description: 'Analyze, format, lint and preview SuiteQL queries with SuiteScript 2.1 code generation.',
    featureId: 'suiteql-query-visualizer',
    groupKey: 'developer-tools',
    iconKey: 'database',
    id: 'suiteql-query-visualizer',
    isAvailable: (context) => !context.customtype,
    kind: 'feature',
    label: 'SuiteQL Visualizer',
    pageTypes: ['record', 'suiteql', 'workbook', 'dataset'],
    priority: 18,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    description: 'Keep result and sublist headers visible while scrolling.',
    featureId: 'fixed-sublist-headers',
    groupKey: 'qol',
    iconKey: 'panel',
    id: 'fixed-sublist-headers',
    kind: 'feature',
    label: 'Fixed Headers',
    pageTypes: ['saved-search'],
    priority: 50,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    description: 'Use focus-mode saved-search filter collapse and chrome controls.',
    featureId: 'focus-mode',
    groupKey: 'qol',
    iconKey: 'panel',
    id: 'focus-mode',
    kind: 'feature',
    label: 'Focus Mode',
    pageTypes: ['saved-search'],
    priority: 60,
    riskLevel: 'read',
    section: 'tools',
  },
  {
    commandId: 'open-script-analyzer',
    description: 'Analyze pasted or visible SuiteScript locally.',
    featureId: 'script-analyzer-lite',
    groupKey: 'developer-tools',
    iconKey: 'file-code',
    id: 'script-analyzer-lite',
    kind: 'feature',
    label: 'Script Analyzer',
    pageTypes: ['script'],
    priority: 10,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-script-id-auditor',
    description: 'Find visible script and customization IDs.',
    featureId: 'script-id-auditor',
    groupKey: 'developer-tools',
    iconKey: 'search',
    id: 'script-id-auditor',
    kind: 'feature',
    label: 'Script ID Auditor',
    pageTypes: ['script'],
    priority: 20,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-script-deployment-url-helper',
    description: 'Inspect Suitelet/RESTlet deployment URLs safely.',
    featureId: 'script-deployment-url-helper',
    groupKey: 'developer-tools',
    iconKey: 'route',
    id: 'script-deployment-url-helper',
    kind: 'feature',
    label: 'Deployment URLs',
    pageTypes: ['script'],
    priority: 30,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-suitescript-visible-file-search',
    description: 'Search visible SuiteScript source blocks.',
    featureId: 'suitescript-visible-file-search',
    groupKey: 'developer-tools',
    iconKey: 'file-search',
    id: 'suitescript-visible-file-search',
    kind: 'feature',
    label: 'Visible File Search',
    pageTypes: ['script'],
    priority: 40,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-suite-runner-gated',
    description: t('quickActionSuiteRunnerDescription', 'Run account-scoped SuiteQL or SuiteScript after technical validation and audit.'),
    featureId: 'suite-runner-gated',
    groupKey: 'developer-tools',
    iconKey: 'terminal',
    id: 'suite-runner-gated',
    kind: 'feature',
    label: 'SuiteRunner',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 55,
    riskLevel: 'debug',
    section: 'tools',
  },
  {
    commandId: 'open-script-log-exporter',
    description: 'Export visible script/log tables.',
    featureId: 'script-log-exporter',
    groupKey: 'developer-tools',
    iconKey: 'table',
    id: 'script-log-exporter',
    kind: 'feature',
    label: 'Script Logs',
    pageTypes: ['script'],
    priority: 50,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    commandId: 'open-excel-export-styler',
    description: 'Export visible table with styled headers and auto-fit columns.',
    featureId: 'excel-export-styler',
    groupKey: 'developer-tools',
    iconKey: 'table',
    id: 'excel-export-styler',
    kind: 'feature',
    label: 'Styled Excel',
    pageTypes: ['record', 'script', 'dataset', 'unknown'],
    priority: 105,
    riskLevel: 'export',
    section: 'tools',
  },
  {
    description: 'Open this page in the Production account.',
    groupKey: 'navigation',
    iconKey: 'route',
    id: 'open-in-production',
    kind: 'open-url',
    label: 'Open in Production',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 92,
    resolveUrl: (context) => resolveSiblingEnvironmentUrl(context.url, 'prd'),
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Open this page in Sandbox 1 (SB1).',
    groupKey: 'navigation',
    iconKey: 'route',
    id: 'open-in-sandbox',
    kind: 'open-url',
    label: 'Open in Sandbox',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 93,
    resolveUrl: (context) => resolveSiblingEnvironmentUrl(context.url, 'sb1'),
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Open this page in Sandbox 2 (SB2).',
    groupKey: 'navigation',
    iconKey: 'route',
    id: 'open-in-sandbox-2',
    kind: 'open-url',
    label: 'Open in Sandbox 2',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 94,
    resolveUrl: (context) => resolveSiblingEnvironmentUrl(context.url, 'sb2'),
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Copy the current page URL.',
    groupKey: 'navigation',
    iconKey: 'clipboard',
    id: 'copy-current-url',
    kind: 'copy-current-url',
    label: 'Copy URL',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 95,
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Copy account, environment, UI mode, and page type as JSON.',
    groupKey: 'navigation',
    iconKey: 'braces',
    id: 'copy-page-context',
    kind: 'copy-page-context',
    label: 'Copy Page Context',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 100,
    riskLevel: 'read',
    section: 'navigation',
  },
  {
    description: 'Open the full searchable Command Center.',
    featureId: 'command-palette',
    groupKey: 'navigation',
    iconKey: 'command',
    id: 'search-all-commands',
    kind: 'open-command-center',
    label: 'Search all commands...',
    pageTypes: ['home', 'record', 'saved-search', 'script', 'dataset', 'workbook', 'suiteql', 'unknown'],
    priority: 999,
    riskLevel: 'export',
    section: 'navigation',
  },
];

function isFeatureExplicitlyEnabled(featureId: string | undefined, options: QuickActionOptions): boolean {
  if (!featureId) return false;
  const enabled = options.enabledFeatureIds;
  if (!enabled) return false;
  return enabled instanceof Set ? enabled.has(featureId) : enabled.includes(featureId);
}

function canShowAction(action: QuickActionDefinition, context: QuickActionContext, options: QuickActionOptions): boolean {
  if (!action.pageTypes.includes(context.pageType)) return false;
  if (action.kind === 'open-record-xml') {
    try {
      // NetSuite Next does not support the legacy &xml=t URL parameter; hide the action on Next routes.
      if (new URL(context.url).pathname.startsWith('/next/')) return false;
    } catch {
      return false;
    }
  }
  if (action.requiresRecordId && !context.recordId) return false;
  if (action.isAvailable && !action.isAvailable(context)) return false;
  if (action.requiresTransaction && !context.isTransaction) return false;
  if (action.recordFamilies && !action.recordFamilies.includes(context.recordFamily)) return false;
  if (action.requiresUrlParams?.some((param) => {
    if (param === 'id') return !context.recordId;
    if (param === 'rectype') return !context.rectype;
    if (param === 'customtype') return !context.customtype;
    return true;
  })) return false;
  if (action.kind === 'open-url' && !action.resolveUrl?.(context)) return false;
  if (isHighRiskLevel(action.riskLevel)) return isFeatureExplicitlyEnabled(action.featureId, options);
  return true;
}

export function getContextualQuickActions(
  url: string,
  root: ParentNode = document,
  options: QuickActionOptions = {},
): QuickActionDefinition[] {
  const context = getQuickActionContext(url, root);
  const limit = Math.max(1, Math.min(10, Math.round(options.limit ?? DEFAULT_LIMIT)));

  const visible = quickActionDefinitions
    .filter((action) => action.kind !== 'open-command-center')
    .filter((action) => canShowAction(action, context, options))
    .sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label));
  const priorityActions = visible.filter((action) => action.priorityAction);
  const remaining = visible.filter((action) => !action.priorityAction).slice(0, Math.max(0, limit - priorityActions.length));
  return [...priorityActions, ...remaining]
    .sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label));
}

export function getSearchAllCommandsAction(): QuickActionDefinition {
  return quickActionDefinitions.find((action) => action.kind === 'open-command-center')!;
}
