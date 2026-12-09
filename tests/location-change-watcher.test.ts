// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { resolveNativeControlPage } from '../src/core/netsuite/native-control-page';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';

const BUSINESS_URL = 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
function setTestUrl(url: string, owner: Window = window): void {
  if (owner === window) {
    (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
    return;
  }
  // Actual HappyDOM frame URL setter, equivalent to the host happyDOM.setURL.
  // No navigation, constructor override or fabricated location/history receiver.
  const frame = new WindowBrowserContext(owner as unknown as BrowserWindow).getBrowserFrame();
  if (!frame) throw new Error('Missing HappyDOM browser frame');
  frame.url = url;
}
function classicFrame(populate = true): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.id = 'classicIframe'; document.body.append(frame);
  const doc = frame.contentDocument!;
  if (populate) setTestUrl(BUSINESS_URL, doc.defaultView!);
  if (populate) {
    doc.body.dataset.pageTheme = 'classic';
    doc.body.innerHTML = '<form id="main_form"><input id="memo" value="native value"></form>';
  }
  return frame;
}

describe('accepted document location notifications', () => {
  const stops: Array<() => void> = [];
  beforeEach(() => {
    setTestUrl(BUSINESS_URL);
    document.body.innerHTML = '<main data-ns-next-ui></main>';
    document.body.dataset.pageTheme = 'next';
  });
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    document.body.replaceChildren(); delete document.body.dataset.pageTheme;
    setTestUrl('http://localhost:3000/'); vi.restoreAllMocks();
  });
  function start() {
    const changed = vi.fn(); stops.push(watchLocationChanges(changed)); return changed;
  }
  it('notifies a same-URL iframe replacement and releases the retired window history', async () => {
    const first = classicFrame(); const owner = first.contentWindow!;
    const original = owner.history.pushState; const changed = start();
    const next = classicFrame(); first.remove();
    expect(resolveNativeControlPage({ url: BUSINESS_URL })?.document).toBe(next.contentDocument);
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(changed).toHaveBeenLastCalledWith(BUSINESS_URL, { documentChanged: true, urlChanged: false });
    expect(owner.history.pushState).toBe(original);
    owner.history.pushState({}, '', '?id=99'); expect(changed).toHaveBeenCalledTimes(1);
  });
  it('notifies a child document shell reload at an unchanged URL', async () => {
    const frame = classicFrame(); const changed = start(); const doc = frame.contentDocument!;
    const body = doc.createElement('body'); body.dataset.pageTheme = 'classic';
    body.innerHTML = '<form id="main_form"><input id="memo" value="new native value"></form>';
    doc.body.replaceWith(body); frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(changed).toHaveBeenLastCalledWith(BUSINESS_URL, { documentChanged: true, urlChanged: false });
  });
  it('tracks a new Document in the same iframe after a real srcdoc reload signal', async () => {
    const frame = classicFrame(); const prior = frame.contentDocument!; const changed = start();
    // srcdoc is the local DOM producer for a new child Document. Only its URL
    // uses the non-navigating HappyDOM seam; real reload/world proof is Root's.
    frame.srcdoc = '<html><body data-page-theme="classic"><form id="main_form"><input id="memo"></form></body></html>';
    const current = frame.contentDocument!; expect(current).not.toBe(prior);
    setTestUrl(BUSINESS_URL, frame.contentWindow!); frame.dispatchEvent(new Event('load'));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenLastCalledWith(BUSINESS_URL, { documentChanged: true, urlChanged: false });
  });
  it('notifies child push/replace history without changing the host URL or polling', () => {
    const frame = classicFrame(); const changed = start();
    frame.contentWindow!.history.pushState({}, '', '?id=43');
    frame.contentWindow!.history.replaceState({}, '', '?id=44');
    expect(changed).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenLastCalledWith(BUSINESS_URL, { documentChanged: true, urlChanged: false });
  });
  it('waits for an admitted pending document, then notifies removal and reopen', async () => {
    const frame = classicFrame(false); const changed = start();
    expect(resolveNativeControlPage({ url: BUSINESS_URL })).toBeUndefined();
    setTestUrl(BUSINESS_URL, frame.contentWindow!);
    frame.contentDocument!.body.dataset.pageTheme = 'classic';
    frame.contentDocument!.body.innerHTML = '<form id="main_form"><input id="memo"></form>';
    frame.dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    frame.remove(); await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    classicFrame(); await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(3));
  });
  it('fails closed for duplicate and inaccessible frames and recovers after load', async () => {
    const first = classicFrame(); const changed = start(); const second = classicFrame();
    expect(resolveNativeControlPage({ url: BUSINESS_URL })).toBeUndefined();
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    second.remove(); await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
    // Authored inaccessible-document browser boundary; no fabricated realm or receiver.
    const inaccessible = vi.spyOn(first, 'contentDocument', 'get').mockReturnValue(null);
    first.dispatchEvent(new Event('load'));
    expect(resolveNativeControlPage({ url: BUSINESS_URL })).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(3);
    inaccessible.mockRestore(); first.dispatchEvent(new Event('load'));
    expect(changed).toHaveBeenCalledTimes(4);
  });
  it('ignores ordinary rows, owned UI and arbitrary iframe loads', async () => {
    const frame = classicFrame(); await new Promise(resolve => setTimeout(resolve, 0));
    const changed = start(); const doc = frame.contentDocument!;
    doc.body.append(doc.createElement('div'));
    const owned = doc.createElement('div'); owned.dataset.nspInjected = 'test'; doc.body.append(owned);
    const foreign = document.createElement('iframe'); document.body.append(foreign); foreign.dispatchEvent(new Event('load'));
    await new Promise(resolve => setTimeout(resolve, 25));
    expect(changed).not.toHaveBeenCalled();
  });
  it('shares child history between owners and preserves a later native replacement at disable', () => {
    const frame = classicFrame(); const owner = frame.contentWindow!;
    const original = owner.history.pushState; const first = start(); const second = start();
    const stopFirst = stops.shift()!; stopFirst();
    owner.history.pushState({}, '', '?id=43'); expect(first).not.toHaveBeenCalled(); expect(second).toHaveBeenCalledTimes(1);
    const nativeReplacement = vi.fn(original.bind(owner.history)); owner.history.pushState = nativeReplacement;
    const stopSecond = stops.shift()!; stopSecond();
    expect(owner.history.pushState).toBe(nativeReplacement);
    owner.history.pushState({}, '', '?id=44'); expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('location change watcher', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a replacement History generation when an older owner retires', () => {
    const firstHistory = { pushState: vi.fn(), replaceState: vi.fn() } as unknown as History;
    const secondHistory = { pushState: vi.fn(), replaceState: vi.fn() } as unknown as History;
    const originalSecond = secondHistory.pushState;
    let history = firstHistory;
    // WindowProxy/history-generation identity boundary only. Both watcher
    // instances, callbacks, observation and conditional ownership are real.
    const target = new Proxy(window, { get(owner, property) {
      if (property === 'history') return history;
      const value = Reflect.get(owner, property); return typeof value === 'function' ? value.bind(owner) : value;
    } });
    const first = vi.fn(); const second = vi.fn();
    const stopFirst = watchLocationChanges(first, { target });
    history = secondHistory;
    const stopSecond = watchLocationChanges(second, { target });
    expect(secondHistory.pushState).not.toBe(originalSecond);
    stopFirst();
    const third = vi.fn(); const stopThird = watchLocationChanges(third, { target });
    stopSecond(); expect(secondHistory.pushState).not.toBe(originalSecond);
    stopThird(); expect(secondHistory.pushState).toBe(originalSecond);
  });

  it('detects pushState and replaceState without polling', async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/app/center/card.nl');
    const changes: string[] = [];
    const stop = watchLocationChanges(
      (url) => changes.push(url),
      { intervalMs: 100 },
    );

    window.history.pushState({}, '', '/app/common/search/search.nl?id=1');
    expect(changes).toEqual([
      'http://localhost:3000/app/common/search/search.nl?id=1',
    ]);

    window.history.replaceState({}, '', '/app/common/search/search.nl?id=2');
    expect(changes.at(-1)).toBe(
      'http://localhost:3000/app/common/search/search.nl?id=2',
    );

    stop();
    window.history.pushState({}, '', '/app/common/search/search.nl?id=3');
    expect(changes).toHaveLength(2);
  });

  it('detects a document body replacement even when the URL is unchanged', async () => {
    vi.useFakeTimers();
    window.history.replaceState({}, '', '/next/app/common/search/search.nl?id=1823');
    const changes: Array<{ details: { documentChanged: boolean; urlChanged: boolean }; url: string }> = [];
    const stop = watchLocationChanges(
      (url, details) => changes.push({ details, url }),
      { intervalMs: 100 },
    );

    document.body.replaceWith(document.createElement('body'));
    await Promise.resolve();

    expect(changes).toEqual([{
      details: { documentChanged: true, urlChanged: false },
      url: 'http://localhost:3000/next/app/common/search/search.nl?id=1823',
    }]);

    stop();
  });

  it('shares and restores the history hook for concurrent watchers', () => {
    const originalPushState = window.history.pushState;
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = watchLocationChanges(first);
    const stopSecond = watchLocationChanges(second);

    expect(window.history.pushState).not.toBe(originalPushState);
    window.history.pushState({}, '', '/app/common/search/search.nl?id=3');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    stopFirst();
    expect(window.history.pushState).not.toBe(originalPushState);
    stopSecond();
    expect(window.history.pushState).toBe(originalPushState);
  });

  it('finishes teardown when a captured navigation object belongs to a revoked realm', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const target = frame.contentWindow! as typeof window;
    const originalPushState = target.history.pushState;
    const navigation = Proxy.revocable({
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as EventTarget, {});
    Object.defineProperty(target, 'navigation', {
      configurable: true,
      value: navigation.proxy,
    });
    const disconnect = vi.spyOn(target.MutationObserver.prototype, 'disconnect');
    const stop = watchLocationChanges(vi.fn(), { target });
    expect(target.history.pushState).not.toBe(originalPushState);
    const disconnectCountBeforeStop = disconnect.mock.calls.length;

    navigation.revoke();

    expect(() => stop()).not.toThrow();
    expect(target.history.pushState).toBe(originalPushState);
    // Shell observation is now shared: this watcher releases one owned observer.
    expect(disconnect).toHaveBeenCalledTimes(disconnectCountBeforeStop + 1);
    expect(() => stop()).not.toThrow();

    Object.defineProperty(target, 'navigation', { configurable: true, value: undefined });
    const replacementListener = vi.fn();
    let replacementUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const stopReplacement = watchLocationChanges(replacementListener, {
      readUrl: () => replacementUrl,
      target,
    });
    expect(target.history.pushState).not.toBe(originalPushState);
    replacementUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=43';
    target.history.pushState({}, '', '');
    expect(replacementListener).toHaveBeenCalledOnce();
    stopReplacement();
  });

  it('releases observers and permits a new subscription when captured history is revoked', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const target = frame.contentWindow! as typeof window;
    const firstHistory = {
      pushState: vi.fn(),
      replaceState: vi.fn(),
    } as unknown as History;
    const revokedHistory = Proxy.revocable(firstHistory, {});
    let currentHistory = revokedHistory.proxy;
    Object.defineProperty(target, 'history', {
      configurable: true,
      get: () => currentHistory,
    });
    const disconnect = vi.spyOn(target.MutationObserver.prototype, 'disconnect');
    const stop = watchLocationChanges(vi.fn(), {
      readUrl: () => 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42',
      target,
    });
    const disconnectCountBeforeStop = disconnect.mock.calls.length;

    revokedHistory.revoke();

    expect(() => stop()).not.toThrow();
    expect(disconnect).toHaveBeenCalledTimes(disconnectCountBeforeStop + 1);
    expect(() => stop()).not.toThrow();

    const secondPushState = vi.fn();
    const secondReplaceState = vi.fn();
    currentHistory = {
      pushState: secondPushState,
      replaceState: secondReplaceState,
    } as unknown as History;
    let replacementUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const replacementListener = vi.fn();
    const stopReplacement = watchLocationChanges(replacementListener, {
      readUrl: () => replacementUrl,
      target,
    });
    expect(currentHistory.pushState).not.toBe(secondPushState);
    replacementUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=43';
    currentHistory.pushState({}, '', '');
    expect(replacementListener).toHaveBeenCalledOnce();
    stopReplacement();
    expect(currentHistory.pushState).toBe(secondPushState);
    expect(currentHistory.replaceState).toBe(secondReplaceState);
  });

  it('restores reachable history and remains reusable when the watched window wrapper is revoked', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const liveTarget = frame.contentWindow!;
    const originalPushState = liveTarget.history.pushState;
    const revokedTarget = Proxy.revocable(liveTarget, {});
    const stop = watchLocationChanges(vi.fn(), { target: revokedTarget.proxy });
    expect(liveTarget.history.pushState).not.toBe(originalPushState);

    revokedTarget.revoke();

    expect(() => stop()).not.toThrow();
    expect(liveTarget.history.pushState).toBe(originalPushState);
    expect(() => stop()).not.toThrow();

    let url = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42';
    const replacementListener = vi.fn();
    const stopReplacement = watchLocationChanges(replacementListener, {
      readUrl: () => url,
      target: liveTarget,
    });
    url = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=43';
    liveTarget.history.replaceState({}, '', '');
    expect(replacementListener).toHaveBeenCalledOnce();
    stopReplacement();
  });

  it('runs remaining cleanup before surfacing an ordinary active teardown error', () => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const target = frame.contentWindow!;
    const originalPushState = target.history.pushState;
    const stop = watchLocationChanges(vi.fn(), { target });
    const failure = new Error('active listener cleanup failed');
    vi.spyOn(target, 'removeEventListener').mockImplementation(() => {
      throw failure;
    });

    expect(() => stop()).toThrow(failure);
    expect(target.history.pushState).toBe(originalPushState);
    expect(() => stop()).not.toThrow();
  });
});
