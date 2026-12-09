import { normalizeText as cleanText } from '../../core/utils/text';
import { serializeWorksheetsToExcelHtml, type ExcelHtmlWorksheet } from '../../core/export/excel-html';
import { buildExportFilename, sanitizeFilenamePart } from '../../core/export/filenames';
import { serializeWorksheetsToXlsx } from '../../core/export/xlsx';
import {
  serializeTableToMarkdown,
  type DomTableSnapshot,
} from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createVisibleTextSanitizer, sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { collectBoundedVisiblePageText } from '../../core/netsuite/visible-page-text';

export const VISIBLE_TABLE_CANDIDATE_LIMIT = 200;
export const VISIBLE_TABLE_TABLE_LIMIT = 50;
export const VISIBLE_TABLE_COLUMN_LIMIT = 200;
export const VISIBLE_TABLE_ROW_LIMIT = 5_000;
export const VISIBLE_TABLE_VALUE_LENGTH_LIMIT = 2_000;

export type VisibleTablePageKind = 'netsuite-page' | 'unsupported';
export type VisibleTableStructuralKind = 'data-table' | 'plain-table';

export interface VisibleTableSnapshot extends DomTableSnapshot {
  sourceIndex: number;
  structuralKind: VisibleTableStructuralKind;
}

export interface VisibleTableExport {
  candidateLimit: number;
  capturedColumnCount: number;
  capturedRowCount: number;
  capturedTableCount: number;
  columnLimit: number;
  exportable: boolean;
  pageKind: VisibleTablePageKind;
  rowLimit: number;
  scope: 'all-visible' | 'selected';
  scannedCandidateCount: number;
  tableLimit: number;
  tables: DomTableSnapshot[];
  totalRelevantColumnCount: number;
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  /** Visible candidates omitted because their column structure is ambiguous. */
  unsupportedTableCount: number;
  truncated: boolean;
  url: string;
  valueLengthLimit: number;
}

const SENSITIVE_COLUMN_PATTERN = /(password|secret|token|credential|private.?key|certificate|signature|csrf|authorization|cookie)/i;
export const VISIBLE_TABLE_OWNED_SELECTOR = '#nsp-command-center, [data-nsp-command-center], [data-nsp-command-center-host], [data-nsp-workbench], [data-nsp-workbench-host], [data-nsp-overlay-portal], [data-nsp-injected], [data-nsp-shadow-surface], [id^="nsp-"]';
const OWNED_SELECTOR = VISIBLE_TABLE_OWNED_SELECTOR;

const sanitizeVisibleTableValue = createVisibleTextSanitizer({ limit: VISIBLE_TABLE_VALUE_LENGTH_LIMIT });

function visibleText(element: HTMLElement | null | undefined): string {
  return sanitizeVisibleTableValue(rawVisibleText(element));
}

function rawVisibleText(element: HTMLElement | null | undefined): string {
  if (!element || !isVisibleElement(element)) return '';
  const clone = element.cloneNode(true) as HTMLElement;
  // Test visibility against the native nodes: a detached clone loses ancestor
  // CSS. Never mutate the source while excluding hidden/extension-owned text.
  const originals = element.querySelectorAll<HTMLElement>('*');
  const copies = clone.querySelectorAll<HTMLElement>('*');
  originals.forEach((node, index) => {
    if (node.matches('script, style, noscript, template') || !isVisibleElement(node)) copies[index]?.remove();
  });
  return cleanText(clone.textContent);
}

function isVisibleElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.matches(OWNED_SELECTOR)) return false;
    if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(current.getAttribute('style') ?? '')) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function sanitizeSourceUrl(urlLike: string): string {
  try {
    const parsed = new URL(urlLike);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) return '';
    for (const param of ['whence', 'ns-at', 'e', 'scrollid', 'cmid']) parsed.searchParams.delete(param);
    return sanitizeNetSuiteUrl(parsed.toString());
  } catch {
    return '';
  }
}

