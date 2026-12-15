import { resolveNetSuitePageContext, type NetSuiteContentKind } from '../../platform/netsuite/page-context';
import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';
import { advanceContainingFrameLoad, getContainingFrameGeneration, subscribeContainingFrameGeneration, subscribeDocumentGeneration } from './document-generation';
export { getContainingFrameGeneration, getDocumentGeneration } from './document-generation';

export interface LocationChangeWatcherOptions {
  /** Retained for call-site compatibility; navigation is now event-driven. */
  intervalMs?: number;
  readUrl?: () => string;
  target?: Window;
}

export interface LocationChangeDetails {
  documentChanged: boolean;
  urlChanged: boolean;
}

interface HistoryPatchState {
  history: History;
  listeners: Set<() => void>;
  patchedPushState: History['pushState'];
  patchedReplaceState: History['replaceState'];
  originalPushState: History['pushState'];
  originalReplaceState: History['replaceState'];
}

const historyPatches = new WeakMap<Window, HistoryPatchState>();

function isDetachedRealmCleanupError(error: unknown): boolean {
  if (!(error instanceof TypeError)) return false;
  const message = error.message.toLowerCase();
  return message.includes("can't access dead object")
    || (message.includes('proxy') && message.includes('revoked'));
}

function runCleanupSteps(steps: ReadonlyArray<() => void>): void {
  let firstUnexpectedError: unknown;
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      if (!isDetachedRealmCleanupError(error) && firstUnexpectedError === undefined) {
        firstUnexpectedError = error;
      }
    }
  }
  if (firstUnexpectedError !== undefined) throw firstUnexpectedError;
}

export function subscribeToHistoryChanges(target: Window, listener: () => void): () => void {
  const history = target.history;
  let state = historyPatches.get(target);
  // A WindowProxy survives an iframe navigation; its History need not. Keep
  // each captured generation owned independently while earlier owners retire.
  if (!state || state.history !== history) {
    const listeners = new Set<() => void>();
    const notify = (): void => {
      for (const currentListener of [...listeners]) currentListener();
    };
    const originalPushState = history.pushState;
    const originalReplaceState = history.replaceState;
    const patchedPushState: History['pushState'] = function pushState(this: History, ...args) {
      const result = originalPushState.apply(this, args);
      notify();
      return result;
    };
    const patchedReplaceState: History['replaceState'] = function replaceState(this: History, ...args) {
      const result = originalReplaceState.apply(this, args);
      notify();
      return result;
    };
    history.pushState = patchedPushState;
    history.replaceState = patchedReplaceState;
    state = {
      history,
      listeners,
      originalPushState,
      originalReplaceState,
      patchedPushState,
      patchedReplaceState,
    };
    historyPatches.set(target, state);
  }
  const subscribedState = state;
  subscribedState.listeners.add(listener);

  return () => {
    subscribedState.listeners.delete(listener);
    if (subscribedState.listeners.size !== 0) return;
    runCleanupSteps([
      () => {
        if (subscribedState.history.pushState === subscribedState.patchedPushState) {
          subscribedState.history.pushState = subscribedState.originalPushState;
        }
      },
      () => {
        if (subscribedState.history.replaceState === subscribedState.patchedReplaceState) {
          subscribedState.history.replaceState = subscribedState.originalReplaceState;
        }
      },
      () => {
        if (historyPatches.get(target) === subscribedState) historyPatches.delete(target);
      },
    ]);
  };
}

interface ObservedDocumentSnapshot {
  document: Document;
  root: HTMLElement;
  body: HTMLElement;
  url: string;
  kind: NetSuiteContentKind;
}

/** Physical lifecycle identity is independent of native-control admission.
 * Observing a ready mixed/JET document grants no module or native action authority. */
