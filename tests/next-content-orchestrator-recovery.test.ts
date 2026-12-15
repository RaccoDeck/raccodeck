// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';

const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), browserGate: undefined as (() => Promise<void>) | undefined }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://fixture/${path}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
} }));
// Narrow catalog, actual manifest/entry/orchestrator/watcher. Only browser IO and
// capability discovery are seams; no fake hook, page resolver or native receiver.
vi.mock('../src/core/content-feature-registry', async () => ({ contentFeatureRegistry: [
  (await import('../src/modules/next-compact-density/module.manifest')).nextCompactDensityManifest,
] }));
vi.mock('../src/core/feature-loader', () => ({ loadFeatureEntry: async () =>
  (await import('../src/modules/next-compact-density/module.entry')).default }));
vi.mock('../src/core/browser/capabilities', () => ({
  getBrowserSupport: async () => { const hold = io.browserGate; io.browserGate = undefined; await hold?.(); return { chromium: true, firefox: false, safari: false }; },
  isFeatureSupported: () => true,
}));
const fields = readFileSync('tests/fixtures/next-record-surface.html', 'utf8').match(/<body[^>]*>([\s\S]*)<\/body>/)![1];
const MARKER = 'data-nsp-next-compact-density';
const STYLE = 'style[data-nsp-native-bridge="next-compact-density"]';
let stop: (() => void) | undefined;
let runtime: typeof import('../src/core/content-orchestrator') | undefined;
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => {
  vi.resetModules(); io.browserGate = undefined;
  (window as any).happyDOM.setURL('https://fixture.app.netsuite.com/next/sales-order/123');
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"></body>';
  io.get.mockReset().mockResolvedValue({ featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'next-compact-density': true }, featureSettings: {} });
  io.send.mockReset().mockRejectedValue(new Error('No native receiver in this fixture'));
});
afterEach(async () => {
  stop?.(); stop = undefined; await runtime?.disposeActiveContentFeaturesForInvalidation(); runtime = undefined;
});

describe('automatic density recovery on a late Next mixed document', () => {
  it.each(['sales-order', 'entity'])('reconciles saved-ON %s density after the pending initial request becomes stale, without a toggle', async route => {
    const host = `https://fixture.app.netsuite.com/next/${route}/123`;
    const content = `https://fixture.app.netsuite.com${route === 'entity' ? '/app/common/entity/custjob.nl' : '/app/accounting/transactions/salesord.nl'}?id=123`;
    (window as any).happyDOM.setURL(host);
    const frame = document.createElement('iframe'); frame.id = 'classicIframe';
    frame.srcdoc = '<html><head></head><body></body></html>'; document.body.append(frame);
    frame.src = content;
    new WindowBrowserContext(frame.contentWindow as unknown as BrowserWindow).getBrowserFrame()!.url = 'about:blank';
    await tick();
    const child = frame.contentDocument!, root = child.documentElement, body = child.body;
    const { watchLocationChanges } = await import('../src/core/navigation/location-change-watcher');
    const { resolveNativeControlPage } = await import('../src/core/netsuite/native-control-page');
    const { getFeatureRuntimeSnapshot } = await import('../src/platform/runtime/feature-state');
    runtime = await import('../src/core/content-orchestrator');
    const requests: Promise<void>[] = [], failures: unknown[] = [];
    stop = watchLocationChanges(url => { requests.push(runtime!.handlePageLoad(url).catch(error => { failures.push(error); })); });
    const started = deferred(), release = deferred();
    io.browserGate = async () => { started.resolve(); await release.promise; };
    const initial = runtime.handlePageLoad(host).catch(error => { failures.push(error); }); await started.promise;
    try {
      new WindowBrowserContext(child.defaultView as unknown as BrowserWindow).getBrowserFrame()!.url = content;
      body.dataset.pageTheme = 'redwood-next'; body.innerHTML = `<div class="ns-header"></div>${fields}`;
      await tick(); release.resolve(); await initial; await Promise.all(requests);
      expect(frame.contentDocument).toBe(child); expect(child.documentElement).toBe(root); expect(child.body).toBe(body);
      expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
      expect(getFeatureRuntimeSnapshot().features.find(state => state.featureId === 'next-compact-density'))
        .toMatchObject({ requestedEnabled: true, state: 'running' });
      expect(resolveNativeControlPage({ url: host })).toBeUndefined();
      expect(requests.length).toBeGreaterThan(0);
      expect(failures).toEqual([]);
      const previousStyle = child.querySelector(STYLE), previousField = child.querySelector('#view-field');
      frame.dispatchEvent(new Event('load')); await Promise.all(requests);
      expect(child.querySelectorAll(STYLE)).toHaveLength(1);
      expect(child.querySelector(STYLE)).not.toBe(previousStyle);
      expect(child.querySelector('#view-field')).toBe(previousField);
      expect(child.querySelector('#view-field')?.hasAttribute(MARKER)).toBe(true);
      expect(resolveNativeControlPage({ url: host })).toBeUndefined();
      stop(); stop = undefined; await runtime.disposeActiveContentFeaturesForInvalidation();
      expect(child.querySelector(STYLE)).toBeNull(); expect(child.querySelector(`[${MARKER}]`)).toBeNull();
    } finally { release.resolve(); }
  });
});
