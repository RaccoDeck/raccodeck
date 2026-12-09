import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { escapeFormulaSafeCsv as escapeSublistCsv, escapeMarkdown } from '../../core/utils/text';
import { downloadTextFile } from '../../core/export/download';
import {
  collectNetSuiteSublistRows,
  isNetSuiteSublistVisible,
  type NetSuiteSublistReference,
} from '../../core/netsuite/dom-fields';
import { getNetSuiteContentDocument as getDocument } from '../../core/netsuite/content-document';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeVisibleText } from '../../core/netsuite/url-sanitization';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendCopyButton } from '../../core/ui-kit/content';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { t } from '../../ui/i18n';

export interface SublistWorkbenchPreviewRow {
  line: number;
  values: string[];
}

export interface SublistWorkbenchItem {
  columnCount: number;
  columns: string[];
  id: string;
  label: string;
  previewRows: SublistWorkbenchPreviewRow[];
  rowCount: number;
  uiMode: string;
}

export interface SublistWorkbenchReport {
  capturedSublists: number;
  sublists: SublistWorkbenchItem[];
  totalRows: number;
  totalSublists: number;
  truncated: boolean;
  url: string;
}

export interface SublistGridPageEligibility {
  allowed: boolean;
  reason?: string;
  recordId?: string;
  url: string;
}

export interface AdvancedSublistCandidate {
  columns: SublistGridColumn[];
  id: string;
  label: string;
  rowCount: number;
  table: HTMLTableElement;
}

export interface ParsedXmlSublist {
  fields: string[];
  id: string;
  rows: Record<string, string>[];
}

export interface SublistGridColumn {
  id: string;
  index: number;
  label: string;
  source: 'dom' | 'xml';
}

export interface SublistGridRow {
  line: number;
  valuesByColumn: Record<string, string>;
}

export interface SublistGrid {
  columns: SublistGridColumn[];
  domRowCount: number;
  emptyColumnIds: string[];
  id: string;
  label: string;
  rows: SublistGridRow[];
}

export interface SublistGridModel {
  candidates: AdvancedSublistCandidate[];
  completeness: SublistGridCompleteness;
  eligibility: SublistGridPageEligibility;
  grids: SublistGrid[];
  url: string;
  xmlUrl?: string;
}

export interface SublistGridCompleteness {
  candidateElementsCaptured: number;
  candidateElementsTotal: number;
  candidatesCaptured: number;
  candidatesTotal: number;
  columnsTruncated: boolean;
  domRowsTruncated: boolean;
  truncated: boolean;
  valuesTruncated: boolean;
  xmlRowsCaptured: number;
  xmlRowsTotal: number;
  xmlSublistsCaptured: number;
  xmlSublistsTotal: number;
}

interface AdvancedSublistCandidateCollection {
  candidateElementsCaptured: number;
  candidateElementsTotal: number;
  candidates: AdvancedSublistCandidate[];
  candidatesTotal: number;
  columnsTruncated: boolean;
  domRowsTruncated: boolean;
}

interface ParsedXmlSublistCollection {
  rowsCaptured: number;
  rowsTotal: number;
  sublists: ParsedXmlSublist[];
  sublistsTotal: number;
  columnsTruncated: boolean;
  valuesTruncated: boolean;
}

export interface SublistGridBuildOptions {
  showXmlOnlyColumns?: boolean;
}

export interface AttachSublistGridsOptions extends SublistGridBuildOptions {
  fetcher?: typeof fetch;
  getCurrentUrl?: () => string;
  root?: Document;
  signal?: AbortSignal;
  url?: string;
}

export interface AttachSublistGridsResult {
  model?: SublistGridModel;
  mounted: number;
  reason?: string;
}

export interface SublistLineNumberAttachment {
  id: string;
  label: string;
  rowCount: number;
}

export interface SublistGridSort {
  columnId: string;
  direction: 'asc' | 'desc';
}

const GRID_HOST_ATTRIBUTE = 'data-nsp-sublist-grid-host';
const GRID_HIDDEN_ATTRIBUTE = 'data-nsp-sublist-workbench-grid';
const LINE_NUMBERED_TABLE_ATTRIBUTE = 'data-nsp-sublist-line-numbered';
const LINE_NUMBER_CELL_ATTRIBUTE = 'data-nsp-sublist-line-number-cell';
const DEFAULT_PAGE_SIZE = 25;
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const AUXILIARY_XML_FIELDS = new Set(['line', 'sys_id']);
export const SUBLIST_CANDIDATE_ELEMENT_LIMIT = 200;
export const SUBLIST_CANDIDATE_LIMIT = 50;
export const SUBLIST_COLUMN_LIMIT = 200;
export const SUBLIST_DOM_ROW_LIMIT = 5_000;
export const SUBLIST_PREVIEW_ROW_LIMIT = 20;
export const SUBLIST_XML_RESPONSE_LIMIT = 5_000_000;
export const SUBLIST_XML_MACHINE_LIMIT = 100;
export const SUBLIST_XML_ROW_LIMIT = 5_000;
export const SUBLIST_VALUE_LIMIT = 2_000;
export const SUBLIST_XML_FETCH_TIMEOUT_MS = 15_000;

let activeGridRequest: AbortController | undefined;
interface SublistLineNumberState {
  bridge: NativeStyleBridge;
  cells: Set<HTMLElement>;
  tables: Set<HTMLTableElement>;
}
const lineNumberStates = new WeakMap<Document, SublistLineNumberState>();
const gridBridges = new WeakMap<Document, NativeStyleBridge>();

const cleanText = (value: string | null | undefined): string =>
  sanitizeVisibleText(value, { limit: SUBLIST_VALUE_LIMIT });

function cellText(cell: HTMLElement): string {
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('script, style, noscript, template').forEach((node) => node.remove());
  return cleanText(clone.textContent);
}

function normalizeId(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function normalizedLabelId(label: string, index: number): string {
  const normalized = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return normalized || `column_${index + 1}`;
}

function getContentRoot(root: ParentNode): ParentNode {
  return resolveNetSuiteUiAdapter(root).contentRoot;
}

function booleanSetting(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.toLowerCase() === 'true';
  return fallback;
}

function isSensitiveColumn(value: string | null | undefined): boolean {
  return /(?:password|passwd|pwd|secret|token|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key)/i.test(value ?? '');
}

function isBlockedNetSuiteDocument(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim())) return true;
  if (doc.querySelector('input[type="password"]')) return true;
  const pageText = (doc.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
}

export function isSupportedSublistWorkbenchPage(root: ParentNode, url: string): boolean {
  return evaluateSublistGridPage(url).allowed && !isBlockedNetSuiteDocument(root);
}

