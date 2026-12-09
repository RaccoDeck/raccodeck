import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { isNetSuiteBlockedDocument } from '../../core/netsuite/blocked-document';
import { isComputedVisible } from '../../core/dom/visible';
import { normalizeSearchText as normalize, normalizeTextLimited } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import {
  serializeTableToCsv,
  isPlaceholderTableRow,
  serializeTableToMarkdown,
  tableRowsToRecords as toRecords,
  snapshotDomTable,
  type DomTableSnapshot,
} from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeUrlsInText } from '../../core/netsuite/url-sanitization';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const SYSTEM_NOTES_TABLE_CANDIDATE_LIMIT = 200;
export const SYSTEM_NOTES_TABLE_LIMIT = 20;
export const SYSTEM_NOTES_ROW_LIMIT = 5_000;
export const SYSTEM_NOTES_COLUMN_LIMIT = 50;
export const SYSTEM_NOTES_TEXT_LIMIT = 2_000;
export const SYSTEM_NOTES_COPY_TIMEOUT_MS = 2_500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_HEADER_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

export interface SystemNotesTableExport {
  caption: string;
  headers: string[];
  rows: Record<string, string>[];
  sourceTable: DomTableSnapshot;
  truncated: boolean;
}

export interface SystemNotesExport {
  capture: {
    candidateTablesCaptured: number;
    candidateTablesTotal: number;
    columnsCapped: number;
    hiddenTablesExcluded: number;
    rowsCaptured: number;
    sensitiveCellsRedacted: number;
    tablesCaptured: number;
    truncated: boolean;
  };
  supportedPage: boolean;
  supportReason?: string;
  tables: SystemNotesTableExport[];
  url: string;
}

export interface SystemNotesTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

const cleanText = (value: string | null | undefined, limit = SYSTEM_NOTES_TEXT_LIMIT): string => normalizeTextLimited(value, limit);
const isPlaceholderRow = (row: string[]): boolean => isPlaceholderTableRow(row, normalize);

const isBlockedDocument = (root: ParentNode): boolean => {
  const doc = getDocument(root);
  const text = cleanText(doc.body?.innerText || doc.body?.textContent || '', 40_000).toLowerCase();
  return isNetSuiteBlockedDocument(doc, text);
};

