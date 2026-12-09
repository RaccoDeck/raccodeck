import { claimOverlay, OVERLAY_LAYER, type OverlayLease } from '../../core/ui-kit/overlay-layer-manager';
import { createRedwoodButton, redwoodPrimitiveCss } from '../../core/ui-kit/redwood-primitives';
import { applySharedShadowStyles } from '../../core/ui-kit/shared-shadow-styles';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { t } from '../../ui/i18n';
import { bindStockDetailPlacement } from './detail-placement';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createStockHudDetailBody, stockDetailCardCss, type StockHudDetailModel } from './detail-card';
import { acquireInventorySession } from '../../core/inventory/service';
import { sameInventoryTransaction } from '../../core/inventory/contract';
import { createInventoryPanel, inventoryPanelCss } from '../../core/inventory/panel';
import { readStockRow } from './row-reader';

const active = new WeakMap<Document, { close: (focus: boolean) => void }>();
let themeSequence = 0;
const css = `${redwoodPrimitiveCss}${stockDetailCardCss}${inventoryPanelCss}
  .nsp-stock-details { box-sizing: border-box; padding: var(--nsp-rds-space-md); border: 1px solid var(--nsp-rds-border-divider);
    border-radius: var(--nsp-rds-radius-md); background: var(--nsp-rds-surface-base); color: var(--nsp-rds-text-primary);
    box-shadow: var(--nsp-rds-shadow-md); max-height: calc(100vh - 16px); overflow: auto; }
  .nsp-stock-details__header { display: flex; align-items: center; gap: var(--nsp-rds-space-sm); }
  .nsp-stock-details__titles { flex: 1; min-inline-size: 0; }
  .nsp-stock-details__heading { margin: 0; font: var(--nsp-rds-type-body-strong); }
  .nsp-stock-details__item { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--nsp-rds-text-secondary); font: var(--nsp-rds-type-body); }
  .nsp-stock-details__close { flex: 0 0 var(--nsp-rds-space-5xl); inline-size: var(--nsp-rds-space-5xl); }
  .nsp-stock-details__page-heading { margin: var(--nsp-rds-space-md) 0 0; padding-block-start: var(--nsp-rds-space-sm); border-block-start: 1px solid var(--nsp-rds-border-divider); font: var(--nsp-rds-type-body-strong); }
`;

