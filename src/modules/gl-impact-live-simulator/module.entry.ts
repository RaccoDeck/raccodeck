import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { subscribeToLocale, t } from '../../ui/i18n';
import { formatObservedGlAmount, serializeObservedGlRow } from '../../core/utils/observed-gl-amount';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { createSemanticBadge } from '../../core/ui-kit/semantic-badge';
import {
  detectTransactionType,
  extractHeaderDetails,
  extractSublistRows,
  simulateGlImpact,
  type LiveGlSimulationResult,
} from './live-gl-engine';

const STYLE_ID = 'nsp-gl-live-sim-styles';

function ensureSimulatorStyles(panel: HTMLElement): void {
  const doc = panel.ownerDocument;
  panel.classList.add('nsp-rds-scope', 'nsp-gl-sim-scope');
  // Keep both selectors and the optional standalone palette in this owner.
  // Existing Workbench tokens remain inherited; its host is never rewritten.
  const tokens = redwoodTokenCss
    .replace(/:host-context\(([^)]+)\)/g, '$1 .nsp-gl-sim-scope')
    .replace(/:host\(([^)]+)\)/g, '.nsp-gl-sim-scope$1')
    .replace(/:host\b/g, '.nsp-gl-sim-scope')
    .replace(/\.nsp-rds-scope/g, '.nsp-gl-sim-scope');
  const tree = panel.getRootNode();
  const parent = panel.parentElement ?? (tree.nodeType === 11 && 'host' in tree ? (tree as ShadowRoot).host : null);
  if (parent && doc.defaultView?.getComputedStyle(parent).getPropertyValue('--nsp-rds-text-primary').trim()) {
    panel.dataset.theme = 'inherit';
  }
  const style = doc.createElement('style');
  style.dataset.nspGlStyle = STYLE_ID;
  style.textContent = `${tokens}
    .nsp-gl-sim-panel {
      display: flex;
      flex-direction: column;
      gap: 14px;
      font-family: var(--nsp-rds-font-primary, Arial, sans-serif);
      font-size: 13px;
      min-width: 0;
      max-width: 100%;
      color: var(--nsp-rds-text-primary, #1e293b);
    }
    .nsp-gl-sim-header-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--nsp-rds-border-divider);
    }
    .nsp-gl-sim-title-wrap {
      display: flex;
      min-width: 0;
      overflow-wrap: anywhere;
      flex-direction: column;
      gap: 2px;
    }
    .nsp-gl-sim-title {
      font-size: 15px;
      font-weight: 700;
      display: flex;
      align-items: center;
      gap: 8px;
      color: var(--nsp-rds-text-primary, #0f172a);
    }
    .nsp-gl-sim-subtitle {
      font-size: 12px;
      color: var(--nsp-rds-text-secondary, #64748b);
    }
    .nsp-gl-sim-actions {
      display: flex;
      flex-wrap: wrap;
      min-width: 0;
      max-width: 100%;
      align-items: center;
      gap: 6px;
    }
    .nsp-gl-sim-action-btn {
      display: inline-flex;
      min-width: 0;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
      flex-wrap: wrap;
      box-sizing: border-box;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      border-radius: 4px;
      border: 1px solid var(--nsp-rds-border-divider, #cbd5e1);
      background: var(--nsp-rds-button-secondary-surface, #ffffff);
      color: var(--nsp-rds-button-secondary-text, #334155);
      transition: background 0.15s, border-color 0.15s;
    }
    .nsp-gl-sim-action-btn:hover {
      background: var(--nsp-rds-surface-subtle, #f8fafc);
      border-color: var(--nsp-rds-border-enabled);
    }
    .nsp-gl-sim-notice {
      padding: 10px 14px;
      background: var(--nsp-rds-surface-subtle, #f8fafc);
      border: 1px solid var(--nsp-rds-border-divider, #cbd5e1);
      border-radius: 6px;
      font-size: 12px;
      color: var(--nsp-rds-text-secondary, #475569);
      line-height: 1.4;
    }
    .nsp-gl-sim-balance-banner {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
    }
    .nsp-gl-sim-banner-balanced {
      background: var(--nsp-rds-surface-subtle, #f8fafc);
      border: 1px solid var(--nsp-rds-border-divider, #cbd5e1);
      color: var(--nsp-rds-text-secondary, #475569);
    }
    .nsp-gl-sim-banner-imbalanced {
      background: var(--nsp-rds-surface-danger);
      border: 1px solid var(--nsp-rds-border-danger);
      color: var(--nsp-rds-text-danger);
    }
    .nsp-gl-sim-banner-incomplete { background: var(--nsp-rds-surface-warning); border: 1px solid var(--nsp-rds-border-warning); color: var(--nsp-rds-text-warning); }
    .nsp-gl-sim-content {
      display: flex;
      flex-direction: column;
      gap: 14px;
      min-width: 0;
      max-width: 100%;
    }
    .nsp-gl-sim-notice, .nsp-gl-sim-balance-banner, .nsp-gl-sim-balance-banner > div {
      min-width: 0;
      max-width: 100%;
      overflow-wrap: anywhere;
      box-sizing: border-box;
    }
    .nsp-gl-sim-table-wrap {
      border: 1px solid var(--nsp-rds-border-divider);
      border-radius: 6px;
      min-width: 0;
      max-width: 100%;
      overflow: auto;
    }
    .nsp-gl-sim-table {
      width: 100%;
      min-width: 420px;
      border-collapse: collapse;
      font-size: 12px;
    }
    .nsp-gl-sim-table th {
      background: var(--nsp-rds-surface-muted, #f1f5f9);
      padding: 8px 10px;
      text-align: left;
      font-weight: 600;
      border-bottom: 1px solid var(--nsp-rds-border-divider);
      color: var(--nsp-rds-text-primary, #334155);
    }
    .nsp-gl-sim-table td {
      padding: 8px 10px;
      border-bottom: 1px solid var(--nsp-rds-border-divider);
      color: var(--nsp-rds-text-primary, #1e293b);
    }
    .nsp-gl-sim-table tfoot td {
      background: var(--nsp-rds-surface-subtle, #f8fafc);
      font-weight: 700;
      border-top: 2px solid var(--nsp-rds-border-divider);
    }
    `;
  panel.prepend(style);
}

