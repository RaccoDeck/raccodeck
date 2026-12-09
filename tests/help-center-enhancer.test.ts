// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountHelpCenterEnhancer, type HelpCenterEnhancerController, type HelpCenterEnhancerOptions } from '../src/modules/help-center-enhancer/help-center-search';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { disposeLocaleRuntime, setTestLocale, t } from '../src/ui/i18n';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/shadow-surface', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/core/ui-kit/shadow-surface')>();
  return { ...actual, createShadowSurface: (options: Parameters<typeof actual.createShadowSurface>[0]) => {
    const surface = actual.createShadowSurface(options);
    roots.set(surface.host, surface.root);
    return surface;
  } };
});

const fixture = readFileSync('tests/fixtures/help-center-enhancer.html', 'utf8');
const controllers: HelpCenterEnhancerController[] = [];
let roots: WeakMap<Element, ShadowRoot>;
let highlights: Map<string, Set<Range>>;
let restoreHighlight: () => void;
let restoreRegistry: () => void;
const settle = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function override(target: object, name: string, value: unknown): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  Object.defineProperty(target, name, { configurable: true, value });
  return () => { if (descriptor) Object.defineProperty(target, name, descriptor); else Reflect.deleteProperty(target, name); };
}
function mount(extra: Partial<HelpCenterEnhancerOptions> = {}) {
  const article = document.querySelector<HTMLElement>('#help-article')!;
  const controller = mountHelpCenterEnhancer(document, { article, wide: false, onWideChange: vi.fn(), ...extra });
  controllers.push(controller);
  const host = document.querySelector<HTMLElement>('[data-nsp-shadow-surface="help-center-search"]')!;
  const root = roots.get(host)!;
  const input = root.querySelector<HTMLInputElement>('input')!;
  const count = root.querySelector('.nsp-help-count')!;
  const note = root.querySelector('.nsp-help-note')!;
  const button = (action: string) => root.querySelector<HTMLButtonElement>(`[data-nsp-help-action="${action}"]`)!;
  const query = (value: string) => { input.value = value; input.dispatchEvent(new Event('input', { bubbles: true })); };
  return { article, controller, host, root, input, count, note, button, query };
}
function key(target: EventTarget, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init });
  target.dispatchEvent(event); return event;
}

beforeEach(() => {
  document.documentElement.innerHTML = fixture;
  roots = new WeakMap(); highlights = new Map();
  // The wrapper above captures the real helper's closed root only for assertions.
  restoreRegistry = override(document.defaultView!, 'CSS', { highlights });
  // happy-dom has no painted CSS Highlight implementation. This mirrors its Range-set
  // API to test ownership and matching; it does not certify browser rendering.
  restoreHighlight = override(document.defaultView!, 'Highlight', class extends Set<Range> { constructor(...ranges: Range[]) { super(ranges); } });
  disposeLocaleRuntime(); setTestLocale('en');
});
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.destroy();
  expect(document.querySelector('[data-nsp-overlay-portal]')).toBeNull();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  resetObserverBus(); disposeLocaleRuntime(); restoreHighlight(); restoreRegistry(); vi.restoreAllMocks();
  document.documentElement.removeAttribute('data-theme'); document.body.replaceChildren();
});