export function evaluateSublistGridPage(url: string): SublistGridPageEligibility {
  try {
    const parsed = new URL(url);
    const nextRecordMatch = parsed.pathname.match(/^\/next\/[a-z][a-z0-9_-]*\/([1-9][0-9]*)\/?$/i);
    const recordId = parsed.searchParams.get('id') ?? nextRecordMatch?.[1] ?? '';
    const isNextRecord = Boolean(nextRecordMatch);
    const safeRecordUrl = new URL(`${parsed.origin}${parsed.pathname}`);
    for (const param of ['id', 'rectype', 'recordtype']) {
      const value = parsed.searchParams.get(param);
      if (value && /^[a-z0-9_-]+$/i.test(value)) safeRecordUrl.searchParams.set(param, value);
    }
    const safeUrl = sanitizeNetSuiteUrl(safeRecordUrl.toString());
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return { allowed: false, reason: 'Advanced sublist grids require an HTTPS NetSuite app page.', url: safeUrl };
    }
    if (
      !isNextRecord &&
      (!/^\/app\//i.test(parsed.pathname) || !/\.nl$/i.test(parsed.pathname) || /^\/app\/center\//i.test(parsed.pathname))
    ) {
      return { allowed: false, reason: 'Open a supported NetSuite record page.', url: safeUrl };
    }
    if (/(?:^|\/)(?:search|reportrunner|report|workflow(?:manager|list|desktop|wizard)?|scriptnotearchive|savedsearchlist)\.nl$/i.test(parsed.pathname)) {
      return { allowed: false, reason: 'Advanced sublist grids run only on record view pages.', url: safeUrl };
    }
    if (!/^\d+$/.test(recordId)) {
      return { allowed: false, reason: 'Open a NetSuite record view page with a numeric internal ID.', url: safeUrl };
    }
    if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) {
      return { allowed: false, reason: 'Advanced sublist grids are read-only and do not run in edit mode.', recordId, url: safeUrl };
    }
    return { allowed: true, recordId, url: safeUrl };
  } catch {
    return { allowed: false, reason: 'Unable to parse the current NetSuite URL.', url: '' };
  }
}

export function buildRecordXmlUrl(url: string): string | undefined {
  const eligibility = evaluateSublistGridPage(url);
  if (!eligibility.allowed) return undefined;

  const parsed = new URL(eligibility.url);
  if (/^\/next\//i.test(parsed.pathname)) return undefined;
  parsed.searchParams.set('xml', 't');
  return sanitizeNetSuiteUrl(parsed.href);
}

function resolveMachineId(table: HTMLTableElement): string | undefined {
  const explicit =
    table.getAttribute('data-nsps-id') ??
    table.getAttribute('data-ns-sublist-id') ??
    table.getAttribute('data-sublist-id');
  if (explicit) return normalizeId(explicit.replace(/^machine[_:-]/i, ''));

  const layer = table.closest<HTMLElement>('[data-nsps-layer]');
  const layerId = layer?.getAttribute('data-nsps-layer');
  if (layerId) return normalizeId(layerId.replace(/^machine[_:-]/i, ''));

  const fromId = table.id?.replace(/_(splits|tab)$/i, '');
  if (fromId) return normalizeId(fromId);

  const rowId = table.querySelector<HTMLTableRowElement>('tr[id]')?.id;
  const rowMatch = rowId?.match(/^([a-z0-9_]+?)(?:row|_row|line|_line)?\d+$/i);
  return rowMatch?.[1] ? normalizeId(rowMatch[1]) : undefined;
}

function hasViewModeSublistShape(table: HTMLTableElement): boolean {
  if (
    !table.classList.contains('uir-machine-table') &&
    !/_splits$/i.test(table.id) &&
    !table.hasAttribute('data-ns-sublist-id') &&
    !table.hasAttribute('data-sublist-id')
  ) return false;
  if (table.classList.contains('uir-edit-machine-table')) return false;
  if (table.querySelector('tr.uir-machine-button-row')) return false;

  const headerCells = Array.from(
    table.querySelectorAll<HTMLElement>('tr.uir-machine-headerrow th, tr.uir-machine-headerrow td, thead th, thead td, tr:first-child th'),
  ).filter((cell) => cellText(cell));
  if (headerCells.length < 2) return false;

  const dataRows = getViewModeDataRows(table);
  return dataRows.length > 0;
}

function isVisibleSublistElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function getViewModeDataRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).filter(
    (row) =>
      row.querySelectorAll('td').length > 0 &&
      !row.classList.contains('uir-machine-headerrow') &&
      !row.classList.contains('uir-machine-button-row') &&
      !row.querySelector('th'),
  );
}

function getHeaderCells(table: HTMLTableElement): HTMLElement[] {
  const headerRow = getHeaderRow(table);
  if (!headerRow) return [];
  return Array.from(headerRow.querySelectorAll<HTMLElement>('th, td'))
    .filter((cell) => cell.getAttribute(LINE_NUMBER_CELL_ATTRIBUTE) !== '1')
    .filter((cell) => cellText(cell));
}

function getHeaderRow(table: HTMLTableElement): HTMLTableRowElement | null {
  return (
    table.querySelector<HTMLTableRowElement>('tr.uir-machine-headerrow') ??
    table.querySelector<HTMLTableRowElement>('thead tr') ??
    table.querySelector<HTMLTableRowElement>('tr')
  );
}

function getCandidateLabel(root: ParentNode, table: HTMLTableElement, id: string): string {
  const explicit = table.getAttribute('aria-label') ?? table.getAttribute('data-label') ?? table.caption?.textContent;
  if (cleanText(explicit)) return cleanText(explicit);

  const doc = getDocument(root);
  const label =
    (doc.getElementById(`${id}_txt`) as HTMLElement | null) ??
    (doc.getElementById(`${id}_lnk`) as HTMLElement | null) ??
    (doc.querySelector(`[data-ns-sublist-label="${id}"]`) as HTMLElement | null);
  return label ? cellText(label) || id : id;
}

function getColumnIdFromHeader(header: HTMLElement, label: string, index: number): string {
  const explicit =
    header.getAttribute('data-ns-column-id') ??
    header.getAttribute('data-column-id') ??
    header.getAttribute('data-fieldid') ??
    header.getAttribute('data-field-id');
  if (explicit) return normalizeId(explicit);

  const fromId = header.id
    ?.replace(/(_fs_lbl|_lbl|_uir_label|_header|_col)$/gi, '')
    .replace(/^custpage_/i, '')
    .toLowerCase();
  if (fromId) return fromId;

  const nspsId = header.getAttribute('data-nsps-id');
  const nspsMatch = nspsId?.match(/columnheader__(.+)$/i);
  if (nspsMatch?.[1]) return normalizedLabelId(nspsMatch[1], index);

  return normalizedLabelId(label, index);
}