export function computeLiveSimulation(doc: Document, pageUrl = doc.location?.href || location.href): LiveGlSimulationResult {
  const parsed = new URL(pageUrl);
  const type = detectTransactionType(parsed.pathname, parsed.search);
  const header = extractHeaderDetails(doc);
  const rawLines = extractSublistRows(doc);
  return simulateGlImpact(type, header, rawLines);
}

export function renderSimulationContent(
  container: HTMLElement,
  data: LiveGlSimulationResult,
  doc: Document = container.ownerDocument,
): void {
  const unknown = t('observedValueUnknown', 'Unknown');
  const amount = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? formatObservedGlAmount(value) : unknown;
  const subtitle = container.querySelector('.nsp-gl-sim-subtitle');
  if (subtitle) {
    subtitle.textContent = `${data.transactionTitle} • ${data.entity} (${t('glDetectedSourceLines', 'Detected source lines')}: ${data.detectedLinesCount})`;
  }

  const content = container.querySelector('.nsp-gl-sim-content') ?? container;
  content.replaceChildren();

  // Notice disclaimer
  const notice = doc.createElement('div');
  notice.className = 'nsp-gl-sim-notice';
  notice.textContent = data.notice + (data.isBalanced === null ? ' ' + t('glSimulationIncomplete', 'Incomplete simulation: amounts, tax or account allocations are unavailable or contradictory.') : '');
  content.appendChild(notice);
  appendGlSimulationProvenance(content, doc, data.provenance);

  // Balance banner
  const banner = doc.createElement('div');
  banner.className = `nsp-gl-sim-balance-banner ${data.isBalanced === null ? 'nsp-gl-sim-banner-incomplete' : data.isBalanced ? 'nsp-gl-sim-banner-balanced' : 'nsp-gl-sim-banner-imbalanced'}`;
  const bannerLeft = doc.createElement('div');
  bannerLeft.style.cssText = 'display: flex; align-items: center; gap: 8px;';
  bannerLeft.append(
    createSvgIcon(doc, data.isBalanced === true ? 'activity' : 'warning', { size: 16 }),
    doc.createTextNode(
      data.isBalanced === null
        ? t('glSimulationBalanceUnknown', 'Balance unknown: simulation incomplete')
        : data.isBalanced
          ? t('glSimulationEstimatedBalance', 'Estimated balance (Debit = Credit)')
          : `${t('glLiveSimImbalanced', 'Variance detected')}: ${amount(data.variance)}`,
    ),
  );
  const bannerRight = doc.createElement('div');
  bannerRight.textContent = `${t('glLiveSimDebit', 'Debit')}: ${amount(data.totalDebit)} | ${t('glLiveSimCredit', 'Credit')}: ${amount(data.totalCredit)}`;
  banner.append(bannerLeft, bannerRight);
  content.appendChild(banner);

  if (data.lines.length === 0) {
    const emptyState = doc.createElement('div');
    emptyState.style.cssText = 'padding: 30px; text-align: center; color: var(--nsp-rds-text-secondary,#64748b); font-size: 13px;';
    emptyState.textContent = t('glNoSimulationRows', 'No simulation rows are available from this capture.');
    content.appendChild(emptyState);
    return;
  }

  // Table
  const tableWrap = doc.createElement('div');
  tableWrap.className = 'nsp-gl-sim-table-wrap';

  const table = doc.createElement('table');
  table.className = 'nsp-gl-sim-table';
  table.setAttribute('data-testid', 'gl-live-sim-table');
  const caption = doc.createElement('caption');
  caption.textContent = t('glSimulationTableCaption', 'Estimated GL simulation rows');

  const thead = doc.createElement('thead');
  const headerTr = doc.createElement('tr');
  const cols = [
    { label: t('glLiveSimAccount', 'Account'), align: 'left' },
    { label: t('glLiveSimDebit', 'Debit'), align: 'right' },
    { label: t('glLiveSimCredit', 'Credit'), align: 'right' },
    { label: t('glLiveSimEntity', 'Entity / Segment'), align: 'left' },
    { label: t('glLiveSimMemo', 'Memo'), align: 'left' },
  ];
  cols.forEach((col) => {
    const th = doc.createElement('th');
    th.scope = 'col';
    th.textContent = col.label;
    th.style.textAlign = col.align;
    headerTr.appendChild(th);
  });
  thead.appendChild(headerTr);

  const tbody = doc.createElement('tbody');
  data.lines.forEach((line) => {
    const tr = doc.createElement('tr');

    const tdAccount = doc.createElement('td');
    tdAccount.textContent = line.account || unknown;
    tdAccount.style.fontWeight = '500';

    const tdDebit = doc.createElement('td');
    tdDebit.textContent = amount(line.debit);
    tdDebit.style.textAlign = 'right';
    if (line.debit !== undefined && line.debit > 0) tdDebit.style.color = 'var(--nsp-rds-text-success,#436b1d)';

    const tdCredit = doc.createElement('td');
    tdCredit.textContent = amount(line.credit);
    tdCredit.style.textAlign = 'right';
    if (line.credit !== undefined && line.credit > 0) tdCredit.style.color = 'var(--nsp-rds-text-info,#00688c)';

    const tdEntity = doc.createElement('td');
    const segs = [line.department, line.classification, line.location].filter(Boolean).join(' / ');
    tdEntity.textContent = segs ? `${line.entity} (${segs})` : line.entity;
    tdEntity.style.color = 'var(--nsp-rds-text-secondary,#64748b)';
    tdEntity.style.fontSize = '11px';

    const tdMemo = doc.createElement('td');
    tdMemo.textContent = line.memo || '-';
    tdMemo.style.color = 'var(--nsp-rds-text-secondary,#64748b)';

    tr.append(tdAccount, tdDebit, tdCredit, tdEntity, tdMemo);
    tbody.appendChild(tr);
  });

  const tfoot = doc.createElement('tfoot');
  const footTr = doc.createElement('tr');
  const footTotalLabel = doc.createElement('td');
  footTotalLabel.textContent = t('glLiveSimTotal', 'Total:');
  const footTotalDebit = doc.createElement('td');
  footTotalDebit.textContent = amount(data.totalDebit);
  footTotalDebit.style.textAlign = 'right';
  footTotalDebit.style.color = 'var(--nsp-rds-text-success,#436b1d)';
  const footTotalCredit = doc.createElement('td');
  footTotalCredit.textContent = amount(data.totalCredit);
  footTotalCredit.style.textAlign = 'right';
  footTotalCredit.style.color = 'var(--nsp-rds-text-info,#00688c)';
  const footEmpty1 = doc.createElement('td');
  const footEmpty2 = doc.createElement('td');
  footTr.append(footTotalLabel, footTotalDebit, footTotalCredit, footEmpty1, footEmpty2);
  tfoot.appendChild(footTr);

  table.append(caption, thead, tbody, tfoot);
  tableWrap.appendChild(table);
  content.appendChild(tableWrap);
}

