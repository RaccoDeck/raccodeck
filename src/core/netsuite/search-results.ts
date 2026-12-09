import { getNetSuiteUrlContext } from './detector';
import { buildExportFilename, sanitizeFilenamePart } from '../export/filenames';
import { readSavedSearchRouteContext } from './saved-search-context';
import { serializeWorksheetsToExcelHtml, type ExcelHtmlWorksheet } from '../export/excel-html';
import { serializeWorksheetsToXlsx, XLSX_MIME_TYPE } from '../export/xlsx';
import { downloadBinaryFile, downloadTextFile } from '../export/download';
import { sanitizeNetSuiteUrl } from './url-sanitization';

export const SAVED_SEARCH_TABLE_SCAN_LIMIT = 200;
export const SAVED_SEARCH_COLUMN_LIMIT = 200;
export const SAVED_SEARCH_ROW_LIMIT = 5_000;
export const SAVED_SEARCH_VALUE_LENGTH_LIMIT = 2_000;

export interface SavedSearchResultColumn {
  id?: string;
  identifierSource?: SavedSearchResultColumnIdentifierSource;
  index: number;
  label: string;
  renderedIdentifier?: string;
  sort?: string;
  summary?: string;
}

export type SavedSearchResultColumnIdentifierSource =
  | 'data-ns-column-id'
  | 'data-column-id'
  | 'data-fieldid'
  | 'data-field-id'
  | 'data-nsps-id'
  | 'element-id'
  | 'derived-label-index';

export interface SavedSearchResultInspection {
  columns: SavedSearchResultColumn[];
  context: ReturnType<typeof getNetSuiteUrlContext>;
  resultTableFound: boolean;
  url: string;
}

export interface SavedSearchResultRow {
  cells: string[];
  index: number;
  valuesByColumn: Record<string, string>;
}

export interface SavedSearchResultExport {
  capturedColumnCount: number;
  capturedRowCount: number;
  columnLimit: number;
  columns: SavedSearchResultColumn[];
  context: ReturnType<typeof getNetSuiteUrlContext>;
  resultTableFound: boolean;
  rowLimit: number;
  rows: SavedSearchResultRow[];
  tableScanLimit: number;
  totalRelevantColumnCount: number;
  totalRelevantRowCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
}

const SENSITIVE_COLUMN_PATTERN = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;
const OWNED_SELECTOR = '#nsp-command-center, [data-nsp-command-center], [data-nsp-command-center-host], [data-nsp-workbench], [data-nsp-workbench-host], [data-nsp-overlay-portal], [id^="nsp-"]';

function textOf(element: HTMLElement): string {
  return (element.textContent ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => sanitizeNetSuiteUrl(candidate))
    .slice(0, SAVED_SEARCH_VALUE_LENGTH_LIMIT);
}

function rawTextOf(element: HTMLElement): string {
  return (element.textContent ?? '').trim().replace(/\s+/g, ' ');
}

function isVisibleElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.matches(OWNED_SELECTOR)) return false;
    if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(current.getAttribute('style') ?? '')) return false;
    if (current.id || current.classList.length > 0) {
      const style = current.ownerDocument.defaultView?.getComputedStyle(current);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    }
  }
  return true;
}

function sanitizeSourceUrl(urlLike: string): string {
  try {
    const parsed = new URL(urlLike);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return '';
    for (const param of [
      'whence',
      'ns-at',
      'e',
      'scrollid',
      'cmid',
      'noNextRedirect',
      'classicIframe',
      'traceId',
      'spanId',
      'nextPostResponseKey',
    ]) parsed.searchParams.delete(param);
    return sanitizeNetSuiteUrl(parsed.toString());
  } catch {
    return '';
  }
}

function sanitizeAttribute(value: string | null | undefined): string | undefined {
  const sanitized = (value ?? '').trim().replace(/\s+/g, ' ').slice(0, SAVED_SEARCH_VALUE_LENGTH_LIMIT);
  return sanitized || undefined;
}

function headerLabelOf(element: HTMLElement): string {
  return (element.getAttribute('data-label') ?? element.getAttribute('data-nsps-label') ?? textOf(element))
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, SAVED_SEARCH_VALUE_LENGTH_LIMIT);
}

