import type { FeatureContext } from '../feature-contract';
import { LifecycleScope } from '../lifecycle-scope';
import { getContainingFrameGeneration, getDocumentGeneration, watchLocationChanges } from '../navigation/location-change-watcher';
import { subscribeDomMutations } from '../observer/observer-bus';
import type { NetSuiteUiAdapter } from './ui-adapter';

interface DocumentIdentity {
  document: Document;
  root: HTMLElement;
  body: HTMLElement;
  window: Window;
  url?: string;
  protectedLocation: boolean;
  history?: History;
  generation: number;
}
interface FrameIdentity {
  frame: Element;
  document: Document;
  owner: Document;
  source: string | null;
  generation: number;
}
let sequence = 0;

/** Internal DOM lifetime only: this does not admit native operations or URLs. */
export class FeatureInitializationLifetime {
  readonly scope = new LifecycleScope();
  readonly hostDocument: Document;
  readonly contentDocument: Document;
  readonly #context?: FeatureContext;
  readonly #contextUrl?: string;
  readonly #callerScope?: LifecycleScope;
  readonly #adapter?: NetSuiteUiAdapter;
  readonly #contentRoot: ParentNode;
  readonly #documents: DocumentIdentity[] = [];
  readonly #frames: FrameIdentity[] = [];
  readonly #mutationSubscriptions = new Map<Document, () => void>();
  #retired = false;
  #cleanupFailed = false;
  #onRetire?: () => void;

