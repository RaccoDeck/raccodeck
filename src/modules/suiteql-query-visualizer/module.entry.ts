import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createRedwoodButton, createRedwoodStatus, redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { t } from '../../ui/i18n';
import {
  analyzeSuiteQl,
  ensureSafeLimit,
  formatSuiteQlQuery,
  type SuiteQlAnalysisResult,
} from './analyzer';
import { renderSuiteQlErdSvg } from './erd-renderer';

const TRIGGER_ID = 'nsp-suiteql-visualizer-trigger';
const DRAWER_ID = 'nsp-suiteql-visualizer-drawer';
const viewDisposers = new WeakMap<HTMLElement, () => void>();
const viewScopes = new WeakMap<HTMLElement, FeatureContext['scope']>();
const activeViews = new Set<HTMLElement>();

function disposeVisualizerView(view: HTMLElement): void {
  viewDisposers.get(view)?.();
}

function removeVisualizerDrawer(drawer: HTMLElement): void {
  drawer.querySelectorAll<HTMLElement>('.nsp-suiteql-visualizer-body').forEach(disposeVisualizerView);
  drawer.remove();
}

const SAMPLE_TRANSACTION_QUERY = `SELECT t.id, t.tranid, t.trandate, tl.item, tl.quantity, tl.rate
FROM transaction t
INNER JOIN transactionline tl ON t.id = tl.transaction
WHERE t.trandate >= '2026-01-01'
FETCH FIRST 50 ROWS ONLY`;

const SAMPLE_CUSTOMER_QUERY = `SELECT c.id, c.entityid, c.companyname, t.tranid, t.total
FROM customer c
LEFT OUTER JOIN transaction t ON c.id = t.entity
WHERE t.type = 'CustInvc'
FETCH FIRST 50 ROWS ONLY`;

export function isNetSuiteUrl(urlLike = location.href): boolean {
  try {
    const url = new URL(urlLike);
    const host = url.hostname.toLowerCase();
    return host.endsWith('.netsuite.com') || host.includes('netsuite') || host === 'localhost' || host === '127.0.0.1';
  } catch {
    return false;
  }
}

export function createVisualizerDrawer(doc: Document = document): HTMLElement {
  const existing = doc.getElementById(DRAWER_ID);
  if (existing) return existing;

  const drawer = doc.createElement('div');
  drawer.id = DRAWER_ID;
  drawer.className = 'nsp-rds-scope';
  drawer.style.cssText = `
    position: fixed;
    top: 60px;
    right: 20px;
    width: 620px;
    max-width: calc(100vw - 40px);
    max-height: calc(100vh - 80px);
    background: var(--nsp-rds-surface-base);
    border: 1px solid var(--nsp-rds-border-enabled);
    border-radius: 8px;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.15);
    z-index: 95;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: var(--nsp-rds-font-primary);
    color: var(--nsp-rds-text-primary);
  `;

  // Header
  const header = doc.createElement('div');
  header.style.cssText = `
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: var(--nsp-rds-surface-subtle);
    border-bottom: 1px solid var(--nsp-rds-border-divider);
  `;

  const titleWrap = doc.createElement('div');
  titleWrap.style.cssText = 'display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px;';
  titleWrap.append(
    createSvgIcon(doc, 'database', { size: 18 }),
    doc.createTextNode(t('suiteQlVisualizerTitle', 'SuiteQL Query Visualizer'))
  );

  const closeBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerClose', 'Close'),
    icon: 'close',
    iconOnly: true,
    variant: 'ghost',
  });
  closeBtn.addEventListener('click', () => removeVisualizerDrawer(drawer));

  header.append(titleWrap, closeBtn);

  const body = createSuiteQlVisualizerView(doc);
  drawer.append(header, body);

  return drawer;
}