function watchContentDocument(
  target: Window, notify: (generationChanged?: boolean) => void,
): { refresh: () => boolean; dispose: () => void } | undefined {
  const host = target.document;
  // readUrl remains a generic navigation seam. It cannot admit a non-NetSuite
  // host document (for example an about:blank window with an authored URL).
  let hostUrl: string | undefined;
  try { hostUrl = host.location?.href; } catch { return undefined; }
  if (!hostUrl || !resolveSameOriginNetSuiteHttpsUrl(hostUrl, hostUrl)) return undefined;
  const Observer = (target as Window & { MutationObserver: typeof MutationObserver }).MutationObserver;
  let disposed = false;
  let frame: HTMLIFrameElement | undefined;
  let candidate: Document | undefined;
  let candidateRoot: HTMLElement | undefined;
  let candidateBody: HTMLElement | undefined;
  let candidateAccepted = false;
  let frameBinding = 0;
  let removeFrame: (() => void) | undefined;
  let removeContent: (() => void) | undefined;
  let snapshot: ObservedDocumentSnapshot | undefined;

  const read = () => {
    const frames = host.querySelectorAll<HTMLIFrameElement>('iframe#classicIframe');
    const nextFrame = frames.length === 1 ? frames[0] : undefined;
    const unavailable = { frame: nextFrame, candidate: undefined, snapshot: undefined };
    try {
      const currentHostUrl = resolveSameOriginNetSuiteHttpsUrl(host.location.href, host.location.href);
      if (!currentHostUrl || frames.length > 1 || (nextFrame && (!nextFrame.isConnected || nextFrame.ownerDocument !== host))) return unavailable;
      const page = resolveNetSuitePageContext(host, { hostUrl: currentHostUrl.href });
      const candidate = nextFrame ? page.contentDocument : undefined;
      if (candidate && (candidate !== nextFrame!.contentDocument || candidate.defaultView?.document !== candidate)) return unavailable;
      let candidateUrl: string | undefined;
      try { candidateUrl = candidate?.location.href; } catch { /* A current readable child can protect Location. */ }
      // Pending blank children need population observation. A protected URL
      // keeps the existing same-origin transport fallback; a readable foreign
      // URL must never be overridden by the frame source.
      if (candidateUrl && candidateUrl !== 'about:blank' && candidateUrl !== 'about:srcdoc'
        && !resolveSameOriginNetSuiteHttpsUrl(candidateUrl, currentHostUrl.href)) return unavailable;
      if (candidate && !candidateUrl && !resolveSameOriginNetSuiteHttpsUrl(page.transport.contentUrl, currentHostUrl.href)) return unavailable;
      const doc = nextFrame ? candidate : host;
      const documentUrl = doc === host ? currentHostUrl.href
        : candidateUrl && candidateUrl !== 'about:blank' ? candidateUrl : page.transport.contentUrl;
      const url = doc && resolveSameOriginNetSuiteHttpsUrl(documentUrl, currentHostUrl.href);
      const ready = doc && doc === page.targetDocument && page.contentAvailability === 'ready'
        && doc.defaultView?.document === doc && doc.documentElement && doc.body && url;
      return { frame: nextFrame, candidate,
        snapshot: ready ? { document: doc, root: doc.documentElement, body: doc.body,
          url: url.href, kind: page.contentKind } : undefined };
    } catch { return unavailable; }
  };
  const bindContent = (doc: Document, accepted: boolean): (() => void) => {
    const owner = doc.defaultView;
    if (!owner) return () => undefined;
    const current = () => { if (!disposed && candidate === doc) notify(); };
    const ContentObserver = (owner as Window & { MutationObserver: typeof MutationObserver }).MutationObserver;
    const observer = new ContentObserver(current);
    const removeGeneration = subscribeDocumentGeneration(doc, () => {
      if (!disposed && candidate === doc) notify(true);
    });
    // Pending content needs a population signal. Once admitted, only shell
    // changes are observed; native rows and extension UI never refresh routes.
    observer.observe(doc, { childList: true, subtree: !accepted });
    const shellOptions = { childList: true, attributes: true,
      attributeFilter: ['data-page-theme', 'data-header', 'class'] };
    if (doc.documentElement) observer.observe(doc.documentElement, shellOptions);
    if (doc.body) observer.observe(doc.body, { attributes: true, attributeFilter: shellOptions.attributeFilter });
    owner.addEventListener('hashchange', current);
    owner.addEventListener('popstate', current);
    const navigation = (owner as Window & { navigation?: EventTarget }).navigation;
    navigation?.addEventListener('currententrychange', current);
    navigation?.addEventListener('navigate', current);
    const unsubscribeHistory = subscribeToHistoryChanges(owner, current);
    return () => runCleanupSteps([
      () => observer.disconnect(),
      removeGeneration,
      () => owner.removeEventListener('hashchange', current),
      () => owner.removeEventListener('popstate', current),
      () => navigation?.removeEventListener('currententrychange', current),
      () => navigation?.removeEventListener('navigate', current),
      unsubscribeHistory,
    ]);
  };
  const refresh = (): boolean => {
    if (disposed) return false;
    const next = read();
    const changed = snapshot?.document !== next.snapshot?.document
      || snapshot?.root !== next.snapshot?.root || snapshot?.body !== next.snapshot?.body
      || snapshot?.url !== next.snapshot?.url || snapshot?.kind !== next.snapshot?.kind;
    if (frame !== next.frame) {
      removeFrame?.(); removeFrame = undefined; frame = next.frame;
      const binding = ++frameBinding;
      if (frame) {
        const captured = frame;
        const removeGeneration = subscribeContainingFrameGeneration(captured, () => {
          if (disposed || frame !== captured || frameBinding !== binding) return;
          // A frame ABA owns a fresh listener binding even if identity survived.
          frameBinding += 1; removeFrame?.(); removeFrame = undefined; frame = undefined;
          notify(true);
        });
        const loaded = (event: Event): void => {
          if (disposed || frameBinding !== binding || frame !== captured || !captured.isConnected || event.currentTarget !== captured) return;
          const current = read();
          if (current.frame !== captured) { notify(); return; }
          const observed = current.snapshot && current.snapshot.document === current.candidate;
          if (observed) advanceContainingFrameLoad(captured, event);
          // Transport loss still retires a previous target. Only a unique,
          // ready same-origin frame creates an equal-identity load generation.
          notify(Boolean(observed));
        };
        captured.addEventListener('load', loaded);
        removeFrame = () => runCleanupSteps([() => captured.removeEventListener('load', loaded), removeGeneration]);
      }
    }
    const accepted = Boolean(next.snapshot && next.snapshot.document === next.candidate);
    if (candidate !== next.candidate || candidateRoot !== next.candidate?.documentElement
      || candidateBody !== next.candidate?.body || candidateAccepted !== accepted) {
      const retire = removeContent; removeContent = undefined;
      candidate = undefined; candidateRoot = undefined; candidateBody = undefined;
      retire?.();
      candidate = next.candidate; candidateRoot = candidate?.documentElement;
      candidateBody = candidate?.body; candidateAccepted = accepted;
      if (candidate) removeContent = bindContent(candidate, accepted);
    }
    snapshot = next.snapshot;
    return changed;
  };
  const containsClassicFrame = (node: Node): boolean => node.nodeType === 1
    && ((node as Element).matches('iframe#classicIframe')
      || (node as Element).querySelector('iframe#classicIframe') !== null);
  const observer = new Observer(records => {
    // Drain the one physical owner first: host identity and frame generation
    // must describe the same boundary even if this observer is delivered first.
    if (frame) getContainingFrameGeneration(frame);
    if (records.some(record => {
      if (record.type === 'attributes') {
        const element = record.target as Element;
        return element === host.body || element === host.documentElement
          || (element.tagName === 'IFRAME'
            && (record.attributeName === 'id' || element.matches('iframe#classicIframe')));
      }
      return [...record.addedNodes, ...record.removedNodes].some(containsClassicFrame);
    })) notify();
  });
  observer.observe(host, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['id', 'src', 'data-page-theme', 'data-header', 'class'] });
  refresh();
  return {
    refresh,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      const retireContent = removeContent; const retireFrame = removeFrame;
      removeContent = undefined; removeFrame = undefined;
      candidate = undefined; candidateRoot = undefined; candidateBody = undefined;
      snapshot = undefined; frame = undefined;
      runCleanupSteps([() => observer.disconnect(), () => retireFrame?.(), () => retireContent?.()]);
    },
  };
}