describe('Help Center local search controller', () => {
  it('owns a closed accessible SVG surface and restores exact native markup/listeners', () => {
    const article = document.querySelector<HTMLElement>('#help-article')!;
    article.setAttribute('data-nsp-help-center-enhancer', 'preexisting');
    article.setAttribute('data-nsp-help-center-wide', 'preexisting-wide');
    article.style.maxWidth = '700px';
    const before = article.outerHTML, link = document.querySelector('#native-link')!;
    const clicked = vi.fn((event: Event) => event.preventDefault()); link.addEventListener('click', clicked);
    const ui = mount({ wide: true }); ui.query('search.create');
    expect(ui.host.shadowRoot).toBeNull(); expect(ui.root.mode).toBe('closed');
    expect(ui.root.querySelectorAll('button')).toHaveLength(4);
    for (const button of ui.root.querySelectorAll('button')) {
      expect(button.getAttribute('aria-label')).toBeTruthy(); expect(button.querySelector('svg')).not.toBeNull();
    }
    expect(ui.count.getAttribute('aria-live')).toBe('polite');
    expect(document.querySelectorAll('mark')).toHaveLength(0);
    expect(ui.article.querySelector('#native-link')).toBe(link);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); expect(clicked).toHaveBeenCalledOnce();
    ui.controller.destroy(); ui.controller.destroy();
    expect(article.outerHTML).toBe(before); expect(highlights.size).toBe(0);
    expect(document.querySelector('[data-nsp-shadow-surface="help-center-search"]')).toBeNull();
    expect(document.querySelector('[data-nsp-native-bridge^="help-center"]')).toBeNull();
  });

  it('finds literal case-insensitive text across inline nodes, excludes controls/hidden text, and wraps navigation', () => {
    const ui = mount(); ui.query('search.create');
    expect(ui.count.textContent).toBe('1 / 3');
    const matches = [...highlights.entries()].find(([name]) => name.startsWith('nsp-help-matches-'))![1];
    expect([...matches].map(range => range.toString().toLowerCase())).toEqual(['search.create', 'search.create', 'search.create']);
    expect(key(ui.input, { key: 'Enter' }).defaultPrevented).toBe(true); expect(ui.count.textContent).toBe('2 / 3');
    key(ui.input, { key: 'Enter', shiftKey: true }); expect(ui.count.textContent).toBe('1 / 3');
    ui.button('previous').click(); expect(ui.count.textContent).toBe('3 / 3');
    ui.button('next').click(); expect(ui.count.textContent).toBe('1 / 3');
    ui.query('<img src=x onerror=alert(1)>'); expect(ui.count.textContent).toBe('1 / 1');
    expect(document.querySelector('img')).toBeNull();
  });

  it('uses bounded result/text/query limits and clears matches for empty queries', () => {
    const ui = mount(); ui.article.textContent = 'needle '.repeat(600); ui.query('needle');
    expect(ui.count.textContent).toBe('1 / 500'); expect(ui.note.textContent).toContain('limit');
    ui.article.textContent = 'a'.repeat(250_001) + 'needle'; ui.query('needle');
    expect(ui.count.textContent).toBe('0 / 0'); expect(ui.note.textContent).toContain('limit');
    ui.query(''); expect(ui.button('next').disabled).toBe(true);
    expect([...highlights.values()].every(matches => matches.size === 0)).toBe(true);
  });

  it('refreshes matches after native article mutations without altering replacement text nodes', async () => {
    const ui = mount(); ui.query('search.create');
    const replacement = document.createTextNode('search.create new article');
    ui.article.replaceChildren(replacement); await settle();
    expect(ui.article.firstChild).toBe(replacement); expect(ui.count.textContent).toBe('1 / 1');
    replacement.textContent = 'different article'; await settle(); expect(ui.count.textContent).toBe('0 / 0');
  });

  it('degrades without highlights while preserving the user selection', () => {
    restoreHighlight(); restoreHighlight = override(window, 'Highlight', undefined);
    const ui = mount(), selected = document.createRange(); selected.selectNodeContents(document.querySelector('#native-target')!);
    const selection = document.getSelection()!; selection.removeAllRanges(); selection.addRange(selected);
    const original = selection.toString(); ui.query('search.create'); ui.button('next').click();
    expect(ui.count.textContent).toBe('2 / 3'); expect(ui.note.textContent).toContain('Highlighting is unavailable');
    expect(selection.toString()).toBe(original); ui.controller.destroy(); expect(selection.toString()).toBe(original);
  });

  it('does not delete a newer highlight owner on cleanup', () => {
    const ui = mount(); ui.query('search.create');
    const name = [...highlights.keys()][0], replacement = new Set<Range>(); highlights.set(name, replacement);
    ui.controller.destroy(); expect(highlights.get(name)).toBe(replacement); expect(highlights.size).toBe(1);
  });

  it('persists the wide switch, rolls back failure, and preserves external native changes', async () => {
    const onWideChange = vi.fn().mockRejectedValueOnce(new Error('storage unavailable')).mockResolvedValue(undefined);
    const ui = mount({ onWideChange }); ui.button('wide').click();
    expect(ui.article.hasAttribute('data-nsp-help-center-wide')).toBe(true); expect(ui.button('wide').disabled).toBe(true);
    await settle(); expect(onWideChange).toHaveBeenCalledWith(true); expect(ui.article.hasAttribute('data-nsp-help-center-wide')).toBe(false);
    expect(ui.note.textContent).toContain('Could not save');
    ui.button('wide').click(); await settle(); expect(ui.button('wide').getAttribute('aria-checked')).toBe('true');
    ui.controller.setWide(false); expect(ui.article.hasAttribute('data-nsp-help-center-wide')).toBe(false);
    ui.controller.setWide(true); ui.article.setAttribute('data-nsp-help-center-wide', 'native-replacement');
    ui.article.style.color = 'red'; ui.controller.destroy();
    expect(ui.article.getAttribute('data-nsp-help-center-wide')).toBe('native-replacement'); expect(ui.article.style.color).toBe('red');
  });

  it('ignores stale wide persistence failure after an externally supplied preference or destruction', async () => {
    let reject!: (reason: Error) => void;
    const ui = mount({ onWideChange: () => new Promise<void>((_resolve, fail) => { reject = fail; }) });
    ui.button('wide').click(); ui.controller.setWide(true); reject(new Error('old request')); await settle();
    expect(ui.button('wide').getAttribute('aria-checked')).toBe('true'); expect(ui.note.textContent).not.toContain('Could not save');
    ui.button('wide').click(); ui.controller.destroy(); reject(new Error('destroyed request')); await settle();
    expect(document.querySelector('[data-nsp-help-center-wide]')).toBeNull();
  });

  it('delegates exact text only through the supplied native-search callback, serializes and reports failure', async () => {
    let reject!: (reason: Error) => void;
    const callback = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const ui = mount({ onGlobalSearch: callback }); ui.query('N/record & <query>');
    key(ui.input, { key: 'Enter', altKey: true }); key(ui.input, { key: 'Enter', altKey: true });
    expect(callback).toHaveBeenCalledOnce(); expect(callback).toHaveBeenCalledWith('N/record & <query>'); expect(ui.button('global').disabled).toBe(true);
    reject(new Error('native unavailable')); await settle(); expect(ui.note.textContent).toContain('Could not open');
    const replacement = mount(); replacement.query('query'); expect(replacement.button('global').disabled).toBe(true);
    expect(key(replacement.input, { key: 'Enter', altKey: true }).defaultPrevented).toBe(false);
  });

  it('focuses from / and Ctrl/Cmd+K without hijacking edits, overlays, prevented keys or other shadow surfaces', () => {
    const ui = mount();
    for (const init of [{ key: '/' }, { key: '/', shiftKey: true }, { key: 'k', ctrlKey: true }, { key: 'k', metaKey: true }]) {
      ui.input.blur(); expect(key(document.body, init).defaultPrevented).toBe(true); expect(ui.root.activeElement).toBe(ui.input);
    }
    for (const init of [{ key: '?', shiftKey: true }, { key: 'k', ctrlKey: true, shiftKey: true }, { key: '/', isComposing: true }]) {
      ui.input.blur(); expect(key(document.body, init).defaultPrevented).toBe(false);
    }
    const nativeInput = document.querySelector<HTMLInputElement>('#external-input')!; nativeInput.focus();
    expect(key(nativeInput, { key: '/' }).defaultPrevented).toBe(false); nativeInput.blur();
    const editor = document.querySelector<HTMLElement>('[contenteditable]')!;
    expect(key(editor, { key: '/' }).defaultPrevented).toBe(false);
    const prevent = (event: Event) => event.preventDefault(); document.body.addEventListener('keydown', prevent);
    key(document.body, { key: '/' }); expect(ui.root.activeElement).not.toBe(ui.input); document.body.removeEventListener('keydown', prevent);
    const dialog = document.createElement('div'); dialog.setAttribute('role', 'dialog'); document.body.append(dialog);
    expect(key(document.body, { key: '/' }).defaultPrevented).toBe(false); dialog.remove();
    const foreign = document.createElement('native-editor'); document.body.append(foreign);
    foreign.attachShadow({ mode: 'closed' }).append(document.createElement('input'));
    expect(key(foreign, { key: '/' }).defaultPrevented).toBe(false);
    const nativeHost = document.createElement('div'); document.body.append(nativeHost);
    const nativeRoot = nativeHost.attachShadow({ mode: 'closed' }), nativeEditor = document.createElement('input');
    nativeRoot.append(nativeEditor); nativeEditor.focus();
    expect(key(nativeEditor, { key: '/' }).defaultPrevented).toBe(false);
  });

  it('updates localized controls in place and follows the declared host theme', async () => {
    document.documentElement.dataset.theme = 'dark'; const ui = mount(); ui.query('search.create'); ui.controller.focusSearch();
    expect(ui.host.dataset.theme).toBe('dark'); const before = ui.input.placeholder;
    setTestLocale('fr');
    expect(ui.input.placeholder).toBe(t('helpCenterSearchPlaceholder')); expect(ui.input.placeholder).not.toBe(before);
    expect(ui.root.querySelector('input')).toBe(ui.input); expect(ui.input.value).toBe('search.create'); expect(ui.count.textContent).toBe('1 / 3');
    expect(ui.root.activeElement).toBe(ui.input);
    document.documentElement.dataset.theme = 'light'; await settle(); expect(ui.host.dataset.theme).toBe('light');
  });

  it('remounts without duplicate surfaces and rejects stale or unbounded article targets', () => {
    const first = mount({ wide: true }); first.query('search.create'); const second = mount(); first.controller.destroy();
    expect(document.querySelectorAll('[data-nsp-shadow-surface="help-center-search"]')).toHaveLength(1);
    second.article.remove(); expect(key(document.body, { key: '/' }).defaultPrevented).toBe(false);
    second.controller.setWide(true); expect(second.article.hasAttribute('data-nsp-help-center-wide')).toBe(false);
    expect(() => mountHelpCenterEnhancer(document, { article: second.article, wide: false, onWideChange() {} })).toThrow('bounded article');
    expect(() => mountHelpCenterEnhancer(document, { article: document.body, wide: false, onWideChange() {} })).toThrow('bounded article');
  });
});
