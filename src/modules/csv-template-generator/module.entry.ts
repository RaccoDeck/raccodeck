import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { getNetSuiteRecordActionContext, type RecordActionFamily } from '../../core/netsuite/record-context';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { writeClipboardText } from '../../core/clipboard';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { escapeFormulaSafeCsv, hasSpreadsheetFormulaPrefix } from '../../core/utils/text';

export interface CsvColumnDef {
  id: string;
  isSublist: boolean;
  label: string;
  mandatory?: boolean;
  sampleValue: string;
  sublistId?: string;
}

export interface CsvTemplateResult {
  columns: CsvColumnDef[];
  csvHeader: string;
  csvSampleRow: string;
  fullCsv: string;
  recordType?: string;
}

export interface CsvTemplateSettings {
  headerMode?: 'fieldIds' | 'labels';
  includeSampleData?: boolean;
  [key: string]: unknown;
}

export interface CsvTemplateEligibility {
  eligible: boolean;
  reason?: string;
  recordFamily?: RecordActionFamily;
  recordId?: string;
}

const BUTTON_ID = 'nsp-csv-template-btn';
const MODAL_ID = 'nsp-csv-template-modal';
const STYLE_ID = 'nsp-csv-template-style';
interface ModalOwner {
  overlay: OverlayLease;
  modal: HTMLElement;
  dispose: () => void;
  isCurrent: () => boolean;
  disposables: Array<() => void>;
}
const activeOverlays = new Map<Document, ModalOwner>();
const ownedStyles = new Map<Document, { node: HTMLStyleElement; text: string }>();
const ownedButtons = new Map<Document, HTMLButtonElement>();

export function isRecordPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (!isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return path.endsWith('.nl') && !path.includes('login') && !path.includes('setup');
  } catch {
    return false;
  }
}

/** Broad record heuristic: persistent, recognised record pages with body fields only. */
export function resolveCsvTemplateEligibility(root: ParentNode = document, url = location.href): CsvTemplateEligibility {
  const record = getNetSuiteRecordActionContext(url, root);
  if (!isRecordPage(url)) return { eligible: false, reason: 'This is not a NetSuite record page.' };
  if (!record.recordId || !/^[1-9]\d*$/.test(record.recordId)) return { eligible: false, reason: 'Save the record before generating an import mapping.' };
  if (record.recordFamily === 'unknown') return { eligible: false, reason: 'The record family could not be identified.', recordFamily: record.recordFamily };
  try {
    if (new URL(url).searchParams.get('e') === 'T') return { eligible: false, reason: 'Exit edit mode before generating an import mapping.', recordFamily: record.recordFamily, recordId: record.recordId };
  } catch { return { eligible: false, reason: 'The record URL is invalid.' }; }
  if (!resolveNetSuiteUiAdapter(root).collectFields().some((field) => Boolean(field.id.trim()))) {
    return { eligible: false, reason: 'No usable body fields were detected.', recordFamily: record.recordFamily, recordId: record.recordId };
  }
  return { eligible: true, recordFamily: record.recordFamily, recordId: record.recordId };
}

