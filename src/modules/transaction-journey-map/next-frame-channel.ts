import { getJourneyNativeTarget } from '../../core/netsuite/journey-target';
import { browser } from 'wxt/browser';
import { JOURNEY_CHILD_CHANNEL, JOURNEY_HOST_CHANNEL, JOURNEY_OPEN_CHILD, JOURNEY_OPEN_SHELL, JOURNEY_RETRY_ON_SHELL_READY, JOURNEY_SHELL_AVAILABLE } from '../../core/messaging/journey-frame';
import { subscribeToHistoryChanges } from '../../core/navigation/location-change-watcher';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { getNextRecordRoute } from '../../core/netsuite/record-context';
import { getJourneyNextTarget, isJourneyNextRecordType, normalizeTransactionRecordType } from './record-type';

type Port = ReturnType<typeof browser.runtime.connect>;
const PROOF = 'raccodeck.journey.frame-proof.v1';
const deadline = 5_000;
const provenDocuments = new WeakMap<HTMLIFrameElement, { documentId: string }>();
const isDocumentToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token);

function isView(url: URL): boolean {
  return ['edit', 'e'].every(key => url.searchParams.getAll(key).every(value => /^(?:f|false|0)$/i.test(value)));
}

function frameIdentity(raw: string, base: string): { url: URL; type: string; id: string } | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(raw, base);
  if (!url || !isView(url) || url.searchParams.getAll('classicIframe').join() !== 'T'
    || url.searchParams.getAll('id').length !== 1) return undefined;
  const id = url.searchParams.get('id')!;
  const file = /^\/app\/accounting\/transactions\/([a-z0-9_-]+)\.nl$/i.exec(url.pathname)?.[1];
  const type = normalizeTransactionRecordType(file);
  if (type && /^[1-9]\d{0,19}$/.test(id)) return { url, type, id };
}

function uniqueJourneyFrame(doc: Document): HTMLIFrameElement | undefined {
  const frames = doc.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
  const el = frames[0];
  if (frames.length !== 1 || !el.isConnected || el.hasAttribute('srcdoc')
    || el.closest('[data-nsp-injected],[data-nsp-overlay-portal],[data-nsp-shadow-surface],[id^="nsp-"]')) return;
  return el;
}

function nextJourneyRoute(raw: string) {
  const parent = resolveSameOriginNetSuiteHttpsUrl(raw, raw);
  if (!parent || !isView(parent) || parent.pathname.split('/').includes('edit')) return undefined;
  const route = getNextRecordRoute(parent);
  if (!route?.transaction || !route.recordId || !/^[1-9]\d{0,19}$/.test(route.recordId)
    || parent.searchParams.getAll('id').some(id => id !== route.recordId)) return undefined;
  return {
    id: route.recordId,
    type: normalizeTransactionRecordType(route.slug === 'requisition' ? 'purchaserequisition' : route.recordType),
  };
}

function matchesHostRoute(view: Window, child: ReturnType<typeof frameIdentity>): boolean {
  const owner = nextJourneyRoute(view.location.href);
  return !!owner && !!child && owner.type === child.type && owner.id === child.id;
}

function declaredJourneyTarget(view: Window) {
  const frame = uniqueJourneyFrame(view.document);
  if (view !== view.top || !frame || frame.hasAttribute('sandbox')) return undefined;
  const target = frameIdentity(frame.getAttribute('src') ?? '', view.location.href);
  const route = getJourneyNextTarget(view.location.href);
  return target && getJourneyNativeTarget(target.url.href) && route?.recordType === target.type && route.recordId === target.id ? { frame, target } : undefined;
}

