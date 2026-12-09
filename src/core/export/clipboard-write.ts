export interface PendingExportCopy {
  completion: Promise<void>;
  listeners: Set<() => void>;
}

// A timeout/closed panel cannot cancel a write already dispatched to the OS.
// Reservations are per owner document and survive panel disposal/reopening.
const pendingCopies = new WeakMap<Document, PendingExportCopy>();

export function getPendingExportCopy(doc: Document): PendingExportCopy | undefined {
  return pendingCopies.get(doc);
}

/** Starts synchronously inside the user gesture; releases only on native settlement. */
export function beginExportCopy(doc: Document, write: () => Promise<void>): PendingExportCopy | undefined {
  if (pendingCopies.has(doc)) return undefined;
  const pending: PendingExportCopy = { completion: Promise.resolve(), listeners: new Set() };
  pendingCopies.set(doc, pending);
  try { pending.completion = write(); }
  catch (error) { pending.completion = Promise.reject(error); }
  const release = () => {
    if (pendingCopies.get(doc) === pending) pendingCopies.delete(doc);
    for (const listener of [...pending.listeners]) { try { listener(); } catch { /* Retire all observers. */ } }
    pending.listeners.clear();
  };
  void pending.completion.then(release, release);
  return pending;
}

/** Bounds feedback lifetime without releasing the underlying native reservation. */
export async function waitForExportCopy(completion: Promise<void>, doc: Document, signal: AbortSignal | undefined, timeoutMs = 5000): Promise<void> {
  let timer: number | undefined;
  let interrupt: (() => void) | undefined;
  try {
    const interruption = new Promise<never>((_, reject) => {
      interrupt = () => reject(new Error('Clipboard wait ended.'));
      timer = doc.defaultView?.setTimeout(interrupt, timeoutMs);
      signal?.addEventListener('abort', interrupt, { once: true });
      if (signal?.aborted) interrupt();
    });
    await Promise.race([completion, interruption]);
  } finally {
    if (timer !== undefined) doc.defaultView?.clearTimeout(timer);
    if (interrupt) signal?.removeEventListener('abort', interrupt);
  }
}
