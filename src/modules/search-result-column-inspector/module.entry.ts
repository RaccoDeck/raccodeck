import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import {
  buildSavedSearchResultInspection,
  serializeSavedSearchColumnsToMarkdown,
  type SavedSearchResultInspection,
} from '../../core/netsuite/search-results';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createRedwoodButton, createRedwoodStatus } from '../../core/ui-kit/redwood-primitives';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

interface PendingInspectorCopy { listeners: Set<() => void>; }
// Inspector-only serialization. A UI deadline/disposal cannot cancel a native
// write, so a replacement panel must retain this Document's reservation.
const pendingInspectorCopies = new WeakMap<Document, PendingInspectorCopy>();

export function buildSearchResultColumnInspection(
  url: string,
  root: ParentNode = document,
): SavedSearchResultInspection {
  return buildSavedSearchResultInspection(url, root);
}

export function renderSearchResultColumnInspectorPanel(
  container: HTMLElement,
  url = location.href,
  contentDocument: Document = document,
  context?: FeatureContext,
): void {
  const inspection = buildSearchResultColumnInspection(url, contentDocument);
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = inspection.resultTableFound
    ? `${inspection.columns.length} ${t('searchResultColumnInspectorDetected', 'result columns detected.')}`
    : t('searchResultColumnInspectorNoTable', 'No saved search result table was detected on this page.');
  root.appendChild(summary);

  const qualification = ownerDocument.createElement('p');
  qualification.className = 'muted';
  qualification.textContent = t(
    'searchResultColumnInspectorPageEvidence',
    'Identifiers and sources are read from the current page. They do not verify NetSuite record-schema field IDs.',
  );
  root.appendChild(qualification);

  const copy = createRedwoodButton(ownerDocument, {
    label: t('searchResultColumnInspectorCopyMarkdown', 'Copy Markdown'), icon: 'copy',
    disabled: inspection.columns.length === 0,
  });
  const status = createRedwoodStatus(ownerDocument);
  status.element.hidden = true;
  root.append(copy, status.element);

  const table = ownerDocument.createElement('table');
  const caption = ownerDocument.createElement('caption');
  caption.textContent = t('searchResultColumnInspectorTableCaption', 'Visible saved search result columns');
  table.appendChild(caption);
  const head = ownerDocument.createElement('thead');
  const header = ownerDocument.createElement('tr');
  for (const label of [
    '#',
    t('searchResultColumnInspectorLabel', 'Label'),
    t('searchResultColumnInspectorRenderedIdentifier', 'Rendered Identifier'),
    t('searchResultColumnInspectorSource', 'Source'),
    t('searchResultColumnInspectorSort', 'Sort'),
    t('searchResultColumnInspectorSummary', 'Summary'),
  ]) {
    const th = ownerDocument.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.appendChild(th);
  }
  head.appendChild(header);
  table.appendChild(head);

  const body = ownerDocument.createElement('tbody');
  for (const column of inspection.columns) {
    const row = ownerDocument.createElement('tr');
    for (const value of [
      String(column.index + 1),
      column.label,
      column.renderedIdentifier ?? column.id ?? '',
      column.identifierSource ?? '',
      column.sort ?? '',
      column.summary ?? '',
    ]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.appendChild(cell);
    }
    body.appendChild(row);
  }
  table.appendChild(body);
  root.appendChild(table);

  container.textContent = '';
  container.appendChild(root);

  const documentRoot = contentDocument.documentElement, targetBody = contentDocument.body;
  let sourceLocation: string | undefined;
  try { sourceLocation = contentDocument.location?.href; } catch { /* The panel session validates domain-relaxed adapter targets. */ }
  const tables = () => Array.from(contentDocument.querySelectorAll('table,[role="grid"]')).slice(0, 200);
  const initialTables = tables();
  const markdown = serializeSavedSearchColumnsToMarkdown(inspection.columns);
  const activity = new AbortController();
  let busy = false, stale = false, session: InspectionPanelSession | undefined;
  let watchedCopy: PendingInspectorCopy | undefined;
  function stopWatching(): void {
    watchedCopy?.listeners.delete(onNativeSettled); watchedCopy = undefined;
  }
  function onNativeSettled(): void {
    stopWatching();
    // Only availability changes: never publish an old attempt's late outcome.
    if (!busy && current()) copy.disabled = !inspection.columns.length || pendingInspectorCopies.has(ownerDocument);
  }
  const watchCopy = (pending: PendingInspectorCopy) => {
    stopWatching(); watchedCopy = pending; pending.listeners.add(onNativeSettled);
    copy.disabled = true;
  };
  const invalidate = () => {
    if (stale) return;
    stale = true; activity.abort(); busy = false; stopWatching();
    copy.disabled = true; copy.setAttribute('aria-busy', 'false');
    if (root.isConnected && !context?.scope?.signal.aborted) {
      status.setText(t('snapshotExportStale', 'Page changed. Reopen this tool before exporting.'));
      status.setTone('warning'); status.element.hidden = false;
    }
  };
  const current = (): boolean => {
    if (stale || activity.signal.aborted || !root.isConnected || context?.scope?.signal.aborted) return false;
    try {
      const liveTables = tables();
      if (!session?.isCurrent() || contentDocument.documentElement !== documentRoot || contentDocument.body !== targetBody
        || (sourceLocation !== undefined && contentDocument.location?.href !== sourceLocation)
        || liveTables.length !== initialTables.length || liveTables.some((node, index) => node !== initialTables[index])
        || serializeSavedSearchColumnsToMarkdown(buildSearchResultColumnInspection(url, contentDocument).columns) !== markdown) {
        invalidate(); return false;
      }
      return true;
    } catch { invalidate(); return false; }
  };
  const initialize = () => {
    if (session || !root.isConnected) return;
    session = createInspectionPanelSession(root, context ?? { url }, 'search-result-column-inspector', invalidate);
    const activeSession = session;
    const stop = () => { activity.abort(); busy = false; stopWatching(); copy.disabled = true; copy.setAttribute('aria-busy', 'false'); };
    activeSession.scope.listen(activeSession.signal, 'abort', stop, { once: true });
    activeSession.scope.add(stop);
    context?.scope?.add(async () => { activeSession.dispose(); await activeSession.scope.dispose(); });
    const observerId = crypto.randomUUID();
    let index = 0;
    for (const doc of new Set([ownerDocument, contentDocument])) {
      activeSession.scope.add(subscribeDomMutations(`search-result-column-inspector:snapshot:${observerId}:${index++}`, () => { current(); }, doc,
        { attributes: true, characterData: true }));
    }
    const pending = pendingInspectorCopies.get(ownerDocument);
    if (pending && current()) {
      watchCopy(pending);
      status.setText(t('snapshotExportFailed', 'Copy failed. Try again.'));
      status.setTone('warning'); status.element.hidden = false;
    }
  };
  copy.addEventListener('click', () => {
    initialize();
    if (busy || !inspection.columns.length || !current()) return;
    const pending = pendingInspectorCopies.get(ownerDocument);
    if (pending) { watchCopy(pending); return; }
    const reservation: PendingInspectorCopy = { listeners: new Set() };
    // Reserve before calling the helper/native API, including sync reentrancy.
    pendingInspectorCopies.set(ownerDocument, reservation); watchCopy(reservation);
    busy = true; copy.disabled = true; copy.setAttribute('aria-busy', 'true');
    status.setText(t('copyInProgress', 'Copying…')); status.setTone('neutral'); status.element.hidden = false;
    // Dispatch directly from the explicit gesture; no focus/selection fallback.
    // No helper timeout/signal: this Promise tracks the real native settlement.
    const nativeWrite = copyTextToClipboard(markdown, ownerDocument, { allowFallback: false });
    const releaseNative = () => {
      if (pendingInspectorCopies.get(ownerDocument) === reservation) pendingInspectorCopies.delete(ownerDocument);
      for (const listener of [...reservation.listeners]) {
        try { listener(); } catch { /* A retired panel cannot retain sibling availability. */ }
      }
      reservation.listeners.clear();
    };
    void nativeWrite.then(releaseNative, releaseNative);
    void (async () => {
      let deadline: number | undefined;
      let rejectInterruption: ((reason: Error) => void) | undefined;
      const interrupted = () => rejectInterruption?.(new Error('Clipboard UI wait ended.'));
      try {
        const interruption = new Promise<never>((_, reject) => {
          rejectInterruption = reject;
          deadline = ownerDocument.defaultView?.setTimeout(interrupted, 5000);
          activity.signal.addEventListener('abort', interrupted, { once: true });
          if (activity.signal.aborted) interrupted();
        });
        await Promise.race([nativeWrite, interruption]);
        if (current()) { status.setText(t('snapshotExportCopied', 'Copied to clipboard.')); status.setTone('success'); }
      } catch {
        if (current()) { status.setText(t('snapshotExportFailed', 'Copy failed. Try again.')); status.setTone('danger'); }
      } finally {
        if (deadline !== undefined) ownerDocument.defaultView?.clearTimeout(deadline);
        activity.signal.removeEventListener('abort', interrupted);
        busy = false;
        if (current()) { copy.disabled = pendingInspectorCopies.has(ownerDocument); copy.setAttribute('aria-busy', 'false'); }
      }
    })();
  });
  // Legacy detached-render callers acquire resources only after mounting/click.
  if (context || root.isConnected) initialize();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'search-result-column-inspector', context });
  },
  renderPanel(container, context) {
    renderSearchResultColumnInspectorPanel(
      container,
      context.url,
      context.uiAdapter?.contentDocument ?? document,
      context,
    );
  },
};

export default entry;