function isNetSuiteNoticeErrorOrLogin(root: ParentNode, url: string): boolean {
  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument;
  try {
    const pathname = new URL(url).pathname;
    if (/\/(?:app\/login|login)(?:\/|\.nl|$)/i.test(pathname)) return true;
  } catch {
    return true;
  }
  if (/^notice$/i.test(cleanText(doc?.title))) return true;
  const noticePattern = /page not found|go back|permission violation|unexpected error|you do not have permission|your session has timed out/i;
  const errorSelector = '.uir-error-page, .error-page';
  const errorShells = [...root.querySelectorAll(errorSelector)];
  if (root.nodeType === 1 && (root as Element).matches(errorSelector)) errorShells.unshift(root as Element);
  if (errorShells.some((shell) => noticePattern.test(collectBoundedVisiblePageText(shell, { characterLimit: 32_000 })))) return true;
  // A log row containing "Unexpected error" is data, not evidence that this
  // entire document is an error page. Explicit notice shells above may contain tables.
  return noticePattern.test(collectBoundedVisiblePageText(root, { characterLimit: 32_000, excludeSelector: 'table' }));
}

export function detectVisibleTablePageKind(root: ParentNode, url: string): VisibleTablePageKind {
  return sanitizeSourceUrl(url) && !isNetSuiteNoticeErrorOrLogin(root, url) ? 'netsuite-page' : 'unsupported';
}

function tableCaption(table: HTMLTableElement, index: number): string {
  const explicit =
    visibleText(table.caption) ||
    sanitizeVisibleTableValue(table.getAttribute('aria-label')) ||
    sanitizeVisibleTableValue(table.getAttribute('data-label'));
  if (explicit) return explicit;
  const id = sanitizeVisibleTableValue(table.id.replace(/_(splits|table)$/i, ''));
  if (id) return id;
  const previous = table.previousElementSibling;
  if (previous?.nodeType === 1 && /^H[1-6]$/i.test(previous.tagName) && isVisibleElement(previous as HTMLElement)) {
    const heading = visibleText(previous as HTMLElement);
    if (heading) return heading;
  }
  return `table-${index + 1}`;
}

function directRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
    .filter(isVisibleElement)
    .filter((row) => row.closest('table') === table);
}

interface SupportedVisibleTableClassification {
  kind: 'supported';
  dataRows: HTMLTableRowElement[];
  hasHeader: boolean;
  headerWasTruncated: boolean;
  headers: Array<{ label: string; sourceIndex: number }>;
  structuralKind: VisibleTableStructuralKind;
}

function physicalCells(row: HTMLTableRowElement): HTMLElement[] {
  // Keep physical column positions before visibility or sensitive-column
  // filtering. A row header occupies a real column just like a td.
  return Array.from(row.children).filter((cell): cell is HTMLElement =>
    cell.matches('td, th, [role="gridcell"], [role="columnheader"], [data-nsps-type="columnheader"]'));
}

function isColumnHeader(cell: HTMLElement): boolean {
  return cell.matches('[role="columnheader"], [data-nsps-type="columnheader"], td.uir-list-header-td')
    || (cell.matches('th') && !/^(?:row|rowgroup)$/i.test(cell.getAttribute('scope') ?? ''));
}