function collectAdvancedSublistCandidateCollection(
  root: ParentNode = document,
): AdvancedSublistCandidateCollection {
  const adapter = resolveNetSuiteUiAdapter(root);
  const contentRoot = adapter.contentRoot;
  const candidates: AdvancedSublistCandidate[] = [];
  const seen = new Set<string>();
  const adapterSublists = adapter.collectSublists();
  const sublistByElement = new Map(adapterSublists.map((sublist) => [sublist.element, sublist]));
  const candidateElements = Array.from(new Set([
    ...adapterSublists
      .filter((sublist) => isNetSuiteSublistVisible(sublist) || sublist.element.hasAttribute(GRID_HIDDEN_ATTRIBUTE))
      .map((sublist) => sublist.element)
      .filter((element): element is HTMLTableElement => element.tagName === 'TABLE'),
    ...Array.from(contentRoot.querySelectorAll<HTMLTableElement>('table.uir-machine-table, table[id$="_splits"]')),
  ])).filter((table) => {
    const sublist = sublistByElement.get(table);
    return table.hasAttribute(GRID_HIDDEN_ATTRIBUTE) ||
      (sublist ? isNetSuiteSublistVisible(sublist) : isVisibleSublistElement(table));
  });
  let candidatesTotal = 0;
  let columnsTruncated = false;
  let domRowsTruncated = false;

  for (const table of candidateElements.slice(0, SUBLIST_CANDIDATE_ELEMENT_LIMIT)) {
    if (!hasViewModeSublistShape(table)) continue;
    const id = resolveMachineId(table);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    candidatesTotal += 1;

    const headerCells = getHeaderCells(table);
    if (headerCells.length > SUBLIST_COLUMN_LIMIT) columnsTruncated = true;
    const dataRowCount = getViewModeDataRows(table).length;
    if (dataRowCount > SUBLIST_DOM_ROW_LIMIT) domRowsTruncated = true;
    if (candidates.length >= SUBLIST_CANDIDATE_LIMIT) continue;
    const columns = headerCells.slice(0, SUBLIST_COLUMN_LIMIT).map((header, index) => {
      const label = cellText(header) || `Column ${index + 1}`;
      return {
        id: getColumnIdFromHeader(header, label, index),
        index,
        label,
        source: 'dom' as const,
      };
    }).filter((column) => !isSensitiveColumn(`${column.id} ${column.label}`));
    if (!columns.length) continue;
    const rowCount = Math.min(dataRowCount, SUBLIST_DOM_ROW_LIMIT);

    candidates.push({
      columns,
      id,
      label: getCandidateLabel(contentRoot, table, id),
      rowCount,
      table,
    });
  }

  return {
    candidateElementsCaptured: Math.min(candidateElements.length, SUBLIST_CANDIDATE_ELEMENT_LIMIT),
    candidateElementsTotal: candidateElements.length,
    candidates: candidates.sort((a, b) => a.id.localeCompare(b.id)),
    candidatesTotal,
    columnsTruncated,
    domRowsTruncated,
  };
}

export function collectAdvancedSublistCandidates(root: ParentNode = document): AdvancedSublistCandidate[] {
  return collectAdvancedSublistCandidateCollection(root).candidates;
}

function cleanXmlValue(value: string | null | undefined): string {
  const cleaned = cleanText(value);
  return cleaned.toLowerCase() === 'null' ? '' : cleaned;
}

function isAuxiliaryXmlField(fieldId: string): boolean {
  const normalized = normalizeId(fieldId);
  return AUXILIARY_XML_FIELDS.has(normalized) || normalized.endsWith('_display') || normalized.endsWith('url');
}

function parseRecordXmlSublistCollection(xml: string): ParsedXmlSublistCollection {
  if (xml.length > SUBLIST_XML_RESPONSE_LIMIT) {
    throw new Error(`Record XML exceeds the ${SUBLIST_XML_RESPONSE_LIMIT}-character limit.`);
  }
  const parser = new DOMParser();
  const xmlDocument = parser.parseFromString(xml, 'application/xml');
  if (xmlDocument.querySelector('parsererror')) {
    throw new Error('Unable to parse record XML.');
  }

  const machineElements = Array.from(xmlDocument.querySelectorAll('machine[name]'));
  let rowsCaptured = 0;
  const rowsTotal = xmlDocument.querySelectorAll('machine[name] > line').length;
  let columnsTruncated = false;
  let valuesTruncated = false;
  const sublists = machineElements.slice(0, SUBLIST_XML_MACHINE_LIMIT).map((machine) => {
    const id = normalizeId(machine.getAttribute('name'));
    const rawDeclaredFields = (machine.getAttribute('fields') ?? '').split(',');
    if (rawDeclaredFields.length > SUBLIST_COLUMN_LIMIT) columnsTruncated = true;
    const declaredFields = rawDeclaredFields
      .map(normalizeId)
      .filter((field) => Boolean(field) && !isSensitiveColumn(field))
      .slice(0, SUBLIST_COLUMN_LIMIT);
    const lineElements = Array.from(machine.querySelectorAll('line'));
    const remainingRows = Math.max(0, SUBLIST_XML_ROW_LIMIT - rowsCaptured);
    const rows = lineElements.slice(0, remainingRows).map((line) => {
      const values: Record<string, string> = {};
      const children = Array.from(line.children);
      if (children.length > SUBLIST_COLUMN_LIMIT) columnsTruncated = true;
      for (const child of children.slice(0, SUBLIST_COLUMN_LIMIT)) {
        const fieldId = normalizeId(child.tagName);
        if (!fieldId || isSensitiveColumn(fieldId)) continue;
        if ((child.textContent ?? '').trim().replace(/\s+/g, ' ').length > SUBLIST_VALUE_LIMIT) {
          valuesTruncated = true;
        }
        values[fieldId] = cleanXmlValue(child.textContent);
      }
      return values;
    });
    rowsCaptured += rows.length;
    const rowFields = rows.flatMap((row) => Object.keys(row));
    return {
      fields: [...new Set([...declaredFields, ...rowFields])].slice(0, SUBLIST_COLUMN_LIMIT),
      id,
      rows,
    };
  }).filter((sublist) => sublist.id);
  return {
    rowsCaptured,
    rowsTotal,
    sublists,
    sublistsTotal: machineElements.length,
    columnsTruncated,
    valuesTruncated,
  };
}

export function parseRecordXmlSublists(xml: string): ParsedXmlSublist[] {
  return parseRecordXmlSublistCollection(xml).sublists;
}

export function parseSublistLinesFromRecordXml(xml: string, machineId: string): Record<string, string>[] {
  return parseRecordXmlSublists(xml).find((sublist) => sublist.id === normalizeId(machineId))?.rows ?? [];
}

function mergeGridColumns(
  candidate: AdvancedSublistCandidate,
  xmlSublist: ParsedXmlSublist,
  options: SublistGridBuildOptions,
): SublistGridColumn[] {
  const xmlFields = new Set(xmlSublist.fields.map(normalizeId));
  const columns = candidate.columns.map((column, index) => {
    const labelId = normalizedLabelId(column.label, index);
    const id = xmlFields.has(column.id) ? column.id : xmlFields.has(labelId) ? labelId : column.id;
    return { ...column, id };
  });
  const seen = new Set(columns.map((column) => column.id));

  if (options.showXmlOnlyColumns) {
    for (const field of xmlSublist.fields) {
      if (!field || seen.has(field) || isAuxiliaryXmlField(field)) continue;
      seen.add(field);
      columns.push({
        id: field,
        index: columns.length,
        label: field,
        source: 'xml',
      });
    }
  }

  return columns;
}

function getEmptyColumnIds(columns: SublistGridColumn[], rows: SublistGridRow[]): string[] {
  return columns
    .filter((column) => rows.every((row) => !cleanText(row.valuesByColumn[column.id])))
    .map((column) => column.id);
}