  constructor(context?: FeatureContext) {
    this.#context = context;
    this.#contextUrl = context?.url;
    this.#callerScope = context?.scope;
    this.#adapter = context?.uiAdapter;
    // Capture before any caller wait. Property failures retire the request.
    let host = document, content = document, contentRoot: ParentNode = document;
    try {
      host = context?.uiAdapter?.hostDocument ?? document;
      content = context?.uiAdapter?.contentDocument ?? host;
      contentRoot = context?.uiAdapter?.contentRoot ?? content;
    } catch { this.#retired = true; }
    this.hostDocument = host;
    this.contentDocument = content;
    this.#contentRoot = contentRoot;
    const abort = () => this.retire();
    this.#callerScope?.signal.addEventListener('abort', abort, { once: true });
    this.scope.add(() => this.#callerScope?.signal.removeEventListener('abort', abort));
    this.#callerScope?.add(abort);
    if (this.#callerScope?.signal.aborted) this.#retired = true;
    try {
      if (!this.#retired) this.#capture();
      if (!this.#retired) this.#observe();
    } catch { this.#retired = true; }
    if (this.#retired) void this.scope.dispose();
  }

  #capture(): void {
    const host = this.hostDocument, content = this.contentDocument;
    const addFrame = (frame: Element, doc: Document): void => {
      if (!frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== doc) throw new Error('Detached target');
      this.#frames.push({ frame, document: doc, owner: frame.ownerDocument, source: frame.getAttribute('src'), generation: getContainingFrameGeneration(frame) });
    };
    let current = content;
    const seen = new Set<Document>();
    while (current !== host) {
      if (seen.has(current)) throw new Error('Cyclic target');
      seen.add(current);
      let frame: Element | null = null;
      try { frame = current.defaultView?.frameElement ?? null; } catch { /* Adapter provenance below can identify protected Next DOM. */ }
      if (!frame && current === content) {
        // Some readable embedded realms protect frameElement. The actual
        // containing frame/document identity is DOM provenance, not authority.
        const candidates = [...host.querySelectorAll<HTMLIFrameElement>('iframe')]
          .filter(candidate => candidate.contentDocument === content);
        if (candidates.length === 1) frame = candidates[0];
      }
      if (!frame) throw new Error('Missing target provenance');
      addFrame(frame, current);
      current = frame.ownerDocument;
    }
    for (const doc of new Set([host, content, ...this.#frames.map(item => item.owner)])) {
      const root = doc.documentElement, body = doc.body, win = doc.defaultView;
      if (!root || !body || !win) throw new Error('Incomplete target');
      let url: string | undefined, protectedLocation = false;
      try { url = doc.location?.href; } catch {
        // A readable adapter-admitted child DOM may have an unreadable Location.
        // Preserve unknown URL; frame/document identity supplies DOM provenance.
        if (doc === host || !this.#frames.some(item => item.document === doc)) throw new Error('Unreadable host');
        protectedLocation = true;
      }
      if (win.document !== doc) throw new Error('Unverified window');
      const history = protectedLocation ? undefined : win.history;
      if (history && (typeof history.pushState !== 'function' || typeof history.replaceState !== 'function')) throw new Error('Unverified history');
      this.#documents.push({ document: doc, root, body, window: win, url, protectedLocation, history, generation: getDocumentGeneration(doc) });
    }
  }

  #observe(): void {
    const check = () => { this.current(); };
    for (const item of this.#documents) {
      const remove = subscribeDomMutations(`feature-initialization:${++sequence}`,
        records => this.observeMutations(records), item.document, { attributeFilter: ['src', 'id'] });
      this.#mutationSubscriptions.set(item.document, remove);
      this.scope.add(remove);
      this.scope.listen(item.window, 'pagehide', () => this.retire());
      if (!item.protectedLocation) {
        this.scope.add(watchLocationChanges(check, { target: item.window, readUrl: () => {
          try { return item.document.location.href; } catch { this.retire(); return item.url ?? ''; }
        } }));
      } else {
        this.scope.listen(item.window, 'popstate', () => this.retire());
        this.scope.listen(item.window, 'hashchange', () => this.retire());
      }
    }
    for (const item of this.#frames) this.scope.listen(item.frame, 'load', () => this.retire());
  }

  current(): boolean {
    if (this.#retired || this.#cleanupFailed || this.scope.signal.aborted || this.#callerScope?.signal.aborted) return false;
    try {
      if (this.#context?.url !== this.#contextUrl || this.#context?.scope !== this.#callerScope || this.#context?.uiAdapter !== this.#adapter
        || (this.#context?.uiAdapter && (this.#context.uiAdapter.hostDocument !== this.hostDocument
          || this.#context.uiAdapter.contentDocument !== this.contentDocument
          || (this.#context.uiAdapter.contentRoot ?? this.contentDocument) !== this.#contentRoot))) return this.#invalid();
      for (const item of this.#documents) {
        if (getDocumentGeneration(item.document) !== item.generation || item.document.documentElement !== item.root || item.document.body !== item.body
          || item.document.defaultView !== item.window || item.window.document !== item.document
          || (item.history && item.window.history !== item.history)) return this.#invalid();
        try {
          const url = item.document.location?.href;
          if (item.protectedLocation || url !== item.url) return this.#invalid();
        } catch { if (!item.protectedLocation) return this.#invalid(); }
      }
      if (!this.#frames.every(item => item.frame.isConnected && item.frame.ownerDocument === item.owner
        && 'contentDocument' in item.frame && item.frame.contentDocument === item.document
        && item.frame.getAttribute('src') === item.source
        && getContainingFrameGeneration(item.frame) === item.generation)) return this.#invalid();
      return true;
    } catch { return this.#invalid(); }
  }

  #invalid(): false { this.retire(); return false; }

  /** Relinquish a retired initializer even when the underlying IO ignores abort.
   * Both outcomes remain observed; callers must fence parsing and side effects. */
  wait<T>(operation: PromiseLike<T> | T): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const aborted = () => { this.scope.signal.removeEventListener('abort', aborted); reject(new DOMException('Initialization retired', 'AbortError')); };
      this.scope.signal.addEventListener('abort', aborted, { once: true });
      Promise.resolve(operation).then(value => {
        this.scope.signal.removeEventListener('abort', aborted);
        if (this.current()) resolve(value); else aborted();
      }, error => {
        this.scope.signal.removeEventListener('abort', aborted);
        if (this.current()) reject(error); else aborted();
      });
      if (!this.current()) aborted();
    });
  }

  /** An existing active module bus subscription can carry this same fence. */
  observeMutations(records: readonly MutationRecord[]): void {
    const owned = [...this.#documents.flatMap(item => [item.root, item.body]), ...this.#frames.map(item => item.frame)];
    const replaced = records.some(record => record.type === 'attributes'
      ? this.#frames.some(frame => record.target === frame.frame)
      : [...record.removedNodes].some(node => owned.some(target => node === target || node.contains(target))));
    if (replaced) this.retire(); else this.current();
  }

  releaseMutationSubscription(doc: Document): void {
    try { this.#mutationSubscriptions.get(doc)?.(); } catch { this.#cleanupFailed = true; this.retire(); }
    this.#mutationSubscriptions.delete(doc);
  }

  onRetire(callback: () => void): void {
    if (this.#retired) {
      try { callback(); } catch { this.#cleanupFailed = true; }
    } else this.#onRetire = callback;
  }

  retire(): void {
    if (this.#retired) return;
    this.#retired = true;
    const callback = this.#onRetire;
    this.#onRetire = undefined;
    const removers = [...this.#mutationSubscriptions.values()];
    this.#mutationSubscriptions.clear();
    for (const remove of removers) {
      try { remove(); } catch { this.#cleanupFailed = true; }
    }
    // A dead realm or one failed owner cleanup never starves other resources.
    // Failure is retained internally; it cannot be an initializer success.
    try { void this.scope.dispose().catch(() => { this.#cleanupFailed = true; }); } catch { this.#cleanupFailed = true; }
    try { callback?.(); } catch { this.#cleanupFailed = true; }
  }
}
