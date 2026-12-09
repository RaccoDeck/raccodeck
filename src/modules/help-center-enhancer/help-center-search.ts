import { createSvgIcon } from '../../core/icons/svg-icon';
import { registerDocumentSearchShortcut } from '../../core/dom/search-shortcuts';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createNativeStyleBridge } from '../../core/ui-kit/native-style-bridge';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import { createShadowSurface } from '../../core/ui-kit/shadow-surface';
import { subscribeToLocale, t } from '../../ui/i18n';

export interface HelpCenterEnhancerOptions {
  /** A connected, bounded native article admitted by the caller's URL/DOM guard. */
  article: HTMLElement;
  wide: boolean;
  onWideChange: (wide: boolean) => Promise<void> | void;
  /** Delegates to a verified native search control; never constructs an endpoint. */
  onGlobalSearch?: (query: string) => Promise<void> | void;
}
export interface HelpCenterEnhancerController {
  destroy(): void;
  setWide(wide: boolean): void;
  focusSearch(): void;
}
const MAX_TEXT = 250_000;
const MAX_NODES = 12_000;
const MAX_MATCHES = 500;
const MAX_QUERY = 160;
let nextSession = 0;
const controllers = new WeakMap<Document, HelpCenterEnhancerController>();
const EXCLUDED = 'script,style,noscript,template,input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[hidden],[aria-hidden="true"],[inert],[data-nsp-shadow-surface],[data-nsp-overlay-owner]';
const BLOCK = 'p,li,td,th,pre,h1,h2,h3,h4,h5,h6,div,section,article,br';
const WIDE_CSS = `
[data-nsp-help-center-wide] { max-width: min(95vw, 1800px) !important; width: 95% !important; margin-inline: auto !important; }
[data-nsp-help-center-wide] .ns-enhanced-page,
[data-nsp-help-center-wide] > .help-center__article__content__wrapper,
[data-nsp-help-center-wide] > .help-center__article__content__wrapper > .help-center__article__content__style { max-width: 100% !important; width: 100% !important; }
[data-nsp-help-center-wide] table.formal { width: 100% !important; }
[data-nsp-help-center-wide] pre, [data-nsp-help-center-wide] code { max-width: 100% !important; }
[data-nsp-help-center-wide] pre { overflow-x: auto; }
[data-nsp-help-center-wide] :not(pre) > code { overflow-wrap: anywhere; }
`;
const SEARCH_CSS = `${redwoodTokenCss}
:host { position: fixed; top: 18px; right: 24px; max-width: calc(100vw - 48px); font: 13px system-ui, sans-serif; }
:host([data-nsp-help-bottom]) { top: auto; bottom: 18px; }
.nsp-help-search { color: var(--nsp-rds-text-primary); background: var(--nsp-rds-surface-base); border: 1px solid var(--nsp-rds-border-divider); border-radius: 6px; padding: 8px; box-shadow: 0 3px 14px #0002; opacity: .82; }
.nsp-help-search:hover, .nsp-help-search:focus-within { opacity: 1; }
.nsp-help-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.nsp-help-query { min-width: 100px; width: 190px; flex: 1; color: inherit; background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-field-border); border-radius: 3px; padding: 6px; font: inherit; }
.nsp-help-button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: 1px solid var(--nsp-rds-border-divider); border-radius: 3px; background: var(--nsp-rds-surface-subtle); color: inherit; cursor: pointer; }
.nsp-help-button:hover { background: var(--nsp-rds-surface-selected); }
.nsp-help-button:disabled { opacity: .45; cursor: default; }
.nsp-help-button[aria-checked="true"] { background: var(--nsp-rds-surface-selected); border-color: var(--nsp-rds-border-selected); }
.nsp-help-button:focus-visible, .nsp-help-query:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
.nsp-help-previous { transform: rotate(180deg); }
.nsp-help-count { min-width: 45px; text-align: center; font-variant-numeric: tabular-nums; }
.nsp-help-note { color: var(--nsp-rds-text-secondary); max-width: 450px; margin-top: 5px; line-height: 1.35; }
.nsp-help-note:empty { display: none; }
`;

interface Segment { node: Text; start: number; end: number }
interface TextIndex { text: string; segments: Segment[]; limited: boolean }
interface HighlightRegistry {
  get(name: string): unknown;
  set(name: string, value: unknown): unknown;
  delete(name: string): boolean;
}
type HighlightWindow = Window & {
  Highlight?: new (...ranges: Range[]) => unknown;
  CSS?: { highlights?: HighlightRegistry };
};