export function watchLocationChanges(
  onChange: (url: string, details: LocationChangeDetails) => void,
  options: LocationChangeWatcherOptions = {},
): () => void {
  const target = options.target ?? window;
  const readUrl = options.readUrl ?? (() => target.location.href);
  let disposed = false;
  let lastUrl = readUrl();
  let observedRoot = target.document.documentElement;
  let observedBody = target.document.body;

  let contentDocument: ReturnType<typeof watchContentDocument>;

  const check = (generationChanged = false): void => {
    if (disposed) return;
    const nextUrl = readUrl();
    const nextRoot = target.document.documentElement;
    const nextBody = target.document.body;
    const urlChanged = nextUrl !== lastUrl;
    const shellChanged = nextRoot !== observedRoot || nextBody !== observedBody;
    const documentChanged = (contentDocument?.refresh() ?? false) || shellChanged || generationChanged;
    if (!urlChanged && !documentChanged) return;
    lastUrl = nextUrl;
    if (shellChanged) {
      observedRoot = nextRoot;
      observedBody = nextBody;
    }
    onChange(nextUrl, { documentChanged, urlChanged });
  };

  const navigationCheck = (): void => check();
  target.addEventListener('hashchange', navigationCheck);
  target.addEventListener('popstate', navigationCheck);
  const navigationTarget = (target as Window & {
    navigation?: EventTarget;
  }).navigation;
  navigationTarget?.addEventListener('currententrychange', navigationCheck);
  navigationTarget?.addEventListener('navigate', navigationCheck);

  const unsubscribeHistory = subscribeToHistoryChanges(target, check);
  const removeGeneration = subscribeDocumentGeneration(target.document, () => check(true));
  contentDocument = watchContentDocument(target, check);

  return () => {
    if (disposed) return;
    disposed = true;
    runCleanupSteps([
      () => target.removeEventListener('hashchange', navigationCheck),
      () => target.removeEventListener('popstate', navigationCheck),
      () => navigationTarget?.removeEventListener('currententrychange', navigationCheck),
      () => navigationTarget?.removeEventListener('navigate', navigationCheck),
      unsubscribeHistory,
      removeGeneration,
      () => contentDocument?.dispose(),
    ]);
  };
}