export function escapeCsvCell(val: string): string {
  val = String(val ?? '');
  if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

export function extractCsvColumns(root: ParentNode = document): CsvColumnDef[] {
  const adapter = resolveNetSuiteUiAdapter(root);
  const fields = adapter.collectFields();
  const sublists = adapter.collectSublists();
  const columns: CsvColumnDef[] = [];
  const seen = new Set<string>();

  for (const field of fields) {
    const fid = field.id.trim();
    if (!fid || seen.has(fid)) continue;
    seen.add(fid);

    columns.push({
      id: fid,
      isSublist: false,
      label: field.label || fid,
      mandatory: field.labelElement.classList.contains('uir-required') || field.labelElement.closest('[data-required="true"]') !== null,
      sampleValue: (field.value ?? '').trim(),
    });
  }

  for (const sublist of sublists) {
    for (const col of sublist.columns) {
      const cid = col.id || `${sublist.id}_${col.index}`;
      const uniqueKey = `${sublist.id}:${cid}`;
      if (seen.has(uniqueKey)) continue;
      seen.add(uniqueKey);

      columns.push({
        id: cid,
        isSublist: true,
        label: col.label || cid,
        sampleValue: '',
        sublistId: sublist.id,
      });
    }
  }

  return columns;
}

export function buildCsvTemplate(columns: CsvColumnDef[], settings: CsvTemplateSettings = {}): CsvTemplateResult {
  const useLabels = settings.headerMode === 'labels';
  const includeSample = settings.includeSampleData === true;

  const headerCells = columns.map((col) => escapeFormulaSafeCsv(useLabels ? col.label : col.id));
  const csvHeader = headerCells.join(',');

  // Import templates must not silently prefix business data with an apostrophe.
  // Omit unsafe samples instead; required fields retain an explicit placeholder.
  const sampleCells = columns.map((col) => {
    const sample = hasSpreadsheetFormulaPrefix(col.sampleValue) ? '' : col.sampleValue;
    return escapeCsvCell(sample || (col.mandatory ? 'REQUIRED_VALUE' : ''));
  });
  const csvSampleRow = sampleCells.join(',');

  const fullCsv = includeSample && csvSampleRow.length > 0 ? `${csvHeader}\n${csvSampleRow}` : csvHeader;

  return {
    columns,
    csvHeader,
    csvSampleRow,
    fullCsv,
  };
}

export function serializeCsvMappingMarkdown(result: CsvTemplateResult): string {
  const lines = [
    '# NetSuite CSV Import Template Mapping Reference',
    '',
    `- Total Detected Fields & Columns: ${result.columns.length}`,
    '- This is a mapping reference. Verify field mappings and required values in the NetSuite Import Assistant before importing.',
    '- Sample rows are opt-in. Formula-like samples are omitted from CSV; required fields use REQUIRED_VALUE.',
    '',
    '| Field / Script ID | Label | Kind | Mandatory | Sample Value |',
    '| :--- | :--- | :--- | :--- | :--- |',
  ];

  for (const col of result.columns) {
    const kind = col.isSublist ? `Sublist (${col.sublistId ?? ''})` : 'Body Field';
    const req = col.mandatory ? '**Yes**' : 'No';
    lines.push(`| \`${String(col.id).replace(/`/g, '')}\` | ${String(col.label).replace(/\|/g, '\\|')} | ${kind} | ${req} | ${String(col.sampleValue || '-').replace(/\|/g, '\\|')} |`);
  }

  lines.push('', '## CSV Template Content:', '```csv', result.fullCsv, '```');
  return lines.join('\n');
}

function ensureCsvTemplateGeneratorStyles(doc: Document): void {
  const existing = doc.getElementById(STYLE_ID);
  const style = ensureDocumentStyle(doc, STYLE_ID, `
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    #${MODAL_ID} {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
      color: #1e293b;
      display: flex;
      flex-direction: column;
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-height: min(740px, 88vh);
      min-width: min(880px, calc(100vw - 40px));
      padding: 16px;
      position: relative;
    }
    #${MODAL_ID} * { box-sizing: border-box; }
    #${MODAL_ID} .nsp-csv-header {
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 8px;
    }
    #${MODAL_ID} .nsp-csv-title { font-size: 16px; font-weight: 700; }
    #${MODAL_ID} .nsp-csv-toolbar {
      display: flex;
      gap: 8px;
      margin-bottom: 12px;
    }
    #${MODAL_ID} .nsp-csv-preview {
      background: #0f172a;
      border-radius: 6px;
      color: #38bdf8;
      font-family: Consolas, Monaco, monospace;
      font-size: 12px;
      height: 120px;
      margin-bottom: 14px;
      overflow: auto;
      padding: 10px;
      white-space: pre;
    }
    #${MODAL_ID} .nsp-csv-table-wrapper {
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      flex: 1;
      max-height: 380px;
      overflow: auto;
    }
    #${MODAL_ID} .nsp-csv-table {
      border-collapse: collapse;
      width: 100%;
    }
    #${MODAL_ID} .nsp-csv-header-cell, #${MODAL_ID} .nsp-csv-data-cell {
      border-bottom: 1px solid #f1f5f9;
      padding: 6px 10px;
      text-align: left;
    }
    #${MODAL_ID} .nsp-csv-header-cell { background: #f8fafc; font-weight: 600; position: sticky; top: 0; }

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.uir-classic #${MODAL_ID} {
      border-color: #cbd5e1;
      font-family: Arial, Helvetica, sans-serif;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.ns-redwood #${MODAL_ID},
    [data-theme="redwood"] #${MODAL_ID} {
      border-radius: 10px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Overrides                              */
    /* ========================================================================== */
    body.ns-next #${MODAL_ID},
    [data-theme="next"] #${MODAL_ID} {
      border-radius: 6px;
    }
  `);
  if (!existing) ownedStyles.set(doc, { node: style, text: style.textContent ?? '' });
}

function releaseStyles(doc: Document): void {
  if (ownedButtons.get(doc)?.isConnected) return;
  const style = ownedStyles.get(doc);
  if (style && style.node.textContent === style.text) style.node.remove();
  ownedStyles.delete(doc);
}

