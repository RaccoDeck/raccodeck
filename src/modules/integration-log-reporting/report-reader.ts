import { fetchIntegrationDocument, normalizeIntegrationDocumentUrl } from '../../core/netsuite/integration-payload';
import { readNativePagination } from './native-pagination';
import { readIntegrationRecordName } from './integration-name';
import { readNativeMachineEnvelope } from './native-machine-response';

const MACHINES = [['soaplog', 'SOAP'], ['restwslog', 'REST Web Services'], ['restletlog', 'RESTlets'], ['mcpwslog', 'MCP']] as const;
type ProjectedField = 'time' | 'duration' | 'status' | 'user' | 'httpStatus' | 'url' | 'method' | 'name' | 'resource' | 'detail';
export const INTEGRATION_REPORT_MAX_PAGES = 50;
export const INTEGRATION_REPORT_MAX_ROWS = 5000;
export const INTEGRATION_CHOICE_MAX_ITEMS = 1000;
export interface IntegrationLogField { key: string; label: string; value: string }
export interface IntegrationLogColumn { key: string; label: string }
export type IntegrationLogIssueReason = 'request-failed' | 'unsupported-structure' | 'limit';
export interface IntegrationLogIssue {
  machine: string; reason: IntegrationLogIssueReason;
  /** Local operation context only; never include URLs, response bodies or server errors. */
  stage?: 'bootstrap' | 'range';
  /** One-based native page number, omitted when the bootstrap page is not established. */
  page?: number;
}
export interface IntegrationLogRow {
  id: string; type: string; time: string; duration: number | null; status: string; user: string;
  httpStatus: string; url: string; method: string; name: string; resource: string; detailUrl?: string;
  /** Native columns declared by the source table. Optional for compatibility with existing callers. */
  fields?: IntegrationLogField[];
}
export interface IntegrationLogService {
  machine: string; label: string; status: 'complete' | 'partial' | 'unsupported' | 'error';
  columns: IntegrationLogColumn[]; rowCount: number; issues: IntegrationLogIssue[];
  /** Distinct, recognized pages read, including a captured page retained after a range failure. */
  pagesLoaded?: number;
  /** Distinct page indexes from recognized native declarations; absent when unknown. */
  pagesDeclared?: number;
}
export interface IntegrationLogReport {
  integrationId: string; integrationName: string; rows: IntegrationLogRow[]; unavailable: string[];
  status: 'complete' | 'partial' | 'unsupported' | 'error';
  issues: IntegrationLogIssue[];
  /** Always populated by this reader; optional so existing external fixtures remain source-compatible. */
  services?: IntegrationLogService[];
}
export interface IntegrationChoice { id: string; name: string; href: string }
export interface IntegrationChoiceReport {
  items: IntegrationChoice[]; status: 'complete' | 'partial' | 'unsupported' | 'error';
  issues: { reason: IntegrationLogIssueReason }[];
}
interface ParsedColumn extends IntegrationLogColumn { sourceIndex: number; projected?: ProjectedField }
interface ParsedMachineTable { recognized: boolean; columns: ParsedColumn[]; rows: IntegrationLogRow[]; confirmedEmpty?: boolean }
const clean = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim();
const semantic = (value: string) => clean(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const keyOf = (value: string) => semantic(value).replace(/\s+/g, '-').slice(0, 80);
export function isIntegrationRecordUrl(url: string): boolean {
  return Boolean(normalizeIntegrationDocumentUrl(url, url, 'record'));
}
export function integrationIdFromUrl(url: string): string | undefined {
  return isIntegrationRecordUrl(url) ? new URL(url).searchParams.get('id') || undefined : undefined;
}

function decodeJavaScriptString(source: string, start: number): { end: number; value: string } | undefined {
  const quote = source[start];
  if (quote !== '"' && quote !== "'") return undefined;
  let value = '';
  for (let index = start + 1; index < source.length; index += 1) {
    const character = source[index];
    if (character === quote) return { end: index + 1, value };
    if (character !== '\\') { value += character; continue; }
    index += 1;
    if (index >= source.length) return undefined;
    const escaped = source[index];
    if (escaped === '\n') continue;
    if (escaped === '\r') { if (source[index + 1] === '\n') index += 1; continue; }
    const simple: Record<string, string> = {
      b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '0': '\0', '\\': '\\', "'": "'", '"': '"', '/': '/',
    };
    if (Object.prototype.hasOwnProperty.call(simple, escaped)) { value += simple[escaped]; continue; }
    if (escaped === 'x' || escaped === 'u') {
      const length = escaped === 'x' ? 2 : 4;
      const digits = source.slice(index + 1, index + 1 + length);
      if (!new RegExp('^[0-9a-fA-F]{' + length + '}$').test(digits)) return undefined;
      value += String.fromCharCode(Number.parseInt(digits, 16)); index += length; continue;
    }
    value += escaped;
  }
  return undefined;
}

/** Decode known slave-machine string assignments without executing server code. */
function extractMachineSource(source: string, machine: string): string {
  if (!MACHINES.some(([name]) => name === machine)) return '';
  const assignment = /slave_machines\s*\[\s*(['"])([a-z0-9_]+)\1\s*\]\s*(\+?=)\s*/gi;
  const fragments: string[] = [];
  let found = false;
  let match: RegExpExecArray | null;
  while ((match = assignment.exec(source))) {
    if (match[2].toLowerCase() !== machine.toLowerCase()) continue;
    found = true;
    const decoded = decodeJavaScriptString(source, assignment.lastIndex);
    if (!decoded) return '';
    if (match[3] === '=') fragments.length = 0;
    fragments.push(decoded.value);
    assignment.lastIndex = decoded.end;
  }
  return found ? fragments.join('') : source;
}
export function extractMachineHtml(source: string, machine: string): string {
  const extracted = extractMachineSource(source, machine);
  const envelope = readNativeMachineEnvelope(extracted, machine);
  // Native range responses carry standalone table rows in a machine envelope.
  // Give them an inert table context; parsing the rows as a document drops cells.
  return envelope.status === 'recognized' ? '<table id="' + machine + '_splits">' + envelope.rowsHtml + '</table>'
    : envelope.status === 'invalid' ? '' : extracted;
}
function machineDocument(source: string, machine: string): Document {
  return new DOMParser().parseFromString(extractMachineHtml(source, machine), 'text/html');
}

const directCells = (row: Element) => Array.from(row.children)
  .filter((cell): cell is HTMLElement => /^(?:td|th)$/i.test(cell.localName));
const isHeaderCell = (cell: HTMLElement) => cell.localName === 'th' || cell.getAttribute('role') === 'columnheader'
  || Boolean(cell.closest('thead')) || /(?:^|\s)(?:uir-list-header-td|listheader|listheadertd|listheadertdleft)(?:\s|$)/i.test(cell.className);

function projectedField(label: string, nativeKey: string): ProjectedField | undefined {
  const candidates = [semantic(label), semantic(nativeKey)].filter(Boolean);
  const is = (...values: string[]) => candidates.some((candidate) => values.includes(candidate));
  if (is('http status', 'http status code', 'http response', 'http response code', 'response code', 'status code')) return 'httpStatus';
  if (is('request time', 'date and time', 'date time', 'timestamp', 'time', 'date')) return 'time';
  if (is('duration', 'duration secs', 'elapsed time')) return 'duration';
  if (is('status', 'request status')) return 'status';
  if (is('user', 'user email', 'email', 'requested by')) return 'user';
  if (is('url', 'url path', 'path', 'request url')) return 'url';
  if (is('method', 'http method', 'action', 'operation')) return 'method';
  if (is('name', 'integration name', 'tool name', 'script id')) return 'name';
  if (is('resource', 'record type', 'deployment id')) return 'resource';
  if (is('details', 'detail', 'request', 'response', 'request response')) return 'detail';
  return undefined;
}

function machineTables(doc: Document, machine: string): HTMLTableElement[] {
  const exact = Array.from(doc.querySelectorAll<HTMLTableElement>('table#' + machine + ', table#' + machine + '_splits'));
  if (exact.length) return exact;
  const nearest = Array.from(doc.querySelectorAll<HTMLTableRowElement>('tr[id^="' + machine + 'row"]'))
    .map((row) => row.closest('table')).filter((table): table is HTMLTableElement => Boolean(table));
  const unique = [...new Set(nearest)];
  return unique.length === 1 ? unique : [];
}

function columnsFromDocument(doc: Document, machine: string): ParsedColumn[] | null | undefined {
  const tables = machineTables(doc, machine);
  const headers = tables.flatMap((table) => Array.from(table.querySelectorAll('tr')).filter((row) => row.closest('table') === table))
    .filter((row) => directCells(row).some(isHeaderCell));
  if (!headers.length) return undefined;
  const signature = (row: Element) => directCells(row).map((cell) => [
    semantic(cell.textContent || ''),
    semantic(['data-ns-column-id', 'data-column-id', 'data-fieldid', 'data-field-id', 'name', 'id']
      .map((attribute) => cell.getAttribute(attribute) || '').find(Boolean) || ''),
  ]);
  const expected = JSON.stringify(signature(headers[0]));
  if (headers.some((row) => directCells(row).some((cell) => Number(cell.getAttribute('colspan') || '1') !== 1)
    || JSON.stringify(signature(row)) !== expected)) return null;
  const header = headers[0];
  const seen = new Map<string, number>();
  const columns = directCells(header).flatMap((cell, sourceIndex) => {
    const label = clean(cell.textContent);
    const declared = ['data-ns-column-id', 'data-column-id', 'data-fieldid', 'data-field-id', 'name', 'id']
      .map((attribute) => clean(cell.getAttribute(attribute))).find(Boolean) || '';
    const baseKey = keyOf(declared) || keyOf(label);
    if (!baseKey) return [];
    const occurrence = (seen.get(baseKey) || 0) + 1; seen.set(baseKey, occurrence);
    return [{
      key: occurrence === 1 ? baseKey : baseKey + '-' + occurrence,
      label: label || declared, projected: projectedField(label, declared), sourceIndex,
    }];
  });
  return columns.length === directCells(header).length ? columns : null;
}

function machineRows(doc: Document, machine: string): HTMLTableRowElement[] {
  const rows = machineTables(doc, machine).flatMap((table) => Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
    .filter((row) => row.closest('table') === table));
  return rows.filter((row, index) => rows.indexOf(row) === index && directCells(row).length > 0 && !directCells(row).some(isHeaderCell));
}

function parseMachineTable(
  html: string, machine: string, label: string, page: number, inheritedColumns: readonly ParsedColumn[] = [],
): ParsedMachineTable {
  if (!MACHINES.some(([name]) => name === machine)) return { recognized: false, columns: [], rows: [] };
  const doc = machineDocument(html, machine);
  const declared = columnsFromDocument(doc, machine);
  if (declared === null) return { recognized: false, columns: [], rows: [] };
  const columns = declared?.length ? declared : [...inheritedColumns];
  const allRows = machineRows(doc, machine);
  const emptyRows = allRows.filter((row) => row.classList.contains('uir-nodata-row'));
  const rows = allRows.filter((row) => !emptyRows.includes(row));
  const maximumIndex = Math.max(-1, ...columns.map((column) => column.sourceIndex));
  // Native empty markers are not log rows. Accept only the observed full-width
  // shape, with no concurrent data rows; unknown filler rows still fail closed.
  if (emptyRows.length && (emptyRows.length !== 1 || rows.length || directCells(emptyRows[0]).length !== 1
    || !directCells(emptyRows[0])[0].classList.contains('uir-nodata-cell')
    || Number(directCells(emptyRows[0])[0].getAttribute('colspan')) !== maximumIndex + 1)) {
    return { recognized: false, columns, rows: [] };
  }
  const rowsAreAligned = rows.every((row) => directCells(row).length === maximumIndex + 1
    && directCells(row).every((cell) => Number(cell.getAttribute('colspan') || '1') === 1));
  const recognized = rowsAreAligned && columns.some((column) => column.projected)
    && (rows.length > 0 || Boolean(doc.querySelector('table#' + machine + ', table#' + machine + '_splits')));
  if (!recognized) return { recognized: false, columns, rows: [] };
  return { recognized: true, columns, confirmedEmpty: emptyRows.length === 1, rows: rows.map((row, index) => {
    const cells = directCells(row);
    const fieldValue = (field: ProjectedField) => {
      const column = columns.find((candidate) => candidate.projected === field);
      return column ? clean(cells[column.sourceIndex]?.textContent) : '';
    };
    const duration = fieldValue('duration').replace(',', '.');
    const detailColumn = columns.find((column) => column.projected === 'detail');
    const detailLink = detailColumn ? cells[detailColumn.sourceIndex]?.querySelector<HTMLAnchorElement>('a[href]') : undefined;
    return {
      id: machine + '-' + page + '-' + index, type: label, time: fieldValue('time'),
      duration: /^-?\d+(?:\.\d+)?$/.test(duration) ? Number(duration) : null,
      status: fieldValue('status'), user: fieldValue('user'), httpStatus: fieldValue('httpStatus'),
      url: fieldValue('url'), method: fieldValue('method'), name: fieldValue('name'), resource: fieldValue('resource'),
      detailUrl: (detailLink || row.querySelector<HTMLAnchorElement>('a[href*="/app/common/integration/"]'))?.getAttribute('href') || undefined,
      fields: columns.map((column) => ({ key: column.key, label: column.label, value: clean(cells[column.sourceIndex]?.textContent) })),
    };
  }) };
}

function sameColumns(left: readonly ParsedColumn[], right: readonly ParsedColumn[]): boolean {
  return left.length === right.length && left.every((column, index) => {
    const other = right[index];
    return other?.key === column.key && other.label === column.label && other.sourceIndex === column.sourceIndex;
  });
}

export function parseLogTable(html: string, machine: string, label = machine, page = 0): IntegrationLogRow[] {
  return parseMachineTable(html, machine, label, page).rows;
}
export function pageIndexes(html: string, machine: string): number[] {
  return readNativePagination(extractMachineSource(html, machine), machine).indexes;
}
function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException('Integration report cancelled.', 'AbortError');
}

export function parseIntegrationChoices(html: string, pageUrl: string): IntegrationChoice[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const choices = new Map<string, IntegrationChoice>();
  for (const anchor of Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
    const href = normalizeIntegrationDocumentUrl(anchor.getAttribute('href') || '', pageUrl, 'record');
    if (!href) continue;
    const id = new URL(href).searchParams.get('id');
    if (!id || choices.has(id)) continue;
    let name = clean(anchor.textContent);
    if (!name || /^(?:edit|view|open)$/i.test(name)) {
      const cells = Array.from(anchor.closest('tr')?.children || []).filter((cell) => /^(?:td|th)$/i.test(cell.localName));
      name = cells.map((cell) => clean(cell.textContent)).find((value) => value && !/^(?:edit|view|open|\d+)$/i.test(value)) || id;
    }
    choices.set(id, { id, name, href });
  }
  return Array.from(choices.values());
}

function integrationListHasUnvisitedPages(html: string, pageUrl: string): boolean {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (Array.from(doc.querySelectorAll('select[name*="range" i] option, select[id*="range" i] option, select[name*="page" i] option, select[id*="page" i] option'))
    .filter((option) => clean(option.getAttribute('value'))).length > 1) return true;
  return Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href]')).some((anchor) => {
    try {
      const candidate = new URL(anchor.getAttribute('href') || '', pageUrl);
      return candidate.origin === new URL(pageUrl).origin && candidate.pathname === '/app/common/integration/integrapplist.nl'
        && Boolean(candidate.search) && (anchor.rel.toLowerCase() === 'next'
          || /(?:next|page|paging|pagination)/i.test(anchor.id + ' ' + anchor.className + ' ' + (anchor.title || ''))
          || /^(?:next|older|more|\d+)$/i.test(clean(anchor.textContent)));
    } catch { return false; }
  });
}

