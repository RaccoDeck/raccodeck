// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Z_INDEX } from '../src/core/ui-kit/z-index';
import { Window } from 'happy-dom';
import { browser } from 'wxt/browser';
import { brokerJourneyFrame, createJourneyShellAnnouncer, getJourneyStandardViewUrl, isJourneyFormUnavailable, relayJourneyOpen, relayJourneyShellAvailable, serveJourneyHost } from '../src/modules/transaction-journey-map/next-frame-channel';
vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'fixture-extension', connect: vi.fn(), sendMessage: vi.fn(), getManifest: () => ({ version: '0.0.0' }), onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    tabs: { connect: vi.fn(), sendMessage: vi.fn() },
  }
}));
import { readCurrentRecordSnapshot, runTransactionJourneySearch } from '../src/core/page-bridge/page-bridge';
import { JOURNEY_CHILD_CHANNEL, JOURNEY_OPEN_CHILD, JOURNEY_OPEN_SHELL, JOURNEY_RETRY_ON_SHELL_READY } from '../src/core/messaging/journey-frame';
import { canRunInFrame } from '../src/core/frame-support';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { matchesWebExtensionMatchPattern } from '../src/core/netsuite/hosts';
import journey from '../src/modules/transaction-journey-map/module.entry';
import { transactionJourneyMapManifest as manifest } from '../src/modules/transaction-journey-map/module.manifest';

vi.mock('../src/core/page-bridge/page-bridge', () => ({
  readCurrentRecordSnapshot: vi.fn(async () => ({ ok: true, data: { id: '701', type: 'invoice', fields: [], sublists: [] } })),
  runTransactionJourneySearch: vi.fn(async () => ({ ok: true, data: { relatedTransactions: [], warnings: [] } })),
}));
const childLaunch = vi.hoisted(() => vi.fn());
vi.mock('../src/core/content-orchestrator', () => ({ launchFeature: childLaunch }));
const childDocumentId = '165293a5-fab1-4ed4-bb13-2ed18459aefa';
const base = 'https://123456.app.netsuite.com';
const invoice = base + '/app/accounting/transactions/custinvc.nl?id=701&noNextRedirect=T&classicIframe=T';
const hostUrl = base + '/next/invoice/701';
const map = '#nsp-transaction-journey-map';
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const dispose of cleanups.splice(0).reverse()) await dispose();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

// Only the browser transport is simulated. Use real broker/parent/child protocol handlers.
function portPair(name: string, sender: unknown) {
  const ends = [0, 1].map(() => ({ messages: new Set<(data: unknown) => void>(), closed: new Set<() => void>() }));
  let disconnected = false;
  return ends.map((end, i) => ({
    name, sender: i === 1 ? sender : undefined,
    onMessage: { addListener: (fn: (data: unknown) => void) => end.messages.add(fn) },
    onDisconnect: { addListener: (fn: () => void) => end.closed.add(fn) },
    postMessage(data: unknown) { queueMicrotask(() => { if (!disconnected) for (const fn of ends[1 - i].messages) fn(data); }); },
    disconnect() { if (disconnected) return; disconnected = true; for (const item of ends) for (const fn of item.closed) fn(); },
  })) as unknown as [ReturnType<typeof browser.runtime.connect>, ReturnType<typeof browser.runtime.connect>];
}