export function createSuiteQlVisualizerView(doc: Document = document, context?: FeatureContext): HTMLElement {
  const body = doc.createElement('div');
  body.className = 'nsp-suiteql-visualizer-body nsp-rds-scope';
  const controller = new AbortController();
  const dispose = () => { controller.abort(); activeViews.delete(body); viewDisposers.delete(body); viewScopes.delete(body); };
  viewDisposers.set(body, dispose);
  viewScopes.set(body, context?.scope);
  context?.scope?.add(dispose);
  if (context?.scope?.signal.aborted) dispose();
  const style = doc.createElement('style');
  style.textContent = redwoodPrimitiveCss;
  body.append(style);
  body.style.cssText = `
    padding: 16px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
    color: var(--nsp-rds-text-primary);
    background: var(--nsp-rds-surface-base);
  `;

  // Presets Bar
  const presetsBar = doc.createElement('div');
  presetsBar.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12px; color: var(--nsp-rds-text-secondary);';
  presetsBar.append(doc.createTextNode(t('suiteQlVisualizerPresets', 'Presets:')));

  const presetTxnBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerTransactions', 'Transactions & Lines'),
    variant: 'secondary',
  });
  presetTxnBtn.style.padding = '4px 8px';
  presetTxnBtn.style.fontSize = '12px';

  const presetCustBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerInvoices', 'Customer Invoices'),
    variant: 'secondary',
  });
  presetCustBtn.style.padding = '4px 8px';
  presetCustBtn.style.fontSize = '12px';

  presetsBar.append(presetTxnBtn, presetCustBtn);

  // Textarea
  const textarea = doc.createElement('textarea');
  textarea.className = 'nsp-rds-field-control';
  textarea.setAttribute('aria-label', t('suiteQlVisualizerQuery', 'SuiteQL statement'));
  textarea.placeholder = t('suiteQlVisualizerPlaceholder', 'Paste or type your SuiteQL statement here...');
  textarea.style.cssText = `
    width: 100%;
    height: 140px;
    box-sizing: border-box;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.4;
    padding: 8px;
    border: 1px solid var(--nsp-rds-field-border);
    border-radius: 6px;
    resize: vertical;
    color: var(--nsp-rds-text-primary);
    background: var(--nsp-rds-field-surface);
  `;
  textarea.value = SAMPLE_TRANSACTION_QUERY;

  // Actions Bar
  const actionsBar = doc.createElement('div');
  actionsBar.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-wrap: wrap;';

  const formatBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerFormat', 'Format SuiteQL'),
    icon: 'sparkles',
    variant: 'secondary',
  });

  const safeLimitBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerLimit', 'Add Row Limit (50)'),
    icon: 'filter',
    variant: 'secondary',
  });

  const copySuiteScriptBtn = createRedwoodButton(doc, {
    label: t('suiteQlVisualizerCopy', 'Copy SuiteScript 2.1'),
    icon: 'code',
    variant: 'primary',
  });

  actionsBar.append(formatBtn, safeLimitBtn, copySuiteScriptBtn);

  // Results Container
  const resultsContainer = doc.createElement('div');
  resultsContainer.style.cssText = `
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-top: 4px;
    border-top: 1px solid var(--nsp-rds-border-divider);
    padding-top: 12px;
  `;

  // Render Analysis function
  function renderAnalysis(analysis: SuiteQlAnalysisResult) {
    resultsContainer.replaceChildren();

    // Tables & Joins Section
    const joinSection = doc.createElement('div');
    joinSection.style.cssText = 'display: flex; flex-direction: column; gap: 6px;';

    const joinTitle = doc.createElement('div');
    joinTitle.style.cssText = 'font-size: 12px; font-weight: 600; color: var(--nsp-rds-text-primary);';
    joinTitle.textContent = `${t('suiteQlVisualizerTables', 'Referenced Tables')} (${analysis.tables.length}) & ${t('suiteQlVisualizerJoins', 'Joins')}:`;
    joinSection.append(joinTitle);

    if (analysis.tables.length === 0) {
      const none = doc.createElement('div');
      none.style.cssText = 'font-size: 12px; color: var(--nsp-rds-text-secondary); font-style: italic;';
      none.textContent = t('suiteQlVisualizerNoTables', 'No tables detected.');
      joinSection.append(none);
    } else {
      const badgesWrap = doc.createElement('div');
      badgesWrap.style.cssText = 'display: flex; gap: 6px; flex-wrap: wrap;';
      for (const table of analysis.tables) {
        const badge = doc.createElement('span');
        badge.style.cssText = `
          display: inline-flex;
          align-items: center;
          padding: 2px 8px;
          border-radius: 4px;
          font-size: 11px;
          font-weight: 600;
          background: var(--nsp-rds-surface-info);
          color: var(--nsp-rds-text-info);
          border: 1px solid var(--nsp-rds-border-enabled);
        `;
        badge.textContent = table;
        badgesWrap.append(badge);
      }
      joinSection.append(badgesWrap);

      if (analysis.joins.length > 0) {
        const joinList = doc.createElement('div');
        joinList.style.cssText = 'display: flex; flex-direction: column; gap: 4px; font-size: 11px; margin-top: 4px;';
        for (const join of analysis.joins) {
          const item = doc.createElement('div');
          item.style.cssText = 'padding: 4px 8px; background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-rds-border-divider); border-radius: 4px;';
          item.textContent = `${join.type} ${join.table}${join.alias ? ` AS ${join.alias}` : ''}${join.onClause ? ` ON ${join.onClause}` : ''}`;
          joinList.append(item);
        }
        joinSection.append(joinList);
      }
    }

    // Safety status
    const safetyBanner = doc.createElement('div');
    safetyBanner.style.cssText = `
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      ${analysis.hasSafeLimit ? 'background: var(--nsp-rds-surface-success); color: var(--nsp-rds-text-success);' : 'background: var(--nsp-rds-surface-warning); color: var(--nsp-rds-text-warning);'}
    `;
    safetyBanner.append(
      createSvgIcon(doc, analysis.hasSafeLimit ? 'check' : 'warning', { size: 16 }),
      doc.createTextNode(
        analysis.hasSafeLimit
          ? t('suiteQlVisualizerLimitDetected', 'Row limit detected. Execution, governance, and results are not verified.')
          : t('suiteQlVisualizerNoLimit', 'No FETCH FIRST or LIMIT detected. Review limits before executing elsewhere.')
      )
    );

    // SuiteScript snippet preview
    const snippetSection = doc.createElement('div');
    snippetSection.style.cssText = 'display: flex; flex-direction: column; gap: 4px;';
    const snippetTitle = doc.createElement('div');
    snippetTitle.style.cssText = 'font-size: 12px; font-weight: 600; color: var(--nsp-rds-text-primary);';
    snippetTitle.textContent = t('suiteQlVisualizerPreview', 'SuiteScript 2.1 Preview:');

    const snippetPre = doc.createElement('pre');
    snippetPre.style.cssText = `
      margin: 0;
      padding: 8px;
      background: var(--nsp-rds-surface-subtle);
      color: var(--nsp-rds-text-primary);
      font-size: 11px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      border-radius: 6px;
      max-height: 120px;
      overflow-y: auto;
      white-space: pre-wrap;
    `;
    snippetPre.textContent = analysis.suiteScriptStandard;

    // ERD Diagram Section
    const erdSection = renderSuiteQlErdSvg(doc, analysis.erdGraph);

    resultsContainer.append(joinSection, erdSection, safetyBanner, snippetSection);
  }

  // Initial analysis
  renderAnalysis(analyzeSuiteQl(textarea.value));
  const copyStatus = createRedwoodStatus(doc);
  let revision = 0;
  let copying = false;
  const queryChanged = () => { revision += 1; copyStatus.setText(''); };

  // Event handlers
  presetTxnBtn.addEventListener('click', () => {
    queryChanged();
    textarea.value = SAMPLE_TRANSACTION_QUERY;
    renderAnalysis(analyzeSuiteQl(textarea.value));
  });

  presetCustBtn.addEventListener('click', () => {
    queryChanged();
    textarea.value = SAMPLE_CUSTOMER_QUERY;
    renderAnalysis(analyzeSuiteQl(textarea.value));
  });

  formatBtn.addEventListener('click', () => {
    queryChanged();
    textarea.value = formatSuiteQlQuery(textarea.value);
    renderAnalysis(analyzeSuiteQl(textarea.value));
  });

  safeLimitBtn.addEventListener('click', () => {
    queryChanged();
    textarea.value = ensureSafeLimit(textarea.value, 50);
    renderAnalysis(analyzeSuiteQl(textarea.value));
  });

  copySuiteScriptBtn.addEventListener('click', async () => {
    if (copying || controller.signal.aborted || !body.isConnected) return;
    const query = textarea.value, capturedRevision = revision, ownerRoot = body.getRootNode(), ownerParent = body.parentNode;
    const ownerUrl = doc.defaultView?.location.href;
    const current = () => !controller.signal.aborted && !context?.scope?.signal.aborted && body.isConnected &&
      body.ownerDocument === doc && body.getRootNode() === ownerRoot && body.parentNode === ownerParent &&
      doc.defaultView?.location.href === ownerUrl && revision === capturedRevision && textarea.value === query;
    copying = true;
    activeViews.add(body);
    copySuiteScriptBtn.disabled = true;
    copySuiteScriptBtn.setAttribute('aria-busy', 'true');
    copyStatus.setText('');
    try {
      await copyTextToClipboard(analyzeSuiteQl(query).suiteScriptStandard, doc, { signal: controller.signal, timeoutMs: 5000, allowFallback: false });
      if (current()) { copyStatus.setTone('success'); copyStatus.setText(t('suiteQlVisualizerCopied', 'Copied to Clipboard!')); }
    } catch {
      if (current()) { copyStatus.setTone('warning'); copyStatus.setText(t('suiteQlVisualizerCopyUnconfirmed', 'Clipboard copy was not confirmed.')); }
    } finally {
      copying = false;
      activeViews.delete(body);
      if (!controller.signal.aborted && body.isConnected && body.getRootNode() === ownerRoot && body.parentNode === ownerParent && doc.defaultView?.location.href === ownerUrl) {
        copySuiteScriptBtn.disabled = false;
        copySuiteScriptBtn.setAttribute('aria-busy', 'false');
      }
    }
  });

  textarea.addEventListener('input', () => {
    queryChanged();
    renderAnalysis(analyzeSuiteQl(textarea.value));
  });

  body.append(presetsBar, textarea, actionsBar, copyStatus.element, resultsContainer);
  return body;
}

