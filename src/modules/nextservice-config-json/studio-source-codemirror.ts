import { Compartment, EditorState, type Transaction } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { bracketMatching, foldEffect, foldGutter, foldKeymap, HighlightStyle, syntaxHighlighting, unfoldAll } from '@codemirror/language';
import { search, SearchQuery, setSearchQuery, findNext, findPrevious } from '@codemirror/search';
import { setDiagnostics } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import { parseFsmDocument } from './studio-document';
import { createSvgIcon } from './studio-primitives';

interface SourceDiagnostic { message: string; offset?: number; }
interface SourceOptions {
  source: string; label: string; locale: 'en' | 'fr'; theme: 'light' | 'dark' | 'inherit';
  onChange(source: string): void; onUndo(): void; onRedo(): void; onFind(): void;
}
export interface CodeMirrorSource {
  readonly view: EditorView;
  setSource(source: string): void; setDiagnostics(diagnostics: readonly SourceDiagnostic[]): void;
  setTheme(theme: 'light' | 'dark' | 'inherit'): void; setLocale(locale: 'en' | 'fr', label: string): void;
  setBusy(busy: boolean): void; find(query: string, previous: boolean): boolean;
  fold(depth: 0 | 1 | 2): void; unfold(): void; focus(): void; dispose(): void;
}

const normalized = (source: string) => source.replace(/\r\n?/g, '\n');
/** CodeMirror counts CRLF as one character. Keep its coordinates separate from exact source bytes. */
function coordinates(source: string) {
  const rawEnds: number[] = [], normalizedEnds: number[] = [];
  for (const match of source.matchAll(/\r\n/g)) {
    normalizedEnds.push(match.index + 1 - rawEnds.length); rawEnds.push(match.index + 2);
  }
  function count(ends: number[], position: number) {
    let low = 0, high = ends.length;
    while (low < high) { const mid = (low + high) >>> 1; if (ends[mid] <= position) low = mid + 1; else high = mid; }
    return low;
  }
  return { raw: (position: number) => position + count(normalizedEnds, position), display: (position: number) => position - count(rawEnds, position) };
}
function appearance(mode: 'light' | 'dark' | 'inherit') {
  const dark = mode === 'dark';
  // CSS variables follow the owning shell immediately, without a feature preference
  // or observer. Standalone exports retain their independent light/dark palette.
  const color = (token: string, light: string, night: string) => mode === 'inherit' ? `var(--nsp-rds-${token})` : dark ? night : light;
  return [EditorView.theme({
    '&': { color: color('text-primary','#292621','#f3f1ee'), backgroundColor: color('field-surface','#fff','#211f1d'), height: 'min(64vh, 780px)', minHeight: '320px', border: '1px solid var(--nsp-rds-border-divider)', borderRadius: '8px' },
    '.cm-scroller': { overflow: 'auto', fontFamily: 'Consolas, "Courier New", monospace', fontSize: '13px', lineHeight: '1.6' },
    '.cm-content': { padding: '12px 0', caretColor: color('text-primary','#161513','#fff') },
    '.cm-gutters': { backgroundColor: color('surface-subtle','#f5f3f0','#2a2724'), color: color('text-secondary','#71685f','#bcb6ad'), border: 'none' },
    '.cm-activeLineGutter': { backgroundColor: color('surface-selected','#e6e1d9','#45413b') },
    '.cm-foldGutter span': { display: 'inline-flex', verticalAlign: 'middle', cursor: 'pointer', padding: '0 2px', borderRadius: '3px' },
    '.cm-foldGutter span:hover': { color: color('text-primary','#161513','#fff'), backgroundColor: color('surface-selected','#e6e1d9','#45413b') },
    '.cm-foldGutter svg': { width: '14px', height: '14px' },
    '.cm-cursor': { borderLeftColor: color('text-primary','#161513','#fff') },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: color('surface-selected','#c9e1ed','#37546c') },
    '.cm-searchMatch': { backgroundColor: color('surface-warning','#fff0a3','#685518') },
    '.cm-searchMatch-selected': { outline: '2px solid #b57621' },
  }, { dark }), syntaxHighlighting(HighlightStyle.define([
    { tag: tags.propertyName, color: color('text-link','#285c73','#b5d9ed') },
    { tag: tags.string, color: color('text-success','#466525','#c5d69b') },
    { tag: tags.number, color: color('text-warning','#855113','#f3c484') },
    { tag: [tags.bool, tags.null], color: color('text-info','#77458e','#d7b7ed') },
    { tag: tags.punctuation, color: color('text-secondary','#655c51','#c7c1b8') },
  ]))];
}
function language(locale: 'en' | 'fr', label: string) {
  return [EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }), EditorState.phrases.of(locale === 'fr' ? {
    'Fold line': 'Replier la ligne', 'Unfold line': 'Déplier la ligne', 'Folded lines': 'Lignes repliées',
    'to': 'à', 'folded code': 'code replié', 'unfold': 'déplier',
  } : {})];
}

