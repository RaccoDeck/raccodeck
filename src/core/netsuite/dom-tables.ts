import { serializeWorksheetsToExcelHtml, type ExcelHtmlWorksheet } from '../export/excel-html';
import { serializeWorksheetsToXlsx } from '../export/xlsx';

export interface DomTableSnapshot {
  caption: string;
  headers: string[];
  rows: string[][];
}

/** Maps each table row to its header labels, supplying deterministic fallback names. */
export function tableRowsToRecords(table: DomTableSnapshot): Record<string, string>[] {
  return table.rows.map((row) =>
    Object.fromEntries(table.headers.map((header, index) => [header || `Column ${index + 1}`, row[index] ?? ''])),
  );
}

/** Detects NetSuite table placeholder rows using the caller's label-normalization policy. */
export function isPlaceholderTableRow(
  row: readonly string[],
  normalize: (value: string) => string,
): boolean {
  const values = row.map(normalize).filter(Boolean);
  if (values.length === 0) return true;
  return values.every((value) => value === 'loading' || value === 'no records to show' || value === 'no results');
}

export interface DomTableSnapshotLimits {
  /** Opt-in text/row visibility policy, evaluated against original connected nodes. */
  isVisible?: (element: HTMLElement) => boolean;
  maxColumns?: number;
  maxRows?: number;
  maxTextLength?: number;
}

export interface VisibleTableHeaders {
  hasHeader: boolean;
  headers: string[];
}

export interface RelevantDomTableCollection {
  tables: DomTableSnapshot[];
  totalRelevantRowCount: number;
  totalRelevantTableCount: number;
  truncated: boolean;
}

export interface RelevantDomTableCollectionOptions {
  tableScanLimit: number;
  tableLimit: number;
  rowLimit: number;
  isVisible: (element: HTMLElement) => boolean;
  visibleText: (element: HTMLElement | null | undefined) => string;
  getCaption: (table: HTMLTableElement, index: number) => string;
  getHeaders: (table: HTMLTableElement) => VisibleTableHeaders;
  isRelevant: (caption: string, headers: readonly string[]) => boolean;
  retainHeader: (header: string) => boolean;
}

/** Resolves a visible-table caption using the caller's text-sanitization policy. */
export function getVisibleTableCaption(
  table: HTMLTableElement,
  index: number,
  normalize: (value: string | null | undefined) => string,
): string {
  return normalize(
    table.caption?.textContent ||
      table.getAttribute('aria-label') ||
      table.getAttribute('data-label') ||
      table.id.replace(/_(splits|table)$/i, '') ||
      `table-${index + 1}`,
  );
}

/** Reads header labels using the caller's visibility and text policies. */
export function getVisibleTableHeaders(
  table: HTMLTableElement,
  isVisible: (element: HTMLElement) => boolean,
  visibleText: (element: HTMLElement | null | undefined) => string,
): VisibleTableHeaders {
  const explicit = Array.from(table.querySelectorAll<HTMLElement>('thead th, tr:first-child th'))
    .filter(isVisible)
    .map(visibleText)
    .filter(Boolean);
  if (explicit.length) return { hasHeader: true, headers: explicit };
  const firstVisibleRow = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).find(isVisible);
  const width = firstVisibleRow?.querySelectorAll('td').length ?? 0;
  return { hasHeader: false, headers: Array.from({ length: width }, (_, index) => `Column ${index + 1}`) };
}

/** Collects bounded visible table snapshots while leaving relevance and redaction policy to the caller. */
export function collectRelevantDomTables(
  root: ParentNode,
  options: RelevantDomTableCollectionOptions,
): RelevantDomTableCollection {
  const allTables = Array.from(root.querySelectorAll<HTMLTableElement>('table'));
  const relevant = allTables
    .slice(0, options.tableScanLimit)
    .filter(options.isVisible)
    .map((table, index) => ({ table, caption: options.getCaption(table, index), ...options.getHeaders(table) }))
    .filter(({ caption, headers }) => options.isRelevant(caption, headers));
  const totalRelevantRowCount = relevant.reduce((count, { table, hasHeader }) => {
    const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).filter(options.isVisible);
    return count + Math.max(0, rows.length - (hasHeader ? 1 : 0));
  }, 0);

  let remainingRows = options.rowLimit;
  const tables: DomTableSnapshot[] = [];
  for (const item of relevant.slice(0, options.tableLimit)) {
    if (remainingRows <= 0) break;
    const retained = item.headers
      .map((header, index) => ({ header: header || `Column ${index + 1}`, index }))
      .filter(({ header }) => options.retainHeader(header));
    if (!retained.length) continue;
    const allRows = Array.from(item.table.querySelectorAll<HTMLTableRowElement>('tr')).filter(options.isVisible);
    const dataRows = item.hasHeader ? allRows.slice(1) : allRows;
    const rows = dataRows
      .slice(0, remainingRows)
      .map((row) => {
        const cells = Array.from(row.querySelectorAll<HTMLElement>('td'));
        return retained.map(({ index }) => options.visibleText(cells[index]));
      })
      .filter((row) => row.some(Boolean));
    remainingRows -= rows.length;
    if (!rows.length) continue;
    tables.push({ caption: item.caption, headers: retained.map(({ header }) => header), rows });
  }

  return {
    tables,
    totalRelevantRowCount,
    totalRelevantTableCount: relevant.length,
    truncated:
      allTables.length > options.tableScanLimit ||
      relevant.length > options.tableLimit ||
      totalRelevantRowCount > options.rowLimit,
  };
}

