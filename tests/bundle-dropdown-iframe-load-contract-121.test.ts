// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { FeatureInitializationLifetime } from '../src/core/netsuite/feature-initialization-lifetime';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import dropdown, { cleanup, startBundleDropdownEnhancer, STORAGE_KEY_CACHE, STYLE_ID, writeBundleCache } from '../src/modules/bundle-dropdown-enhancer/module.entry';

const transport = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://iframe-contract/${path}`, sendMessage: transport.send },
  storage: { local: { get: vi.fn().mockResolvedValue({ featureToggles: { 'bundle-dropdown-enhancer': false } }) },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
} }));

const PAGE = 'https://12345.app.netsuite.com/app/bundler/bundle.nl';
const unsorted = ['All', 'Zulu', 'Alpha'], sorted = ['All', 'Alpha', 'Zulu'];
const scopes: LifecycleScope[] = [], lifetimes: FeatureInitializationLifetime[] = [];
const targets: Array<{ frame: HTMLIFrameElement; doc: Document; context?: FeatureContext }> = [];
const drains: Array<() => void> = [];
const turn = () => new Promise<void>(resolve => setTimeout(resolve, 0));
function gate<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
function fixture() {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const frame = document.getElementById('classicIframe') as HTMLIFrameElement, doc = frame.contentDocument!;
  doc.body.className = 'uir-classic';
  doc.body.innerHTML = '<select id="bundlefilter"><option value="">All</option><option value="2">Zulu</option><option value="1">Alpha</option></select>';
  const select = doc.getElementById('bundlefilter') as HTMLSelectElement;
  const body = doc.body, root = doc.documentElement, win = doc.defaultView!, storage = win.localStorage;
  storage.clear();
  let loads = 0;
  frame.addEventListener('load', () => { loads++; });
  const target = { frame, doc, context: undefined as FeatureContext | undefined }; targets.push(target);
  return { frame, doc, select, body, root, win, storage, get loads() { return loads; },
    labels: () => Array.from(select.options, option => option.textContent),
    capture() {
      const scope = new LifecycleScope(); scopes.push(scope);
      const context: FeatureContext = { url: PAGE, settings: {}, scope, uiAdapter: resolveNetSuiteUiAdapter(document) };
      expect(context.uiAdapter!.contentDocument).toBe(doc);
      target.context = context;
      return context;
    } };
}
function witness(context: FeatureContext) {
  const lifetime = new FeatureInitializationLifetime(context); lifetimes.push(lifetime);
  expect(lifetime.current()).toBe(true);
  return lifetime;
}
async function settle(target: ReturnType<typeof fixture>) {
  await (window as any).happyDOM.waitUntilComplete();
  expect(target.loads).toBeGreaterThan(0);
  expect(target.frame.isConnected).toBe(true);
  expect(target.frame.contentDocument).toBe(target.doc);
  expect(target.win.document).toBe(target.doc);
}
beforeEach(() => {
  (window as any).happyDOM.setURL(PAGE);
  transport.send.mockReset().mockRejectedValue(new Error('No native transport or receiver is supplied by this fixture'));
});
afterEach(async () => {
  for (const drain of drains.splice(0)) drain();
  for (const scope of scopes.splice(0)) await scope.dispose();
  for (const lifetime of lifetimes.splice(0)) { lifetime.retire(); await lifetime.scope.dispose(); }
  for (const target of targets.splice(0)) {
    // happy-dom destroys removed child documents. Never query them at teardown.
    if (target.frame.isConnected) {
      if (target.context) await dropdown.onDisable?.(target.context);
      await cleanup(target.doc);
    }
  }
  await cleanup(document); resetObserverBus();
  vi.unstubAllGlobals();
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('actual iframe load and dropdown initialization contract', () => {
  it('retires on the real initial load despite unchanged connected document/window/URL identities', async () => {
    const target = fixture(), context = target.capture(), lifetime = witness(context);
    const url = target.doc.location.href;
    await settle(target);
    expect(target.doc.location.href).toBe(url);
    expect(lifetime.current()).toBe(false);
    expect(lifetime.scope.signal.aborted).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('does not enhance after initial load completes while actual discovery IO is pending', async () => {
    const target = fixture(), context = target.capture(), lifetime = witness(context);
    const deferred = gate<Response>(), json = vi.fn();
    const fetchIO = vi.fn(() => deferred.promise);
    drains.push(() => deferred.resolve({ ok: false } as Response));
    const pending = startBundleDropdownEnhancer(context, fetchIO as unknown as typeof fetch);
    expect(fetchIO).toHaveBeenCalledTimes(1);
    expect(target.doc.querySelector('[data-nsp-bundle-lifetime]')).not.toBeNull();
    await settle(target);
    expect(lifetime.current()).toBe(false);
    deferred.resolve({ ok: true, json } as unknown as Response);
    await pending; await turn();
    expect(json).not.toHaveBeenCalled(); expect(fetchIO).toHaveBeenCalledTimes(1);
    expect(target.labels()).toEqual(unsorted);
    expect(target.select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBeNull();
    expect(target.doc.querySelector('[data-nsp-bundle-lifetime]')).toBeNull();
    expect(target.doc.getElementById(STYLE_ID)).toBeNull();
    expect(target.storage.getItem(STORAGE_KEY_CACHE)).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it.each([false, true])('enhances a settled connected target with cached discovery=%s', async cached => {
    const target = fixture(); await settle(target);
    const context = target.capture(), lifetime = witness(context);
    if (cached) writeBundleCache({ '9': 'Fixture bundle' }, target.storage);
    const refused = vi.fn().mockRejectedValue(new Error('Network is prohibited in the stable read fixture'));
    await startBundleDropdownEnhancer(context, refused as unknown as typeof fetch);
    expect(lifetime.current()).toBe(true);
    expect(target.labels()).toEqual(sorted);
    expect(target.select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBe('1');
    expect(target.select.isConnected).toBe(true);
    expect(document.querySelector('[data-nsp-bundle-dropdown-enhancer]')).toBeNull();
    if (cached) expect(refused).not.toHaveBeenCalled();
    await context.scope!.dispose();
    await dropdown.onDisable?.(context);
    expect(target.labels()).toEqual(unsorted);
    expect(target.select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBeNull();
  });

  it.each(['late-load', 'route-aba', 'body-aba', 'caller-dispose', 'frame-remove'] as const)(
    'keeps a settled target inert after %s during pending discovery', async change => {
      const target = fixture(); await settle(target);
      const context = target.capture(), lifetime = witness(context);
      const deferred = gate<Response>(), json = vi.fn();
      const fetchIO = vi.fn(() => deferred.promise);
      drains.push(() => deferred.resolve({ ok: false } as Response));
      const pending = startBundleDropdownEnhancer(context, fetchIO as unknown as typeof fetch);
      let completed = false; void pending.then(() => { completed = true; });
      await turn(); expect(completed).toBe(false); expect(fetchIO).toHaveBeenCalledTimes(1);
      // Capture owned references before any child realm can be destroyed.
      const marker = target.doc.querySelector<HTMLElement>('[data-nsp-bundle-lifetime]')!;
      const style = target.doc.getElementById(STYLE_ID)!;
      expect(marker.isConnected).toBe(true); expect(style.isConnected).toBe(true);
      let hostOwnedAdditions = 0;
      const hostObserver = new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (node instanceof Element && (node.hasAttribute('data-nsp-bundle-lifetime') || node.id === STYLE_ID
            || node.hasAttribute('data-nsp-bundle-dropdown-enhancer'))) hostOwnedAdditions++;
        }
      });
      hostObserver.observe(document, { childList: true, subtree: true });
      try {
        if (change === 'late-load') target.frame.dispatchEvent(new Event('load'));
        if (change === 'route-aba') {
          history.replaceState(null, '', '?retired=1'); history.replaceState(null, '', PAGE);
          expect(location.href).toBe(PAGE);
        }
        if (change === 'body-aba') { target.body.remove(); target.root.append(target.body); }
        if (change === 'caller-dispose') await context.scope!.dispose();
        if (change === 'frame-remove') target.frame.remove();
        await turn();
        expect(lifetime.current()).toBe(false);
        deferred.resolve({ ok: true, json } as unknown as Response);
        await pending; await turn();
        expect(json).not.toHaveBeenCalled(); expect(fetchIO).toHaveBeenCalledTimes(1);
        expect(target.storage.getItem(STORAGE_KEY_CACHE)).toBeNull();
        expect(target.select.getAttribute('data-nsp-bundle-dropdown-enhancer')).toBeNull();
        expect(marker.isConnected).toBe(false); expect(style.isConnected).toBe(false);
        expect(hostOwnedAdditions).toBe(0);
        expect(document.querySelector('[data-nsp-bundle-lifetime]')).toBeNull();
        expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
        if (change === 'frame-remove') {
          expect(target.frame.isConnected).toBe(false);
          // A removed happy-dom document has no retained-options contract.
          // Only retained owned nodes, host observations and IO were read above.
        } else {
          expect(target.frame.contentDocument).toBe(target.doc);
          expect(target.win.document).toBe(target.doc);
          expect(target.doc.body).toBe(target.body);
          expect(target.labels()).toEqual(unsorted);
        }
      } finally { hostObserver.disconnect(); }
    });
});
