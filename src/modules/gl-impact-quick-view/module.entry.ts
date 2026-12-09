import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { normalizeText } from '../../core/utils/text';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';
import { parseObservedMoney } from '../../core/utils/observed-number';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { serializeSpreadsheetRow } from '../../core/utils/spreadsheet-text';
import { formatObservedGlAmount, sumObservedGlAmounts } from '../../core/utils/observed-gl-amount';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { getDeepActiveElement } from '../../core/dom/keyboard';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { createSemanticBadge } from '../../core/ui-kit/semantic-badge';

export interface GlImpactRow {
  account: string;
  credit?: number;
  debit?: number;
  entity: string;
  memo: string;
  posting: string;
}

export interface GlImpactData {
  isBalanced: boolean | null;
  rows: GlImpactRow[];
  totalCredit?: number;
  totalDebit?: number;
  arithmeticBalanced?: boolean | null;
  provenance?: ResultProvenance;
}

function hasObservedPosting(posting: string): boolean {
  return /^(?:yes|no|oui|non|true|false|t|f|1|0)$/i.test(posting.trim());
}

const BUTTON_ID = 'nsp-gl-impact-trigger-btn';
const DRAWER_ID = 'nsp-gl-impact-drawer';
const STYLE_ID = 'nsp-gl-impact-styles';
const MAX_RESPONSE_BYTES = 2_000_000;
const REQUEST_TIMEOUT_MS = 12_000;
interface DrawerOwner { drawer: HTMLElement; session: InspectionPanelSession; dispose(restoreFocus?: boolean): void; timer?: number; copySequence: number; data?: GlImpactData }
const activeDrawers = new WeakMap<Document, DrawerOwner>();
const drawerOwners = new WeakMap<HTMLElement, DrawerOwner>();
const triggerOwners = new WeakMap<Document, { button: HTMLElement; context?: FeatureContext; dispose(): void }>();

function ownerDocument(node: Node): Document {
  return node.ownerDocument ?? document;
}

function closeGlDrawer(doc: Document): void {
  activeDrawers.get(doc)?.dispose();
}

export function findVisibleGlImpactUrl(
  doc: Document = document,
  pageUrl = doc.location?.href || location.href,
): string | undefined {
  for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href*="glimpact.nl" i]')) {
    let visible = link.isConnected;
    for (let node: HTMLElement | null = link; node; node = node.parentElement) {
      if (node.hidden || node.getAttribute('aria-hidden') === 'true') visible = false;
      const style = doc.defaultView?.getComputedStyle(node);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') visible = false;
    }
    if (!visible) continue;
    const candidate = normalizeGlImpactUrl(link.href, pageUrl);
    if (candidate) return candidate;
  }
  return undefined;
}

export function normalizeGlImpactUrl(
  href: string,
  pageUrl: string,
): string | undefined {
  try {
    const page = new URL(pageUrl);
    const candidate = new URL(href, page);
    if (
      page.protocol !== 'https:' ||
      !isNetSuiteHostname(page.hostname) ||
      candidate.protocol !== 'https:' ||
      candidate.origin !== page.origin ||
      !candidate.pathname.toLowerCase().endsWith('/app/accounting/transactions/glimpact.nl')
    ) {
      return undefined;
    }
    return candidate.href;
  } catch {
    return undefined;
  }
}

async function fetchBoundedHtml(
  url: string,
  lifecycleDocument: Document,
  requestDocument: Document = lifecycleDocument,
  session: InspectionPanelSession,
): Promise<string> {
  const controller = new AbortController();
  const ownerWindow = lifecycleDocument.defaultView ?? window;
  let response: Response | undefined;
  const abort = () => controller.abort();
  session.signal.addEventListener('abort', abort, { once: true });
  if (session.signal.aborted) abort();
  const timer = ownerWindow.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  const current = () => {
    if (controller.signal.aborted || session.target.contentDocument !== requestDocument || !session.isCurrent()) throw new DOMException(t('glImpactRequestCancelled', 'GL Impact request cancelled or timed out.'), 'AbortError');
  };
  const wait = async <T>(promise: Promise<T>): Promise<T> => {
    current();
    let rejectAbort!: () => void;
    const stopped = new Promise<never>((_, reject) => { rejectAbort = () => reject(new DOMException(t('glImpactRequestCancelled', 'GL Impact request cancelled or timed out.'), 'AbortError')); controller.signal.addEventListener('abort', rejectAbort, { once: true }); });
    try { const result = await Promise.race([promise, stopped]); current(); return result; }
    finally { controller.signal.removeEventListener('abort', rejectAbort); }
  };
  try {
    current();
    const request = requestDocument.defaultView?.fetch?.bind(requestDocument.defaultView) ?? fetch;
    const pending = request(url, {
      credentials: 'same-origin',
      signal: controller.signal,
      redirect: 'error',
    });
    void pending.then(response => { if (controller.signal.aborted) void response.body?.cancel().catch(() => {}); }, () => {});
    response = await wait(pending);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (!response.url || response.redirected || normalizeGlImpactUrl(response.url, url) !== url) {
      void response.body?.cancel().catch(() => {});
      throw new Error(t('glImpactUnexpectedTarget', 'GL Impact returned an unexpected target.'));
    }
    const contentLength = Number(response.headers.get('content-length') ?? '0');
    if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > MAX_RESPONSE_BYTES) throw new Error('GL Impact response is too large.');
    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (!/^text\/html(?:\s*;|$)/.test(contentType)) {
      throw new Error('GL Impact returned an unexpected response type.');
    }
    if (!response.body) return '';
    const reader = response.body.getReader();
    const cancel = () => { void reader.cancel().catch(() => {}); };
    controller.signal.addEventListener('abort', cancel, { once: true });
    let size = 0;
    const decoder = new TextDecoder();
    let html = '';
    try {
      while (true) {
        const chunk = await wait(reader.read());
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > MAX_RESPONSE_BYTES) throw new Error('GL Impact response is too large.');
        html += decoder.decode(chunk.value, { stream: true });
      }
      current(); return html + decoder.decode();
    } finally { controller.signal.removeEventListener('abort', cancel); cancel(); reader.releaseLock(); }
  } finally {
    session.signal.removeEventListener('abort', abort);
    controller.abort();
    void response?.body?.cancel().catch(() => {});
    ownerWindow.clearTimeout(timer);
  }
}