function classifyVisibleTable(table: HTMLTableElement): SupportedVisibleTableClassification | { kind: 'unsupported' } | undefined {
  if (!isVisibleElement(table) || [...table.querySelectorAll('table')].some((nested) => !nested.closest(OWNED_SELECTOR))) return undefined;
  const rows = directRows(table);
  if (!rows.length) return undefined;
  const rowCells = rows.map(physicalCells);
  const visibleCells = rowCells.map((cells) => cells.filter(isVisibleElement));
  // Hidden cells retain their physical indices. Their spans still make the
  // header/data mapping ambiguous even though their text is never exported.
  const hasSpanningCells = rowCells.some((cells) => cells.some((cell) =>
    (cell.hasAttribute('colspan') && Number(cell.getAttribute('colspan')) !== 1)
    || (cell.hasAttribute('rowspan') && Number(cell.getAttribute('rowspan')) !== 1)));
  const hasIrregularRows = rowCells.some((cells) => cells.length !== rowCells[0].length);
  const headerRows = rows.filter((row, index) => row.parentElement?.tagName === 'THEAD'
    || visibleCells[index].some(isColumnHeader));
  if (hasSpanningCells || hasIrregularRows || headerRows.length > 1) return { kind: 'unsupported' };
  const firstRowCells = physicalCells(rows[0]);
  const explicitHeaders = firstRowCells
    .map((element, sourceIndex) => ({ element, sourceIndex }))
    .filter(({ element }) =>
      isVisibleElement(element) &&
      isColumnHeader(element),
    );
  const hasHeader = explicitHeaders.length > 0;
  const firstDataRow = rows[hasHeader ? 1 : 0];
  const firstDataCells = firstDataRow
    ? physicalCells(firstDataRow)
      .map((element, sourceIndex) => ({ element, sourceIndex }))
      .filter(({ element }) => isVisibleElement(element))
    : [];
  if (!hasHeader && (rows.length < 2 || firstDataCells.length < 2)) return undefined;
  const headerElements: Array<{ element?: HTMLElement; sourceIndex: number }> = hasHeader
    ? explicitHeaders
    : firstDataCells.map(({ sourceIndex }) => ({ sourceIndex }));
  const headers = headerElements
    .map(({ element, sourceIndex }) => ({
      label: element ? visibleText(element) : `Column ${sourceIndex + 1}`,
      sourceIndex,
    }))
    .filter(({ label }) => label && !SENSITIVE_COLUMN_PATTERN.test(label));
  if (!headers.length) return undefined;
  return {
    kind: 'supported',
    dataRows: hasHeader ? rows.slice(1) : rows,
    hasHeader,
    headerWasTruncated: headerElements.some(({ element }) =>
      Boolean(element && rawVisibleText(element).length > VISIBLE_TABLE_VALUE_LENGTH_LIMIT),
    ),
    headers,
    structuralKind: hasHeader ? 'data-table' : 'plain-table',
  };
}

export function buildVisibleTableExport(root: ParentNode = document, url = location.href): VisibleTableExport {
  const pageKind = detectVisibleTablePageKind(root, url);
  const allCandidates = pageKind === 'unsupported'
    ? []
    : Array.from(root.querySelectorAll<HTMLTableElement>('table')).filter((table) => !table.closest(OWNED_SELECTOR));
  const candidates = allCandidates.slice(0, VISIBLE_TABLE_CANDIDATE_LIMIT);
  const classified = candidates.map((table, sourceIndex) => ({ table, sourceIndex, result: classifyVisibleTable(table) }));
  const unsupportedTableCount = classified.filter(({ result }) => result?.kind === 'unsupported').length;
  const relevant = classified.flatMap(({ table, sourceIndex, result }) =>
    result?.kind === 'supported' ? [{ ...result, sourceIndex, table }] : []);
  const totalRelevantRowCount = relevant.reduce((total, item) => total + item.dataRows.length, 0);
  const totalRelevantColumnCount = relevant.reduce((total, item) => total + item.headers.length, 0);
  let remainingRows = VISIBLE_TABLE_ROW_LIMIT;
  let valueWasTruncated = false;
  const tables: VisibleTableSnapshot[] = [];
  for (const item of relevant.slice(0, VISIBLE_TABLE_TABLE_LIMIT)) {
    if (remainingRows <= 0) break;
    const retainedHeaders = item.headers.slice(0, VISIBLE_TABLE_COLUMN_LIMIT);
    const rows = item.dataRows.slice(0, remainingRows).map((row) => {
      const cells = physicalCells(row);
      return retainedHeaders.map(({ sourceIndex }) => {
        const cell = cells[sourceIndex];
        if (rawVisibleText(cell).length > VISIBLE_TABLE_VALUE_LENGTH_LIMIT) valueWasTruncated = true;
        return cell && isVisibleElement(cell) ? visibleText(cell) : '';
      });
    }).filter((row) => row.some(Boolean));
    remainingRows -= rows.length;
    if (!rows.length) continue;
    tables.push({
      caption: tableCaption(item.table, item.sourceIndex),
      headers: retainedHeaders.map(({ label }) => label),
      rows,
      sourceIndex: item.sourceIndex,
      structuralKind: item.structuralKind,
    });
  }
  const capturedRowCount = tables.reduce((total, table) => total + table.rows.length, 0);
  const capturedColumnCount = tables.reduce((total, table) => total + table.headers.length, 0);
  return {
    candidateLimit: VISIBLE_TABLE_CANDIDATE_LIMIT,
    capturedColumnCount,
    capturedRowCount,
    capturedTableCount: tables.length,
    columnLimit: VISIBLE_TABLE_COLUMN_LIMIT,
    exportable: pageKind !== 'unsupported' && tables.length > 0,
    pageKind,
    rowLimit: VISIBLE_TABLE_ROW_LIMIT,
    scope: 'all-visible',
    scannedCandidateCount: candidates.length,
    tableLimit: VISIBLE_TABLE_TABLE_LIMIT,
    tables,
    totalRelevantColumnCount,
    totalRelevantRowCount,
    totalRelevantTableCount: relevant.length,
    unsupportedTableCount,
    truncated:
      allCandidates.length > VISIBLE_TABLE_CANDIDATE_LIMIT ||
      relevant.length > VISIBLE_TABLE_TABLE_LIMIT ||
      relevant.some((item) => item.headers.length > VISIBLE_TABLE_COLUMN_LIMIT) ||
      totalRelevantRowCount > VISIBLE_TABLE_ROW_LIMIT ||
      relevant.some((item) => item.headerWasTruncated) ||
      valueWasTruncated,
    url: sanitizeSourceUrl(url),
    valueLengthLimit: VISIBLE_TABLE_VALUE_LENGTH_LIMIT,
  };
}