function indexArticle(article: HTMLElement): TextIndex {
  const doc = article.ownerDocument;
  const walker = doc.createTreeWalker(article, 4);
  const segments: Segment[] = [];
  let text = '', nodes = 0, previousBlock: Element | null = null, limited = false;
  const hidden = new WeakMap<Element, boolean>();
  const isHidden = (element: Element): boolean => {
    const cached = hidden.get(element);
    if (cached !== undefined) return cached;
    const style = doc.defaultView?.getComputedStyle(element);
    const value = Boolean(element.matches(EXCLUDED) || style?.display === 'none' || style?.visibility === 'hidden'
      || (element !== article && element.parentElement && isHidden(element.parentElement)));
    hidden.set(element, value);
    return value;
  };
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (++nodes > MAX_NODES || text.length >= MAX_TEXT) { limited = true; break; }
    const parent = node.parentElement;
    if (!parent || isHidden(parent) || !node.textContent) continue;
    const block = parent.closest(BLOCK);
    if (segments.length && block !== previousBlock) text += '\n';
    previousBlock = block;
    const value = node.textContent.slice(0, MAX_TEXT - text.length);
    segments.push({ node: node as Text, start: text.length, end: text.length + value.length });
    text += value;
    if (value.length !== node.textContent.length) { limited = true; break; }
  }
  return { text, segments, limited };
}

function findRanges(doc: Document, index: TextIndex, query: string): { ranges: Range[]; limited: boolean } {
  const ranges: Range[] = [];
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  let match: RegExpExecArray | null;
  let cursor = 0;
  while ((match = expression.exec(index.text))) {
    if (ranges.length === MAX_MATCHES) return { ranges, limited: true };
    const start = match.index, end = start + match[0].length;
    while (cursor < index.segments.length && index.segments[cursor].end <= start) cursor++;
    const first = index.segments[cursor];
    let lastIndex = cursor;
    while (lastIndex < index.segments.length && index.segments[lastIndex].end < end) lastIndex++;
    const last = index.segments[lastIndex];
    if (!first || !last || start < first.start || end > last.end) continue;
    const range = doc.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    ranges.push(range);
  }
  return { ranges, limited: index.limited };
}

