interface SearchShortcutClaim {
  /** Optional command shortcut; slash is common to document-local search tools. */
  commandK?: boolean;
  canFocus: () => boolean;
  focus: () => void;
}
interface SearchShortcutState {
  claims: SearchShortcutClaim[];
  listener: (event: KeyboardEvent) => void;
}
const documents = new WeakMap<Document, SearchShortcutState>();
const editable = (target: Element | null): boolean => Boolean(target?.closest(
  'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="combobox"]',
));

/** One document listener and one winning search surface per keystroke. */
export function registerDocumentSearchShortcut(doc: Document, claim: SearchShortcutClaim): () => void {
  let state = documents.get(doc);
  if (!state) {
    const claims: SearchShortcutClaim[] = [];
    const listener = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey) return;
      const command = event.key.toLowerCase() === 'k' && !event.shiftKey && (event.ctrlKey !== event.metaKey);
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey;
      if (!command && !slash) return;
      const target = event.target && (event.target as Node).nodeType === 1 ? event.target as Element : null;
      const active = doc.activeElement;
      // An opaque custom/closed editor is not permission to steal its typing.
      if (editable(target) || editable(active) || target?.tagName.includes('-') || target?.shadowRoot?.activeElement
        || target?.closest('[data-nsp-shadow-surface]')) return;
      if (active && active !== doc.body && active !== doc.documentElement && !active.matches('a,button,summary')) return;
      for (const candidate of [...claims].reverse()) {
        if (command && !candidate.commandK) continue;
        if (!candidate.canFocus()) continue;
        event.preventDefault();
        candidate.focus();
        return;
      }
    };
    state = { claims, listener };
    documents.set(doc, state);
    doc.addEventListener('keydown', listener);
  }
  state.claims.push(claim);
  const retained = state;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    const index = retained.claims.indexOf(claim);
    if (index >= 0) retained.claims.splice(index, 1);
    if (!retained.claims.length) {
      doc.removeEventListener('keydown', retained.listener);
      if (documents.get(doc) === retained) documents.delete(doc);
    }
  };
}
