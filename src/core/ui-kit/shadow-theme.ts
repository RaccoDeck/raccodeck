import { subscribeDomMutations } from '../observer/observer-bus';

let sequence = 0;
const bindings = new WeakMap<HTMLElement, () => void>();

/** Mirrors declared ancestor themes on an owned shadow host where host-context
 * is unavailable. With no declaration, the token CSS retains its OS fallback.
 * Never changes a native ancestor or an explicit host theme owned by a caller. */
export function bindShadowTheme(host: HTMLElement, signal?: AbortSignal): () => void {
  bindings.get(host)?.();
  if (signal?.aborted || host.hasAttribute('data-theme')) return () => {};
  const doc = host.ownerDocument;
  const documentRoot = doc.documentElement;
  const id = `shadow-theme:${++sequence}`;
  const watches = new Map<Node, () => void>();
  const frames: { frame: Element; document: Document }[] = [];
  let ancestorDocument = doc;
  try {
    while (ancestorDocument.defaultView?.frameElement) {
      const frame = ancestorDocument.defaultView.frameElement;
      frames.push({ frame, document: ancestorDocument });
      ancestorDocument = frame.ownerDocument;
      if (frames.some(item => item.document === ancestorDocument)) break;
    }
  } catch { return () => {}; }
  let disposed = false;
  let mounted = host.isConnected;
  let applied: string | null = null;
  let watchSequence = 0;
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const remove of watches.values()) remove();
    watches.clear();
    for (const { frame } of frames) frame.removeEventListener('load', refresh);
    signal?.removeEventListener('abort', dispose);
    if (applied !== null && host.getAttribute('data-theme') === applied) host.removeAttribute('data-theme');
    if (bindings.get(host) === dispose) bindings.delete(host);
  };
  function refresh(): void {
    if (disposed) return;
    if (signal?.aborted || host.ownerDocument !== doc || doc.documentElement !== documentRoot
      || (mounted && !host.isConnected)
      || frames.some(({ frame, document }) => !frame.isConnected || !('contentDocument' in frame) || frame.contentDocument !== document)) {
      dispose();
      return;
    }
    // A caller took ownership after binding: preserve its value permanently.
    if (host.getAttribute('data-theme') !== applied) { dispose(); return; }
    mounted ||= host.isConnected;
    const roots = new Set<Node>([doc, ...frames.map(({ frame }) => frame.ownerDocument)]);
    let theme: string | null = null;
    let current: Element | null = host.parentElement;
    if (!current) {
      const root = host.getRootNode();
      if (root.nodeType === 11 && 'host' in root) { roots.add(root); current = (root as ShadowRoot).host; }
    }
    while (current) {
      const declared = current.getAttribute('data-theme');
      if (theme === null && (declared === 'light' || declared === 'dark')) theme = declared;
      const parent: Element | null = current.parentElement;
      if (parent) current = parent;
      else {
        const root = current.getRootNode();
        if (root.nodeType === 11 && 'host' in root) { roots.add(root); current = (root as ShadowRoot).host; }
        else current = null;
      }
    }
    if (!mounted && theme === null) {
      const declared = documentRoot?.getAttribute('data-theme');
      if (declared === 'light' || declared === 'dark') theme = declared;
    }
    for (const [root, remove] of watches) if (!roots.has(root)) { remove(); watches.delete(root); }
    for (const root of roots) if (!watches.has(root)) watches.set(root,
      subscribeDomMutations(`${id}:${++watchSequence}`, refresh, root, { attributeFilter: ['data-theme', 'src'] }));
    if (theme === applied) return;
    if (theme === null) host.removeAttribute('data-theme');
    else host.setAttribute('data-theme', theme);
    applied = theme;
  }
  bindings.set(host, dispose);
  signal?.addEventListener('abort', dispose, { once: true });
  for (const { frame } of frames) frame.addEventListener('load', refresh);
  refresh();
  return dispose;
}