/** Owns its surface, native markers and CSS Highlights; never rewrites native text. */
export function mountHelpCenterEnhancer(doc: Document, options: HelpCenterEnhancerOptions): HelpCenterEnhancerController {
  const { article } = options;
  if (!article.isConnected || article.ownerDocument !== doc || article === doc.body || article === doc.documentElement) {
    throw new Error('Help Center requires a connected, bounded article in its owning document.');
  }
  controllers.get(doc)?.destroy();
  const session = ++nextSession;
  const matchName = `nsp-help-matches-${session}`, activeName = `nsp-help-active-${session}`;
  const view = doc.defaultView as HighlightWindow | null;
  const registry = view?.CSS?.highlights;
  const HighlightConstructor = view?.Highlight;
  let highlightsAvailable = Boolean(registry && HighlightConstructor);
  const ownedHighlights = new Map<string, unknown>();
  const bridge = createNativeStyleBridge({ moduleId: 'help-center-enhancer', document: doc, css: `
[data-nsp-help-center-enhancer]::highlight(${matchName}), [data-nsp-help-center-enhancer] *::highlight(${matchName}) { background-color: #ffe49c; color: #161513; }
[data-nsp-help-center-enhancer]::highlight(${activeName}), [data-nsp-help-center-enhancer] *::highlight(${activeName}) { background-color: #a8d8ed; color: #161513; text-decoration: underline; }
` });
  bridge.mark(article);
  let surface: ReturnType<typeof createShadowSurface>;
  try { surface = createShadowSurface({ document: doc, owner: 'help-center-search', slot: 'search', css: SEARCH_CSS, mode: 'closed' }); }
  catch (error) { bridge.destroy(); throw error; }
  // SuiteAnswers reserves the top-right header for its native support control.
  if (article.matches('.help-center__article-detail__card')) surface.host.setAttribute('data-nsp-help-bottom', '');
  const panel = doc.createElement('section'); panel.className = 'nsp-help-search';
  const row = doc.createElement('div'); row.className = 'nsp-help-row';
  const input = doc.createElement('input'); input.className = 'nsp-help-query'; input.type = 'search'; input.maxLength = MAX_QUERY;
  input.autocomplete = 'off'; input.spellcheck = false;
  const count = doc.createElement('span'); count.className = 'nsp-help-count'; count.setAttribute('role', 'status'); count.setAttribute('aria-live', 'polite'); count.setAttribute('aria-atomic', 'true');
  const note = doc.createElement('div'); note.className = 'nsp-help-note'; note.id = `nsp-help-note-${session}`; note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
  input.setAttribute('aria-describedby', note.id);
  const button = (action: string, icon: Parameters<typeof createSvgIcon>[1]): HTMLButtonElement => {
    const element = doc.createElement('button'); element.type = 'button'; element.className = 'nsp-help-button'; element.dataset.nspHelpAction = action;
    element.append(createSvgIcon(doc, icon)); return element;
  };
  const previous = button('previous', 'chevron-down'); previous.firstElementChild?.classList.add('nsp-help-previous');
  const next = button('next', 'chevron-down'), global = button('global', 'search'), wide = button('wide', 'columns');
  wide.setAttribute('role', 'switch');
  row.append(input, count, previous, next, global, wide); panel.append(row, note); surface.root.append(panel);
  let destroyed = false, ranges: Range[] = [], current = -1, limited = false, isWide = false, wideBusy = false, globalBusy = false;
  let wideRevision = 0;
  let error: 'wide' | 'global' | undefined;
  let wideBridge: ReturnType<typeof createNativeStyleBridge> | undefined;
  const currentArticle = () => !destroyed && article.isConnected && article.ownerDocument === doc;
  const clearHighlights = () => {
    for (const [name, value] of ownedHighlights) if (registry && registry.get(name) === value) registry.delete(name);
    ownedHighlights.clear();
  };
  const renderHighlights = () => {
    clearHighlights();
    if (!highlightsAvailable || !registry || !HighlightConstructor || !currentArticle()) return;
    try {
      for (const [name, matches] of [[matchName, ranges], [activeName, current < 0 ? [] : [ranges[current]]]] as const) {
        const highlight = new HighlightConstructor(...matches); registry.set(name, highlight); ownedHighlights.set(name, highlight);
      }
    } catch { clearHighlights(); highlightsAvailable = false; }
  };
  const render = () => {
    if (destroyed) return;
    const label = (element: HTMLElement, key: string, fallback: string) => { const value = t(key, fallback); element.setAttribute('aria-label', value); element.title = value; };
    label(panel, 'helpCenterSearchLabel', 'Search this article'); label(input, 'helpCenterSearchLabel', 'Search this article');
    input.placeholder = t('helpCenterSearchPlaceholder', 'Find in this article');
    label(previous, 'helpCenterSearchPrevious', 'Previous result (Shift+Enter)'); label(next, 'helpCenterSearchNext', 'Next result (Enter)');
    label(global, options.onGlobalSearch ? 'helpCenterSearchGlobal' : 'helpCenterSearchGlobalUnavailable', options.onGlobalSearch ? 'Search Help Center (Alt+Enter)' : 'Native Help Center search is unavailable on this page');
    label(wide, 'helpCenterWideLabel', 'Wide article layout'); wide.setAttribute('aria-checked', String(isWide)); wide.setAttribute('aria-busy', String(wideBusy));
    count.textContent = t('helpCenterSearchCount', '{current} / {total}').replace('{current}', String(current + 1)).replace('{total}', String(ranges.length));
    previous.disabled = next.disabled = !ranges.length || !currentArticle();
    global.disabled = globalBusy || !options.onGlobalSearch || !input.value.trim() || !currentArticle(); wide.disabled = wideBusy || !currentArticle();
    const notes: string[] = [];
    if (error === 'wide') notes.push(t('helpCenterSearchWideFailed', 'Could not save the article layout preference.'));
    if (error === 'global') notes.push(t('helpCenterSearchGlobalFailed', 'Could not open the native Help Center search.'));
    if (!input.value.trim()) notes.push(t('helpCenterSearchEmpty', 'Search this article'));
    else if (!ranges.length) notes.push(t('helpCenterSearchNoMatches', 'No results in this article.'));
    if (limited) notes.push(t('helpCenterSearchLimited', 'Search limit reached; some article text or results are omitted.'));
    if (!highlightsAvailable && ranges.length) notes.push(t('helpCenterSearchNoHighlight', 'Highlighting is unavailable in this browser. Use the arrows to move through results.'));
    note.textContent = notes.join(' ');
  };
  const updateSearch = () => {
    if (!currentArticle()) { clearHighlights(); ranges = []; current = -1; render(); return; }
    error = undefined;
    const query = input.value.slice(0, MAX_QUERY).trim();
    const result = query ? findRanges(doc, indexArticle(article), query) : { ranges: [], limited: false };
    ranges = result.ranges; limited = result.limited || input.value.length > MAX_QUERY; current = ranges.length ? 0 : -1;
    renderHighlights(); render();
  };
  const move = (direction: number) => {
    if (!currentArticle() || !ranges.length) return;
    current = (current + direction + ranges.length) % ranges.length;
    const range = ranges[current];
    if (!article.contains(range.startContainer) || !article.contains(range.endContainer)) { updateSearch(); return; }
    range.startContainer.parentElement?.scrollIntoView?.({ block: 'center', behavior: 'auto' });
    const bounds = typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : undefined;
    if (bounds && bounds.height && view) view.scrollBy?.({ top: bounds.top + bounds.height / 2 - view.innerHeight / 2, behavior: 'auto' });
    renderHighlights(); render();
  };
  const applyWide = (value: boolean) => {
    if (!currentArticle()) return;
    if (value && !wideBridge) {
      wideBridge = createNativeStyleBridge({ moduleId: 'help-center-wide', document: doc, css: WIDE_CSS }); wideBridge.mark(article);
    } else if (!value && wideBridge) { wideBridge.destroy(); wideBridge = undefined; }
    isWide = value; render();
  };
  const changeWide = async () => {
    if (wideBusy || !currentArticle()) return;
    const revision = ++wideRevision, before = isWide, desired = !isWide;
    wideBusy = true; error = undefined; applyWide(desired);
    try { await options.onWideChange(desired); }
    catch { if (currentArticle() && revision === wideRevision) { applyWide(before); error = 'wide'; } }
    finally { if (!destroyed && revision === wideRevision) { wideBusy = false; render(); } }
  };
  const runGlobal = async () => {
    const query = input.value.slice(0, MAX_QUERY).trim();
    if (!currentArticle() || globalBusy || !query || !options.onGlobalSearch) return;
    globalBusy = true; error = undefined; render();
    try { await options.onGlobalSearch(query); }
    catch { if (currentArticle()) error = 'global'; }
    finally { if (!destroyed) { globalBusy = false; render(); } }
  };
  const focusSearch = () => { if (currentArticle()) { input.focus({ preventScroll: true }); input.select(); } };
  const hasOtherOverlay = () => Array.from(doc.querySelectorAll<HTMLElement>('dialog[open],[role="dialog"],[aria-modal="true"],[data-nsp-overlay-owner]')).some(element => {
    if (element === surface.host || element.contains(surface.host) || element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
    const style = view?.getComputedStyle(element); return style?.display !== 'none' && style?.visibility !== 'hidden';
  });
  const removeSearchShortcut = registerDocumentSearchShortcut(doc, {
    commandK: true, canFocus: () => currentArticle() && !hasOtherOverlay(), focus: focusSearch,
  });
  const onInputKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.key !== 'Enter' || event.ctrlKey || event.metaKey) return;
    if (event.altKey && !options.onGlobalSearch) return;
    event.preventDefault(); event.stopPropagation();
    if (event.altKey) void runGlobal(); else move(event.shiftKey ? -1 : 1);
  };
  input.addEventListener('input', updateSearch); input.addEventListener('keydown', onInputKey);
  previous.addEventListener('click', () => move(-1)); next.addEventListener('click', () => move(1));
  wide.addEventListener('click', () => { void changeWide(); }); global.addEventListener('click', () => { void runGlobal(); });
  const unsubscribeLocale = subscribeToLocale(render);
  const unsubscribeArticle = subscribeDomMutations(`help-center-search:${session}`, updateSearch, article, { characterData: true, attributeFilter: ['hidden', 'aria-hidden', 'style', 'class'] });
  const controller: HelpCenterEnhancerController = {
    focusSearch,
    setWide(value) { if (destroyed) return; ++wideRevision; wideBusy = false; error = undefined; applyWide(value); },
    destroy() {
      if (destroyed) return;
      destroyed = true; ++wideRevision;
      const failures: unknown[] = [];
      for (const dispose of [unsubscribeArticle, unsubscribeLocale,
        removeSearchShortcut,
        () => input.removeEventListener('input', updateSearch),
        () => input.removeEventListener('keydown', onInputKey),
        clearHighlights, () => wideBridge?.destroy(), () => bridge.destroy(), () => surface.destroy()]) {
        try { dispose(); } catch (error) { failures.push(error); }
      }
      ranges = [];
      if (controllers.get(doc) === controller) controllers.delete(doc);
      if (failures.length) throw new AggregateError(failures, 'Help Center cleanup was incomplete.');
    },
  };
  controllers.set(doc, controller); applyWide(options.wide); render();
  return controller;
}
