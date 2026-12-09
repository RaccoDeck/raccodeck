// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Window as HappyWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { claimOverlay, OVERLAY_LAYER, type OverlayLease } from '../src/core/ui-kit/overlay-layer-manager';
import { openGlDrawer, unmountGlTriggerButton } from '../src/modules/gl-impact-quick-view/module.entry';
import fieldHelpEntry, { detachAdvancedFieldHelpEnhancer, showAdvancedFieldHelpFloatingCard } from '../src/modules/advanced-field-help-panel/module.entry';
import { cleanupStockLensHover, parseItemStockSummary, renderStockLensPopover } from '../src/modules/stock-lens-hover/module.entry';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
// These unavailable reads keep the fixture local. No receiver/native success is
// supplied; these tests exercise actual overlay leases and feature close paths.
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runPageBridgeCommand: vi.fn(async () => ({ ok: false, error: 'Unavailable fixture transport' })),
  runReadOnlySuiteQl: vi.fn(async () => ({ ok: false, error: 'Unavailable fixture transport' })),
}));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: vi.fn() }));

const page = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const scopes: LifecycleScope[] = [];
const leases: OverlayLease[] = [];
const documents: Document[] = [];
const cleanups: Array<() => void> = [];

function markup(doc = document): void {
  doc.body.innerHTML = '<label id="memo_fs_lbl" for="memo">Memo</label><input id="memo" value="Native value"><button id="origin">Help origin</button><button id="outside">Outside</button>';
}
function context(doc = document): FeatureContext {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { url: page, scope, uiAdapter: resolveNetSuiteUiAdapter(doc) };
}
function help(doc = document, suppliedContext = context(doc)): HTMLElement {
  const anchor = doc.getElementById('origin')!;
  return showAdvancedFieldHelpFloatingCard({ id: 'memo', fieldKind: 'text', label: 'Memo', labelElement: doc.getElementById('memo_fs_lbl')!, valueElement: doc.getElementById('memo')!, uiMode: 'classic', value: 'Native value' }, anchor, suppliedContext);
}
function gl(doc = document, suppliedContext = context(doc)): HTMLElement {
  return openGlDrawer('42', doc, undefined, doc, page, suppliedContext);
}
function stock(doc = document): HTMLElement { return renderStockLensPopover(doc, parseItemStockSummary('Widget')); }
function escape(doc = document, target: EventTarget = doc, cancelable = true): KeyboardEvent {
  const event = new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable });
  target.dispatchEvent(event); return event;
}
function closeHelp(card: HTMLElement): void { card.querySelector<HTMLButtonElement>('.nsp-afh-floating-header button')!.click(); }
function closeGl(drawer: HTMLElement): void { drawer.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.click(); }
function listener(doc: Document, callback: (event: KeyboardEvent) => void): void {
  doc.addEventListener('keydown', callback, true); cleanups.push(() => doc.removeEventListener('keydown', callback, true));
}
function owned(options: Partial<Parameters<typeof claimOverlay>[0]> = {}): OverlayLease {
  const lease = claimOverlay({ document, owner: '075-other', slot: 'surface', layer: OVERLAY_LAYER.panel, ...options });
  leases.push(lease); return lease;
}
function childDocument(): { doc: Document; frame: HTMLIFrameElement } {
  const frame = document.createElement('iframe'); document.body.append(frame);
  const doc = frame.contentDocument!;
  // happy-dom omits these browser frame relationships; they are lifetime
  // evidence only and do not stand in for an installed iframe qualification.
  Object.defineProperty(doc, 'location', { configurable: true, value: new URL(page) });
  Object.defineProperty(doc.defaultView!, 'frameElement', { configurable: true, value: frame });
  documents.push(doc); markup(doc); return { doc, frame };
}
async function flush(): Promise<void> { for (let index = 0; index < 15; index++) await Promise.resolve(); }