export function serializeVisibleTablesToMarkdown(exportData: VisibleTableExport): string {
  return [
    '# Visible NetSuite tables',
    '',
    `Source: ${exportData.url}`,
    `Page kind: ${exportData.pageKind}`,
    `Scope: ${exportData.scope}`,
    `Tables: ${exportData.capturedTableCount} captured / ${exportData.totalRelevantTableCount} detected (limit ${exportData.tableLimit})`,
    `Unsupported tables: ${exportData.unsupportedTableCount}`,
    `Rows: ${exportData.capturedRowCount} captured / ${exportData.totalRelevantRowCount} detected (limit ${exportData.rowLimit})`,
    `Columns: ${exportData.capturedColumnCount} captured / ${exportData.totalRelevantColumnCount} detected (limit ${exportData.columnLimit} per table)`,
    `DOM candidates: ${exportData.scannedCandidateCount} scanned (limit ${exportData.candidateLimit})`,
    `Truncated: ${exportData.truncated ? 'yes' : 'no'}`,
    '',
    ...exportData.tables.map(serializeTableToMarkdown),
  ].join('\n\n');
}

export function serializeVisibleTablesToExcelHtml(exportData: VisibleTableExport, scope = 'All visible tables'): string {
  return serializeWorksheetsToExcelHtml('NetSuite visible tables', visibleTableExportToWorksheets(exportData, scope));
}

export function serializeVisibleTablesToXlsx(exportData: VisibleTableExport, scope = 'All visible tables'): Uint8Array {
  return serializeWorksheetsToXlsx('NetSuite visible tables', visibleTableExportToWorksheets(exportData, scope).map((sheet, index) => ({
    ...sheet,
    // The final worksheet describes the capture, not a filterable data table.
    options: index === exportData.tables.length ? { enableFreezeHeader: false, autoFilter: false, autoFitColumns: false } : undefined,
  })));
}