/** Loaded only when Source is opened. No browser extension APIs or independent edit history. */
export function mountCodeMirrorSource(container: HTMLElement, options: SourceOptions): CodeMirrorSource {
  const theme = new Compartment(), locale = new Compartment(), editable = new Compartment();
  const dom = container.ownerDocument;
  let rawSource = options.source, syncing = false, disposed = false;
  const command = (run: () => void) => () => { run(); return true; };
  const root = container.getRootNode();
  const view = new EditorView({ parent: container,
    root: root instanceof dom.defaultView!.ShadowRoot ? root : dom,
    state: EditorState.create({ doc: normalized(rawSource), extensions: [
      lineNumbers(), highlightActiveLineGutter(), drawSelection(), json(), bracketMatching(), search(),
      foldGutter({ markerDOM(open) { const marker = dom.createElement('span'); marker.append(createSvgIcon(dom, open ? 'chevron-down' : 'chevron-right')); return marker; } }),
      keymap.of([{ key: 'Mod-z', run: command(options.onUndo), shift: command(options.onRedo) }, { key: 'Mod-y', run: command(options.onRedo) },
        { key: 'Mod-f', run: command(options.onFind) }, ...defaultKeymap, ...foldKeymap]),
      theme.of(appearance(options.theme)), locale.of(language(options.locale, options.label)), editable.of(EditorView.editable.of(true)),
    ] }),
    dispatchTransactions(transactions: readonly Transaction[], current: EditorView) {
      let changed = false;
      if (!syncing) for (const transaction of transactions) {
        if (!transaction.docChanged) continue;
        changed = true; const map = coordinates(rawSource), pieces: string[] = [];
        const newline = rawSource.includes('\r\n') ? '\r\n' : '\n'; let cursor = 0;
        transaction.changes.iterChanges((from, to, _newFrom, _newTo, inserted) => {
          pieces.push(rawSource.slice(cursor, map.raw(from)), inserted.toString().replace(/\n/g, newline)); cursor = map.raw(to);
        });
        pieces.push(rawSource.slice(cursor)); rawSource = pieces.join('');
      }
      current.update(transactions);
      if (changed) options.onChange(rawSource);
    },
  });
  return { view,
    setSource(source) {
      if (disposed) return; rawSource = source; const next = normalized(source);
      if (view.state.sliceDoc() === next) return;
      syncing = true; try { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } }); } finally { syncing = false; }
    },
    setDiagnostics(diagnostics) {
      if (disposed) return; const map = coordinates(rawSource);
      view.dispatch(setDiagnostics(view.state, diagnostics.map(item => { const from = Math.max(0, Math.min(view.state.doc.length, map.display(item.offset ?? 0))); return { from, to: Math.min(from + 1, view.state.doc.length), severity: 'error' as const, message: item.message }; })));
    },
    setTheme(value) { if (!disposed) view.dispatch({ effects: theme.reconfigure(appearance(value)) }); },
    setLocale(value, label) { if (!disposed) view.dispatch({ effects: locale.reconfigure(language(value, label)) }); },
    setBusy(busy) { if (!disposed) view.dispatch({ effects: editable.reconfigure([EditorView.editable.of(!busy), EditorState.readOnly.of(busy)]) }); },
    find(query, previous) {
      if (disposed || !query) return false;
      view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: query, literal: true, caseSensitive: false })) });
      return (previous ? findPrevious : findNext)(view);
    },
    fold(depth) {
      if (disposed) return; const parsed = parseFsmDocument(rawSource); if (!parsed.valid) return;
      unfoldAll(view); const map = coordinates(rawSource), effects = [];
      for (const node of parsed.nodes.values()) if (node.path.length === depth && (rawSource[node.start] === '{' || rawSource[node.start] === '[')) {
        const from = map.display(node.start + 1), to = map.display(node.end - 1); if (from < to) effects.push(foldEffect.of({ from, to }));
      }
      if (effects.length) view.dispatch({ effects });
    },
    unfold() { if (!disposed) unfoldAll(view); }, focus() { if (!disposed) view.focus(); },
    dispose() { if (disposed) return; disposed = true; view.destroy(); },
  };
}