beforeEach(() => { (window as unknown as HappyWindow).happyDOM.setURL(page); markup(); setTestLocale('en'); vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('No external reads in this fixture'))); });
afterEach(async () => {
  detachAdvancedFieldHelpEnhancer(); cleanupStockLensHover(document); unmountGlTriggerButton(document, document);
  for (const doc of documents.splice(0)) { cleanupStockLensHover(doc); unmountGlTriggerButton(doc, doc); }
  for (const lease of leases.splice(0)) lease.release();
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  for (const scope of scopes.splice(0)) await scope.dispose();
  await flush(); resetObserverBus(); disposeLocaleRuntime();
  expect(runRecordWriteOperation).not.toHaveBeenCalled(); vi.clearAllMocks(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.innerHTML = '';
});

describe('GL Quick View consumes its actual nonmodal Escape lease', () => {
  it.each([true, false])('closes GL exactly once with cancelable=%s and returns current origin focus', cancelable => {
    const origin = document.getElementById('origin')!; origin.focus(); const drawer = gl();
    drawer.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.focus();
    const focus = vi.spyOn(origin, 'focus'); const event = escape(document, drawer, cancelable);
    expect(drawer.isConnected).toBe(false); expect(event.defaultPrevented).toBe(false); expect(focus).toHaveBeenCalledOnce(); expect(document.activeElement).toBe(origin);
    escape(); expect(focus).toHaveBeenCalledOnce(); expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });
  it.each([true, false])('orders GL and another equal panel by real claim order, otherFirst=%s', otherFirst => {
    let other!: OverlayLease; let closed = 0;
    listener(document, event => { if (other.consumeEscape(event)) { closed++; other.release(); } });
    const claim = () => owned({ onRequestClose: () => undefined });
    if (otherFirst) other = claim(); const drawer = gl(); if (!otherFirst) other = claim();
    escape(); expect(drawer.isConnected).toBe(!otherFirst); expect(closed).toBe(otherFirst ? 0 : 1);
    escape(); expect(drawer.isConnected).toBe(false); expect(closed).toBe(1);
  });
  it.each([true, false])('sequences actual Stock then GL without transfer of the first event, GL first=%s', glFirst => {
    let drawer!: HTMLElement; if (glFirst) drawer = gl(); const popover = stock(); if (!glFirst) drawer = gl();
    escape(); expect(popover.isConnected).toBe(false); expect(drawer.isConnected).toBe(true);
    escape(); expect(drawer.isConnected).toBe(false);
  });
  it('honors an already prevented Escape and unrelated keys', () => {
    listener(document, event => event.preventDefault()); const drawer = gl();
    expect(escape().defaultPrevented).toBe(true); expect(drawer.isConnected).toBe(true);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); expect(drawer.isConnected).toBe(true);
  });
  it.each(['removed', 'route', 'replaced'] as const)('retires stale GL for %s without restoring stale focus', stale => {
    const origin = document.getElementById('origin')!; origin.focus(); const supplied = context(); const drawer = gl(document, supplied); const focus = vi.spyOn(origin, 'focus');
    if (stale === 'removed') drawer.remove();
    else if (stale === 'route') (window as unknown as HappyWindow).happyDOM.setURL(page.replace('42', '43'));
    else Object.defineProperty(supplied.uiAdapter!, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument() });
    escape(); expect(drawer.isConnected).toBe(false); expect(focus).not.toHaveBeenCalled(); expect(document.querySelector('[data-nsp-overlay-owner="gl-impact-quick-view"]')).toBeNull();
  });
  it('does not focus a detached origin and retires old listeners on close/reopen/disable', async () => {
    const origin = document.getElementById('origin')!; origin.focus(); const add = vi.spyOn(document, 'addEventListener'); const remove = vi.spyOn(document, 'removeEventListener');
    const first = gl(); const handlers = add.mock.calls.filter(call => call[0] === 'keydown'); origin.remove(); const focus = vi.spyOn(origin, 'focus'); closeGl(first);
    expect(focus).not.toHaveBeenCalled(); expect(handlers.some(call => remove.mock.calls.some(removal => removal[0] === 'keydown' && removal[1] === call[1] && removal[2] === call[2]))).toBe(true);
    const second = gl(); const third = gl(); expect(second.isConnected).toBe(false); escape(); expect(third.isConnected).toBe(false);
    const supplied = context(); const fourth = gl(document, supplied); await supplied.scope!.dispose(); await flush();
    expect(fourth.isConnected).toBe(false); expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });
  it('closing GL below a focused modal preserves that modal focus', () => {
    const origin = document.getElementById('origin')!; origin.focus(); const drawer = gl(); drawer.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.focus();
    const modal = owned({ owner: '075-focus-over-gl', layer: OVERLAY_LAYER.modal }); const control = document.createElement('button'); modal.host.append(control); control.focus(); const focus = vi.spyOn(origin, 'focus');
    closeGl(drawer); expect(drawer.isConnected).toBe(false); expect(modal.host.isConnected).toBe(true); expect(document.activeElement).toBe(control); expect(focus).not.toHaveBeenCalled();
  });
});