function getColumnId(column: HTMLElement, label: string, index: number): string | undefined {
  const explicit =
    column.getAttribute('data-ns-column-id') ??
    column.getAttribute('data-column-id') ??
    column.getAttribute('data-fieldid') ??
    column.getAttribute('data-field-id');
  if (explicit) return explicit.toLowerCase();

  const nspsId = column.getAttribute('data-nsps-id');
  const nspsColumnId = nspsId?.match(/^columnheader__(.+)$/i)?.[1];
  if (nspsColumnId && nspsColumnId.toLowerCase() !== 'null') return nspsColumnId.toLowerCase();

  const fromId = column.id
    ?.replace(/(_fs_lbl|_lbl|_uir_label|_header|_col|_sort)$/gi, '')
    .replace(/^custpage_/i, '')
    .toLowerCase();
  if (fromId && !/^div__lab\d+$/i.test(fromId)) return fromId;

  const normalizedLabel = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return normalizedLabel ? `${normalizedLabel}_${index + 1}` : undefined;
}

function getColumnIdentifierEvidence(column: HTMLElement, label: string, index: number): Pick<SavedSearchResultColumn, 'id' | 'identifierSource' | 'renderedIdentifier'> {
  const id = getColumnId(column, label, index);
  const attributes = ['data-ns-column-id', 'data-column-id', 'data-fieldid', 'data-field-id'] as const;
  const selectedAttribute = attributes.find((attribute) => column.getAttribute(attribute) !== null);
  const explicit = selectedAttribute ? column.getAttribute(selectedAttribute) : null;
  if (selectedAttribute && explicit) return { id, identifierSource: selectedAttribute, renderedIdentifier: explicit };

  const nspsId = column.getAttribute('data-nsps-id');
  const nspsColumnId = nspsId?.match(/^columnheader__(.+)$/i)?.[1];
  if (nspsColumnId && nspsColumnId.toLowerCase() !== 'null') {
    return { id, identifierSource: 'data-nsps-id', renderedIdentifier: nspsId };
  }

  const fromId = column.id
    ?.replace(/(_fs_lbl|_lbl|_uir_label|_header|_col|_sort)$/gi, '')
    .replace(/^custpage_/i, '')
    .toLowerCase();
  if (fromId && !/^div__lab\d+$/i.test(fromId)) {
    return { id, identifierSource: 'element-id', renderedIdentifier: column.id };
  }

  return id ? { id, identifierSource: 'derived-label-index', renderedIdentifier: id } : {};
}

function isLikelyResultTable(table: HTMLElement): boolean {
  if (isExplicitResultTable(table)) return true;
  if (isDefinitionOrCriteriaTable(table)) return false;
  return table.querySelectorAll('thead th, tr:first-child th, [role="columnheader"]').length >= 2;
}

function isExplicitResultTable(table: HTMLElement): boolean {
  return table.matches('#div__body, #div__bodytab, .uir-list-body, .uir-list-table, table[id*="div__body"], table[id*="results"]');
}

function isDefinitionOrCriteriaTable(table: HTMLElement): boolean {
  const haystack = [
    table.id,
    table.getAttribute('aria-label') ?? '',
    table.getAttribute('data-label') ?? '',
    table.tagName.toUpperCase() === 'TABLE'
      ? (table as HTMLTableElement).caption?.textContent ?? ''
      : '',
    ...Array.from(table.querySelectorAll<HTMLElement>('thead th, tr:first-child th')).map(textOf),
  ].join(' ').toLowerCase();
  return /\b(criteria|filter|operator|available filters|results columns|search fields)\b/.test(haystack);
}

function findSavedSearchResultTable(root: ParentNode = document): HTMLElement | null {
  const tables = Array.from(root.querySelectorAll<HTMLElement>('table'))
    .slice(0, SAVED_SEARCH_TABLE_SCAN_LIMIT)
    .filter(isVisibleElement);
  const grid = root.querySelector<HTMLElement>('[role="grid"], [data-ns-search-results]');
  return tables.find(isExplicitResultTable) ?? tables.find(isLikelyResultTable) ?? (grid && isVisibleElement(grid) ? grid : null);
}

