import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { beginExportCopy, getPendingExportCopy, type PendingExportCopy } from '../../core/export/clipboard-write';
import { copyTableToClipboard } from '../../core/export/table-clipboard';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { createRedwoodButton, createRedwoodStatus } from '../../core/ui-kit/redwood-primitives';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { t } from '../../ui/i18n';
import { appendGoogleSheetsButton } from '../../core/export/google-sheets-stream';
import { downloadBinaryFile, downloadTextFile } from '../../core/export/download';
import { XLSX_MIME_TYPE } from '../../core/export/xlsx';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { collectBoundedVisiblePageText } from '../../core/netsuite/visible-page-text';
import {
  buildSavedSearchResultExport,
  buildSavedSearchResultFilename,
  serializeSavedSearchRowsToExcelHtml,
  serializeSavedSearchRowsToCsv,
  serializeSavedSearchRowsToMarkdown,
  serializeSavedSearchRowsToXlsx,
  type SavedSearchResultExport,
} from '../../core/netsuite/search-results';
import { openWorkbench } from '../../core/ui-kit/workbench';

export type SearchResultExportPageKind = 'editor-preview' | 'results' | 'unsupported';
export type SearchResultExportReport = SavedSearchResultExport & {
  exportable: boolean;
  pageKind: SearchResultExportPageKind;
};

const RESULT_EXPORT_LAUNCHER_ID = 'nsp-search-result-export-launcher';
let activeContentDocument: Document | undefined;
// Mirror search-results' established owned-surface exclusions, not native
// annotations or cosmetic classes. Other RaccoDeck UI is not source identity.
const COPY_OWNED_SURFACES = '#nsp-command-center, [data-nsp-command-center], [data-nsp-command-center-host], [data-nsp-workbench], [data-nsp-workbench-host], [data-nsp-overlay-portal], [id^="nsp-"]';

function isSupportedSearchResultPath(pathname: string): boolean {
  return /\/app\/common\/search\/(?:adhocsearchresults|savedsearchresults|searchresults|search)\.nl$/i.test(pathname);
}

function ownerDocument(root: ParentNode): Document {
  const resolved = documentForRoot(root);
  if (resolved) return resolved;
  if (typeof document !== 'undefined') return document;
  throw new Error('A document-backed search result root is required.');
}

function documentForRoot(root: ParentNode): Document | undefined {
  return root.nodeType === 9 ? root as Document : root.ownerDocument ?? undefined;
}

function isNetSuiteNoticeOrError(root: ParentNode): boolean {
  const doc = documentForRoot(root);
  if (/^notice$/i.test((doc?.title ?? '').trim())) return true;
  const body = collectBoundedVisiblePageText(root).toLowerCase();
  return /page not found|go back|permission violation|unexpected error|you do not have permission/.test(body);
}

export function detectSearchResultExportPageKind(root: ParentNode, url: string): SearchResultExportPageKind {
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
  if (/\/app\/common\/search\/(?:adhocsearchresults|savedsearchresults|searchresults)\.nl$/.test(path)) {
    return 'results';
  }
  if (
    /\/app\/common\/search\/search\.nl$/.test(path) &&
    root.querySelector('#div__body, #div__bodytab, table[id*="results"], [data-ns-search-results]')
  ) return 'editor-preview';
  return 'unsupported';
}

export function buildSearchResultExport(url: string, root: ParentNode = document): SearchResultExportReport {
  const pageKind = detectSearchResultExportPageKind(root, url);
  const exportData = buildSavedSearchResultExport(
    url,
    pageKind === 'unsupported' ? ownerDocument(root).createDocumentFragment() : root,
  );
  return {
    ...exportData,
    exportable: pageKind !== 'unsupported' && exportData.resultTableFound && exportData.rows.length > 0,
    pageKind,
  };
}

function appendDownloadTextButton(
  parent: HTMLElement,
  label: string,
  filename: () => string,
  value: () => string,
  mimeType: string,
  disabled: boolean,
): void {
  const button = parent.ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener('click', () => {
    downloadTextFile(filename(), value(), mimeType);
  });
  parent.appendChild(button);
}

function appendCell(row: HTMLTableRowElement, value: string | number): void {
  const cell = row.ownerDocument.createElement('td');
  cell.textContent = String(value);
  row.appendChild(cell);
}

