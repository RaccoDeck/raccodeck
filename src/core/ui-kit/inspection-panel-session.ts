import type { FeatureContext } from '../feature-contract';
import { LifecycleScope } from '../lifecycle-scope';
import { resolveFeatureContentTarget, type FeatureContentTarget } from '../netsuite/feature-content-target';
import { resolveSameOriginNetSuiteHttpsUrl } from '../netsuite/hosts';
import { subscribeDomMutations } from '../observer/observer-bus';

export interface InspectionPanelSession {
  readonly target: FeatureContentTarget;
  readonly scope: LifecycleScope;
  /** Aborted on target invalidation as well as disposal. No clipboard undo is implied. */
  readonly signal: AbortSignal;
  isCurrent(): boolean;
  dispose(): void;
}

let inspectionSequence = 0;
const panelSessions = new WeakMap<HTMLElement, InspectionPanelSession>();

function readDocumentUrl(doc: Document): string | undefined {
  // Domain-relaxed/fixture documents may have no location. A security exception
  // is different: propagate it to the fail-closed current-target check.
  const href = doc.location?.href;
  return href && href !== 'about:blank' ? href : undefined;
}

function comparableUrl(value: string, base: string): string | undefined {
  const url = resolveSameOriginNetSuiteHttpsUrl(value, base);
  if (!url) return undefined;
  url.hash = '';
  return url.href;
}

/** A snapshot owns one host/content target. Navigation invalidates it rather
 * than silently applying an old snapshot to a new page. Modules still qualify
 * their business route/structure and revalidate their own captured data.
 * Mount root before calling this factory. No native controls or page APIs run. */
export function createInspectionPanelSession(
  root: HTMLElement,
  context: FeatureContext,
  owner: string,
  onInvalidated: () => void,
): InspectionPanelSession {
  const container = root.parentElement ?? root;
  panelSessions.get(container)?.dispose();
  const host = context.uiAdapter?.hostDocument ?? context.pageContext?.hostDocument ?? root.ownerDocument;
  const target = resolveFeatureContentTarget(context, root.ownerDocument,
    (pathname) => /^\/app\//i.test(pathname) && /\.nl$/i.test(pathname));
  const expectedHost = comparableUrl(context.url, context.url);
  const expectedContent = comparableUrl(target.expectedUrl, context.url);
  const scope = new LifecycleScope();
  const activity = new AbortController();
  const frames: { frame: Element; document: Document }[] = [];
  let frameChainAvailable = true;
  let invalidated = false;
  let disposed = false;

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    activity.abort();
    root.remove();
    if (panelSessions.get(container) === session) panelSessions.delete(container);
    if (!scope.signal.aborted) void scope.dispose();
  };
  const isCurrent = (): boolean => {
    if (disposed || scope.signal.aborted) return false;
    if (!root.isConnected) { dispose(); return false; }
    // An old Document can remain connected to its own tree after the same
    // iframe loads another Document. Check this synchronously as well as from
    // observers so a late clipboard result cannot race panel-frame cleanup.
    try {
      if (!frameChainAvailable || frames.some(({ frame, document }) =>
        !frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== document,
      )) { dispose(); return false; }
    } catch { dispose(); return false; }
    if (invalidated) return false;
    let current = false;
    try {
      current = Boolean(expectedHost && expectedContent
        && comparableUrl(readDocumentUrl(host) ?? context.url, context.url) === expectedHost
        && (!context.uiAdapter || context.uiAdapter.contentDocument === target.contentDocument)
        && comparableUrl(target.liveUrl(), context.url) === expectedContent);
    } catch { /* An inaccessible/replaced document cannot authorize a copy. */ }
    if (!current) {
      invalidated = true;
      activity.abort();
      onInvalidated();
    }
    return current;
  };
  const session: InspectionPanelSession = { target, scope, signal: activity.signal, isCurrent, dispose };
  panelSessions.set(container, session);
  root.setAttribute('data-nsp-injected', owner);
  scope.signal.addEventListener('abort', dispose, { once: true });
  const parentSignal = context.scope?.signal;
  parentSignal?.addEventListener('abort', dispose, { once: true });
  scope.add(() => parentSignal?.removeEventListener('abort', dispose));

  // Ancestors are lifetime evidence only; content discovery stays in the adapter.
  const documents = new Set([host, target.contentDocument, root.ownerDocument]);
  const visitedDocuments = new Set<Document>();
  let ancestorDocument = root.ownerDocument;
  try {
    while (ancestorDocument.defaultView?.frameElement) {
      if (visitedDocuments.has(ancestorDocument)) { frameChainAvailable = false; break; }
      visitedDocuments.add(ancestorDocument);
      const frame = ancestorDocument.defaultView.frameElement;
      frames.push({ frame, document: ancestorDocument });
      ancestorDocument = frame.ownerDocument;
      documents.add(ancestorDocument);
    }
  } catch { frameChainAvailable = false; }
  const check = (): void => {
    if (disposed) return;
    isCurrent();
  };
  // Document observers do not cross shadow boundaries. Observe the owned
  // panel's tree and every enclosing shadow tree, including those containing
  // a panel iframe, so removing a wrapper disposes an otherwise idle session.
  const observerRoots = new Set<Node>(documents);
  const includeShadowAncestors = (element: Element): void => {
    const visited = new Set<Node>();
    let current: Node = element;
    while (true) {
      const treeRoot = current.getRootNode();
      if (visited.has(treeRoot) || treeRoot.nodeType !== 11 || !('host' in treeRoot)) return;
      visited.add(treeRoot);
      observerRoots.add(treeRoot);
      current = (treeRoot as ShadowRoot).host;
    }
  };
  includeShadowAncestors(root);
  for (const { frame } of frames) includeShadowAncestors(frame);
  const id = `${owner}:inspection:${++inspectionSequence}`;
  let index = 0;
  for (const observerRoot of observerRoots) {
    scope.add(subscribeDomMutations(`${id}:${index++}`, check, observerRoot, { attributeFilter: ['src', 'id'] }));
    scope.listen(observerRoot, 'load', check, true);
  }
  for (const doc of documents) {
    if (doc.defaultView) {
      scope.listen(doc.defaultView, 'popstate', check);
      scope.listen(doc.defaultView, 'hashchange', check);
    }
  }
  if (parentSignal?.aborted) dispose();
  return session;
}
