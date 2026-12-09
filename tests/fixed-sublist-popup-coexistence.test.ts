// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const transport = vi.hoisted(() => ({
  runtime: { id: 'unit-coexistence-132', sendMessage: vi.fn(), getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })) },
  userScripts: { execute: vi.fn() }, i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
}));
vi.mock('wxt/browser', () => ({ browser: transport }));
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { createNativeStyleBridge, type NativeStyleBridge } from '../src/core/ui-kit/native-style-bridge';
import { installSublistPopupCoexistence, type SublistPopupCoexistence } from '../src/modules/fixed-sublist-headers/sublist-popup-coexistence';
import fusion from '../src/modules/fixed-sublist-headers/fusion-entry';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import type { FeatureContext } from '../src/core/feature-contract';
import type { PageReadOperationRequest } from '../src/core/messaging/page-read-operations';
import { reserveOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';
const HOST = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=132';
let context: FeatureContext, scope: LifecycleScope, bridge: NativeStyleBridge, helper: SublistPopupCoexistence | undefined;
let afterReply: ((phase: string) => void | Promise<void>) | undefined;
let nodes: HTMLElement[], layer: HTMLElement;
const registry = (doc: Document, popups: HTMLElement[]) => Object.defineProperty(doc.defaultView!, 'dropdowns', { configurable: true, value: Object.fromEntries(popups.map((div, index) => [String(index), { div, bOpen: true }])) });
function fixture(doc = document) {
  doc.body.className = 'uir-classic'; doc.body.innerHTML = '<table class="uir-machine-table" style="background-color:#182430"><thead><tr><th>Item</th></tr></thead><tbody><tr><td id="layer" style="background-color:transparent"><div></div><div></div><input value="native"></td></tr></tbody></table><div id="outside"></div>';
  layer = doc.getElementById('layer')!; nodes = [...layer.children].filter(node => node.tagName === 'DIV') as HTMLElement[]; registry(doc, nodes);
  // happy-dom has no layout engine. Geometry is an explicit synthetic unit seam;
  // browser hit/click/focus proof remains Root's separate qualification gate.
  [...nodes, doc.getElementById('outside')!].forEach(node => vi.spyOn(node, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList));
  doc.querySelectorAll<HTMLElement>('thead,tbody,tr,th,td').forEach(node => { node.style.backgroundColor = 'transparent'; });
  return doc;
}
function start(doc = document) {
  helper = installSublistPopupCoexistence({ context, document: doc, bridge, isCurrent: () => true, ownsLayer: node => node === layer,
    remember: () => {} }); return helper;
}
describe('sublist actual consumer / typed broker / packaged MAIN appearance seam', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(HOST); document.documentElement.innerHTML = '<head></head><body></body>'; fixture();
    scope = new LifecycleScope(); context = { url: HOST, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }; afterReply = undefined; helper = undefined;
    bridge = createNativeStyleBridge({ document, moduleId: 'popup-test-132', css: '[data-nsp-popup-test-132] { color: inherit; }' });
    transport.userScripts.execute.mockReset().mockImplementation(async ({ js, target, world }) => {
      expect(target).toEqual({ documentIds: ['unit-document-132'], tabId: 132 }); expect(world).toBe('MAIN');
      const result = await new Function('window', 'document', 'location', `return ${js[0].code}`)(window, document, window.location);
      return [{ documentId: 'unit-document-132', frameId: 0, result }];
    });
    transport.runtime.sendMessage.mockReset().mockImplementation(async (request: PageReadOperationRequest) => {
      expect(request.command).toBe('nativePopupEvidence');
      const response = await runPageReadOperationInBackground(request, { id: 'unit-coexistence-132', tab: { id: 132, url: HOST }, url: HOST, frameId: 0, documentId: 'unit-document-132' });
      await afterReply?.(String(request.payload.phase)); return response;
    });
  });
  afterEach(async () => { helper?.destroy(); await scope.dispose(); await fusion.onDisable?.(context); bridge.destroy(); resetObserverBus(); vi.restoreAllMocks(); Reflect.deleteProperty(window, 'dropdowns'); });

  it.each(['candidate', 'unavailable', 'budget', 'cleanup'] as const)('attributes actual popup %s refusal with unchanged locate-only IO', async mode => {
    if (mode !== 'candidate') registry(document, []);
    if (mode === 'unavailable') Reflect.deleteProperty(window, 'dropdowns');
    start(); // Reservation cancels the queued passive read; admission owns one fresh real read.
    const diagnostic = vi.fn(), controller = new AbortController();
    const reserved = reserveOwnedAppearance(document, controller.signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    const token = '0123456789abcdef0123456789abcdef';
    const set = vi.fn(() => { document.documentElement.setAttribute('data-nsp-native-popup-document', token); return true; });
    const remove = vi.fn(() => { document.documentElement.removeAttribute('data-nsp-native-popup-document'); return mode !== 'cleanup'; });
    try {
      expect(await reserved.reservation.admitEmpty(performance.now() + (mode === 'budget' ? 1499 : 2000),
        { createDocumentMarker: () => ({ token, set, remove }) })).toBe('blocked');
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'admit', participant: 'popup',
        category: mode === 'candidate' ? 'reader-blocked' : mode === 'unavailable' ? 'reader-unavailable' : mode === 'budget' ? 'budget-insufficient' : 'cleanup-unverified',
        budget: mode === 'budget' ? 'lt1500' : 'ge1500' });
      expect(transport.runtime.sendMessage).toHaveBeenCalledTimes(mode === 'budget' ? 0 : 1);
      expect(transport.userScripts.execute).toHaveBeenCalledTimes(mode === 'budget' ? 0 : 1);
      expect(set).toHaveBeenCalledTimes(mode === 'budget' ? 0 : 1);
      expect(remove).toHaveBeenCalledTimes(mode === 'budget' ? 0 : 1);
      expect(layer.style.zIndex).toBe(''); expect(document.querySelector('input')!.value).toBe('native');
    } finally { reserved.reservation.release(); controller.abort(); }
  });
  it('attributes the actual surfaces marker refusal after one successful empty popup admission', async () => {
    registry(document, []); await fusion.onEnable?.(context);
    const diagnostic = vi.fn(), controller = new AbortController();
    const reserved = reserveOwnedAppearance(document, controller.signal, diagnostic); if (!reserved.ok) throw Error('reservation');
    const token = '0123456789abcdef0123456789abcdef';
    const marker = { token, set: () => { document.documentElement.setAttribute('data-nsp-native-popup-document', token); return true; },
      remove: () => { document.documentElement.removeAttribute('data-nsp-native-popup-document'); return true; } };
    try {
      expect(await reserved.reservation.admitEmpty(performance.now() + 2000, { createDocumentMarker: () => marker })).toBeUndefined();
      document.body.setAttribute('data-nsp-fixed-sublist-headers', 'foreign');
      expect(reserved.reservation.acquire()).toEqual({ ok: false, reason: 'blocked' });
      expect(diagnostic).toHaveBeenCalledExactlyOnceWith({ stage: 'acquire', participant: 'surfaces', category: 'marker-not-ready', budget: 'none' });
      expect(transport.runtime.sendMessage).toHaveBeenCalledTimes(1);
      expect(document.querySelector('input')!.value).toBe('native');
    } finally { document.body.setAttribute('data-nsp-fixed-sublist-headers', ''); reserved.reservation.release(); controller.abort(); }
  });

  it('lifts exact anonymous descendant ancestors at important panel band and preserves survivors on close', async () => {
    layer.style.setProperty('z-index', '3', 'important'); const surface = bridge.acquireInlineProperty(layer, '--surface', { value: 'red', owner: Symbol() })!;
    const marker = bridge.acquireMarker(layer)!; start();
    await vi.waitFor(() => expect(helper!.status).toBe('complete')); expect(layer.style.zIndex).toBe('10'); expect(layer.style.getPropertyPriority('z-index')).toBe('important');
    (window as any).dropdowns['0'].bOpen = false; helper!.invalidate(); await vi.waitFor(() => expect(helper!.status).toBe('complete')); expect(layer.style.zIndex).toBe('10');
    (window as any).dropdowns['1'].bOpen = false; helper!.invalidate(); await vi.waitFor(() => expect(helper!.status).toBe('complete'));
    expect(layer.style.zIndex).toBe('3'); expect(layer.style.getPropertyPriority('z-index')).toBe('important'); expect(layer.style.getPropertyValue('--surface')).toBe('red'); expect(layer.hasAttribute(bridge.marker)).toBe(true);
    surface.release(); marker.release();
  });
  it('uses the actual fusion surface caller, shared observer, isolation, and preserves native input values', async () => {
    context.settings = { freezeFirstColumn: true }; await fusion.onPageLoad?.(context);
    await vi.waitFor(() => expect(layer.style.zIndex).toBe('10'));
    const table = document.querySelector<HTMLElement>('table')!; expect(table.style.isolation).toBe('isolate');
    expect(layer.style.getPropertyValue('--nsp-fixed-sublist-surface')).toBe('rgb(24, 36, 48)');
    nodes.forEach(node => node.remove()); await vi.waitFor(() => expect(layer.style.zIndex).toBe(''));
    expect(document.querySelector('input')!.value).toBe('native'); await scope.dispose(); expect(table.style.isolation).toBe('');
  });
  it('retains the verified popup ancestry through the actual fusion pointer/focus sequence while a fresh capture waits', async () => {
    context.settings = { freezeFirstColumn: true }; await fusion.onPageLoad?.(context);
    await vi.waitFor(() => expect(layer.style.zIndex).toBe('10'));
    const nativeOrder: string[] = [];
    const pointer = nodes[0];
    const handler = (event: Event) => {
      nativeOrder.push(event.type);
      expect(layer.style.zIndex, event.type).toBe('10');
      expect(layer.style.getPropertyPriority('z-index'), event.type).toBe('important');
    };
    const events = ['pointerover', 'pointerdown', 'focusin', 'pointerup', 'click', 'pointerout'];
    events.forEach(type => pointer.addEventListener(type, handler));
    let resume!: () => void, received!: () => void;
    const blocked = new Promise<void>(resolve => { resume = resolve; });
    const pending = new Promise<void>(resolve => { received = resolve; });
    afterReply = async phase => { if (phase === 'confirm') { received(); await blocked; } };
    try {
      pointer.dispatchEvent(new Event('pointerover', { bubbles: true }));
      await pending;
      for (const type of events.slice(1)) pointer.dispatchEvent(new Event(type, { bubbles: true }));
      expect(nativeOrder).toEqual(events);
      expect(layer.style.zIndex).toBe('10');
      expect(document.querySelector('input')!.value).toBe('native');
    } finally { resume(); events.forEach(type => pointer.removeEventListener(type, handler)); }
    await vi.waitFor(() => expect(layer.style.zIndex).toBe('10'));
    nodes.forEach(node => node.hidden = true);
    nodes[0].dispatchEvent(new Event('pointerout', { bubbles: true }));
    expect(layer.style.zIndex).toBe('');
    await scope.dispose();
  });
  it('keeps JS-only controller continuity explicitly unqualified instead of guessing a new popup', async () => {
    start(); await vi.waitFor(() => expect(helper!.status).toBe('complete')); expect(layer.style.zIndex).toBe('10');
    const outside = document.getElementById('outside')!; (window as any).dropdowns['0'].div = outside; (window as any).dropdowns['1'].bOpen = false;
    await Promise.resolve(); expect(helper!.continuity).toBe('point-in-time-only'); expect(layer.style.zIndex).toBe('10');
    expect(outside.style.zIndex).toBe(''); helper!.invalidate(); await vi.waitFor(() => expect(helper!.status).toBe('complete')); expect(layer.style.zIndex).toBe('');
  });
  it.each(['disable', 'route', 'root', 'body', 'reparent'] as const)('rejects a late confirmation after %s invalidation', async reason => {
    let release!: () => void, received!: () => void; const blocked = new Promise<void>(resolve => { release = resolve; }), pending = new Promise<void>(resolve => { received = resolve; });
    afterReply = async phase => { if (phase === 'confirm') { received(); await blocked; } }; start(); await pending;
    if (reason === 'disable') helper!.destroy();
    if (reason === 'route') (window as any).happyDOM.setURL(HOST + '&changed=1');
    if (reason === 'root') { const copy = document.documentElement.cloneNode(true); document.removeChild(document.documentElement); document.appendChild(copy); }
    if (reason === 'body') document.body.replaceWith(document.createElement('body'));
    if (reason === 'reparent') { document.getElementById('outside')!.append(...nodes); helper!.invalidate(); }
    release(); await new Promise(resolve => setTimeout(resolve, 30)); expect(layer.style.zIndex).toBe('');
  });
  it('leases only the current reparented path and preserves foreign priority', async () => {
    start(); await vi.waitFor(() => expect(helper!.status).toBe('complete'));
    layer.style.setProperty('z-index', '10', ''); helper!.invalidate(); expect(layer.style.getPropertyPriority('z-index')).toBe('');
    await vi.waitFor(() => expect(helper!.status).toBe('incomplete')); expect(layer.style.zIndex).toBe('10');
    document.getElementById('outside')!.append(...nodes); helper!.invalidate(); await vi.waitFor(() => expect(helper!.status).toBe('complete')); expect(layer.style.zIndex).toBe('10');
  });
  it('accepts only the retained approved iframe and rejects its replacement during confirmation', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>'; document.body.setAttribute('data-page-theme', 'next');
    const frame = document.querySelector('iframe')!, doc = fixture(frame.contentDocument!); context.uiAdapter = resolveNetSuiteUiAdapter(document);
    bridge.destroy(); bridge = createNativeStyleBridge({ document: doc, moduleId: 'popup-test-132', css: '[data-nsp-popup-test-132] { color: inherit; }' });
    afterReply = phase => { if (phase === 'confirm') frame.replaceWith(document.createElement('iframe')); };
    start(doc); await vi.waitFor(() => expect(transport.runtime.sendMessage).toHaveBeenCalledTimes(2)); await new Promise(resolve => setTimeout(resolve, 20));
    expect(layer.style.zIndex).toBe(''); expect(helper!.status).toBe('unavailable');
  });
  it('treats an incomplete real controller registry as diagnostic only', async () => {
    Object.defineProperty((window as any).dropdowns, 'unreadable', { configurable: true, get: () => { throw new Error('must not invoke'); } }); start();
    await vi.waitFor(() => expect(helper!.status).toBe('incomplete')); expect(layer.style.zIndex).toBe('');
  });
  it('preserves a higher native important ancestor and reports unknown stacking as incomplete', async () => {
    layer.style.setProperty('z-index', '100', 'important'); start(); await vi.waitFor(() => expect(helper!.status).toBe('complete'));
    expect(layer.style.zIndex).toBe('100'); expect(layer.style.getPropertyPriority('z-index')).toBe('important');
    layer.style.setProperty('z-index', 'var(--native-unknown)', 'important'); helper!.invalidate();
    await vi.waitFor(() => expect(helper!.status).toBe('incomplete')); expect(layer.style.getPropertyValue('z-index')).toBe('var(--native-unknown)');
  });
  it.each(['opacity', 'geometry'])('does not claim an accessible positive for zero %s', async reason => {
    if (reason === 'opacity') layer.style.opacity = '0';
    if (reason === 'geometry') nodes.forEach(node => vi.spyOn(node, 'getClientRects').mockReturnValue([] as unknown as DOMRectList));
    start(); await vi.waitFor(() => expect(helper!.status).toBe('incomplete')); expect(layer.style.zIndex).toBe('');
  });
  it('rolls back committed sibling leases after a later native visibility getter fault', async () => {
    let committedSiblingObserved = false;
    vi.spyOn(nodes[1], 'getClientRects').mockImplementation(() => {
      if (layer.style.zIndex === '10') { committedSiblingObserved = true; throw new Error('retired native geometry'); }
      return [new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList;
    });
    start(); await vi.waitFor(() => expect(committedSiblingObserved).toBe(true));
    expect(helper!.status).toBe('unavailable'); expect(layer.style.zIndex).toBe('');
  });
});