/** Capture the real native document from the shell. NetSuite can replace the child's parent property. */
export function captureReadableJourneyTransaction(view: Window) {
  const match = declaredJourneyTarget(view);
  if (!match) return;
  try {
    const { frame, target } = match;
    const doc = frame.contentDocument;
    const owner = doc?.defaultView;
    if (!doc || !owner || owner.top !== view || owner.frameElement !== frame || frame.contentWindow !== owner
      || owner.document !== doc || doc.location.href !== target.url.href || !doc.body?.isConnected) return;
    // Navigation timing corroborates the committed native URL even after a same-document history rewrite.
    // The one-shot reader separately authorizes the shell sender and checks the native current record.
    const documentTimeOrigin = owner.performance.timeOrigin;
    if (!Number.isFinite(documentTimeOrigin) || documentTimeOrigin <= 0) return;
    const navigation = owner.performance.getEntriesByType('navigation');
    const committed = navigation.length === 1 && frameIdentity(navigation[0].name, view.location.href);
    if (!committed || committed.url.origin !== target.url.origin || committed.url.pathname !== target.url.pathname
      || committed.id !== target.id) return;
    const shellRoot = view.document.documentElement, shellBody = view.document.body;
    const root = doc.documentElement, body = doc.body, shellUrl = view.location.href;
    const current = () => {
      try {
        const latest = declaredJourneyTarget(view);
        return view.location.href === shellUrl && view.document.documentElement === shellRoot && view.document.body === shellBody
          && latest?.frame === frame && latest.target.url.href === target.url.href && frame.contentWindow === owner
          && frame.contentDocument === doc && owner.document === doc && owner.frameElement === frame && owner.top === view
          && doc.location.href === target.url.href && doc.documentElement === root && doc.body === body && body.isConnected;
      } catch { return false; }
    };
    return { doc, documentTimeOrigin, url: target.url.href, recordId: target.id, recordType: target.type, current };
  } catch { return; }
}

export function captureReadableJourneyInvoice(view: Window) {
  const form = captureReadableJourneyTransaction(view);
  return form?.recordType === 'invoice' ? form : undefined;
}

export function getJourneyStandardViewUrl(view: Window): string | undefined {
  const match = declaredJourneyTarget(view);
  if (!match) return undefined;
  const url = new URL(match.target.url.pathname, match.target.url.origin);
  url.searchParams.set('id', match.target.id);
  url.searchParams.set('noNextRedirect', 'T');
  return url.href;
}

/** Correlate the readable parent and the live child DOM after the browser has attested the child URL. */
export function matchesReadableJourneyHost(view: Window): boolean | undefined {
  if (view.parent !== view.top || view === view.top) return false;
  const actual = frameIdentity(view.location.href, view.location.href);
  if (!actual || !isJourneyNextRecordType(actual.type)) return undefined;
  try {
    // Other supported Next aliases retain their existing port-based lifecycle.
    if (view.parent.location.pathname.startsWith('/next/records/')) return undefined;
    const owner = declaredJourneyTarget(view.parent);
    if (!owner || owner.frame.contentWindow !== view || owner.target.url.origin !== actual.url.origin
      || owner.target.url.pathname !== actual.url.pathname || owner.target.id !== actual.id) return false;
    const doc = owner.frame.contentDocument;
    return doc ? doc === view.document : undefined;
  } catch { return undefined; }
}

const formUnavailable = 'The transaction form did not confirm opening Journey. Retry once the form is ready.';

export function isJourneyFormUnavailable(error?: string): boolean {
  return error === formUnavailable || error === 'The next UI adapter does not provide record-fields-read.'
    || error === 'The next UI adapter does not provide content-document.';
}

