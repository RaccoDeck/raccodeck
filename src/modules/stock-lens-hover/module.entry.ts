import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { createNativeStyleBridge, type NativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { createSvgIcon } from '../../core/icons/svg-icon';
import type { ResultProvenance } from '../../core/results/result-provenance';
import { formatDate, subscribeToLocale, t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { hasStockHudInNativeCell, stockLensNativeCell } from './stock-hud-coexistence';
import { acquireInventorySession, type InventorySession } from '../../core/inventory/service';
import { createInventoryPanel, inventoryPanelCss } from '../../core/inventory/panel';
import { inventoryPanelWidth } from '../../core/inventory/display';
import { readNativeInventoryId } from '../../core/inventory/native-identity';
import { redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { bindShadowTheme } from '../../core/ui-kit/shadow-theme';

export interface LocationStock {
  available: number;
  committed: number;
  locationName: string;
  onHand: number;
  onOrder: number;
}

export interface ItemStockSummary {
  inventoryTarget?: { itemId?: string };
  itemId: string;
  itemNumber: string;
  locations: LocationStock[];
  totalAvailable?: number;
  totalCommitted?: number;
  totalOnHand?: number;
  totalOnOrder?: number;
  provenance?: Omit<ResultProvenance, 'asOf'> & { asOf?: string };
}

export interface StockLensSettings {
  showLocationBreakdown?: boolean;
  triggerMode?: 'click' | 'hover';
  [key: string]: unknown;
}

const POPOVER_ID = 'nsp-stock-lens-popover';
const activeOverlays = new WeakMap<Document, OverlayLease>();
const activePopoverCleanups = new WeakMap<Document, () => void>();
const activeNativeStyles = new WeakMap<Document, NativeStyleBridge>();
const inventorySessions = new WeakMap<Document, InventorySession>();
function inventorySession(doc: Document): InventorySession {
  let session = inventorySessions.get(doc);
  if (!session) { session = acquireInventorySession(doc); inventorySessions.set(doc, session); }
  return session;
}
const triggerListeners = new WeakMap<HTMLElement, {
  eventName: 'click' | 'mouseenter';
  listener: EventListener;
}>();
let activeContentDocument: Document = document;
let coexistenceSequence = 0;

export function isInventoryRelatedPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (!isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return (
      path.includes('salesord.nl') ||
      path.includes('purchord.nl') ||
      path.includes('trnfrord.nl') ||
      path.includes('item.nl') ||
      path.includes('invtitem.nl') ||
      path.includes('custinvc.nl') ||
      path.includes('cashsale.nl')
    );
  } catch {
    return false;
  }
}

export function parseItemStockSummary(itemText: string, itemId = ''): ItemStockSummary {
  const cleanName = itemText.replace(/[\n\r]+/g, ' ').trim() || 'Inventory Item';
  // Item-like text establishes a label, never inventory or an internal item ID.
  return {
    itemId,
    itemNumber: cleanName,
    locations: [],
    provenance: { source: 'item-label-only', state: 'unknown' },
  };
}

export function serializeStockMarkdown(stock: ItemStockSummary): string {
  const unavailable = stock.provenance?.state === 'unknown' || stock.provenance?.state === 'stale';
  const observed = (value: number | undefined) => unavailable || value === undefined || !Number.isFinite(value) ? t('observedValueUnknown', 'Unknown') : String(value);
  const lines = [
    `# Stock Breakdown: ${stock.itemNumber}`,
    '',
    `- **Available:** ${observed(stock.totalAvailable)}`,
    `- **On Hand:** ${observed(stock.totalOnHand)}`,
    `- **Committed:** ${observed(stock.totalCommitted)}`,
    `- **On Order:** ${observed(stock.totalOnOrder)}`,
    '',
    '| Location | On Hand | Committed | Available | On Order |',
    '| :--- | ---: | ---: | ---: | ---: |',
  ];
  if (stock.provenance?.state === 'unknown') {
    lines.splice(2, 0, t('stockLensUnavailable', 'Inventory data unavailable: this view currently reads item labels only.'), '');
  } else if (stock.provenance?.state === 'stale') {
    lines.splice(2, 0, t('stockLensStale', 'Inventory observations are stale; current availability is unknown.'), '');
  }

  for (const loc of unavailable ? [] : stock.locations) {
    lines.push(`| ${loc.locationName} | ${loc.onHand} | ${loc.committed} | **${loc.available}** | ${loc.onOrder} |`);
  }

  return lines.join('\n');
}


/** Capture the actual owning document and every ancestor frame, including same-URL replacements. */
function captureOwner(doc: Document): () => boolean {
  const ownerWindow = doc.defaultView;
  const url = doc.location.href;
  const frames: Array<{ frame: Element; document: Document }> = [];
  const windows: Array<{ window: Window; document: Document; url: string }> = [];
  try {
    let current = ownerWindow;
    while (current) {
      windows.push({ window: current, document: current.document, url: current.document.location.href });
      if (!current.frameElement) break;
      frames.push({ frame: current.frameElement, document: current.document });
      current = current.frameElement.ownerDocument.defaultView;
    }
  } catch { return () => false; }
  return () => {
    try {
      return Boolean(ownerWindow && doc.defaultView === ownerWindow && ownerWindow.document === doc
        && doc.location.href === url && windows.every(entry => entry.window.document === entry.document && entry.document.location.href === entry.url)
        && frames.every(({ frame, document }) => frame.isConnected
          && (frame as HTMLIFrameElement).contentDocument === document));
    } catch { return false; }
  };
}

const POPOVER_CSS = `
  :host { all: initial; display: block; box-sizing: border-box; }
  ${redwoodTokenCss}
  ${redwoodPrimitiveCss}
  .nsp-stock-surface { box-sizing: border-box; background: var(--nsp-rds-surface-base); color: var(--nsp-rds-text-primary);
    border: 1px solid var(--nsp-rds-border-divider); border-radius: var(--nsp-rds-radius-xl); box-shadow: var(--nsp-rds-shadow-lg);
    font: var(--nsp-rds-type-body); padding: var(--nsp-rds-space-md); overflow: auto; overflow-wrap: anywhere; }
  .nsp-stock-surface * { box-sizing: border-box; min-width: 0; }
  .nsp-stock-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
  .nsp-stock-title { font: var(--nsp-rds-type-body-strong); }
  .nsp-stock-cards { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px; text-align: center; }
  .nsp-stock-card { background: var(--nsp-rds-surface-subtle); border: 1px solid var(--nsp-rds-border-divider); border-radius: 4px; padding: 6px; }
  .nsp-stock-card.nsp-avail { background: var(--nsp-rds-surface-success); }
  .nsp-stock-lbl { color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-caption); }
  .nsp-stock-val { font: var(--nsp-rds-type-body-strong); }
  .nsp-stock-val.nsp-avail-val { color: var(--nsp-rds-text-success); }
  .nsp-stock-surface table { border-collapse: collapse; font: var(--nsp-rds-type-caption); width: 100%; }
  .nsp-stock-surface th, .nsp-stock-surface td { border-bottom: 1px solid var(--nsp-rds-border-divider); padding: 4px 6px; text-align: right; }
  .nsp-stock-surface th:first-child, .nsp-stock-surface td:first-child { text-align: left; }
  .nsp-stock-surface th { background: var(--nsp-rds-surface-subtle); }
  .nsp-stock-table { max-width: 100%; overflow: auto; margin: 8px 0; }
  .nsp-stock-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; justify-content: flex-end; }
  .nsp-stock-surface button { color: var(--nsp-rds-button-secondary-text); background: var(--nsp-rds-button-secondary-surface);
    border: 1px solid var(--nsp-rds-border-enabled); border-radius: 4px; padding: 6px 8px; font: var(--nsp-rds-type-control);
    cursor: pointer; white-space: normal; overflow-wrap: anywhere; }
  .nsp-stock-surface button:disabled { cursor: wait; color: var(--nsp-rds-text-disabled); }
  .nsp-stock-surface button:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
  .nsp-stock-metadata, .nsp-stock-provenance { font: var(--nsp-rds-type-caption); color: var(--nsp-rds-text-secondary); }
  ${inventoryPanelCss}
`;

function ensureStockLensNativeStyles(doc: Document): NativeStyleBridge {
  let bridge = activeNativeStyles.get(doc);
  if (!bridge) {
    bridge = createNativeStyleBridge({
      moduleId: 'stock-lens-hover',
      document: doc,
      css: '[data-nsp-stock-lens-hover] { border-bottom: 1px dotted #2563eb; cursor: help; position: relative; }',
    });
    activeNativeStyles.set(doc, bridge);
  }
  return bridge;
}

export function closeStockLensPopover(doc: Document = document): void {
  activePopoverCleanups.get(doc)?.();
  activePopoverCleanups.delete(doc);
  activeOverlays.get(doc)?.release();
  activeOverlays.delete(doc);
  doc.getElementById(POPOVER_ID)?.remove();
}

export function renderStockLensPopover(
  doc: Document = document,
  stock: ItemStockSummary,
  anchorRect?: DOMRect,
  settings: StockLensSettings = {},
  trigger?: HTMLElement,
): HTMLElement {
  closeStockLensPopover(doc);
  ensureStockLensNativeStyles(doc);
  const ownerCurrent = captureOwner(doc);
  const triggerText = trigger?.textContent;
  const triggerHref = trigger?.getAttribute('href');
  const triggerCurrent = () => Boolean(trigger?.isConnected && trigger.ownerDocument === doc
    && trigger.textContent === triggerText && trigger.getAttribute('href') === triggerHref
    && (!stock.inventoryTarget || readNativeInventoryId(trigger, 'item') === stock.inventoryTarget.itemId));
  const controller = new AbortController();
  let disposed = false;
  const labelUpdates: Array<() => void> = [];
  const text = (node: Element, key: string, fallback: string) => {
    const update = () => { node.textContent = t(key, fallback); };
    labelUpdates.push(update); update();
  };
  const overlay = claimOverlay({ document: doc, owner: 'stock-lens-hover', slot: 'popover',
    layer: OVERLAY_LAYER.overlay, lane: OVERLAY_LANE.free, containNativeLabels: true,
    onRequestClose: () => requestClose(true) });
  activeOverlays.set(doc, overlay);
  const popover = doc.createElement('div');
  popover.id = POPOVER_ID;
  popover.setAttribute('data-nsp-shadow-surface', 'stock-lens-hover');
  popover.setAttribute('role', 'region');
  const current = () => !disposed && !overlay.released && ownerCurrent()
    && activeOverlays.get(doc) === overlay && popover.isConnected && overlay.host.contains(popover);
  const requestClose = (returnFocus: boolean) => {
    const focus = returnFocus && current() && triggerCurrent();
    closeStockLensPopover(doc);
    if (focus && ownerCurrent() && triggerCurrent()) trigger?.focus({ preventScroll: true });
  };
  const onPointerDown = (event: PointerEvent) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    const target = event.target as Node | null;
    if (path.includes(overlay.host) || (target?.nodeType && overlay.host.contains(target))) return;
    requestClose(false);
  };
  // The shared event owner remains fixed even if another surface releases first.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !event.defaultPrevented && current() && overlay.consumeEscape(event)) {
      event.preventDefault(); requestClose(true);
    }
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  const root = popover.attachShadow({ mode: 'open' });
  const style = doc.createElement('style'); style.textContent = POPOVER_CSS;
  const surface = doc.createElement('div'); surface.className = 'nsp-stock-surface';
  const bodyClass = doc.body.className;
  if (bodyClass.includes('uir-classic')) popover.setAttribute('data-nsp-stock-theme', 'classic');
  else if (bodyClass.includes('ns-redwood') || doc.documentElement.getAttribute('data-theme') === 'redwood') popover.setAttribute('data-nsp-stock-theme', 'redwood');
  else if (bodyClass.includes('ns-next') || doc.documentElement.getAttribute('data-theme') === 'next') popover.setAttribute('data-nsp-stock-theme', 'next');
  root.append(style, surface);
  const header = doc.createElement('div'); header.className = 'nsp-stock-header';
  const title = doc.createElement('div'); title.className = 'nsp-stock-title';
  title.append(createSvgIcon(doc, 'package'), doc.createTextNode(' ' + stock.itemNumber));
  const closeBtn = doc.createElement('button'); closeBtn.type = 'button'; closeBtn.append(createSvgIcon(doc, 'close'));
  closeBtn.addEventListener('click', () => requestClose(true)); header.append(title, closeBtn);
  labelUpdates.push(() => {
    popover.setAttribute('aria-label', t('stockLensPopover', 'Stock Lens Popover'));
    closeBtn.setAttribute('aria-label', t('stockLensClose', 'Close Stock Lens'));
  });
  let inventoryPanel: ReturnType<typeof createInventoryPanel> | undefined;
  if (!stock.inventoryTarget) {
  const cards = doc.createElement('div'); cards.className = 'nsp-stock-cards';
  const fields = [ ['stockLensAvailable', 'Available', stock.totalAvailable, true], ['stockLensOnHand', 'On Hand', stock.totalOnHand, false],
    ['stockLensCommitted', 'Committed', stock.totalCommitted, false], ['stockLensOnOrder', 'On Order', stock.totalOnOrder, false] ] as const;
  for (const [key, label, value, available] of fields) {
    const known = value !== undefined && Number.isFinite(value) && stock.provenance?.state !== 'stale' && stock.provenance?.state !== 'unknown';
    const card = doc.createElement('div'); card.className = 'nsp-stock-card' + (available && known ? ' nsp-avail' : '');
    const labelNode = doc.createElement('div'); labelNode.className = 'nsp-stock-lbl'; text(labelNode, key, label);
    const valueNode = doc.createElement('div'); valueNode.className = 'nsp-stock-val' + (available && known ? ' nsp-avail-val' : '');
    if (known) valueNode.textContent = String(value); else text(valueNode, 'observedValueUnknown', 'Unknown');
    card.append(labelNode, valueNode); cards.append(card);
  }
  const metadata = doc.createElement('div'); metadata.className = 'nsp-stock-metadata';
  const source = doc.createElement('p'); source.setAttribute('data-stock-source', '');
  const date = doc.createElement('p'); date.setAttribute('data-stock-date', '');
  const state = doc.createElement('p'); state.setAttribute('data-stock-state', '');
  labelUpdates.push(() => {
    const unknown = t('observedValueUnknown', 'Unknown');
    const observedSource = stock.provenance?.source;
    source.textContent = t('stockLensSource', 'Source') + ': ' + (observedSource === 'item-label-only'
      ? t('stockLensLabelOnly', 'Item label only') : observedSource?.trim() || unknown);
    date.textContent = t('stockLensObservationDate', 'Inventory observation time') + ': ';
    const asOf = stock.provenance?.asOf;
    const timestamp = asOf && asOf.trim() ? Date.parse(asOf) : NaN;
    if (Number.isFinite(timestamp) && observedSource !== 'item-label-only') {
      const time = doc.createElement('time'); time.dateTime = asOf!;
      time.textContent = formatDate(timestamp, { dateStyle: 'medium', timeStyle: 'short' }); date.append(time);
    } else date.append(doc.createTextNode(unknown));
    const stateNames = { verified: ['stockLensVerified', 'Verified'], estimated: ['stockLensEstimated', 'Estimated'],
      incomplete: ['stockLensIncomplete', 'Incomplete'], unknown: ['observedValueUnknown', 'Unknown'], stale: ['stockLensStaleState', 'Stale'] } as const;
    const stateName = stateNames[stock.provenance?.state ?? 'unknown'];
    state.textContent = t('stockLensState', 'Observation state') + ': ' + t(stateName[0], stateName[1]);
  });
  metadata.append(source, date, state); surface.append(header, cards, metadata);
  if (stock.provenance?.state === 'unknown' || stock.provenance?.state === 'stale' || stock.totalAvailable === undefined) {
    const notice = doc.createElement('p'); notice.className = 'nsp-stock-provenance';
    if (stock.provenance?.state === 'stale') text(notice, 'stockLensStale', 'Inventory observations are stale; current availability is unknown.');
    else text(notice, 'stockLensUnavailable', 'Inventory data unavailable: this view currently reads item labels only.');
    surface.append(notice);
  }
  if (settings.showLocationBreakdown !== false && stock.locations.length > 0 && stock.provenance?.state !== 'stale' && stock.provenance?.state !== 'unknown') {
    const table = doc.createElement('table'); const caption = doc.createElement('caption');
    text(caption, 'stockLensLocations', 'Stock by location'); table.append(caption);
    const thead = doc.createElement('thead'); const labels = doc.createElement('tr');
    for (const [key, label] of [['stockLensLocation', 'Location'], ['stockLensOnHand', 'On Hand'], ['stockLensCommitted', 'Committed'], ['stockLensAvailable', 'Available'], ['stockLensOnOrder', 'On Order']]) {
      const th = doc.createElement('th'); th.scope = 'col'; text(th, key, label); labels.append(th);
    }
    thead.append(labels); const tbody = doc.createElement('tbody');
    for (const loc of stock.locations) {
      const row = doc.createElement('tr');
      for (const [index, value] of [loc.locationName, loc.onHand, loc.committed, loc.available, loc.onOrder].entries()) {
        const cell = doc.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) (cell as HTMLTableCellElement).scope = 'row';
        if (index === 3) { const strong = doc.createElement('strong'); strong.textContent = String(value); cell.append(strong); }
        else cell.textContent = String(value); row.append(cell);
      }
      tbody.append(row);
    }
    table.append(thead, tbody); const wrap = doc.createElement('div'); wrap.className = 'nsp-stock-table'; wrap.append(table); surface.append(wrap);
  }
  const actions = doc.createElement('div'); actions.className = 'nsp-stock-actions';
  const copyBtn = doc.createElement('button'); copyBtn.type = 'button'; text(copyBtn, 'stockLensCopy', 'Copy Stock Summary');
  const copyStatus = doc.createElement('span'); copyStatus.setAttribute('data-stock-copy-status', '');
  copyStatus.setAttribute('role', 'status'); copyStatus.setAttribute('aria-live', 'polite'); copyStatus.setAttribute('aria-atomic', 'true');
  let feedback: 'idle' | 'pending' | 'copied' | 'failed' | 'unknown' = 'idle';
  const updateFeedback = () => {
    const labels = { pending: ['stockLensCopyPending', 'Copying…'], copied: ['stockLensCopied', 'Copied!'],
      failed: ['stockLensCopyFailed', 'Clipboard copy failed.'], unknown: ['stockLensCopyUnknown', 'Unknown: clipboard confirmation timed out.'] } as const;
    copyStatus.textContent = feedback === 'idle' ? '' : t(labels[feedback][0], labels[feedback][1]);
  };
  labelUpdates.push(updateFeedback);
  copyBtn.addEventListener('click', () => {
    if (!current() || copyBtn.disabled) return;
    copyBtn.disabled = true; copyBtn.setAttribute('aria-busy', 'true'); feedback = 'pending'; updateFeedback();
    void (async () => {
      try {
        // Aborting the wait cannot revoke a native write already dispatched.
        await copyTextToClipboard(serializeStockMarkdown(stock), doc, { allowFallback: false, signal: controller.signal, timeoutMs: 5000 });
        if (!current()) return; feedback = 'copied';
      } catch (error) {
        if (!current()) return;
        feedback = error instanceof Error && error.message === 'Clipboard timed out.' ? 'unknown' : 'failed';
      }
      if (!current()) return;
      copyBtn.disabled = false; copyBtn.removeAttribute('aria-busy'); updateFeedback();
    })();
  });
  actions.append(copyStatus, copyBtn); surface.append(actions);
  } else {
    inventoryPanel = createInventoryPanel(doc, inventorySession(doc), { itemId: stock.inventoryTarget.itemId, target: trigger, scrollContainer: surface,
      current: () => current() && (!trigger || triggerCurrent()), onChange: () => position(), showLocations: settings.showLocationBreakdown });
    surface.append(header, inventoryPanel.element);
  }
  overlay.host.append(popover);
  function position() {
    if (!current()) return;
    const width = stock.inventoryTarget ? inventoryPanelWidth(surface, doc.defaultView?.innerWidth ?? 480)
      : Math.max(0, Math.min(380, (doc.defaultView?.innerWidth ?? 380) - 16));
    const viewportHeight = doc.defaultView?.innerHeight ?? 600;
    surface.style.width = width + 'px'; surface.style.maxHeight = Math.max(0, viewportHeight - 16) + 'px';
    const rect = trigger?.isConnected ? trigger.getBoundingClientRect() : anchorRect;
    const height = Math.min(surface.getBoundingClientRect().height, Math.max(0, viewportHeight - 16));
    let top = rect ? rect.bottom + 4 : 100;
    if (rect && top + height > viewportHeight - 8 && rect.top - height - 4 >= 8) top = rect.top - height - 4;
    overlay.host.style.left = Math.max(8, Math.min(rect?.left ?? 100, (doc.defaultView?.innerWidth ?? 380) - width - 8)) + 'px';
    overlay.host.style.top = Math.max(8, Math.min(top, viewportHeight - height - 8)) + 'px';
  }
  labelUpdates.forEach(update => update()); position();
  const unsubscribe = subscribeToLocale(() => { if (current()) { labelUpdates.forEach(update => update()); position(); } });
  const itemCell = stock.inventoryTarget || stock.provenance?.source === 'item-label-only' ? stockLensNativeCell(trigger) : undefined;
  const stopCoexistence = itemCell ? subscribeDomMutations(`stock-lens-hud:${++coexistenceSequence}`, records => {
    if (current() && records.some(record => record.target === itemCell) && (!triggerCurrent() || hasStockHudInNativeCell(trigger))) requestClose(false);
  }, itemCell, { subtree: false }) : () => {};
  const stopIdentity = stock.inventoryTarget && trigger ? subscribeDomMutations(`stock-lens-inventory:${++coexistenceSequence}`, () => {
    if (current() && !triggerCurrent()) requestClose(false);
  }, trigger, { attributeFilter: ['href', 'value'], characterData: true }) : () => {};
  const triggerParent = trigger?.parentElement;
  const stopTriggerParent = stock.inventoryTarget && triggerParent && triggerParent !== itemCell
    ? subscribeDomMutations(`stock-lens-inventory-parent:${++coexistenceSequence}`, () => {
      if (current() && !triggerCurrent()) requestClose(false);
    }, triggerParent, { subtree: false }) : () => {};
  doc.defaultView?.addEventListener('resize', position);
  const stopTheme = bindShadowTheme(popover);
  activePopoverCleanups.set(doc, () => {
    disposed = true; controller.abort(); unsubscribe(); stopCoexistence(); stopIdentity(); stopTriggerParent();
    inventoryPanel?.destroy(); stopTheme();
    doc.removeEventListener('pointerdown', onPointerDown, true); doc.removeEventListener('keydown', onKeyDown, true);
    doc.defaultView?.removeEventListener('resize', position);
  });
  void inventoryPanel?.load();
  return popover;
}

