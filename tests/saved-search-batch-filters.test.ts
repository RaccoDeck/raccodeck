// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { matchesWebExtensionMatchPattern } from '../src/core/netsuite/hosts';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import definition from '../src/modules/saved-search-batch-filters/module.definition';
import entry, { BUTTON_ID, CONTAINER_ID, isSavedSearchResultsPage, mountBatchFilters } from '../src/modules/saved-search-batch-filters/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import { subscribeToUiLanguagePreference } from '../src/core/storage/ui-language-preference';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined, subscribeToUiLanguagePreference: vi.fn(() => () => undefined),
}));
const URL = 'https://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl?searchid=12';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/search/12';
const fixture = readFileSync(resolve('tests/fixtures/saved-search-batch-filters-native.html'), 'utf8');
const scopes: LifecycleScope[] = [];
const cleanups: (() => void)[] = [];
function setUrl(url: string): void { (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url); }
function context(url = URL): FeatureContext {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { url, scope, uiAdapter: resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, { hostUrl: url })) };
}
function mount(ctx = context()): void { cleanups.push(mountBatchFilters(ctx)); }
function select(id: string, doc = document): HTMLSelectElement { return doc.getElementById(id) as HTMLSelectElement; }
function host(doc = document): HTMLElement | null { return doc.getElementById(CONTAINER_ID); }
function button(doc = document): HTMLButtonElement { return host(doc)!.shadowRoot!.querySelector<HTMLButtonElement>('#' + BUTTON_ID)!; }
function change(id: string, value: string, doc = document): void {
  const target = select(id, doc); target.value = value;
  target.dispatchEvent(new doc.defaultView!.Event('change', { bubbles: true }));
}
function setFrameUrl(doc: Document, url: string): void {
  Object.defineProperty(doc, 'location', { configurable: true, value: { href: url } });
}