/** Observe a readable host via captured event targets. Never acquire a different parent document after navigation. */
export function watchReadableJourneyHost(view: Window, refresh: () => void, shell?: Window): () => void {
  let parent: Window;
  let doc: Document;
  try { parent = shell ?? view.parent; doc = parent.document; } catch { return () => {}; }
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes'
      ? (record.target as Element).localName === 'iframe'
      : [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1
        && ((node as Element).matches('iframe#classicIframe') || (node as Element).querySelector('iframe#classicIframe'))))) refresh();
  });
  observer.observe(doc, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'src', 'srcdoc', 'sandbox'] });
  const unwatch = subscribeToHistoryChanges(parent, refresh);
  const navigation = (parent as Window & { navigation?: EventTarget }).navigation;
  navigation?.addEventListener('currententrychange', refresh);
  parent.addEventListener('popstate', refresh);
  const onLoad = (event: Event) => { if ((event.target as Element | null)?.id === 'classicIframe') refresh(); };
  doc.addEventListener('load', onLoad, true);
  return () => {
    doc.removeEventListener('load', onLoad, true);
    observer.disconnect();
    navigation?.removeEventListener('currententrychange', refresh);
    try { parent.removeEventListener('popstate', refresh); } catch { /* The parent may have become inaccessible. */ }
    try { unwatch(); } catch { /* The captured parent history may have been retired. */ }
  };
}

const openTimeout = 10_000;
function validOpenDeadline(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > Date.now() && value <= Date.now() + openTimeout;
}

export async function openJourneyFromShell(view: Window, authorized: () => boolean): Promise<void> {
  const match = declaredJourneyTarget(view);
  if (!match) throw new Error('A matching transaction frame is unavailable.');
  const initial = view.location.href;
  const expiresAt = Date.now() + openTimeout;
  let readableDocument: Document | null = null;
  try { readableDocument = match.frame.contentDocument; } catch { /* An isolated child needs its proven browser document ID. */ }
  const readableToken = readableDocument?.documentElement.getAttribute('data-nsp-content-runtime');
  const proven = provenDocuments.get(match.frame);
  const current = () => {
    const latest = declaredJourneyTarget(view);
    if (!authorized() || view.location.href !== initial || latest?.frame !== match.frame || latest.target.url.href !== match.target.url.href) return false;
    if (proven) return provenDocuments.get(match.frame)?.documentId === proven.documentId;
    try { return !!readableDocument && match.frame.contentDocument === readableDocument; } catch { return false; }
  };
  // Wake the enabled child if its initial connection expired. Only its own validated drawer may acknowledge.
  void browser.runtime.sendMessage(JOURNEY_SHELL_AVAILABLE).catch(() => undefined);
  if (!proven && !isDocumentToken(readableToken)) throw new Error(formUnavailable);
  for (const delay of [0, 250, 750, 1500]) {
    if (delay) await new Promise<void>(resolve => view.setTimeout(resolve, delay));
    if (!current()) throw new Error('The transaction frame changed.');
    const documentId = proven?.documentId;
    if (!validOpenDeadline(expiresAt)) throw new Error(formUnavailable);
    const reply = await new Promise<unknown>(resolve => {
      const timer = view.setTimeout(() => resolve(false), expiresAt - Date.now());
      void browser.runtime.sendMessage({ type: JOURNEY_OPEN_SHELL, recordId: match.target.id, recordType: match.target.type, documentId, readableToken, expiresAt })
        .then(resolve, () => resolve(false)).finally(() => view.clearTimeout(timer));
    });
    if (!current()) throw new Error('The transaction frame changed.');
    if (reply === true) return;
    if (reply === 'blocked') throw new Error('Journey is unavailable under the current form settings or permissions.');
  }
  throw new Error(formUnavailable);
}

export async function relayJourneyOpen(request: { recordId?: unknown; recordType?: unknown; documentId?: unknown; readableToken?: unknown; expiresAt?: unknown }, sender: { id?: string; frameId?: number; tab?: { id?: number }; url?: string }): Promise<boolean | 'blocked'> {
  const tabId = sender.tab?.id;
  const route = sender.url && getJourneyNextTarget(sender.url);
  if (sender.id !== browser.runtime.id || sender.frameId !== 0 || typeof tabId !== 'number' || !route
    || route.recordType !== request.recordType || route.recordId !== request.recordId) return false;
  if (!validOpenDeadline(request.expiresAt) || (!isDocumentToken(request.documentId) && !isDocumentToken(request.readableToken))) return false;
  const reply = await browser.tabs.sendMessage(tabId, {
    type: JOURNEY_OPEN_CHILD, origin: new URL(sender.url!).origin, recordId: route.recordId, recordType: route.recordType, expiresAt: request.expiresAt,
    readableToken: isDocumentToken(request.documentId) ? undefined : request.readableToken,
  }, isDocumentToken(request.documentId) ? { documentId: request.documentId } : {}).catch(() => false);
  return reply === 'blocked' ? 'blocked' : reply === true;
}