/** Displays supplied local observation metadata, never an accounting verification. */
function appendGlSimulationProvenance(content: Element, doc: Document, provenance?: ResultProvenance): void {
  const unknown = t('observedValueUnknown', 'Unknown');
  const metadata = doc.createElement('dl');
  metadata.className = 'nsp-gl-sim-provenance';
  metadata.setAttribute('data-testid', 'gl-result-provenance');
  metadata.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 16px;margin:0;font-size:12px;color:var(--nsp-rds-text-secondary, #475569);overflow-wrap:anywhere;';
  const appendValue = (label: string, value: Node) => {
    const group = doc.createElement('div');
    group.style.minWidth = '0';
    const term = doc.createElement('dt');
    term.textContent = label;
    const description = doc.createElement('dd');
    description.style.margin = '2px 0 0';
    description.append(value);
    group.append(term, description);
    metadata.append(group);
  };
  appendValue(t('glResultSource', 'Source'), doc.createTextNode(typeof provenance?.source === 'string' && provenance.source.trim() ? provenance.source : unknown));
  const asOf = provenance?.asOf;
  const parsed = typeof asOf === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(asOf) ? new Date(asOf) : undefined;
  const valid = parsed && Number.isFinite(parsed.getTime()) && parsed.toISOString().replace('.000Z', 'Z') === asOf?.replace('.000Z', 'Z');
  if (valid && asOf) {
    const time = doc.createElement('time'); time.dateTime = asOf; time.textContent = asOf;
    appendValue(t('glResultCapturedAt', 'Local capture time'), time);
  } else appendValue(t('glResultCapturedAt', 'Local capture time'), doc.createTextNode(unknown));
  const state = provenance?.state;
  const label = state === 'estimated' ? t('glResultEstimated', 'Estimate') : state === 'incomplete' ? t('glResultIncomplete', 'Incomplete') : state === 'stale' ? t('glResultStale', 'Stale') : unknown;
  const badge = createSemanticBadge(doc, label, 'neutral', { compact: true });
  badge.style.background = 'var(--nsp-rds-surface-subtle, #f5f4f2)';
  badge.style.color = 'var(--nsp-rds-text-primary, #161513)';
  appendValue(t('glResultState', 'Result state'), badge);
  content.append(metadata);
}

export const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'gl-impact-live-simulator', context });
  },

  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.textContent = '';
    const ownerDocument = container.ownerDocument;
    const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
    const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ?? context.url;

    const panel = ownerDocument.createElement('div');
    panel.className = 'nsp-gl-sim-panel';

    const headerBar = ownerDocument.createElement('div');
    headerBar.className = 'nsp-gl-sim-header-bar';

    const titleWrap = ownerDocument.createElement('div');
    titleWrap.className = 'nsp-gl-sim-title-wrap';

    const title = ownerDocument.createElement('div');
    title.className = 'nsp-gl-sim-title';
    const titleLabel = ownerDocument.createTextNode(t('glLiveSimPanelTitle', 'Live GL Impact Simulation'));
    title.append(
      createSvgIcon(ownerDocument, 'activity', { size: 16 }),
      titleLabel,
    );

    const subtitle = ownerDocument.createElement('div');
    subtitle.className = 'nsp-gl-sim-subtitle';
    titleWrap.append(title, subtitle);

    const actions = ownerDocument.createElement('div');
    actions.className = 'nsp-gl-sim-actions';

    const refreshBtn = ownerDocument.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'nsp-gl-sim-action-btn';
    refreshBtn.append(createSvgIcon(ownerDocument, 'refresh', { size: 12 }), ownerDocument.createTextNode(t('glLiveSimRefresh', 'Refresh')));

    const copyTsvBtn = ownerDocument.createElement('button');
    copyTsvBtn.type = 'button';
    copyTsvBtn.className = 'nsp-gl-sim-action-btn';
    copyTsvBtn.append(createSvgIcon(ownerDocument, 'copy', { size: 12 }), ownerDocument.createTextNode(t('glLiveSimCopyTsv', 'Copy TSV')));

    const exportCsvBtn = ownerDocument.createElement('button');
    exportCsvBtn.type = 'button';
    exportCsvBtn.className = 'nsp-gl-sim-action-btn';
    exportCsvBtn.append(createSvgIcon(ownerDocument, 'download', { size: 12 }), ownerDocument.createTextNode(t('glLiveSimExportCsv', 'Export CSV')));

    actions.append(refreshBtn, copyTsvBtn, exportCsvBtn);
    headerBar.append(titleWrap, actions);

    const contentArea = ownerDocument.createElement('div');
    contentArea.className = 'nsp-gl-sim-content';

    let displayedIncomplete = true;
    let copySequence = 0;
    let viewSequence = 0;
    let session: ReturnType<typeof createInspectionPanelSession>;
    let displayedData: LiveGlSimulationResult | undefined;
    let refreshStatus: (() => void) | undefined;
    const showStatus = (presentation: () => Parameters<FeaturePanelHelpers['setStatus']>[0]) => {
      refreshStatus = () => helpers.setStatus(presentation());
      refreshStatus();
    };
    const fingerprint = (data: ReturnType<typeof computeLiveSimulation>) => JSON.stringify({ lines: data.lines.map(({ provenance, ...values }) => ({ ...values, source: provenance?.source, state: provenance?.state })), totalDebit: data.totalDebit, totalCredit: data.totalCredit, isBalanced: data.isBalanced });
    function runUpdate(data = computeLiveSimulation(contentDocument, pageUrl)) {
      if (!session.isCurrent()) return;
      viewSequence++;
      displayedData = data;
      displayedIncomplete = data.isBalanced === null;
      renderSimulationContent(panel, data, ownerDocument);
      showStatus(() => ({
        text: `${data.transactionTitle}: ${data.isBalanced === null ? t('glSimulationBalanceUnknown', 'Balance unknown: simulation incomplete') : data.isBalanced ? t('glSimulationEstimatedBalance', 'Estimated balance (Debit = Credit)') : t('glLiveSimImbalanced', 'Variance detected')}`,
        tone: data.isBalanced === true ? 'neutral' : 'warning',
      }));
      const incomplete = data.isBalanced === null;
      copyTsvBtn.replaceChildren(createSvgIcon(ownerDocument, 'copy', { size: 12 }), ownerDocument.createTextNode(incomplete ? t('glCopyIncompleteTsv', 'Copy incomplete TSV') : t('glLiveSimCopyTsv', 'Copy TSV')));
      exportCsvBtn.replaceChildren(createSvgIcon(ownerDocument, 'download', { size: 12 }), ownerDocument.createTextNode(incomplete ? t('glExportIncompleteCsv', 'Export incomplete CSV') : t('glLiveSimExportCsv', 'Export CSV')));
      copyTsvBtn.disabled = exportCsvBtn.disabled = data.detectedLinesCount === 0;
    }

    refreshBtn.onclick = () => runUpdate();

    copyTsvBtn.onclick = async () => {
      if (!session.isCurrent()) return;
      const currentData = computeLiveSimulation(contentDocument, pageUrl);
      if (currentData.detectedLinesCount === 0) { runUpdate(); return; }
      if (currentData.isBalanced === null && !displayedIncomplete) { runUpdate(currentData); return; }
      const cell = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : t('observedValueUnknown', 'Unknown');
      const lines = [serializeObservedGlRow(['Account', 'Debit', 'Credit', 'Entity', 'Department', 'Class', 'Location', 'Memo'], '\t')];
      currentData.lines.forEach((l) => {
        lines.push(serializeObservedGlRow([
          l.account || t('observedValueUnknown', 'Unknown'),
          cell(l.debit),
          cell(l.credit),
          l.entity,
          l.department || '',
          l.classification || '',
          l.location || '',
          l.memo,
        ], '\t'));
      });
      lines.push(serializeObservedGlRow(['Total', cell(currentData.totalDebit), cell(currentData.totalCredit), '', '', '', '', ''], '\t'));

      const request = ++copySequence;
      const view = viewSequence;
      const captured = fingerprint(currentData);
      const current = () => session.isCurrent() && request === copySequence && view === viewSequence && fingerprint(computeLiveSimulation(contentDocument, pageUrl)) === captured;
      try {
        await copyTextToClipboard(lines.join('\n'), ownerDocument, { allowFallback: false, signal: session.signal, timeoutMs: 5000 });
        if (!current()) return;
        showStatus(() => ({
          text: currentData.isBalanced === null ? t('glIncompleteCopied', 'Incomplete capture copied; unknown values remain unresolved.') : t('glLiveSimCopied', 'Simulation copied to clipboard (TSV).'),
          tone: currentData.isBalanced === null ? 'warning' : 'neutral',
        }));
      } catch {
        if (current()) showStatus(() => ({ text: t('glLiveSimCopyFailed', 'Clipboard copy failed. No success was confirmed.'), tone: 'warning' }));
      }
    };

    exportCsvBtn.onclick = () => {
      if (!session.isCurrent()) return;
      const currentData = computeLiveSimulation(contentDocument, pageUrl);
      if (currentData.detectedLinesCount === 0) { runUpdate(); return; }
      if (currentData.isBalanced === null && !displayedIncomplete) { runUpdate(currentData); return; }
      const cell = (value: number | undefined) => value !== undefined && Number.isFinite(value) ? value : t('observedValueUnknown', 'Unknown');
      const lines = [serializeObservedGlRow(['Account', 'Debit', 'Credit', 'Entity', 'Department', 'Class', 'Location', 'Memo'], ',')];
      currentData.lines.forEach((l) => {
        lines.push(serializeObservedGlRow([
          l.account || t('observedValueUnknown', 'Unknown'),
          cell(l.debit),
          cell(l.credit),
          l.entity,
          l.department || '',
          l.classification || '',
          l.location || '',
          l.memo,
        ], ','));
      });
      lines.push(serializeObservedGlRow(['Total', cell(currentData.totalDebit), cell(currentData.totalCredit), '', '', '', '', ''], ','));

      const ownerWindow = ownerDocument.defaultView ?? window;
      const blob = new ownerWindow.Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = ownerWindow.URL.createObjectURL(blob);
      const a = ownerDocument.createElement('a');
      a.href = url;
      a.download = `simulation_gl_impact_${currentData.transactionType}_${Date.now()}.csv`;
      a.click();
      ownerWindow.URL.revokeObjectURL(url);
      showStatus(() => ({ text: currentData.isBalanced === null ? t('glIncompleteExported', 'Incomplete capture exported; unknown values remain unresolved.') : t('glSimulationExported', 'Estimated simulation exported.'), tone: currentData.isBalanced === null ? 'warning' : 'neutral' }));
    };

    panel.append(headerBar, contentArea);
    container.appendChild(panel);
    ensureSimulatorStyles(panel);
    session = createInspectionPanelSession(panel, context, 'gl-impact-live-simulator', () => session.dispose());
    runUpdate();
    session.scope.add(subscribeToLocale(() => {
      if (!displayedData || !session.isCurrent()) return;
      titleLabel.data = t('glLiveSimPanelTitle', 'Live GL Impact Simulation');
      // Retain the actual buttons, focus, disabled state and captured result.
      refreshBtn.lastChild!.textContent = t('glLiveSimRefresh', 'Refresh');
      copyTsvBtn.lastChild!.textContent = displayedIncomplete ? t('glCopyIncompleteTsv', 'Copy incomplete TSV') : t('glLiveSimCopyTsv', 'Copy TSV');
      exportCsvBtn.lastChild!.textContent = displayedIncomplete ? t('glExportIncompleteCsv', 'Export incomplete CSV') : t('glLiveSimExportCsv', 'Export CSV');
      renderSimulationContent(panel, displayedData, ownerDocument);
      refreshStatus?.();
    }));
  },
};

export default entry;
