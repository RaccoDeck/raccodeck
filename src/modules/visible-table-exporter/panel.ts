import type { FeatureContext, FeaturePanelHelpers } from '../../core/feature-contract';
import type { IconName } from '../../core/icons/icon-registry';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { beginExportCopy, getPendingExportCopy, waitForExportCopy, type PendingExportCopy } from '../../core/export/clipboard-write';
import { copyTableToClipboard } from '../../core/export/table-clipboard';
import { downloadBinaryFile, downloadTextFile } from '../../core/export/download';
import { appendGoogleSheetsButton } from '../../core/export/google-sheets-stream';
import { XLSX_MIME_TYPE } from '../../core/export/xlsx';
import {
  serializeTableToCsv, serializeTableToMarkdown, serializeTablesToExcelHtml,
  serializeTablesToXlsx, type DomTableSnapshot,
} from '../../core/netsuite/dom-tables';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { formatNumber, getLocaleSnapshot, initializeLocale, subscribeToLocale, t, translate } from '../../ui/i18n';
import {
  buildSelectedVisibleTableExport, buildVisibleTableExport, buildVisibleTableFilename,
  buildVisibleTablesFilename, serializeVisibleTablesToExcelHtml,
  serializeVisibleTablesToMarkdown, serializeVisibleTablesToXlsx,
  VISIBLE_TABLE_OWNED_SELECTOR, type VisibleTableExport,
} from './visible-table-export';

type PanelState = 'ready' | 'empty' | 'unsupported' | 'partial' | 'truncated' | 'copying' | 'copied'
  | 'copy-error' | 'table-copy-error' | 'download-error' | 'stale-source' | 'stale-target';
interface ActionControl {
  button: HTMLButtonElement;
  label: () => string;
  selectedOnly?: boolean;
}
interface TableView {
  table: DomTableSnapshot;
  checkbox: HTMLInputElement;
  caption: HTMLTableCaptionElement;
  summary: HTMLElement;
  scroll: HTMLElement;
}

let panelSequence = 0;

const panelCss = `${inspectionPanelCss}
  .nsp-visible-tables .nsp-rds-button { background: transparent; border: 1px solid transparent; color: var(--nsp-rds-text-primary); font: var(--nsp-rds-type-control); padding: var(--nsp-rds-space-sm) var(--nsp-rds-space-md); min-height: 36px; white-space: normal; }
  .nsp-visible-tables .nsp-rds-button:hover:not(:disabled) { box-shadow: inset 0 0 0 999px var(--nsp-rds-overlay-hover); }
  .nsp-visible-tables .nsp-rds-button:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: -2px; }
  .nsp-visible-tables__exports, .nsp-visible-tables__tables { display: grid; min-width: 0; gap: var(--nsp-rds-space-md); }
  .nsp-visible-tables__group { display: grid; min-width: 0; gap: var(--nsp-rds-space-xs); }
  .nsp-visible-tables__group h3 { margin: 0; font: var(--nsp-rds-type-body-strong); }
  .nsp-visible-tables__section { display: grid; min-width: 0; gap: var(--nsp-rds-space-sm); padding-block: var(--nsp-rds-space-md); border-top: 1px solid var(--nsp-rds-border-divider); }
  .nsp-visible-tables__selection { display: flex; min-width: 0; gap: var(--nsp-rds-space-sm); align-items: center; font: var(--nsp-rds-type-subsection-title); overflow-wrap: anywhere; }
  .nsp-visible-tables .nsp-visible-tables__selection input[type="checkbox"] { width: auto; min-height: auto; margin: 0; flex: 0 0 auto; }
  .nsp-visible-tables__scroll { max-width: 100%; min-width: 0; overflow-x: auto; }
  .nsp-visible-tables__scroll:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: -2px; }
  .nsp-visible-tables .nsp-visible-tables__preview { width: max-content; min-width: 100%; border-collapse: collapse; font: var(--nsp-rds-type-caption); }
  .nsp-visible-tables__preview caption { text-align: start; padding-block: var(--nsp-rds-space-sm); color: var(--nsp-rds-text-secondary); }
  .nsp-visible-tables .nsp-visible-tables__preview th, .nsp-visible-tables .nsp-visible-tables__preview td { text-align: start; vertical-align: top; border: 0; border-bottom: 1px solid var(--nsp-rds-border-divider); padding: var(--nsp-rds-space-sm); max-width: 28rem; overflow-wrap: anywhere; white-space: normal; }
  .nsp-visible-tables .nsp-visible-tables__preview th { background: var(--nsp-rds-surface-subtle); font-weight: 600; }
`;

