import {
  OVERLAY_LANE,
  OVERLAY_LAYER,
} from '../../core/ui-kit/overlay-layer-manager';
import { createShadowSurface, type ShadowSurface } from '../../core/ui-kit/shadow-surface';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { serializeRowsToTsv } from '../../core/export/google-sheets-stream';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { appendSnapshotExportToolbar } from '../../core/ui-kit/snapshot-export-toolbar';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { escapeFormulaSafeCsv, escapeMarkdown } from '../../core/utils/text';
import { subscribeToLocale, t } from '../../ui/i18n';
import { openWorkbench } from '../../core/ui-kit/workbench';

export interface RestLogEntry {
  dateTime: string;
  endpoint: string;
  executionTimeMs?: number;
  httpMethod: string;
  id: string;
  integrationApp?: string;
  requestBody?: string;
  responseBody?: string;
  statusCode: number | null;
  statusText?: string;
  user?: string;
}

export interface RestLogReport {
  entries: RestLogEntry[];
  errorCount: number;
  generatedAt: string;
  successCount: number;
  totalCount: number;
}

export interface RestLogSettings {
  autoFormatJsonPayloads?: boolean;
  defaultStatusFilter?: 'all' | 'errors' | 'success';
  [key: string]: unknown;
}

const BUTTON_ID = 'nsp-rest-log-exporter-btn';
const MODAL_ID = 'nsp-rest-log-modal';
const STYLE_ID = 'nsp-rest-log-style';
const activeOverlays = new WeakMap<Document, ShadowSurface>();
let activeContentDocument: Document = document;

export function isRestLogPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (url.protocol !== 'https:' || !isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return (
      path.endsWith('/restexecutionlog.nl') || path.endsWith('/restlog.nl')
    );
  } catch {
    return false;
  }
}

export function parseRestLogsFromDom(root: ParentNode = document): RestLogEntry[] {
  const doc = getDocument(root);
  const rows = Array.from(doc.querySelectorAll<HTMLTableRowElement>('table.uir-list-table tr.uir-list-row-tr, table#div__bodytab tr.uir-list-row-tr, tr[id^="row_"]'));
  const entries: RestLogEntry[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.closest('[data-nsp-injected], [data-nsp-overlay-owner], .nsp-inspection-panel')) continue;
    const cells = Array.from(row.querySelectorAll<HTMLTableCellElement>('td'));
    if (cells.length < 4) continue;

    const dateText = (cells[0]?.textContent ?? '').trim();
    const methodText = (cells[1]?.textContent ?? 'GET').trim().toUpperCase();
    const endpointText = (cells[2]?.textContent ?? '').trim();
    const statusRaw = (cells[3]?.textContent ?? '').trim();
    const statusMatch = statusRaw.match(/^([1-5]\d\d)(?:\s|$)/);
    const statusCode = statusMatch ? Number(statusMatch[1]) : null;
    if (!/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(methodText)) continue;
    const userText = cells[4] ? (cells[4].textContent ?? '').trim() : undefined;
    const appText = cells[5] ? (cells[5].textContent ?? '').trim() : undefined;

    if (!endpointText && !dateText) continue;

    entries.push({
      dateTime: dateText,
      endpoint: endpointText,
      httpMethod: methodText,
      id: `rest-log-${i + 1}`,
      integrationApp: appText,
      statusCode,
      user: userText,
    });
  }

  return entries;
}

export function buildRestLogReport(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: RestLogSettings = {},
): RestLogReport {
  const entries = parseRestLogsFromDom(root);
  const successCount = entries.filter((e) => e.statusCode !== null && e.statusCode >= 200 && e.statusCode < 400).length;
  const errorCount = entries.filter((e) => e.statusCode !== null && e.statusCode >= 400).length;

  return {
    entries,
    errorCount,
    generatedAt: new Date().toISOString(),
    successCount,
    totalCount: entries.length,
  };
}

export function serializeRestLogsJson(report: RestLogReport): string {
  return JSON.stringify(report, null, 2);
}


function restLogRows(report: RestLogReport) {
  return { headers: ['DateTime', 'Method', 'StatusCode', 'Endpoint', 'User', 'IntegrationApp'],
    rows: report.entries.map((entry) => [entry.dateTime, entry.httpMethod, entry.statusCode ?? '', entry.endpoint, entry.user ?? '', entry.integrationApp ?? '']) };
}
export function serializeRestLogsCsv(report: RestLogReport): string {
  const { headers, rows } = restLogRows(report);
  return [headers, ...rows].map((row) => row.map(escapeFormulaSafeCsv).join(',')).join('\n');
}
export function serializeRestLogsMarkdown(report: RestLogReport): string {
  const { headers, rows } = restLogRows(report);
  return ['# NetSuite REST Web Services Execution Logs', '',
    '| ' + headers.join(' | ') + ' |', '| ' + headers.map(() => '---').join(' | ') + ' |',
    ...rows.map((row) => '| ' + row.map((value) => escapeMarkdown(String(value))).join(' | ') + ' |')].join('\n');
}
export function serializeRestLogsTsv(report: RestLogReport): string {
  const { headers, rows } = restLogRows(report);
  return serializeRowsToTsv(headers, rows);
}

