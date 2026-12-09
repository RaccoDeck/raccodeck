// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { cleanupMenuPathButton, copyMenuPath, entry, injectMenuPathButton } from '../src/modules/menu-path-copier/module.entry';

const PAGE = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const NEXT = 'https://1234567.app.netsuite.com/next/sales-order/42';
const setUrl = (url: string) => (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
const restoreClipboard: (() => void)[] = [];
const scopes: LifecycleScope[] = [];
const pending: { resolve(): void }[] = [];
function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  const result = { promise, resolve, reject };
  pending.push(result);
  return result;
}
function nativeClipboard(doc: Document, writeText: ReturnType<typeof vi.fn> | undefined) {
  const navigator = doc.defaultView!.navigator;
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: writeText ? { writeText } : undefined });
  restoreClipboard.push(() => {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else Reflect.deleteProperty(navigator, 'clipboard');
  });
}
function mount(context: FeatureContext = { url: PAGE }, parent: HTMLElement = document.body, container = parent.ownerDocument.createElement('section')) {
  if (!container.isConnected) parent.append(container);
  const helpers: FeaturePanelHelpers = { close: vi.fn(), openFeature: vi.fn(async () => {}), setBusy: vi.fn(), setStatus: vi.fn() };
  entry.renderPanel!(container, context, helpers);
  const plain = container.querySelector<HTMLButtonElement>('[data-testid="copy-plain-path-btn"]')!;
  const markdown = container.querySelector<HTMLButtonElement>('[data-testid="copy-md-path-btn"]')!;
  const root = container.querySelector<HTMLElement>('[data-testid="menu-path-copier-panel"]')!;
  const status = container.querySelector<HTMLElement>('[data-testid="menu-path-copy-status"]')!;
  return { container, helpers, plain, markdown, root, status };
}
function panelFrame() {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  Object.defineProperty(frame.contentDocument!.defaultView!, 'frameElement', { configurable: true, value: frame });
  return frame;
}
function classicFrame() {
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = PAGE;
  document.body.append(frame);
  Object.defineProperty(frame.contentDocument!, 'location', { configurable: true, value: new URL(PAGE) });
  frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Embedded sales order</div>';
  return frame;
}
const flush = async () => { for (let index = 0; index < 12; index++) await Promise.resolve(); };
function noMoreStatus(panel: ReturnType<typeof mount>, count: number) {
  expect(panel.helpers.setStatus).toHaveBeenCalledTimes(count);
  expect(panel.status.textContent).not.toContain('copied');
}

