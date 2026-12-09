// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';
import { claimOverlay, disposeOverlayRuntime, OVERLAY_LAYER, type OverlayLease } from '../src/core/ui-kit/overlay-layer-manager';
import { cleanupStockLensHover, closeStockLensPopover, parseItemStockSummary, renderStockLensPopover } from '../src/modules/stock-lens-hover/module.entry';

const leases: OverlayLease[] = [];
function fixture() {
  document.head.innerHTML = `<style>
    .uir-label-span { display: flex; }
    .uir-field-wrapper .uir-label-span .uir-label-text { display: block; position: static; z-index: 1002; }
  </style>`;
  document.body.innerHTML = '<form id="main_form"><div class="uir-field-wrapper"><span class="uir-label-span"><div class="uir-label-text"><a href="#help">Intercompany Status</a></div></span><input value="native"></div></form>';
  return document.querySelector<HTMLElement>('.uir-label-text')!;
}
function openStock() { return renderStockLensPopover(document, parseItemStockSummary('Synthetic item')); }
function openModal() {
  const lease = claimOverlay({ document, owner: 'command-center', slot: 'test', layer: OVERLAY_LAYER.modal });
  leases.push(lease); return lease;
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
afterEach(() => {
  cleanupStockLensHover(document);
  for (const lease of leases.splice(0)) lease.release();
  document.body.replaceChildren(); document.head.replaceChildren();
});

describe('Stock Lens native label coexistence', () => {
  it('normalizes native flex labels while the real nonmodal popover is open, without moving focus or native values', () => {
    const label = fixture(), form = document.getElementById('main_form')!;
    const input = document.querySelector('input')!; input.focus();
    const before = form.outerHTML, observers = getObserverBusDiagnostics().activeSubscriptions;
    const popover = openStock();
    expect(getComputedStyle(label).zIndex).toBe('auto');
    expect(popover.parentElement?.style.zIndex).toBe('20');
    expect(popover.getAttribute('role')).toBe('region');
    expect(popover.hasAttribute('aria-modal')).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('native');
    closeStockLensPopover(document);
    expect(form.outerHTML).toBe(before);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers);
  });

  it.each([
    ['stock-first', 'stock-first'], ['stock-first', 'modal-first'],
    ['modal-first', 'stock-first'], ['modal-first', 'modal-first'],
  ] as const)('shares the native-label lease independently of the stock theme when opening %s and closing %s', (openOrder, closeOrder) => {
    const label = fixture(), before = document.getElementById('main_form')!.outerHTML;
    const observers = getObserverBusDiagnostics().activeSubscriptions;
    const firstModal = openOrder === 'modal-first' ? openModal() : undefined;
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers + (firstModal ? 1 : 0));
    openStock();
    // One native-label observer is shared by both overlays; Stock Lens also
    // owns one theme observer, released when its own panel closes.
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers + 2);
    const modal = firstModal ?? openModal();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers + 2);
    if (closeOrder === 'stock-first') closeStockLensPopover(document); else modal.release();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers + (closeOrder === 'stock-first' ? 1 : 2));
    expect(getComputedStyle(label).zIndex).toBe('auto');
    if (closeOrder === 'stock-first') modal.release(); else closeStockLensPopover(document);
    expect(document.getElementById('main_form')!.outerHTML).toBe(before);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers);
  });

  it('requires explicit admission outside modals and preserves independent duplicate references', () => {
    const label = fixture();
    const options = { document, owner: 'floating-inspector', slot: 'test', layer: OVERLAY_LAYER.overlay };
    const ordinary = claimOverlay(options); leases.push(ordinary);
    expect(getComputedStyle(label).zIndex).toBe('1002');
    expect(() => claimOverlay({ ...options, containNativeLabels: true })).toThrow('different contract');
    ordinary.release();
    const first = claimOverlay({ ...options, containNativeLabels: true });
    const second = claimOverlay({ ...options, containNativeLabels: true }); leases.push(first, second);
    first.release();
    expect(getComputedStyle(label).zIndex).toBe('auto');
    second.release();
    expect(getComputedStyle(label).zIndex).toBe('1002');
  });

  it.each(['escape', 'click-away'] as const)('restores labels after %s without native input events or popup mutations', mode => {
    const label = fixture(), form = document.getElementById('main_form')!;
    const popup = document.createElement('div'); popup.setAttribute('role', 'menu');
    popup.append(label.parentElement!.parentElement!.cloneNode(true)); form.append(popup);
    const before = form.outerHTML, nativePopup = popup.outerHTML;
    let nativeEvents = 0;
    form.addEventListener('input', () => { nativeEvents++; });
    form.addEventListener('change', () => { nativeEvents++; });
    openStock();
    expect(getComputedStyle(label).zIndex).toBe('auto');
    expect(popup.outerHTML).toBe(nativePopup);
    if (mode === 'escape') document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    else document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();
    expect(form.outerHTML).toBe(before);
    expect(nativeEvents).toBe(0);
  });

  it('preserves a later native inline takeover while Stock Lens and a modal coexist', async () => {
    const label = fixture(); openStock(); const modal = openModal();
    label.style.setProperty('z-index', '1005', 'important');
    await flush(); await flush();
    modal.release(); closeStockLensPopover(document);
    expect(label.style.zIndex).toBe('1005');
    expect(label.style.getPropertyPriority('z-index')).toBe('important');
    expect(label.hasAttribute('data-nsp-overlay-native-label')).toBe(false);
  });

  it('releases the shared native leases on runtime invalidation with only Stock Lens open', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<form id="main_form"><div class="uir-field-wrapper"><span class="uir-label-span" style="display:flex"><div class="uir-label-text" style="position:static;z-index:1002!important">Field</div></span></div></form>';
    const label = doc.querySelector<HTMLElement>('.uir-label-text')!;
    const observers = getObserverBusDiagnostics().activeSubscriptions;
    renderStockLensPopover(doc, parseItemStockSummary('Synthetic item'));
    expect(label.style.zIndex).toBe('auto');
    disposeOverlayRuntime(doc); cleanupStockLensHover(doc);
    await flush();
    expect(label.style.zIndex).toBe('1002');
    expect(label.style.getPropertyPriority('z-index')).toBe('important');
    expect(label.hasAttribute('data-nsp-overlay-native-label')).toBe(false);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(observers);
  });
});