export function qualifySystemNotesTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): SystemNotesTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return { allowed: false, reason: 'System Notes Exporter requires an HTTPS NetSuite application page.', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'System Notes Exporter target changed before the operation started.', url: safeUrl };
  }
  if (isBlockedDocument(root)) {
    return {
      allowed: false,
      reason: 'System Notes Exporter is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

const isVisible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_SELECTOR);

const sanitizeText = (value: string): string => sanitizeUrlsInText(cleanText(value));

function normalizeHeader(value: string): string {
  return normalize(value).replace(/\s+/g, ' ');
}

function hasLoadedRows(table: DomTableSnapshot): boolean {
  return table.rows.some((row) => !isPlaceholderRow(row));
}

function loadedRows(table: DomTableSnapshot): string[][] {
  return table.rows.filter((row) => !isPlaceholderRow(row));
}

function withoutPlaceholderRows(table: DomTableSnapshot): DomTableSnapshot {
  return {
    ...table,
    rows: loadedRows(table),
  };
}

function tableLooksLikeNotes(table: DomTableSnapshot): boolean {
  const caption = normalize(table.caption);
  const headers = table.headers.map(normalizeHeader);
  const headerSet = new Set(headers);
  const captionMatch =
    caption.includes('system note') ||
    caption.includes('user note') ||
    caption.includes('notes') ||
    caption.includes('history') ||
    caption.includes('audit trail');
  const hasAuditColumns =
    (headerSet.has('date') || headerSet.has('date time')) &&
    (headerSet.has('set by') || headerSet.has('user') || headerSet.has('author')) &&
    (headerSet.has('field') || headerSet.has('type') || headerSet.has('old value') || headerSet.has('new value'));
  const hasNoteColumns =
    (headerSet.has('note') || headerSet.has('memo') || headerSet.has('message')) &&
    (headerSet.has('date') || headerSet.has('author') || headerSet.has('user'));
  const hasCaptionSignature = captionMatch && headers.some((header) =>
    /^(?:date|date time|set by|user|author|field|type|old value|new value|note|memo|message)$/.test(header),
  );
  return table.rows.length > 0 && hasLoadedRows(table) && (hasCaptionSignature || hasAuditColumns || hasNoteColumns);
}

function sanitizeTable(table: DomTableSnapshot): { redactedCells: number; table: DomTableSnapshot } {
  let redactedCells = 0;
  const headers = table.headers.map((header, index) => sanitizeText(header) || `Column ${index + 1}`);
  const rows = loadedRows(table).map((row) => headers.map((header, index) => {
    const value = sanitizeText(row[index] ?? '');
    if (value && SENSITIVE_HEADER_PATTERN.test(header)) {
      redactedCells += 1;
      return '[redacted]';
    }
    return value;
  }));
  return {
    redactedCells,
    table: { caption: sanitizeText(table.caption), headers, rows },
  };
}

function emptyExport(url: string, reason: string): SystemNotesExport {
  return {
    capture: {
      candidateTablesCaptured: 0,
      candidateTablesTotal: 0,
      columnsCapped: 0,
      hiddenTablesExcluded: 0,
      rowsCaptured: 0,
      sensitiveCellsRedacted: 0,
      tablesCaptured: 0,
      truncated: false,
    },
    supportedPage: false,
    supportReason: reason,
    tables: [],
    url,
  };
}

export function buildSystemNotesExport(
  root: ParentNode = document,
  url = location.href,
  liveUrl = url,
): SystemNotesExport {
  const qualification = qualifySystemNotesTarget(url, root, liveUrl);
  if (!qualification.allowed) return emptyExport(qualification.url, qualification.reason ?? 'Unsupported page.');

  const candidatesWithSentinel = Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    .slice(0, SYSTEM_NOTES_TABLE_CANDIDATE_LIMIT + 1);
  const candidates = candidatesWithSentinel.slice(0, SYSTEM_NOTES_TABLE_CANDIDATE_LIMIT);
  const tables: SystemNotesTableExport[] = [];
  let hiddenTablesExcluded = 0;
  let columnsCapped = 0;
  let sensitiveCellsRedacted = 0;
  let rowsCaptured = 0;
  let truncated = candidatesWithSentinel.length > candidates.length;

  for (let index = 0; index < candidates.length; index += 1) {
    const tableElement = candidates[index];
    if (!isVisible(tableElement) || Boolean(tableElement.parentElement?.closest('table'))) {
      hiddenTablesExcluded += 1;
      continue;
    }
    if (rowsCaptured >= SYSTEM_NOTES_ROW_LIMIT || tables.length >= SYSTEM_NOTES_TABLE_LIMIT) {
      truncated = true;
      break;
    }
    const remainingRows = SYSTEM_NOTES_ROW_LIMIT - rowsCaptured;
    const snapshot = snapshotDomTable(tableElement, index, {
      maxColumns: SYSTEM_NOTES_COLUMN_LIMIT + 1,
      maxRows: remainingRows + 1,
      maxTextLength: SYSTEM_NOTES_TEXT_LIMIT,
    });
    if (!tableLooksLikeNotes(snapshot)) continue;
    const columnTruncated = snapshot.headers.length > SYSTEM_NOTES_COLUMN_LIMIT ||
      snapshot.rows.some((row) => row.length > SYSTEM_NOTES_COLUMN_LIMIT);
    const rowTruncated = loadedRows(snapshot).length > remainingRows;
    if (columnTruncated) columnsCapped += 1;
    const bounded: DomTableSnapshot = {
      caption: snapshot.caption,
      headers: snapshot.headers.slice(0, SYSTEM_NOTES_COLUMN_LIMIT),
      rows: loadedRows(snapshot).slice(0, remainingRows).map((row) => row.slice(0, SYSTEM_NOTES_COLUMN_LIMIT)),
    };
    const sanitized = sanitizeTable(bounded);
    sensitiveCellsRedacted += sanitized.redactedCells;
    const sourceTable = withoutPlaceholderRows(sanitized.table);
    rowsCaptured += sourceTable.rows.length;
    tables.push({
      caption: sourceTable.caption,
      headers: sourceTable.headers,
      rows: toRecords(sourceTable),
      sourceTable,
      truncated: columnTruncated || rowTruncated,
    });
    truncated ||= columnTruncated || rowTruncated;
  }

  return {
    capture: {
      candidateTablesCaptured: candidates.length,
      candidateTablesTotal: candidatesWithSentinel.length,
      columnsCapped,
      hiddenTablesExcluded,
      rowsCaptured,
      sensitiveCellsRedacted,
      tablesCaptured: tables.length,
      truncated,
    },
    supportedPage: true,
    tables,
    url: qualification.url,
  };
}

export function serializeSystemNotesToMarkdown(exportData: SystemNotesExport): string {
  return [
    '# NetSuite visible notes export',
    '',
    `Source: ${exportData.url}`,
    `Tables: ${exportData.capture.tablesCaptured}`,
    `Rows: ${exportData.capture.rowsCaptured}`,
    `Capture truncated: ${exportData.capture.truncated ? 'yes' : 'no'}`,
    '',
    ...exportData.tables.map((table) => serializeTableToMarkdown(table.sourceTable)),
  ].join('\n\n');
}

type RegisterCopyButton = (
  parent: HTMLElement,
  label: string,
  value: () => string,
  disabled?: boolean,
) => HTMLButtonElement;

function renderTableCard(
  table: SystemNotesTableExport,
  ownerDocument: Document,
  registerCopyButton: RegisterCopyButton,
): HTMLElement {
  const card = ownerDocument.createElement('article');
  card.style.border = '1px solid #e2e8f0';
  card.style.borderRadius = '6px';
  card.style.display = 'grid';
  card.style.gap = '8px';
  card.style.padding = '10px';

  const title = ownerDocument.createElement('strong');
  title.textContent = table.caption;
  const meta = ownerDocument.createElement('span');
  meta.className = 'muted';
  meta.textContent = `${table.rows.length} row(s) | ${table.headers.length} column(s)${table.truncated ? ' | capped' : ''}`;

  const actions = ownerDocument.createElement('div');
  actions.className = 'toolbar';
  registerCopyButton(actions, 'Copy CSV', () => serializeTableToCsv(table.sourceTable));
  registerCopyButton(actions, 'Copy Markdown', () => serializeTableToMarkdown(table.sourceTable));
  registerCopyButton(actions, 'Copy JSON', () => JSON.stringify(table, null, 2));

  const preview = ownerDocument.createElement('table');
  const head = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const header of table.headers) {
    const th = ownerDocument.createElement('th');
    th.scope = 'col';
    th.textContent = header;
    headerRow.append(th);
  }
  head.append(headerRow);
  preview.append(head);
  const body = ownerDocument.createElement('tbody');
  for (const rowData of table.sourceTable.rows.slice(0, 10)) {
    const row = ownerDocument.createElement('tr');
    for (let index = 0; index < table.headers.length; index += 1) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = rowData[index] ?? '';
      row.append(cell);
    }
    body.append(row);
  }
  preview.append(body);

  card.append(title, meta, actions, preview);
  return card;
}