describe('menu clipboard 074 actual module/service completion and ownership', () => {
  beforeEach(() => {
    resetObserverBus(); setUrl(PAGE);
    document.body.innerHTML = '<div class="uir-page-title">Sales Orders</div>';
    document.title = 'Sales Orders - NetSuite';
  });
  afterEach(async () => {
    await entry.onDisable!({ url: PAGE });
    cleanupMenuPathButton(document);
    for (const scope of scopes.splice(0)) await scope.dispose();
    for (const operation of pending.splice(0)) operation.resolve();
    await flush();
    for (const restore of restoreClipboard.splice(0).reverse()) restore();
    resetObserverBus(); vi.restoreAllMocks(); vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it.each(['plain', 'markdown'] as const)('announces %s success only after the actual native promise resolves, with exact payload and one write', async (format) => {
    const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const panel = mount(); (format === 'plain' ? panel.plain : panel.markdown).click();
    expect(write).toHaveBeenCalledExactlyOnceWith(format === 'plain' ? 'Sales Orders' : `[Sales Orders](${PAGE})`);
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'neutral' }));
    expect(panel.status.textContent).toContain('Copying');
    expect(panel.root.getAttribute('aria-busy')).toBe('true');
    expect(panel.plain.disabled).toBe(true); expect(panel.markdown.disabled).toBe(true);
    await flush(); expect(panel.helpers.setStatus).toHaveBeenCalledTimes(1);
    operation.resolve(); await flush();
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(panel.status.textContent).toContain('copied');
    expect(panel.root.getAttribute('aria-busy')).toBe('false');
    expect(panel.plain.disabled).toBe(false); expect(write).toHaveBeenCalledTimes(1);
  });

  it('reports native rejection without retry, fallback, or premature success', async () => {
    const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const fallback = vi.fn(() => true); Object.defineProperty(document, 'execCommand', { configurable: true, value: fallback });
    const panel = mount(); panel.plain.click(); operation.reject(new Error('denied')); await flush();
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'error' }));
    expect(panel.status.textContent).toContain('not confirmed');
    expect(write).toHaveBeenCalledTimes(1); expect(fallback).not.toHaveBeenCalled();
    expect(panel.plain.disabled).toBe(false);
  });

  it('reports an unavailable fallback when native clipboard is absent and execCommand returns false', async () => {
    nativeClipboard(document, undefined);
    const fallback = vi.fn(() => false); Object.defineProperty(document, 'execCommand', { configurable: true, value: fallback });
    const panel = mount(); panel.plain.click(); await flush();
    expect(fallback).toHaveBeenCalledExactlyOnceWith('copy');
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'error' }));
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('retains confirmed execCommand success when no native clipboard is available', async () => {
    nativeClipboard(document, undefined);
    const fallback = vi.fn(() => true); Object.defineProperty(document, 'execCommand', { configurable: true, value: fallback });
    const panel = mount(); panel.markdown.click(); await flush();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('records the shared service limit for an unsupported native stub returning no promise (not browser clipboard proof)', async () => {
    const write = vi.fn(() => undefined); nativeClipboard(document, write);
    const panel = mount(); panel.plain.click();
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'neutral' }));
    await flush(); expect(write).toHaveBeenCalledExactlyOnceWith('Sales Orders');
    // The existing shared Promise.race treats undefined as settled. This documents
    // that service limitation; actual Clipboard.writeText guarantees a Promise.
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it('serializes competing formats while the native write remains pending', async () => {
    const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const panel = mount(); panel.plain.click();
    panel.markdown.click(); panel.markdown.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(write).toHaveBeenCalledTimes(1); operation.resolve(); await flush();
    panel.markdown.click(); await flush(); expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith(`[Sales Orders](${PAGE})`);
  });

  it('shows fallback provenance and refreshes preview, cue and exact payload together at each gesture', async () => {
    const write = vi.fn(async () => {}); nativeClipboard(document, write);
    const panel = mount();
    const preview = panel.root.querySelector<HTMLElement>('[data-testid="menu-path-preview"]')!;
    const cue = panel.root.querySelector<HTMLElement>('[data-testid="menu-path-source"]')!;
    expect(cue?.textContent).toBe('Source: page title fallback.');
    expect(cue?.dataset.source).toBe('page-title');
    expect(preview.textContent).toBe('Sales Orders');
    const nativeTitle = document.querySelector('.uir-page-title')!;
    nativeTitle.textContent = 'Sales Order';
    nativeTitle.insertAdjacentHTML('beforebegin', '<nav class="breadcrumb"><a>Transactions</a></nav>');
    panel.markdown.click();
    expect(preview.textContent).toBe('Transactions > Sales Order');
    expect(cue.textContent).toBe('Source: visible breadcrumbs.');
    expect(cue.dataset.source).toBe('breadcrumb');
    expect(write).toHaveBeenCalledExactlyOnceWith(`[Transactions > Sales Order](${PAGE})`);
    document.querySelector('.breadcrumb')!.remove();
    nativeTitle.textContent = 'Changed while pending';
    await flush();
    expect(preview.textContent).toBe('Transactions > Sales Order');
    expect(cue.dataset.source).toBe('breadcrumb');
    panel.plain.click(); await flush();
    expect(preview.textContent).toBe('Changed while pending');
    expect(cue.dataset.source).toBe('page-title');
    expect(write).toHaveBeenLastCalledWith('Changed while pending');
  });

  it('bounds a never-settling native write and ignores its later result after timeout', async () => {
    vi.useFakeTimers(); const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const panel = mount(); panel.plain.click();
    await vi.advanceTimersByTimeAsync(5000); await flush();
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'error' }));
    const calls = vi.mocked(panel.helpers.setStatus).mock.calls.length;
    operation.resolve(); await flush(); expect(panel.helpers.setStatus).toHaveBeenCalledTimes(calls);
    expect(write).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves the synchronous compatibility helper and never invokes native copy twice', async () => {
    const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    expect(copyMenuPath('markdown', document, PAGE)).toBe(`[Sales Orders](${PAGE})`);
    expect(write).toHaveBeenCalledExactlyOnceWith(`[Sales Orders](${PAGE})`);
    operation.reject(new Error('denied')); await flush(); expect(write).toHaveBeenCalledTimes(1);
  });

  it.each(['disable', 'scope', 'unmount', 'route', 'page-load'] as const)('suppresses late success and busy/focus mutations after %s', async (reason) => {
    const operation = deferred(); nativeClipboard(document, vi.fn(() => operation.promise));
    const scope = new LifecycleScope(); scopes.push(scope);
    const context = { url: PAGE, scope }; const panel = mount(context); panel.plain.click();
    const calls = vi.mocked(panel.helpers.setStatus).mock.calls.length;
    if (reason === 'disable') await entry.onDisable!(context);
    if (reason === 'scope') await scope.dispose();
    if (reason === 'unmount') panel.container.remove();
    if (reason === 'route') setUrl(PAGE.replace('42', '43'));
    if (reason === 'page-load') await entry.onPageLoad!(context);
    const focus = vi.spyOn(panel.plain, 'focus');
    operation.resolve(); await flush();
    noMoreStatus(panel, calls); expect(panel.root.getAttribute('aria-busy')).toBe('true');
    expect(panel.plain.disabled).toBe(true); expect(focus).not.toHaveBeenCalled();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(reason === 'route' ? 1 : 0);
  });

  it('a newer panel owns its feedback while a replaced panel cannot publish rejection', async () => {
    const old = deferred(); const latest = deferred();
    const write = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise); nativeClipboard(document, write);
    const first = mount(); first.plain.click(); const firstCalls = vi.mocked(first.helpers.setStatus).mock.calls.length;
    const second = mount({ url: PAGE }, document.body, first.container); second.markdown.click();
    old.reject(new Error('old denied')); latest.resolve(); await flush();
    noMoreStatus(first, firstCalls); expect(first.root.isConnected).toBe(false);
    expect(second.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('uses the source window clipboard while UI nodes belong to a separate panel document/window', async () => {
    const operation = deferred(); const sourceWrite = vi.fn(() => operation.promise); nativeClipboard(document, sourceWrite);
    const frame = panelFrame(); const ownerDoc = frame.contentDocument!; const ownerWrite = vi.fn(async () => {}); nativeClipboard(ownerDoc, ownerWrite);
    const panel = mount({ url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, ownerDoc.body);
    expect(panel.root.ownerDocument).toBe(ownerDoc); expect(panel.plain.ownerDocument).toBe(ownerDoc);
    panel.plain.click(); expect(sourceWrite).toHaveBeenCalledExactlyOnceWith('Sales Orders'); expect(ownerWrite).not.toHaveBeenCalled();
    operation.resolve(); await flush(); expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'success' }));
  });

  it.each(['remove', 'replace-document'] as const)('ignores late result when a panel iframe is %s', async (reason) => {
    const operation = deferred(); nativeClipboard(document, vi.fn(() => operation.promise));
    const frame = panelFrame(); const ownerDoc = frame.contentDocument!;
    const panel = mount({ url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) }, ownerDoc.body);
    panel.plain.click(); const calls = vi.mocked(panel.helpers.setStatus).mock.calls.length;
    if (reason === 'remove') frame.remove();
    else Object.defineProperty(frame, 'contentDocument', { configurable: true, value: document.implementation.createHTMLDocument('Replacement') });
    operation.resolve(); await flush(); noMoreStatus(panel, calls); expect(panel.root.isConnected).toBe(false);
  });

  it('keeps Next Markdown URL while copying embedded Classic text and rejects a replaced source iframe', async () => {
    setUrl(NEXT); document.body.dataset.pageTheme = 'next'; const frame = classicFrame(); const contentDoc = frame.contentDocument!;
    const operation = deferred(); const contentWrite = vi.fn(() => operation.promise); nativeClipboard(contentDoc, contentWrite);
    const hostWrite = vi.fn(async () => {}); nativeClipboard(document, hostWrite);
    const panel = mount({ url: NEXT, uiAdapter: resolveNetSuiteUiAdapter(document) }); panel.markdown.click();
    expect(contentWrite).toHaveBeenCalledExactlyOnceWith(`[Embedded sales order](${NEXT})`); expect(hostWrite).not.toHaveBeenCalled();
    const calls = vi.mocked(panel.helpers.setStatus).mock.calls.length;
    frame.remove(); classicFrame(); operation.resolve(); await flush(); noMoreStatus(panel, calls);
    expect(panel.markdown.disabled).toBe(true);
  });

  it('rejects an invalid initial document/route without dispatching a write', () => {
    const write = vi.fn(async () => {}); nativeClipboard(document, write); setUrl('https://example.test/page');
    const panel = mount({ url: 'https://example.test/page' }); panel.plain.click();
    expect(write).not.toHaveBeenCalled(); expect(panel.plain.disabled).toBe(true);
    expect(panel.helpers.setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ tone: 'warning' }));
  });

  it('an old parent scope cannot remove a successor panel after re-enable', async () => {
    const oldScope = new LifecycleScope(); const newScope = new LifecycleScope(); scopes.push(oldScope, newScope);
    const oldContext = { url: PAGE, scope: oldScope }; const newContext = { url: PAGE, scope: newScope };
    await entry.onEnable!(oldContext); const oldPanel = mount(oldContext);
    await entry.onEnable!(newContext); const latest = mount(newContext);
    await oldScope.dispose(); await flush();
    expect(oldPanel.root.isConnected).toBe(false); expect(latest.root.isConnected).toBe(true);
  });

  it('rejects an inaccessible document before dispatch', () => {
    const write = vi.fn(async () => {}); nativeClipboard(document, write);
    vi.spyOn(document, 'location', 'get').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    const panel = mount(); panel.plain.click();
    expect(write).not.toHaveBeenCalled(); expect(panel.plain.disabled).toBe(true);
  });

  it('keeps the retired persistent inline runtime retired', async () => {
    await entry.onEnable!({ url: PAGE }); await entry.onPageLoad!({ url: PAGE });
    expect(document.querySelector('[data-testid="menu-path-copy-btn"]')).toBeNull();
  });

  it('inline helper awaits success, owns its feedback timer, and cleanup prevents late reset', async () => {
    vi.useFakeTimers(); const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const button = injectMenuPathButton(document, PAGE)!; button.click();
    expect(button.getAttribute('aria-label')).toContain('Copying'); expect(button.disabled).toBe(true);
    operation.resolve(); await flush(); expect(button.getAttribute('aria-label')).toBe('Copied');
    expect(write).toHaveBeenCalledExactlyOnceWith('Sales Orders');
    cleanupMenuPathButton(document); const label = button.getAttribute('aria-label');
    await vi.advanceTimersByTimeAsync(2000); expect(button.getAttribute('aria-label')).toBe(label);
    expect(button.isConnected).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['cleanup', 'route'] as const)('inline helper cannot mutate feedback after pending %s', async (reason) => {
    const operation = deferred(); const write = vi.fn(() => operation.promise); nativeClipboard(document, write);
    const button = injectMenuPathButton(document, PAGE)!; button.click(); const label = button.getAttribute('aria-label');
    if (reason === 'cleanup') cleanupMenuPathButton(document); else setUrl(PAGE.replace('42', '43'));
    operation.resolve(); await flush(); expect(button.getAttribute('aria-label')).toBe(label);
    expect(write).toHaveBeenCalledTimes(1); expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('inline rejection is an error rather than a success icon and creates no reset timer', async () => {
    vi.useFakeTimers(); const operation = deferred(); nativeClipboard(document, vi.fn(() => operation.promise));
    const button = injectMenuPathButton(document, PAGE)!; button.click(); operation.reject(new Error('denied')); await flush();
    expect(button.getAttribute('aria-label')).toContain('not confirmed');
    expect(button.querySelector('svg')?.getAttribute('data-nsp-icon')).toBe('warning');
    expect(button.disabled).toBe(false); expect(vi.getTimerCount()).toBe(0);
  });

  it('has catalog SVGs, accessible live status, wrapping controls and inherited theme tokens', () => {
    const panel = mount(); expect(panel.root.querySelectorAll('svg').length).toBe(3);
    expect(panel.plain.getAttribute('aria-label')).toBeTruthy(); expect(panel.markdown.getAttribute('aria-label')).toBeTruthy();
    expect(panel.status.getAttribute('role')).toBe('status'); expect(panel.status.getAttribute('aria-live')).toBe('polite');
    expect(panel.status.getAttribute('aria-atomic')).toBe('true');
    expect(panel.plain.parentElement?.style.flexWrap).toBe('wrap'); expect(panel.plain.style.whiteSpace).toBe('normal');
    // happy-dom drops CSS variables in inline declarations; its stylesheet
    // engine does resolve the actual shared light/dark scopes.
    panel.root.dataset.theme = 'light';
    expect(getComputedStyle(panel.root).color).toBe('#161513');
    expect(getComputedStyle(panel.plain).color).toBe('#161513');
    panel.root.dataset.theme = 'dark';
    expect(getComputedStyle(panel.root).color).toBe('#f4f1ec');
    expect(getComputedStyle(panel.plain).color).toBe('#f4f1ec');
    expect(panel.root.textContent).not.toMatch(/[🧭📋🔗✅]/u);
  });
});