function installResultCopyActions(
  parent: HTMLElement, panel: HTMLElement, url: string, source: ParentNode,
  report: SearchResultExportReport, context?: FeatureContext,
): void {
  const owner = parent.ownerDocument, sourceDocument = documentForRoot(source) ?? owner;
  const activity = new AbortController();
  const status = createRedwoodStatus(owner);
  status.element.setAttribute('data-nsp-export-copy-status', ''); status.element.hidden = true;
  const textCopy = (text: string) => copyTextToClipboard(text, owner, { allowFallback: false });
  const actions = [
    { key: 'snapshotCopyJson', label: 'Copy JSON', write: () => textCopy(JSON.stringify(report, null, 2)) },
    { key: 'snapshotCopyCsv', label: 'Copy CSV', write: () => textCopy(serializeSavedSearchRowsToCsv(report)) },
    { key: 'snapshotCopyMarkdown', label: 'Copy Markdown', write: () => textCopy(serializeSavedSearchRowsToMarkdown(report)) },
    { key: 'snapshotCopyTable', label: 'Copy table', write: () => copyTableToClipboard({
      headers: report.columns.map(column => column.label || column.id || `Column ${column.index + 1}`),
      rows: report.rows.map(row => report.columns.map(column => row.cells[column.index] ?? '')),
    }, owner) },
  ];
  const buttons = actions.map(action => {
    const button = createRedwoodButton(owner, { label: t(action.key, action.label), icon: 'copy', disabled: !report.exportable });
    parent.append(button); return button;
  });
  parent.append(status.element);
  const documentRoot = sourceDocument.documentElement, body = sourceDocument.body;
  const tables = () => Array.from(source.querySelectorAll('table,[role="grid"]'))
    .filter(node => !node.closest(COPY_OWNED_SURFACES)).slice(0, 200);
  const originalTables = tables();
  // Compare captured business evidence only; never replace the report being copied.
  const fingerprint = (value: SearchResultExportReport) => JSON.stringify([
    value.pageKind, value.exportable, value.url, value.columns, value.rows,
    value.capturedColumnCount, value.capturedRowCount, value.totalRelevantColumnCount, value.totalRelevantRowCount,
  ]);
  const originalEvidence = fingerprint(report);
  let sourceLocation: string | undefined, sourceFrame: Element | null | undefined;
  let frameReadable = true;
  try { sourceLocation = sourceDocument.location?.href; } catch { /* Session validates domain-relaxed adapter URLs. */ }
  try { sourceFrame = sourceDocument.defaultView?.frameElement; } catch { frameReadable = false; }
  let busy = false, stale = false, session: InspectionPanelSession | undefined, watched: PendingExportCopy | undefined;
  const availability = () => buttons.forEach(button => {
    button.disabled = !report.exportable || stale || activity.signal.aborted || busy || Boolean(getPendingExportCopy(owner));
    button.setAttribute('aria-busy', String(busy));
  });
  function stopWatching(): void { watched?.listeners.delete(onSettled); watched = undefined; }
  function onSettled(): void {
    stopWatching();
    if (!busy && current()) availability(); // No late status or automatic replay.
  }
  const watch = (pending: PendingExportCopy) => { stopWatching(); watched = pending; pending.listeners.add(onSettled); availability(); };
  const message = (key: string, fallback: string, tone: 'neutral' | 'warning' | 'danger' | 'success') => {
    status.setText(t(key, fallback)); status.setTone(tone); status.element.hidden = false;
  };
  const invalidate = () => {
    if (stale) return;
    stale = true; activity.abort(); busy = false; stopWatching(); availability();
    if (status.element.isConnected && !context?.scope?.signal.aborted) message('snapshotExportStale', 'Page changed. Reopen this tool before exporting.', 'warning');
  };
  const current = (): boolean => {
    if (stale || activity.signal.aborted || !panel.isConnected || context?.scope?.signal.aborted) return false;
    try {
      const liveTables = tables();
      if (!session?.isCurrent() || !parent.isConnected || !panel.contains(parent)
        || panel.ownerDocument !== owner || parent.ownerDocument !== owner
        || !frameReadable || (source.nodeType !== 9 && !source.isConnected)
        || documentForRoot(source) !== sourceDocument
        || sourceDocument.documentElement !== documentRoot || sourceDocument.body !== body
        || (sourceLocation !== undefined && sourceDocument.location?.href !== sourceLocation)
        || (sourceFrame && (!sourceFrame.isConnected || !('contentDocument' in sourceFrame) || sourceFrame.contentDocument !== sourceDocument))
        || liveTables.length !== originalTables.length || liveTables.some((node, index) => node !== originalTables[index])
        || fingerprint(buildSearchResultExport(url, source)) !== originalEvidence) { invalidate(); return false; }
      return true;
    } catch { invalidate(); return false; }
  };
  const initialize = () => {
    if (session || !panel.isConnected) return;
    session = createInspectionPanelSession(panel, context ?? { url }, 'search-result-exporter', invalidate);
    const ownerSession = session;
    const stop = () => { activity.abort(); busy = false; stopWatching(); availability(); };
    ownerSession.scope.listen(ownerSession.signal, 'abort', stop, { once: true }); ownerSession.scope.add(stop);
    context?.scope?.add(async () => { ownerSession.dispose(); await ownerSession.scope.dispose(); });
    const id = crypto.randomUUID(); let index = 0;
    for (const doc of new Set([owner, sourceDocument])) {
      ownerSession.scope.add(subscribeDomMutations(`search-result-exporter:copy:${id}:${index++}`, () => { current(); }, doc,
        { attributes: true, characterData: true }));
    }
    const pending = getPendingExportCopy(owner);
    if (pending && current()) { watch(pending); message('snapshotExportFailed', 'Copy failed. Try again.', 'warning'); }
  };
  buttons.forEach((button, index) => button.addEventListener('click', () => {
    if (!button.isConnected || button.ownerDocument !== owner || !panel.contains(button)) return;
    initialize();
    if (busy || !report.exportable || !current()) return;
    const pending = getPendingExportCopy(owner);
    if (pending) { watch(pending); message('snapshotExportFailed', 'Copy failed. Try again.', 'warning'); return; }
    const reservation = beginExportCopy(owner, actions[index].write);
    if (!reservation) return;
    watch(reservation); busy = true; availability();
    message('copyInProgress', 'Copying…', 'neutral');
    // True API settlement controls serialization; UI lifetime controls feedback.
    const nativeWrite = reservation.completion;
    void (async () => {
      let timer: number | undefined, rejectWait: ((error: Error) => void) | undefined;
      const interrupt = () => rejectWait?.(new Error('Copy UI wait ended.'));
      try {
        const interruption = new Promise<never>((_, reject) => {
          rejectWait = reject; timer = owner.defaultView?.setTimeout(interrupt, 5000);
          activity.signal.addEventListener('abort', interrupt, { once: true });
          if (activity.signal.aborted) interrupt();
        });
        await Promise.race([nativeWrite, interruption]);
        if (current()) message('snapshotExportCopied', 'Copied to clipboard.', 'success');
      } catch { if (current()) message(index === 3 ? 'snapshotCopyTableFailed' : 'snapshotExportFailed',
        index === 3 ? 'Table copy failed or is unavailable. Use Copy CSV for text only.' : 'Copy failed. Try again.', 'danger'); }
      finally {
        if (timer !== undefined) owner.defaultView?.clearTimeout(timer);
        activity.signal.removeEventListener('abort', interrupt); busy = false;
        if (current()) availability();
      }
    })();
  }));
  if (context || panel.isConnected) initialize();
}