function collectSavedSearchColumnEvidence(table: HTMLElement): {
  columns: SavedSearchResultColumn[];
  sourceIndexes: number[];
  totalRelevantColumnCount: number;
  truncated: boolean;
} {
  const headers = Array.from(
    table.querySelectorAll<HTMLElement>(
      [
        'thead th',
        'thead td.uir-list-header-td',
        'thead [data-nsps-type="columnheader"]',
        'tr:first-child th',
        'tr:first-child td.uir-list-header-td',
        'tr:first-child [data-nsps-type="columnheader"]',
        '[role="columnheader"]',
        '[data-ns-column-id]',
        '[data-column-id]',
        '[data-nsps-id^="columnheader__"]',
      ].join(', '),
    ),
  );
  const seen = new Set<string>();
  const columns: SavedSearchResultColumn[] = [];
  const sourceIndexes: number[] = [];
  let totalRelevantColumnCount = 0;
  let valueWasTruncated = false;

  for (const [sourceIndex, header] of headers.entries()) {
    if (!isVisibleElement(header)) continue;
    const label = headerLabelOf(header);
    if (!label) continue;

    const identifierEvidence = getColumnIdentifierEvidence(header, label, sourceIndex);
    const { id } = identifierEvidence;
    if (SENSITIVE_COLUMN_PATTERN.test(`${id ?? ''} ${label}`)) continue;
    const key = `${id ?? ''}:${label}`;
    if (seen.has(key)) continue;

    seen.add(key);
    totalRelevantColumnCount += 1;
    if (rawTextOf(header).length > SAVED_SEARCH_VALUE_LENGTH_LIMIT) valueWasTruncated = true;
    if (columns.length < SAVED_SEARCH_COLUMN_LIMIT) {
      sourceIndexes.push(sourceIndex);
      columns.push({
        id,
        ...identifierEvidence,
        index: columns.length,
        label,
        sort: sanitizeAttribute(header.getAttribute('aria-sort') ?? header.getAttribute('data-sort')),
        summary: sanitizeAttribute(header.getAttribute('data-summary')),
      });
    }
  }

  return {
    columns,
    sourceIndexes,
    totalRelevantColumnCount,
    truncated: totalRelevantColumnCount > SAVED_SEARCH_COLUMN_LIMIT || valueWasTruncated,
  };
}

export function collectSavedSearchResultColumns(root: ParentNode = document): SavedSearchResultColumn[] {
  const table = findSavedSearchResultTable(root);
  return table ? collectSavedSearchColumnEvidence(table).columns : [];
}

export function buildSavedSearchResultExport(
  url: string,
  root: ParentNode = document,
): SavedSearchResultExport {
  const table = findSavedSearchResultTable(root);
  const columnEvidence = table
    ? collectSavedSearchColumnEvidence(table)
    : { columns: [], sourceIndexes: [], totalRelevantColumnCount: 0, truncated: false };
  const columns = columnEvidence.columns;
  const rows: SavedSearchResultRow[] = [];
  let totalRelevantRowCount = 0;
  let valueWasTruncated = false;

  if (table && columns.length > 0) {
    const rowElements = Array.from(table.querySelectorAll<HTMLElement>('tbody tr, [role="row"]'))
      .filter((row) => isVisibleElement(row) && row.querySelector('td, [role="gridcell"]'));
    totalRelevantRowCount = rowElements.length;

    for (const rowElement of rowElements.slice(0, SAVED_SEARCH_ROW_LIMIT)) {
      const sourceCells = Array.from(rowElement.querySelectorAll<HTMLElement>('td, [role="gridcell"]'));
      const retainedCells = columnEvidence.sourceIndexes.map((sourceIndex) => sourceCells[sourceIndex]);
      if (retainedCells.some((cell) => cell && rawTextOf(cell).length > SAVED_SEARCH_VALUE_LENGTH_LIMIT)) {
        valueWasTruncated = true;
      }
      const cells = retainedCells.map((cell) => cell && isVisibleElement(cell) ? textOf(cell) : '');
      if (cells.length === 0) continue;

      const valuesByColumn: Record<string, string> = {};
      for (const column of columns) {
        valuesByColumn[column.id ?? column.label] = cells[column.index] ?? '';
      }

      rows.push({
        cells,
        index: rows.length,
        valuesByColumn,
      });
    }
  }

  const sanitizedUrl = sanitizeSourceUrl(url);

  return {
    capturedColumnCount: columns.length,
    capturedRowCount: rows.length,
    columnLimit: SAVED_SEARCH_COLUMN_LIMIT,
    columns,
    context: getNetSuiteUrlContext(sanitizedUrl, root),
    resultTableFound: columns.length > 0,
    rowLimit: SAVED_SEARCH_ROW_LIMIT,
    rows,
    tableScanLimit: SAVED_SEARCH_TABLE_SCAN_LIMIT,
    totalRelevantColumnCount: columnEvidence.totalRelevantColumnCount,
    totalRelevantRowCount,
    truncated:
      columnEvidence.truncated ||
      totalRelevantRowCount > SAVED_SEARCH_ROW_LIMIT ||
      valueWasTruncated ||
      root.querySelectorAll('table').length > SAVED_SEARCH_TABLE_SCAN_LIMIT,
    url: sanitizedUrl,
    valueLengthLimit: SAVED_SEARCH_VALUE_LENGTH_LIMIT,
  };
}