export function attachStockLensTriggers(root: ParentNode = document, settings: StockLensSettings = {}): number {
  const doc = getDocument(root);
  const nativeStyles = ensureStockLensNativeStyles(doc);

  const targets = doc.querySelectorAll<HTMLElement>(
    'td.uir-item-name, a[href*="item.nl"], a[href*="invtitem.nl"], span[id*="item_display"], td[data-column-name="item"]',
  );

  let attached = 0;
  for (const target of targets) {
    if (target.classList.contains('nsp-stock-lens-trigger')) continue;
    target.classList.add('nsp-stock-lens-trigger');
    nativeStyles.mark(target);
    attached++;

    const isClick = settings.triggerMode === 'click';
    const eventName = isClick ? 'click' : 'mouseenter';
    const listener: EventListener = isClick
      ? (event) => {
        if (hasStockHudInNativeCell(target)) return;
        const e = event as MouseEvent;
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        const summary = parseItemStockSummary(target.textContent || 'Item');
        summary.inventoryTarget = { itemId: readNativeInventoryId(target, 'item') };
        renderStockLensPopover(doc, summary, target.getBoundingClientRect(), settings, target);
      }
      : () => {
        if (hasStockHudInNativeCell(target)) return;
        const summary = parseItemStockSummary(target.textContent || 'Item');
        summary.inventoryTarget = { itemId: readNativeInventoryId(target, 'item') };
        renderStockLensPopover(doc, summary, target.getBoundingClientRect(), settings, target);
      };
    target.addEventListener(eventName, listener);
    triggerListeners.set(target, { eventName, listener });
  }

  return attached;
}

