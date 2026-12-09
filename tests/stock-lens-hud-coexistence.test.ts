// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachStockLensTriggers, cleanupStockLensHover, renderStockLensPopover } from '../src/modules/stock-lens-hover/module.entry';
import { renderStockHudElement, removeStockHud } from '../src/modules/sales-order-quick-stock-hud/presentation';
import { evaluateStockHud } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';

const huds: HTMLElement[] = [];
const cell = (id = 'a') => document.querySelector<HTMLTableCellElement>(`#row-${id} > td`)!;
const link = (id = 'a') => cell(id).querySelector<HTMLAnchorElement>('a')!;
const panel = () => document.getElementById('nsp-stock-lens-popover');
const hover = (target: HTMLElement) => target.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
const settle = () => vi.advanceTimersByTimeAsync(30);
function mount(target: HTMLElement = cell(), unknown = false) {
  const hud = renderStockHudElement(target.ownerDocument, evaluateStockHud({ itemId: '', itemText: 'Widget', quantityRequested: 3, quantityAvailable: unknown ? undefined : 17 }));
  target.append(hud); huds.push(hud); return hud;
}
beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '<input id="native-input" value="native value"><table id="item_splits"><tbody><tr id="row-a"><td class="uir-item-name" title="Native cell hint"><a href="/app/common/item/item.nl?id=101" title="Native Item preview">Widget</a></td><td id="other-cell">Other</td></tr><tr id="row-b"><td class="uir-item-name"><a href="/app/common/item/item.nl?id=102">Widget</a></td><td>Other</td></tr></tbody></table>';
});
afterEach(() => {
  cleanupStockLensHover(document); for (const hud of huds.splice(0)) removeStockHud(hud);
  document.body.replaceChildren(); resetObserverBus(); vi.useRealTimers(); vi.restoreAllMocks();
});