/** One bounded visible snapshot, explicit exports, and no native field writes. */
export function renderVisibleTableExporterPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('section');
  root.className = 'nsp-rds-scope nsp-inspection-panel nsp-visible-tables';
  root.dataset.testid = 'visible-table-panel';
  root.setAttribute('data-nsp-injected', 'visible-table-exporter');
  const style = doc.createElement('style'); style.textContent = panelCss;
  const note = doc.createElement('p'); note.className = 'nsp-inspection-panel__muted';
  const toolbar = doc.createElement('div'); toolbar.className = 'nsp-inspection-panel__toolbar';
  const refresh = createRedwoodButton(doc, { label: '', icon: 'refresh', variant: 'ghost' });
  refresh.dataset.testid = 'visible-table-refresh';
  const summary = doc.createElement('p'); summary.className = 'nsp-inspection-panel__meta';
  summary.dataset.testid = 'visible-table-summary';
  toolbar.append(refresh, summary);
  const status = createRedwoodStatus(doc, '', 'neutral');
  status.element.dataset.testid = 'visible-table-status';
  const exports = doc.createElement('div'); exports.className = 'nsp-visible-tables__exports';
  const tableList = doc.createElement('div'); tableList.className = 'nsp-visible-tables__tables';
  root.append(style, note, toolbar, status.element, exports, tableList);

  let session: InspectionPanelSession | undefined;
  let snapshot: VisibleTableExport | undefined;
  let snapshotKey = '';
  let pageTitle = '';
  let generation = 0;
  let state: PanelState = 'ready';
  let sourceStale = false;
  let targetStale = false;
  let busy = false;
  let snapshotScope = new LifecycleScope();
  let activity = new AbortController();
  const selected = new Set<number>();
  const globalActions: ActionControl[] = [];
  const tableActions: ActionControl[] = [];
  const sheetsButtons: HTMLButtonElement[] = [];
  const tableViews: TableView[] = [];
  const groupLabels: { element: HTMLElement; label: () => string }[] = [];

  const readyState = (): PanelState => !snapshot || snapshot.pageKind === 'unsupported' ? 'unsupported'
    : snapshot.unsupportedTableCount > 0 ? 'partial' : snapshot.truncated ? 'truncated' : snapshot.exportable ? 'ready' : 'empty';
  const partialText = (): string => translate('visibleTablesUnrecognized', { params: { count: formatNumber(snapshot?.unsupportedTableCount ?? 0) } });
  const stateMessage = (): string => {
    switch (state) {
      case 'stale-target': return t('visibleTablesTargetChanged', 'The page changed. Reopen this tool on the current page.');
      case 'stale-source': return t('visibleTablesSourceChanged', 'Visible tables changed. Refresh the capture before copying or downloading.');
      case 'unsupported': return t('visibleTablesUnsupported', 'Table export is unavailable on this page or document structure.');
      case 'empty': return t('visibleTablesEmpty', 'No exportable visible native table was recognized on this page. Hidden or unloaded data is not included.');
      case 'partial': return partialText();
      case 'truncated': return t('visibleTablesTruncated', 'Partial capture: safety limits were reached. Exports contain only the captured data, not all NetSuite records.');
      case 'copying': return t('visibleTablesCopying', 'Copying…');
      case 'copied': return t('visibleTablesCopied', 'Copied to the clipboard.');
      case 'copy-error': return t('visibleTablesCopyError', 'Copy failed or timed out. Check clipboard access and try again.');
      case 'table-copy-error': return t('snapshotCopyTableFailed', 'Table copy failed or is unavailable. Use Copy CSV for text only.');
      case 'download-error': return t('visibleTablesDownloadError', 'The download could not be prepared. Try again.');
      default: return t('visibleTablesReady', 'Visible tables captured. Exports use this snapshot until you refresh it.');
    }
  };
  const statusText = (): string => stateMessage() + (snapshot?.unsupportedTableCount && state !== 'partial' ? ' ' + partialText() : '') + (snapshot?.truncated && state !== 'truncated'
    ? ' ' + t('visibleTablesTruncated', 'Partial capture: safety limits were reached. Exports contain only the captured data, not all NetSuite records.') : '');
  const publishStatus = (): void => helpers?.setStatus({ text: statusText(),
    tone: state === 'copy-error' || state === 'table-copy-error' || state === 'download-error' ? 'error'
      : state.startsWith('stale') || snapshot?.truncated || snapshot?.unsupportedTableCount || state === 'unsupported' ? 'warning'
        : state === 'copied' ? 'success' : 'neutral' });
  const setBusy = (value: boolean): void => { busy = value; helpers?.setBusy(value); };
  let watchedCopy: PendingExportCopy | undefined;
  const stopWatchingCopy = () => { watchedCopy?.listeners.delete(copySettled); watchedCopy = undefined; };
  const copySettled = () => {
    stopWatchingCopy();
    if (session?.isCurrent()) renderLocale(); // Never report late success or replay a copy.
  };
  const watchCopy = () => {
    const pending = getPendingExportCopy(doc);
    if (pending === watchedCopy) return;
    stopWatchingCopy(); watchedCopy = pending; pending?.listeners.add(copySettled);
  };
  const renderLocale = (): void => {
    if (session?.scope.signal.aborted) return;
    watchCopy();
    root.lang = getLocaleSnapshot().language;
    root.dataset.state = state;
    note.textContent = t('visibleTablesNote', 'Captures only the visible tables on this page. No other pages are fetched and NetSuite is unchanged. Review account data before sharing; Google Sheets requires manual paste.');
    setRedwoodButtonLabel(refresh, t('visibleTablesRefresh', 'Refresh visible tables'));
    refresh.disabled = targetStale || snapshot?.pageKind === 'unsupported';
    summary.textContent = snapshot ? translate('visibleTablesSummary', { params: {
      tables: `${formatNumber(snapshot.capturedTableCount)}/${formatNumber(snapshot.totalRelevantTableCount)}`,
      rows: `${formatNumber(snapshot.capturedRowCount)}/${formatNumber(snapshot.totalRelevantRowCount)}`,
      columns: `${formatNumber(snapshot.capturedColumnCount)}/${formatNumber(snapshot.totalRelevantColumnCount)}`, selected: formatNumber(selected.size),
    } }) : '';
    const disabled = busy || Boolean(getPendingExportCopy(doc)) || sourceStale || targetStale || !snapshot?.exportable;
    for (const action of [...globalActions, ...tableActions]) {
      setRedwoodButtonLabel(action.button, action.label());
      action.button.disabled = disabled || Boolean(action.selectedOnly && selected.size === 0);
    }
    for (const button of sheetsButtons) button.disabled = disabled;
    selectAll.disabled = disabled;
    clearSelection.disabled = disabled;
    setRedwoodButtonLabel(selectAll, t('visibleTablesSelectAll', 'Select all tables'));
    setRedwoodButtonLabel(clearSelection, t('visibleTablesClearSelection', 'Clear selection'));
    for (const { element, label } of groupLabels) element.textContent = label();
    for (const view of tableViews) {
      view.checkbox.disabled = disabled;
      view.checkbox.setAttribute('aria-label', translate('visibleTablesIncludeTable', { params: { caption: view.table.caption } }));
      view.summary.textContent = translate('visibleTablesTableSummary', { params: {
        rows: formatNumber(view.table.rows.length), columns: formatNumber(view.table.headers.length),
      } });
      view.caption.textContent = translate('visibleTablesPreview', { params: {
        caption: view.table.caption, shown: formatNumber(Math.min(10, view.table.rows.length)), rows: formatNumber(view.table.rows.length),
      } });
      view.scroll.setAttribute('aria-label', t('visibleTablesPreviewScroll', 'Table preview; scroll horizontally to see more columns'));
    }
    status.setTone(state === 'copy-error' || state === 'table-copy-error' || state === 'download-error' ? 'danger'
      : state.startsWith('stale') || snapshot?.truncated || snapshot?.unsupportedTableCount || state === 'unsupported' ? 'warning' : 'neutral');
    status.setText(statusText(), { busy });
  };
  const invalidateSource = (): false => {
    if (sourceStale || targetStale) return false;
    sourceStale = true;
    state = 'stale-source';
    activity.abort();
    setBusy(false); renderLocale(); publishStatus();
    return false;
  };
  const snapshotMatches = (): boolean => {
    if (!session || !snapshot) return false;
    try {
      const current = buildVisibleTableExport(session.target.contentDocument, session.target.expectedUrl);
      return JSON.stringify(current) === snapshotKey;
    } catch { return false; }
  };
  const sourceIsCurrent = (expectedGeneration = generation): boolean => {
    if (expectedGeneration !== generation || sourceStale || targetStale || activity.signal.aborted
      || !session?.isCurrent() || !snapshot?.exportable) return false;
    return snapshotMatches() || invalidateSource();
  };
  const runClipboard = async (write: () => Promise<void>, expectedGeneration = generation, rich = false): Promise<void> => {
    if (busy || !sourceIsCurrent(expectedGeneration)) return;
    if (getPendingExportCopy(doc)) { renderLocale(); return; }
    const signal = activity.signal;
    setBusy(true); state = 'copying'; renderLocale(); publishStatus();
    try {
      const pending = beginExportCopy(doc, write);
      if (!pending) return;
      watchCopy();
      await waitForExportCopy(pending.completion, doc, signal);
      if (!sourceIsCurrent(expectedGeneration)) return;
      state = 'copied'; publishStatus();
    } catch {
      if (!sourceIsCurrent(expectedGeneration)) return;
      state = rich ? 'table-copy-error' : 'copy-error'; publishStatus();
    } finally {
      // A superseded copy must never release the new snapshot's clipboard lock.
      if (expectedGeneration === generation && session?.isCurrent() && !signal.aborted) {
        setBusy(false); renderLocale();
      }
    }
  };
  const runCopy = (getText: () => string, expectedGeneration = generation) => runClipboard(
    () => copyTextToClipboard(getText(), doc, { allowFallback: false }), expectedGeneration);
  const runDownload = (download: () => void, expectedGeneration = generation): void => {
    if (busy || !sourceIsCurrent(expectedGeneration)) return;
    try { download(); }
    catch { if (sourceIsCurrent(expectedGeneration)) { state = 'download-error'; renderLocale(); publishStatus(); } }
  };
  const addAction = (parent: HTMLElement, id: string, label: () => string, icon: IconName,
    action: () => void, controls: ActionControl[], owner: LifecycleScope, selectedOnly = false): HTMLButtonElement => {
    const button = createRedwoodButton(doc, { label: '', icon, variant: 'ghost' });
    button.dataset.testid = `visible-table-${id}`;
    controls.push({ button, label, selectedOnly });
    owner.listen(button, 'click', () => {
      if (!button.disabled && button.isConnected && !owner.signal.aborted) action();
    });
    owner.add(() => { button.disabled = true; });
    parent.append(button);
    return button;
  };
  const selectAll = createRedwoodButton(doc, { label: '', icon: 'check', variant: 'ghost' });
  selectAll.dataset.testid = 'visible-table-select-all';
  const clearSelection = createRedwoodButton(doc, { label: '', icon: 'close', variant: 'ghost' });
  clearSelection.dataset.testid = 'visible-table-clear-selection';

  // The session must see the real mounted root, including its shadow/iframe chain.
  container.replaceChildren(root);
  session = createInspectionPanelSession(root, context, 'visible-table-exporter', () => {
    targetStale = true;
    state = snapshot?.pageKind === 'unsupported' ? 'unsupported' : 'stale-target';
    activity.abort(); setBusy(false); renderLocale(); publishStatus();
  });
  const lifetime = session.scope;
  lifetime.listen(session.signal, 'abort', () => { activity.abort(); setBusy(false); });
  lifetime.add(() => { activity.abort(); stopWatchingCopy(); void snapshotScope.dispose(); });

  const allGroup = doc.createElement('section'); allGroup.className = 'nsp-visible-tables__group';
  const allTitle = doc.createElement('h3');
  const allToolbar = doc.createElement('div'); allToolbar.className = 'nsp-inspection-panel__toolbar';
  allGroup.append(allTitle, allToolbar);
  const selectedGroup = doc.createElement('section'); selectedGroup.className = 'nsp-visible-tables__group';
  const selectedTitle = doc.createElement('h3');
  const selectedToolbar = doc.createElement('div'); selectedToolbar.className = 'nsp-inspection-panel__toolbar';
  selectedToolbar.append(selectAll, clearSelection);
  selectedGroup.append(selectedTitle, selectedToolbar);
  exports.append(allGroup, selectedGroup);
  groupLabels.push({ element: allTitle, label: () => t('visibleTablesAllActions', 'All captured tables') },
    { element: selectedTitle, label: () => t('visibleTablesSelectedActions', 'Selected tables') });

  for (const scope of ['all', 'selected'] as const) {
    const target = scope === 'all' ? allToolbar : selectedToolbar;
    const report = () => scope === 'all' ? snapshot! : buildSelectedVisibleTableExport(snapshot!, selected);
    for (const format of ['json', 'markdown'] as const) {
      addAction(target, `copy-${scope}-${format}`, () => translate(scope === 'all' ? 'visibleTablesCopyAll' : 'visibleTablesCopySelected',
        { params: { format: format === 'json' ? 'JSON' : 'Markdown' } }), 'copy',
      () => { void runCopy(() => format === 'json' ? JSON.stringify(report(), null, 2) : serializeVisibleTablesToMarkdown(report())); }, globalActions, lifetime, scope === 'selected');
    }
    for (const format of ['xlsx', 'xls'] as const) {
      addAction(target, `download-${scope}-${format}`, () => translate(scope === 'all' ? 'visibleTablesDownloadAll' : 'visibleTablesDownloadSelected',
        { params: { format: `.${format}` } }), 'file-excel', () => runDownload(() => {
        const data = report();
        const filename = buildVisibleTablesFilename(data, format, pageTitle, scope === 'all' ? 'tables' : 'selected-tables');
        // Export metadata is technical, deterministic, and independent of UI locale.
        const exportScope = scope === 'all' ? 'All visible tables' : 'Selected visible tables';
        if (format === 'xlsx') downloadBinaryFile(filename, serializeVisibleTablesToXlsx(data, exportScope), XLSX_MIME_TYPE, doc);
        else downloadTextFile(filename, serializeVisibleTablesToExcelHtml(data, exportScope), 'application/vnd.ms-excel;charset=utf-8', doc);
      }), globalActions, lifetime, scope === 'selected');
    }
  }

  const updateSelection = (): void => {
    if (state === 'copied' || state === 'copy-error' || state === 'table-copy-error') state = readyState();
    renderLocale(); publishStatus();
  };
  for (const [button, all] of [[selectAll, true], [clearSelection, false]] as const) {
    lifetime.listen(button, 'click', () => {
      if (button.disabled || busy || !sourceIsCurrent()) return;
      selected.clear();
      if (all) snapshot!.tables.forEach((_, index) => selected.add(index));
      tableViews.forEach((view, index) => { view.checkbox.checked = selected.has(index); });
      updateSelection();
    });
  }

  const renderTables = (): void => {
    tableList.replaceChildren(); tableActions.length = 0; sheetsButtons.length = 0; tableViews.length = 0;
    const expectedGeneration = generation;
    const scope = snapshotScope;
    const signal = activity.signal;
    for (const [index, table] of snapshot!.tables.entries()) {
      const section = doc.createElement('section'); section.className = 'nsp-visible-tables__section';
      // Mutation records can arrive after Refresh detached an old section.
      // Keep its ownership explicit even without the panel root as an ancestor.
      section.setAttribute('data-nsp-injected', 'visible-table-exporter');
      const label = doc.createElement('label'); label.className = 'nsp-visible-tables__selection';
      const checkbox = doc.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = selected.has(index);
      checkbox.dataset.testid = 'visible-table-checkbox'; checkbox.dataset.nspVisibleTableIndex = String(index);
      const title = doc.createElement('span'); title.textContent = table.caption;
      label.append(checkbox, title);
      const meta = doc.createElement('p'); meta.className = 'nsp-inspection-panel__meta';
      const actions = doc.createElement('div'); actions.className = 'nsp-inspection-panel__toolbar';
      section.append(label, meta, actions);
      tableList.append(section);
      scope.listen(checkbox, 'change', () => {
        if (checkbox.disabled || busy || !checkbox.isConnected || scope.signal.aborted || !sourceIsCurrent(expectedGeneration)) return;
        if (checkbox.checked) selected.add(index); else selected.delete(index);
        updateSelection();
      });
      scope.add(() => { checkbox.disabled = true; });
      for (const format of ['csv', 'markdown', 'json'] as const) {
        const button = addAction(actions, `copy-${format}`, () => translate('visibleTablesCopyFormat', { params: {
          format: format === 'markdown' ? 'Markdown' : format.toUpperCase(),
        } }), format === 'csv' ? 'file-csv' : 'copy', () => { void runCopy(() => format === 'csv'
          ? serializeTableToCsv(table) : format === 'markdown' ? serializeTableToMarkdown(table) : JSON.stringify(table, null, 2), expectedGeneration); }, tableActions, scope);
        button.dataset.tableIndex = String(index);
      }
      const copyTable = addAction(actions, 'copy-table', () => t('snapshotCopyTable', 'Copy table'), 'copy',
        () => { void runClipboard(() => copyTableToClipboard(table, doc), expectedGeneration, true); }, tableActions, scope);
      copyTable.dataset.tableIndex = String(index);
      for (const format of ['xlsx', 'xls'] as const) {
        const button = addAction(actions, `download-${format}`, () => translate('visibleTablesDownloadFormat', { params: { format: `.${format}` } }), 'file-excel',
          () => runDownload(() => {
            const filename = buildVisibleTableFilename(table, format);
            if (format === 'xlsx') downloadBinaryFile(filename, serializeTablesToXlsx([table], table.caption), XLSX_MIME_TYPE, doc);
            else downloadTextFile(filename, serializeTablesToExcelHtml([table], table.caption), 'application/vnd.ms-excel;charset=utf-8', doc);
          }, expectedGeneration), tableActions, scope);
        button.dataset.tableIndex = String(index);
      }
      const sheets = appendGoogleSheetsButton(actions, () => ({ headers: table.headers, rows: table.rows }), false, undefined, {
        scope, signal, isCurrent: () => sourceIsCurrent(expectedGeneration),
        busy: {
          isBusy: () => busy,
          setBusy: (value) => {
            if (expectedGeneration !== generation || signal.aborted || !session?.isCurrent()) return;
            setBusy(value); state = value ? 'copying' : readyState(); renderLocale(); publishStatus();
          },
        },
      });
      sheets.dataset.testid = 'visible-table-sheets'; sheets.dataset.tableIndex = String(index); sheetsButtons.push(sheets);
      const scroll = doc.createElement('div'); scroll.className = 'nsp-visible-tables__scroll'; scroll.tabIndex = 0;
      scroll.dataset.testid = 'visible-table-preview-scroll'; scroll.dataset.tableIndex = String(index);
      const preview = doc.createElement('table'); preview.className = 'nsp-visible-tables__preview';
      preview.dataset.testid = 'visible-table-preview'; preview.dataset.tableIndex = String(index);
      const caption = preview.createCaption();
      const header = preview.createTHead().insertRow();
      table.headers.forEach((value) => { const th = doc.createElement('th'); th.scope = 'col'; th.textContent = value; header.append(th); });
      const body = preview.createTBody();
      for (const row of table.rows.slice(0, 10)) {
        const tr = body.insertRow();
        for (const value of row) { const td = tr.insertCell(); td.textContent = value; }
      }
      scroll.append(preview); section.append(scroll);
      tableViews.push({ table, checkbox, caption, summary: meta, scroll });
    }
  };
  const capture = (initialSnapshot?: VisibleTableExport): void => {
    if (!session?.isCurrent() || targetStale) return;
    generation += 1;
    activity.abort(); void snapshotScope.dispose();
    activity = new AbortController(); snapshotScope = new LifecycleScope();
    setBusy(false); sourceStale = false;
    snapshot = initialSnapshot ?? buildVisibleTableExport(session.target.contentDocument, session.target.expectedUrl);
    snapshotKey = JSON.stringify(snapshot);
    pageTitle = session.target.contentDocument.title;
    selected.clear(); snapshot.tables.forEach((_, index) => selected.add(index));
    state = readyState(); renderTables(); renderLocale(); publishStatus();
  };
  lifetime.listen(refresh, 'click', () => { if (!refresh.disabled && refresh.isConnected) capture(); });

  const nativeElement = (node: Node): Element | null => node.nodeType === 1 ? node as Element : node.parentElement;
  const owned = (node: Node): boolean => Boolean(nativeElement(node)?.closest(VISIBLE_TABLE_OWNED_SELECTOR));
  const hasNativeTable = (element: Element): boolean => !owned(element) && (element.matches('table')
    || [...element.querySelectorAll('table')].some((table) => !owned(table)));
  const relevantMutation = (record: MutationRecord): boolean => {
    if (owned(record.target)) return false;
    const changed = [...record.addedNodes, ...record.removedNodes];
    // Adding our button within a native cell must not invalidate its snapshot.
    if (record.type === 'childList' && changed.length > 0 && changed.every(owned)) return false;
    const element = nativeElement(record.target);
    if (element?.closest('table')) return true;
    if (element?.closest('style') || element?.matches('link[rel="stylesheet"]')) return true;
    if (record.type === 'attributes' && element && hasNativeTable(element)) return true;
    return changed.some((node) => {
      const child = nativeElement(node);
      return child && !owned(node) && (hasNativeTable(child) || child.matches('style, link[rel="stylesheet"]'));
    });
  };
  lifetime.add(subscribeDomMutations(`visible-table-exporter:sources:${++panelSequence}`, (records) => {
    // One bounded comparison per delivered batch, not per mutation. Cosmetic
    // native hover classes must not mark an unchanged data snapshot as stale.
    if (!sourceStale && !targetStale && snapshot?.pageKind !== 'unsupported' && session?.isCurrent()
      && records.some(relevantMutation) && !snapshotMatches()) invalidateSource();
  }, session.target.contentDocument, {
    characterData: true, attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'id', 'data-label', 'data-nsps-label', 'colspan', 'rowspan', 'href'],
  }));
  lifetime.add(subscribeToLocale(() => { renderLocale(); if (session?.isCurrent()) publishStatus(); }));

  // Distinguish an unsupported route from a once-valid target becoming stale.
  snapshot = buildVisibleTableExport(session.target.contentDocument, session.target.expectedUrl);
  if (snapshot.pageKind === 'unsupported') { state = 'unsupported'; renderLocale(); publishStatus(); }
  else capture(snapshot);
  void initializeLocale().then(() => { if (!lifetime.signal.aborted) renderLocale(); }).catch(() => undefined);
}