describe('Field Help floating fallback owns one semantic modal Escape', () => {
  it.each([true, false])('blocks GL and Stock while Help closes alone, GL first=%s', glFirst => {
    const origin = document.getElementById('origin')!; origin.focus(); let drawer!: HTMLElement;
    if (glFirst) drawer = gl(); const card = help(); const popover = stock(); if (!glFirst) drawer = gl();
    expect(card.parentElement?.getAttribute('data-nsp-overlay-layer')).toBe('modal'); expect(card.querySelector('[role="dialog"]')?.getAttribute('aria-modal')).toBe('true');
    const event = escape(document, card.querySelector('button')!); expect(event.defaultPrevented).toBe(true); expect(card.isConnected).toBe(false); expect(popover.isConnected).toBe(true); expect(drawer.isConnected).toBe(true); expect(document.activeElement).toBe(origin);
    escape(); expect(popover.isConnected).toBe(false); expect(drawer.isConnected).toBe(true);
    escape(); expect(drawer.isConnected).toBe(false);
  });
  it('honors defaultPrevented without closing Help or the lower GL drawer', () => {
    listener(document, event => event.preventDefault()); const drawer = gl(); const card = help();
    expect(escape(document, card).defaultPrevented).toBe(true); expect(card.isConnected).toBe(true); expect(drawer.isConnected).toBe(true);
  });
  it('preserves the native-focus boundary outside Help and the lower lease barrier', () => {
    const drawer = gl(); const card = help(); const outside = document.getElementById('outside')!; outside.focus(); const bubbled = vi.fn(); document.body.addEventListener('keydown', bubbled);
    const event = escape(document, outside); expect(event.defaultPrevented).toBe(false); expect(bubbled).toHaveBeenCalledOnce(); expect(card.isConnected).toBe(true); expect(drawer.isConnected).toBe(true);
  });
  it('keeps Help below a newer modal and requires a separate subsequent Escape', () => {
    const drawer = gl(); const card = help(); let modal!: OverlayLease; let closes = 0;
    modal = owned({ owner: '075-top-modal', layer: OVERLAY_LAYER.modal, onRequestClose: () => { closes++; modal.release(); } }); const control = document.createElement('button'); modal.host.append(control); control.focus();
    escape(document, control); expect(closes).toBe(1); expect(card.isConnected).toBe(true); expect(drawer.isConnected).toBe(true);
    escape(document, card); expect(card.isConnected).toBe(false); expect(drawer.isConnected).toBe(true);
    escape(); expect(drawer.isConnected).toBe(false);
  });
  it('preserves a persistent modal barrier even when the event targets Help', () => {
    const card = help(); const persistent = owned({ owner: '075-persistent-modal', layer: OVERLAY_LAYER.modal });
    const event = escape(document, card); expect(event.defaultPrevented).toBe(false); expect(card.isConnected).toBe(true); expect(persistent.host.isConnected).toBe(true);
  });
  it.each(['button', 'backdrop', 'disable', 'scope', 'replacement', 'detached'] as const)('releases ownership and listeners on %s then reopens with fresh ownership', async path => {
    const supplied = context(); const add = vi.spyOn(document, 'addEventListener'); const remove = vi.spyOn(document, 'removeEventListener'); const card = help(document, supplied);
    const callbacks = add.mock.calls.filter(call => call[0] === 'keydown').map(call => call[1]);
    if (path === 'button') closeHelp(card);
    else if (path === 'backdrop') card.click();
    else if (path === 'disable') fieldHelpEntry.onDisable!({ url: page });
    else if (path === 'scope') await supplied.scope!.dispose();
    else if (path === 'replacement') help();
    else { card.remove(); escape(); }
    await flush(); expect(card.isConnected).toBe(false);
    expect(callbacks.every(callback => remove.mock.calls.some(call => call[0] === 'keydown' && call[1] === callback && call[2] === true))).toBe(true);
    const next = help(); escape(document, next); expect(next.isConnected).toBe(false); expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  });
  it('removes a stale field owner without transferring that Escape to GL', () => {
    const drawer = gl(); const card = help(); document.getElementById('memo')!.remove(); const event = escape(document, card);
    expect(event.defaultPrevented).toBe(false); expect(card.isConnected).toBe(false); expect(drawer.isConnected).toBe(true);
    escape(); expect(drawer.isConnected).toBe(false);
  });
  it('does not manually focus a detached origin when Help is closed', () => {
    const origin = document.getElementById('origin')!; origin.focus(); const card = help(); origin.remove(); const focus = vi.spyOn(origin, 'focus'); closeHelp(card); expect(focus).not.toHaveBeenCalled(); expect(card.isConnected).toBe(false);
  });
  it('closing lower Help leaves a newer modal in focus', () => {
    const origin = document.getElementById('origin')!; origin.focus(); const card = help(); const modal = owned({ owner: '075-focus-over-help', layer: OVERLAY_LAYER.modal });
    const control = document.createElement('button'); modal.host.append(control); control.focus(); const focus = vi.spyOn(origin, 'focus');
    closeHelp(card); expect(card.isConnected).toBe(false); expect(modal.host.isConnected).toBe(true); expect(document.activeElement).toBe(control); expect(focus).not.toHaveBeenCalled();
  });
});