export function buildSublistGridModel(
  root: ParentNode,
  url: string,
  xml: string,
  options: SublistGridBuildOptions = {},
): SublistGridModel {
  const eligibility = evaluateSublistGridPage(url);
  const candidateCollection = eligibility.allowed
    ? collectAdvancedSublistCandidateCollection(root)
    : {
        candidateElementsCaptured: 0,
        candidateElementsTotal: 0,
        candidates: [],
        candidatesTotal: 0,
        columnsTruncated: false,
        domRowsTruncated: false,
      };
  const candidates = candidateCollection.candidates;
  const xmlCollection = eligibility.allowed
    ? parseRecordXmlSublistCollection(xml)
    : {
        rowsCaptured: 0,
        rowsTotal: 0,
        sublists: [],
        sublistsTotal: 0,
        columnsTruncated: false,
        valuesTruncated: false,
      };
  const xmlSublists = new Map(xmlCollection.sublists.map((sublist) => [sublist.id, sublist]));
  const grids: SublistGrid[] = [];

  if (eligibility.allowed) {
    for (const candidate of candidates) {
      const xmlSublist = xmlSublists.get(candidate.id);
      if (!xmlSublist) continue;
      const columns = mergeGridColumns(candidate, xmlSublist, options);
      const rows = xmlSublist.rows.map((row, index) => ({
        line: index + 1,
        valuesByColumn: columns.reduce<Record<string, string>>((values, column) => {
          values[column.id] = row[column.id] ?? '';
          return values;
        }, {}),
      }));
      grids.push({
        columns,
        domRowCount: candidate.rowCount,
        emptyColumnIds: getEmptyColumnIds(columns, rows),
        id: candidate.id,
        label: candidate.label,
        rows,
      });
    }
  }

  return {
    candidates,
    completeness: {
      candidateElementsCaptured: candidateCollection.candidateElementsCaptured,
      candidateElementsTotal: candidateCollection.candidateElementsTotal,
      candidatesCaptured: candidates.length,
      candidatesTotal: candidateCollection.candidatesTotal,
      columnsTruncated: candidateCollection.columnsTruncated || xmlCollection.columnsTruncated,
      domRowsTruncated: candidateCollection.domRowsTruncated,
      truncated:
        candidateCollection.candidateElementsTotal > candidateCollection.candidateElementsCaptured ||
        candidateCollection.candidatesTotal > candidates.length ||
        candidateCollection.columnsTruncated ||
        candidateCollection.domRowsTruncated ||
        xmlCollection.sublistsTotal > xmlCollection.sublists.length ||
        xmlCollection.rowsTotal > xmlCollection.rowsCaptured ||
        xmlCollection.columnsTruncated ||
        xmlCollection.valuesTruncated,
      valuesTruncated: xmlCollection.valuesTruncated,
      xmlRowsCaptured: xmlCollection.rowsCaptured,
      xmlRowsTotal: xmlCollection.rowsTotal,
      xmlSublistsCaptured: xmlCollection.sublists.length,
      xmlSublistsTotal: xmlCollection.sublistsTotal,
    },
    eligibility,
    grids,
    url: eligibility.url,
    xmlUrl: buildRecordXmlUrl(url),
  };
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

export function getFilteredSortedRows(
  grid: SublistGrid,
  query = '',
  sort?: SublistGridSort,
): SublistGridRow[] {
  const normalizedQuery = query.trim().toLowerCase();
  const filtered = normalizedQuery
    ? grid.rows.filter((row) =>
        [String(row.line), ...grid.columns.map((column) => row.valuesByColumn[column.id] ?? '')]
          .join(' ')
          .toLowerCase()
          .includes(normalizedQuery),
      )
    : [...grid.rows];

  if (!sort) return filtered;
  const direction = sort.direction === 'desc' ? -1 : 1;
  return filtered.sort((left, right) =>
    direction * compareText(left.valuesByColumn[sort.columnId] ?? '', right.valuesByColumn[sort.columnId] ?? ''),
  );
}

export function paginateGridRows(rows: readonly SublistGridRow[], page = 1, pageSize = DEFAULT_PAGE_SIZE): SublistGridRow[] {
  const safePage = Math.max(1, page);
  const safePageSize = Math.max(1, pageSize);
  return rows.slice((safePage - 1) * safePageSize, safePage * safePageSize);
}

export function serializeSublistGridRowsToCsv(
  grid: SublistGrid,
  rows: readonly SublistGridRow[] = grid.rows,
  columns: readonly SublistGridColumn[] = grid.columns,
): string {
  return [
    ['line', ...columns.map((column) => column.id)].map(escapeSublistCsv).join(','),
    ...rows.map((row) =>
      [String(row.line), ...columns.map((column) => row.valuesByColumn[column.id] ?? '')].map(escapeSublistCsv).join(','),
    ),
  ].join('\n');
}

export function serializeSublistGridRowsToJson(
  grid: SublistGrid,
  rows: readonly SublistGridRow[] = grid.rows,
  columns: readonly SublistGridColumn[] = grid.columns,
): string {
  return JSON.stringify({
    columns,
    id: grid.id,
    label: grid.label,
    rows: rows.map((row) => ({
      line: row.line,
      values: columns.reduce<Record<string, string>>((values, column) => {
        values[column.id] = row.valuesByColumn[column.id] ?? '';
        return values;
      }, {}),
    })),
  }, null, 2);
}

function collectPreviewRows(
  sublist: NetSuiteSublistReference,
  limit = SUBLIST_PREVIEW_ROW_LIMIT,
): SublistWorkbenchPreviewRow[] {
  const allowedColumns = sublist.columns
    .filter((column) => !isSensitiveColumn(`${column.id ?? ''} ${column.label}`))
    .slice(0, 8);
  return collectNetSuiteSublistRows(sublist, limit, SUBLIST_COLUMN_LIMIT).map((row, index) => ({
    line: index + 1,
    values: allowedColumns
      .map((column) => row.values[column.id ?? column.label]?.text ?? '')
      .filter(Boolean),
  }));
}

function toWorkbenchItem(sublist: NetSuiteSublistReference): SublistWorkbenchItem {
  return {
    columnCount: sublist.columnCount,
    columns: sublist.columns
      .filter((column) => !isSensitiveColumn(`${column.id ?? ''} ${column.label}`))
      .slice(0, SUBLIST_COLUMN_LIMIT)
      .map((column) => column.id ?? column.label)
      .filter(Boolean),
    id: sublist.id,
    label: sublist.label,
    previewRows: collectPreviewRows(sublist),
    rowCount: Math.min(sublist.rowCount, SUBLIST_DOM_ROW_LIMIT),
    uiMode: sublist.uiMode,
  };
}

export function buildSublistWorkbenchReport(
  root: ParentNode = document,
  url = location.href,
): SublistWorkbenchReport {
  if (!isSupportedSublistWorkbenchPage(root, url)) {
    return {
      capturedSublists: 0,
      sublists: [],
      totalRows: 0,
      totalSublists: 0,
      truncated: false,
      url: evaluateSublistGridPage(url).url,
    };
  }
  const allSublists = resolveNetSuiteUiAdapter(root).collectSublists()
    .filter(isNetSuiteSublistVisible)
    .filter((sublist) => sublist.rowCount > 0 || sublist.columnCount > 0);
  const sublists = allSublists.slice(0, SUBLIST_CANDIDATE_LIMIT);
  return {
    capturedSublists: sublists.length,
    sublists: sublists.map(toWorkbenchItem),
    totalRows: sublists.reduce(
      (total, sublist) => Math.min(SUBLIST_DOM_ROW_LIMIT, total + sublist.rowCount),
      0,
    ),
    totalSublists: allSublists.length,
    truncated: allSublists.length > sublists.length || sublists.some((sublist) => sublist.rowCount > SUBLIST_DOM_ROW_LIMIT),
    url: sanitizeNetSuiteUrl(url),
  };
}

export function serializeSublistWorkbenchMarkdown(report: SublistWorkbenchReport): string {
  const sections = report.sublists.map((sublist) => {
    const preview = sublist.previewRows.map(
      (row) => `| ${row.line} | ${row.values.map(escapeMarkdown).join(' | ')} |`,
    );
    return [
      `## ${escapeMarkdown(sublist.label)} (${escapeMarkdown(sublist.id)})`,
      '',
      `Rows: ${sublist.rowCount}`,
      `Columns: ${sublist.columnCount}`,
      `UI mode: ${sublist.uiMode}`,
      '',
      '| Line | Preview values |',
      '| ---: | --- |',
      ...preview,
    ].join('\n');
  });
  return [
    '# Sublist Workbench',
    '',
    `Source: ${report.url}`,
    `Captured sublists: ${report.capturedSublists}/${report.totalSublists}`,
    `Truncated: ${report.truncated ? 'yes' : 'no'}`,
    '',
    ...sections,
  ].join('\n\n');
}

function lineHeaderLabel(): string {
  return t('sublistWorkbenchLineHeader', 'Line');
}

function lineNumberCellLabel(): string {
  return t('sublistWorkbenchLineCellLabel', 'RaccoDeck display-only line number');
}

function hasNativeLineNumberColumn(table: HTMLTableElement): boolean {
  if (table.hasAttribute(LINE_NUMBERED_TABLE_ATTRIBUTE)
    || table.querySelector(`[${LINE_NUMBER_CELL_ATTRIBUTE}="1"]`)) return true;
  const firstHeader = getHeaderCells(table)[0];
  const text = cellText(firstHeader).toLowerCase();
  return /^(?:#|line|line no\.?|line number|no\.?|number)$/.test(text);
}

function lineNumberState(doc: Document): SublistLineNumberState {
  const existing = lineNumberStates.get(doc);
  if (existing) return existing;
  const bridge = createNativeStyleBridge({
    document: doc,
    moduleId: 'sublist-workbench-lines',
    css: `
    [data-nsp-sublist-workbench-lines] {
      background: #f5f7f9;
      border-right: 1px solid #d8dee6;
      box-sizing: border-box;
      color: #52616f;
      font-weight: 600;
      min-width: 44px;
      text-align: right;
      white-space: nowrap;
      width: 44px;
    }
  `,
  });
  const state = { bridge, cells: new Set<HTMLElement>(), tables: new Set<HTMLTableElement>() };
  lineNumberStates.set(doc, state);
  return state;
}

export function cleanupSublistLineNumbers(root: ParentNode = document): number {
  const contentRoot = getContentRoot(root);
  const doc = getDocument(root);
  const state = lineNumberStates.get(doc);
  if (!state) return 0;
  // Shared number markers describe a column, not its owner. Retain exact nodes
  // and let the bridge release only the marker/style contributions it owns.
  const inRoot = (node: HTMLElement): boolean => contentRoot === doc
    ? node.ownerDocument === doc
    : (contentRoot as Node).contains(node);
  let restored = 0;
  for (const cell of state.cells) {
    if (!inRoot(cell)) continue;
    if (cell.getAttribute(state.bridge.marker) === '') cell.remove();
    state.bridge.release(cell);
    state.cells.delete(cell);
  }
  for (const table of state.tables) {
    if (!inRoot(table)) continue;
    if (table.getAttribute(LINE_NUMBERED_TABLE_ATTRIBUTE) === '1'
      && !table.querySelector(`[${LINE_NUMBER_CELL_ATTRIBUTE}="1"]`)) {
      table.removeAttribute(LINE_NUMBERED_TABLE_ATTRIBUTE);
      restored += 1;
    }
    state.tables.delete(table);
  }
  if (state.cells.size === 0 && state.tables.size === 0) {
    state.bridge.destroy();
    lineNumberStates.delete(doc);
  }
  return restored;
}

export function attachSublistLineNumbers(root: ParentNode = document): SublistLineNumberAttachment[] {
  cleanupSublistLineNumbers(root);
  const candidates = collectAdvancedSublistCandidates(root);
  const doc = getDocument(root);
  const attachments: SublistLineNumberAttachment[] = [];

  for (const candidate of candidates) {
    if (hasNativeLineNumberColumn(candidate.table)) continue;
    const headerRow = getHeaderRow(candidate.table);
    const dataRows = getViewModeDataRows(candidate.table).slice(0, SUBLIST_DOM_ROW_LIMIT);
    if (!headerRow || dataRows.length === 0) continue;

    const state = lineNumberState(doc);
    const headerCell = doc.createElement('th');
    headerCell.className = 'nsp-sublist-line-number-cell';
    headerCell.setAttribute(LINE_NUMBER_CELL_ATTRIBUTE, '1');
    headerCell.setAttribute('scope', 'col');
    headerCell.textContent = lineHeaderLabel();
    state.bridge.mark(headerCell);
    state.cells.add(headerCell);
    headerRow.prepend(headerCell);

    dataRows.forEach((row, index) => {
      const cell = doc.createElement('td');
      cell.className = 'nsp-sublist-line-number-cell';
      cell.setAttribute(LINE_NUMBER_CELL_ATTRIBUTE, '1');
      cell.setAttribute('aria-label', `${lineNumberCellLabel()} ${index + 1}`);
      cell.textContent = String(index + 1);
      state.bridge.mark(cell);
      state.cells.add(cell);
      row.prepend(cell);
    });

    candidate.table.setAttribute(LINE_NUMBERED_TABLE_ATTRIBUTE, '1');
    state.tables.add(candidate.table);
    attachments.push({
      id: candidate.id,
      label: candidate.label,
      rowCount: dataRows.length,
    });
  }

  return attachments;
}

function createSublistWorkbenchButton(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', onClick);
  return button;
}

function setLocalStatus(element: HTMLElement, text: string, tone: 'neutral' | 'success' | 'warning' | 'error' = 'neutral'): void {
  element.textContent = text;
  element.dataset.tone = tone;
}

function renderInfoCard(titleText: string, bodyText: string): HTMLElement {
  const card = document.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '6px';
  card.style.padding = '10px';
  const title = document.createElement('strong');
  title.textContent = titleText;
  const body = document.createElement('p');
  body.className = 'muted';
  body.textContent = bodyText;
  card.append(title, body);
  return card;
}

function ensureGridStyle(root: ShadowRoot): void {
  if (root.querySelector('style[data-nsp-sublist-workbench-grid-style]')) return;
  const style = root.ownerDocument.createElement('style');
  style.setAttribute('data-nsp-sublist-workbench-grid-style', '1');
  style.textContent = `
    :host {
      all: initial;
      display: block;
      box-sizing: border-box;
    }
    .nsp-sublist-grid-host {
      background: #ffffff;
      border: 1px solid #cbd5df;
      border-radius: 6px;
      box-sizing: border-box;
      color: #1f2933;
      display: grid;
      font: 12px/1.4 Arial, sans-serif;
      gap: 8px;
      margin: 8px 0 12px;
      padding: 10px;
    }
    .nsp-sublist-grid-header, .nsp-sublist-grid-toolbar, .nsp-sublist-grid-pager {
      align-items: center;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .nsp-sublist-grid-header { justify-content: space-between; }
    .nsp-sublist-grid-title { display: grid; gap: 2px; }
    .nsp-sublist-grid-title strong { font-size: 13px; }
    .nsp-sublist-grid-title span, .nsp-sublist-grid-status { color: #52616f; }
    .nsp-sublist-grid-host input, .nsp-sublist-grid-host select, .nsp-sublist-grid-host button {
      box-sizing: border-box;
      font: inherit;
    }
    .nsp-sublist-grid-host input, .nsp-sublist-grid-host select {
      border: 1px solid #aeb7c2;
      border-radius: 3px;
      padding: 5px 7px;
    }
    .nsp-sublist-grid-host button {
      background: #f5f7f9;
      border: 1px solid #aeb7c2;
      border-radius: 4px;
      color: #1f2933;
      cursor: pointer;
      min-height: 28px;
      padding: 4px 8px;
    }
    .nsp-sublist-grid-host button:disabled { cursor: not-allowed; opacity: 0.55; }
    .nsp-sublist-grid-scroll { overflow: auto; }
    .nsp-sublist-grid-table {
      border-collapse: collapse;
      min-width: 100%;
      table-layout: fixed;
    }
    .nsp-sublist-grid-table th, .nsp-sublist-grid-table td {
      border-bottom: 1px solid #e2e8f0;
      max-width: 280px;
      overflow-wrap: anywhere;
      padding: 5px 6px;
      text-align: left;
      vertical-align: top;
    }
    .nsp-sublist-grid-table th {
      background: #edf3f6;
      position: sticky;
      top: 0;
      z-index: 1;
    }
    .nsp-sublist-grid-empty { color: #7c2d12; padding: 8px 0; }
  `;
  root.append(style);
}

function gridBridge(doc: Document): NativeStyleBridge {
  const existing = gridBridges.get(doc);
  if (existing) return existing;
  const bridge = createNativeStyleBridge({
    document: doc,
    moduleId: 'sublist-workbench-grid',
    css: `
      /* The native sublist is temporarily replaced by the adjacent isolated grid. */
      [data-nsp-sublist-workbench-grid] { display: none !important; }
    `,
  });
  gridBridges.set(doc, bridge);
  return bridge;
}

function sanitizeFilename(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'sublist';
}

function renderGridTable(
  table: HTMLTableElement,
  grid: SublistGrid,
  state: {
    page: number;
    pageSize: number;
    query: string;
    showEmptyColumns: boolean;
    sort?: SublistGridSort;
  },
  status: HTMLElement,
  onStateChange?: () => void,
): void {
  const columns = state.showEmptyColumns
    ? grid.columns
    : grid.columns.filter((column) => !grid.emptyColumnIds.includes(column.id));
  const filteredRows = getFilteredSortedRows(grid, state.query, state.sort);
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / state.pageSize));
  state.page = Math.min(Math.max(1, state.page), totalPages);
  const pageRows = paginateGridRows(filteredRows, state.page, state.pageSize);

  table.textContent = '';
  if (!columns.length) {
    setLocalStatus(status, 'All columns are empty for this sublist.', 'warning');
    return;
  }
  if (!filteredRows.length) {
    setLocalStatus(status, 'No rows match your filter.', 'warning');
  } else {
    setLocalStatus(
      status,
      `${filteredRows.length} filtered row(s), page ${state.page} of ${totalPages}.`,
      'success',
    );
  }

  const head = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const lineHeader = document.createElement('th');
  lineHeader.textContent = 'Line';
  headerRow.append(lineHeader);
  for (const column of columns) {
    const header = document.createElement('th');
    const sortButton = createSublistWorkbenchButton(column.label, () => {
      const current = state.sort?.columnId === column.id ? state.sort.direction : undefined;
      state.sort = { columnId: column.id, direction: current === 'asc' ? 'desc' : 'asc' };
      state.page = 1;
      if (onStateChange) {
        onStateChange();
      } else {
        renderGridTable(table, grid, state, status);
      }
    });
    if (state.sort?.columnId === column.id) {
      sortButton.textContent = `${column.label} ${state.sort.direction}`;
    }
    header.append(sortButton);
    headerRow.append(header);
  }
  head.append(headerRow);

  const body = document.createElement('tbody');
  for (const rowData of pageRows) {
    const row = document.createElement('tr');
    const line = document.createElement('td');
    line.textContent = String(rowData.line);
    row.append(line);
    for (const column of columns) {
      const cell = document.createElement('td');
      cell.textContent = rowData.valuesByColumn[column.id] ?? '';
      row.append(cell);
    }
    body.append(row);
  }

  table.append(head, body);
}

