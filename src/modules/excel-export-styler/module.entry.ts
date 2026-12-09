import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuitePageUrl } from '../../core/netsuite/hosts';
import { downloadBinaryFile } from '../../core/export/download';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { t } from '../../ui/i18n';
import { serializeWorksheetsToXlsx, XLSX_MIME_TYPE } from '../../core/export/xlsx';
import type { ExcelHtmlWorksheet } from '../../core/export/excel-html';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';

export { isNetSuitePageUrl as isNetSuitePage } from '../../core/netsuite/hosts';

export interface ExcelStylerSettings {
  applyHeaderStyle?: boolean;
  autoFitColumns?: boolean;
  enableFreezeHeader?: boolean;
  [key: string]: unknown;
}

const BUTTON_CLASS = 'nsp-styled-excel-btn';
const STYLE_ID = 'nsp-styled-excel-style';
const TOAST_ID = 'nsp-excel-export-toast';
const activeToasts = new WeakMap<Document, { dispose(): void }>();


export function escapeXml(str: string): string {
  return str
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
  for (let curr: HTMLElement | null = element; curr; curr = curr.parentElement) {
    if (curr.hidden || curr.getAttribute('aria-hidden') === 'true') return false;
    const style = curr.getAttribute('style');
    if (style && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) {
      return false;
    }
    const view = curr.ownerDocument?.defaultView;
    if (view && (curr.id || curr.classList.length > 0)) {
      const computed = view.getComputedStyle(curr);
      if (computed.display === 'none' || computed.visibility === 'hidden' || computed.visibility === 'collapse') {
        return false;
      }
    }
  }
  return true;
}

export function extractTableData(table: HTMLElement): { headers: string[]; rows: string[][] } {
  const headers: string[] = [];
  const rows: string[][] = [];

  const trs = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).filter(
    (tr) => tr.closest('table') === table,
  );
  if (trs.length === 0) return { headers, rows };

  // 1. Locate header row
  let headerRow =
    table.querySelector<HTMLElement>('thead tr') ??
    table.querySelector<HTMLElement>('tr.uir-machine-headerrow, tr.uir-list-headerrow, tr.listheader') ??
    trs.find((tr) =>
      tr.querySelector('th, [role="columnheader"], td.listheadertd, td.uir-list-header-td'),
    );

  // Fallback: check if the first row contains no form inputs
  if (!headerRow && trs.length > 1) {
    const firstRow = trs[0];
    const hasInputs = firstRow.querySelector('input:not([type="checkbox"]), select');
    if (!hasInputs) {
      headerRow = firstRow;
    }
  }

  if (headerRow) {
    const thList = Array.from(headerRow.querySelectorAll<HTMLElement>('th, td')).filter(
      (cell) => cell.closest('tr') === headerRow,
    );
    for (let i = 0; i < thList.length; i++) {
      const cell = thList[i];
      const clone = cell.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('script, style, noscript, [data-nsp-injected], [id^="nsp-"]').forEach((el) => el.remove());
      const rawText = clone.textContent?.replace(/[\r\n\t]+/g, ' ').replace(/[↓↑▼▲]/g, '').trim() || '';
      headers.push(rawText || `Col ${i + 1}`);
    }
  }

  // 2. Locate data rows
  for (const tr of trs) {
    if (tr === headerRow) continue;
    if (
      tr.classList.contains('uir-machine-headerrow') ||
      tr.classList.contains('uir-list-headerrow') ||
      tr.classList.contains('listheader') ||
      tr.classList.contains('uir-list-legend-row') ||
      tr.classList.contains('uir-list-footer') ||
      tr.classList.contains('uir-machine-legend')
    ) {
      continue;
    }
    if (!isElementVisible(tr)) continue;

    const cellList = Array.from(tr.querySelectorAll<HTMLElement>('td, th')).filter(
      (cell) => cell.closest('tr') === tr,
    );
    if (cellList.length === 0) continue;

    // Skip placeholder and legend rows
    if (cellList.length === 1) {
      const singleText = cellList[0].textContent?.trim().toLowerCase() || '';
      if (
        singleText.includes('no records') ||
        singleText.includes('no results') ||
        singleText.includes('loading') ||
        singleText.includes('invalid data') ||
        singleText.includes('permission')
      ) {
        continue;
      }
    }

    const cells: string[] = [];
    for (const cell of cellList) {
      const clone = cell.cloneNode(true) as HTMLElement;
      // Strip any RaccoDeck widgets or formatted json trees from log cells
      clone.querySelectorAll('script, style, noscript, [data-nsp-script-notes-json], [data-nsp-injected], [id^="nsp-"]').forEach((el) => el.remove());
      cells.push(clone.textContent?.replace(/[\r\n\t]+/g, ' ').trim() || '');
    }

    if (cells.some((c) => c !== '')) {
      rows.push(cells);
    }
  }

  // Ensure header count matches maximum row columns if headers were absent
  if (headers.length === 0 && rows.length > 0) {
    const maxCols = Math.max(...rows.map((r) => r.length));
    for (let i = 0; i < maxCols; i++) {
      headers.push(`Col ${i + 1}`);
    }
  }

  return { headers, rows };
}