const cleanText = normalizeText;

export function parseGlImpactHtml(html: string, locale?: string): GlImpactData {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const rows: GlImpactRow[] = [];
  const businessLocale = doc.documentElement.lang || locale;
  const tables = new Set<HTMLTableElement>();
  for (const root of doc.querySelectorAll('#glimpact_splits, table[id*="glimpact" i], table.uir-machine-table')) {
    if (root.tagName === 'TABLE') tables.add(root as HTMLTableElement);
    else root.querySelectorAll<HTMLTableElement>('table').forEach((table) => tables.add(table));
  }
  let recognized = false;
  for (const table of tables) {
    const header = table.querySelector<HTMLTableRowElement>('thead tr, tr.uir-machine-header-row, tr.uir-list-header-row, tr:has(th)');
    const headerCells = Array.from(header?.children ?? []);
    const column = (names: readonly string[]) => headerCells.findIndex((cell) => {
      const field = (cell.getAttribute('data-ns-field') || cell.getAttribute('data-field') || '').toLowerCase();
      const label = cleanText(cell.textContent).toLowerCase();
      return names.includes(field) || names.includes(label);
    });
    const indices = {
      account: column(['account', 'compte']), debit: column(['debit', 'débit', 'debit amount', 'montant débit']),
      credit: column(['credit', 'crédit', 'credit amount', 'montant crédit']), posting: column(['posting', 'comptabilisation']),
      entity: column(['entity', 'name', 'entité', 'nom']), memo: column(['memo', 'mémo', 'description']),
    };
    const nativeMarker = table.id.toLowerCase().includes('glimpact') || Boolean(table.closest('#glimpact_splits'));
    const glColumns = indices.account >= 0 && indices.debit >= 0 && indices.credit >= 0 && indices.posting >= 0;
    if (!nativeMarker && !glColumns) continue;
    recognized = true;
    for (const tr of table.querySelectorAll<HTMLTableRowElement>('tr')) {
      if (tr === header || tr.closest('tfoot') || tr.querySelector('th') || tr.classList.contains('uir-machine-row-empty') || tr.classList.contains('uir-machine-row-blank') || /(?:^|_)(?:empty|blank)(?:_|$)/i.test(tr.id)) continue;
      const cells = Array.from(tr.children).filter((cell) => cell.tagName === 'TD');
      if (!cells.length || tr.closest('table') !== table) continue;
      const cellText = (name: keyof typeof indices, fallback: number): string => {
        const index = header ? indices[name] : fallback;
        return index >= 0 ? cleanText(cells[index]?.textContent) : '';
      };
      rows.push({
        account: cellText('account', 0), debit: parseObservedMoney(cellText('debit', 1), businessLocale),
        credit: parseObservedMoney(cellText('credit', 2), businessLocale), posting: cellText('posting', 3),
        entity: cellText('entity', 4), memo: cellText('memo', 5),
      });
    }
  }
  const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);
  const totalDebit = sumObservedGlAmounts(rows.map(row => row.debit));
  const totalCredit = sumObservedGlAmounts(rows.map(row => row.credit));
  // Exact equality of admitted, losslessly materialized totals needs no rounded
  // tolerance or additional numeric difference (which could itself overflow).
  const arithmeticBalanced = finite(totalDebit) && finite(totalCredit) ? totalDebit === totalCredit : null;
  const complete = recognized && rows.length > 0 && rows.every((row) => row.account.trim() && hasObservedPosting(row.posting) && finite(row.debit) && finite(row.credit)) && arithmeticBalanced !== null;
  return { rows, totalDebit, totalCredit, arithmeticBalanced, isBalanced: complete ? arithmeticBalanced : null,
    provenance: { source: recognized ? 'native-gl-table' : 'unrecognized-html', asOf: new Date().toISOString(), state: !recognized || !rows.length ? 'unknown' : complete ? 'estimated' : 'incomplete' } };
}