export function listenForJourneyOpen(view: Window, eligible: () => boolean, open: (expiresAt: number) => Promise<boolean | 'blocked'>): () => void {
  const listener: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (message, sender, respond) => {
    if (message?.type !== JOURNEY_OPEN_CHILD || sender?.id !== browser.runtime.id || sender.tab || !validOpenDeadline(message.expiresAt) || !eligible()) return;
    const target = frameIdentity(view.location.href, view.location.href);
    if (!target || target.type !== message.recordType || !isJourneyNextRecordType(target.type) || target.url.origin !== message.origin || target.id !== message.recordId) return;
    if (message.readableToken !== undefined && (!matchesReadableJourneyHost(view) || !isDocumentToken(message.readableToken)
      || view.document.documentElement.getAttribute('data-nsp-content-runtime') !== message.readableToken)) return;
    void open(message.expiresAt).then(respond, () => respond(false));
    return true;
  };
  browser.runtime.onMessage.addListener(listener);
  return () => browser.runtime.onMessage.removeListener(listener);
}

export function relayJourneyShellAvailable(sender: { id?: string; frameId?: number; tab?: { id?: number }; url?: string }): void {
  const tabId = sender.tab?.id;
  if (sender.id !== browser.runtime.id || sender.frameId !== 0 || typeof tabId !== 'number'
    || !sender.url || !nextJourneyRoute(sender.url)) return;
  void browser.tabs.sendMessage(tabId, JOURNEY_RETRY_ON_SHELL_READY).catch(() => undefined);
}

// A host-ready hint only initiates the existing independent broker/WindowProxy proof.
export function createJourneyShellAnnouncer(view: Window, announce: () => void) {
  let previous: HTMLIFrameElement | undefined;
  let lastRecord: string | undefined;
  return (loadedFrame?: EventTarget | null) => {
    const frame = uniqueJourneyFrame(view.document);
    if (!frame || !matchesHostRoute(view, frameIdentity(frame.getAttribute('src') ?? '', view.location.href))) {
      previous = undefined;
      lastRecord = undefined;
      return;
    }
    if (loadedFrame && loadedFrame !== frame) return;
    const record = view.location.pathname;
    if (!loadedFrame && previous === frame && lastRecord === record) return;
    previous = frame;
    lastRecord = record;
    announce();
  };
}

function disconnect(port: Port): void {
  try { port.disconnect(); } catch { /* The peer already closed its extension context. */ }
}

/** The browser supplies the child identity and routes the other end to frame zero in the same tab.
 * Only lease status, a nonce and a bounded integer request ID cross these extension ports. */
export function brokerJourneyFrame(child: Port): void {
  const sender = child.sender;
  const raw = sender?.url;
  const target = raw && frameIdentity(raw, raw);
  if (!target || sender?.id !== browser.runtime.id || !Number.isInteger(sender.frameId) || sender.frameId! <= 0
    || !Number.isInteger(sender.tab?.id)) {
    disconnect(child);
    return;
  }
  const canonical = new URL(target.url.pathname, target.url.origin);
  canonical.searchParams.set('id', target.id);
  canonical.searchParams.set('classicIframe', 'T');
  // Only this child port receives its own browser-attested target, even if the shell port cannot connect.
  child.postMessage({ verifiedTarget: canonical.href });
  const host = browser.tabs.connect(sender.tab!.id!, { frameId: 0, name: JOURNEY_HOST_CHANNEL });
  const nonce = crypto.randomUUID();
  host.onMessage.addListener(message => {
    if (message === 'ready') host.postMessage({ target: canonical.href, nonce, documentId: sender.documentId });
    else if (message === 'armed') child.postMessage({ probe: nonce });
    else if (typeof message === 'boolean') child.postMessage(message);
    else if (Number.isSafeInteger(message?.checked) && typeof message.allowed === 'boolean') {
      child.postMessage({ checked: message.checked, allowed: message.allowed });
    }
  });
  child.onMessage.addListener(message => {
    if (Number.isSafeInteger(message?.check)) host.postMessage({ check: message.check });
  });
  child.onDisconnect.addListener(() => disconnect(host));
  host.onDisconnect.addListener(() => disconnect(child));
}