export function cleanExtractedTableData(data: {
  headers: string[];
  rows: string[][];
}): { headers: string[]; rows: string[][] } {
  let headers = [...data.headers];
  let rows = data.rows.map((r) => [...r]);

  if (headers.length === 0 && rows.length === 0) {
    return { headers, rows };
  }

  // 1. Exclude non-data action columns (e.g., "Remove", "Delete", "Supprimer")
  const excludedIndices = new Set<number>();
  headers.forEach((h, idx) => {
    const norm = h.trim().toLowerCase();
    if (norm === 'remove' || norm === 'delete' || norm === 'supprimer') {
      excludedIndices.add(idx);
    }
  });

  if (excludedIndices.size > 0) {
    headers = headers.filter((_, idx) => !excludedIndices.has(idx));
    rows = rows.map((row) => row.filter((_, idx) => !excludedIndices.has(idx)));
  }

  // 2. Continuous, sequential row numbering for index columns (e.g. #, No., Number, Line, Row, Ligne, N°)
  const indexColIdx = headers.findIndex((h) =>
    /^(?:#|no\.?|num(?:ber)?|line|row|ligne|n°)$/i.test(h.trim()),
  );
  if (indexColIdx !== -1) {
    rows.forEach((row, i) => {
      if (row[indexColIdx] !== undefined) {
        row[indexColIdx] = String(i + 1);
      }
    });
  }

  return { headers, rows };
}

export function buildStyledSpreadsheetXml(
  headers: string[],
  rows: string[][],
  settings: ExcelStylerSettings = {},
): string {
  const applyHeader = settings.applyHeaderStyle !== false;
  const freezeHdr = settings.enableFreezeHeader !== false;

  const headerCells = headers
    .map((h) => `<Cell ${applyHeader ? 'ss:StyleID="HeaderStyle"' : ''}><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
    .join('');

  const rowBlocks = rows
    .map((row) => {
      const cells = row
        .map((val) => {
          const cleanVal = val.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
          const num = Number(cleanVal.replace(/[$, ]/g, ''));
          const isNum =
            !isNaN(num) &&
            cleanVal.trim() !== '' &&
            !cleanVal.includes('-') &&
            !cleanVal.includes('/') &&
            !cleanVal.includes(':');
          const type = isNum ? 'Number' : 'String';
          const outVal = isNum ? String(num) : escapeXml(cleanVal);
          return `<Cell><Data ss:Type="${type}">${outVal}</Data></Cell>`;
        })
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Bottom"/>
   <Borders/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Color="#000000"/>
   <Interior/>
   <NumberFormat/>
   <Protection/>
  </Style>
  <Style ss:ID="HeaderStyle">
   <Alignment ss:Vertical="Center" ss:Horizontal="Center"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#2563EB"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Color="#FFFFFF" ss:Bold="1"/>
   <Interior ss:Color="#1E3A8A" ss:Pattern="Solid"/>
  </Style>
 </Styles>
 <Worksheet ss:Name="NetSuite Data">
  <Table>
   <Row ss:Height="22">
    ${headerCells}
   </Row>
   ${rowBlocks}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel">
   <PageSetup>
    <Layout x:Orientation="Landscape"/>
   </PageSetup>
   ${freezeHdr ? '<FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane>' : ''}
   <Selected/>
   <ProtectObjects>False</ProtectObjects>
   <ProtectScenarios>False</ProtectScenarios>
  </WorksheetOptions>
 </Worksheet>
</Workbook>`;
}

export function downloadStyledExcel(
  table: HTMLElement,
  fileName = 'netsuite_styled_export.xls',
  settings: ExcelStylerSettings = {},
): boolean {
  const doc = table.ownerDocument;
  const ownerWindow = doc.defaultView;
  const rawData = extractTableData(table);
  const { headers, rows } = cleanExtractedTableData(rawData);
  if (rows.length === 0 && headers.length === 0) {
    return false;
  }
  const xml = buildStyledSpreadsheetXml(headers, rows, settings);
  const blob = new (ownerWindow?.Blob ?? Blob)([xml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const urlApi = ownerWindow?.URL ?? URL;
  const url = urlApi.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  (doc.body || doc.documentElement).appendChild(a);
  a.click();
  a.remove();
  const timer = ownerWindow?.setTimeout ?? setTimeout;
  timer(() => urlApi.revokeObjectURL(url), 2000);
  return true;
}

function findBestDataTable(root: ParentNode, excludeContainer?: HTMLElement): HTMLElement | null {
  const tables = Array.from(root.querySelectorAll<HTMLTableElement>('table'));
  let bestTable: HTMLElement | null = null;
  let highestScore = -1;

  for (const table of tables) {
    if (excludeContainer && (excludeContainer.contains(table) || table.contains(excludeContainer))) {
      continue;
    }
    if (table.closest('[id^="nsp-"], [data-nsp-injected], [data-nsp-workbench], [data-nsp-command-center]')) {
      continue;
    }
    // Strictly exclude outer layout containers
    if (
      table.id === 'div__body' ||
      table.classList.contains('uir_form_tab_container') ||
      table.classList.contains('uir-page-title') ||
      table.querySelector('#div__body') !== null ||
      table.querySelector('.uir-tab-content') !== null
    ) {
      continue;
    }
    if (!isElementVisible(table)) {
      continue;
    }

    const trs = Array.from(table.querySelectorAll<HTMLTableRowElement>('tr')).filter(
      (tr) => tr.closest('table') === table,
    );
    if (trs.length < 2) {
      continue;
    }

    let score = 0;
    if (table.classList.contains('uir-list-table')) score += 100;
    if (table.classList.contains('uir-machine-table')) score += 100;
    if (table.classList.contains('listtable')) score += 80;
    if (/_splits$/i.test(table.id)) score += 90;
    if (/scriptnote/i.test(table.id)) score += 140;

    const hasHeaderRow = trs.some(
      (tr) =>
        tr.classList.contains('uir-machine-headerrow') ||
        tr.classList.contains('uir-list-headerrow') ||
        tr.classList.contains('listheader') ||
        tr.querySelector('th, [role="columnheader"], td.listheadertd, td.uir-list-header-td'),
    );
    if (hasHeaderRow) score += 50;

    const dataRowCount = Math.min(trs.length, 50);
    score += dataRowCount;

    const firstRowCells = trs[0]?.querySelectorAll('td, th').length ?? 0;
    if (firstRowCells >= 3) score += 30;

    if (score > highestScore) {
      highestScore = score;
      bestTable = table;
    }
  }

  return bestTable;
}

function locateTableInDocument(doc: Document): HTMLElement | null {
  // Strategy 1: Script Execution Log / Script Notes specific detection
  const refreshScriptNote = doc.querySelector<HTMLElement>('#refreshscriptnote');
  if (refreshScriptNote && isElementVisible(refreshScriptNote)) {
    const controlBar =
      refreshScriptNote.closest<HTMLElement>('.uir-list-control-bar, .uir-machine-button-row') ??
      refreshScriptNote;

    // 1a. Check subsequent siblings of the control bar or its form wrapper
    const barOrForm = controlBar.closest('form') ?? controlBar;
    let sibling = barOrForm.nextElementSibling;
    while (sibling) {
      if (sibling.tagName === 'TABLE' && isElementVisible(sibling as HTMLElement)) {
        return sibling as HTMLElement;
      }
      const innerTable = sibling.querySelector<HTMLElement>(
        'table.uir-list-table, table.uir-machine-table, table[id$="_splits"], table[id$="__tab"], table[id*="scriptnote"], table.listtable',
      );
      if (innerTable && isElementVisible(innerTable)) {
        return innerTable;
      }
      sibling = sibling.nextElementSibling;
    }

    // 1b. Check parent container (excluding the button bar)
    const container =
      controlBar.closest<HTMLElement>('.subtabblock, #scriptnote_layer, .uir-machine-block, .uir-tab-content') ??
      controlBar.parentElement;
    if (container) {
      const candidate = findBestDataTable(container, controlBar);
      if (candidate) return candidate;
    }

    // 1c. Direct lookup for scriptnote table elements
    const scriptTable = doc.querySelector<HTMLElement>(
      '#scriptnote_splits, #scriptnote__tab, table[id*="scriptnote"], #scriptnotetable',
    );
    if (scriptTable && isElementVisible(scriptTable)) {
      return scriptTable;
    }
  }

  // Strategy 2: If #scriptnote_main_form is present and visible
  const scriptNoteForm = doc.querySelector<HTMLElement>('#scriptnote_main_form');
  if (scriptNoteForm && isElementVisible(scriptNoteForm)) {
    const candidate = findBestDataTable(scriptNoteForm);
    if (candidate) return candidate;
  }

  // Strategy 3: Check currently active / selected subtab
  const activeTabPanel = Array.from(
    doc.querySelectorAll<HTMLElement>(
      '.uir-tab-content, div[id$="_layer"], div[id$="txt"], .uir-tabbar-panel, [data-ns-tab-active="true"]',
    ),
  ).find((el) => isElementVisible(el) && el.querySelector('table'));

  if (activeTabPanel) {
    const candidate = findBestDataTable(activeTabPanel);
    if (candidate) return candidate;
  }

  // Strategy 4: Document-wide visible data table
  return findBestDataTable(doc);
}

export function findExportableTable(root: ParentNode = document): HTMLElement | null {
  const doc = getDocument(root);

  // 1. Locate in current document / root
  const table = locateTableInDocument(doc);
  if (table) return table;

  // 2. Locate in same-origin iframes
  const iframes = Array.from(doc.querySelectorAll<HTMLIFrameElement>('iframe'));
  for (const iframe of iframes) {
    try {
      const iframeDoc = iframe.contentDocument;
      if (iframeDoc) {
        const frameTable = locateTableInDocument(iframeDoc);
        if (frameTable) return frameTable;
      }
    } catch {
      // Ignore cross-origin frame access errors
    }
  }

  // Fallback: direct query for visible data tables (strictly avoiding layout containers)
  const candidates = Array.from(
    doc.querySelectorAll<HTMLElement>(
      'table.uir-list-table, table.uir-machine-table, table[id$="_splits"], table[id$="__tab"], table.listtable, table[id*="scriptnote"]',
    ),
  ).filter((t) => isElementVisible(t) && !t.closest('[id^="nsp-"], [data-nsp-injected]'));

  return candidates[0] ?? null;
}

export function showExportToast(doc: Document, message: string, isError = false, persistent = false, signal?: AbortSignal): void {
  activeToasts.get(doc)?.dispose();
  const ownerWindow = doc.defaultView ?? window;
  const timers = new Set<number>();
  let lease: OverlayLease | undefined;
  let toast: HTMLElement | undefined;
  let disposed = false;
  const owner = { dispose() {
    if (disposed) return;
    disposed = true;
    timers.forEach(timer => ownerWindow.clearTimeout(timer)); timers.clear();
    signal?.removeEventListener('abort', owner.dispose);
    lease?.release(); toast?.remove();
    if (activeToasts.get(doc) === owner) activeToasts.delete(doc);
  } };
  activeToasts.set(doc, owner);
  signal?.addEventListener('abort', owner.dispose, { once: true });
  if (signal?.aborted) { owner.dispose(); return; }

  try {
    lease = claimOverlay({
      document: doc,
      owner: 'excel-export-styler',
      slot: 'progress',
      layer: OVERLAY_LAYER.panel,
      lane: OVERLAY_LANE.bottomEnd,
    });
    toast = doc.createElement('div');
    toast.id = TOAST_ID;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.style.padding = '10px 16px';
    toast.style.borderRadius = '6px';
    toast.style.fontSize = '13px';
    toast.style.fontFamily = '"Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    toast.style.fontWeight = '500';
    toast.style.boxShadow = '0 4px 12px rgba(0, 0, 0, 0.15)';
    toast.style.transition = 'opacity 0.25s ease';
    if (isError) {
      toast.style.background = '#fdf3f2';
      toast.style.color = '#92231c';
      toast.style.border = '1px solid #f5c6c2';
    } else {
      toast.style.background = '#17324d';
      toast.style.color = '#ffffff';
      toast.style.border = '1px solid #2d4d6e';
    }
    toast.textContent = message;
    lease.host.appendChild(toast);

    if (!persistent) timers.add(ownerWindow.setTimeout(() => {
      if (disposed || activeToasts.get(doc) !== owner) return;
      toast!.style.opacity = '0';
      timers.add(ownerWindow.setTimeout(owner.dispose, 300));
    }, 3500));
  } catch {
    lease?.release();
    toast = doc.createElement('div');
    toast.id = TOAST_ID;
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    (doc.body || doc.documentElement).appendChild(toast);
    if (!persistent) timers.add(ownerWindow.setTimeout(owner.dispose, 3000));
  }
}

export interface ExcelExportCoverage {
  mode: 'all-pages' | 'visible-only';
  status: 'complete' | 'incomplete' | 'unverifiable' | 'cancelled';
  requestedPages: string[];
  acceptedPages: string[];
  acceptedRows: number;
  expectedRows?: number;
  errors: Array<{ page: string; reason: string }>;
}
export interface ExcelExportOperation {
  signal?: AbortSignal;
  validateTarget?: () => boolean;
  visibleOnly?: boolean;
}
export interface ExcelTableCapture {
  headers: string[];
  rows: string[][];
  coverage: ExcelExportCoverage;
}
const MAX_PAGES = 100;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const MAX_ROWS = 50000;
const MAX_COLUMNS = 200;
const MAX_CELL_CHARS = 100000;
const EXPORT_TIMEOUT_MS = 10000;
const activeExports = new Map<Document, AbortController>();

function excelTargetGuard(table: HTMLElement, options: ExcelExportOperation): () => boolean {
  const doc = table.ownerDocument;
  const url = doc.location.href;
  const role = buildFeatureExclusionContext(url, doc).role;
  const originalTable = table.outerHTML;
  const frame = doc.defaultView?.frameElement;
  const fields = Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
    .filter((element) => /(?:range|searchid)/i.test(element.name));
  const values = fields.map((element) => element.value);
  return () => !options.signal?.aborted && table.isConnected && doc.location.href === url
    && buildFeatureExclusionContext(url, doc).role === role && table.outerHTML === originalTable
    && (!frame || (frame.isConnected && (frame as HTMLIFrameElement).contentDocument === doc))
    && fields.every((element, index) => element.isConnected && element.value === values[index])
    && (options.validateTarget?.() ?? true);
}

export async function extractAllPagesTableData(
  table: HTMLElement,
  onProgress?: (current: number, total: number) => void,
  options: ExcelExportOperation = {},
): Promise<ExcelTableCapture> {
  const doc = table.ownerDocument;
  const view = doc.defaultView ?? window;
  const initial = cleanExtractedTableData(extractTableData(table));
  const coverage: ExcelExportCoverage = { mode: 'visible-only', status: 'complete', requestedPages: [], acceptedPages: [], acceptedRows: initial.rows.length, errors: [] };
  const result = (data = initial): ExcelTableCapture => ({ ...data, coverage });
  const current = excelTargetGuard(table, options);
  if (!current()) { coverage.status = 'cancelled'; return result(); }
  if (initial.rows.length > MAX_ROWS || initial.headers.length > MAX_COLUMNS
    || initial.rows.some((row) => row.length !== initial.headers.length || row.some((cell) => cell.length > MAX_CELL_CHARS))) {
    coverage.status = 'unverifiable'; coverage.errors.push({ page: 'visible', reason: 'table-bounds-or-schema' }); return result();
  }
  if (options.visibleOnly) return result();
  const detectedMachine = table.id.match(/^([a-z0-9_]+?)(?:__tab|_splits)$/i)?.[1].toLowerCase();
  const script = detectedMachine ? Array.from(doc.querySelectorAll('script'))
    .find((node) => new RegExp('Sync' + detectedMachine + 'range\\b', 'i').test(node.textContent ?? '')) : undefined;
  const range = detectedMachine && Array.from(doc.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select'))
    .find((node) => node.name === detectedMachine + 'range');
  const paginationPresent = Boolean(script || range || table.closest('form')?.querySelector('[name$="range"]'));
  if (!paginationPresent) return result();
  coverage.mode = 'all-pages';
  coverage.status = 'unverifiable';
  coverage.acceptedRows = 0;
  const fail = (page: string, reason: string) => { coverage.errors.push({ page, reason }); };
  // This bounded native Script Notes slaving contract does not authorize arbitrary .nl or Suitelet GETs.
  let endpoint: URL;
  let searchId: string | undefined;
  try {
    const source = script?.textContent ?? '';
    const raw: unknown = JSON.parse(source.match(/var\s+slavingMetaData\s*=\s*(\{[^;]*\});/)?.[1] ?? '');
    if (!raw || typeof raw !== 'object') throw new Error('metadata');
    const meta = raw as Record<string, unknown>;
    const page = new URL(doc.location.href);
    if (detectedMachine !== 'scriptnote' || !range || !isNetSuitePageUrl(page.href)
      || page.pathname !== '/app/common/scripting/scriptrecord.nl'
      || !/^[1-9]\d*$/.test(page.searchParams.get('id') ?? '')
      || typeof meta.queryurl !== 'string' || !Array.isArray(meta.auxfields) || meta.auxfields.length > 1) throw new Error('endpoint');
    endpoint = new URL(meta.queryurl, page);
    if (endpoint.origin !== page.origin || endpoint.pathname !== page.pathname || endpoint.hash
      || endpoint.username || endpoint.password || Array.from(endpoint.searchParams.keys()).some((key) => key !== 'id')
      || endpoint.searchParams.getAll('id').length > 1
      || (endpoint.searchParams.has('id') && endpoint.searchParams.get('id') !== page.searchParams.get('id'))) throw new Error('endpoint');
    endpoint.searchParams.set('id', page.searchParams.get('id')!);
    for (const rawAux of meta.auxfields) {
      if (!rawAux || typeof rawAux !== 'object' || (rawAux as Record<string, unknown>).name !== 'searchid'
        || Object.keys(rawAux).some((key) => key !== 'name' && key !== 'htmlReference')) throw new Error('filters');
      const inputs = Array.from(doc.querySelectorAll<HTMLInputElement>('input[name="searchid"]'));
      if (inputs.length !== 1 || !/^[1-9]\d*$/.test(inputs[0].value)) throw new Error('filters');
      searchId = inputs[0].value;
    }
    if (!/^\d+$/.test(range.value)) throw new Error('range');
  } catch { fail('metadata', 'unverified-pagination-contract'); return result(); }

  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = view.setTimeout(abort, EXPORT_TIMEOUT_MS);
  let totalBytes = 0;
  const requestCurrent = () => current() && !controller.signal.aborted;
  const boundedWait = async <T>(promise: Promise<T>): Promise<T> => {
    if (!requestCurrent()) throw new Error('cancelled');
    let stop: () => void = () => undefined;
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(new Error('cancelled'));
      controller.signal.addEventListener('abort', stop, { once: true });
    });
    try { return await Promise.race([promise, cancelled]); }
    finally { controller.signal.removeEventListener('abort', stop); }
  };
  const parser = new (view.DOMParser ?? DOMParser)();
  const allRows: string[][] = [];
  let headers: string[] = [];
  const pageDescriptors: Array<{ id: string; first: number; last: number; total: number }> = [];
  const readPage = async (id: string): Promise<string> => {
    if (!requestCurrent()) throw new Error('cancelled');
    coverage.requestedPages.push(id);
    const url = new URL(endpoint);
    url.searchParams.set('q', 'scriptnoterange');
    url.searchParams.set('si', id);
    url.searchParams.set('machine', 'scriptnote');
    url.searchParams.set('f', 'T');
    if (searchId) url.searchParams.set('si_searchid', searchId);
    const response = await boundedWait((view.fetch ?? fetch)(url.href, { credentials: 'include', redirect: 'error', signal: controller.signal }));
    if (!requestCurrent()) throw new Error('cancelled');
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!response.ok || response.redirected || !['text/xml', 'application/xml', 'text/html'].includes(mime ?? '')
      || (response.url && new URL(response.url).href !== url.href)) throw new Error('response-contract');
    const length = response.headers.get('content-length');
    if (length && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES)) throw new Error('response-size');
    if (!response.body) throw new Error('empty-response');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    try {
      while (true) {
        const chunk = await boundedWait(reader.read());
        if (!requestCurrent()) throw new Error('cancelled');
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        totalBytes += chunk.value.byteLength;
        if (bytes > MAX_RESPONSE_BYTES || totalBytes > MAX_TOTAL_BYTES) throw new Error('response-size');
        text += decoder.decode(chunk.value, { stream: true });
      }
      return text + decoder.decode();
    } finally { void reader.cancel().catch(() => undefined); }
  };
  const accept = (id: string, text: string) => {
    if (!requestCurrent()) throw new Error('cancelled');
    const machine = text.match(/<machine\b[^>]*\bname\s*=\s*(['"])scriptnote\1[^>]*>([\s\S]*?)<\/machine>/i);
    if (!machine || /(?:<form\b[^>]*(?:login|notice)|permission denied|invalid data)/i.test(text)) throw new Error('machine-response');
    const parsed = parser.parseFromString(machine[2], 'text/html');
    const tables = Array.from(parsed.querySelectorAll<HTMLElement>('table#scriptnote__tab, table#scriptnote_splits'));
    if (tables.length !== 1) throw new Error('machine-table');
    const pageTable = tables[0];
    const header = pageTable.querySelector('thead tr, tr.uir-machine-headerrow, tr.uir-list-headerrow, tr.listheader')
      ?? Array.from(pageTable.querySelectorAll('tr')).find((row) => row.querySelector('th, [role="columnheader"]'));
    if (!header || Array.from(header.querySelectorAll('td,th')).some((cell) => !cell.textContent?.trim())) throw new Error('unobserved-headers');
    const data = cleanExtractedTableData(extractTableData(pageTable));
    if (!headers.length) headers = initial.headers;
    if (!headers.length || headers.length > MAX_COLUMNS || data.headers.length !== headers.length
      || data.headers.some((value, index) => value !== headers[index])
      || data.rows.some((row) => row.length !== headers.length || row.some((cell) => cell.length > MAX_CELL_CHARS))
      || allRows.length + data.rows.length > MAX_ROWS) throw new Error('page-schema');
    const expected = pageDescriptors.find((page) => page.id === id);
    if (!expected || data.rows.length !== expected.last - expected.first + 1) throw new Error('page-row-count');
    allRows.push(...data.rows);
    coverage.acceptedPages.push(id);
    coverage.acceptedRows = allRows.length;
    if (requestCurrent()) onProgress?.(coverage.acceptedPages.length, pageDescriptors.length);
  };
  try {
    const first = await readPage('0');
    if (!requestCurrent()) throw new Error('cancelled');
    const matches = Array.from(first.matchAll(/addSelectOption\s*\([^,]+,\s*sel,\s*['"]([^'"]+)['"],\s*['"](\d+)['"]/g));
    if (!matches.length || matches.length > MAX_PAGES) throw new Error('page-enumeration');
    const ids = new Set<string>();
    for (const match of matches) {
      const label = match[1].match(/^(\d+)\s+(?:to|à|a|-)\s+(\d+)\s+(?:of|sur)\s+(\d+)$/i);
      if (!label || ids.has(match[2]) || !/^(?:0|[1-9]\d{0,5})$/.test(match[2])) throw new Error('page-enumeration');
      ids.add(match[2]);
      pageDescriptors.push({ id: match[2], first: Number(label[1]), last: Number(label[2]), total: Number(label[3]) });
    }
    const sorted = [...pageDescriptors].sort((a, b) => a.first - b.first);
    const expectedRows = sorted[0].total;
    if (!ids.has('0') || sorted[0].id !== '0' || expectedRows < 1 || expectedRows > MAX_ROWS || sorted[0].first !== 1
      || sorted[sorted.length - 1].last !== expectedRows
      || sorted.some((page, index) => page.total !== expectedRows || page.last < page.first
        || (index > 0 && page.first !== sorted[index - 1].last + 1))) throw new Error('page-enumeration');
    coverage.expectedRows = expectedRows;
    accept('0', first);
    for (const page of sorted.filter((page) => page.id !== '0')) {
      if (!requestCurrent()) throw new Error('cancelled');
      try { accept(page.id, await readPage(page.id)); }
      catch (error) {
        fail(page.id, error instanceof Error ? error.message : 'page-error');
        if (!requestCurrent()) throw error;
      }
    }
    coverage.status = coverage.acceptedPages.length === pageDescriptors.length && coverage.acceptedRows === expectedRows
      ? 'complete' : 'incomplete';
    return result(cleanExtractedTableData({ headers, rows: allRows }));
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'capture-error';
    fail(coverage.requestedPages.at(-1) ?? 'metadata', reason);
    coverage.status = !requestCurrent() ? 'cancelled' : coverage.acceptedPages.length ? 'incomplete' : 'unverifiable';
    coverage.acceptedRows = allRows.length;
    return result({ headers, rows: allRows });
  } finally {
    view.clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}

export async function exportActiveTableToStyledExcel(
  root: ParentNode = document,
  settings: ExcelStylerSettings = {},
  options: ExcelExportOperation = {},
): Promise<boolean> {
  const doc = getDocument(root);
  if (activeExports.has(doc)) return false;
  const table = findExportableTable(doc);
  if (!table || table.ownerDocument !== doc) {
    showExportToast(doc, t('excelStylerNoTable', 'No exportable table found on this page.'), true, false, options.signal);
    return false;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  activeExports.set(doc, controller);
  const captureOptions = { ...options, signal: controller.signal };
  const current = excelTargetGuard(table, captureOptions);
  let baseName = 'netsuite_export';
  let sheetName = 'NetSuite Data';
  const title = doc.querySelector<HTMLElement>('h1.title_text, h1.title, .pagetitle, h1')?.textContent?.trim();
  if (/script/i.test(title || '') || /script/i.test(doc.location.href)) {
    baseName = 'script_execution_logs'; sheetName = 'Script Logs';
  } else if (title) {
    baseName = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30); sheetName = title.slice(0, 31);
  }
  try {
    if (!current()) return false;
    showExportToast(doc, t('excelStylerPreparing', 'Preparing Excel export...'), false, false, options.signal);
    const capture = await extractAllPagesTableData(table, (accepted, total) => {
      if (current()) showExportToast(doc, t('excelStylerAcceptedPages', 'Pages received:') + ' ' + String(accepted) + '/' + String(total), false, false, options.signal);
    }, captureOptions);
    if (!current()) return false;
    if (capture.coverage.status !== 'complete') {
      const missingPages = [...new Set(capture.coverage.errors.map(({ page }) => page))]
        .filter(page => /^\d+$/.test(page) && capture.coverage.requestedPages.includes(page));
      const warning = t('excelStylerIncomplete', 'Full export could not be verified. No file was downloaded. Use the explicit visible rows action to export only displayed rows.')
        + (missingPages.length ? ' ' + t('excelStylerMissingPages', 'Missing pages:') + ' ' + missingPages.join(', ') : '');
      showExportToast(doc, warning, true, true, options.signal);
      const visible = doc.createElement('button');
      visible.type = 'button';
      visible.textContent = t('excelStylerExportVisible', 'Export currently displayed rows only');
      visible.addEventListener('click', () => {
        if (visible.isConnected && !options.signal?.aborted && current()) void exportActiveTableToStyledExcel(root, settings, { ...options, visibleOnly: true });
      });
      doc.getElementById(TOAST_ID)?.append(visible);
      return false;
    }
    if (!capture.rows.length) {
      showExportToast(doc, t('excelStylerNoRows', 'No data rows found to export.'), true, false, options.signal);
      return false;
    }
    const worksheet: ExcelHtmlWorksheet = { name: sheetName, headers: capture.headers, rows: capture.rows };
    const bytes = serializeWorksheetsToXlsx(baseName, [{ ...worksheet, options: {
      applyHeaderStyle: settings.applyHeaderStyle !== false,
      enableFreezeHeader: settings.enableFreezeHeader !== false,
      autoFitColumns: settings.autoFitColumns !== false,
      autoFilter: true,
    } }]);
    if (!current()) return false;
    downloadBinaryFile(baseName + '_' + String(Date.now()) + '.xlsx', bytes, XLSX_MIME_TYPE, doc);
    showExportToast(doc, capture.coverage.mode === 'visible-only'
      ? t('excelStylerVisibleDispatched', 'Download prepared: currently displayed rows only.') + ' ' + String(capture.rows.length)
      : t('excelStylerCompleteDispatched', 'Download prepared: all verified pages.') + ' ' + String(capture.rows.length), false, false, options.signal);
    return true;
  } finally {
    options.signal?.removeEventListener('abort', abort);
    if (activeExports.get(doc) === controller) activeExports.delete(doc);
  }
}

/**
 * @deprecated Inline DOM export buttons have been retired in favor of RaccoDeck Quick Actions menu.
 * Cleans up any legacy injected buttons and returns 0.
 */
export function injectStyledExcelExportButtons(
  root: ParentNode = document,
  _settings: ExcelStylerSettings = {},
): number {
  cleanupExcelExportStyler(root);
  return 0;
}

export function cleanupExcelExportStyler(root: ParentNode = document): void {
  const doc = getDocument(root);
  activeExports.get(doc)?.abort();
  activeToasts.get(doc)?.dispose();
  doc.getElementById(STYLE_ID)?.remove();
  const buttons = doc.querySelectorAll(`.${BUTTON_CLASS}`);
  for (const b of buttons) {
    b.remove();
  }
}

const entry: FeatureEntry = {
  async onAction(context) {
    const adapter = context.uiAdapter;
    if (!adapter?.supports('content-document') || context.scope?.signal.aborted) return;
    const doc = adapter.contentDocument;
    await exportActiveTableToStyledExcel(doc, context.settings as ExcelStylerSettings, {
      signal: context.scope?.signal,
      visibleOnly: context.panelInput?.visibleOnly === true,
      validateTarget: () => !context.scope?.signal.aborted && adapter.contentDocument === doc,
    });
  },
  onDisable(context) {
    cleanupExcelExportStyler(context.uiAdapter?.contentDocument ?? document);
  },
};

export default entry;
