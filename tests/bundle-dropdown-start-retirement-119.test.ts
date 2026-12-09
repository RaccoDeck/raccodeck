// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import theme from '../src/modules/color-theme/module.entry';
import dropdown, { cleanup, writeBundleCache, STYLE_ID } from '../src/modules/bundle-dropdown-enhancer/module.entry';

const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://private-probe/${path}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
} }));

const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const scopes: LifecycleScope[] = [];
const drainGates: Array<() => void> = [];
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((r, j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
function context(): FeatureContext {
  const scope = new LifecycleScope(); scopes.push(scope);
  return { url: location.href, scope, uiAdapter: resolveNetSuiteUiAdapter(document),
    settings: { themeMode: 'dark', themePalette: 'graphite' } };
}
function themeArtifacts(doc = document) {
  return { style: Boolean(doc.getElementById('nsp-color-theme-style')),
    active: Boolean(doc.documentElement.getAttribute('data-nsp-color-theme')),
    switcher: Boolean(doc.querySelector('[data-nsp-color-theme-switcher="1"]')) };
}
const noTheme = { style: false, active: false, switcher: false };
const turn = () => new Promise<void>(r => setTimeout(r, 0));

beforeEach(() => {
  (window as any).happyDOM.setURL(PAGE);
  document.documentElement.innerHTML = '<head></head><body class="uir-classic"><div id="div__header"></div></body>';
  document.documentElement.className = '';
  localStorage.clear();
  io.get.mockReset().mockResolvedValue({ featureToggles: { 'bundle-dropdown-enhancer': true } });
  // Rejected browser transport IO, never a fabricated receiver response or sender.
  io.send.mockReset().mockRejectedValue(new Error('Private probe has no native browser transport'));
});
afterEach(async () => {
  for (const drain of drainGates.splice(0)) drain();
  await theme.onDisable?.({ url: location.href });
  await cleanup();
  for (const scope of scopes.splice(0)) await scope.dispose();
});

describe('actual dropdown restart awaiting actual pendingCleanup storage IO', () => {
  it.each(['scope-dispose', 'onDisable', 'route', 'root', 'adapter-document', 'cleanup', 'route-aba', 'body-aba', 'root-aba', 'property-error'])(
    'must not create a later generation after %s while cleanup is pending', async retirement => {
      if (retirement === 'adapter-document') {
        document.body.dataset.pageTheme = 'next';
        (window as any).happyDOM.setURL('https://12345.app.netsuite.com/next/sales-order/123');
      }
      document.body.insertAdjacentHTML('beforeend', '<form><input name="inpt_bundlefilter"><input type="hidden" id="hddn_bundlefilter"></form>');
      writeBundleCache({ '100': 'Private fixture bundle' });
      const gate = deferred<any>(); io.get.mockImplementation(() => gate.promise);
      drainGates.push(() => gate.resolve({ featureToggles: { 'bundle-dropdown-enhancer': false } }));
      const ctx = context();
      const oldTask = dropdown.onEnable!(ctx);
      await vi.waitFor(() => expect(io.get).toHaveBeenCalled());
      expect(document.querySelector('[data-nsp-bundle-lifetime]')).not.toBeNull();
      const restart = dropdown.onEnable!(ctx);
      await turn();
      expect(document.getElementById(STYLE_ID)).toBeNull();
      let settled = false; void Promise.resolve(restart).then(() => { settled = true; });
      await turn(); expect(settled).toBe(false);
      let addedMarkers = 0, addedStyles = 0;
      const observe = new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node instanceof Element && node.hasAttribute('data-nsp-bundle-lifetime')) addedMarkers++;
          if (node instanceof Element && node.id === STYLE_ID) addedStyles++;
        }
      });
      // Observe document itself so root replacement does not lose the observer.
      observe.observe(document, { subtree: true, childList: true });
      if (retirement === 'scope-dispose') await ctx.scope!.dispose();
      if (retirement === 'onDisable') await dropdown.onDisable!(ctx);
      if (retirement === 'cleanup') await cleanup();
      if (retirement === 'route') history.replaceState(null, '', '/app/common/scripting/scriptlist.nl?retired=1');
      if (retirement === 'route-aba') { history.replaceState(null, '', '?retired=1'); history.replaceState(null, '', PAGE); }
      if (retirement === 'body-aba' || retirement === 'root-aba') { const node = retirement === 'body-aba' ? document.body : document.documentElement; const parent = node.parentNode!; parent.removeChild(node); parent.appendChild(node); }
      if (retirement === 'root') { const root = document.createElement('html'); root.innerHTML = '<head></head><body></body>'; document.removeChild(document.documentElement); document.appendChild(root); }
      if (retirement === 'adapter-document') {
        const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
        frame.contentDocument!.body.innerHTML = '<form class="uir-classic"><input id="entity"></form>';
        expect(ctx.uiAdapter!.contentDocument).not.toBe(document);
      }
      const descriptor = Object.getOwnPropertyDescriptor(document, 'location');
      if (retirement === 'property-error') Object.defineProperty(document, 'location', { configurable: true, get() { throw new DOMException('Protected', 'SecurityError'); } });
      try {
      await turn(); gate.resolve({ featureToggles: { 'bundle-dropdown-enhancer': false } });
      await Promise.all([oldTask, restart]); await turn();
      const observed = { addedMarkers, addedStyles, currentMarkers: document.querySelectorAll('[data-nsp-bundle-lifetime]').length,
        currentStyle: Boolean(document.getElementById(STYLE_ID)), transportCalls: io.send.mock.calls.length };
      console.log('OBS dropdown retirement', retirement, observed);
      expect({ addedMarkers, addedStyles }).toEqual({ addedMarkers: 0, addedStyles: 0 });
      } finally { observe.disconnect(); if (retirement === 'property-error') { if (descriptor) Object.defineProperty(document, 'location', descriptor); else Reflect.deleteProperty(document, 'location'); } }
    });
});