function cleanText(value: string | null | undefined, limit = Number.POSITIVE_INFINITY): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').slice(0, limit);
}

function cloneWithoutExecutableText(element: HTMLElement, isVisible?: (element: HTMLElement) => boolean): HTMLElement {
  const clone = element.cloneNode(true) as HTMLElement;
  const excluded = 'script, style, noscript, template, table';
  if (!isVisible) {
    clone.querySelectorAll(excluded).forEach((node) => node.remove());
    return clone;
  }
  // Pair before any removal; detached copies cannot report the source's CSS.
  const originals = element.querySelectorAll<HTMLElement>('*');
  const copies = clone.querySelectorAll<HTMLElement>('*');
  originals.forEach((original, index) => {
    const copy = copies[index];
    if (!clone.contains(copy)) return; // An excluded ancestor already pruned it.
    if (original.matches(excluded) || !isVisible(original)) copy.remove();
  });
  return clone;
}

function cellText(cell: HTMLElement, limit = Number.POSITIVE_INFINITY, isVisible?: (element: HTMLElement) => boolean): string {
  if (isVisible && !isVisible(cell)) return '';
  return cleanText(cloneWithoutExecutableText(cell, isVisible).textContent, limit);
}

function getTableCaption(table: HTMLTableElement, index: number, textLimit = Number.POSITIVE_INFINITY, isVisible?: (element: HTMLElement) => boolean): string {
  const captionText = isVisible && table.caption ? cellText(table.caption, textLimit, isVisible) : table.caption?.textContent;
  const explicit = cleanText(captionText, textLimit) || table.getAttribute('aria-label') || table.getAttribute('data-label');
  if (explicit) return cleanText(explicit, textLimit);

  const id = table.id?.replace(/_(splits|table)$/i, '');
  if (id) return id;

  const previousHeading = table.previousElementSibling;
  if (previousHeading instanceof HTMLElement && /^H[1-6]$/i.test(previousHeading.tagName)) {
    const heading = isVisible ? cellText(previousHeading, textLimit, isVisible) : cleanText(previousHeading.textContent, textLimit);
    if (heading) return heading;
  }

  return `table-${index + 1}`;
}

function inferHeaders(
  table: HTMLTableElement,
  maxColumns = Number.POSITIVE_INFINITY,
  textLimit = Number.POSITIVE_INFINITY,
  isVisible?: (element: HTMLElement) => boolean,
): { hasExplicitHeader: boolean; headers: string[] } {
  const headerCells = Array.from(table.querySelectorAll<HTMLElement>('thead th, tr:first-child th'))
    .filter((cell) => cell.closest('table') === table)
    .slice(0, maxColumns);
  const headerText = headerCells.map((cell) => cellText(cell, textLimit, isVisible));
  // A missing label must not shift a later recognized sensitive column.
  if (isVisible && headerCells.length) {
    return { hasExplicitHeader: true, headers: headerText.map((label, index) => label || `Column ${index + 1}`) };
  }
  const explicitHeaders = headerText.filter(Boolean);
  if (explicitHeaders.length) return { hasExplicitHeader: true, headers: explicitHeaders };

  if (isVisible) {
    const firstVisibleRow = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
      .find((row) => row.closest('table') === table && isVisible(row));
    const cells = Array.from(firstVisibleRow?.querySelectorAll<HTMLTableCellElement>('td') ?? [])
      .filter((cell) => cell.closest('table') === table).slice(0, maxColumns);
    return { hasExplicitHeader: false, headers: cells.map((_, index) => `Column ${index + 1}`) };
  }
  const firstRowCells = Array.from(table.querySelectorAll<HTMLTableCellElement>('tr:first-child td'))
    .filter((cell) => cell.closest('table') === table)
    .slice(0, maxColumns);
  return {
    hasExplicitHeader: false,
    headers: firstRowCells.map((_, index) => `Column ${index + 1}`),
  };
}