export function renderSearchResultExporterPanel(
  container: HTMLElement,
  url = location.href,
  rootNode: ParentNode = document,
  context?: FeatureContext,
): void {
  const exportData = buildSearchResultExport(url, rootNode);
  const owner = container.ownerDocument;
  const sourceDocument = documentForRoot(rootNode) ?? owner;
  const root = owner.createElement('div');
  root.setAttribute('data-nsp-workbench', 'search-result-exporter');

  const summary = owner.createElement('p');
  summary.className = 'muted';
  summary.textContent = exportData.pageKind === 'unsupported'
    ? 'This is not a supported NetSuite Saved Search results page.'
    : exportData.resultTableFound
      ? `${exportData.capturedRowCount}/${exportData.totalRelevantRowCount} visible rows and ${exportData.capturedColumnCount}/${exportData.totalRelevantColumnCount} columns captured.`
      : 'No saved search result table was detected on this supported page.';
  root.appendChild(summary);

  if (exportData.truncated) {
    const warning = owner.createElement('p');
    warning.className = 'muted';
    warning.textContent = `Visible evidence was truncated to ${exportData.columnLimit} columns, ${exportData.rowLimit} rows, and ${exportData.valueLengthLimit} characters per value.`;
    root.appendChild(warning);
  }

  if (exportData.pageKind === 'unsupported') {
    container.textContent = '';
    container.appendChild(root);
    return;
  }

  const toolbar = owner.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  appendGoogleSheetsButton(
    toolbar,
    () => ({
      headers: exportData.columns.map((col) => col.label || col.id || `Col ${col.index + 1}`),
      rows: exportData.rows.map((row) => exportData.columns.map((col) => row.cells[col.index] ?? '')),
    }),
    !exportData.exportable,
  );
  const copyControls = owner.createElement('div');
  copyControls.style.display = 'flex'; copyControls.style.flexWrap = 'wrap'; copyControls.style.gap = '8px';
  toolbar.append(copyControls);
  appendDownloadTextButton(
    toolbar,
    'Download .json',
    () => buildSavedSearchResultFilename(exportData, 'json', sourceDocument.title),
    () => JSON.stringify(exportData, null, 2),
    'application/json;charset=utf-8',
    !exportData.exportable,
  );
  appendDownloadTextButton(
    toolbar,
    'Download .csv',
    () => buildSavedSearchResultFilename(exportData, 'csv', sourceDocument.title),
    () => serializeSavedSearchRowsToCsv(exportData),
    'text/csv;charset=utf-8',
    !exportData.exportable,
  );
  appendDownloadTextButton(
    toolbar,
    'Download .md',
    () => buildSavedSearchResultFilename(exportData, 'md', sourceDocument.title),
    () => serializeSavedSearchRowsToMarkdown(exportData),
    'text/markdown;charset=utf-8',
    !exportData.exportable,
  );
  const xlsxButton = owner.createElement('button');
  xlsxButton.type = 'button';
  xlsxButton.textContent = 'Download .xlsx';
  xlsxButton.disabled = !exportData.exportable;
  xlsxButton.addEventListener('click', () => {
    downloadBinaryFile(
      buildSavedSearchResultFilename(exportData, 'xlsx', sourceDocument.title),
      serializeSavedSearchRowsToXlsx(exportData),
      XLSX_MIME_TYPE,
    );
  });
  toolbar.appendChild(xlsxButton);
  const excelButton = owner.createElement('button');
  excelButton.type = 'button';
  excelButton.textContent = 'Download .xls';
  excelButton.disabled = !exportData.exportable;
  excelButton.addEventListener('click', () => {
    downloadTextFile(
      buildSavedSearchResultFilename(exportData, 'xls', sourceDocument.title),
      serializeSavedSearchRowsToExcelHtml(exportData),
      'application/vnd.ms-excel;charset=utf-8',
    );
  });
  toolbar.appendChild(excelButton);
  root.appendChild(toolbar);

  const table = owner.createElement('table');
  const head = owner.createElement('thead');
  const header = owner.createElement('tr');
  for (const label of ['#', ...exportData.columns.map((column) => column.label)]) {
    const th = owner.createElement('th');
    th.textContent = label;
    header.appendChild(th);
  }
  head.appendChild(header);
  table.appendChild(head);

  const body = owner.createElement('tbody');
  for (const resultRow of exportData.rows.slice(0, 25)) {
    const row = owner.createElement('tr');
    appendCell(row, resultRow.index + 1);
    for (const column of exportData.columns) {
      appendCell(row, resultRow.cells[column.index] ?? '');
    }
    body.appendChild(row);
  }
  table.appendChild(body);
  root.appendChild(table);

  if (exportData.rows.length > 25) {
    const note = owner.createElement('p');
    note.className = 'muted';
    note.textContent = 'Showing first 25 rows. Copy actions include all visible rows.';
    root.appendChild(note);
  }

  container.textContent = '';
  container.appendChild(root);
  installResultCopyActions(copyControls, root, url, rootNode, exportData, context);
}