describe('owning-document and embedded lifetime isolation', () => {
  it('keeps independent GL drawers and Field Help modals in two documents', () => {
    const { doc } = childDocument(); const firstGl = gl(); const secondGl = gl(doc); const firstHelp = help(); const secondHelp = help(doc);
    escape(doc, secondHelp); expect(secondHelp.isConnected).toBe(false); expect(firstHelp.isConnected).toBe(true); expect(secondGl.isConnected).toBe(true);
    escape(doc); expect(secondGl.isConnected).toBe(false); expect(firstGl.isConnected).toBe(true);
    escape(document, firstHelp); expect(firstHelp.isConnected).toBe(false); expect(firstGl.isConnected).toBe(true); escape(); expect(firstGl.isConnected).toBe(false);
  });
  it.each(['removed', 'same-url-replacement'] as const)('fails closed for %s iframe owners', replacement => {
    const { doc, frame } = childDocument(); const origin = doc.getElementById('origin')!; origin.focus(); const drawer = gl(doc); const card = help(doc); const focus = vi.spyOn(origin, 'focus');
    const event = new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    const nextEvent = new doc.defaultView!.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true });
    if (replacement === 'removed') frame.remove();
    else Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument() });
    // Construct before removal: happy-dom destroys defaultView on iframe removal.
    card.dispatchEvent(event); expect(card.isConnected).toBe(false); expect(drawer.isConnected).toBe(false);
    // The manager's modal-session focus return has only a connectedness guard;
    // this case cannot certify route/frame freshness of that readonly service.
    const calls = focus.mock.calls.length; doc.dispatchEvent(nextEvent); expect(focus.mock.calls.length).toBe(calls);
  });
  it('disable disposes floating cards in every owning document', () => {
    const { doc } = childDocument(); const first = help(); const second = help(doc); detachAdvancedFieldHelpEnhancer();
    expect(first.isConnected).toBe(false); expect(second.isConnected).toBe(false); expect(document.querySelector('[data-nsp-overlay-owner="advanced-field-help-panel"]')).toBeNull(); expect(doc.querySelector('[data-nsp-overlay-owner="advanced-field-help-panel"]')).toBeNull();
  });
});