function renderInlineGrid(grid: SublistGrid, options: SublistGridBuildOptions = {}): HTMLElement {
  const host = document.createElement('div');
  host.setAttribute(GRID_HOST_ATTRIBUTE, '1');
  host.setAttribute('data-nsp-shadow-surface', 'sublist-workbench-grid');
  const shadow = host.attachShadow({ mode: 'open' });
  ensureGridStyle(shadow);
  const surface = document.createElement('section');
  surface.className = 'nsp-sublist-grid-host';
  surface.setAttribute('aria-label', `Advanced sublist grid for ${grid.label}`);

  const state = {
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    query: '',
    showEmptyColumns: Boolean(options.showXmlOnlyColumns),
    sort: undefined as SublistGridSort | undefined,
  };

  const header = document.createElement('div');
  header.className = 'nsp-sublist-grid-header';
  const title = document.createElement('div');
  title.className = 'nsp-sublist-grid-title';
  const strong = document.createElement('strong');
  strong.textContent = `${grid.label} (${grid.id})`;
  const meta = document.createElement('span');
  meta.textContent = `Advanced read-only grid | ${grid.rows.length} XML row(s) | ${grid.columns.length} column(s)`;
  title.append(strong, meta);
  header.append(title);

  const toolbar = document.createElement('div');
  toolbar.className = 'nsp-sublist-grid-toolbar';

  const filter = document.createElement('input');
  filter.type = 'search';
  filter.placeholder = 'Filter rows...';
  filter.setAttribute('aria-label', `Filter ${grid.label} rows`);

  const pageSize = document.createElement('select');
  pageSize.setAttribute('aria-label', `Rows per page for ${grid.label}`);
  for (const value of PAGE_SIZE_OPTIONS) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = `${value} / page`;
    option.selected = value === state.pageSize;
    pageSize.append(option);
  }

  const table = document.createElement('table');
  table.className = 'nsp-sublist-grid-table';
  const status = document.createElement('p');
  status.className = 'nsp-sublist-grid-status';
  status.setAttribute('aria-live', 'polite');

  let render = () => {
    renderGridTable(table, grid, state, status);
  };

  const emptyToggle = createSublistWorkbenchButton(`Show empty (${grid.emptyColumnIds.length})`, () => {
    state.showEmptyColumns = !state.showEmptyColumns;
    emptyToggle.textContent = state.showEmptyColumns ? 'Hide empty' : `Show empty (${grid.emptyColumnIds.length})`;
    render();
  }, grid.emptyColumnIds.length === 0);

  const exportJson = createSublistWorkbenchButton('Export JSON', () => {
    const columns = state.showEmptyColumns
      ? grid.columns
      : grid.columns.filter((column) => !grid.emptyColumnIds.includes(column.id));
    const rows = getFilteredSortedRows(grid, state.query, state.sort);
    downloadTextFile(
      `netsuite-${sanitizeFilename(grid.id)}-grid.json`,
      serializeSublistGridRowsToJson(grid, rows, columns),
      'application/json;charset=utf-8',
    );
  });
  const exportCsv = createSublistWorkbenchButton('Export CSV', () => {
    const columns = state.showEmptyColumns
      ? grid.columns
      : grid.columns.filter((column) => !grid.emptyColumnIds.includes(column.id));
    const rows = getFilteredSortedRows(grid, state.query, state.sort);
    downloadTextFile(
      `netsuite-${sanitizeFilename(grid.id)}-grid.csv`,
      serializeSublistGridRowsToCsv(grid, rows, columns),
      'text/csv;charset=utf-8',
    );
  });

  const previous = createSublistWorkbenchButton('Previous', () => {
    state.page -= 1;
    render();
  });
  const next = createSublistWorkbenchButton('Next', () => {
    state.page += 1;
    render();
  });

  filter.addEventListener('input', () => {
    state.query = filter.value;
    state.page = 1;
    render();
  });
  pageSize.addEventListener('change', () => {
    state.pageSize = Number(pageSize.value) || DEFAULT_PAGE_SIZE;
    state.page = 1;
    render();
  });

  toolbar.append(filter, pageSize, emptyToggle, exportJson, exportCsv);
  const pager = document.createElement('div');
  pager.className = 'nsp-sublist-grid-pager';
  pager.append(previous, next);
  header.append(toolbar);

  const scroll = document.createElement('div');
  scroll.className = 'nsp-sublist-grid-scroll';
  scroll.append(table);
  surface.append(header, status, scroll, pager);

  render = () => {
    renderGridTable(table, grid, state, status, render);
    const filteredRows = getFilteredSortedRows(grid, state.query, state.sort);
    const totalPages = Math.max(1, Math.ceil(filteredRows.length / state.pageSize));
    previous.disabled = state.page <= 1;
    next.disabled = state.page >= totalPages;
  };
  render();

  shadow.append(surface);
  return host;
}