export async function loadIntegrationChoices(
  pageUrl: string, signal: AbortSignal, fetcher: typeof fetch = fetch,
): Promise<IntegrationChoiceReport> {
  assertActive(signal);
  const listUrl = new URL('/app/common/integration/integrapplist.nl', pageUrl).href;
  try {
    const html = await fetchIntegrationDocument(listUrl, pageUrl, 'list', fetcher, signal);
    assertActive(signal);
    const parsed = parseIntegrationChoices(html, listUrl);
    if (!parsed.length) return { items: [], status: 'unsupported', issues: [{ reason: 'unsupported-structure' }] };
    if (parsed.length > INTEGRATION_CHOICE_MAX_ITEMS || integrationListHasUnvisitedPages(html, listUrl)) {
      return { items: parsed.slice(0, INTEGRATION_CHOICE_MAX_ITEMS), status: 'partial', issues: [{ reason: 'limit' }] };
    }
    return { items: parsed, status: 'complete', issues: [] };
  } catch {
    assertActive(signal);
    return { items: [], status: 'error', issues: [{ reason: 'request-failed' }] };
  }
}

export async function loadIntegrationReport(
  id: string, pageUrl: string, signal: AbortSignal,
  update: (machine: string, page: number, total: number) => void = () => undefined,
  fetcher: typeof fetch = fetch,
): Promise<IntegrationLogReport> {
  assertActive(signal);
  const base = new URL('/app/common/integration/integrapp.nl', pageUrl);
  base.searchParams.set('id', id);
  const initial = await fetchIntegrationDocument(base.href, pageUrl, 'record', fetcher, signal);
  assertActive(signal);
  // Owner-observed iframe GET populates all four log machines in one inert HTML
  // response. It must precede range reads; no native page script is executed.
  const activation = new URL(base);
  activation.searchParams.set('r', 'T'); activation.searchParams.set('machine', 'mcpwslog');
  for (const machine of ['soaplog', 'restwslog', 'restletlog']) activation.searchParams.append('dotmachine', machine);
  activation.searchParams.set('ts', String(Date.now()));
  const bootstrap = await fetchIntegrationDocument(activation.href, pageUrl, 'bootstrap', fetcher, signal);
  assertActive(signal);
  const integrationName = readIntegrationRecordName(new DOMParser().parseFromString(initial, 'text/html'));
  const result: IntegrationLogReport = {
    integrationId: id,
    integrationName: integrationName || id,
    rows: [], unavailable: [], issues: [], services: [], status: 'complete',
  };
  let recognized = 0;
  for (const [machineIndex, [machine, label]] of MACHINES.entries()) {
    assertActive(signal);
    const service: IntegrationLogService = { machine, label, status: 'complete', columns: [], rowCount: 0, issues: [], pagesLoaded: 0 };
    result.services!.push(service);
    let context: Pick<IntegrationLogIssue, 'stage' | 'page'> = { stage: 'bootstrap' };
    const addIssue = (reason: IntegrationLogIssueReason, at = context) => {
      const issue: IntegrationLogIssue = { machine: label, reason, ...at };
      result.issues.push(issue); service.issues.push(issue);
    };
    const loadedPages = new Set<number>();
    const declaredPages = new Set<number>();
    const recordPagination = (value: ReturnType<typeof readNativePagination>) => {
      if (value.status !== 'recognized') return;
      for (const page of value.indexes) declaredPages.add(page);
      service.pagesDeclared = declaredPages.size;
    };
    const recordLoadedPage = (page: number) => {
      loadedPages.add(page); service.pagesLoaded = loadedPages.size;
    };
    const pagination = readNativePagination(extractMachineSource(bootstrap, machine), machine);
    recordPagination(pagination);
    const bootstrapPage = pagination.selected ?? 0;
    const bootstrapShape = parseMachineTable(bootstrap, machine, label, bootstrapPage);
    const initialShape = bootstrapShape.columns.length ? bootstrapShape : parseMachineTable(initial, machine, label, 0);
    const url = new URL(base);
    url.searchParams.set('q', machine + 'range'); url.searchParams.set('machine', machine); url.searchParams.set('f', 'T'); url.searchParams.set('si', '0');
    if (machine === 'mcpwslog') {
      url.searchParams.set('si_mcpwslogsortfld', 'time'); url.searchParams.set('si_mcpwslogsortdir', 'DOWN');
      url.searchParams.set('si_mcpwslogsortfld2', ''); url.searchParams.set('si_mcpwslogsortdir2', '');
    }
    try {
      // Reuse page zero only when the native response establishes its identity.
      // Native empty services declare one index with no selected option.
      const confirmedZero = pagination.status === 'recognized' && (pagination.selected === 0
        || (bootstrapShape.confirmedEmpty && pagination.indexes.length === 1 && pagination.indexes[0] === 0));
      const unknownBootstrapPage = bootstrapShape.recognized && (pagination.status === 'invalid'
        || (bootstrapShape.rows.length > 0 && pagination.selected === undefined));
      let first = bootstrap;
      let firstShape = bootstrapShape;
      let firstPage = bootstrapPage;
      let firstStage: 'bootstrap' | 'range' = 'bootstrap';
      let onlyCapturedPage = unknownBootstrapPage;
      if (unknownBootstrapPage) { addIssue('unsupported-structure'); service.status = 'partial'; }
      if (!bootstrapShape.recognized || (!confirmedZero && !unknownBootstrapPage)) {
        context = { stage: 'range', page: 1 };
        try {
          first = await fetchIntegrationDocument(url.href, pageUrl, 'machine', fetcher, signal);
          firstShape = parseMachineTable(first, machine, label, 0, initialShape.columns);
          firstPage = 0;
          firstStage = 'range';
          const firstPagination = readNativePagination(extractMachineSource(first, machine), machine);
          recordPagination(firstPagination);
          if (firstPagination.status === 'invalid' || (firstPagination.selected !== undefined && firstPagination.selected !== 0)) {
            firstShape = { ...firstShape, recognized: false, rows: [] };
          }
          if (!firstShape.recognized && bootstrapShape.recognized) {
            first = bootstrap; firstShape = bootstrapShape; firstPage = bootstrapPage;
            firstStage = 'bootstrap';
            onlyCapturedPage = true; addIssue('unsupported-structure'); service.status = 'partial';
          }
        } catch (error) {
          assertActive(signal);
          if (!bootstrapShape.recognized) throw error;
          first = bootstrap; firstShape = bootstrapShape; firstPage = bootstrapPage;
          firstStage = 'bootstrap';
          onlyCapturedPage = true; addIssue('request-failed'); service.status = 'partial';
        }
      }
      if (!firstShape.recognized) {
        addIssue('unsupported-structure'); result.unavailable.push(label); service.status = 'unsupported';
        continue;
      }
      recognized += 1;
      service.columns = firstShape.columns.map(({ key, label: columnLabel }) => ({ key, label: columnLabel }));
      const declared = onlyCapturedPage ? [firstPage] : [...new Set([0, ...pagination.indexes, ...pageIndexes(first, machine)])];
      if (pagination.status === 'invalid' && !onlyCapturedPage) { addIssue('unsupported-structure', { stage: 'bootstrap' }); service.status = 'partial'; }
      if (declared.length > INTEGRATION_REPORT_MAX_PAGES) { addIssue('limit'); service.status = 'partial'; }
      for (const [index, page] of declared.slice(0, INTEGRATION_REPORT_MAX_PAGES).entries()) {
        assertActive(signal); update(label, index + 1, Math.min(declared.length, INTEGRATION_REPORT_MAX_PAGES));
        url.searchParams.set('si', String(page));
        const cachedBootstrap = bootstrapShape.recognized && pagination.status === 'recognized' && pagination.selected === page;
        const stage = page === firstPage ? firstStage : cachedBootstrap ? 'bootstrap' : 'range';
        context = stage === 'bootstrap' && unknownBootstrapPage ? { stage } : { stage, page: page + 1 };
        const html = page === firstPage ? first : cachedBootstrap ? bootstrap
          : await fetchIntegrationDocument(url.href, pageUrl, 'machine', fetcher, signal);
        const parsed = page === firstPage ? firstShape : cachedBootstrap ? bootstrapShape
          : parseMachineTable(html, machine, label, page, firstShape.columns);
        const pagePagination = readNativePagination(extractMachineSource(html, machine), machine);
        recordPagination(pagePagination);
        if (!parsed.recognized || !sameColumns(firstShape.columns, parsed.columns)
          || (!onlyCapturedPage && pagePagination.selected !== undefined && pagePagination.selected !== page)) {
          addIssue('unsupported-structure'); result.unavailable.push(label); service.status = 'partial'; break;
        }
        if (pagePagination.status === 'invalid' && !onlyCapturedPage) { addIssue('unsupported-structure'); service.status = 'partial'; }
        if (pagePagination.indexes.some((candidate) => !declared.includes(candidate))) {
          addIssue('limit'); service.status = 'partial';
        }
        const capacity = INTEGRATION_REPORT_MAX_ROWS - result.rows.length;
        const retained = parsed.rows.slice(0, capacity);
        result.rows.push(...retained); service.rowCount += retained.length;
        recordLoadedPage(page);
        if (result.rows.length >= INTEGRATION_REPORT_MAX_ROWS) {
          addIssue('limit'); service.status = 'partial'; result.status = 'partial';
          for (const [remainingMachine, remainingLabel] of MACHINES.slice(machineIndex + 1)) {
            const issue: IntegrationLogIssue = { machine: remainingLabel, reason: 'limit' };
            result.services!.push({ machine: remainingMachine, label: remainingLabel, status: 'partial', columns: [], rowCount: 0, issues: [issue], pagesLoaded: 0 });
          }
          result.unavailable = [...new Set(result.unavailable)]; return result;
        }
      }
    } catch {
      assertActive(signal);
      addIssue('request-failed'); result.unavailable.push(label); service.status = service.rowCount ? 'partial' : 'error';
    }
    // A retained nonzero native page must survive failure of an earlier range.
    // Its identity/schema must be proven before merging; row IDs prevent reuse.
    if (service.status !== 'complete' && bootstrapShape.recognized && pagination.status === 'recognized'
      && pagination.selected !== undefined && bootstrapShape.rows.length
      && service.columns.length === bootstrapShape.columns.length
      && service.columns.every((column, index) => column.key === bootstrapShape.columns[index].key
        && column.label === bootstrapShape.columns[index].label)) {
      const captured = bootstrapShape.rows.filter((row) => !result.rows.some((existing) => existing.id === row.id));
      const retained = captured.slice(0, INTEGRATION_REPORT_MAX_ROWS - result.rows.length);
      result.rows.push(...retained); service.rowCount += retained.length;
      if (retained.length) { service.status = 'partial'; recordLoadedPage(pagination.selected); }
      if (retained.length < captured.length) addIssue('limit', { stage: 'bootstrap', page: pagination.selected + 1 });
    }
  }
  assertActive(signal);
  if (result.issues.length) result.status = recognized ? 'partial'
    : result.issues.every((issue) => issue.reason === 'unsupported-structure') ? 'unsupported' : 'error';
  result.unavailable = [...new Set(result.unavailable)];
  return result;
}