function fixture(parentUrl = hostUrl, childUrl = invoice, proof = { trusted: true, origin: base, correctSource: true }, senderUrl = childUrl) {
  const host = new Window({ url: parentUrl, settings: { disableIframePageLoading: true } });
  const child = new Window({ url: childUrl });
  const frame = host.document.createElement('iframe');
  frame.id = 'classicIframe';
  frame.src = childUrl;
  host.document.body.append(frame);
  Object.defineProperties(frame, {
    contentWindow: { configurable: true, value: child },
    contentDocument: { configurable: true, value: child.document },
  });
  let proofListener: ((event: unknown) => void) | undefined;
  const originalAdd = host.addEventListener.bind(host);
  const listen = vi.spyOn(host, 'addEventListener').mockImplementation((type, listener, options) => {
    if (type === 'message') proofListener = listener as (event: unknown) => void;
    else originalAdd(type, listener, options);
  });
  const parentProxy = {
    postMessage(data: unknown, origin: string) {
      if (origin === host.location.origin) queueMicrotask(() => proofListener?.({ data, source: proof.correctSource ? child : host, origin: proof.origin, isTrusted: proof.trusted }));
    }, get document(): never { throw new Error('Child must never read the parent document'); }
  };
  vi.mocked(browser.tabs.connect).mockImplementation((_id, info) => {
    const [client, server] = portPair(info!.name!, { id: 'fixture-extension' });
    queueMicrotask(() => serveJourneyHost(server, host as unknown as globalThis.Window));
    return client;
  });
  vi.mocked(browser.runtime.connect).mockImplementation(() => {
    const [client, server] = portPair(JOURNEY_CHILD_CHANNEL, { id: 'fixture-extension', url: senderUrl, documentId: childDocumentId, frameId: 3, tab: { id: 9 } });
    queueMicrotask(() => brokerJourneyFrame(server));
    return client;
  });
  Object.defineProperties(child, {
    frameElement: { configurable: true, value: frame },
    parent: { configurable: true, value: parentProxy },
    top: { configurable: true, value: parentProxy },
  });
  child.document.body.setAttribute('data-page-theme', 'redwood-next');
  child.document.body.innerHTML = '<h1 class="uir-page-title">Transaction</h1><form id="main_form"><div class="uir-field-wrapper"><span class="uir-field">INV-701</span></div></form>';
  vi.stubGlobal('document', child.document);
  const doc = child.document as unknown as Document;
  const scope = new LifecycleScope();
  const context = { url: childUrl, frame: { isTopFrame: false }, scope, settings: { defaultCollapsed: true, allowTreeDeletion: true } };
  cleanups.push(async () => { await scope.dispose(); listen.mockRestore(); await child.happyDOM.close(); await host.happyDOM.close(); });
  const mount = async () => {
    await journey.onPageLoad?.(context);
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  const useSelfParent = () => {
    Object.defineProperties(child, {
      parent: { value: child }, top: { value: host },
      performance: { configurable: true, value: { timeOrigin: 1700000000000, getEntriesByType: () => [{ name: childUrl }] } },
    });
    vi.spyOn(host, 'postMessage').mockImplementation((message, origin) => {
      parentProxy.postMessage(message, String(origin));
    });
  };
  return { host, child, doc, frame, scope, context, mount, useSelfParent };
}

function installOpenTransport(f: ReturnType<typeof fixture>) {
  vi.mocked(browser.runtime.sendMessage).mockImplementation(async (request: unknown) => {
    return typeof request === 'object' && request !== null && 'type' in request && request.type === JOURNEY_OPEN_SHELL
      ? relayJourneyOpen(request as Parameters<typeof relayJourneyOpen>[0], {
      id: 'fixture-extension', frameId: 0, tab: { id: 9 }, url: f.host.location.href,
    }) : undefined;
  });
  vi.mocked(browser.tabs.sendMessage).mockImplementation(async (_tabId, message, options) => {
    if (typeof message !== 'object' || message === null || !('type' in message) || message.type !== JOURNEY_OPEN_CHILD || (options?.documentId && options.documentId !== childDocumentId)) return undefined;
    for (const [listener] of vi.mocked(browser.runtime.onMessage.addListener).mock.calls) {
      let respond!: (reply: unknown) => void;
      const response = new Promise(resolve => { respond = resolve; });
      const received: unknown = listener(message, { id: 'fixture-extension' }, respond);
      if (received === true) return response;
    }
    return undefined;
  });
  childLaunch.mockImplementation(async () => {
    vi.stubGlobal('document', f.doc);
    try { await journey.onAction!(f.context); return { ok: true }; }
    finally { vi.stubGlobal('document', f.host.document); }
  });
}

describe('Journey entry on a Next transaction', () => {
  it.each(['scope disposal', 'port disconnect', 'pagehide', 'proof timeout'])('disconnects the host frame observer once on %s', reason => {
    const f = fixture();
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const schedule = vi.spyOn(f.host, 'setTimeout');
    const [client, server] = portPair('host', { id: 'fixture-extension' });
    const dispose = serveJourneyHost(server, f.host as unknown as globalThis.Window);
    try {
      const index = observe.mock.calls.findIndex(([node]) => node === f.host.document as unknown as Document);
      expect(index).toBeGreaterThanOrEqual(0);
      const owner = observe.mock.contexts[index];
      if (reason === 'port disconnect') client.disconnect();
      if (reason === 'pagehide') f.host.dispatchEvent(new f.host.Event('pagehide'));
      if (reason === 'scope disposal') dispose();
      if (reason === 'proof timeout') {
        const expiry = schedule.mock.calls.find(([, ms]) => ms === 5_000)?.[0];
        expect(typeof expiry).toBe('function');
        if (typeof expiry === 'function') expiry();
      }
      expect(disconnect.mock.contexts.filter(context => context === owner)).toHaveLength(1);
      dispose();
      expect(disconnect.mock.contexts.filter(context => context === owner)).toHaveLength(1);
    } finally {
      dispose();
      observe.mockRestore();
      disconnect.mockRestore();
      schedule.mockRestore();
    }
  });

  it('admits the Classic child route and correlates the parent before rendering; retires and remounts on parent navigation', async () => {
    const f = fixture();
    expect(manifest.matchPatterns?.some(pattern => matchesWebExtensionMatchPattern(pattern, invoice))).toBe(true);
    expect(canRunInFrame(manifest, f.context.frame)).toBe(true);
    expect(evaluateNetSuiteUiCompatibility(manifest, resolveNetSuiteUiAdapter(f.doc)).allowed).toBe(true);
    await journey.onEnable?.(f.context);
    await f.mount();
    expect(f.doc.querySelector(map + ' .nsp-tjm-tab')).toBeTruthy();
    expect(f.host.document.querySelector(map)).toBeNull();
    f.host.history.pushState(null, '', '/next/invoice/702');
    await vi.waitFor(() => expect(f.doc.querySelector(map)).toBeNull());
    f.host.history.pushState(null, '', '/next/invoice/701');
    await vi.waitFor(() => expect(f.doc.querySelector(map + ' .nsp-tjm-tab')).toBeTruthy());
    await f.scope.dispose();
    f.host.history.pushState(null, '', '/next/invoice/701?trace=1');
    expect(f.doc.querySelector(map)).toBeNull();
  });

  it.each([
    { trusted: false, origin: base, correctSource: true },
    { trusted: true, origin: 'https://foreign.invalid', correctSource: true },
    { trusted: true, origin: base, correctSource: false },
  ])('rejects a frame proof with the wrong source, origin or trust: %o', async proof => {
    const f = fixture(hostUrl, invoice, proof);
    await f.mount();
    expect(f.doc.querySelector(map)).toBeNull();
    expect(readCurrentRecordSnapshot).not.toHaveBeenCalled();
  });

  it.each(['initially opaque', 'becomes opaque'])('maintains the exact child lease when the transport %s', async mode => {
    const f = fixture();
    if (mode === 'initially opaque') Object.defineProperty(f.frame, 'contentDocument', { get: () => null, configurable: true });
    await f.mount();
    const tab = f.doc.querySelector<HTMLButtonElement>(map + ' .nsp-tjm-tab');
    expect(tab).toBeTruthy();
    Object.defineProperty(f.frame, 'contentDocument', { get: () => null, configurable: true });
    f.host.history.replaceState(null, '', '/next/invoice/701?trace=1');
    expect(f.doc.querySelector(map + ' .nsp-tjm-tab')).toBe(tab);
    tab!.click();
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledOnce());
    expect(f.doc.querySelector(map + ' .nsp-tjm-btn-collapse')).toBeTruthy();
  });

  it('recovers when the real shell becomes ready after all boot retries are exhausted', async () => {
    const f = fixture();
    const serve = vi.mocked(browser.tabs.connect).getMockImplementation()!;
    vi.mocked(browser.tabs.connect).mockImplementation((_id, info) => {
      const [client, server] = portPair(info!.name!, { id: 'fixture-extension' });
      queueMicrotask(() => server.disconnect());
      return client;
    });
    // Advance the four retry delays without changing the real broker or lease.
    const schedule = f.child.setTimeout.bind(f.child);
    vi.spyOn(f.child, 'setTimeout').mockImplementation((fn, delay, ...args) =>
      schedule(fn, delay && delay <= 2000 ? 0 : delay, ...args));
    await f.mount();
    await vi.waitFor(() => expect(browser.runtime.connect).toHaveBeenCalledTimes(5));
    expect(f.doc.querySelector(map)).toBeNull();
    vi.mocked(browser.tabs.connect).mockImplementation(serve);
    const signal = JOURNEY_RETRY_ON_SHELL_READY;
    const announce = (sender: { id: string; tab?: { id: number } }) => {
      for (const [listener] of vi.mocked(browser.runtime.onMessage.addListener).mock.calls) {
        listener(signal, sender as Parameters<typeof listener>[1], () => {});
      }
    };
    announce({ id: 'another-extension' });
    announce({ id: 'fixture-extension', tab: { id: 9 } });
    expect(browser.runtime.connect).toHaveBeenCalledTimes(5);
    vi.mocked(browser.tabs.sendMessage).mockImplementation(async () => { announce({ id: 'fixture-extension' }); });
    const sender = { id: 'fixture-extension', tab: { id: 9 }, frameId: 0, url: hostUrl };
    const notify = createJourneyShellAnnouncer(f.host as unknown as globalThis.Window, () => relayJourneyShellAvailable(sender));
    notify();
    notify();
    expect(browser.tabs.sendMessage).toHaveBeenCalledExactlyOnceWith(9, signal);
    await vi.waitFor(() => expect(f.doc.querySelector(map + ' .nsp-tjm-tab')).toBeTruthy());
    announce({ id: 'fixture-extension' });
    expect(browser.runtime.connect).toHaveBeenCalledTimes(6);
    expect(readCurrentRecordSnapshot).not.toHaveBeenCalled();
  });

  it('broadcasts readiness only for the same-origin unique matching shell record, on arrival or real frame load', async () => {
    const f = fixture();
    const signal = vi.fn();
    const notify = createJourneyShellAnnouncer(f.host as unknown as globalThis.Window, signal);
    const src = f.frame.src;
    f.frame.src = src.replace('701', '702');
    notify();
    expect(signal).not.toHaveBeenCalled();
    f.frame.src = src;
    notify();
    notify();
    expect(signal).toHaveBeenCalledTimes(1);
    notify(f.host.document.body as unknown as EventTarget);
    expect(signal).toHaveBeenCalledTimes(1);
    notify(f.frame as unknown as EventTarget);
    expect(signal).toHaveBeenCalledTimes(2);
    for (const denied of [
      { frameId: 2, url: hostUrl }, { frameId: 0, url: base + '/next/home' },
      { frameId: 0, url: 'https://foreign.invalid/next/invoice/701' }, { frameId: 0, url: hostUrl + '/edit' },
    ]) relayJourneyShellAvailable({ id: 'fixture-extension', tab: { id: 9 }, ...denied });
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('opens with bounded read operations on the embedded invoice and keeps tree deletion unavailable', async () => {
    const f = fixture();
    await f.mount();
    expect(readCurrentRecordSnapshot).not.toHaveBeenCalled();
    f.doc.querySelector<HTMLButtonElement>(map + ' .nsp-tjm-tab')!.click();
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledWith({
      recordType: 'invoice', recordId: '701', url: base + '/app/accounting/transactions/custinvc.nl?id=701',
    }));
    await vi.waitFor(() => expect(f.doc.querySelector(map)?.getAttribute('aria-busy')).toBe('false'));
    f.doc.querySelector<HTMLButtonElement>('[data-tjm-action="details"]')!.click();
    const details = f.doc.getElementById('nsp-transaction-journey-map-details');
    expect(details).toBeTruthy();
    expect(details!.textContent).not.toContain('Delete Selected Transactions');
    f.frame.src = invoice.replace('701', '702');
    f.host.history.pushState(null, '', '/next/invoice/702');
    await vi.waitFor(() => expect(f.doc.querySelector(map)).toBeNull());
    expect(details!.isConnected).toBe(false);
  });

  it.each([['sales-order', 'salesord'], ['purchase-order', 'purchord']])('accepts a matching %s route', async (slug, file) => {
    const f = fixture(base + '/next/' + slug + '/701', invoice.replace('custinvc.nl', file + '.nl'));
    await f.mount();
    expect(f.doc.querySelector(map + ' .nsp-tjm-tab')).toBeTruthy();
  });

  it.each(['about:blank', invoice.replace('701', '702')])('keeps a readable replacement inert when its browser-attested document URL is %s', async senderUrl => {
    const f = fixture(hostUrl, invoice, undefined, senderUrl);
    Object.defineProperties(f.child, { parent: { value: f.host }, top: { value: f.host } });
    f.doc.documentElement.setAttribute('data-nsp-content-runtime', childDocumentId);
    let mounted = false;
    const observer = new f.child.MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof f.child.Element && (node.matches(map) || node.querySelector(map))) mounted = true;
      }
    });
    observer.observe(f.child.document.documentElement, { childList: true, subtree: true });
    try {
      await f.mount();
      await new Promise(resolve => setTimeout(resolve, 0));
      expect(mounted).toBe(false);
      expect(f.doc.querySelector(map)).toBeNull();
      await expect(journey.onAction!(f.context)).rejects.toThrow(/matching transaction frame/);
      expect(readCurrentRecordSnapshot).not.toHaveBeenCalled();
      expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    } finally { observer.disconnect(); }
  });

  it('opens the verified invoice child on an explicit gesture from a compatible shell', async () => {
    const f = fixture();
    installOpenTransport(f);
    f.doc.querySelector('form')!.insertAdjacentHTML('beforeend', '<label id="tranid_fs_lbl" for="tranid">Invoice number</label><input id="tranid">');
    const host = f.host.document as unknown as Document;
    expect(manifest.matchPatterns?.some(pattern => matchesWebExtensionMatchPattern(pattern, hostUrl))).toBe(true);
    expect(evaluateNetSuiteUiCompatibility(manifest, resolveNetSuiteUiAdapter(f.doc)).allowed).toBe(true);
    expect(evaluateNetSuiteUiCompatibility(manifest, resolveNetSuiteUiAdapter(host)).allowed).toBe(true);
    await f.mount();
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    vi.stubGlobal('document', host);
    await journey.onAction?.({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope });
    expect(host.querySelector(map)).toBeNull();
    expect(f.doc.querySelector(map + '.nsp-tjm-drawer')).toBeTruthy();
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledOnce());
    await journey.onAction?.({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope });
    expect(f.doc.querySelectorAll(map)).toHaveLength(1);
    expect(runTransactionJourneySearch).toHaveBeenCalledOnce();
  });

  it('opens a read-only shell drawer on the first click without a mounted child Journey when the native form rewrites parent', async () => {
    const f = fixture();
    f.useSelfParent();
    f.doc.querySelector('form')!.insertAdjacentHTML('beforeend', '<label id="tranid_fs_lbl" for="tranid">Invoice number</label><input id="tranid">');
    const policy = await import('../src/core/feature-launch-service');
    const service = policy.createFeatureLaunchService({
      readToggles: async () => ({ 'transaction-journey-map': true }), readSettings: async () => ({}),
      getBrowserSupport: async () => ({ chromium: true, firefox: false, safari: false }),
    });
    const resolve = vi.spyOn(policy, 'resolveFeatureLaunch').mockImplementation(service.resolve);
    const url = base + '/app/accounting/transactions/custinvc.nl?id=701';
    vi.mocked(runTransactionJourneySearch).mockResolvedValueOnce({ ok: true, data: {
      current: { recordId: '701', recordType: 'invoice', relationship: 'current' }, relatedTransactions: [
        { recordId: '801', recordType: 'returnauthorization', tranId: 'RMA-801', relationship: 'line-link-next',
          source: 'N/query', url: base + '/app/accounting/transactions/rtnauth.nl?id=801' },
      ], warnings: [],
    } });
    vi.stubGlobal('document', f.host.document);
    try {
      await journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope });
      const drawer = f.host.document.querySelector(map + '.nsp-tjm-drawer');
      expect(drawer).toBeTruthy();
      expect(f.doc.querySelector(map)).toBeNull();
      await vi.waitFor(() => expect(drawer!.querySelector('[data-stage-id="application"] a')?.getAttribute('href'))
        .toBe(base + '/next/return-authorization/801'));
      expect(runTransactionJourneySearch).toHaveBeenCalledExactlyOnceWith({ recordId: '701', recordType: 'invoice', url, documentTimeOrigin: 1700000000000 }, expect.any(Number));
      expect(childLaunch).not.toHaveBeenCalled();

      // A late-starting child still has its own authenticated broker and transport.
      // Once the shell presents this invoice the child must not create another drawer or edge tab.
      Object.defineProperty(f.child, 'parent', { value: f.host });
      vi.stubGlobal('document', f.doc);
      await f.mount();
      expect(f.doc.querySelector(map)).toBeNull();
      vi.stubGlobal('document', f.host.document);
      (drawer as unknown as HTMLElement).querySelector<HTMLButtonElement>('[data-tjm-action="collapse"]')!.click();
      await Promise.all([1, 2].map(() => journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope })));
      expect(f.host.document.querySelectorAll(map)).toHaveLength(1);
      expect(f.doc.querySelector(map)).toBeNull();
      expect(runTransactionJourneySearch).toHaveBeenCalledTimes(1);
      vi.mocked(runTransactionJourneySearch).mockResolvedValueOnce({ ok: false, error: 'Native invoice read unavailable.' });
      (drawer as unknown as HTMLElement).querySelector<HTMLButtonElement>('[data-tjm-action="readSearch"]')!.click();
      await vi.waitFor(() => expect(drawer!.querySelector('.nsp-tjm-status a')?.getAttribute('href')).toBe(url + '&noNextRedirect=T'));
      expect(f.host.document.querySelector(map + '.nsp-tjm-drawer')).toBeTruthy();
      f.frame.remove();
      await vi.waitFor(() => expect(f.host.document.querySelector(map)).toBeNull());
    } finally { resolve.mockRestore(); }
  });

  function addRail(f: ReturnType<typeof fixture>) {
    const doc = f.host.document as unknown as Document;
    const drawer = doc.createElement('ns-ui-toolkit-record-tab-drawer');
    drawer.innerHTML = '<div class="ns-ui-toolkit-record-tab-drawer__inner"><div class="ns-ui-toolkit-tab-drawer"><div class="tab-drawer__content"></div>' +
      '<oj-tab-bar role="tablist" data-automation-type="ns-ui-tab-bar" class="tab-drawer__tab-bar oj-tabbar-vertical oj-tabbar-icon-only">' +
      '<div class="oj-tabbar-listview-container"><div class="oj-tabbar-listview"><ul class="oj-tabbar-element oj-tabbar-has-icons" role="presentation">' +
      ['Insights', 'GL Impact'].map(label => '<li class="oj-tabbar-item-element" role="presentation"><a role="tab" data-automation-type="ns-ui-tab-bar-tab">' + label + '</a></li>').join('') +
      '</ul></div></div></oj-tab-bar><aside class="tab-drawer__aside"></aside></div></div>';
    const rail = drawer.querySelector('oj-tab-bar')!;
    const rect = (element: Element, x: number, y: number, width: number, height: number) =>
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(x, y, width, height));
    rect(rail, 1836, 174, 63, 751);
    const [first, last] = Array.from(rail.querySelectorAll('li'));
    rect(first, 1837, 181, 62, 52);
    rect(last, 1837, 240, 62, 42);
    doc.body.append(drawer);
    return { drawer, rail };
  }

  async function setupRail(enabled = true, url = hostUrl, formUrl = invoice) {
    const f = fixture(url, formUrl);
    f.useSelfParent();
    f.doc.querySelector('form')!.insertAdjacentHTML('beforeend', '<label id="tranid_fs_lbl" for="tranid">Invoice number</label><input id="tranid">');
    const doc = f.host.document as unknown as Document;
    vi.stubGlobal('document', doc);
    const policy = await import('../src/core/feature-launch-service');
    const service = policy.createFeatureLaunchService({
      readToggles: async () => ({ 'transaction-journey-map': enabled }), readSettings: async () => ({}),
      getBrowserSupport: async () => ({ chromium: true, firefox: false, safari: false }),
    });
    const resolve = vi.spyOn(policy, 'resolveFeatureLaunch').mockImplementation(service.resolve);
    cleanups.push(async () => { resolve.mockRestore(); });
    const context = { url, frame: { isTopFrame: true }, scope: f.scope };
    return { f, doc, resolve, context };
  }

  it.each([
    ['opportunity', 'opprtnty', 'opportunity'],
    ['estimate', 'estimate', 'estimate'],
    ['sales-order', 'salesord', 'salesorder'],
    ['item-fulfillment', 'itemship', 'itemfulfillment'],
    ['customer-payment', 'custpymt', 'customerpayment'],
    ['return-authorization', 'rtnauth', 'returnauthorization'],
    ['item-receipt', 'itemrcpt', 'itemreceipt'],
    ['credit-memo', 'custcred', 'creditmemo'],
  ])('uses the verified %s form for the rail and drawer read', async (slug, file, recordType) => {
    const formUrl = invoice.replace('custinvc.nl', file + '.nl');
    const { f, doc, context } = await setupRail(true, base + '/next/' + slug + '/701', formUrl);
    addRail(f);
    await journey.onPageLoad!(context);
    const button = () => doc.querySelector<HTMLButtonElement>('#nsp-tjm-rail-button');
    await vi.waitFor(() => expect(button()?.querySelector('svg[data-nsp-icon="route"]')).toBeTruthy());
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    vi.mocked(runTransactionJourneySearch).mockResolvedValueOnce({ ok: true, data: {
      current: { recordId: '701', recordType, relationship: 'current' }, relatedTransactions: [], warnings: [],
    } });
    childLaunch.mockImplementation(async () => { await journey.onAction!(context); return { ok: true }; });
    button()!.click();
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledWith({
      recordId: '701', recordType, url: base + '/app/accounting/transactions/' + file + '.nl?id=701',
      documentTimeOrigin: 1700000000000,
    }, expect.any(Number)));
    expect(doc.querySelectorAll(map + '.nsp-tjm-drawer')).toHaveLength(1);
    expect(f.doc.querySelector(map)).toBeNull();
  });

  it('preserves the first focused payment shortcut across enable and page setup and completes the cold read on one click', async () => {
    const { f, doc, context } = await setupRail(true, base + '/next/customer-payment/701', invoice.replace('custinvc', 'custpymt'));
    addRail(f);
    const pageScope = new LifecycleScope();
    cleanups.push(() => pageScope.dispose());
    const nativeDocument = f.frame.contentDocument;
    Object.defineProperty(f.frame, 'contentDocument', { value: null });
    await journey.onEnable!(context);
    expect(doc.querySelector('#nsp-tjm-rail-button')).toBeNull();
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    Object.defineProperty(f.frame, 'contentDocument', { value: nativeDocument });
    f.frame.dispatchEvent(new f.host.Event('load'));
    const button = await vi.waitFor(() => {
      const el = doc.querySelector<HTMLButtonElement>('#nsp-tjm-rail-button');
      expect(el).toBeTruthy();
      return el!;
    });
    button.focus();
    await journey.onPageLoad!({ ...context, scope: pageScope });
    expect(doc.activeElement).toBe(button);
    expect(button.isConnected).toBe(true);
    childLaunch.mockImplementation(async () => { await journey.onAction!(context); return { ok: true }; });
    const search = vi.mocked(runTransactionJourneySearch);
    search.mockResolvedValueOnce({ ok: false, error: 'Native transaction identity is not ready.' });
    search.mockResolvedValueOnce({ ok: true, data: {
      current: { recordType: 'customerpayment', recordId: '701', relationship: 'current' },
      relatedTransactions: [{ recordType: 'invoice', recordId: '801', relationship: 'payment-applied-invoice',
        tranId: 'INV-801', source: 'N/query', url: invoice.replace('701', '801') }], warnings: [],
    } });
    button.click();
    await vi.waitFor(() => expect(doc.querySelector(map + ' a[href$="/next/invoice/801"]')).toBeTruthy());
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][0]).toEqual(search.mock.calls[0][0]);
    expect(childLaunch).toHaveBeenCalledTimes(1);
    await pageScope.dispose();
    expect(button.isConnected).toBe(false);
  });

  it.each(['close', 'frame', 'route', 'scope', 'identity mismatch', 'access denied'])('does not repeat an open read after %s', async reason => {
    const { f, doc, context } = await setupRail();
    let finish!: (result: Awaited<ReturnType<typeof runTransactionJourneySearch>>) => void;
    vi.mocked(runTransactionJourneySearch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await journey.onAction!(context);
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledOnce());
    if (reason === 'close') doc.querySelector<HTMLButtonElement>('[data-tjm-action="collapse"]')!.click();
    if (reason === 'frame') f.frame.remove();
    if (reason === 'route') f.host.history.pushState({}, '', '/next/invoice/702');
    if (reason === 'scope') await f.scope.dispose();
    finish({ ok: false, error: reason === 'identity mismatch' ? 'Transaction record identity changed.'
      : reason === 'access denied' ? 'permission denied' : 'Native transaction identity is not ready.' });
    await new Promise(resolve => setTimeout(resolve, 250));
    expect(runTransactionJourneySearch).toHaveBeenCalledOnce();
    if (reason === 'identity mismatch' || reason === 'access denied') {
      expect(doc.querySelector(map)?.textContent).toContain('Read relationships failed');
    } else {
      expect(doc.querySelector(map + '.nsp-tjm-drawer')).toBeNull();
    }
  });

  it('stops retrying a cold native form and leaves a manual read available', async () => {
    const { doc, context } = await setupRail();
    const search = vi.mocked(runTransactionJourneySearch);
    for (let i = 0; i < 5; i++) search.mockResolvedValueOnce({ ok: false, error: 'Native transaction identity is not ready.' });
    await journey.onAction!(context);
    await vi.waitFor(() => expect(doc.querySelector(map)?.textContent).toContain('Read relationships failed'), { timeout: 6500 });
    expect(search).toHaveBeenCalledTimes(5);
    const timeouts = search.mock.calls.map(call => call[1]!);
    expect(timeouts[0]).toBeLessThanOrEqual(12_000);
    expect(timeouts[4]).toBeLessThan(timeouts[0]);
    expect(doc.querySelector<HTMLButtonElement>('[data-tjm-action="readSearch"]')?.disabled).toBe(false);
  });

  it('waits for a canceled read to drain before reading for a reopened drawer', async () => {
    const { doc, context } = await setupRail();
    const search = vi.mocked(runTransactionJourneySearch);
    let finish!: (result: Awaited<ReturnType<typeof runTransactionJourneySearch>>) => void;
    search.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    search.mockResolvedValueOnce({ ok: true, data: { current: { recordId: '701', recordType: 'invoice', relationship: 'current' },
      relatedTransactions: [], warnings: [] } });
    await journey.onAction!(context);
    await vi.waitFor(() => expect(search).toHaveBeenCalledOnce());
    doc.querySelector<HTMLButtonElement>('[data-tjm-action="collapse"]')!.click();
    await journey.onAction!(context);
    expect(search).toHaveBeenCalledOnce();
    finish({ ok: false, error: 'Native transaction identity is not ready.' });
    await vi.waitFor(() => expect(doc.querySelector(map)?.textContent).toContain('Read relationships enriched'));
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('opens the same shell drawer from the independent rail button, reads on click and restores keyboard focus', async () => {
    const { f, doc, context } = await setupRail();
    await journey.onPageLoad!(context);
    expect(doc.querySelector('#nsp-tjm-rail-button')).toBeNull();
    const native = addRail(f);
    await vi.waitFor(() => expect(doc.querySelector('#nsp-tjm-rail-button')).toBeTruthy());
    const button = doc.querySelector<HTMLButtonElement>('#nsp-tjm-rail-button')!;
    expect(button.type).toBe('button');
    expect(button.title).toBe(button.getAttribute('aria-label'));
    expect(button.title).toContain('RaccoDeck');
    expect(button.getAttribute('aria-controls')).toBe(map.slice(1));
    expect(button.querySelector('svg[data-nsp-icon="route"][aria-hidden="true"]')).toBeTruthy();
    expect(button.closest('[role="tablist"]')).toBeNull();
    expect(native.rail.nextElementSibling).toBe(button.parentElement);
    expect(Number(button.parentElement?.style.zIndex)).toBeGreaterThan(Z_INDEX.inline);
    expect(Number(button.parentElement?.style.zIndex)).toBeLessThan(Z_INDEX.panel);
    expect(button.parentElement?.style.pointerEvents).toBe('none');
    expect(native.rail.querySelectorAll('[role=tab]')).toHaveLength(2);
    expect([button.style.left, button.style.top, button.style.width, button.style.height]).toEqual(['1837px', '294px', '62px', '42px']);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    vi.mocked(runTransactionJourneySearch).mockResolvedValueOnce({ ok: true, data: {
      current: { recordId: '701', recordType: 'invoice', relationship: 'current' }, relatedTransactions: [], warnings: [],
    } });
    childLaunch.mockImplementation(async () => { await journey.onAction!(context); return { ok: true }; });
    button.focus();
    button.click();
    button.click();
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledTimes(1));
    expect(childLaunch).toHaveBeenCalledExactlyOnceWith('transaction-journey-map', hostUrl, { isTopFrame: true });
    expect(doc.querySelectorAll(map)).toHaveLength(1);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    doc.dispatchEvent(new f.host.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }) as unknown as Event);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(doc.activeElement).toBe(button);

    native.drawer.remove();
    const replacement = addRail(f);
    await vi.waitFor(() => expect(replacement.drawer.contains(button)).toBe(true));
    expect(doc.querySelectorAll('#nsp-tjm-rail-button')).toHaveLength(1);
    expect(replacement.rail.querySelectorAll('[role=tab]')).toHaveLength(2);
    const duplicate = addRail(f);
    await vi.waitFor(() => expect(button.isConnected).toBe(false));
    duplicate.drawer.remove();
    await vi.waitFor(() => expect(button.isConnected).toBe(true));
    f.frame.remove();
    await vi.waitFor(() => expect(button.isConnected).toBe(false));
    expect(runTransactionJourneySearch).toHaveBeenCalledTimes(1);
  });

  it('fits a shortcut under a single visible native tab and removes it from hidden or empty rails', async () => {
    const { f, doc, context } = await setupRail();
    const { rail } = addRail(f);
    const list = rail.querySelector<HTMLElement>('ul')!;
    list.style.rowGap = '7px';
    const rows = list.querySelectorAll<HTMLElement>('li');
    rows[1].setAttribute('aria-hidden', 'true');
    await journey.onPageLoad!(context);
    const id = '#nsp-tjm-rail-button';
    await vi.waitFor(() => expect(doc.querySelector<HTMLElement>(id)?.style.top).toBe('240px'));
    const inner = rail.parentElement!.parentElement!;
    for (const [hide, show] of [
      [() => rail.setAttribute('aria-hidden', 'true'), () => rail.removeAttribute('aria-hidden')],
      [() => { inner.style.display = 'none'; }, () => { inner.style.display = ''; }],
      [() => { (rail as HTMLElement).style.visibility = 'hidden'; }, () => { (rail as HTMLElement).style.visibility = ''; }],
      [() => { rows[0].hidden = true; }, () => { rows[0].hidden = false; }],
    ]) {
      hide();
      await vi.waitFor(() => expect(doc.querySelector(id)).toBeNull());
      show();
      await vi.waitFor(() => expect(doc.querySelector(id)).toBeTruthy());
    }
    vi.mocked(rail.getBoundingClientRect).mockReturnValue(new DOMRect(1836, 174, 63, 80));
    rows[0].classList.add('resized');
    await vi.waitFor(() => expect(doc.querySelector(id)).toBeNull());
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
  });

  it.each(['disabled', 'edit', 'mismatch', 'duplicate rail', 'flow off'] as const)('omits the rail action on %s', async reason => {
    const { f, doc, resolve, context } = await setupRail(reason !== 'disabled', reason === 'edit' ? hostUrl + '?e=T' : hostUrl);
    if (reason === 'mismatch') f.frame.src = invoice.replace('701', '702');
    addRail(f);
    if (reason === 'duplicate rail') addRail(f);
    const settings = { enableOrderToCash: reason !== 'flow off' };
    await journey.onPageLoad!({ ...context, settings });
    if (reason === 'disabled') await vi.waitFor(() => expect(resolve).toHaveBeenCalled());
    await new Promise(done => setTimeout(done, 0));
    expect(doc.querySelector('#nsp-tjm-rail-button')).toBeNull();
    expect(childLaunch).not.toHaveBeenCalled();
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
  });

  it('requires the Classic child launch policy before mounting a readable Next shell drawer', async () => {
    const f = fixture();
    f.useSelfParent();
    const policy = await import('../src/core/feature-launch-service');
    const service = policy.createFeatureLaunchService({
      readToggles: async () => ({ 'transaction-journey-map': false }), readSettings: async () => ({}),
      getBrowserSupport: async () => ({ chromium: true, firefox: false, safari: false }),
    });
    const resolve = vi.spyOn(policy, 'resolveFeatureLaunch').mockImplementation(service.resolve);
    vi.stubGlobal('document', f.host.document);
    try {
      await expect(journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope })).rejects.toThrow(/disabled/);
      expect(f.host.document.querySelector(map)).toBeNull();
      expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    } finally { resolve.mockRestore(); }
  });

  it('preserves the normal launch policy when Journey is disabled', async () => {
    const f = fixture();
    const { createFeatureLaunchService } = await import('../src/core/feature-launch-service');
    const service = createFeatureLaunchService({
      readToggles: async () => ({ 'transaction-journey-map': false }), readSettings: async () => ({}),
      getBrowserSupport: async () => ({ chromium: true, firefox: false, safari: false }),
    });
    await expect(service.resolve({ featureId: 'transaction-journey-map', url: hostUrl, root: f.doc }))
      .rejects.toThrow(/disabled/);
    installOpenTransport(f);
    await f.mount();
    childLaunch.mockResolvedValue({ ok: false, error: 'Feature is disabled: transaction-journey-map' });
    vi.stubGlobal('document', f.host.document);
    await expect(journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope }))
      .rejects.toThrow(/settings or permissions/);
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    expect(isJourneyFormUnavailable('Feature is disabled: transaction-journey-map')).toBe(false);
  });

  it.each([undefined, { id: 'fixture-extension', tab: { id: 9 } }])('uses the live DOM identity if the lease host rejects sender %o', async sender => {
    const f = fixture();
    Object.defineProperties(f.child, { parent: { value: f.host }, top: { value: f.host } });
    f.doc.documentElement.setAttribute('data-nsp-content-runtime', childDocumentId);
    vi.mocked(browser.tabs.connect).mockImplementation((_id, info) => {
      const [client, server] = portPair(info!.name!, sender);
      queueMicrotask(() => serveJourneyHost(server, f.host as unknown as globalThis.Window));
      return client;
    });
    installOpenTransport(f);
    await f.mount();
    vi.stubGlobal('document', f.host.document);
    await journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope });
    await vi.waitFor(() => expect(runTransactionJourneySearch).toHaveBeenCalledOnce());
    expect(browser.tabs.sendMessage).toHaveBeenCalledWith(9,
      expect.objectContaining({ type: JOURNEY_OPEN_CHILD, readableToken: childDocumentId }), {});
    f.host.history.replaceState({}, '', '/next/invoice/702');
    await vi.waitFor(() => expect(f.doc.querySelector(map)).toBeNull());
  });

  it('refuses to deliver a queued open after replacement or navigation', async () => {
    const f = fixture();
    installOpenTransport(f);
    await f.mount();
    vi.stubGlobal('document', f.host.document);
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) => {
      if (typeof message==='object' && message!==null && 'type' in message && message.type===JOURNEY_OPEN_SHELL) {
        f.host.history.replaceState({}, '', '/next/invoice/702');
        f.frame.remove();
        return relayJourneyOpen(message as Parameters<typeof relayJourneyOpen>[0],
          {id:'fixture-extension',frameId:0,tab:{id:9},url:f.host.location.href});
      }
    });
    await expect(journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope })).rejects.toThrow(/changed/);
    expect(childLaunch).not.toHaveBeenCalled();
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
  });

  it('rejects an acknowledgement from a replaced frame even when the invoice URL stays the same', async () => {
    const f=fixture();
    installOpenTransport(f);
    await f.mount();
    vi.stubGlobal('document',f.host.document);
    vi.mocked(browser.runtime.sendMessage).mockImplementation(async (message: unknown) => {
      if (message && typeof message === 'object' && 'type' in message && message.type === JOURNEY_OPEN_SHELL) {
        const replacement=f.frame.cloneNode(false);
        f.frame.replaceWith(replacement);
        return true;
      }
    });
    await expect(journey.onAction!({ url: hostUrl, frame: { isTopFrame: true }, scope: f.scope })).rejects.toThrow(/changed/);
    expect(childLaunch).not.toHaveBeenCalled();
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
  });

  it('rejects an expired request and any sender except the matching top invoice', async () => {
    const sender={ id:'fixture-extension', tab:{id:9}, frameId:0, url:hostUrl };
    const request={ recordId:'701', documentId:childDocumentId, expiresAt:Date.now()+5000 };
    await expect(relayJourneyOpen({ ...request, expiresAt:Date.now()-1 }, sender)).resolves.toBe(false);
    for (const invalid of [ {frameId:4}, {id:'unrelated'}, {url:base+'/next/invoice/702'}, {url:hostUrl+'/edit'} ]) {
      await expect(relayJourneyOpen(request,{...sender,...invalid})).resolves.toBe(false);
    }
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('reconstructs the standard viewing URL only for a matching declared invoice', () => {
    const f=fixture();
    f.frame.src=invoice+'&traceId=fixture&spanId=fixture';
    expect(getJourneyStandardViewUrl(f.host as unknown as globalThis.Window)).toBe(base+'/app/accounting/transactions/custinvc.nl?id=701&noNextRedirect=T');
    f.frame.src=invoice+'&e=T';
    expect(getJourneyStandardViewUrl(f.host as unknown as globalThis.Window)).toBeUndefined();
  });

  it('reports a mismatched shell target on explicit open without reading it', async () => {
    const f = fixture(base + '/next/invoice/702');
    await f.mount();
    vi.stubGlobal('document', f.host.document);
    expect(journey.onAction).toBeTypeOf('function');
    await expect(journey.onAction!({ url: f.host.location.href, frame: { isTopFrame: true }, scope: f.scope }))
      .rejects.toThrow(/matching transaction frame/i);
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
    expect(f.doc.querySelector(map)).toBeNull();
  });

  it('drops a pending read after the parent moves to a different transaction', async () => {
    let release!: (value: Awaited<ReturnType<typeof readCurrentRecordSnapshot>>) => void;
    vi.mocked(readCurrentRecordSnapshot).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const f = fixture();
    await f.mount();
    f.doc.querySelector<HTMLButtonElement>(map + ' .nsp-tjm-tab')!.click();
    await vi.waitFor(() => expect(readCurrentRecordSnapshot).toHaveBeenCalled());
    f.host.history.pushState(null, '', '/next/invoice/702');
    release({ ok: true, data: { id: '701', type: 'invoice', fields: [], sublists: [] } });
    await vi.waitFor(() => expect(f.doc.querySelector(map)).toBeNull());
    expect(runTransactionJourneySearch).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong parent type', '/next/sales-order/701', invoice],
    ['wrong parent id', '/next/invoice/702', invoice],
    ['parent edit', '/next/invoice/701/edit', invoice],
    ['child edit', '/next/invoice/701', invoice + '&e=T'],
    ['missing frame flag', '/next/invoice/701', invoice.replace('classicIframe=T', 'other=1')],
    ['conflicting child ids', '/next/invoice/701', invoice + '&id=702'],
  ])('refuses %s', async (_label, parent, url) => {
    const f = fixture(base + parent, url); await f.mount(); expect(f.doc.querySelector(map)).toBeNull();
  });

  it.each(['arbitrary', 'duplicate', 'replaced', 'source mismatch'])('keeps the control out of a %s frame', async mode => {
    const f = fixture();
    if (mode === 'arbitrary') f.frame.id = 'other';
    if (mode === 'duplicate') { const other = f.host.document.createElement('iframe'); other.id = 'classicIframe'; f.host.document.body.append(other); }
    if (mode === 'replaced') Object.defineProperty(f.frame, 'contentWindow', { value: f.host });
    if (mode === 'source mismatch') f.frame.src = invoice.replace('701', '702');
    await f.mount(); expect(f.doc.querySelector(map)).toBeNull();
  });
});