export function cleanupSublistGrids(root: ParentNode = document): number {
  let removed = 0;
  const contentRoot = getContentRoot(root);
  for (const host of Array.from(contentRoot.querySelectorAll<HTMLElement>(`[${GRID_HOST_ATTRIBUTE}="1"]`))) {
    host.remove();
    removed += 1;
  }
  gridBridges.get(getDocument(root))?.destroy();
  gridBridges.delete(getDocument(root));
  return removed;
}

function assertRecordXmlIdentity(xml: string, expectedRecordId: string): void {
  const xmlDocument = new DOMParser().parseFromString(xml, 'application/xml');
  if (xmlDocument.querySelector('parsererror')) throw new Error('Unable to parse record XML.');
  const record = xmlDocument.querySelector('record');
  const recordId = record?.getAttribute('id') ?? record?.getAttribute('internalid') ?? record?.getAttribute('internalId');
  if (!record || recordId !== expectedRecordId) {
    throw new Error('Record XML did not match the current record target.');
  }
}

function isSameRecordTarget(initialUrl: string, currentUrl: string): boolean {
  const initial = evaluateSublistGridPage(initialUrl);
  const current = evaluateSublistGridPage(currentUrl);
  if (!initial.allowed || !current.allowed || initial.recordId !== current.recordId) return false;
  try {
    const left = new URL(initial.url);
    const right = new URL(current.url);
    return left.origin === right.origin && left.pathname === right.pathname;
  } catch {
    return false;
  }
}