describe('dropdown latest request and deferred discovery', () => {
  it('internal restart permits the latest request and stale scope cleanup preserves it', async () => {
    document.body.insertAdjacentHTML('beforeend', '<form><input name="inpt_bundlefilter"><input type="hidden" id="hddn_bundlefilter"><select id="bundlefilter"><option value="100">100</option></select></form>');
    writeBundleCache({ '100': 'Fixture bundle' });
    const gate = deferred<any>(); io.get.mockReturnValue(gate.promise);
    drainGates.push(() => gate.resolve({ featureToggles: { 'bundle-dropdown-enhancer': false } }));
    const oldContext = context(), middleContext = context(), latestContext = context();
    const old = dropdown.onEnable!(oldContext); await vi.waitFor(() => expect(io.get).toHaveBeenCalled());
    const middle = dropdown.onEnable!(middleContext), latest = dropdown.onPageLoad!(latestContext);
    // The successor uses the real select DOM path; rejected native IO still
    // correctly retires the former native session and is never called success.
    document.querySelectorAll('input').forEach(input => input.remove());
    gate.resolve({ featureToggles: { 'bundle-dropdown-enhancer': false } }); await Promise.all([old, middle, latest]);
    const marker = document.querySelector('[data-nsp-bundle-lifetime]'); expect(marker).not.toBeNull();
    expect(document.querySelectorAll('[data-nsp-bundle-lifetime]')).toHaveLength(1);
    await oldContext.scope!.dispose(); await middleContext.scope!.dispose();
    await dropdown.onDisable!(oldContext); await dropdown.onDisable!(middleContext);
    expect(document.querySelector('[data-nsp-bundle-lifetime]')).toBe(marker);
    expect(document.querySelector('option')!.textContent).toBe('100 – Fixture bundle');
    await latestContext.scope!.dispose(); expect(document.querySelector('[data-nsp-bundle-lifetime]')).toBeNull();
    expect(document.querySelector('option')!.textContent).toBe('100');
  });
  it.each(['resolve', 'reject'] as const)('late discovery %s cannot write cache or native DOM after direct cleanup', async result => {
    document.body.innerHTML = '<select id="bundlefilter"><option value="100">100</option></select>';
    const gate = deferred<Response>(), json = vi.fn(async () => ({ result: [{ id: '100', name: 'Too late' }] }));
    const fetchFn = vi.fn(() => gate.promise);
    // Exercise actual discovery IO; no native receiver or success is mocked.
    const { startBundleDropdownEnhancer, STORAGE_KEY_CACHE } = await import('../src/modules/bundle-dropdown-enhancer/module.entry');
    const ctx = context(); delete ctx.scope;
    const task = startBundleDropdownEnhancer(ctx, fetchFn as typeof fetch); expect(fetchFn).toHaveBeenCalledTimes(1);
    await cleanup();
    if (result === 'resolve') gate.resolve({ ok: true, json } as unknown as Response); else gate.reject(new Error('Late network failure'));
    await task; expect(json).not.toHaveBeenCalled(); expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(document.querySelector('option')!.textContent).toBe('100'); expect(localStorage.getItem(STORAGE_KEY_CACHE)).toBeNull();
    expect(document.getElementById(STYLE_ID)).toBeNull();
  });
});