function ensureGlImpactQuickViewStyles(owner: HTMLElement): void {
  const doc = owner.ownerDocument;
  owner.classList.add('nsp-rds-scope', 'nsp-gl-quick-scope');
  // Project the existing catalogue onto this owner only. A panel stylesheet
  // must neither restyle the Workbench host nor depend on document-head CSS.
  const tokens = redwoodTokenCss
    .replace(/:host-context\(([^)]+)\)/g, '$1 .nsp-gl-quick-scope')
    .replace(/:host\(([^)]+)\)/g, '.nsp-gl-quick-scope$1')
    .replace(/:host\b/g, '.nsp-gl-quick-scope')
    .replace(/\.nsp-rds-scope/g, '.nsp-gl-quick-scope');
  const tree = owner.getRootNode();
  const parent = owner.parentElement ?? (tree.nodeType === 11 && 'host' in tree ? (tree as ShadowRoot).host : null);
  if (parent && doc.defaultView?.getComputedStyle(parent).getPropertyValue('--nsp-rds-text-primary').trim()) {
    owner.dataset.theme = 'inherit';
  }
  const style = doc.createElement('style');
  style.dataset.nspGlStyle = STYLE_ID;
  style.textContent = `${tokens}
    .nsp-gl-trigger-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      color: var(--nsp-rds-button-secondary-text);
      background: var(--nsp-rds-button-secondary-surface);
      border: 1px solid var(--nsp-rds-border-divider);
      border-radius: 4px;
      cursor: pointer;
      margin-left: 8px;
      transition: background 0.15s;
    }
    .nsp-gl-trigger-btn:hover {
      background: var(--nsp-rds-surface-muted);
      color: var(--nsp-rds-text-link);
    }
    .nsp-gl-drawer {
      position: fixed;
      top: 0;
      right: 0;
      width: 520px;
      max-width: 90vw;
      box-sizing: border-box;
      min-width: 0;
      height: 100vh;
      height: 100dvh;
      background: var(--nsp-rds-surface-base, white);
      box-shadow: -4px 0 20px rgba(0,0,0,0.15);
      display: flex;
      flex-direction: column;
      font-family: var(--nsp-rds-font-primary, Arial, sans-serif);
      color: var(--nsp-rds-text-primary, #1e293b);
      transition: transform 0.25s ease-in-out;
    }
    @media (prefers-reduced-motion: reduce) {
      .nsp-gl-drawer,
      .nsp-gl-trigger-btn {
        transition: none;
      }
    }
    .nsp-gl-header {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      border-bottom: 1px solid var(--nsp-rds-border-divider, #e2e8f0);
      background: var(--nsp-rds-surface-subtle, #f8fafc);
    }
    .nsp-gl-content {
      flex: 1;
      min-width: 0;
      min-height: 0;
      max-width: 100%;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      overflow-wrap: anywhere;
    }
    .nsp-gl-table-wrap {
      min-width: 0;
      max-width: 100%;
      overflow-x: auto;
      flex-shrink: 0;
    }
    .nsp-gl-table {
      width: 100%;
      min-width: 360px;
      border-collapse: collapse;
      font-size: 12px;
    }
    .nsp-gl-table th {
      background: var(--nsp-rds-surface-muted, #f1f5f9);
      padding: 6px 8px;
      text-align: left;
      font-weight: 600;
      border-bottom: 1px solid var(--nsp-rds-border-divider);
    }
    .nsp-gl-table td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--nsp-rds-border-divider);
    }
    .nsp-gl-table th:nth-child(2), .nsp-gl-table th:nth-child(3),
    .nsp-gl-table td:nth-child(2), .nsp-gl-table td:nth-child(3) {
      min-width: 4rem;
      white-space: nowrap;
    }
    .nsp-gl-footer {
      padding: 12px 16px;
      border-top: 1px solid var(--nsp-rds-border-divider);
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: space-between;
      align-items: center;
      background: var(--nsp-rds-surface-subtle, #f8fafc);
    }
    .nsp-gl-header > div, .nsp-gl-footer > div {
      min-width: 0;
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .nsp-gl-footer button, .nsp-gl-fetch-btn {
      min-width: 0;
      max-width: 100%;
      white-space: normal;
      overflow-wrap: anywhere;
      flex-wrap: wrap;
      box-sizing: border-box;
    }
    .nsp-gl-fetch-btn {
      background: var(--nsp-rds-button-primary-surface);
      color: var(--nsp-rds-button-primary-text);
    }
  `;
  owner.prepend(style);
}

