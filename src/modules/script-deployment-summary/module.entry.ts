import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { escapeCsv as csvEscape, escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import type { NetSuiteFieldKind } from '../../core/netsuite/dom-fields';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { collectDomTables, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import type { NetSuiteUiMode } from '../../core/netsuite/ui-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton, appendMetric } from '../../core/ui-kit/content';

export const SCRIPT_DEPLOYMENT_FIELD_LIMIT = 200;
export const SCRIPT_DEPLOYMENT_TABLE_LIMIT = 50;
export const SCRIPT_DEPLOYMENT_ROW_LIMIT = 5000;

export type ScriptDeploymentPageKind = 'script' | 'deployment' | 'unsupported';

export interface ScriptDeploymentField {
  fieldKind: NetSuiteFieldKind;
  id: string;
  label: string;
  uiMode: NetSuiteUiMode;
  value: string;
}

export interface ScriptDeploymentEntry {
  cells: Record<string, string>;
  deployed: string;
  deploymentId: string;
  eventType: string;
  executionContext: string;
  logLevel: string;
  row: number;
  scriptId: string;
  section: string;
  status: string;
  title: string;
}

export interface ScriptDeploymentStatusCount {
  count: number;
  status: string;
}

export interface ScriptDeploymentSummaryReport {
  capturedFieldCount: number;
  capturedRowCount: number;
  entries: ScriptDeploymentEntry[];
  fieldLimit: number;
  fields: ScriptDeploymentField[];
  isLikelyScriptDeploymentPage: boolean;
  pageKind: ScriptDeploymentPageKind;
  rowLimit: number;
  statusCounts: ScriptDeploymentStatusCount[];
  tableLimit: number;
  tables: DomTableSnapshot[];
  totalRelevantFieldCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
  url: string;
}

const importantFieldPattern = /(script|deployment|status|log|event|owner|execute|audience|parameter|queue|priority|schedule|record.?type|file|api.?version|release)/i;
const relevantTablePattern = /\b(script|deployment|parameter|audience|status|log|execution|context|schedule|queue|priority|role|employee|subsidiary|event)\b/i;
const sensitivePattern = /(password|secret|token|credential|private.?key|certificate)/i;

const sanitizeScriptDeploymentValue = createVisibleTextSanitizer();

export function detectScriptDeploymentPageKind(url: string): ScriptDeploymentPageKind {
  try {
    const parsed = new URL(url);
    if (!isNetSuiteHostname(parsed.hostname)) return 'unsupported';
    const path = parsed.pathname.toLowerCase();
    if (path.endsWith('/app/common/scripting/script.nl')) return 'script';
    if (
      path.endsWith('/app/common/scripting/scriptrecord.nl') ||
      path.endsWith('/app/common/scripting/scriptdeployment.nl')
    ) {
      return 'deployment';
    }
  } catch {
    return 'unsupported';
  }
  return 'unsupported';
}

function collectRelevantFields(root: ParentNode): ScriptDeploymentField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => field.fieldKind !== 'hidden')
    .filter((field) => importantFieldPattern.test(`${field.id} ${field.label}`))
    .filter((field) => !sensitivePattern.test(`${field.id} ${field.label}`))
    .map((field) => ({
      fieldKind: field.fieldKind,
      id: field.id,
      label: cleanText(field.label),
      uiMode: field.uiMode,
      value: sanitizeScriptDeploymentValue(field.value),
    }))
    .filter((field) => field.label || field.value)
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
}

function sanitizeTable(table: DomTableSnapshot): DomTableSnapshot | undefined {
  const retainedIndexes = table.headers
    .map((header, index) => ({ header: cleanText(header) || `Column ${index + 1}`, index }))
    .filter(({ header }) => !sensitivePattern.test(header));
  if (!retainedIndexes.length) return undefined;

  const rows = table.rows
    .map((row) => retainedIndexes.map(({ index }) => sanitizeScriptDeploymentValue(row[index] ?? '')))
    .filter((row) => row.some(Boolean));
  if (!rows.length) return undefined;

  return {
    caption: sanitizeScriptDeploymentValue(table.caption),
    headers: retainedIndexes.map(({ header }) => header),
    rows,
  };
}

export function collectScriptDeploymentTables(root: ParentNode = document): DomTableSnapshot[] {
  return collectDomTables(root)
    .filter((table) => relevantTablePattern.test([table.caption, ...table.headers].join(' ')))
    .map(sanitizeTable)
    .filter((table): table is DomTableSnapshot => Boolean(table));
}