export function buildSelectedVisibleTableExport(
  exportData: Pick<VisibleTableExport, 'tables' | 'url'> & Partial<Omit<VisibleTableExport, 'tables' | 'url'>>,
  selectedIndexes: ReadonlySet<number>,
): VisibleTableExport {
  const tables = exportData.tables.filter((_, index) => selectedIndexes.has(index));
  const capturedRowCount = tables.reduce((total, table) => total + table.rows.length, 0);
  const capturedColumnCount = tables.reduce((total, table) => total + table.headers.length, 0);
  return {
    candidateLimit: exportData.candidateLimit ?? VISIBLE_TABLE_CANDIDATE_LIMIT,
    capturedColumnCount,
    capturedRowCount,
    capturedTableCount: tables.length,
    columnLimit: exportData.columnLimit ?? VISIBLE_TABLE_COLUMN_LIMIT,
    exportable: tables.length > 0,
    pageKind: exportData.pageKind ?? 'netsuite-page',
    rowLimit: exportData.rowLimit ?? VISIBLE_TABLE_ROW_LIMIT,
    scannedCandidateCount: exportData.scannedCandidateCount ?? exportData.tables.length,
    scope: 'selected',
    tableLimit: exportData.tableLimit ?? VISIBLE_TABLE_TABLE_LIMIT,
    tables,
    totalRelevantColumnCount: exportData.totalRelevantColumnCount ?? capturedColumnCount,
    totalRelevantRowCount: exportData.totalRelevantRowCount ?? capturedRowCount,
    totalRelevantTableCount: exportData.totalRelevantTableCount ?? tables.length,
    unsupportedTableCount: exportData.unsupportedTableCount ?? 0,
    truncated: exportData.truncated ?? false,
    url: exportData.url,
    valueLengthLimit: exportData.valueLengthLimit ?? VISIBLE_TABLE_VALUE_LENGTH_LIMIT,
  };
}

export function buildVisibleTablesFilename(
  exportData: Pick<VisibleTableExport, 'tables' | 'url'>,
  extension: string,
  pageTitle = '',
  scope = 'tables',
): string {
  return buildExportFilename(
    [
      'netsuite',
      sanitizeFilenamePart(pageTitle, '') || 'visible-tables',
      `${exportData.tables.length}-${scope}`,
    ],
    extension,
    'netsuite-visible-tables',
  );
}

export function buildVisibleTableFilename(table: DomTableSnapshot, extension: string): string {
  return buildExportFilename(
    ['netsuite-table', table.caption || 'visible-table', `${table.rows.length}-rows`],
    extension,
    'netsuite-table',
  );
}

function visibleTableExportToWorksheets(exportData: VisibleTableExport, scope: string): ExcelHtmlWorksheet[] {
  const totalRows = exportData.tables.reduce((sum, table) => sum + table.rows.length, 0);
  const totalColumns = exportData.tables.reduce((sum, table) => sum + table.headers.length, 0);
  return [
    ...exportData.tables.map((table, index) => ({
      headers: table.headers,
      name: table.caption || `Table ${index + 1}`,
      rows: table.rows,
    })),
    {
      headers: ['Property', 'Value'],
      name: 'Export Metadata',
      rows: [
        ['Source URL', exportData.url],
        ['Page kind', exportData.pageKind],
        ['Scope', scope],
        ['Captured tables', String(exportData.tables.length)],
        ['Detected relevant tables', String(exportData.totalRelevantTableCount)],
        ['Unsupported tables', String(exportData.unsupportedTableCount)],
        ['Captured rows', String(totalRows)],
        ['Detected relevant rows', String(exportData.totalRelevantRowCount)],
        ['Captured columns', String(totalColumns)],
        ['Detected relevant columns', String(exportData.totalRelevantColumnCount)],
        ['Scanned DOM candidates', String(exportData.scannedCandidateCount)],
        ['Truncated', exportData.truncated ? 'yes' : 'no'],
        ['Candidate limit', String(exportData.candidateLimit)],
        ['Table limit', String(exportData.tableLimit)],
        ['Row limit', String(exportData.rowLimit)],
        ['Column limit per table', String(exportData.columnLimit)],
        ['Value length limit', String(exportData.valueLengthLimit)],
      ],
    },
  ];
}
