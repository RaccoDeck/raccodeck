// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import { watchLocationChanges, getContainingFrameGeneration } from '../src/core/navigation/location-change-watcher';
import { resolveNativeControlPage } from '../src/core/netsuite/native-control-page';
import { resolveNextDensityTarget } from '../src/core/netsuite/next-density-target';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';

const HOST = 'https://fixture.app.netsuite.com/next/sales-order/123';
const CONTENT = 'https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123';
const fields = readFileSync('tests/fixtures/next-record-surface.html', 'utf8').match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const stops: Array<() => void> = [];
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function setUrl(doc: Document, url = CONTENT) {
  new WindowBrowserContext(doc.defaultView as unknown as BrowserWindow).getBrowserFrame()!.url = url;
}
function pendingFrame() {
  const frame = document.createElement('iframe'); frame.id = 'classicIframe';
  frame.srcdoc = '<html><head></head><body></body></html>'; document.body.append(frame);
  return frame;
}
function populate(frame: HTMLIFrameElement) {
  const child = frame.contentDocument!;
  // srcdoc prevents network; retain the actual child Document/root/body.
  if (frame.getAttribute('src') !== CONTENT) frame.src = CONTENT;
  setUrl(child);
  child.body.dataset.pageTheme = 'redwood-next';
  child.body.innerHTML = `<div class="ns-header"></div>${fields}`;
  return child;
}
function start() { const changed = vi.fn(); stops.push(watchLocationChanges(changed)); return changed; }
beforeEach(() => {
  (window as any).happyDOM.setURL(HOST);
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"></body>';
});
afterEach(() => { stops.splice(0).forEach(stop => stop()); vi.restoreAllMocks(); });

describe('Next document lifecycle independent of native-control admission', () => {
  it('signals pending to ready mixed content without replacing its Document/root/body or enabling native controls', async () => {
    const frame = pendingFrame(); frame.src = CONTENT; setUrl(frame.contentDocument!, 'about:blank'); await tick();
    const child = frame.contentDocument!, root = child.documentElement, body = child.body;
    expect(resolveNetSuitePageContext(document).contentAvailability).toBe('pending');
    const changed = start(); populate(frame); await tick();
    expect(frame.contentDocument).toBe(child); expect(child.documentElement).toBe(root); expect(child.body).toBe(body);
    expect(resolveNetSuitePageContext(document)).toMatchObject({ contentAvailability: 'ready', contentKind: 'mixed' });
    expect(resolveNextDensityTarget({ url: HOST })?.profile).toBe('hybrid-record-view');
    expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
  });
  it('signals equal-identity mixed loads once and keeps ordinary rows and owned UI quiet', async () => {
    const frame = pendingFrame(), child = populate(frame); await tick();
    const changed = start(); const generation = getContainingFrameGeneration(frame);
    frame.dispatchEvent(new Event('load'));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(getContainingFrameGeneration(frame)).toBe(generation + 1);
    expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
    changed.mockClear();
    child.querySelector('form')!.append(child.createElement('div'));
    const owned = child.createElement('div'); owned.dataset.nspInjected = 'synthetic'; child.body.append(owned);
    const other = document.createElement('iframe'); document.body.append(other); other.dispatchEvent(new Event('load'));
    await tick(); expect(changed).not.toHaveBeenCalled();
  });
  it('preserves mixed/classic classification notifications at identical document and URL', async () => {
    const frame = pendingFrame(), child = populate(frame); await tick(); const changed = start();
    child.body.dataset.pageTheme = 'classic'; await tick();
    expect(changed).toHaveBeenCalledTimes(1); expect(resolveNativeControlPage({ url: HOST })?.document).toBe(child);
    child.body.dataset.pageTheme = 'redwood-next'; await tick();
    expect(changed).toHaveBeenCalledTimes(2); expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
  });
  it.each(['classic', 'mixed'])('preserves %s lifecycle observation when only the current child Location is protected', async kind => {
    const frame = pendingFrame(), child = populate(frame);
    if (kind === 'classic') child.body.dataset.pageTheme = 'classic';
    vi.spyOn(child, 'location', 'get').mockImplementation(() => { throw new Error('Protected Location fixture'); });
    await tick(); const changed = start(); const generation = getContainingFrameGeneration(frame);
    frame.dispatchEvent(new Event('load'));
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
    expect(getContainingFrameGeneration(frame)).toBe(generation + 1);
    expect(Boolean(resolveNativeControlPage({ url: HOST }))).toBe(kind === 'classic');
    changed.mockClear(); frame.src = CONTENT.replace('fixture.', 'other.'); await tick();
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
    expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
    changed.mockClear(); frame.src = CONTENT; await tick();
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
    expect(Boolean(resolveNativeControlPage({ url: HOST }))).toBe(kind === 'classic');
  });
  it('signals mixed body removal/reinsertion even when body identity survives', async () => {
    const frame = pendingFrame(), child = populate(frame); await tick(); const changed = start();
    const body = child.body; body.remove(); child.documentElement.append(body); await tick();
    expect(child.body).toBe(body);
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
    expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
  });
  it('retires a replaced mixed frame and its captured callbacks/history, then observes its successor', async () => {
    const first = pendingFrame(), oldChild = populate(first); await tick();
    const oldWindow = oldChild.defaultView!, oldHistory = oldWindow.history, originalPush = oldHistory.pushState;
    const added = vi.spyOn(first, 'addEventListener'); const changed = start();
    const oldLoad = added.mock.calls.find(([name]) => name === 'load')![1] as EventListener;
    const second = pendingFrame(); populate(second); first.remove(); await tick();
    expect(changed).toHaveBeenCalled(); expect(oldHistory.pushState).toBe(originalPush);
    changed.mockClear(); oldLoad(new Event('load')); oldWindow.dispatchEvent(new Event('popstate'));
    expect(changed).not.toHaveBeenCalled();
    second.dispatchEvent(new Event('load')); expect(changed).toHaveBeenCalledTimes(1);
    stops.splice(0).forEach(stop => stop()); changed.mockClear();
    second.dispatchEvent(new Event('load')); expect(changed).not.toHaveBeenCalled();
  });
  it.each(['duplicate', 'inaccessible', 'cross-origin', 'http'])('retires mixed content across the %s transport boundary', async kind => {
    const frame = pendingFrame(), child = populate(frame); await tick(); const changed = start();
    if (kind === 'duplicate') pendingFrame();
    if (kind === 'inaccessible') vi.spyOn(frame, 'contentDocument', 'get').mockReturnValue(null);
    if (kind === 'cross-origin') setUrl(child, CONTENT.replace('fixture.', 'other.'));
    if (kind === 'http') setUrl(child, CONTENT.replace('https:', 'http:'));
    const generation = getContainingFrameGeneration(frame);
    frame.dispatchEvent(new Event('load')); await tick();
    expect(changed).toHaveBeenCalledWith(HOST, { documentChanged: true, urlChanged: false });
    expect(getContainingFrameGeneration(frame)).toBe(generation);
    expect(resolveNativeControlPage({ url: HOST })).toBeUndefined();
    changed.mockClear(); frame.dispatchEvent(new Event('load')); expect(changed).not.toHaveBeenCalled();
  });
  it('does not use an authored URL to admit an unconfigured host document', async () => {
    (window as any).happyDOM.setURL('https://outside.example/next/sales-order/123');
    const frame = pendingFrame(); const changed = vi.fn();
    stops.push(watchLocationChanges(changed, { readUrl: () => HOST }));
    populate(frame); frame.dispatchEvent(new Event('load')); await tick();
    expect(changed).not.toHaveBeenCalled();
  });
});