export async function fetchRecordXml(
  url: string,
  fetcher: typeof fetch = fetch,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<string> {
  const eligibility = evaluateSublistGridPage(url);
  const xmlUrl = buildRecordXmlUrl(url);
  if (!xmlUrl || !eligibility.recordId) {
    throw new Error(eligibility.reason ?? 'This page cannot provide record XML.');
  }

  const controller = new AbortController();
  const abortFromParent = () => controller.abort(options.signal?.reason);
  options.signal?.addEventListener('abort', abortFromParent, { once: true });
  if (options.signal?.aborted) abortFromParent();
  const timer = setTimeout(
    () => controller.abort(new DOMException('Record XML request timed out.', 'TimeoutError')),
    options.timeoutMs ?? SUBLIST_XML_FETCH_TIMEOUT_MS,
  );

  try {
    const response = await fetcher(xmlUrl, {
      credentials: 'include',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Failed to fetch record XML (${response.status}).`);
    if (response.url) {
      const expected = new URL(xmlUrl);
      const received = new URL(response.url);
      const receivedRecordId = received.searchParams.get('id');
      if (
        received.origin !== expected.origin ||
        received.pathname !== expected.pathname ||
        (receivedRecordId !== null && receivedRecordId !== eligibility.recordId)
      ) {
        throw new Error('Record XML response crossed the requested record boundary.');
      }
    }
    const contentLength = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(contentLength) && contentLength > SUBLIST_XML_RESPONSE_LIMIT) {
      throw new Error(`Record XML exceeds the ${SUBLIST_XML_RESPONSE_LIMIT}-byte limit.`);
    }
    const contentType = response.headers?.get?.('content-type') ?? '';
    if (contentType && !/(?:xml|text\/plain)/i.test(contentType)) {
      throw new Error('Record XML response used an unsupported content type.');
    }
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > SUBLIST_XML_RESPONSE_LIMIT) {
      throw new Error(`Record XML exceeds the ${SUBLIST_XML_RESPONSE_LIMIT}-byte limit.`);
    }
    if (!/<\s*(?:nsResponse|record)\b/i.test(text)) {
      throw new Error('This page does not return record XML. Open the record in view mode to use Grid.');
    }
    assertRecordXmlIdentity(text, eligibility.recordId);
    return text;
  } catch (error) {
    if (controller.signal.aborted) {
      const reason = controller.signal.reason;
      if (reason instanceof DOMException && reason.name === 'TimeoutError') {
        throw new Error('Record XML request timed out.');
      }
      throw new Error('Record XML request was cancelled.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abortFromParent);
  }
}

export async function attachSublistGrids(options: AttachSublistGridsOptions = {}): Promise<AttachSublistGridsResult> {
  const root = options.root ?? document;
  const url = options.url ?? location.href;
  const eligibility = evaluateSublistGridPage(url);
  if (!eligibility.allowed) return { mounted: 0, reason: eligibility.reason };
  if (isBlockedNetSuiteDocument(root)) {
    return { mounted: 0, reason: 'Advanced sublist grids are unavailable on login, Notice, permission, or error pages.' };
  }
  if (collectAdvancedSublistCandidates(root).length === 0) {
    return { mounted: 0, reason: 'No view-mode line sublists were detected.' };
  }

  if (!buildRecordXmlUrl(url)) {
    return { mounted: 0, reason: 'Record XML is unavailable on this NetSuite UI; native sublists remain unchanged.' };
  }

  const xml = await fetchRecordXml(url, options.fetcher, { signal: options.signal });
  if (options.getCurrentUrl && !isSameRecordTarget(url, options.getCurrentUrl())) {
    return { mounted: 0, reason: 'The record changed while the XML grid was loading.' };
  }
  const model = buildSublistGridModel(root, url, xml, options);
  if (model.candidates.length === 0) return { model, mounted: 0, reason: 'No view-mode line sublists were detected.' };
  if (model.grids.length === 0) return { model, mounted: 0, reason: 'Record XML did not include rows for the visible sublists.' };

  cleanupSublistLineNumbers(root);
  cleanupSublistGrids(root);
  for (const grid of model.grids) {
    const table = model.candidates.find((candidate) => candidate.id === grid.id)?.table;
    if (!table) continue;
    const host = renderInlineGrid(grid, options);
    table.before(host);
    gridBridge(getDocument(root)).mark(table);
  }
  return { model, mounted: model.grids.length };
}

export function renderSublistWorkbenchPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const url = context.url ?? location.href;
  const showXmlOnlyColumns = booleanSetting(context.settings?.showXmlOnlyColumns);
  const showNativeLineNumbers = booleanSetting(context.settings?.showNativeLineNumbers, true);
  const report = buildSublistWorkbenchReport(document, url);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.capturedSublists}/${report.totalSublists} visible sublist/table candidate(s) captured, ${report.totalRows} visible row(s)${report.truncated ? ' (bounded capture)' : ''}. This workbench reads DOM tables only until Render inline grids is clicked.`;

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2), report.sublists.length === 0);
  appendCopyButton(toolbar, 'Copy Markdown', () => serializeSublistWorkbenchMarkdown(report), report.sublists.length === 0);

  const gridStatus = document.createElement('p');
  gridStatus.className = 'muted';
  gridStatus.setAttribute('aria-live', 'polite');
  const eligibility = evaluateSublistGridPage(url);
  const pageSupported = eligibility.allowed && !isBlockedNetSuiteDocument(document);
  setLocalStatus(
    gridStatus,
    pageSupported
      ? 'Advanced XML grids are available for this record view page.'
      : eligibility.reason ?? 'Advanced XML grids are not available on login, Notice, permission, or error pages.',
    pageSupported ? 'neutral' : 'warning',
  );

  const gridToolbar = document.createElement('div');
  gridToolbar.className = 'toolbar';
  const renderButton = createSublistWorkbenchButton('Render inline grids', () => {
    activeGridRequest?.abort();
    const request = new AbortController();
    activeGridRequest = request;
    const startedAt = performance.now();
    renderButton.disabled = true;
    renderButton.setAttribute('aria-busy', 'true');
    renderButton.textContent = 'Loading...';
    helpers?.setStatus({ text: 'Loading record XML for advanced sublist grids...', tone: 'neutral' });
    setLocalStatus(gridStatus, 'Loading record XML for advanced sublist grids...', 'neutral');
    void attachSublistGrids({
      getCurrentUrl: () => location.href,
      root: document,
      showXmlOnlyColumns,
      signal: request.signal,
      url,
    })
      .then((result) => {
        if (activeGridRequest !== request) return;
        const lineNumbered = showNativeLineNumbers && result.mounted === 0 ? attachSublistLineNumbers(document).length : 0;
        const elapsedSeconds = ((performance.now() - startedAt) / 1_000).toFixed(1);
        const completeness = result.model?.completeness;
        const suffix = completeness?.truncated ? ' Capture limits were reached.' : '';
        const text = result.mounted > 0
          ? `Rendered ${result.mounted} read-only grid(s) in ${elapsedSeconds}s.${suffix}`
          : lineNumbered > 0
            ? `No grids were rendered; added display-only line numbers to ${lineNumbered} native sublist(s).`
            : result.reason ?? 'No grids were rendered.';
        setLocalStatus(gridStatus, text, result.mounted > 0 ? 'success' : 'warning');
        helpers?.setStatus({ text, tone: result.mounted > 0 ? 'success' : 'warning' });
      })
      .catch((error) => {
        if (activeGridRequest !== request) return;
        const message = error instanceof Error ? error.message : 'Unable to render advanced grids.';
        setLocalStatus(gridStatus, message, 'error');
        helpers?.setStatus({ text: message, tone: 'error' });
      })
      .finally(() => {
        if (activeGridRequest !== request) return;
        activeGridRequest = undefined;
        renderButton.disabled = !pageSupported;
        renderButton.removeAttribute('aria-busy');
        renderButton.textContent = 'Render inline grids';
      });
  }, !pageSupported);
  const restoreButton = createSublistWorkbenchButton('Restore native sublists', () => {
    activeGridRequest?.abort();
    activeGridRequest = undefined;
    renderButton.disabled = !pageSupported;
    renderButton.removeAttribute('aria-busy');
    renderButton.textContent = 'Render inline grids';
    const removed = cleanupSublistGrids(document);
    const lineNumbered = showNativeLineNumbers ? attachSublistLineNumbers(document).length : 0;
    const text = removed > 0
      ? `Restored ${removed} native sublist(s).`
      : lineNumbered > 0
        ? `Added display-only line numbers to ${lineNumbered} native sublist(s).`
        : 'No RaccoDeck grids were active.';
    setLocalStatus(gridStatus, text, removed > 0 ? 'success' : 'neutral');
    helpers?.setStatus({ text, tone: removed > 0 ? 'success' : 'neutral' });
  });
  gridToolbar.append(renderButton, restoreButton);

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  for (const sublist of report.sublists) {
    const card = document.createElement('article');
    card.style.border = '1px solid #e2e8f0';
    card.style.borderRadius = '6px';
    card.style.padding = '10px';

    const title = document.createElement('strong');
    title.textContent = `${sublist.label} (${sublist.id})`;
    const meta = document.createElement('p');
    meta.className = 'muted';
    meta.textContent = `${sublist.rowCount} rows | ${sublist.columnCount} columns | ${sublist.uiMode}`;

    const table = document.createElement('table');
    table.innerHTML = '<thead><tr><th>Line</th><th>Preview values</th></tr></thead>';
    const body = document.createElement('tbody');
    for (const preview of sublist.previewRows.slice(0, 10)) {
      const row = document.createElement('tr');
      const line = document.createElement('td');
      line.textContent = String(preview.line);
      const values = document.createElement('td');
      values.textContent = preview.values.join(' | ');
      row.append(line, values);
      body.append(row);
    }
    table.append(body);
    card.append(title, meta, table);
    list.append(card);
  }

  root.append(
    renderInfoCard(
      'SuitePreferences 1.9 Grids parity',
      'Inline grids are read-only, same-record XML based, and never click native NetSuite refresh, save, submit, or delete controls.',
    ),
    gridStatus,
    gridToolbar,
    summary,
    toolbar,
    list,
  );
  container.textContent = '';
  container.append(root);
}

const entry: FeatureEntry = {
  onEnable(context) {
    cleanupSublistLineNumbers(document);
    const showNativeLineNumbers = booleanSetting(context.settings?.showNativeLineNumbers, true);
    if (showNativeLineNumbers && isSupportedSublistWorkbenchPage(document, context.url)) {
      attachSublistLineNumbers(document);
    }
  },
  onDisable() {
    activeGridRequest?.abort();
    activeGridRequest = undefined;
    cleanupSublistGrids(document);
    cleanupSublistLineNumbers(document);
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'sublist-workbench', context });
  },
  renderPanel(container, context, helpers) {
    renderSublistWorkbenchPanel(container, context, helpers);
  },
};

export default entry;