const panelDisposers = new WeakMap<HTMLElement, () => void>();

function renderRestSurface(container: HTMLElement, report: RestLogReport, context: FeatureContext, settings: RestLogSettings = {}, helpers?: FeaturePanelHelpers): void {
  panelDisposers.get(container)?.();
  const doc = container.ownerDocument;
  const root = doc.createElement('section');
  root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style');
  style.textContent = inspectionPanelCss + `
    .nsp-rest-report-scroll { max-width: 100%; overflow-x: auto; }
    .nsp-rest-report-table { width: 100%; min-width: 720px; border-collapse: collapse; }
    .nsp-rest-report-table th, .nsp-rest-report-table td { text-align: start; padding: 8px; overflow-wrap: anywhere; border-bottom: 1px solid var(--nsp-rds-border-divider); }
    .nsp-rest-report-table th { background: var(--nsp-rds-surface-subtle); white-space: nowrap; }
    .nsp-rest-report-table caption { text-align: start; }
  `;
  const status = createRedwoodStatus(doc, '', 'neutral');
  root.append(style, status.element);
  container.replaceChildren(root);
  let invalidated = false;
  const session = createInspectionPanelSession(root, context, 'rest-log-exporter', () => {
    invalidated = true;
    status.setText(t('snapshotExportStale', 'Page changed. Reopen this tool before exporting.'));
    root.querySelectorAll('button').forEach((button) => { button.disabled = true; });
  });
  panelDisposers.set(container, session.dispose);
  const entries = report.entries.filter((entry) => settings.defaultStatusFilter === 'errors' ? entry.statusCode !== null && entry.statusCode >= 400
    : settings.defaultStatusFilter === 'success' ? entry.statusCode !== null && entry.statusCode >= 200 && entry.statusCode < 400 : true);
  const filtered: RestLogReport = { ...report, entries, totalCount: entries.length,
    successCount: entries.filter((entry) => entry.statusCode !== null && entry.statusCode >= 200 && entry.statusCode < 400).length,
    errorCount: entries.filter((entry) => entry.statusCode !== null && entry.statusCode >= 400).length };
  appendSnapshotExportToolbar(root, session.scope, session.isCurrent, [
    { key: 'snapshotCopyCsv', label: 'Copy CSV', icon: 'file-csv', text: () => serializeRestLogsCsv(filtered) },
    { key: 'snapshotCopyTsv', label: 'Copy TSV', icon: 'file-tsv', text: () => serializeRestLogsTsv(filtered) },
    { key: 'snapshotCopyJson', label: 'Copy JSON', icon: 'code', text: () => serializeRestLogsJson(filtered) },
    { key: 'snapshotCopyMarkdown', label: 'Copy Markdown', icon: 'file-diff', text: () => serializeRestLogsMarkdown(filtered) },
  ], () => restLogRows(filtered), session.signal);
  const table = doc.createElement('table');
  table.className = 'nsp-rest-report-table';
  const caption = doc.createElement('caption');
  const head = table.createTHead();
  const header = head.insertRow();
  const columns = ['restSnapshotTime', 'restSnapshotMethod', 'restSnapshotStatus', 'restSnapshotEndpoint', 'restSnapshotUser', 'restSnapshotIntegration'];
  const labels = ['Date/Time', 'Method', 'Status', 'Endpoint', 'User', 'Integration'];
  const headers = columns.map(() => { const th = doc.createElement('th'); th.scope = 'col'; header.append(th); return th; });
  table.prepend(caption);
  const body = table.createTBody();
  for (const entry of entries) {
    const row = body.insertRow();
    for (const value of [entry.dateTime, entry.httpMethod, entry.statusCode ?? '—', entry.endpoint, entry.user ?? '', entry.integrationApp ?? '']) {
      row.insertCell().textContent = String(value);
    }
  }
  const scroll = doc.createElement('div');
  scroll.className = 'nsp-rest-report-scroll'; scroll.tabIndex = 0; scroll.setAttribute('role', 'region');
  scroll.append(table); root.append(scroll);
  const update = () => {
    if (invalidated || session.signal.aborted) return;
    columns.forEach((key, index) => { headers[index].textContent = t(key, labels[index]); });
    caption.textContent = t('restSnapshotTitle', 'Visible REST log entries');
    scroll.setAttribute('aria-label', caption.textContent);
    status.setText(entries.length
      ? t('restSnapshotLimit', 'Visible rows only. Payloads and older pages are not loaded; missing values remain unknown.')
      : t('restSnapshotUnknown', 'No matching rows were recognized. This does not prove that no logs exist.'));
    status.setTone(entries.length ? 'neutral' : 'warning');
    helpers?.setStatus({ text: caption.textContent, tone: entries.length ? 'neutral' : 'warning' });
  };
  session.scope.add(subscribeToLocale(update));
  update();
}

function ensureRestLogExporterStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    #${BUTTON_ID} { display: inline-flex; align-items: center; gap: 6px; font: inherit; margin-inline-start: 8px; }
  `);
}

export function closeRestLogModal(doc: Document = document): void {
  const modal = doc.getElementById(MODAL_ID);
  if (modal) panelDisposers.get(modal.shadowRoot?.querySelector<HTMLElement>('[data-nsp-rest-content]')!)?.();
  activeOverlays.get(doc)?.destroy();
  activeOverlays.delete(doc);
  modal?.remove();
}
export function renderRestLogModal(doc: Document = document, report: RestLogReport, settings: RestLogSettings = {}, context: FeatureContext = { url: doc.location?.href ?? '' }): HTMLElement {
  closeRestLogModal(doc);
  ensureRestLogExporterStyles(doc);
  const overlay = createShadowSurface({ document: doc, css: inspectionPanelCss + ` .nsp-rest-modal { width: min(840px, calc(100vw - 32px)); max-height: calc(100vh - 144px); overflow: auto; padding: 16px; background: var(--nsp-rds-surface-base); } `, owner: 'rest-log-exporter', slot: 'modal',
    layer: OVERLAY_LAYER.modal, lane: OVERLAY_LANE.free, onRequestClose: () => closeRestLogModal(doc) });
  activeOverlays.set(doc, overlay);
  Object.assign(overlay.host.style, { top: 'min(112px, 18vh)', left: '50%', transform: 'translateX(-50%)' });
  const modal = doc.createElement('section');
  overlay.host.id = MODAL_ID;
  modal.className = 'nsp-rds-scope nsp-rest-modal';
  const close = createRedwoodButton(doc, { label: t('snapshotClose', 'Close'), icon: 'close', variant: 'ghost' });
  const unsubscribe = subscribeToLocale(() => setRedwoodButtonLabel(close, t('snapshotClose', 'Close')));
  const destroy = overlay.destroy;
  overlay.destroy = () => { unsubscribe(); destroy(); };
  close.addEventListener('click', () => closeRestLogModal(doc));
  const content = doc.createElement('div'); content.dataset.nspRestContent = '';
  modal.append(close, content); overlay.root.append(modal);
  renderRestSurface(content, report, context, settings);
  return modal;
}
export function mountRestLogButton(root: ParentNode = document, settings: RestLogSettings = {}, url = getNetSuiteApplicationDocumentUrl(getDocument(root)) ?? location.href, context?: FeatureContext): void {
  const doc = getDocument(root);
  if (doc.getElementById(BUTTON_ID)) return;
  const target = doc.querySelector<HTMLElement>('#div__title, .uir-page-title, .uir-record-name, h1');
  if (!target) return;
  ensureRestLogExporterStyles(doc);
  const button = createRedwoodButton(doc, { id: BUTTON_ID, label: t('restSnapshotOpen', 'Inspect & Export REST Logs'), icon: 'activity' });
  button.addEventListener('click', () => {
    if (!button.isConnected) return;
    renderRestLogModal(doc, buildRestLogReport(doc, url, settings), settings, context);
  });
  target.append(button);
}
export function cleanupRestLogExporter(root: ParentNode = document): void {
  const doc = getDocument(root);
  doc.getElementById(BUTTON_ID)?.remove(); doc.getElementById(STYLE_ID)?.remove();
  closeRestLogModal(doc);
}
export function renderRestLogPanel(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): void {
  const target = resolveFeatureContentTarget(context, container.ownerDocument, (path) => /\/(?:restexecutionlog|restlog)\.nl$/i.test(path));
  if (!isRestLogPage(target.expectedUrl)) {
    const text = t('restSnapshotNavigate', 'Navigate to Setup > Integration > REST Web Services Execution Log to inspect visible rows.');
    const empty = container.ownerDocument.createElement('p'); empty.textContent = text;
    container.replaceChildren(empty); helpers?.setStatus({ text, tone: 'neutral' });
    return;
  }
  const report = buildRestLogReport(target.contentDocument, target.expectedUrl, context.settings);
  renderRestSurface(container, report, context, context.settings, helpers);
}
function mountForContext(context: FeatureContext): void {
  cleanupRestLogExporter(activeContentDocument);
  const target = resolveFeatureContentTarget(context, document, (path) => /\/(?:restexecutionlog|restlog)\.nl$/i.test(path));
  activeContentDocument = target.contentDocument;
  if (isRestLogPage(target.expectedUrl)) mountRestLogButton(target.contentDocument, context.settings, target.expectedUrl, context);
  context.scope?.add(() => cleanupRestLogExporter(target.contentDocument));
}
const entry: FeatureEntry = {
  onAction(context) { openWorkbench({ initialFeatureId: 'rest-log-exporter', context }); },
  renderPanel: renderRestLogPanel,
  onEnable: mountForContext, onPageLoad: mountForContext,
  onDisable() { cleanupRestLogExporter(activeContentDocument); },
};
export default entry;
