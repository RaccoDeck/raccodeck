// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus, subscribeDomMutations } from '../src/core/observer/observer-bus';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';
import definition from '../src/modules/cancel-button-override/module.definition';
import entry, { attachCancelButtonOverride, getViewModeUrl, isCancelButton, isRecordEditUrl } from '../src/modules/cancel-button-override/module.entry';

const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T&whence=%2Fapp%2Fcenter%2Fcard.nl';
const NEXT_URL = 'https://1234567.app.netsuite.com/next/sales-order/42';
const fixture = readFileSync(resolve('tests/fixtures/cancel-button-override-native.html'), 'utf8');
const scopes: LifecycleScope[] = [];
const cleanups: (() => void)[] = [];
function setUrl(url: string): void { (window as unknown as { happyDOM: { setURL: (url: string) => void } }).happyDOM.setURL(url); }
function context(url = URL): FeatureContext {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { url, scope, uiAdapter: resolveNetSuiteUiAdapter(document, resolveNetSuitePageContext(document, { hostUrl: url })) };
}
function cancel(doc = document): HTMLElement { return doc.getElementById('_cancel')!; }
function click(target = cancel(), init: MouseEventInit = {}): MouseEvent {
  const EventConstructor = target.ownerDocument.defaultView?.MouseEvent ?? window.MouseEvent;
  const event = new EventConstructor('click', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event); return event;
}
function setFrameUrl(doc: Document, url: string): void { Object.defineProperty(doc, 'location', { configurable: true, value: { href: url } }); }