export function openGlDrawer(
  tranId: string,
  doc: Document = document,
  glUrl = findVisibleGlImpactUrl(doc),
  sourceDocument: Document = doc,
  pageUrl = sourceDocument.location?.href || location.href,
  context: FeatureContext = { url: doc.location?.href || pageUrl, uiAdapter: resolveNetSuiteUiAdapter(doc) },
): HTMLElement {
  closeGlDrawer(doc);
  let focusOrigin = sourceDocument.activeElement;
  while (focusOrigin?.shadowRoot?.activeElement) focusOrigin = focusOrigin.shadowRoot.activeElement;
  if (focusOrigin === sourceDocument.body || focusOrigin === sourceDocument.documentElement) focusOrigin = null;

  let overlay!: OverlayLease;
  const requestClose = () => owner.dispose(true);
  // A drawer launched inside the Workbench must join its modal stack.
  // Native-page launches keep their existing nonmodal panel contract.
  let modalOrigin = getDeepActiveElement(doc);
  let fromOwnedModal = false;
  while (modalOrigin) {
    if (modalOrigin.ownerDocument === doc && modalOrigin.isConnected
      && modalOrigin.getAttribute('data-nsp-overlay-owner') === 'command-center'
      && modalOrigin.getAttribute('data-nsp-overlay-slot') === 'workbench'
      && modalOrigin.getAttribute('data-nsp-overlay-layer') === OVERLAY_LAYER.modal) {
      fromOwnedModal = true;
      break;
    }
    const root = modalOrigin.getRootNode();
    modalOrigin = modalOrigin.parentElement
      ?? (root.nodeType === 11 && 'host' in root ? (root as ShadowRoot).host : null);
  }
  overlay = claimOverlay({
    document: doc,
    owner: 'gl-impact-quick-view',
    slot: 'drawer',
    layer: fromOwnedModal ? OVERLAY_LAYER.modal : OVERLAY_LAYER.panel,
    lane: OVERLAY_LANE.free,
    onRequestClose: requestClose,
  });

  const drawer = doc.createElement('aside');
  drawer.id = DRAWER_ID;
  drawer.className = 'nsp-gl-drawer';
  drawer.setAttribute('data-testid', 'gl-impact-drawer');
  drawer.setAttribute('aria-label', t('glImpactDrawerTitle', 'Quick GL Impact'));
  if (fromOwnedModal) {
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
  }

  const header = doc.createElement('div');
  header.className = 'nsp-gl-header';
  const heading = doc.createElement('div');
  heading.style.cssText = 'font-weight: 700; font-size: 14px; display: flex; flex-wrap: wrap; min-width: 0; flex: 1; align-items: center; gap: 6px; overflow-wrap: anywhere;';
  const title = doc.createElement('span');
  title.textContent = t('glImpactDrawerTitle', 'Quick GL Impact');
  const transaction = doc.createElement('span');
  transaction.style.cssText = 'font-size: 12px; min-width: 0; max-width: 100%; color: var(--nsp-rds-text-secondary);';
  transaction.textContent = `(${t('glImpactTransactionId', 'Transaction ID')}: ${tranId})`;
  heading.append(createSvgIcon(doc, 'table', { size: 14 }), title, transaction);

  const closeButton = doc.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'nsp-gl-close-btn';
  closeButton.style.cssText = 'background: none; border: none; font-size: 16px; cursor: pointer; color: var(--nsp-rds-text-secondary); display: inline-flex; align-items: center; justify-content: center;';
  closeButton.replaceChildren(createSvgIcon(doc, 'close', { size: 16 }));
  closeButton.setAttribute('aria-label', t('glImpactClose', 'Close GL Impact'));
  closeButton.addEventListener('click', requestClose);
  header.append(heading, closeButton);

  const content = doc.createElement('div');
  content.className = 'nsp-gl-content';
  content.setAttribute('data-testid', 'gl-impact-content');
  content.setAttribute('role', 'status');
  content.setAttribute('aria-live', 'polite');
  content.setAttribute('aria-atomic', 'true');
  const loading = doc.createElement('div');
  loading.className = 'nsp-gl-loading';
  loading.style.cssText = 'padding: 20px; text-align: center; color: var(--nsp-rds-text-secondary); display: flex; align-items: center; justify-content: center; gap: 8px;';
  loading.append(
    createSvgIcon(doc, 'spinner', { size: 16 }),
    doc.createTextNode(t('glImpactLoading', 'Loading GL Impact entries from NetSuite...')),
  );
  content.appendChild(loading);

  const footer = doc.createElement('div');
  footer.className = 'nsp-gl-footer';
  const actions = doc.createElement('div');
  actions.style.cssText = 'display: flex; flex-wrap: wrap; min-width: 0; gap: 8px; align-items: center;';
  const copyButton = doc.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'nsp-gl-copy-tsv';
  copyButton.style.cssText = 'padding: 4px 8px; max-width: 100%; font-size: 11px; cursor: pointer; border-radius: 4px; border: 1px solid var(--nsp-rds-border-divider, #cbd5e1); background: var(--nsp-rds-button-secondary-surface, white); color: var(--nsp-rds-button-secondary-text, #334155); display: inline-flex; align-items: center; gap: 4px;';
  copyButton.append(createSvgIcon(doc, 'copy', { size: 12 }), doc.createTextNode(t('glImpactCopyTsv', 'Copy TSV (Excel)')));
  const exportButton = doc.createElement('button');
  exportButton.type = 'button';
  exportButton.className = 'nsp-gl-export-csv';
  exportButton.style.cssText = copyButton.style.cssText;
  exportButton.append(createSvgIcon(doc, 'download', { size: 12 }), doc.createTextNode(t('glImpactExportCsv', 'Export CSV')));
  actions.append(copyButton, exportButton);
  const balance = doc.createElement('div');
  balance.className = 'nsp-gl-balance-status';
  balance.style.cssText = 'font-size: 12px; font-weight: 600;';
  footer.append(actions, balance);
  drawer.append(header, content, footer);
  overlay.host.appendChild(drawer);
  ensureGlImpactQuickViewStyles(drawer);
  let disposed = false;
  let session: InspectionPanelSession;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !disposed && owner.session.isCurrent() && overlay.consumeEscape(event)) requestClose();
  };
  const onAbort = () => owner.dispose();
  const owner: DrawerOwner = { drawer, copySequence: 0, get session() { return session; }, dispose(restoreFocus = false) {
    if (disposed) return;
    disposed = true;
    let activeElement = doc.activeElement;
    while (activeElement?.shadowRoot?.activeElement) activeElement = activeElement.shadowRoot.activeElement;
    const returnFocus = restoreFocus && !!activeElement && drawer.contains(activeElement)
      && owner.session.isCurrent() && focusOrigin?.isConnected
      && focusOrigin.ownerDocument === sourceDocument && owner.session.target.contentDocument === sourceDocument;
    doc.removeEventListener('keydown', onKeyDown, true);
    owner.session.signal.removeEventListener('abort', onAbort);
    if (owner.timer !== undefined) doc.defaultView?.clearTimeout(owner.timer);
    owner.session.dispose(); overlay.release(); drawer.remove();
    if (activeDrawers.get(doc) === owner) activeDrawers.delete(doc);
    drawerOwners.delete(drawer);
    if (returnFocus && typeof (focusOrigin as HTMLElement).focus === 'function') (focusOrigin as HTMLElement).focus({ preventScroll: true });
  } };
  session = createInspectionPanelSession(drawer, context, 'gl-impact-quick-view', onAbort);
  owner.session.scope.add(() => owner.dispose());
  activeDrawers.set(doc, owner); drawerOwners.set(drawer, owner);
  doc.addEventListener('keydown', onKeyDown, true);
  owner.session.signal.addEventListener('abort', onAbort, { once: true });
  if (owner.session.signal.aborted) owner.dispose();

  const safeGlUrl = glUrl
    ? normalizeGlImpactUrl(glUrl, pageUrl)
    : undefined;
  if (!safeGlUrl || new URL(safeGlUrl).searchParams.get('id') !== tranId) {
    content.textContent = t(
      'glImpactNativeLinkRequired',
      'No visible native GL Impact link is available on this transaction.',
    );
    return drawer;
  }

  void fetchBoundedHtml(safeGlUrl, doc, sourceDocument, owner.session)
    .then((html) => { if (owner.session.isCurrent()) renderGlContent(drawer, parseGlImpactHtml(html, sourceDocument.documentElement.lang || undefined), tranId); })
    .catch((error: unknown) => {
      if (!owner.session.isCurrent()) return;
      content.textContent = `${t('glImpactLoadFailed', 'Unable to load GL Impact')}: ${
        error instanceof Error ? error.message : t('glImpactUnknownError', 'Unknown error')
      }`;
    });

  return drawer;
}

