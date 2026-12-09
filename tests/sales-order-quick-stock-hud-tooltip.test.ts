// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderStockHudElement, removeStockHud } from '../src/modules/sales-order-quick-stock-hud/presentation';
import { evaluateStockHud } from '../src/modules/sales-order-quick-stock-hud/stock-calculator';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';

const rect = (x: number, y: number, width: number, height: number) => new DOMRect(x, y, width, height);
let hud: HTMLElement;
let anchor: DOMRect;
let height: number;
const control = () => hud.shadowRoot!.querySelector<HTMLButtonElement>('[data-stock-trigger]')!;
const host = () => document.querySelector<HTMLElement>('[data-nsp-overlay-owner="sales-order-quick-stock-hud"]')!;
const surface = () => document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')!.shadowRoot!.querySelector<HTMLElement>('[role="dialog"]')!;
const position = () => ({ left: Number.parseFloat(host().style.left), top: Number.parseFloat(host().style.top) });
const measuredHeight = (element: HTMLElement) => Math.min(height, Number.parseFloat(element.style.maxHeight) || height);
const panelRect = () => rect(position().left, position().top, Number.parseFloat(surface().style.width), measuredHeight(surface()));
const overlap = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
function tooltip(bounds = rect(43, 700, 40.234375, 23)) {
  const element = document.createElement('div'); element.className = 'uir-machine-tooltip';
  element.style.cssText = 'position:fixed;z-index:1001;top:700px;left:43px;max-height:23px';
  element.innerHTML = '<div class="uir-machine-tooltip-body"><div class="uir-machine-tooltip-text">Item</div></div>';
  document.body.append(element);
  const geometry = vi.fn(() => bounds);
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: geometry });
  return { element, geometry, bounds };
}
function recordPreview(bounds = rect(35, 635, 361, 339)) {
  const element = document.createElement('div');
  // Sanitized native UIF shape; deliberately no legacy machine-tooltip class.
  element.id = 'uif-synthetic-preview'; element.className = 'uif-synthetic';
  for (const [name, value] of Object.entries({ role: 'tooltip', 'aria-modal': 'false', 'data-role': 'tooltip',
    'data-state': 'floating', 'data-anchor': 'true', 'data-style': 'popover', 'data-widget': 'Popover', 'data-size': 'default' })) {
    element.setAttribute(name, value);
  }
  element.style.cssText = 'position:absolute;z-index:1100;left:35px;top:635px;width:361px;height:339px';
  element.innerHTML = '<h2>Example item</h2><dl><dt>Item type</dt><dd>Inventory item</dd></dl>';
  document.body.append(element);
  const geometry = vi.fn(() => bounds);
  Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: geometry });
  return { element, geometry, bounds };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('innerWidth', 1000); vi.stubGlobal('innerHeight', 900);
  document.body.replaceChildren(); anchor = rect(35, 848.6875, 65, 20); height = 250;
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this === hud) return anchor;
    if (this.matches('.nsp-stock-details')) return rect(0, 0, Number.parseFloat(this.style.width), measuredHeight(this));
    return original.call(this);
  });
  hud = renderStockHudElement(document, evaluateStockHud({ itemId: '', itemText: 'Synthetic', quantityAvailable: 17, quantityRequested: 3 }));
  document.body.append(hud);
});
afterEach(() => {
  removeStockHud(hud); document.body.replaceChildren(); resetObserverBus(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
});

describe('Stock HUD detail avoids native tooltips and record previews', () => {
  it('avoids the late UIF record preview, follows replacement and restores placement without native writes', async () => {
    vi.stubGlobal('innerHeight', 1080); height = 828; anchor = rect(35, 1000, 65, 20);
    control().click(); const originalPosition = position();
    const close = surface().querySelector<HTMLButtonElement>('button')!; close.focus();
    const focused = (surface().getRootNode() as ShadowRoot).activeElement;
    const native = recordPreview(); const markup = native.element.outerHTML;
    expect(overlap(panelRect(), native.bounds)).toBe(true);
    await vi.advanceTimersByTimeAsync(40);
    expect(overlap(panelRect(), native.bounds)).toBe(false);
    expect(native.element.outerHTML).toBe(markup); expect(native.element.style.zIndex).toBe('1100');
    expect((surface().getRootNode() as ShadowRoot).activeElement).toBe(focused);
    const replacement = recordPreview(rect(380, 500, 361, 339)); replacement.element.id = 'uif-another-generated-id';
    native.element.replaceWith(replacement.element); const replacementMarkup = replacement.element.outerHTML;
    await vi.advanceTimersByTimeAsync(40);
    expect(overlap(panelRect(), replacement.bounds)).toBe(false); expect(replacement.element.outerHTML).toBe(replacementMarkup);
    native.geometry.mockClear(); native.element.style.top = '1px'; await vi.advanceTimersByTimeAsync(40);
    expect(native.geometry).not.toHaveBeenCalled();
    replacement.element.hidden = true; await vi.advanceTimersByTimeAsync(40); expect(position()).toEqual(originalPosition);
    replacement.element.hidden = false; await vi.advanceTimersByTimeAsync(40); expect(overlap(panelRect(), replacement.bounds)).toBe(false);
    replacement.element.remove(); await vi.advanceTimersByTimeAsync(40); expect(position()).toEqual(originalPosition);
    close.click(); expect(hud.shadowRoot!.activeElement).toBe(control());
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it.each(['existing', 'incomplete', 'owned', 'nested'] as const)('admits only the observed direct-body record preview shape: %s', kind => {
    const native = recordPreview(rect(35, 600, 361, 250));
    if (kind === 'incomplete') native.element.removeAttribute('data-widget');
    if (kind === 'owned') native.element.dataset.nspInjected = 'synthetic';
    if (kind === 'nested') { const wrapper = document.createElement('section'); document.body.append(wrapper); wrapper.append(native.element); }
    control().click();
    if (kind === 'existing') expect(overlap(panelRect(), native.bounds)).toBe(false);
    else { expect(position()).toEqual({ left: 35, top: 594.6875 }); expect(native.geometry).not.toHaveBeenCalled(); }
  });
  it('tracks an offscreen unanchored UIF preview through later promotion and reuse', async () => {
    control().click(); const initialPosition = position();
    const native = recordPreview(rect(35, 600, 361, 250));
    const offscreen = rect(-10000, -10000, 361, 250);
    native.element.setAttribute('data-anchor', 'false');
    native.geometry.mockReturnValue(offscreen);
    native.element.style.cssText = 'left:-10000px;top:-10000px;z-index:0';
    const pendingMarkup = native.element.outerHTML;
    // Deliver the insertion while still unanchored. A synchronous promotion
    // before mutation delivery would miss the actual native lifecycle defect.
    await vi.advanceTimersByTimeAsync(40);
    expect(position()).toEqual(initialPosition); expect(native.element.outerHTML).toBe(pendingMarkup);
    const subscriptions = getObserverBusDiagnostics().activeSubscriptions;
    for (let cycle = 0; cycle < 2; cycle++) {
      native.geometry.mockReturnValue(native.bounds);
      native.element.setAttribute('data-anchor', 'true');
      native.element.style.cssText = 'left:35px;top:600px;z-index:1100';
      const visibleMarkup = native.element.outerHTML;
      await vi.advanceTimersByTimeAsync(40);
      expect(overlap(panelRect(), native.bounds)).toBe(false);
      expect(native.element.outerHTML).toBe(visibleMarkup);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptions);
      native.element.setAttribute('data-anchor', 'false');
      native.geometry.mockReturnValue(offscreen);
      native.element.style.cssText = 'left:-10000px;top:-10000px;z-index:0';
      await vi.advanceTimersByTimeAsync(40);
      expect(position()).toEqual(initialPosition);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptions);
    }
    native.element.remove(); await vi.advanceTimersByTimeAsync(40);
    surface().querySelector<HTMLButtonElement>('button')!.click();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); expect(vi.getTimerCount()).toBe(0);
  });
  it('stops treating a UIF node as native when its admission attributes change', async () => {
    const native = recordPreview(rect(35, 600, 361, 250)); control().click();
    expect(overlap(panelRect(), native.bounds)).toBe(false);
    native.element.setAttribute('data-widget', 'Unrelated'); await vi.advanceTimersByTimeAsync(40);
    expect(position()).toEqual({ left: 35, top: 594.6875 });
    native.geometry.mockClear(); native.element.style.top = '1px'; await vi.advanceTimersByTimeAsync(40);
    expect(native.geometry).not.toHaveBeenCalled();
  });
  it('avoids the observed fixed tooltip rectangle without changing native markup or layer', () => {
    const native = tooltip(); const original = native.element.outerHTML;
    control().click();
    expect(overlap(panelRect(), native.bounds)).toBe(false);
    expect(position()).toEqual({ left: 87.234375, top: 594.6875 });
    expect(native.element.outerHTML).toBe(original); expect(native.element.style.zIndex).toBe('1001');
    expect(host().style.zIndex).toBe('20'); expect(host().hasAttribute('popover')).toBe(false);
  });
  it.each(['absent', 'hidden', 'display', 'visibility', 'aria', 'transparent', 'outside', 'zero', 'separate'] as const)('preserves the normal placement for a tooltip that is %s', kind => {
    if (kind !== 'absent') {
      const native = tooltip(kind === 'outside' ? rect(1200, 700, 40, 23) : kind === 'zero' ? rect(43, 700, 0, 0) : kind === 'separate' ? rect(500, 200, 40, 23) : undefined);
      if (kind === 'hidden') native.element.hidden = true;
      if (kind === 'display') native.element.style.display = 'none';
      if (kind === 'visibility') native.element.style.visibility = 'hidden';
      if (kind === 'aria') native.element.setAttribute('aria-hidden', 'true');
      if (kind === 'transparent') native.element.style.opacity = '0';
    }
    control().click(); expect(position()).toEqual({ left: 35, top: 594.6875 });
  });
  it('uses a free in-viewport position when several native tooltip rectangles conflict', () => {
    const obstacles = [tooltip(), tooltip(rect(85, 595, 360, 95)), tooltip(rect(0, 440, 1000, 120))];
    control().click(); const placed = panelRect();
    expect(obstacles.every(native => !overlap(placed, native.bounds))).toBe(true);
    expect(placed.left).toBeGreaterThanOrEqual(8); expect(placed.right).toBeLessThanOrEqual(992);
    expect(placed.top).toBeGreaterThanOrEqual(8); expect(placed.bottom).toBeLessThanOrEqual(892);
  });
  it('does not move a normally placed detail when native rectangles merely touch its edge', () => {
    tooltip(rect(515, 700, 40, 23)); control().click();
    expect(position()).toEqual({ left: 35, top: 594.6875 });
  });
  it.each(['horizontal', 'vertical'] as const)('uses a narrow free %s corridor even without the preferred margin', direction => {
    const obstacles = direction === 'horizontal'
      ? [tooltip(rect(0, 0, 100, 900)), tooltip(rect(582, 0, 418, 900))]
      : [tooltip(rect(0, 0, 1000, 200)), tooltip(rect(0, 452, 1000, 448))];
    control().click(); const placed = panelRect();
    expect(obstacles.every(native => !overlap(placed, native.bounds))).toBe(true);
    if (direction === 'horizontal') expect(placed.left).toBe(100);
    else expect(placed.top).toBe(202);
    expect(placed.right).toBeLessThanOrEqual(992); expect(placed.bottom).toBeLessThanOrEqual(892);
  });
  it('ignores a tooltip hidden by an ancestor opacity at opening without changing native styles', () => {
    const native = tooltip(); const wrapper = document.createElement('div'); wrapper.style.opacity = '0';
    document.body.append(wrapper); wrapper.append(native.element); const original = wrapper.outerHTML;
    control().click(); expect(position()).toEqual({ left: 35, top: 594.6875 });
    expect(wrapper.outerHTML).toBe(original);
  });
  it('repositions for late geometry or visibility changes of an already present tooltip', async () => {
    const native = tooltip(); native.element.hidden = true;
    control().click(); expect(position().left).toBe(35);
    native.element.hidden = false; await vi.advanceTimersByTimeAsync(40);
    expect(overlap(panelRect(), native.bounds)).toBe(false);
    native.geometry.mockReturnValue(rect(500, 0, 40, 23)); native.element.style.top = '0px';
    await vi.advanceTimersByTimeAsync(40); expect(position()).toEqual({ left: 35, top: 594.6875 });
  });
  it('retains the mobile placement and width if no collision-free space exists', () => {
    vi.stubGlobal('innerWidth', 280); vi.stubGlobal('innerHeight', 300); anchor = rect(20, 270, 65, 20);
    const native = tooltip(rect(0, 0, 280, 300)); const original = native.element.outerHTML;
    control().click(); expect(surface().style.width).toBe('264px'); expect(position()).toEqual({ left: 8, top: 16 });
    expect(native.element.outerHTML).toBe(original); expect(panelRect().right).toBe(272);
  });
  it('stays within a narrow viewport when vertical avoidance is possible', () => {
    vi.stubGlobal('innerWidth', 280); height = 150; anchor = rect(20, 300, 65, 20);
    const native = tooltip(rect(10, 360, 260, 23)); control().click();
    expect(overlap(panelRect(), native.bounds)).toBe(false); expect(panelRect().left).toBe(8); expect(panelRect().right).toBe(272);
  });
  it('reduces a tall mobile card for a late replacement and restores its natural height on removal', async () => {
    vi.stubGlobal('innerWidth', 320); height = 834; anchor = rect(20, 230, 65, 20);
    control().click(); const initialPosition = position();
    const close = surface().querySelector<HTMLButtonElement>('button')!; close.focus();
    const focused = (surface().getRootNode() as ShadowRoot).activeElement;
    const previous = tooltip(rect(16, 28, 40.234375, 23)); await vi.advanceTimersByTimeAsync(40);
    expect(panelRect().height).toBe(834); expect(position().top).toBe(55);
    const next = tooltip(rect(16, 75, 40.234375, 23)); previous.element.replaceWith(next.element);
    const nativeMarkup = next.element.outerHTML; await vi.advanceTimersByTimeAsync(40);
    expect(surface().style.maxHeight).toBe('790px'); expect(position().top).toBe(102);
    expect(panelRect().height).toBe(790); expect(overlap(panelRect(), next.bounds)).toBe(false);
    expect((surface().getRootNode() as ShadowRoot).activeElement).toBe(focused);
    surface().scrollTop = 23; next.element.classList.add('native-update'); await vi.advanceTimersByTimeAsync(40);
    expect(surface().scrollTop).toBe(23); expect(panelRect().bottom).toBe(892);
    expect(next.element.outerHTML).toBe(nativeMarkup.replace('uir-machine-tooltip', 'uir-machine-tooltip native-update'));
    next.element.remove(); await vi.advanceTimersByTimeAsync(40);
    expect(surface().style.maxHeight).toBe(''); expect(panelRect().height).toBe(834); expect(position()).toEqual(initialPosition);
    expect((surface().getRootNode() as ShadowRoot).activeElement).toBe(focused);
  });
  it('finds a usable reduced band around several tooltips without accepting a tiny strip', () => {
    vi.stubGlobal('innerWidth', 320); height = 834; anchor = rect(20, 230, 65, 20);
    const natives = [tooltip(rect(0, 0, 320, 100)), tooltip(rect(0, 600, 320, 100))];
    control().click(); expect(panelRect().height).toBe(492); expect(position().top).toBe(104);
    expect(natives.every(native => !overlap(panelRect(), native.bounds))).toBe(true);
  });
  it('rejects a reduced placement if measured layout does not honor its height limit', async () => {
    vi.stubGlobal('innerWidth', 320); height = 834; anchor = rect(20, 230, 65, 20);
    control().click(); const originalPosition = position();
    vi.spyOn(surface(), 'getBoundingClientRect').mockImplementation(() => rect(0, 0, 304, 834));
    tooltip(rect(16, 75, 40.234375, 23)); await vi.advanceTimersByTimeAsync(40);
    expect(surface().style.maxHeight).toBe(''); expect(position()).toEqual(originalPosition);
  });
  it('cancels pending tooltip placement and subscriptions when disabled', async () => {
    const native = tooltip(); control().click(); native.element.style.top = '705px';
    await vi.advanceTimersByTimeAsync(0); expect(vi.getTimerCount()).toBe(1);
    removeStockHud(hud); await vi.advanceTimersByTimeAsync(100);
    expect(document.querySelector('[data-nsp-shadow-surface="stock-hud-details"]')).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); expect(vi.getTimerCount()).toBe(0);
    expect(native.element.style.top).toBe('705px'); expect(native.element.style.zIndex).toBe('1001');
  });
  it('bounds layout reads to eight existing native tooltips even on a malformed page', () => {
    const natives = Array.from({ length: 12 }, () => tooltip(rect(1200, 700, 40, 23)));
    control().click();
    expect(natives.slice(0, 8).every(native => native.geometry.mock.calls.length === 1)).toBe(true);
    expect(natives.slice(8).every(native => native.geometry.mock.calls.length === 0)).toBe(true);
    expect(position()).toEqual({ left: 35, top: 594.6875 });
  });
  it('discovers a native tooltip appended directly to body after opening and restores position on removal', async () => {
    control().click(); expect(position().left).toBe(35);
    const native = tooltip(); const original = native.element.outerHTML; await vi.advanceTimersByTimeAsync(40);
    expect(position().left).toBe(87.234375); expect(overlap(panelRect(), native.bounds)).toBe(false);
    expect(native.element.outerHTML).toBe(original);
    native.element.remove(); await vi.advanceTimersByTimeAsync(40);
    expect(position()).toEqual({ left: 35, top: 594.6875 });
  });
  it('releases a removed tooltip and watches its replacement instead', async () => {
    const previous = tooltip(); control().click();
    const replacement = tooltip(rect(100, 700, 40, 23)); previous.element.replaceWith(replacement.element);
    await vi.advanceTimersByTimeAsync(40); expect(position().left).toBe(144);
    previous.geometry.mockClear(); previous.element.style.top = '100px'; await vi.advanceTimersByTimeAsync(40);
    expect(previous.geometry).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    replacement.element.hidden = true; await vi.advanceTimersByTimeAsync(40); expect(position().left).toBe(35);
  });
  it('ignores deep mutations, body attributes and direct owned tooltip-shaped nodes', async () => {
    const wrapper = document.createElement('section'); document.body.append(wrapper);
    const native = tooltip(rect(800, 0, 40, 23)); control().click(); native.geometry.mockClear();
    wrapper.innerHTML = '<div class="uir-machine-tooltip"><div class="uir-machine-tooltip-body">Deep native-shaped noise</div></div>';
    const owned = document.createElement('div'); owned.className = 'uir-machine-tooltip'; owned.dataset.nspInjected = 'synthetic';
    document.body.append(owned); document.body.classList.add('native-body-state');
    wrapper.firstElementChild!.setAttribute('style', 'left:43px'); await vi.advanceTimersByTimeAsync(40);
    expect(native.geometry).not.toHaveBeenCalled(); expect(position().left).toBe(35); expect(vi.getTimerCount()).toBe(0);
    document.body.classList.remove('native-body-state');
  });
  it('coalesces a burst of late additions and promotes the next bounded candidate when one is removed', async () => {
    control().click(); const baselineSubscriptions = getObserverBusDiagnostics().activeSubscriptions;
    const natives = Array.from({ length: 12 }, () => tooltip(rect(1200, 700, 40, 23)));
    await vi.advanceTimersByTimeAsync(40);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baselineSubscriptions + 8);
    expect(natives.slice(0, 8).every(native => native.geometry.mock.calls.length === 1)).toBe(true);
    expect(natives.slice(8).every(native => native.geometry.mock.calls.length === 0)).toBe(true);
    natives[0].element.remove(); await vi.advanceTimersByTimeAsync(40);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baselineSubscriptions + 8);
    expect(natives[8].geometry).toHaveBeenCalledTimes(1); expect(natives[9].geometry).not.toHaveBeenCalled();
    natives[0].geometry.mockClear(); natives[0].element.style.top = '1px'; await vi.advanceTimersByTimeAsync(40);
    expect(natives[0].geometry).not.toHaveBeenCalled();
  });
  it.each(['close', 'disable'] as const)('disconnects late discovery and pending placement on %s', async action => {
    const observe = vi.spyOn(window.MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(window.MutationObserver.prototype, 'disconnect');
    control().click(); const native = tooltip(); await vi.advanceTimersByTimeAsync(0);
    const discoveryIndex = observe.mock.calls.findIndex(([target, options]) => target === document.body && options?.subtree === false);
    expect(discoveryIndex).toBeGreaterThanOrEqual(0);
    expect(observe.mock.calls[discoveryIndex][1]).toMatchObject({ childList: true, subtree: false });
    expect(observe.mock.calls[discoveryIndex][1]?.attributes).not.toBe(true);
    const discovery = observe.mock.contexts[discoveryIndex];
    expect(vi.getTimerCount()).toBe(1);
    if (action === 'close') surface().querySelector<HTMLButtonElement>('button')!.click(); else removeStockHud(hud);
    expect(disconnect.mock.contexts).toContain(discovery);
    await vi.advanceTimersByTimeAsync(40); const later = tooltip(); native.element.style.top = '701px';
    await vi.advanceTimersByTimeAsync(40);
    expect(later.geometry).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });
  it('stops treating a tracked container as native when an extension takes ownership', async () => {
    const native = tooltip(); control().click(); expect(position().left).toBe(87.234375);
    native.element.dataset.nspInjected = 'synthetic'; await vi.advanceTimersByTimeAsync(40);
    expect(position().left).toBe(35); native.geometry.mockClear(); native.element.style.top = '701px';
    await vi.advanceTimersByTimeAsync(40); expect(native.geometry).not.toHaveBeenCalled();
  });
});