export function buildSavedSearchResultInspection(
  url: string,
  root: ParentNode = document,
): SavedSearchResultInspection {
  const columns = collectSavedSearchResultColumns(root);
  const sanitizedUrl = sanitizeSourceUrl(url);
  return {
    columns,
    context: getNetSuiteUrlContext(sanitizedUrl, root),
    resultTableFound: columns.length > 0,
    url: sanitizedUrl,
  };
}

export function serializeSavedSearchColumnsToMarkdown(columns: readonly SavedSearchResultColumn[]): string {
  const rows = [
    'Identifiers and sources are page evidence only; they do not verify NetSuite record-schema field IDs.',
    '',
    '| Index | Label | Rendered Identifier | Source | Sort | Summary |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const column of columns) {
    rows.push(
      `| ${column.index + 1} | ${escapeMarkdownCell(column.label)} | ${escapeMarkdownCell(column.renderedIdentifier ?? column.id ?? '')} | ${escapeMarkdownCell(column.identifierSource ?? '')} | ${escapeMarkdownCell(column.sort ?? '')} | ${escapeMarkdownCell(column.summary ?? '')} |`,
    );
  }
  return rows.join('\n');
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function csvEscape(value: string | number | undefined): string {
  const raw = String(value ?? '');
  const text = /^[\t\r\n ]*[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function resultHeaderFor(column: SavedSearchResultColumn): string {
  return column.id || column.label || `column_${column.index + 1}`;
}

export function serializeSavedSearchRowsToCsv(exportData: Pick<SavedSearchResultExport, 'columns' | 'rows'>): string {
  const headers = exportData.columns.map(resultHeaderFor);
  return [
    headers.map(csvEscape).join(','),
    ...exportData.rows.map((row) => exportData.columns.map((column) => csvEscape(row.cells[column.index])).join(',')),
  ].join('\n');
}

export function serializeSavedSearchRowsToMarkdown(
  exportData: Pick<SavedSearchResultExport, 'columns' | 'rows'>,
): string {
  const headers = exportData.columns.map((column) => column.label || resultHeaderFor(column));
  const rows = [
    `| ${headers.map(escapeMarkdownCell).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
  ];

  for (const row of exportData.rows) {
    rows.push(`| ${exportData.columns.map((column) => escapeMarkdownCell(row.cells[column.index] ?? '')).join(' | ')} |`);
  }

  return rows.join('\n');
}

export function serializeSavedSearchRowsToExcelHtml(
  exportData: Pick<SavedSearchResultExport, 'columns' | 'rows' | 'url'>,
): string {
  return serializeWorksheetsToExcelHtml('NetSuite saved search results', savedSearchRowsToWorksheets(exportData));
}

export function serializeSavedSearchRowsToXlsx(
  exportData: Pick<SavedSearchResultExport, 'columns' | 'rows' | 'url'>,
): Uint8Array {
  return serializeWorksheetsToXlsx('NetSuite saved search results', savedSearchRowsToWorksheets(exportData));
}

export function buildSavedSearchResultFilename(
  exportData: Pick<SavedSearchResultExport, 'columns' | 'rows' | 'url'>,
  extension: string,
  pageTitle = '',
): string {
  const route = readSavedSearchRouteContext(exportData.url);
  const searchId = route.id || undefined;
  const searchType = route.searchType || undefined;

  const titlePart = sanitizeFilenamePart(pageTitle, '');
  const genericTitle = !titlePart || /^(search|search-results|saved-search-results|netsuite)$/i.test(titlePart);
  const searchTypePart = sanitizeFilenamePart(searchType, '');
  const includeSearchType = searchTypePart && (genericTitle || !titlePart.includes(searchTypePart));

  return buildExportFilename(
    [
      'netsuite',
      genericTitle ? 'saved-search-results' : titlePart,
      includeSearchType ? searchTypePart : undefined,
      searchId ? `search-${searchId}` : undefined,
      `${exportData.rows.length}-visible-rows`,
    ],
    extension,
    'netsuite-saved-search-results',
  );
}

function savedSearchRowsToWorksheets(
  exportData: Pick<SavedSearchResultExport, 'columns' | 'rows' | 'url'>,
): ExcelHtmlWorksheet[] {
  const headers = exportData.columns.map((column) => column.label || resultHeaderFor(column));
  return [
    {
      headers,
      name: 'Saved Search Results',
      rows: exportData.rows.map((row) => exportData.columns.map((column) => row.cells[column.index] ?? '')),
    },
    {
      headers: ['Property', 'Value'],
      name: 'Export Metadata',
      rows: [
        ['Source URL', exportData.url],
        ['Visible rows', String(exportData.rows.length)],
        ['Visible columns', String(exportData.columns.length)],
      ],
    },
  ];
}

export function executeSavedSearchResultDownload(
  format: 'xlsx' | 'csv' | 'json',
  url: string,
  root: ParentNode = document,
  sourceTitle?: string,
): { filename: string; rowCount: number } {
  const exportData = buildSavedSearchResultExport(url, root);
  if (!exportData.resultTableFound || exportData.rows.length === 0) {
    throw new Error('No exportable saved search rows were found on this page.');
  }
  const title = sourceTitle ?? (root.nodeType === 9 ? (root as Document).title : root.ownerDocument?.title) ?? '';
  const rowCount = exportData.rows.length;
  const ownerDoc = root.nodeType === 9 ? (root as Document) : (root.ownerDocument ?? document);

  if (format === 'xlsx') {
    const filename = buildSavedSearchResultFilename(exportData, 'xlsx', title);
    const buffer = serializeSavedSearchRowsToXlsx(exportData);
    downloadBinaryFile(filename, buffer, XLSX_MIME_TYPE, ownerDoc);
    return { filename, rowCount };
  }
  if (format === 'csv') {
    const filename = buildSavedSearchResultFilename(exportData, 'csv', title);
    const csv = serializeSavedSearchRowsToCsv(exportData);
    downloadTextFile(filename, csv, 'text/csv;charset=utf-8', ownerDoc);
    return { filename, rowCount };
  }
  if (format === 'json') {
    const filename = buildSavedSearchResultFilename(exportData, 'json', title);
    const json = JSON.stringify(exportData, null, 2);
    downloadTextFile(filename, json, 'application/json;charset=utf-8', ownerDoc);
    return { filename, rowCount };
  }
  throw new Error(`Unsupported export format: ${format}`);
}

export function executeSavedSearchResultCopy(
  format: 'csv' | 'json',
  url: string,
  root: ParentNode = document,
): { text: string; rowCount: number } {
  const exportData = buildSavedSearchResultExport(url, root);
  if (!exportData.resultTableFound || exportData.rows.length === 0) {
    throw new Error('No exportable saved search rows were found on this page.');
  }
  const rowCount = exportData.rows.length;
  if (format === 'csv') {
    return { text: serializeSavedSearchRowsToCsv(exportData), rowCount };
  }
  if (format === 'json') {
    return { text: JSON.stringify(exportData, null, 2), rowCount };
  }
  throw new Error(`Unsupported copy format: ${format}`);
}