/** Verify the actual WindowProxy against the unique declared frame. Its document may intentionally be opaque. */
export function serveJourneyHost(port: Port, view: Window): () => void {
  const doc = view.document;
  if (view !== view.top || port.sender?.id !== browser.runtime.id || port.sender.tab) {
    disconnect(port);
    return () => { };
  }
  let target: ReturnType<typeof frameIdentity>;
  let nonce: string | undefined;
  let documentProof: { documentId: string } | undefined;
  let source: MessageEventSource | null = null;
  let provenFrame: HTMLIFrameElement | undefined;
  let last: boolean | undefined;
  let finished = false;
  const allowed = () => {
    if (!target || !source || !provenFrame || provenFrame !== uniqueJourneyFrame(doc) || source !== provenFrame.contentWindow) return false;
    const child = frameIdentity(provenFrame.getAttribute('src') ?? '', view.location.href);
    return child?.id === target.id
      && child.url.origin === target.url.origin && child.url.pathname === target.url.pathname
      && matchesHostRoute(view, child);
  };
  const refresh = () => {
    if (finished) return;
    const next = allowed();
    if (last !== next) {
      last = next;
      port.postMessage(next);
    }
  };
  const proof = (event: MessageEvent) => {
    if (!event.isTrusted || !target || source || event.origin !== target.url.origin
      || event.data?.type !== PROOF || event.data.nonce !== nonce) return;
    const el = uniqueJourneyFrame(doc);
    if (!el || !event.source || event.source !== el.contentWindow) return;
    provenFrame = el;
    if (documentProof) provenDocuments.set(el, documentProof);
    source = event.source;
    view.clearTimeout(timer);
    refresh();
  };
  const observer = new MutationObserver(records => {
    if (records.some(record => record.type === 'attributes'
      ? record.target === provenFrame || (record.target as Element).id === 'classicIframe'
      : [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1
        && ((node as Element).matches('iframe#classicIframe') || (node as Element).querySelector('iframe#classicIframe'))))) refresh();
  });
  observer.observe(doc, { subtree: true, childList: true, attributes: true, attributeFilter: ['id', 'src', 'srcdoc'] });
  const unwatch = subscribeToHistoryChanges(view, refresh);
  const nav = (view as Window & { navigation?: EventTarget }).navigation;
  view.addEventListener('message', proof);
  view.addEventListener('popstate', refresh);
  nav?.addEventListener('currententrychange', refresh);
  function dispose() {
    if (finished) return;
    finished = true;
    view.clearTimeout(timer);
    if (provenFrame && provenDocuments.get(provenFrame) === documentProof) provenDocuments.delete(provenFrame);
    observer.disconnect();
    unwatch();
    view.removeEventListener('message', proof);
    view.removeEventListener('popstate', refresh);
    view.removeEventListener('pagehide', dispose);
    nav?.removeEventListener('currententrychange', refresh);
    disconnect(port);
  }
  const timer = view.setTimeout(dispose, deadline);
  view.addEventListener('pagehide', dispose);
  port.onDisconnect.addListener(dispose);
  port.onMessage.addListener(message => {
    if (finished) return;
    if (!target && typeof message?.nonce === 'string' && typeof message.target === 'string') {
      target = frameIdentity(message.target, view.location.href);
      if (!target) {
        dispose();
        return;
      }
      nonce = message.nonce;
      if (isDocumentToken(message.documentId)) documentProof = { documentId: message.documentId };
      port.postMessage('armed');
    } else if (Number.isSafeInteger(message?.check)) {
      refresh();
      port.postMessage({ checked: message.check, allowed: allowed() });
    }
  });
  port.postMessage('ready');
  return dispose;
}

