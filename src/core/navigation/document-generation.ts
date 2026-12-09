/** Physical DOM lifetime identity only. This service grants no URL or native
 * operation authority. One observer owns each boundary, independent of callers. */
interface BoundaryOwner {
  observer: MutationObserver;
  listeners: Set<() => void>;
  flush: (records: readonly MutationRecord[]) => void;
  disposed: boolean;
}
const documentGenerations = new WeakMap<Document, number>();
const frameGenerations = new WeakMap<Element, number>();
const documentOwners = new WeakMap<Document, BoundaryOwner>();
const frameOwners = new WeakMap<Element, BoundaryOwner>();
const admittedLoads = new WeakSet<Event>();

function notify(owner: BoundaryOwner, retiring = false): void {
  // Retiring one subscriber can remove other subscribers during notification.
  // Fresh subscribers already capture the updated boundary and need no replay.
  let firstError: unknown;
  let failed = false;
  for (const listener of [...owner.listeners]) {
    if ((!owner.disposed || retiring) && owner.listeners.has(listener)) {
      try { listener(); } catch (error) { if (!failed) firstError = error; failed = true; }
    }
  }
  if (failed) throw firstError;
}

function failOwner<K extends object>(owners: WeakMap<K, BoundaryOwner>, key: K,
  owner: BoundaryOwner, error: unknown): never {
  // Remove the failed physical owner before callbacks can install successors.
  // Preserve both the original failure and any cleanup/notification failures.
  owner.disposed = true;
  if (owners.get(key) === owner) owners.delete(key);
  const errors = [error];
  try { owner.observer.disconnect(); } catch (cleanupError) { errors.push(cleanupError); }
  try { notify(owner, true); } catch (notificationError) { errors.push(notificationError); }
  finally { owner.listeners.clear(); }
  throw errors.length === 1 ? error : new AggregateError(errors, 'Document boundary observation failed');
}

function drain(owner: BoundaryOwner | undefined): void {
  if (!owner || owner.disposed) return;
  const records = owner.observer.takeRecords();
  if (records.length) owner.flush(records);
}

export function getDocumentGeneration(doc: Document): number {
  drain(documentOwners.get(doc));
  return documentGenerations.get(doc) ?? 0;
}

export function getContainingFrameGeneration(frame: Element | null): number {
  if (!frame) return 0;
  drain(frameOwners.get(frame));
  return frameGenerations.get(frame) ?? 0;
}

/** Call only after the existing page admission checks accepted this load. */
export function advanceContainingFrameLoad(frame: Element, event: Event): void {
  if (admittedLoads.has(event)) return;
  admittedLoads.add(event);
  frameGenerations.set(frame, getContainingFrameGeneration(frame) + 1);
}

function release<K extends object>(owners: WeakMap<K, BoundaryOwner>, key: K,
  owner: BoundaryOwner, listener: () => void): () => void {
  owner.listeners.add(listener);
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    owner.listeners.delete(listener);
    if (owner.disposed) return;
    if (owner.listeners.size) return;
    owner.disposed = true;
    try { owner.observer.disconnect(); }
    finally { if (owners.get(key) === owner) owners.delete(key); }
  };
}

export function subscribeDocumentGeneration(doc: Document, listener: () => void): () => void {
  let owner = documentOwners.get(doc);
  if (!owner) {
    const Observer = (doc.defaultView as Window & { MutationObserver: typeof MutationObserver } | null)?.MutationObserver ?? MutationObserver;
    let root = doc.documentElement, body = doc.body;
    const bind = () => {
      owner!.observer.disconnect();
      owner!.observer.observe(doc, { childList: true });
      if (root) owner!.observer.observe(root, { childList: true });
    };
    const flush = (records: readonly MutationRecord[]) => {
      if (owner!.disposed) return;
      const removed = records.some(record => [...record.removedNodes].some(node =>
        node === root || node === body || (root && node.contains(root)) || (body && node.contains(body))));
      const changed = root !== doc.documentElement || body !== doc.body;
      if (!removed && !changed) return;
      documentGenerations.set(doc, (documentGenerations.get(doc) ?? 0) + 1);
      root = doc.documentElement; body = doc.body;
      if (changed) {
        try { bind(); } catch (error) { failOwner(documentOwners, doc, owner!, error); }
      }
      notify(owner!);
    };
    owner = { observer: new Observer(flush), listeners: new Set(), flush, disposed: false };
    documentOwners.set(doc, owner);
    try { bind(); } catch (error) { failOwner(documentOwners, doc, owner, error); }
  }
  // Drain before adding a successor; it must not inherit a queued old boundary.
  drain(owner);
  if (owner.disposed || documentOwners.get(doc) !== owner) return subscribeDocumentGeneration(doc, listener);
  return release(documentOwners, doc, owner, listener);
}

export function subscribeContainingFrameGeneration(frame: Element, listener: () => void): () => void {
  let owner = frameOwners.get(frame);
  if (!owner) {
    const Observer = (frame.ownerDocument.defaultView as Window & { MutationObserver: typeof MutationObserver } | null)?.MutationObserver ?? MutationObserver;
    let ancestors: Node[] = [];
    const bind = () => {
      owner!.observer.disconnect(); ancestors = [];
      // Observe the containing chain directly, never the application subtree.
      for (let parent = frame.parentNode; parent; parent = parent.parentNode) {
        ancestors.push(parent); owner!.observer.observe(parent, { childList: true });
      }
    };
    const flush = (records: readonly MutationRecord[]) => {
      if (owner!.disposed) return;
      const removed = records.some(record => [...record.removedNodes].some(node =>
        node === frame || node.contains(frame) || ancestors.includes(node)));
      if (!removed) return;
      frameGenerations.set(frame, (frameGenerations.get(frame) ?? 0) + 1);
      try { bind(); } catch (error) { failOwner(frameOwners, frame, owner!, error); }
      notify(owner!);
    };
    owner = { observer: new Observer(flush), listeners: new Set(), flush, disposed: false };
    frameOwners.set(frame, owner);
    try { bind(); } catch (error) { failOwner(frameOwners, frame, owner, error); }
  }
  drain(owner);
  if (owner.disposed || frameOwners.get(frame) !== owner) return subscribeContainingFrameGeneration(frame, listener);
  return release(frameOwners, frame, owner, listener);
}