export function renderGlContent(
  drawer: HTMLElement,
  data: GlImpactData,
  tranId: string,
): void {
  const doc = ownerDocument(drawer);
  const owner = drawerOwners.get(drawer);
  if (owner) { owner.data = data; owner.copySequence++; }
  const current = () => drawer.isConnected && (!owner || (owner.session.isCurrent() && owner.data === data));
  const content = drawer.querySelector('.nsp-gl-content')!;
  content.textContent = '';
  const unknown = t('observedValueUnknown', 'Unknown');
  const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);
  const amount = (value: number | undefined) => finite(value) ? formatObservedGlAmount(value) : unknown;
  const cell = (value: number | undefined) => finite(value) ? value : unknown;
  const incomplete = data.isBalanced === null || ['unknown', 'incomplete', 'stale'].includes(data.provenance?.state ?? '') || data.rows.some((row) => !row.account.trim() || !hasObservedPosting(row.posting) || !finite(row.debit) || !finite(row.credit)) || !finite(data.totalDebit) || !finite(data.totalCredit);
  const status = drawer.querySelector('.nsp-gl-balance-status') as HTMLElement;
  const copyTsvBtn = drawer.querySelector('.nsp-gl-copy-tsv') as HTMLButtonElement;
  const exportCsvBtn = drawer.querySelector('.nsp-gl-export-csv') as HTMLButtonElement;
  status.replaceChildren(createSvgIcon(doc, incomplete ? 'warning' : data.isBalanced ? 'table' : 'warning', { size: 14 }), doc.createTextNode(' ' + (incomplete ? t('glCaptureBalanceUnknown', 'Balance unknown: capture incomplete') : data.isBalanced ? t('glCapturedTotalsEqual', 'Balanced captured totals (estimate)') : t('glImpactImbalanced', 'Captured totals differ (estimate)'))));
  status.style.color = incomplete ? 'var(--nsp-rds-text-warning, #92400e)' : data.isBalanced ? 'var(--nsp-rds-text-secondary, #475569)' : 'var(--nsp-rds-text-danger, #dc2626)';
  copyTsvBtn.replaceChildren(createSvgIcon(doc, 'copy', { size: 12 }), doc.createTextNode(incomplete ? t('glCopyIncompleteTsv', 'Copy incomplete TSV') : t('glImpactCopyTsv', 'Copy TSV (Excel)')));
  exportCsvBtn.replaceChildren(createSvgIcon(doc, 'download', { size: 12 }), doc.createTextNode(incomplete ? t('glExportIncompleteCsv', 'Export incomplete CSV') : t('glImpactExportCsv', 'Export CSV')));
  copyTsvBtn.disabled = exportCsvBtn.disabled = data.rows.length === 0 || data.provenance?.source === 'unrecognized-html';
  copyTsvBtn.onclick = exportCsvBtn.onclick = null;
  const notice = doc.createElement('p');
  notice.className = 'nsp-gl-capture-notice';
  notice.textContent = incomplete ? t('glCaptureIncomplete', 'Incomplete GL capture: unknown amounts or posting values remain unresolved. Exports include every captured row and explicit unknown cells.') : t('glCaptureObserved', 'Captured native GL table values; this view does not independently verify posting or table coverage.');
  content.append(notice);
  appendGlCaptureProvenance(content, doc, data.provenance);

  if (data.rows.length === 0) {
    const empty = doc.createElement('p');
    empty.textContent = t(
      'glCaptureUnavailable',
      'GL capture unavailable: no recognizable native table rows were returned.',
    );
    content.append(empty);
    return;
  }

  const table = doc.createElement('table');
  table.className = 'nsp-gl-table';
  table.setAttribute('data-testid', 'gl-impact-table');
  const caption = doc.createElement('caption');
  caption.textContent = t('glImpactTableCaption', 'GL Impact entries');
  const thead = doc.createElement('thead');
  const headerRow = doc.createElement('tr');
  for (const [label, align] of [
    [t('glImpactAccount', 'Account'), 'left'],
    [t('glImpactDebit', 'Debit'), 'right'],
    [t('glImpactCredit', 'Credit'), 'right'],
    [t('glImpactEntity', 'Entity'), 'left'],
  ] as const) {
    const th = doc.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    th.style.textAlign = align;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);

  const tbody = doc.createElement('tbody');
  for (const row of data.rows) {
    const tr = doc.createElement('tr');
    const values = [
      row.account || unknown,
      amount(row.debit),
      amount(row.credit),
      row.entity || unknown,
    ];
    values.forEach((value, index) => {
      const td = doc.createElement('td');
      td.textContent = value;
      if (index === 0) td.style.fontWeight = '500';
      if (index === 1 || index === 2) td.style.textAlign = 'right';
      if (index === 1) td.style.color = finite(row.debit) && row.debit > 0 ? 'var(--nsp-rds-text-success,#436b1d)' : 'var(--nsp-rds-text-secondary,#64748b)';
      if (index === 2) td.style.color = finite(row.credit) && row.credit > 0 ? 'var(--nsp-rds-text-info,#00688c)' : 'var(--nsp-rds-text-secondary,#64748b)';
      if (index === 3) td.style.cssText += 'color: var(--nsp-rds-text-secondary,#64748b); font-size: 11px;';
      tr.appendChild(td);
    });
    tr.title = `${t('glPostingLabel', 'Posting')}: ${row.posting || unknown}`;
    tbody.appendChild(tr);
  }

  const tfoot = doc.createElement('tfoot');
  const totalRow = doc.createElement('tr');
  totalRow.style.cssText = 'background: var(--nsp-rds-surface-subtle, #f5f4f2); font-weight: 700; border-top: 2px solid var(--nsp-rds-border-divider, #1615131f);';
  for (const [value, align, color] of [
    [`${t('glImpactTotal', 'Total')}:`, 'left', ''],
    [amount(data.totalDebit), 'right', 'var(--nsp-rds-text-success,#436b1d)'],
    [amount(data.totalCredit), 'right', 'var(--nsp-rds-text-info,#00688c)'],
    ['', 'left', ''],
  ] as const) {
    const td = doc.createElement('td');
    td.textContent = value;
    td.style.textAlign = align;
    if (color) td.style.color = color;
    totalRow.appendChild(td);
  }
  tfoot.appendChild(totalRow);
  table.append(caption, thead, tbody, tfoot);
  const tableWrap = doc.createElement('div');
  tableWrap.className = 'nsp-gl-table-wrap';
  tableWrap.append(table);
  content.appendChild(tableWrap);

  copyTsvBtn.onclick = async () => {
    if (copyTsvBtn.disabled || !current()) return;
    const request = owner ? ++owner.copySequence : 0;
    const lines = [serializeSpreadsheetRow(['Account', 'Debit', 'Credit', 'Entity', 'Memo'], '\t')];
    data.rows.forEach((row) => {
      lines.push(serializeSpreadsheetRow([row.account || unknown, cell(row.debit), cell(row.credit), row.entity, row.memo], '\t'));
    });
    lines.push(serializeSpreadsheetRow(['Total', cell(data.totalDebit), cell(data.totalCredit), '', ''], '\t'));
    try {
      await copyTextToClipboard(lines.join('\n'), doc, { allowFallback: false, signal: owner?.session.signal, timeoutMs: 5000 });
      if (!current() || (owner && request !== owner.copySequence)) return;
      copyTsvBtn.replaceChildren(createSvgIcon(doc, incomplete ? 'warning' : 'check', { size: 12 }), doc.createTextNode(' ' + (incomplete ? t('glIncompleteCopied', 'Incomplete capture copied; unknown values remain unresolved.') : t('glImpactCopiedTsv', 'TSV copied'))));
      const previousTimer = owner?.timer;
      if (previousTimer !== undefined) doc.defaultView?.clearTimeout(previousTimer);
      const timer = doc.defaultView?.setTimeout(() => {
        if (current() && (!owner || request === owner.copySequence)) {
          copyTsvBtn.replaceChildren(createSvgIcon(doc, 'copy', { size: 12 }), doc.createTextNode(' ' + (incomplete ? t('glCopyIncompleteTsv', 'Copy incomplete TSV') : t('glImpactCopyTsv', 'Copy TSV (Excel)'))));
        }
      }, 2000);
      if (owner) owner.timer = timer;
    } catch {
      if (current() && (!owner || request === owner.copySequence)) copyTsvBtn.textContent = t('glImpactCopyFailed', 'Clipboard copy failed. No success was confirmed.');
    }
  };

  exportCsvBtn.onclick = () => {
    if (exportCsvBtn.disabled || !current()) return;
    const lines = [serializeSpreadsheetRow(['Account', 'Debit', 'Credit', 'Entity', 'Memo'], ',')];
    data.rows.forEach((row) => {
      lines.push(serializeSpreadsheetRow([row.account || unknown, cell(row.debit), cell(row.credit), row.entity, row.memo], ','));
    });
    lines.push(serializeSpreadsheetRow(['Total', cell(data.totalDebit), cell(data.totalCredit), '', ''], ','));
    const ownerWindow = doc.defaultView ?? window;
    const blob = new ownerWindow.Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = ownerWindow.URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = `netsuite_gl_impact_${tranId.replace(/[^0-9A-Za-z_-]/g, '_')}.csv`;
    a.click();
    ownerWindow.URL.revokeObjectURL(url);
    if (incomplete) status.textContent = t('glIncompleteExported', 'Incomplete capture exported; unknown values remain unresolved.');
  };
}

