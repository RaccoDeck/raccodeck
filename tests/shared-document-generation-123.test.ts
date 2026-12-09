// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { getDocumentGeneration, getContainingFrameGeneration, watchLocationChanges } from '../src/core/navigation/location-change-watcher';
import { FeatureInitializationLifetime } from '../src/core/netsuite/feature-initialization-lifetime';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { subscribeDocumentGeneration, subscribeContainingFrameGeneration } from '../src/core/navigation/document-generation';
const PAGE = 'https://12345.app.netsuite.com/app/bundler/bundlelist.nl';
const stops: Array<() => void> = [], owners: FeatureInitializationLifetime[] = [];
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));
async function frameFixture() {
  document.body.dataset.pageTheme = 'next';
  const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
  const child = frame.contentDocument!;
  new WindowBrowserContext(child.defaultView as unknown as BrowserWindow).getBrowserFrame()!.url = PAGE;
  child.body.innerHTML = '<form class="uir-classic"><input id="memo" value="draft"></form>';
  await flush(); return frame;
}
beforeEach(() => { (window as any).happyDOM.setURL(PAGE); document.documentElement.innerHTML = '<head></head><body></body>'; });
afterEach(() => { stops.splice(0).forEach(stop => stop()); owners.splice(0).forEach(owner => owner.retire()); vi.restoreAllMocks(); });
describe('shared physical document generation', () => {
  it.each(['document', 'frame'] as const)('retires independent %s owners on failed rebinding and preserves a healthy successor', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!;
    const subscribe = (listener: () => void) => kind === 'document'
      ? subscribeDocumentGeneration(child, listener) : subscribeContainingFrameGeneration(frame, listener);
    const read = () => kind === 'document' ? getDocumentGeneration(child) : getContainingFrameGeneration(frame);
    const existing = vi.fn(); stops.push(subscribe(existing));
    const Observer = kind === 'document' ? child.defaultView!.MutationObserver : window.MutationObserver;
    const failure = new Error('observer rebinding failed');
    const observe = vi.spyOn(Observer.prototype, 'observe').mockImplementationOnce(() => { throw failure; });
    if (kind === 'document') { const body = child.body.cloneNode(true); child.body.remove(); child.documentElement.append(body); }
    else { frame.remove(); document.body.append(frame); }
    expect(read).toThrow(failure); observe.mockRestore(); expect(existing).toHaveBeenCalledTimes(1);
    const successor = vi.fn(); stops.push(subscribe(successor));
    const node = kind === 'document' ? child.body : frame, parent = node.parentNode!;
    node.remove(); parent.appendChild(node); await flush(); expect(successor).toHaveBeenCalledTimes(1);
  });
  it.each(['document', 'frame'] as const)('rejects a failed %s observer installation and permits a real successor', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!;
    const subscribe = (listener: () => void) => kind === 'document'
      ? subscribeDocumentGeneration(child, listener) : subscribeContainingFrameGeneration(frame, listener);
    const failure = new Error('observer installation failed');
    const Observer = kind === 'document' ? child.defaultView!.MutationObserver : window.MutationObserver;
    const observe = vi.spyOn(Observer.prototype, 'observe').mockImplementationOnce(() => { throw failure; });
    expect(() => subscribe(vi.fn())).toThrow(failure); observe.mockRestore();
    const successor = vi.fn(); stops.push(subscribe(successor));
    const node = kind === 'document' ? child.body : frame, parent = node.parentNode!;
    node.remove(); parent.appendChild(node); await flush();
    expect(successor).toHaveBeenCalledTimes(1);
  });
  it.each(['document', 'frame'] as const)('does not strand the %s registry when its final observer cleanup throws', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!;
    const subscribe = (listener: () => void) => kind === 'document'
      ? subscribeDocumentGeneration(child, listener) : subscribeContainingFrameGeneration(frame, listener);
    const remove = subscribe(vi.fn()), failure = new Error('observer cleanup failed');
    const Observer = kind === 'document' ? child.defaultView!.MutationObserver : window.MutationObserver;
    const disconnect = vi.spyOn(Observer.prototype, 'disconnect').mockImplementationOnce(() => { throw failure; });
    expect(remove).toThrow(failure); disconnect.mockRestore();
    const successor = vi.fn(); expect(() => stops.push(subscribe(successor))).not.toThrow();
    const node = kind === 'document' ? child.body : frame, parent = node.parentNode!;
    node.remove(); parent.appendChild(node); await flush();
    expect(successor).toHaveBeenCalledTimes(1);
  });
  it.each(['document', 'frame'] as const)('creates a fresh %s owner when draining retires the last subscriber', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!;
    const subscribe = (listener: () => void) => kind === 'document'
      ? subscribeDocumentGeneration(child, listener) : subscribeContainingFrameGeneration(frame, listener);
    const read = () => kind === 'document' ? getDocumentGeneration(child) : getContainingFrameGeneration(frame);
    const mutate = () => { const node = kind === 'document' ? child.body : frame; const parent = node.parentNode!; node.remove(); parent.appendChild(node); };
    const before = read(); let removeOld!: () => void;
    removeOld = subscribe(() => removeOld()); stops.push(removeOld);
    mutate(); const successor = vi.fn(); stops.push(subscribe(successor));
    expect(read()).toBe(before + 1); mutate(); await flush();
    expect(read()).toBe(before + 2); expect(successor).toHaveBeenCalledTimes(1);
  });
  it.each(['document', 'frame'] as const)('delivers the fresh %s generation to independent owners before surfacing a callback failure', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!, failure = new Error('owner cleanup failed');
    const subscribe = (listener: () => void) => kind === 'document'
      ? subscribeDocumentGeneration(child, listener) : subscribeContainingFrameGeneration(frame, listener);
    stops.push(subscribe(() => { throw failure; }));
    const surviving = vi.fn(); stops.push(subscribe(surviving));
    const node = kind === 'document' ? child.body : frame, parent = node.parentNode!;
    node.remove(); parent.appendChild(node);
    expect(() => kind === 'document' ? getDocumentGeneration(child) : getContainingFrameGeneration(frame)).toThrow(failure);
    expect(surviving).toHaveBeenCalledTimes(1);
  });
  it.each(['body', 'root'] as const)('increments once for %s ABA regardless of watcher/lifetime count and keeps successors fresh', async kind => {
    const frame = await frameFixture(), child = frame.contentDocument!;
    const context = { url: PAGE, uiAdapter: resolveNetSuiteUiAdapter(document) };
    const old = Array.from({ length: 3 }, () => new FeatureInitializationLifetime(context)); owners.push(...old);
    const generations: number[] = [], successors: FeatureInitializationLifetime[] = [];
    for (let i = 0; i < 4; i++) stops.push(watchLocationChanges(() => {
      generations.push(getDocumentGeneration(child));
      const successor = new FeatureInitializationLifetime(context); successors.push(successor); owners.push(successor);
    }));
    const before = getDocumentGeneration(child), shell = kind === 'body' ? child.body : child.documentElement;
    const parent = shell.parentNode!; shell.remove(); parent.appendChild(shell);
    await flush();
    expect(getDocumentGeneration(child)).toBe(before + 1);
    expect(generations).toHaveLength(4); expect(new Set(generations)).toEqual(new Set([before + 1]));
    expect(old.every(owner => !owner.current())).toBe(true);
    expect(successors.every(owner => owner.current())).toBe(true);
    child.body.append(child.createElement('div')); await flush();
    expect(getDocumentGeneration(child)).toBe(before + 1); expect(generations).toHaveLength(4);
  });
  it('increments frame ABA once and ignores disposed or former load callbacks', async () => {
    const frame = await frameFixture(); const before = getContainingFrameGeneration(frame);
    const changed = Array.from({ length: 4 }, () => vi.fn());
    changed.forEach(fn => stops.push(watchLocationChanges(fn)));
    frame.remove(); document.body.append(frame); await flush();
    expect(getContainingFrameGeneration(frame)).toBe(before + 1);
    changed.forEach(fn => expect(fn).toHaveBeenCalledTimes(1));
    stops.splice(0).forEach(stop => stop()); const last = getContainingFrameGeneration(frame);
    frame.remove(); document.body.append(frame); await flush();
    expect(getContainingFrameGeneration(frame)).toBe(last);
  });
});