export function createVisualizerTrigger(doc: Document = document): HTMLElement {
  const existing = doc.getElementById(TRIGGER_ID);
  if (existing) return existing;

  const trigger = createRedwoodButton(doc, {
    id: TRIGGER_ID,
    label: t('suiteQlVisualizerTrigger', 'SuiteQL Visualizer'),
    icon: 'database',
    variant: 'secondary',
    title: t('suiteQlVisualizerOpen', 'Open SuiteQL Query Visualizer'),
  });

  trigger.style.cssText = `
    position: fixed;
    bottom: 24px;
    right: 24px;
    z-index: 87;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  `;

  trigger.addEventListener('click', () => {
    const drawer = doc.getElementById(DRAWER_ID);
    if (drawer) {
      removeVisualizerDrawer(drawer);
    } else {
      doc.body.append(createVisualizerDrawer(doc));
    }
  });

  return trigger;
}

export const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suiteql-query-visualizer', context });
  },

  onDisable(context) {
    const doc = context?.uiAdapter?.hostDocument ?? document;
    [...activeViews].filter(view => context?.scope ? viewScopes.get(view) === context.scope : view.ownerDocument === doc).forEach(disposeVisualizerView);
    doc.getElementById(TRIGGER_ID)?.remove();
    doc.getElementById(DRAWER_ID)?.remove();
  },

  renderPanel(container, context) {
    container.querySelectorAll<HTMLElement>('.nsp-suiteql-visualizer-body').forEach(disposeVisualizerView);
    container.textContent = '';
    const view = createSuiteQlVisualizerView(container.ownerDocument, context);
    view.style.padding = '0';
    container.appendChild(view);
  },
};

export default entry;