/** Displays supplied local observation metadata, never an accounting verification. */
function appendGlCaptureProvenance(content: Element, doc: Document, provenance?: ResultProvenance): void {
  const unknown = t('observedValueUnknown', 'Unknown');
  const metadata = doc.createElement('dl');
  metadata.className = 'nsp-gl-provenance';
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

export function mountGlTriggerButton(
  doc: Document = document,
  drawerDocument: Document = doc,
  pageUrl = doc.location?.href || location.href,
  context?: FeatureContext,
): HTMLElement | null {
  const previous = triggerOwners.get(doc);
  if (previous?.button.isConnected && previous.context === context) return previous.button;
  previous?.dispose();

  const parsedPage = new URL(pageUrl);
  const urlParams = parsedPage.searchParams;
  const tranId = urlParams.get('id');
  const glUrl = findVisibleGlImpactUrl(doc, pageUrl);
  if (!tranId || !parsedPage.pathname.includes('/transactions/') || !glUrl) return null;

  const anchor = doc.querySelector('#tbl_actions, .uir-page-title-firstline, #edit, .uir-button-menu');
  if (!anchor) return null;

  const btn = doc.createElement('button');
  btn.id = BUTTON_ID;
  btn.type = 'button';
  btn.className = 'nsp-gl-trigger-btn';
  btn.setAttribute('data-testid', 'gl-impact-trigger-button');
  btn.replaceChildren(createSvgIcon(doc, 'table', { size: 14 }), doc.createTextNode(' ' + t('glImpactButton', 'GL Impact')));

  btn.onclick = () => {
    if (!btn.isConnected || context?.scope?.signal.aborted || (context?.uiAdapter && context.uiAdapter.contentDocument !== doc) || (getNetSuiteApplicationDocumentUrl(doc) ?? pageUrl) !== pageUrl || findVisibleGlImpactUrl(doc, pageUrl) !== glUrl) return;
    openGlDrawer(tranId, drawerDocument, glUrl, doc, pageUrl, context);
  };

  anchor.parentNode?.insertBefore(btn, anchor.nextSibling);
  ensureGlImpactQuickViewStyles(btn);
  const owner = { button: btn, context, dispose() {
    btn.remove();
    if (triggerOwners.get(doc) === owner) triggerOwners.delete(doc);
  } };
  triggerOwners.set(doc, owner);
  context?.scope?.add(owner.dispose);
  return btn;
}

export function unmountGlTriggerButton(doc: Document = document, drawerDocument: Document = doc): void {
  triggerOwners.get(doc)?.dispose();
  closeGlDrawer(drawerDocument);
}

export const entry: FeatureEntry = {
  onEnable(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ?? context.url;
    mountGlTriggerButton(contentDocument, hostDocument, pageUrl, context);
  },

  onPageLoad(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ?? context.url;
    mountGlTriggerButton(contentDocument, hostDocument, pageUrl, context);
  },

  onDisable(context) {
    const contentDocument = context.uiAdapter?.contentDocument ?? document;
    const hostDocument = context.uiAdapter?.hostDocument ?? contentDocument;
    unmountGlTriggerButton(contentDocument, hostDocument);
  },

  renderPanel(container: HTMLElement, context: FeatureContext, helpers: FeaturePanelHelpers) {
    container.textContent = '';
    const ownerDocument = container.ownerDocument;
    const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
    const hostDocument = context.uiAdapter?.hostDocument ?? ownerDocument;
    const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ?? context.url;
    const wrapper = ownerDocument.createElement('div');
    wrapper.style.cssText = 'display: flex; flex-direction: column; gap: 12px; min-width: 0; max-width: 100%; overflow-wrap: anywhere; font-family: var(--nsp-rds-font-primary, Arial, sans-serif); font-size: 13px; color: var(--nsp-rds-text-primary);';

    const title = ownerDocument.createElement('div');
    title.style.cssText = 'font-weight: 700; font-size: 15px; display: flex; min-width: 0; flex-wrap: wrap; align-items: center; gap: 6px;';
    title.replaceChildren(createSvgIcon(ownerDocument, 'table', { size: 16 }), ownerDocument.createTextNode(' ' + t('glImpactPanelTitle', 'Quick GL Impact Viewer')));
    const description = ownerDocument.createElement('div');
    description.style.cssText = 'color: var(--nsp-rds-text-secondary); font-size: 12px;';
    description.textContent = t(
      'glImpactPanelDescription',
      'Inspect the current transaction through its visible native GL Impact link.',
    );
    const fetchButton = ownerDocument.createElement('button');
    fetchButton.type = 'button';
    fetchButton.className = 'nsp-gl-fetch-btn';
    fetchButton.style.cssText = 'padding: 6px 12px; font-weight: 600; font-size: 12px; border: none; border-radius: 4px; cursor: pointer; align-self: flex-start;';
    fetchButton.textContent = t('glImpactViewCurrent', 'View current GL Impact');

    const tranId = new URL(pageUrl).searchParams.get('id') ?? '';
    const glUrl = findVisibleGlImpactUrl(contentDocument, pageUrl);
    fetchButton.disabled = !tranId || !glUrl;
    fetchButton.onclick = () => {
      if (!tranId || !glUrl || !panelSession.isCurrent() || findVisibleGlImpactUrl(contentDocument, pageUrl) !== glUrl) return;
      openGlDrawer(tranId, hostDocument, glUrl, contentDocument, pageUrl, context);
      helpers.setStatus({
        text: t('glImpactOpened', 'GL Impact opened.'),
        tone: 'neutral',
      });
    };
    wrapper.append(title, description, fetchButton);

    if (fetchButton.disabled) {
      const unavailable = ownerDocument.createElement('p');
      unavailable.style.cssText = 'margin: 0; color: var(--nsp-rds-text-warning);';
      unavailable.textContent = t(
        'glImpactNativeLinkRequired',
        'No visible native GL Impact link is available on this transaction.',
      );
      wrapper.appendChild(unavailable);
    }

    container.appendChild(wrapper);
    ensureGlImpactQuickViewStyles(wrapper);
    const panelSession = createInspectionPanelSession(wrapper, context, 'gl-impact-quick-view', () => panelSession.dispose());
  },
};

export default entry;