export function closeCsvTemplateModal(doc: Document = document): void {
  activeOverlays.get(doc)?.dispose();
}

export function renderCsvTemplateModal(
  doc: Document = document,
  result: CsvTemplateResult,
  settings: CsvTemplateSettings = {},
): HTMLElement {
  closeCsvTemplateModal(doc);
  ensureCsvTemplateGeneratorStyles(doc);

  const overlay = claimOverlay({
    document: doc,
    owner: 'csv-template-generator',
    slot: 'modal',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
    onRequestClose: () => owner.dispose(),
  });
  overlay.host.style.inset = '40px auto auto 50%';
  overlay.host.style.transform = 'translateX(-50%)';

  const modal = doc.createElement('section');
  modal.id = MODAL_ID;
  modal.setAttribute('aria-label', 'CSV Template Generator Modal');
  let disposed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const owner: ModalOwner = {
    overlay, modal, disposables: [], isCurrent: () => !disposed && modal.isConnected,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
      for (const dispose of owner.disposables.splice(0).reverse()) dispose();
      modal.remove(); overlay.release();
      if (activeOverlays.get(doc) === owner) { activeOverlays.delete(doc); releaseStyles(doc); }
    },
  };
  activeOverlays.set(doc, owner);
  const listen = (target: EventTarget, type: string, listener: EventListener) => {
    target.addEventListener(type, listener);
    owner.disposables.push(() => target.removeEventListener(type, listener));
  };
  const announceCopy = (button: HTMLButtonElement, value: string, copied: string, original: string) => {
    if (!owner.isCurrent()) return;
    void writeClipboardText(value, doc).then(() => {
      if (owner.isCurrent()) button.textContent = copied;
    }).catch(() => {
      if (owner.isCurrent()) button.textContent = 'Copy failed';
    }).finally(() => {
      if (!owner.isCurrent()) return;
      const timer = setTimeout(() => { timers.delete(timer); if (owner.isCurrent()) button.textContent = original; }, 1500);
      timers.add(timer);
    });
  };

  const header = doc.createElement('div');
  header.className = 'nsp-csv-header';
  const title = doc.createElement('div');
  title.className = 'nsp-csv-title';
  title.textContent = `CSV Import Template Generator (${result.columns.length} columns detected)`;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  listen(closeBtn, 'click', () => owner.dispose());
  header.append(title, closeBtn);

  const toolbar = doc.createElement('div');
  toolbar.className = 'nsp-csv-toolbar';

  const downloadBtn = doc.createElement('button');
  downloadBtn.type = 'button';
  downloadBtn.append(createSvgIcon(doc, 'download'), doc.createTextNode(' Download CSV Template'));
  listen(downloadBtn, 'click', () => {
    if (!owner.isCurrent()) return;
    const blob = new Blob([result.fullCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = `netsuite_import_template_${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });

  const copyCsvBtn = doc.createElement('button');
  copyCsvBtn.type = 'button';
  copyCsvBtn.textContent = 'Copy CSV Text';
  listen(copyCsvBtn, 'click', () => announceCopy(copyCsvBtn, result.fullCsv, 'Copied!', 'Copy CSV Text'));

  const copyMdBtn = doc.createElement('button');
  copyMdBtn.type = 'button';
  copyMdBtn.textContent = 'Copy Field Reference Markdown';
  listen(copyMdBtn, 'click', () => announceCopy(copyMdBtn, serializeCsvMappingMarkdown(result), 'Markdown Copied!', 'Copy Field Reference Markdown'));

  toolbar.append(downloadBtn, copyCsvBtn, copyMdBtn);

  const preview = doc.createElement('pre');
  preview.className = 'nsp-csv-preview';
  preview.textContent = result.fullCsv;

  const note = doc.createElement('p');
  note.className = 'nsp-csv-note';
  note.textContent = 'Mapping reference only — verify fields, sublists, and required values in the NetSuite Import Assistant before importing.';

  const tableWrapper = doc.createElement('div');
  tableWrapper.className = 'nsp-csv-table-wrapper';
  const table = doc.createElement('table');
  table.className = 'nsp-csv-table';
  const caption = doc.createElement('caption');
  caption.textContent = 'CSV mapping reference — formula-like samples are omitted from CSV.';
  table.append(caption);
  const headerRow = doc.createElement('tr');
  for (const value of ['Field ID', 'Label', 'Type / Source', 'Mandatory', 'Sample Value']) {
    const cell = doc.createElement('th'); cell.className = 'nsp-csv-header-cell'; cell.scope = 'col'; cell.textContent = value; headerRow.append(cell);
  }
  const thead = doc.createElement('thead'); thead.append(headerRow); table.append(thead);
  const tbody = doc.createElement('tbody');
  for (const col of result.columns) {
    const row = doc.createElement('tr');
    const values = [col.id, col.label, col.isSublist ? `Sublist (${col.sublistId ?? ''})` : 'Body Field', col.mandatory ? 'Yes' : 'No', col.sampleValue || '-'];
    values.forEach((value, index) => { const cell = doc.createElement('td'); cell.className = 'nsp-csv-data-cell'; if (index === 0) { const code = doc.createElement('code'); code.textContent = String(value); cell.append(code); } else cell.textContent = String(value); row.append(cell); });
    tbody.append(row);
  }
  table.append(tbody); tableWrapper.append(table);

  modal.append(header, toolbar, note, preview, tableWrapper);
  overlay.host.append(modal);
  return modal;
}

export function mountCsvTemplateButton(root: ParentNode = document, settings: CsvTemplateSettings = {}): void {
  const doc = getDocument(root);
  if (doc.getElementById(BUTTON_ID)) return;

  const target = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1, .uir-button-bar');
  if (!target) return;

  ensureCsvTemplateGeneratorStyles(doc);
  const btn = doc.createElement('button');
  btn.id = BUTTON_ID;
  btn.type = 'button';
  btn.append(createSvgIcon(doc, 'tag'), doc.createTextNode(' Generate CSV Template'));
  ownedButtons.set(doc, btn);
  btn.addEventListener('click', () => {
    if (!btn.isConnected || ownedButtons.get(doc) !== btn) return;
    if (!resolveCsvTemplateEligibility(doc, doc.location.href).eligible) return;
    const columns = extractCsvColumns(doc);
    const result = buildCsvTemplate(columns, settings);
    renderCsvTemplateModal(doc, result, settings);
  });

  target.append(btn);
}

export function cleanupCsvTemplateGenerator(root: ParentNode = document): void {
  const doc = getDocument(root);
  ownedButtons.get(doc)?.remove(); ownedButtons.delete(doc);
  closeCsvTemplateModal(doc);
  releaseStyles(doc);
}

const entry: FeatureEntry = {
  onDisable() {
    for (const doc of new Set([...activeOverlays.keys(), ...ownedButtons.keys(), ...ownedStyles.keys()])) cleanupCsvTemplateGenerator(doc);
  },
  onAction(context) {
    if (context.scope?.signal.aborted) return;
    const target = resolveFeatureContentTarget(context, document, (pathname) => /\.nl$/i.test(pathname));
    const eligibility = resolveCsvTemplateEligibility(target.contentDocument, target.expectedUrl);
    if (!eligibility.eligible) throw new Error(eligibility.reason ?? 'CSV template generation is unavailable.');
    for (const owner of activeOverlays.values()) owner.dispose();
    renderCsvTemplateModal(target.contentDocument, buildCsvTemplate(extractCsvColumns(target.contentDocument), context.settings as CsvTemplateSettings), context.settings as CsvTemplateSettings);
    const owner = activeOverlays.get(target.contentDocument)!;
    const doc = target.contentDocument;
    const host = context.uiAdapter?.hostDocument ?? doc;
    const frame = host.querySelector<HTMLIFrameElement>('#classicIframe');
    const isCurrent = () => !context.scope?.signal.aborted && owner.modal.isConnected
      && (!context.uiAdapter || context.uiAdapter.contentDocument === doc)
      && target.liveUrl() === target.expectedUrl
      && (host === doc || (host.getElementById('classicIframe') === frame && frame?.contentDocument === doc));
    owner.isCurrent = isCurrent;
    context.scope?.add(owner.dispose);
    const unsubscribe = subscribeDomMutations('csv-template-generator', () => { if (!isCurrent()) owner.dispose(); }, host.documentElement, { attributeFilter: ['src'] });
    owner.disposables.push(unsubscribe);
    const invalidate = () => { if (!isCurrent()) owner.dispose(); };
    const view = doc.defaultView;
    view?.addEventListener('popstate', invalidate); view?.addEventListener('pagehide', owner.dispose);
    owner.disposables.push(() => { view?.removeEventListener('popstate', invalidate); view?.removeEventListener('pagehide', owner.dispose); });
  },
  onPageLoad(context) {
    if (context.scope?.signal.aborted) return;
    const doc = context.uiAdapter?.contentDocument ?? context.pageContext?.targetDocument ?? document;
    for (const [ownerDocument, owner] of activeOverlays) if (ownerDocument !== doc || !owner.isCurrent()) owner.dispose();
  },
};

export default entry;