export function renderSystemNotesExporterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
  const expectedUrl = getNetSuiteApplicationDocumentUrl(contentDocument)
    ?? context.url
    ?? ownerWindow.location.href;
  const currentLiveUrl = () => getNetSuiteApplicationDocumentUrl(contentDocument) ?? expectedUrl;
  const abortController = new AbortController();
  let disposed = false;
  let refreshTimeout: number | undefined;
  let copyInFlight = false;
  let exportData = buildSystemNotesExport(contentDocument, expectedUrl, currentLiveUrl());
  let copyButtons: HTMLButtonElement[] = [];

  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  root.setAttribute('data-nsp-system-notes-exporter', '1');

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const refreshButton = ownerDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh visible notes';
  const status = createStatusRegion({ className: 'muted', document: ownerDocument });
  const list = ownerDocument.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';

  const setBusy = (busy: boolean) => {
    refreshButton.disabled = busy;
    refreshButton.setAttribute('aria-busy', busy ? 'true' : 'false');
    for (const button of copyButtons) {
      button.disabled = busy || button.dataset.empty === 'true';
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const runCopy = async (button: HTMLButtonElement, label: string, value: () => string) => {
    if (copyInFlight || disposed || abortController.signal.aborted) return;
    const qualification = qualifySystemNotesTarget(expectedUrl, contentDocument, currentLiveUrl());
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? 'The page target changed; reopen the exporter.', { busy: false });
      return;
    }
    copyInFlight = true;
    setBusy(true);
    const originalLabel = button.textContent ?? label;
    button.textContent = 'Copying...';
    status.setText(`Copying ${label}...`, { busy: true });
    try {
      const text = value();
      await copyTextToClipboard(text, ownerDocument, { timeoutMs: SYSTEM_NOTES_COPY_TIMEOUT_MS });
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${label} copied (${text.length.toLocaleString()} characters).`, { busy: false });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy visible notes.', { busy: false });
      }
    } finally {
      copyInFlight = false;
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setBusy(false);
      }
    }
  };

  const registerCopyButton: RegisterCopyButton = (parent, label, value, disabled = false) => {
    const button = ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = disabled;
    button.dataset.empty = String(disabled);
    button.addEventListener('click', () => void runCopy(button, label, value), { signal: abortController.signal });
    copyButtons.push(button);
    parent.append(button);
    return button;
  };

  const renderReport = () => {
    summary.textContent = exportData.supportedPage
      ? `${exportData.tables.length} visible notes/audit table(s) detected with ${exportData.capture.rowsCaptured} row(s). Export includes only rows currently present in the DOM.${exportData.capture.truncated ? ' Capture was capped; see JSON or Markdown metadata.' : ''}`
      : exportData.supportReason ?? 'System Notes Exporter is unavailable on this page.';
    toolbar.replaceChildren(refreshButton);
    list.replaceChildren();
    copyButtons = [];
    const empty = !exportData.supportedPage || exportData.tables.length === 0;
    registerCopyButton(toolbar, 'Copy all JSON', () => JSON.stringify(exportData, null, 2), empty);
    registerCopyButton(toolbar, 'Copy all Markdown', () => serializeSystemNotesToMarkdown(exportData), empty);
    for (const table of exportData.tables) list.append(renderTableCard(table, ownerDocument, registerCopyButton));
    if (exportData.supportedPage && exportData.tables.length === 0) {
      const emptyState = ownerDocument.createElement('p');
      emptyState.className = 'muted';
      emptyState.textContent = 'No loaded visible System Notes, User Notes, history, or audit table was detected.';
      list.append(emptyState);
    }
  };

  refreshButton.addEventListener('click', () => {
    if (refreshTimeout !== undefined || copyInFlight || disposed || abortController.signal.aborted) return;
    setBusy(true);
    refreshButton.textContent = 'Refreshing...';
    status.setText('Refreshing visible notes and audit rows...', { busy: true });
    refreshTimeout = ownerWindow.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      exportData = buildSystemNotesExport(contentDocument, expectedUrl, currentLiveUrl());
      renderReport();
      refreshButton.textContent = 'Refresh visible notes';
      setBusy(false);
      status.setText(
        exportData.supportedPage
          ? `Refresh complete: ${exportData.tables.length} table(s), ${exportData.capture.rowsCaptured} row(s).`
          : exportData.supportReason ?? 'Unable to refresh this page.',
        { busy: false },
      );
      helpers?.setStatus({
        text: exportData.supportedPage ? 'System Notes Exporter refreshed.' : exportData.supportReason ?? 'Unsupported page.',
        tone: exportData.supportedPage ? 'success' : 'warning',
      });
    }, 0);
  }, { signal: abortController.signal });

  root.append(summary, toolbar, status.element, list);
  container.replaceChildren(root);
  renderReport();
  if (!exportData.supportedPage) helpers?.setStatus({ text: exportData.supportReason ?? 'Unsupported page.', tone: 'warning' });

  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    copyInFlight = false;
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'system-notes-exporter', context });
  },
  renderPanel(container, context, helpers) {
    renderSystemNotesExporterPanel(container, context, helpers);
  },
};

export default entry;
