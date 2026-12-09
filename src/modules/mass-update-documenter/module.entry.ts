import { escapeMarkdown, normalizeText as cleanText } from '../../core/utils/text';
import { getDocumentForRoot as documentForRoot } from '../../core/dom/document';
import { getVisibleText, isVisibleElement as isVisibleElementCore } from '../../core/dom/visible';
import type { FeatureEntry } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { getVisibleTableCaption, getVisibleTableHeaders, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton } from '../../core/ui-kit/content';

export const MASS_UPDATE_FIELD_LIMIT = 500;
export const MASS_UPDATE_TABLE_SCAN_LIMIT = 200;
export const MASS_UPDATE_TABLE_LIMIT = 50;
export const MASS_UPDATE_ROW_LIMIT = 5_000;
export const MASS_UPDATE_VALUE_LENGTH_LIMIT = 2_000;

export type MassUpdatePageKind = 'list' | 'result' | 'setup' | 'status' | 'unsupported';

export interface MassUpdateField {
  id: string;
  label: string;
  value: string;
}

export interface MassUpdateReport {
  capturedFieldCount: number;
  capturedRowCount: number;
  capturedTableCount: number;
  exportable: boolean;
  fieldLimit: number;
  fields: MassUpdateField[];
  isLikelyMassUpdatePage: boolean;
  pageKind: MassUpdatePageKind;
  rowLimit: number;
  tableLimit: number;
  tables: DomTableSnapshot[];
  title: string;
  totalRelevantFieldCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
}

const MASS_UPDATE_KEYWORDS = [
  'mass update',
  'bulk',
  'criteria',
  'filter',
  'field',
  'record type',
  'records',
  'result',
  'status',
  'update',
  'value',
];

const sensitivePattern = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;
const ownedSelector = '#nsp-command-center, [data-nsp-workbench-host], [data-nsp-command-center-host], [data-nsp-overlay-portal]';

const sanitizeMassUpdateValue = createVisibleTextSanitizer({ limit: MASS_UPDATE_VALUE_LENGTH_LIMIT });

function looksMassUpdateRelated(value: string): boolean {
  const lower = value.toLowerCase();
  return MASS_UPDATE_KEYWORDS.some((keyword) => lower.includes(keyword.replace(/\s+/g, ' ')));
}

function titleForRoot(root: ParentNode): string {
  return sanitizeMassUpdateValue(documentForRoot(root)?.title);
}

const isVisibleElement = (element: HTMLElement): boolean => isVisibleElementCore(element, ownedSelector);
const visibleText = (element: HTMLElement | null | undefined): string => getVisibleText(element, sanitizeMassUpdateValue, ownedSelector);

function visibleHeading(root: ParentNode): string {
  const heading = Array.from(
    root.querySelectorAll<HTMLElement>('h1, h2, .uir-page-title-firstline, .pt_title'),
  ).find(isVisibleElement);
  return visibleText(heading);
}

function isNetSuiteNoticeOrError(root: ParentNode): boolean {
  const title = titleForRoot(root).toLowerCase();
  if (title !== 'notice') return false;
  const body = cleanText(documentForRoot(root)?.body?.textContent ?? root.textContent).toLowerCase();
  return /page not found|go back|permission violation|unexpected error|you do not have permission/.test(body);
}

export function detectMassUpdatePageKind(root: ParentNode, url: string): MassUpdatePageKind {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'unsupported';
  }
  if (
    parsed.protocol !== 'https:' ||
    !isNetSuiteHostname(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    isNetSuiteNoticeOrError(root)
  ) return 'unsupported';

  const path = parsed.pathname.toLowerCase();
  if (!path.startsWith('/app/common/bulk/')) return 'unsupported';
  const file = path.split('/').at(-1) ?? '';
  if (/^(?:bulkstatus|massupdatestatus|massupdstatus)\.nl$/.test(file)) return 'status';
  if (/^(?:bulkresult|massupdateresult|massupdresult)\.nl$/.test(file)) return 'result';
  if (/^(?:bulklist|massupdatelist|massupdlist)\.nl$/.test(file)) return 'list';
  if (/^(?:bulkprocessing|bulkupdate|massupdate|massupd)\.nl$/.test(file)) return 'setup';

  const titleAndHeading = `${titleForRoot(root)} ${visibleHeading(root)}`;
  return looksMassUpdateRelated(titleAndHeading) ? 'setup' : 'unsupported';
}