/** One explicit, keyboard-accessible detail surface per document, under shared overlay ownership. */
export function attachStockHudDetails(hud: HTMLElement, trigger: HTMLButtonElement, details: StockHudDetailModel) {
  const doc = hud.ownerDocument;
  const inventory = acquireInventorySession(doc);
  let inventoryPanel: ReturnType<typeof createInventoryPanel> | undefined;
  const originalUrl = doc.location?.href;
  const originalRoot = doc.documentElement;
  const frame = doc.defaultView?.frameElement;
  let overlay: OverlayLease | undefined;
  let root: ShadowRoot | undefined;
  let panel: HTMLElement | undefined;
  let removeTheme: (() => void) | undefined;
  let removePlacement: (() => void) | undefined;
  let disposed = false;
  let rowCurrent: (() => boolean) | undefined;
  const current = () => !disposed && hud.isConnected && doc.documentElement === originalRoot && doc.location?.href === originalUrl
    && (!frame || (frame.isConnected && 'contentDocument' in frame && frame.contentDocument === doc)) && (rowCurrent?.() ?? true);
  const close = (focus: boolean) => {
    if (!overlay) return;
    const restore = focus && current() && (doc.activeElement === panel || doc.activeElement === hud);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('scroll', onScroll, true);
    doc.defaultView?.removeEventListener('resize', onResize);
    removeTheme?.(); removeTheme = undefined;
    removePlacement?.(); removePlacement = undefined;
    inventoryPanel?.destroy(); inventoryPanel = undefined;
    rowCurrent = undefined;
    overlay.release(); overlay = undefined; root = undefined; panel = undefined;
    trigger.setAttribute('aria-expanded', 'false');
    if (active.get(doc)?.close === close) active.delete(doc);
    if (restore) trigger.focus({ preventScroll: true });
  };
  function onPointerDown(event: Event) {
    const path = event.composedPath();
    if (!path.includes(hud) && (!overlay || !path.includes(overlay.host))) close(false);
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && !event.defaultPrevented && overlay?.consumeEscape(event)) {
      event.preventDefault(); close(true);
    }
  }
  function onScroll(event: Event) { if (overlay && !event.composedPath().includes(overlay.host)) close(false); }
  function onResize() { close(true); }
  function toggle(event: Event) {
    event.stopPropagation();
    if (overlay) { close(true); return; }
    if (!current()) return;
    const row = hud.closest('tr');
    const rowObservation = row ? readStockRow(row) : undefined;
    if (rowObservation && (rowObservation.stock.itemId !== details.itemId || rowObservation.stock.locationId !== details.locationId
      || rowObservation.stock.locationText !== details.location || rowObservation.stock.unitsText !== details.units
      || rowObservation.stock.locationSource !== details.locationSource
      || !sameInventoryTransaction(rowObservation.stock.inventoryTransaction, details.inventoryTransaction))) return;
    const rowContext = rowObservation?.contextKey;
    rowCurrent = row ? () => row.isConnected && readStockRow(row)?.contextKey === rowContext : undefined;
    active.get(doc)?.close(false);
    overlay = claimOverlay({ document: doc, owner: 'sales-order-quick-stock-hud', slot: 'details', layer: OVERLAY_LAYER.overlay,
      containNativeLabels: true, onRequestClose: () => close(true) });
    active.set(doc, { close });
    panel = doc.createElement('div'); panel.dataset.nspShadowSurface = 'stock-hud-details';
    root = panel.attachShadow({ mode: 'open' }); applySharedShadowStyles(root, css);
    const surface = doc.createElement('section'); surface.className = 'nsp-stock-details';
    surface.setAttribute('role', 'dialog'); surface.setAttribute('aria-modal', 'false');
    surface.setAttribute('aria-labelledby', 'nsp-stock-details-heading');
    const header = doc.createElement('div'); header.className = 'nsp-stock-details__header';
    const heading = doc.createElement('h2'); heading.className = 'nsp-stock-details__heading'; heading.id = 'nsp-stock-details-heading';
    heading.textContent = t('quickStockDetailsTitle', 'Stock details');
    const titles = doc.createElement('div'); titles.className = 'nsp-stock-details__titles'; titles.append(heading);
    if (details.itemText.trim()) {
      const item = doc.createElement('p'); item.className = 'nsp-stock-details__item'; item.id = 'nsp-stock-details-item';
      item.textContent = details.itemText; titles.append(item); surface.setAttribute('aria-describedby', item.id);
    }
    const closeButton = createRedwoodButton(doc, { label: t('close', 'Close'), icon: 'close', iconOnly: true, variant: 'ghost', className: 'nsp-stock-details__close' });
    closeButton.addEventListener('click', () => close(true)); header.append(createSvgIcon(doc, 'package', { size: 20 }), titles, closeButton);
    const pageHeading = doc.createElement('h3'); pageHeading.className = 'nsp-stock-details__page-heading';
    pageHeading.textContent = t('stockInventoryPageObservations', 'Page observations');
    const reposition = () => {
      if (!current() || !overlay || !surface.isConnected || !removePlacement) return;
      const scrollTop = surface.scrollTop;
      removePlacement?.(); removePlacement = bindStockDetailPlacement(hud, surface, overlay.host, current);
      surface.scrollTop = scrollTop;
    };
    inventoryPanel = createInventoryPanel(doc, inventory, { itemId: details.itemId || undefined, locationId: details.locationId, target: hud, scrollContainer: surface,
      transaction: details.inventoryTransaction, current: () => current() && Boolean(overlay && panel?.isConnected), onChange: reposition });
    surface.append(header, inventoryPanel.element, pageHeading, createStockHudDetailBody(doc, details)); root.append(surface); overlay.host.append(panel);
    // The portal is outside the native row/body theme ancestry. The mounted HUD
    // already mirrors that effective theme through the shared shadow binding.
    const syncTheme = () => {
      const theme = hud.getAttribute('data-theme');
      if (theme === 'dark' || theme === 'light') panel?.setAttribute('data-theme', theme);
      else panel?.removeAttribute('data-theme');
    };
    syncTheme();
    removeTheme = subscribeDomMutations(`stock-hud-detail-theme:${++themeSequence}`, syncTheme, hud, { attributeFilter: ['data-theme'] });
    void inventoryPanel.load();
    removePlacement = bindStockDetailPlacement(hud, surface, overlay.host, current);
    trigger.setAttribute('aria-expanded', 'true');
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown, true);
    doc.addEventListener('scroll', onScroll, true);
    doc.defaultView?.addEventListener('resize', onResize);
    closeButton.focus({ preventScroll: true });
  }
  trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', toggle);
  return {
    hasFocus: () => Boolean(panel && doc.activeElement === panel),
    destroy() { disposed = true; close(false); inventory.dispose(); trigger.removeEventListener('click', toggle); },
  };
}
