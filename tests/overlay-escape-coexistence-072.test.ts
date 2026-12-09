// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { claimOverlay, disposeOverlayRuntime, OVERLAY_LAYER, OVERLAY_TOP_LAYER, type OverlayLease } from '../src/core/ui-kit/overlay-layer-manager';
import { cleanupStockLensHover, renderStockLensPopover, parseItemStockSummary } from '../src/modules/stock-lens-hover/module.entry';
import { unmountGlTriggerButton, openGlDrawer } from '../src/modules/gl-impact-quick-view/module.entry';

const cleanups: Array<() => void> = [];
const leases: OverlayLease[] = [];
const docs: Document[] = [];
const page = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
function escape(doc: Document = document, target: EventTarget = doc, cancelable = true): KeyboardEvent {
  const event = new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable });
  target.dispatchEvent(event); return event;
}
function listen(doc: Document, handler: (event: KeyboardEvent) => void): void {
  doc.addEventListener('keydown', handler, true); cleanups.push(() => doc.removeEventListener('keydown', handler, true));
}
function lease(owner: string, options: Partial<Parameters<typeof claimOverlay>[0]> = {}): OverlayLease {
  const result = claimOverlay({ document, owner, slot: 'surface', layer: OVERLAY_LAYER.overlay, onRequestClose: () => undefined, ...options });
  leases.push(result); return result;
}
function stock(doc = document, trigger?: HTMLElement): HTMLElement { return renderStockLensPopover(doc, parseItemStockSummary('Widget'), undefined, {}, trigger); }
function childDocument(): Document { const frame = document.createElement('iframe'); document.body.append(frame); const doc = frame.contentDocument!; Object.defineProperty(doc.defaultView!, 'frameElement', { configurable: true, value: frame }); docs.push(doc); return doc; }
function nativePopoverFixture(): { show: ReturnType<typeof vi.fn>; hide: ReturnType<typeof vi.fn> } {
  const proto = window.HTMLElement.prototype;
  const originalShow = Object.getOwnPropertyDescriptor(proto, 'showPopover'); const originalHide = Object.getOwnPropertyDescriptor(proto, 'hidePopover');
  const show = vi.fn(); const hide = vi.fn();
  Object.defineProperty(proto, 'showPopover', { configurable: true, value: show }); Object.defineProperty(proto, 'hidePopover', { configurable: true, value: hide });
  cleanups.push(() => { if (originalShow) Object.defineProperty(proto, 'showPopover', originalShow); else Reflect.deleteProperty(proto, 'showPopover'); if (originalHide) Object.defineProperty(proto, 'hidePopover', originalHide); else Reflect.deleteProperty(proto, 'hidePopover'); });
  return { show, hide };
}
beforeEach(() => { (window as unknown as HappyWindow).happyDOM.setURL(page); document.body.innerHTML = '<button id="native">Native control</button>'; });
afterEach(() => { cleanupStockLensHover(document); unmountGlTriggerButton(document, document); docs.splice(0).forEach(doc => { cleanupStockLensHover(doc); unmountGlTriggerButton(doc, doc); }); leases.splice(0).forEach(lease => lease.release()); cleanups.splice(0).reverse().forEach(cleanup => cleanup()); vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('stable shared Escape ownership 072', () => {
  it.each([true, false])('keeps the higher nonmodal owner when its listener precedes Stock=%s', beforeStock => {
    let top!: OverlayLease; let closed = 0;
    const onEscape = (event: KeyboardEvent) => { if (top.consumeEscape(event)) { closed++; top.release(); } };
    if (beforeStock) listen(document, onEscape);
    const popover = stock(); top = lease('higher', { depth: 1 });
    if (!beforeStock) listen(document, onEscape);
    const event = escape(); expect(closed).toBe(1); expect(event.defaultPrevented).toBe(false); expect(popover.isConnected).toBe(true);
    escape(); expect(popover.isConnected).toBe(false); expect(closed).toBe(1);
  });
  it.each([true, false])('equal-layer claims use stable claim order, other first=%s', otherFirst => {
    let other!: OverlayLease; let closed = 0;
    listen(document, event => { if (other.consumeEscape(event)) { closed++; other.release(); } });
    if (otherFirst) other = lease('equal');
    const popover = stock(); if (!otherFirst) other = lease('equal');
    escape(); expect(popover.isConnected).toBe(!otherFirst); expect(closed).toBe(otherFirst ? 0 : 1);
    escape(); expect(popover.isConnected).toBe(false); expect(closed).toBe(1);
  });
  it.each([true, false])('preexisting listener release cannot transfer the captured event, cancelable=%s', cancelable => {
    let top!: OverlayLease; listen(document, event => { if (event.key === 'Escape') top.release(); });
    const popover = stock(); top = lease('legacy-top', { depth: 1 });
    const event = escape(document, document, cancelable); expect(top.released).toBe(true); expect(event.defaultPrevented).toBe(false); expect(popover.isConnected).toBe(true);
    escape(); expect(popover.isConnected).toBe(false);
  });
  it('does not transfer across last release and a new portal state in the same event', () => {
    let original!: OverlayLease; let replacement!: OverlayLease; let replaced = false; let replacementConsumed: boolean | undefined;
    listen(document, event => { if (!replaced && event.key === 'Escape') { replaced = true; original.release(); replacement = lease('replacement'); replacementConsumed = replacement.consumeEscape(event); } });
    original = lease('original'); escape(); expect(original.released).toBe(true); expect(replacementConsumed).toBe(false); expect(replacement.host.isConnected).toBe(true);
    let consumed = false; listen(document, event => { consumed = replacement.consumeEscape(event); }); escape(); expect(consumed).toBe(true);
  });
  it('does not select a newly opened claim after a captured absence', () => {
    let opened!: OverlayLease; let consumed: boolean | undefined;
    listen(document, event => { if (!opened) { opened = lease('new-after-none'); consumed = opened.consumeEscape(event); } });
    lease('persistent', { onRequestClose: undefined }); escape(); expect(consumed).toBe(false); expect(opened.host.isConnected).toBe(true);
  });
  it('a claim opened after Window capture cannot invent ownership from a query', () => {
    let opened!: OverlayLease; let consumed: boolean | undefined;
    listen(document, event => { if (!opened) { opened = lease('opened-mid-dispatch'); consumed = opened.consumeEscape(event); } });
    escape(); expect(consumed).toBe(false); expect(opened.host.isConnected).toBe(true);
  });
  it('windowless documents fail closed for the new nonmodal consumption API', () => {
    const doc = document.implementation.createHTMLDocument(); Object.defineProperty(doc, 'defaultView', { configurable: true, value: null }); const owned = lease('windowless', { document: doc }); let consumed: boolean | undefined;
    listen(doc, event => { consumed = owned.consumeEscape(event); }); doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(doc.defaultView).toBeNull(); expect(consumed).toBe(false); expect(owned.host.isConnected).toBe(true);
  });
  it('does not refresh order when a duplicate reference is acquired', () => {
    const callback = () => undefined;
    const first = lease('first', { onRequestClose: callback }); const second = lease('second');
    const duplicate = lease('first', { onRequestClose: callback }); let firstConsumed = false; let secondConsumed = false;
    listen(document, event => { firstConsumed = duplicate.consumeEscape(event); secondConsumed = second.consumeEscape(event); }); escape();
    expect(first.host).toBe(duplicate.host); expect(firstConsumed).toBe(false); expect(secondConsumed).toBe(true);
  });
  it('consumes duplicate reference ownership once even for a noncancelable event', () => {
    const callback = () => undefined; const first = lease('duplicate', { onRequestClose: callback }); const second = lease('duplicate', { onRequestClose: callback });
    const consumed: boolean[] = []; listen(document, event => { consumed.push(first.consumeEscape(event)); first.release(); consumed.push(second.consumeEscape(event)); });
    escape(document, document, false); expect(consumed).toEqual([true, false]); expect(second.host.isConnected).toBe(true);
  });
  it('a released lease cannot consume ownership held by a surviving duplicate', () => {
    const callback = () => undefined; const released = lease('duplicate-live', { onRequestClose: callback }); const live = lease('duplicate-live', { onRequestClose: callback }); released.release();
    const consumed: boolean[] = []; listen(document, event => { consumed.push(released.consumeEscape(event), live.consumeEscape(event)); }); escape(); expect(consumed).toEqual([false, true]);
  });
  it('a disconnected higher claim does not block a live Stock popover', () => { const popover = stock(); const disconnected = lease('disconnected', { depth: 1 }); disconnected.host.remove(); escape(); expect(popover.isConnected).toBe(false); });
  it('a connected persistent panel without dismissal callback does not acquire Escape', () => { const popover = stock(); const persistent = lease('persistent', { layer: OVERLAY_LAYER.critical, onRequestClose: undefined }); escape(); expect(popover.isConnected).toBe(false); expect(persistent.host.isConnected).toBe(true); });
  it('an unrelated key, event type or undispatched event cannot consume dismissal ownership', () => {
    const owned = lease('typed'); const results: boolean[] = []; listen(document, event => { results.push(owned.consumeEscape(event)); });
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    const keyup = new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }); expect(owned.consumeEscape(keyup)).toBe(false);
    expect(owned.consumeEscape(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false); expect(results).toEqual([false]);
  });
  it('honors an already prevented native Escape', () => { listen(document, event => event.preventDefault()); const popover = stock(); const event = escape(); expect(event.defaultPrevented).toBe(true); expect(popover.isConnected).toBe(true); });
  it('released owner plus replacement with identical owner/slot cannot consume the old event', () => {
    let top!: OverlayLease; let replacement!: OverlayLease; let consumed: boolean | undefined;
    listen(document, event => { if (!replacement) { top.release(); replacement = lease('same-owner', { depth: 1 }); consumed = replacement.consumeEscape(event); } });
    const popover = stock(); top = lease('same-owner', { depth: 1 }); escape(); expect(consumed).toBe(false); expect(popover.isConnected).toBe(true); expect(replacement.host).not.toBe(top.host);
  });
  it('isolates Escape between two owning documents', () => { const secondDoc = childDocument(); const first = stock(); const second = stock(secondDoc); escape(secondDoc); expect(second.isConnected).toBe(false); expect(first.isConnected).toBe(true); escape(); expect(first.isConnected).toBe(false); });
  it('a lease in another document cannot consume this document event', () => { const secondDoc = childDocument(); const foreign = lease('foreign', { document: secondDoc }); let consumed: boolean | undefined; listen(document, event => { consumed = foreign.consumeEscape(event); }); stock(); escape(); expect(consumed).toBe(false); expect(foreign.host.isConnected).toBe(true); });
  it('cleanup removes the Window capture listener and reopening uses a new live owner', () => {
    const add = vi.spyOn(window, 'addEventListener'); const remove = vi.spyOn(window, 'removeEventListener'); const first = stock();
    const capture = add.mock.calls.find(call => call[0] === 'keydown' && call[2] === true); expect(capture).toBeTruthy(); cleanupStockLensHover(document);
    expect(remove.mock.calls.some(call => call[0] === 'keydown' && call[1] === capture![1] && call[2] === true)).toBe(true);
    const second = stock(); escape(); expect(first.isConnected).toBe(false); expect(second.isConnected).toBe(false);
  });
  it('runtime disposal removes capture and makes old/new disposed leases inert', () => {
    const doc = childDocument(); const remove = vi.spyOn(doc.defaultView!, 'removeEventListener'); const owned = lease('disposed', { document: doc });
    expect(disposeOverlayRuntime(doc)).toBe(true); expect(remove.mock.calls.some(call => call[0] === 'keydown' && call[2] === true)).toBe(true);
    const inert = lease('inert', { document: doc }); const results: boolean[] = []; listen(doc, event => { results.push(owned.consumeEscape(event), inert.consumeEscape(event)); });
    escape(doc); expect(results).toEqual([false, false]); expect(inert.released).toBe(true);
  });
  it('returns Stock close focus to a current connected trigger', () => { const trigger = document.querySelector<HTMLButtonElement>('#native')!; stock(document, trigger); escape(); expect(document.activeElement).toBe(trigger); });
  it('does not return focus to a changed trigger identity', () => { const trigger = document.querySelector<HTMLButtonElement>('#native')!; stock(document, trigger); trigger.textContent = 'Different item'; const focus = vi.spyOn(trigger, 'focus'); escape(); expect(focus).not.toHaveBeenCalled(); });
  it.each([true, false])('coexists with the actual readonly GL drawer, GL first=%s', glFirst => {
    let drawer!: HTMLElement; if (glFirst) drawer = openGlDrawer('42'); const popover = stock(); if (!glFirst) drawer = openGlDrawer('42');
    escape(); expect(popover.isConnected).toBe(false); expect(drawer.isConnected).toBe(true);
    // The second event belongs to the remaining GL drawer and releases its lease.
    const second = escape(); expect(second.defaultPrevented).toBe(false); expect(drawer.isConnected).toBe(false);
  });
});

describe('modal barrier and existing focus-origin handling', () => {
  it('the typed modal query also preserves the existing native-focus boundary', () => { let modal!: OverlayLease; let consumed: boolean | undefined; listen(document, event => { consumed = modal.consumeEscape(event); }); const popover = stock(); const close = vi.fn(); modal = lease('typed-modal-outside', { layer: OVERLAY_LAYER.modal, onRequestClose: close }); const native = document.querySelector<HTMLButtonElement>('#native')!; native.focus(); const event = escape(document, native); expect(consumed).toBe(false); expect(close).not.toHaveBeenCalled(); expect(event.defaultPrevented).toBe(false); expect(popover.isConnected).toBe(true); });
  it('focused modal closes alone and preserves Stock', () => { const popover = stock(); let closed = 0; let modal!: OverlayLease; modal = lease('modal', { layer: OVERLAY_LAYER.modal, onRequestClose: () => { closed++; modal.release(); } }); const button = document.createElement('button'); modal.host.append(button); button.focus(); const event = escape(document, button); expect(closed).toBe(1); expect(event.defaultPrevented).toBe(true); expect(popover.isConnected).toBe(true); });
  it('focus outside a modal leaves native Escape untouched while blocking Stock', () => { const popover = stock(); const close = vi.fn(); lease('outside-modal', { layer: OVERLAY_LAYER.modal, onRequestClose: close }); const native = document.querySelector<HTMLButtonElement>('#native')!; native.focus(); let bubbled = 0; const listener = () => { bubbled++; }; document.body.addEventListener('keydown', listener); cleanups.push(() => document.body.removeEventListener('keydown', listener)); const event = escape(document, native); expect(close).not.toHaveBeenCalled(); expect(event.defaultPrevented).toBe(false); expect(bubbled).toBe(1); expect(popover.isConnected).toBe(true); });
  it('a modal without a dismissal callback blocks Stock without inventing an action', () => { const popover = stock(); const modal = lease('persistent-modal', { layer: OVERLAY_LAYER.modal, onRequestClose: undefined }); const event = escape(document, modal.host); expect(event.defaultPrevented).toBe(false); expect(modal.host.isConnected).toBe(true); expect(popover.isConnected).toBe(true); });
  it('a modal released by an earlier document listener cannot transfer Escape', () => { let modal!: OverlayLease; listen(document, event => { if (event.key === 'Escape') modal.release(); }); const popover = stock(); modal = lease('early-modal', { layer: OVERLAY_LAYER.modal }); escape(); expect(modal.released).toBe(true); expect(popover.isConnected).toBe(true); });
});

describe('manual native-top-layer capability fixture', () => {
  it('selects a dismissible manual popover before an ordinary higher layer', () => { const fixture = nativePopoverFixture(); const manual = lease('manual', { layer: OVERLAY_LAYER.panel, topLayer: OVERLAY_TOP_LAYER.manualPopover }); const ordinary = lease('ordinary', { layer: OVERLAY_LAYER.critical }); const results: boolean[] = []; listen(document, event => { results.push(ordinary.consumeEscape(event), manual.consumeEscape(event)); }); escape(); expect(fixture.show).toHaveBeenCalledOnce(); expect(results).toEqual([false, true]); manual.release(); expect(fixture.hide).toHaveBeenCalledOnce(); });
  it('orders two equal native manual claims by claim sequence', () => { nativePopoverFixture(); const first = lease('manual-first', { topLayer: OVERLAY_TOP_LAYER.manualPopover }); const second = lease('manual-second', { topLayer: OVERLAY_TOP_LAYER.manualPopover }); const results: boolean[] = []; listen(document, event => { results.push(first.consumeEscape(event), second.consumeEscape(event)); }); escape(); expect(results).toEqual([false, true]); });
  it('native manual activation order takes precedence over ordinary z-index differences', () => { nativePopoverFixture(); const first = lease('manual-high-earlier', { layer: OVERLAY_LAYER.critical, topLayer: OVERLAY_TOP_LAYER.manualPopover }); const second = lease('manual-low-later', { layer: OVERLAY_LAYER.panel, topLayer: OVERLAY_TOP_LAYER.manualPopover }); const results: boolean[] = []; listen(document, event => { results.push(first.consumeEscape(event), second.consumeEscape(event)); }); escape(); expect(results).toEqual([false, true]); });
  it('preserves the explicit semantic modal barrier over manual nonmodal claims', () => { nativePopoverFixture(); let manual!: OverlayLease; let consumed = false; listen(document, event => { consumed = manual.consumeEscape(event); }); manual = lease('manual-under-modal', { topLayer: OVERLAY_TOP_LAYER.manualPopover }); const close = vi.fn(); lease('modal-barrier', { layer: OVERLAY_LAYER.modal, onRequestClose: close }); document.querySelector<HTMLButtonElement>('#native')!.focus(); const event = escape(); expect(consumed).toBe(false); expect(close).not.toHaveBeenCalled(); expect(event.defaultPrevented).toBe(false); });
});