export interface JourneyChildLease { verifiesDocument(): boolean; check(): Promise<boolean>; dispose(): void; }

/** Post only the one-use random proof to the direct parent. Admission can arrive only through the extension Port. */
export function observeJourneyChild(view: Window, changed: (allowed: boolean) => void): JourneyChildLease {
  const document = view.document;
  let verifiedTarget: ReturnType<typeof frameIdentity>;
  let port: Port | undefined;
  let disposed = false;
  let admitted = false;
  let retry = 0;
  let sequence = 0;
  let timer: number | undefined;
  const pending = new Map<number, (allowed: boolean) => void>();
  const revoke = () => {
    if (admitted) {
      admitted = false;
      changed(false);
    }
    for (const finish of pending.values()) finish(false);
  };
  const connect = () => {
    if (disposed || typeof browser.runtime.connect !== 'function') return;
    let current: Port;
    try {
      current = browser.runtime.connect({ name: JOURNEY_CHILD_CHANNEL });
    } catch {
      revoke();
      return;
    }
    port = current;
    current.onMessage.addListener(message => {
      if (disposed || current !== port) return;
      if (typeof message?.verifiedTarget === 'string') {
        verifiedTarget = frameIdentity(message.verifiedTarget, view.location.href);
        changed(admitted);
      } else if (typeof message?.probe === 'string' && view.parent === view.top && view.parent !== view) {
        view.parent.postMessage({ type: PROOF, nonce: message.probe }, view.location.origin);
      } else if (typeof message === 'boolean' && admitted !== message) {
        admitted = message;
        if (admitted) retry = 0;
        changed(admitted);
      } else if (Number.isSafeInteger(message?.checked)) pending.get(message.checked)?.(message.allowed === true && admitted);
    });
    current.onDisconnect.addListener(() => {
      if (current !== port) return;
      port = undefined;
      revoke();
      if (!disposed && retry < 4) timer = view.setTimeout(connect, 250 * 2 ** retry++);
    });
  };
  const onShellReady: Parameters<typeof browser.runtime.onMessage.addListener>[0] = (message, sender) => {
    if (message !== JOURNEY_RETRY_ON_SHELL_READY || sender?.id !== browser.runtime.id || sender.tab
      || disposed || admitted) return;
    view.clearTimeout(timer);
    if (port) {
      const unfinished = port;
      port = undefined;
      disconnect(unfinished);
      revoke();
    }
    // Reuse the remaining retry budget. An exhausted child gets exactly one attempt per hint.
    connect();
  };
  browser.runtime.onMessage?.addListener(onShellReady);
  connect();
  return {
    verifiesDocument() {
      if (!verifiedTarget || disposed || view.document !== document) return false;
      const actual = frameIdentity(view.location.href, view.location.href);
      return !!actual && actual.url.origin === verifiedTarget.url.origin && actual.url.pathname === verifiedTarget.url.pathname
        && actual.id === verifiedTarget.id;
    },
    check() {
      if (!admitted || !port) return Promise.resolve(false);
      const id = ++sequence;
      return new Promise(resolve => {
        const finish = (value: boolean) => {
          view.clearTimeout(timeout);
          pending.delete(id);
          resolve(value);
        };
        const timeout = view.setTimeout(() => {
          finish(false);
          if (port) disconnect(port);
        }, deadline);
        pending.set(id, finish);
        try {
          port!.postMessage({ check: id });
        } catch {
          finish(false);
          revoke();
        }
      });
    },
    dispose() {
      disposed = true;
      browser.runtime.onMessage?.removeListener(onShellReady);
      view.clearTimeout(timer);
      revoke();
      if (port) disconnect(port);
    },
  };
}