describe('cancel-button-override verified native record boundary', () => {
  beforeEach(() => { setUrl(URL); document.documentElement.innerHTML = fixture; resetObserverBus(); });
  afterEach(async () => {
    entry.onDisable?.({ url: URL });
    for (const remove of cleanups.splice(0)) remove();
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus(); vi.useRealTimers(); vi.restoreAllMocks();
  });

  it('is session-risk, experimental, default-off and unqualified on every shell', () => {
    expect(definition.manifest).toMatchObject({ defaultEnabled: false, riskLevel: 'session', experimental: true,
      uiSupport: { classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' },
      browserSupport: { chromium: true, firefox: true, safari: false } });
  });
  it('requires an explicit allowlisted record route, unique numeric existing ID and exact edit flag', () => {
    expect(isRecordEditUrl(URL)).toBe(true);
    expect(getViewModeUrl(URL)).toBe('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');
    expect(getViewModeUrl('bad')).toBeUndefined();
  });
  it.each([
    '/app/setup/import/csvimportstatus.nl?id=42&e=T',
    '/app/site/hosting/scriptlet.nl?script=12&deploy=1&id=42&e=T',
    '/app/common/search/search.nl?id=42&e=T',
    '/next/sales-order.nl?id=42&e=T',
    '/app/accounting/transactions/unknown.nl?id=42&e=T',
    '/app/accounting/transactions/salesord.nl?e=T',
    '/app/accounting/transactions/salesord.nl?id=-1&e=T',
    '/app/accounting/transactions/salesord.nl?id=0&e=T',
    '/app/accounting/transactions/salesord.nl?id=42&e=t',
    '/app/accounting/transactions/salesord.nl?id=42&e=T&e=T',
    '/app/accounting/transactions/salesord.nl?id=42&id=43&e=T',
    '/app/accounting/transactions/salesord.nl?id=42',
  ])('rejects %s without intercepting a matching Cancel ID', (path) => {
    const url = 'https://1234567.app.netsuite.com' + path; setUrl(url);
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(context(url), navigate));
    expect(isRecordEditUrl(url)).toBe(false); expect(click().defaultPrevented).toBe(false); expect(navigate).not.toHaveBeenCalled();
  });
  it.each(['http://1234567.app.netsuite.com', 'https://example.com', 'https://user@1234567.app.netsuite.com', 'https://1234567.app.netsuite.com:444'])('rejects host boundary %s', (origin) => {
    expect(isRecordEditUrl(origin + '/app/accounting/transactions/salesord.nl?id=42&e=T')).toBe(false);
  });

  it.each(['classic', 'redwood'])('redirects a verified %s record only, preserving labels, listeners, draft and exact inline handler', async (mode) => {
    vi.useFakeTimers();
    document.body.dataset.pageTheme = mode;
    const original = cancel().getAttribute('onclick');
    const before = document.body.innerHTML;
    const navigate = vi.fn(); const peer = vi.fn();
    cancel().addEventListener('click', peer);
    cleanups.push(attachCancelButtonOverride(context(), navigate));
    expect(document.body.innerHTML).toBe(before);
    const event = click();
    expect(event.defaultPrevented).toBe(true);
    expect(peer).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(getViewModeUrl(URL), document);
    expect(cancel().getAttribute('onclick')).toBeNull();
    await Promise.resolve();
    // Trusted browser dispatch may checkpoint microtasks between listeners.
    // Restoration must remain deferred until the next task, not this checkpoint.
    expect(cancel().getAttribute('onclick')).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(cancel().getAttribute('onclick')).toBe(original);
    expect(document.body.innerHTML).toBe(before);
    expect((document.getElementById('memo') as HTMLInputElement).value).toBe('Unsaved draft');
    cleanups.at(-1)!();
    expect(click().defaultPrevented).toBe(false);
    expect(peer).toHaveBeenCalledTimes(2);
    cancel().removeEventListener('click', peer);
  });

  it('recognizes a child inside the secondary cancel but not Save, and preserves modified clicks', () => {
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(context(), navigate));
    const nested = document.querySelector<HTMLElement>('#secondary_cancel span')!;
    expect(isCancelButton(nested)).toBe(true);
    expect(click(nested).defaultPrevented).toBe(true);
    expect(click(document.getElementById('submitter')!).defaultPrevented).toBe(false);
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) expect(click(cancel(), init).defaultPrevented).toBe(false);
    expect(navigate).toHaveBeenCalledOnce();
  });

  it.each(['missing-id', 'conflicting-id', 'duplicate-form', 'wrong-action', 'foreign-control', 'unknown-handler', 'jet', 'duplicate-control'])('fails closed for %s', (variant) => {
    if (variant === 'missing-id') document.querySelector('input[name="id"]')!.remove();
    if (variant === 'conflicting-id') (document.querySelector('input[name="id"]') as HTMLInputElement).value = '43';
    if (variant === 'duplicate-form') document.body.append(document.querySelector('form')!.cloneNode(true));
    if (variant === 'wrong-action') document.querySelector('form')!.action = '/app/common/search/search.nl';
    if (variant === 'foreign-control') cancel().dataset.nspInjected = 'peer';
    if (variant === 'unknown-handler') cancel().removeAttribute('onclick');
    if (variant === 'jet') document.body.dataset.pageTheme = 'next';
    if (variant === 'duplicate-control') document.body.append(cancel().cloneNode(true));
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(context(), navigate));
    expect(click().defaultPrevented).toBe(false); expect(navigate).not.toHaveBeenCalled();
  });

  it('restores synchronously on scope abort during the click and preserves a peer’s replacement', async () => {
    vi.useFakeTimers();
    const ctx = context(); const original = cancel().getAttribute('onclick');
    cleanups.push(attachCancelButtonOverride(ctx, () => { void ctx.scope!.dispose(); }));
    click();
    expect(cancel().getAttribute('onclick')).toBe(original);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    await Promise.resolve();
    const ctx2 = context();
    cleanups.push(attachCancelButtonOverride(ctx2, () => cancel().setAttribute('onclick', '/* peer handler */')));
    click(); await vi.advanceTimersByTimeAsync(1);
    expect(cancel().getAttribute('onclick')).toBe('/* peer handler */');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['timer', 'dispose'])('preserves another actor’s observable onclick property without an attribute during %s restoration', async (restoration) => {
    vi.useFakeTimers(); const ctx = context(); const peer = vi.fn();
    cleanups.push(attachCancelButtonOverride(ctx, () => { cancel().onclick = peer; }));
    click();
    expect(cancel().hasAttribute('onclick')).toBe(false);
    if (restoration === 'dispose') await ctx.scope!.dispose();
    else await vi.advanceTimersByTimeAsync(1);
    expect(cancel().onclick).toBe(peer);
    expect(cancel().hasAttribute('onclick')).toBe(false);
    await ctx.scope!.dispose(); expect(vi.getTimerCount()).toBe(0);
    const calls = peer.mock.calls.length;
    click(); expect(peer.mock.calls.length).toBe(calls + 1);
  });

  it.each([true, false])('keeps other bus consumers and click listeners alive in both mounting orders (%s)', async (peerFirst) => {
    vi.useFakeTimers(); const peer = vi.fn(); const clickPeer = vi.fn();
    document.addEventListener('click', clickPeer);
    let removePeer: () => void = () => undefined;
    const subscribe = () => { removePeer = subscribeDomMutations('other-feature', peer, document, { attributes: true, attributeFilter: ['onclick'] }); };
    if (peerFirst) subscribe();
    const ctx = context(); cleanups.push(attachCancelButtonOverride(ctx, vi.fn()));
    if (!peerFirst) subscribe();
    click(); expect(clickPeer).toHaveBeenCalledOnce();
    await ctx.scope!.dispose();
    document.body.append(document.createElement('p'));
    await vi.advanceTimersByTimeAsync(200);
    expect(peer).toHaveBeenCalled(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    expect(click().defaultPrevented).toBe(false); expect(clickPeer).toHaveBeenCalledTimes(2);
    removePeer(); document.removeEventListener('click', clickPeer);
  });

  it('follows late iframe records and replacement, targeting the content URL rather than Next shell', async () => {
    vi.useFakeTimers(); setUrl(NEXT_URL);
    document.body.innerHTML = '<main data-ns-next-ui><iframe id="classicIframe"></iframe></main>';
    document.body.dataset.pageTheme = 'next';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const firstDoc = frame.contentDocument!; setFrameUrl(firstDoc, URL);
    const ctx = context(NEXT_URL); const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(ctx, navigate));
    firstDoc.documentElement.innerHTML = fixture; frame.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(200);
    expect(click(cancel(firstDoc)).defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenLastCalledWith(getViewModeUrl(URL), firstDoc);
    const originalCancel = cancel(firstDoc);
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; frame.replaceWith(replacement);
    const nextDoc = replacement.contentDocument!; setFrameUrl(nextDoc, URL.replace('id=42', 'id=43'));
    nextDoc.documentElement.innerHTML = fixture.replace('name="id" value="42"', 'name="id" value="43"');
    replacement.dispatchEvent(new Event('load')); await vi.advanceTimersByTimeAsync(200);
    expect(click(originalCancel).defaultPrevented).toBe(false);
    expect(click(cancel(nextDoc)).defaultPrevented).toBe(true);
    expect(navigate).toHaveBeenLastCalledWith(getViewModeUrl(URL.replace('id=42', 'id=43')), nextDoc);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(2);
    await ctx.scope!.dispose(); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('rejects stale SPA routes at event time and never installs with an already-aborted scope', async () => {
    const aborted = context(); await aborted.scope!.dispose();
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(aborted, navigate));
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    const ctx = context(); cleanups.push(attachCancelButtonOverride(ctx, navigate));
    setUrl('https://1234567.app.netsuite.com/app/setup/import/csvimportstatus.nl?id=42&e=T');
    expect(click().defaultPrevented).toBe(false); expect(navigate).not.toHaveBeenCalled();
  });
  it('cleans up an entry lifecycle even without a supplied scope', () => {
    const ctx: FeatureContext = { url: URL, uiAdapter: context().uiAdapter };
    entry.onEnable?.(ctx); entry.onPageLoad?.(ctx);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    entry.onDisable?.(ctx); expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(click().defaultPrevented).toBe(false);
  });

  it('does not override an event already claimed by another consumer', () => {
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(context(), navigate));
    const event = new MouseEvent('click', { bubbles: true, cancelable: true }); event.preventDefault();
    cancel().dispatchEvent(event); expect(navigate).not.toHaveBeenCalled();
    expect(cancel().getAttribute('onclick')).toBe(' /* original native cancel handler */ ');
  });

  it('rejects ambiguous Next frames without touching either native Cancel handler', () => {
    setUrl(NEXT_URL); document.body.dataset.pageTheme = 'next';
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><iframe id="classicIframe"></iframe>';
    for (const frame of document.querySelectorAll('iframe')) {
      setFrameUrl(frame.contentDocument!, URL); frame.contentDocument!.documentElement.innerHTML = fixture;
    }
    const navigate = vi.fn(); cleanups.push(attachCancelButtonOverride(context(NEXT_URL), navigate));
    for (const frame of document.querySelectorAll('iframe')) expect(click(cancel(frame.contentDocument!)).defaultPrevented).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});