/**
 * @deprecated Inline DOM export banners have been retired in favor of RaccoDeck Quick Actions menu and Command Center workbench.
 * Cleans up any legacy inline launcher element from the target document and returns undefined.
 */
export function mountSearchResultExportLauncher(root: ParentNode = document, _url = location.href): HTMLElement | undefined {
  const owner = ownerDocument(root);
  owner.getElementById(RESULT_EXPORT_LAUNCHER_ID)?.remove();
  return undefined;
}

const entry: FeatureEntry = {
  onPageLoad(context) {
    const target = resolveFeatureContentTarget(
      context,
      context.uiAdapter?.hostDocument ?? document,
      isSupportedSearchResultPath,
    );
    activeContentDocument = target.contentDocument;
    activeContentDocument?.getElementById(RESULT_EXPORT_LAUNCHER_ID)?.remove();
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'search-result-exporter', context });
  },
  onDisable(context) {
    const contextDocument = context.uiAdapter?.contentDocument;
    activeContentDocument?.getElementById(RESULT_EXPORT_LAUNCHER_ID)?.remove();
    if (contextDocument && contextDocument !== activeContentDocument) {
      contextDocument.getElementById(RESULT_EXPORT_LAUNCHER_ID)?.remove();
    }
    activeContentDocument = undefined;
  },
  renderPanel(container, context) {
    const target = resolveFeatureContentTarget(
      context,
      container.ownerDocument,
      isSupportedSearchResultPath,
    );
    renderSearchResultExporterPanel(
      container,
      target.expectedUrl,
      target.contentDocument,
      context,
    );
  },
};

export default entry;