function getDataRows(
  table: HTMLTableElement,
  hasHeader: boolean,
  maxRows = Number.POSITIVE_INFINITY,
  maxColumns = Number.POSITIVE_INFINITY,
  textLimit = Number.POSITIVE_INFINITY,
  isVisible?: (element: HTMLElement) => boolean,
): string[][] {
  const rows = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
    .filter((row) => row.closest('table') === table);
  // Remove the original structural header before filtering hidden rows.
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const result: string[][] = [];
  for (const row of dataRows) {
    if (!(result.length < maxRows)) break; // NaN retains the legacy empty-budget result.
    if (isVisible && !isVisible(row)) continue;
    result.push(Array.from(row.querySelectorAll<HTMLTableCellElement>('td'))
      .filter((cell) => cell.closest('table') === table)
      .slice(0, maxColumns)
      .map((cell) => cellText(cell, textLimit, isVisible)));
  }
  // Preserve the raw reader's existing empty-row/candidate-limit semantics.
  return result.filter((row) => row.some(Boolean));
}

export function snapshotDomTable(
  table: HTMLTableElement,
  index = 0,
  limits: DomTableSnapshotLimits = {},
): DomTableSnapshot {
  const maxColumns = limits.maxColumns === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(limits.maxColumns));
  const maxRows = limits.maxRows === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(limits.maxRows));
  const maxTextLength = limits.maxTextLength === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(limits.maxTextLength));
  const { hasExplicitHeader, headers } = inferHeaders(table, maxColumns, maxTextLength, limits.isVisible);
  return {
    caption: getTableCaption(table, index, maxTextLength, limits.isVisible),
    headers,
    rows: getDataRows(table, hasExplicitHeader, maxRows, maxColumns, maxTextLength, limits.isVisible),
  };
}

export function collectDomTables(root: ParentNode = document): DomTableSnapshot[] {
  return Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    .map((table, index) => snapshotDomTable(table, index))
    .filter((table) => table.rows.length > 0);
}

export function neutralizeSpreadsheetFormulaValue(value: string): string {
  return /^[\t\r\n ]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function csvEscape(value: string): string {
  const text = neutralizeSpreadsheetFormulaValue(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function serializeTableToCsv(table: DomTableSnapshot): string {
  return [
    table.headers.map(csvEscape).join(','),
    ...table.rows.map((row) => table.headers.map((_, index) => csvEscape(row[index] ?? '')).join(',')),
  ].join('\n');
}

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function serializeTableToMarkdown(table: DomTableSnapshot): string {
  const headers = table.headers.length ? table.headers : table.rows[0]?.map((_, index) => `Column ${index + 1}`) ?? [];
  return [
    `### ${escapeMarkdown(table.caption)}`,
    '',
    `| ${headers.map(escapeMarkdown).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...table.rows.map((row) => `| ${headers.map((_, index) => escapeMarkdown(row[index] ?? '')).join(' | ')} |`),
  ].join('\n');
}

export function serializeTablesToExcelHtml(tables: readonly DomTableSnapshot[], title = 'NetSuite visible tables'): string {
  return serializeWorksheetsToExcelHtml(title, tablesToWorksheets(tables));
}

export function serializeTablesToXlsx(tables: readonly DomTableSnapshot[], title = 'NetSuite visible tables'): Uint8Array {
  return serializeWorksheetsToXlsx(title, tablesToWorksheets(tables));
}

function tablesToWorksheets(tables: readonly DomTableSnapshot[]): ExcelHtmlWorksheet[] {
  return tables.map((table, index) => ({
    headers: table.headers,
    name: table.caption || `Table ${index + 1}`,
    rows: table.rows,
  }));
}

export function findTablesByKeywords(root: ParentNode, keywords: string[]): DomTableSnapshot[] {
  const normalizedKeywords = keywords.map((keyword) => keyword.toLowerCase());
  return collectDomTables(root).filter((table) => {
    const haystack = [table.caption, ...table.headers, ...table.rows.flat()].join(' ').toLowerCase();
    return normalizedKeywords.some((keyword) => haystack.includes(keyword));
  });
}