function collectMassUpdateFields(root: ParentNode): MassUpdateField[] {
  return resolveNetSuiteUiAdapter(root).collectFields()
    .filter((field) => field.fieldKind !== 'hidden')
    .filter((field) => isVisibleElement(field.labelElement) && (!field.valueElement || isVisibleElement(field.valueElement)))
    .map((field) => {
      const wrapperLabel = cleanText(
        field.labelElement.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label]')?.getAttribute('data-nsps-label'),
      );
      return {
        id: sanitizeMassUpdateValue(field.id),
        label: sanitizeMassUpdateValue(wrapperLabel || field.label),
        value: sanitizeMassUpdateValue(field.value),
      };
    })
    .filter((field) => !sensitivePattern.test(`${field.id} ${field.label}`))
    .filter((field) => looksMassUpdateRelated(`${field.id} ${field.label} ${field.value}`))
    .sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
}

const tableCaption = (table: HTMLTableElement, index: number): string => getVisibleTableCaption(table, index, sanitizeMassUpdateValue);
const tableHeaders = (table: HTMLTableElement) => getVisibleTableHeaders(table, isVisibleElement, visibleText);

function collectMassUpdateTables(root: ParentNode): {
  tables: DomTableSnapshot[];
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
} {
  const allTables = Array.from(root.querySelectorAll<HTMLTableElement>('table'));
  const scanned = allTables.slice(0, MASS_UPDATE_TABLE_SCAN_LIMIT);
  const relevant = scanned
    .filter(isVisibleElement)
    .map((table, index) => ({ table, caption: tableCaption(table, index), ...tableHeaders(table) }))
    .filter(({ caption, headers }) => looksMassUpdateRelated([caption, ...headers].join(' ')));
  const totalRelevantRowCount = relevant.reduce((count, item) => {
    const rows = Array.from(item.table.querySelectorAll<HTMLTableRowElement>('tr')).filter(isVisibleElement);
    return count + Math.max(0, rows.length - (item.hasHeader ? 1 : 0));
  }, 0);

  let remainingRows = MASS_UPDATE_ROW_LIMIT;
  const tables: DomTableSnapshot[] = [];
  for (const item of relevant.slice(0, MASS_UPDATE_TABLE_LIMIT)) {
    if (remainingRows <= 0) break;
    const retained = item.headers
      .map((header, index) => ({ header: header || `Column ${index + 1}`, index }))
      .filter(({ header }) => !sensitivePattern.test(header));
    if (!retained.length) continue;
    const allRows = Array.from(item.table.querySelectorAll<HTMLTableRowElement>('tr')).filter(isVisibleElement);
    const dataRows = item.hasHeader ? allRows.slice(1) : allRows;
    const rows = dataRows.slice(0, remainingRows).map((row) => {
      const cells = Array.from(row.querySelectorAll<HTMLElement>('td'));
      return retained.map(({ index }) => visibleText(cells[index]));
    }).filter((row) => row.some(Boolean));
    remainingRows -= rows.length;
    if (rows.length) {
      tables.push({ caption: item.caption, headers: retained.map(({ header }) => header), rows });
    }
  }
  return {
    tables,
    totalRelevantRowCount,
    totalRelevantTableCount: relevant.length,
    truncated:
      allTables.length > MASS_UPDATE_TABLE_SCAN_LIMIT ||
      relevant.length > MASS_UPDATE_TABLE_LIMIT ||
      totalRelevantRowCount > MASS_UPDATE_ROW_LIMIT,
  };
}