function boundTables(tables: readonly DomTableSnapshot[]): {
  tables: DomTableSnapshot[];
  totalRelevantRowCount: number;
  truncated: boolean;
} {
  const totalRelevantRowCount = tables.reduce((count, table) => count + table.rows.length, 0);
  let remainingRows = SCRIPT_DEPLOYMENT_ROW_LIMIT;
  const bounded = tables.slice(0, SCRIPT_DEPLOYMENT_TABLE_LIMIT)
    .map((table) => {
      const rows = table.rows.slice(0, Math.max(0, remainingRows));
      remainingRows -= rows.length;
      return { caption: table.caption, headers: [...table.headers], rows: rows.map((row) => [...row]) };
    })
    .filter((table) => table.rows.length > 0);

  return {
    tables: bounded,
    totalRelevantRowCount,
    truncated: tables.length > bounded.length || totalRelevantRowCount > SCRIPT_DEPLOYMENT_ROW_LIMIT,
  };
}

function uniqueHeaderKeys(headers: readonly string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((header, index) => {
    const base = cleanText(header) || `Column ${index + 1}`;
    const key = base.toLocaleLowerCase('en-US');
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function firstMatchingCell(cells: Record<string, string>, patterns: readonly RegExp[]): string {
  for (const pattern of patterns) {
    const key = Object.keys(cells).find((header) => pattern.test(header));
    if (key) return cells[key] ?? '';
  }
  return '';
}

export function normalizeScriptDeploymentEntries(tables: readonly DomTableSnapshot[]): ScriptDeploymentEntry[] {
  const entries: ScriptDeploymentEntry[] = [];
  for (const table of tables) {
    const headers = uniqueHeaderKeys(table.headers);
    table.rows.forEach((row, rowIndex) => {
      const cells = Object.fromEntries(headers.map((header, index) => [header, cleanText(row[index])]));
      entries.push({
        cells,
        deployed: firstMatchingCell(cells, [/\bdeployed\b/i, /\benabled\b/i]),
        deploymentId: firstMatchingCell(cells, [/deployment.*(?:script )?id/i, /\bdeploy id\b/i]),
        eventType: firstMatchingCell(cells, [/\bevent(?: type)?\b/i, /\btrigger\b/i]),
        executionContext: firstMatchingCell(cells, [/execution context/i, /^context$/i]),
        logLevel: firstMatchingCell(cells, [/log level/i]),
        row: rowIndex + 1,
        scriptId: firstMatchingCell(cells, [/script.*id/i]),
        section: table.caption,
        status: firstMatchingCell(cells, [/\bstatus\b/i, /release status/i]),
        title: firstMatchingCell(cells, [/\btitle\b/i, /\bname\b/i, /\bscript\b/i, /\bdeployment\b/i]) || cleanText(row[0]),
      });
    });
  }
  return entries;
}

function countStatuses(entries: readonly ScriptDeploymentEntry[]): ScriptDeploymentStatusCount[] {
  const counts = new Map<string, ScriptDeploymentStatusCount>();
  for (const entry of entries) {
    const status = cleanText(entry.status);
    if (!status) continue;
    const key = status.toLocaleLowerCase('en-US');
    const current = counts.get(key);
    counts.set(key, { count: (current?.count ?? 0) + 1, status: current?.status ?? status });
  }
  return [...counts.values()].sort((left, right) => right.count - left.count || left.status.localeCompare(right.status));
}

export function buildScriptDeploymentSummaryReport(
  root: ParentNode = document,
  url = location.href,
): ScriptDeploymentSummaryReport {
  const pageKind = detectScriptDeploymentPageKind(url);
  const isLikelyScriptDeploymentPage = pageKind !== 'unsupported';
  const relevantFields = isLikelyScriptDeploymentPage ? collectRelevantFields(root) : [];
  const relevantTables = isLikelyScriptDeploymentPage ? collectScriptDeploymentTables(root) : [];
  const boundedTables = boundTables(relevantTables);
  const fields = relevantFields.slice(0, SCRIPT_DEPLOYMENT_FIELD_LIMIT);
  const entries = normalizeScriptDeploymentEntries(boundedTables.tables);

  return {
    capturedFieldCount: fields.length,
    capturedRowCount: entries.length,
    entries,
    fieldLimit: SCRIPT_DEPLOYMENT_FIELD_LIMIT,
    fields,
    isLikelyScriptDeploymentPage,
    pageKind,
    rowLimit: SCRIPT_DEPLOYMENT_ROW_LIMIT,
    statusCounts: countStatuses(entries),
    tableLimit: SCRIPT_DEPLOYMENT_TABLE_LIMIT,
    tables: boundedTables.tables,
    totalRelevantFieldCount: relevantFields.length,
    totalRelevantRowCount: boundedTables.totalRelevantRowCount,
    totalRelevantTableCount: relevantTables.length,
    truncated: boundedTables.truncated || relevantFields.length > SCRIPT_DEPLOYMENT_FIELD_LIMIT,
    url: sanitizeNetSuiteUrl(url),
  };
}

function renderFieldsMarkdown(fields: readonly ScriptDeploymentField[]): string {
  if (!fields.length) return '_No relevant visible script/deployment fields detected._';
  return [
    '| Field | ID | Kind | UI | Value |',
    '| --- | --- | --- | --- | --- |',
    ...fields.map((field) =>
      `| ${escapeMarkdown(field.label)} | \`${escapeMarkdown(field.id)}\` | ${field.fieldKind} | ${field.uiMode} | ${escapeMarkdown(field.value)} |`,
    ),
  ].join('\n');
}

function renderStatusCountsMarkdown(counts: readonly ScriptDeploymentStatusCount[]): string {
  if (!counts.length) return '_No explicit status column detected._';
  return [
    '| Status | Visible rows |',
    '| --- | ---: |',
    ...counts.map((item) => `| ${escapeMarkdown(item.status)} | ${item.count} |`),
  ].join('\n');
}

export function serializeScriptDeploymentSummaryMarkdown(report: ScriptDeploymentSummaryReport): string {
  return [
    '# NetSuite script/deployment summary',
    '',
    `Source: ${report.url}`,
    `Page kind: ${report.pageKind}`,
    `Visible fields: ${report.capturedFieldCount}/${report.totalRelevantFieldCount}`,
    `Visible related tables: ${report.tables.length}/${report.totalRelevantTableCount}`,
    `Captured rows: ${report.capturedRowCount}/${report.totalRelevantRowCount}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Visible metadata',
    '',
    renderFieldsMarkdown(report.fields),
    '',
    '## Visible status summary',
    '',
    renderStatusCountsMarkdown(report.statusCounts),
    '',
    ...report.tables.map(serializeTableToMarkdown),
  ].join('\n\n');
}

export function serializeScriptDeploymentSummaryCsv(
  report: Pick<ScriptDeploymentSummaryReport, 'entries'>,
): string {
  const detailHeaders = [...new Set(report.entries.flatMap((entry) => Object.keys(entry.cells)))];
  const headers = ['section', 'row', ...detailHeaders];
  return [
    headers.map(csvEscape).join(','),
    ...report.entries.map((entry) => [
      entry.section,
      entry.row,
      ...detailHeaders.map((header) => entry.cells[header] ?? ''),
    ].map(csvEscape).join(',')),
  ].join('\n');
}

export function renderScriptDeploymentSummaryPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const target = resolveFeatureContentTarget(
    context,
    container.ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const report = buildScriptDeploymentSummaryReport(target.contentDocument, target.expectedUrl);
  const root = document.createElement('div');

  if (!report.isLikelyScriptDeploymentPage) {
    appendMetric(root, 'Script/deployment page', 'Not detected. Open a visible NetSuite script or deployment page.');
    container.textContent = '';
    container.append(root);
    return;
  }

  appendMetric(root, 'Page kind', report.pageKind);
  appendMetric(root, 'Visible metadata fields', `${report.capturedFieldCount}/${report.totalRelevantFieldCount}`);
  appendMetric(root, 'Related tables', `${report.tables.length}/${report.totalRelevantTableCount}`);
  appendMetric(root, 'Captured rows', `${report.capturedRowCount}/${report.totalRelevantRowCount}`);
  appendMetric(root, 'Distinct status values', report.statusCounts.length);
  if (report.truncated) {
    appendMetric(
      root,
      'Capture warning',
      `Visible export is bounded to ${SCRIPT_DEPLOYMENT_FIELD_LIMIT} fields, ${SCRIPT_DEPLOYMENT_TABLE_LIMIT} tables, and ${SCRIPT_DEPLOYMENT_ROW_LIMIT} rows.`,
    );
  }

  const toolbar = document.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeScriptDeploymentSummaryMarkdown(report));
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
  appendCopyButton(toolbar, 'Copy CSV', () => serializeScriptDeploymentSummaryCsv(report));

  const textarea = document.createElement('textarea');
  textarea.rows = 18;
  textarea.readOnly = true;
  textarea.value = serializeScriptDeploymentSummaryMarkdown(report);
  root.append(toolbar, textarea);
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-deployment-summary', context });
  },
  renderPanel(container, context) {
    renderScriptDeploymentSummaryPanel(container, context);
  },
};

export default entry;