export function cleanupStockLensHover(root: ParentNode = document): void {
  const doc = getDocument(root);
  activeNativeStyles.get(doc)?.destroy();
  activeNativeStyles.delete(doc);
  closeStockLensPopover(doc);
  inventorySessions.get(doc)?.dispose(); inventorySessions.delete(doc);
  const targets = doc.querySelectorAll('.nsp-stock-lens-trigger');
  for (const t of targets) {
    const target = t as HTMLElement;
    const registration = triggerListeners.get(target);
    if (registration) {
      target.removeEventListener(registration.eventName, registration.listener);
      triggerListeners.delete(target);
    }
    t.classList.remove('nsp-stock-lens-trigger');
  }
}

const entry: FeatureEntry = {
  onDisable(context) {
    const contextDocument = context.uiAdapter?.contentDocument;
    cleanupStockLensHover(activeContentDocument);
    if (contextDocument && contextDocument !== activeContentDocument) {
      cleanupStockLensHover(contextDocument);
    }
  },
  onEnable(context) {
    cleanupStockLensHover(activeContentDocument);
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    if (isInventoryRelatedPage(context.url)) {
      attachStockLensTriggers(activeContentDocument, context.settings as StockLensSettings);
    }
  },
  onPageLoad(context) {
    cleanupStockLensHover(activeContentDocument);
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    if (isInventoryRelatedPage(context.url)) {
      attachStockLensTriggers(activeContentDocument, context.settings as StockLensSettings);
    }
  },
};

export default entry;