describe('Stock HUD and label-only Stock Lens coexistence', () => {
  it('removes both long HUD titles while retaining accessible explicit details and native preview titles', () => {
    const nativeCellTitle = cell().title; const nativeLinkTitle = link().title; const hud = mount();
    const root = hud.shadowRoot!; const control = root.querySelector<HTMLButtonElement>('[data-stock-trigger]')!;
    expect(root.querySelector('[title]')).toBeNull(); expect(control.type).toBe('button');
    expect(control.getAttribute('aria-label')).toContain('Show stock details');
    expect(root.querySelector('[data-stock-value]')?.textContent).toBe('17');
    control.focus(); control.click();
    const detail = document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')!.shadowRoot!;
    expect(detail.querySelector('[role="dialog"]')).not.toBeNull(); expect(detail.textContent).toContain('server stock');
    detail.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
    expect(root.activeElement).toBe(control); expect(cell().title).toBe(nativeCellTitle); expect(link().title).toBe(nativeLinkTitle);
  });
  it.each(['HUD first', 'Lens first'] as const)('suppresses cell and link hover in either activation order: %s', order => {
    if (order === 'HUD first') mount(); attachStockLensTriggers(document); if (order === 'Lens first') mount();
    hover(cell()); expect(panel()).toBeNull(); hover(link()); expect(panel()).toBeNull();
  });
  it('preserves native click default, propagation, href and current input selection on the shared cell', () => {
    mount(); attachStockLensTriggers(document, { triggerMode: 'click' });
    const input = document.querySelector<HTMLInputElement>('#native-input')!; input.focus(); input.setSelectionRange(2, 5);
    const nativeListener = vi.fn(); document.body.addEventListener('click', nativeListener, { once: true });
    const href = link().getAttribute('href'); const event = new MouseEvent('click', { bubbles: true, cancelable: true }); link().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false); expect(nativeListener).toHaveBeenCalledOnce(); expect(panel()).toBeNull();
    expect(link().getAttribute('href')).toBe(href); expect(document.activeElement).toBe(input); expect(input.value).toBe('native value');
    expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(5);
  });
  it('reevaluates unknown HUD presence, replacement and removal without reattaching Lens', () => {
    attachStockLensTriggers(document); const first = mount(cell(), true); hover(link()); expect(panel()).toBeNull();
    removeStockHud(first); const replacement = mount(); hover(link()); expect(panel()).toBeNull();
    removeStockHud(replacement); hover(link()); expect(panel()?.shadowRoot?.querySelector('.nsp-stock-title')?.textContent).toContain('Widget');
  });
  it.each(['other cell', 'other row', 'nested table', 'owned wrapper', 'wrong markers', 'other document'] as const)('does not share HUD ownership through %s', kind => {
    if (kind === 'other cell') mount(document.getElementById('other-cell')!);
    if (kind === 'other row') mount(cell('b'));
    if (kind === 'nested table') { const nested = document.createElement('table'); nested.innerHTML = '<tr><td></td></tr>'; cell().append(nested); mount(nested.querySelector('td')!); }
    if (kind === 'owned wrapper') { const wrapper = document.createElement('div'); wrapper.dataset.nspInjected = 'synthetic'; cell().append(wrapper); mount(wrapper); }
    if (kind === 'wrong markers') mount().dataset.nspShadowSurface = 'other-module';
    if (kind === 'other document') { const frame = document.createElement('iframe'); document.body.append(frame); mount(frame.contentDocument!.body); }
    attachStockLensTriggers(document); hover(link()); expect(panel()).not.toBeNull();
  });
  it('leaves a body-level item label independent of a table HUD', () => {
    mount(); const label = document.createElement('span'); label.id = 'item_display_body'; label.textContent = 'Widget'; document.body.append(label);
    attachStockLensTriggers(document); hover(label); expect(panel()).not.toBeNull();
  });
  it('closes an already open label-only panel when its own HUD appears without stealing focus', async () => {
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    attachStockLensTriggers(document); hover(link()); expect(panel()).not.toBeNull();
    const cellWatch = observe.mock.calls.find(([target, options]) => target === cell() && options?.subtree === false);
    expect(cellWatch?.[1]).toMatchObject({ childList: true, subtree: false }); expect(cellWatch?.[1]?.attributes).not.toBe(true);
    const input = document.querySelector<HTMLInputElement>('#native-input')!; input.focus(); input.setSelectionRange(2, 5);
    mount(); await settle(); expect(panel()).toBeNull(); expect(document.activeElement).toBe(input); expect(input.selectionEnd).toBe(5);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('does not let an old panel callback close a newer panel for another row', async () => {
    attachStockLensTriggers(document); hover(link()); const old = panel(); mount(); hover(link('b')); const next = panel();
    expect(next).not.toBe(old); await settle(); expect(panel()).toBe(next); expect(next?.isConnected).toBe(true);
  });
  it('does not close a panel if its briefly added HUD was removed before observer delivery', async () => {
    attachStockLensTriggers(document); hover(link()); const original = panel(); const hud = mount(); removeStockHud(hud);
    await settle(); expect(panel()).toBe(original);
  });
  it('preserves explicitly supplied observations and the HUD when Lens is disabled', async () => {
    const hud = mount();
    const observed = renderStockLensPopover(document, { itemId: '101', itemNumber: 'Widget', locations: [], totalAvailable: 0, provenance: { source: 'netsuite-dom', state: 'estimated' } }, undefined, {}, link());
    const replacement = mount(); removeStockHud(hud); await settle(); expect(panel()).toBe(observed);
    cleanupStockLensHover(document); expect(replacement.isConnected).toBe(true); expect(panel()).toBeNull();
    expect(link().getAttribute('href')).toBe('/app/common/item/item.nl?id=101');
  });
  it('preserves an open HUD detail while disabling Lens for another row', () => {
    const hud = mount(); hud.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!.click();
    const detail = document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]');
    attachStockLensTriggers(document); hover(link('b')); expect(panel()).not.toBeNull();
    cleanupStockLensHover(document); expect(detail?.isConnected).toBe(true); expect(hud.isConnected).toBe(true);
  });
  it('does not observe descendant noise or retain a cell watcher after Lens cleanup', async () => {
    attachStockLensTriggers(document); hover(link()); const original = panel();
    link().append(document.createElement('span')); await settle(); expect(panel()).toBe(original);
    cleanupStockLensHover(document); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    mount(); await settle(); expect(panel()).toBeNull();
  });
});