describe('saved-search-batch-filters native contract', () => {
  beforeEach(async () => {
    setUrl(URL); document.documentElement.innerHTML = fixture;
    resetObserverBus(); disposeLocaleRuntime(); await initializeLocale();
  });
  afterEach(async () => {
    entry.onDisable?.({ url: URL });
    for (const cleanup of cleanups.splice(0)) cleanup();
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus(); disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks();
  });

  it('is experimental, session-risk, default-off and leaves all shells unqualified', () => {
    expect(definition.manifest).toMatchObject({ defaultEnabled: false, riskLevel: 'session', experimental: true, recommended: false,
      browserSupport: { chromium: true, firefox: true, safari: false },
      uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' } });
  });

  it('allows resetting pending filter changes back to initial values', () => {
    mount();
    expect(select('status').value).toBe('open');
    expect(select('owner').value).toBe('me');
    expect(host()?.shadowRoot?.querySelector('#' + BUTTON_ID + '-reset')).toBeNull();

    change('status', 'closed');
    expect(button().disabled).toBe(false);
    const resetButton = host()?.shadowRoot?.querySelector<HTMLButtonElement>('#' + BUTTON_ID + '-reset');
    expect(resetButton).toBeTruthy();

    resetButton!.click();
    expect(select('status').value).toBe('open');
    expect(button().disabled).toBe(true);
    expect(host()?.shadowRoot?.querySelector('#' + BUTTON_ID + '-reset')).toBeNull();
  });
  it.each([
    'http://1234567.app.netsuite.com/app/common/search/savedsearchresults.nl',
    'https://example.com/app/common/search/savedsearchresults.nl',
    'https://user@1234567.app.netsuite.com/app/common/search/savedsearchresults.nl',
    'https://1234567.app.netsuite.com:444/app/common/search/savedsearchresults.nl',
    'https://1234567.app.netsuite.com/app/common/search/search.nl',
    NEXT_URL,
  ])('rejects unqualified routes %s', (url) => { expect(isSavedSearchResultsPage(url)).toBe(false); });
  it('accepts the two explicit HTTPS result routes', () => {
    expect(isSavedSearchResultsPage(URL)).toBe(true);
    expect(isSavedSearchResultsPage(URL.replace('savedsearchresults', 'adhocsearchresults'))).toBe(true);
    expect(definition.manifest.matchPatterns?.some((pattern) => matchesWebExtensionMatchPattern(pattern, NEXT_URL))).toBe(true);
  });

  it.each(['classic', 'redwood'])('batches simple native selects in %s without scripts, globals, form serialization or listener suppression', (mode) => {
    document.body.dataset.pageTheme = mode;
    const body = document.querySelector('.uir-filters-body')!;
    const original = new Map(['status', 'owner'].map((id) => [id, select(id).getAttribute('onchange')]));
    const nativeRequests: string[][] = [];
    const peer = vi.fn();
    // Happy DOM does not qualify native inline execution. Model its availability
    // explicitly: only an ordinary change while the exact attribute is restored
    // can reach this synthetic native serializer. Real NetSuite remains needs-uat.
    for (const id of ['status', 'owner']) select(id).addEventListener('change', () => {
      if (select(id).getAttribute('onchange') === original.get(id)) nativeRequests.push([select('status').value, select('owner').value]);
    });
    body.addEventListener('change', peer);
    const originalLabel = document.querySelector('label')!;
    const originalHtml = originalLabel.outerHTML;
    mount();
    expect(host()?.shadowRoot).toBeTruthy();
    expect(button().querySelector('svg')).toBeTruthy();
    expect(button().type).toBe('button');
    expect(button().disabled).toBe(true);
    expect(document.querySelector('script')).toBeNull();
    expect((window as unknown as Record<string, unknown>).__nspSfbBridgeReady).toBeUndefined();
    change('status', 'closed'); change('owner', 'all');
    expect(nativeRequests).toEqual([]);
    expect(peer).toHaveBeenCalledTimes(2);
    expect(button().disabled).toBe(false);
    button().click();
    expect(nativeRequests).toEqual([['closed', 'all']]);
    expect(peer).toHaveBeenCalledTimes(3);
    expect(button().disabled).toBe(true);
    expect(host()!.shadowRoot!.textContent).toContain('Apply requested from NetSuite');
    expect(originalLabel.outerHTML).toBe(originalHtml);
    expect(document.querySelector('label')).toBe(originalLabel);
    expect(document.documentElement.lang).toBe('');
    expect(select('owner').value).toBe('all');
    cleanups.at(-1)!();
    expect(host()).toBeNull();
    for (const [id, attribute] of original) expect(select(id).getAttribute('onchange')).toBe(attribute);
    change('status', 'open'); expect(peer).toHaveBeenCalledTimes(4);
    expect(nativeRequests.at(-1)).toEqual(['open', 'all']);
    body.removeEventListener('change', peer);
  });

  it('preserves pending selections, focus, DOM identity and translated status when language changes, then restores handlers without applying on disable', async () => {
    const oldHandler = select('status').getAttribute('onchange');
    mount();
    change('status', 'closed'); select('status').focus();
    const oldButton = button(); const oldHost = host();
    await setLocalePreference('fr');
    expect(host()).toBe(oldHost); expect(button()).toBe(oldButton);
    expect(button().textContent).toBe('Appliquer les filtres');
    expect(host()!.lang).toBe('fr');
    expect(host()!.shadowRoot!.textContent).toContain('Modifications des filtres en attente');
    expect(document.activeElement).toBe(select('status'));
    await scopes[0].dispose();
    expect(host()).toBeNull(); expect(select('status').value).toBe('closed');
    expect(select('status').getAttribute('onchange')).toBe(oldHandler);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    await setLocalePreference('en'); oldButton.click();
    expect(select('status').value).toBe('closed');
  });

  it.each(['missing-handler', 'multiple', 'input', 'unknown-form', 'duplicate-body', 'foreign-host', 'jet'])('leaves %s untouched', (variant) => {
    if (variant === 'missing-handler') select('owner').removeAttribute('onchange');
    if (variant === 'multiple') select('owner').multiple = true;
    if (variant === 'input') document.querySelector('.uir-filters-body')!.append(document.createElement('input'));
    if (variant === 'unknown-form') document.querySelector('form')!.id = 'unknown';
    if (variant === 'duplicate-body') document.body.append(document.querySelector('.uir-filters-body')!.cloneNode(true));
    if (variant === 'foreign-host') { const foreign = document.createElement('span'); foreign.id = CONTAINER_ID; document.body.append(foreign); }
    if (variant === 'jet') document.body.dataset.pageTheme = 'next';
    const before = document.body.innerHTML;
    mount();
    expect(document.body.innerHTML).toBe(before);
  });

  it('does not overwrite another owner’s replacement handler and does not reacquire that form', async () => {
    vi.useFakeTimers(); mount();
    select('owner').setAttribute('onchange', ' /* peer replacement */ ');
    await vi.advanceTimersByTimeAsync(200);
    expect(host()).toBeNull();
    expect(select('owner').getAttribute('onchange')).toBe(' /* peer replacement */ ');
    document.body.append(document.createElement('p'));
    await vi.advanceTimersByTimeAsync(200);
    expect(host()).toBeNull();
    expect(select('status').getAttribute('onchange')).toBe('/* original status handler */');
  });

  it.each(['apply', 'dispose', 'refresh'])('preserves an observable onchange property supplied without an attribute at %s', async (action) => {
    vi.useFakeTimers(); const ctx = context(); mount(ctx);
    change('status', 'closed');
    const pending = button(); const peer = vi.fn();
    select('owner').onchange = peer;
    expect(select('owner').hasAttribute('onchange')).toBe(false);
    if (action === 'apply') pending.click();
    else if (action === 'dispose') await ctx.scope!.dispose();
    else { document.body.append(document.createElement('p')); await vi.advanceTimersByTimeAsync(200); }
    expect(host()).toBeNull();
    expect(select('owner').onchange).toBe(peer);
    expect(select('owner').hasAttribute('onchange')).toBe(false);
    expect(select('status').getAttribute('onchange')).toBe('/* original status handler */');
    expect(select('status').value).toBe('closed'); expect(peer).not.toHaveBeenCalled();
    change('owner', 'all'); expect(peer).toHaveBeenCalledOnce();
    pending.click(); expect(peer).toHaveBeenCalledOnce();
  });

  it('preserves a property replacement made by another listener during native Apply dispatch', async () => {
    vi.useFakeTimers(); mount(); change('owner', 'all');
    const peer = vi.fn();
    select('owner').addEventListener('change', () => { select('owner').onchange = peer; }, { once: true });
    button().click(); await vi.advanceTimersByTimeAsync(200);
    expect(host()).toBeNull(); expect(select('owner').onchange).toBe(peer);
    change('owner', 'me'); expect(peer).toHaveBeenCalled();
  });

  it.each([true, false])('keeps another shared-bus/listener consumer alive regardless of mounting order (%s)', async (peerFirst) => {
    vi.useFakeTimers(); const peer = vi.fn(); const onChange = vi.fn();
    document.addEventListener('change', onChange);
    let removePeer: () => void = () => undefined;
    const subscribe = () => { removePeer = subscribeDomMutations('peer-feature', peer, document, { attributes: true, attributeFilter: ['onchange'] }); };
    if (peerFirst) subscribe();
    mount();
    if (!peerFirst) subscribe();
    await vi.advanceTimersByTimeAsync(200);
    expect(getObserverBusDiagnostics().activeRoots).toBe(1);
    change('status', 'closed'); expect(onChange).toHaveBeenCalledTimes(1);
    cleanups.at(-1)!();
    document.body.append(document.createElement('p'));
    await vi.advanceTimersByTimeAsync(200);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    expect(peer).toHaveBeenCalled();
    change('owner', 'all'); expect(onChange).toHaveBeenCalledTimes(2);
    removePeer(); document.removeEventListener('change', onChange);
  });

  it('waits for late embedded Classic content, then follows iframe replacement and never applies the old page', async () => {
    vi.useFakeTimers(); setUrl(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui><iframe id="classicIframe"></iframe></main>';
    document.body.dataset.pageTheme = 'next';
    const firstFrame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const firstDoc = firstFrame.contentDocument!; setFrameUrl(firstDoc, URL);
    const ctx = context(NEXT_URL); mount(ctx);
    expect(host()).toBeNull(); expect(host(firstDoc)).toBeNull();
    firstDoc.documentElement.innerHTML = fixture; firstFrame.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(200);
    expect(host(firstDoc)).toBeTruthy(); change('status', 'closed', firstDoc);
    const originalSelect = select('status', firstDoc);
    const restoreOriginal = vi.spyOn(originalSelect, 'setAttribute');
    expect(originalSelect.value).toBe('closed');
    const staleButton = button(firstDoc);
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; firstFrame.replaceWith(replacement);
    const nextDoc = replacement.contentDocument!; setFrameUrl(nextDoc, URL);
    nextDoc.documentElement.innerHTML = fixture; replacement.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(200);
    expect(host(firstDoc)).toBeNull(); expect(host(nextDoc)).toBeTruthy();
    // Happy DOM destroys the document, attributes and options on iframe removal.
    // Verify our restoration attempt; value preservation on disable is tested
    // above on a live document, not inferred from this emulator destruction.
    expect(restoreOriginal).toHaveBeenCalledWith('onchange', '/* original status handler */');
    staleButton.click(); expect(button(nextDoc).disabled).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(2);
    await ctx.scope!.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('fails closed when the URL changes before an observer or onPageLoad can run', () => {
    mount(); change('status', 'closed'); const stale = button();
    setUrl(URL.replace('savedsearchresults.nl', 'search.nl'));
    stale.click(); expect(host()).toBeNull();
    expect(select('status').getAttribute('onchange')).toBe('/* original status handler */');
  });

  it('restores every opaque handler if the scope aborts synchronously during native apply', async () => {
    const ctx = context(); mount(ctx);
    change('owner', 'all');
    const pending = button();
    select('owner').addEventListener('change', () => { void ctx.scope!.dispose(); }, { once: true });
    pending.click();
    expect(host()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(select('status').getAttribute('onchange')).toBe('/* original status handler */');
    expect(select('owner').getAttribute('onchange')).toBe(' /* original owner handler */ ');
    expect(select('owner').value).toBe('all');
    pending.click(); await setLocalePreference('fr'); expect(host()).toBeNull();
  });

  it('continues working when another feature removes only its own shared subscription', () => {
    const removePeer = subscribeDomMutations('peer-before-batch', () => undefined, document);
    mount(); removePeer();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    change('owner', 'all'); expect(button().disabled).toBe(false);
    button().click(); expect(button().disabled).toBe(true);
  });

  it('follows replacement of the native form and restores detached controls', async () => {
    vi.useFakeTimers(); mount();
    const originalForm = document.querySelector('form')!;
    const originalSelect = select('status'); const originalButton = button();
    change('status', 'closed');
    // Use the HTML parser path, like a native partial-page replacement. Happy DOM
    // dynamically created/cloned forms expose inconsistent proxy identities
    // between select.form and parentElement, unlike parsed native fixtures.
    document.body.innerHTML = originalForm.outerHTML;
    const replacement = document.querySelector('form')!;
    replacement.querySelector('#' + CONTAINER_ID)?.remove();
    replacement.querySelector('#status')!.setAttribute('onchange', '/* replacement status */');
    replacement.querySelector('#owner')!.setAttribute('onchange', '/* replacement owner */');
    await vi.advanceTimersByTimeAsync(200);
    expect(originalSelect.value).toBe('closed');
    expect(originalSelect.getAttribute('onchange')).toBe('/* original status handler */');
    expect(originalForm.querySelector('#' + CONTAINER_ID)).toBeNull();
    expect(host()).toBeTruthy();
    expect(button()).not.toBe(originalButton); expect(button().disabled).toBe(true);
    originalButton.click(); expect(button().disabled).toBe(true);
  });

  it('rejects ambiguous Next iframes and cross-origin content documents', () => {
    setUrl(NEXT_URL); document.body.dataset.pageTheme = 'next';
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><iframe id="classicIframe"></iframe>';
    for (const frame of document.querySelectorAll('iframe')) {
      setFrameUrl(frame.contentDocument!, URL); frame.contentDocument!.documentElement.innerHTML = fixture;
    }
    mount(context(NEXT_URL));
    for (const frame of document.querySelectorAll('iframe')) expect(host(frame.contentDocument!)).toBeNull();
    cleanups.at(-1)!(); document.querySelectorAll('iframe')[1].remove();
    const frameDoc = document.querySelector('iframe')!.contentDocument!;
    setFrameUrl(frameDoc, URL.replace('1234567', '7654321'));
    mount(context(NEXT_URL)); expect(host(frameDoc)).toBeNull();
  });

  it('contains no legacy global bridge, function monkeypatch, script injection or event-code parser', () => {
    const source = readFileSync(resolve('src/modules/saved-search-batch-filters/module.entry.ts'), 'utf8');
    expect(source).not.toMatch(/new Function|\beval\s*\(|appendFormDataToURL|__nspSfb|CustomEvent|createElement\(['"]script|stop(?:Immediate)?Propagation/);
  });

  it('does not install after an aborted scope, and entry enable/pageLoad is idempotent with cleanup', async () => {
    const aborted = context(); await aborted.scope!.dispose(); mount(aborted);
    expect(host()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    const ctx = context(); entry.onEnable?.(ctx); entry.onPageLoad?.(ctx);
    expect(host()).toBeTruthy(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    entry.onDisable?.(ctx); expect(host()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('handles a rejected locale subscription without losing fallback labels or resurrecting disposed UI', async () => {
    disposeLocaleRuntime();
    vi.mocked(subscribeToUiLanguagePreference).mockImplementationOnce(() => {
      throw new Error('Extension storage subscription unavailable');
    });
    const ctx = context(); mount(ctx);
    const oldHost = host(); const oldButton = button();
    expect(oldButton.textContent).toBe('Apply filters');
    await Promise.resolve(); await Promise.resolve();
    expect(host()).toBe(oldHost); expect(button()).toBe(oldButton);
    change('owner', 'all'); expect(oldButton.disabled).toBe(false);
    await ctx.scope!.dispose();
    await Promise.resolve(); await Promise.resolve();
    expect(host()).toBeNull(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(select('owner').getAttribute('onchange')).toBe(' /* original owner handler */ ');
    expect(select('owner').value).toBe('all');
    // Vitest also fails the file for any unhandled promise rejection: the real
    // initializeLocale path above is deliberately rejected by the storage edge.
  });
});