export function collectMassUpdateReport(root: ParentNode = document, url = location.href): MassUpdateReport {
  const pageKind = detectMassUpdatePageKind(root, url);
  const isLikelyMassUpdatePage = pageKind !== 'unsupported';
  const relevantFields = isLikelyMassUpdatePage ? collectMassUpdateFields(root) : [];
  const tableCollection = isLikelyMassUpdatePage
    ? collectMassUpdateTables(root)
    : { tables: [], totalRelevantRowCount: 0, totalRelevantTableCount: 0, truncated: false };
  const fields = relevantFields.slice(0, MASS_UPDATE_FIELD_LIMIT);
  const capturedRowCount = tableCollection.tables.reduce((count, table) => count + table.rows.length, 0);
  const values = [
    ...fields.flatMap((field) => [field.id, field.label, field.value]),
    ...tableCollection.tables.flatMap((table) => [table.caption, ...table.headers, ...table.rows.flat()]),
  ];
  const exportable = isLikelyMassUpdatePage && (fields.length > 0 || tableCollection.tables.length > 0);
  return {
    capturedFieldCount: fields.length,
    capturedRowCount,
    capturedTableCount: tableCollection.tables.length,
    exportable,
    fieldLimit: MASS_UPDATE_FIELD_LIMIT,
    fields,
    isLikelyMassUpdatePage,
    pageKind,
    rowLimit: MASS_UPDATE_ROW_LIMIT,
    tableLimit: MASS_UPDATE_TABLE_LIMIT,
    tables: tableCollection.tables,
    title: titleForRoot(root),
    totalRelevantFieldCount: relevantFields.length,
    totalRelevantRowCount: tableCollection.totalRelevantRowCount,
    totalRelevantTableCount: tableCollection.totalRelevantTableCount,
    truncated:
      relevantFields.length > MASS_UPDATE_FIELD_LIMIT ||
      tableCollection.truncated ||
      values.some((value) => value.length >= MASS_UPDATE_VALUE_LENGTH_LIMIT),
    url: sanitizeNetSuiteUrl(url),
    valueLengthLimit: MASS_UPDATE_VALUE_LENGTH_LIMIT,
  };
}

export function serializeMassUpdateReportToMarkdown(report: MassUpdateReport): string {
  const fieldRows = report.fields.map((field) =>
    `| ${escapeMarkdown(field.id)} | ${escapeMarkdown(field.label)} | ${escapeMarkdown(field.value)} |`,
  );
  return [
    '# Mass update documentation',
    '',
    `Source: ${report.url}`,
    `Title: ${report.title || 'unknown'}`,
    `Likely mass update page: ${report.isLikelyMassUpdatePage ? 'yes' : 'no'}`,
    `Page kind: ${report.pageKind}`,
    `Fields: ${report.capturedFieldCount} captured / ${report.totalRelevantFieldCount} detected (limit ${report.fieldLimit})`,
    `Tables: ${report.capturedTableCount} captured / ${report.totalRelevantTableCount} detected (limit ${report.tableLimit})`,
    `Rows: ${report.capturedRowCount} captured / ${report.totalRelevantRowCount} detected (limit ${report.rowLimit})`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    '## Fields',
    '',
    '| ID | Label | Value |',
    '| --- | --- | --- |',
    ...fieldRows,
    '',
    '## Tables',
    '',
    ...report.tables.map(serializeTableToMarkdown),
  ].join('\n');
}

function renderFieldTable(fields: MassUpdateField[]): HTMLElement {
  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>ID</th><th>Label</th><th>Value</th></tr></thead>';
  const body = document.createElement('tbody');
  for (const field of fields) {
    const row = document.createElement('tr');
    for (const value of [field.id, field.label, field.value]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  return table;
}

export function renderMassUpdateDocumenterPanel(
  container: HTMLElement,
  rootNode: ParentNode = document,
  url = location.href,
): void {
  const report = collectMassUpdateReport(rootNode, url);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = report.pageKind === 'unsupported'
    ? 'This is not a supported NetSuite Mass Update page.'
    : `${report.capturedFieldCount}/${report.totalRelevantFieldCount} mass-update field(s), ${report.capturedTableCount}/${report.totalRelevantTableCount} table(s), and ${report.capturedRowCount}/${report.totalRelevantRowCount} row(s) captured.`;

  const warning = document.createElement('p');
  warning.className = 'muted';
  warning.textContent = report.truncated
    ? `The visible export was truncated to ${report.fieldLimit} fields, ${report.tableLimit} tables, ${report.rowLimit} rows, and ${report.valueLengthLimit} characters per value.`
    : 'Visible DOM only; this module never previews, runs, saves, or submits the mass update.';

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  if (report.exportable) {
    appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2));
    appendCopyButton(toolbar, 'Copy Markdown', () => serializeMassUpdateReportToMarkdown(report));
  }

  root.append(summary, warning, toolbar, renderFieldTable(report.fields));
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'mass-update-documenter', context });
  },
  renderPanel(container, context) {
    const target = resolveFeatureContentTarget(
      context,
      container.ownerDocument,
      (pathname) => /\.nl$/i.test(pathname),
    );
    renderMassUpdateDocumenterPanel(container, target.contentDocument, target.expectedUrl);
  },
};

export default entry;
