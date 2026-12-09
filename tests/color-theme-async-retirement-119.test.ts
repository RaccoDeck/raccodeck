// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import theme from '../src/modules/color-theme/module.entry';

const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://initialization-fixture/${path}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
} }));
const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const scopes: LifecycleScope[] = [];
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
function artifacts(doc = document) {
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
  io.get.mockReset().mockResolvedValue({});
  // Only transport IO is deferred/rejected; no native receiver is invented.
  io.send.mockReset().mockRejectedValue(new Error('Fixture has no native browser transport'));
});

describe('theme initialization ownership', () => {
  it.each(['onEnable', 'onPageLoad'] as const)('%s explicit disable without an optional caller scope revokes late rejection', async hook => {
    const gate = deferred<any>(); io.get.mockReturnValue(gate.promise);
    const ctx = context(); delete ctx.scope;
    const task = theme[hook]!(ctx); await theme.onDisable!(ctx); gate.reject(new Error('Storage unavailable'));
    await task; expect(artifacts()).toEqual(noTheme);
  });
  it.each(['resolve', 'reject'] as const)('keeps the newer owner after old IO %s and scope cleanup', async result => {
    const old = deferred<any>(), latest = deferred<any>(); io.get.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const oldContext = context(), latestContext = context();
    const first = theme.onEnable!(oldContext), second = theme.onPageLoad!(latestContext);
    latest.resolve({ colorThemeLibrary: { customThemes: [] } }); await second;
    const style = document.getElementById('nsp-color-theme-style'); expect(style).not.toBeNull();
    if (result === 'resolve') old.resolve({ colorThemeLibrary: { customThemes: [] } }); else old.reject(new Error('Late failure'));
    await first; await oldContext.scope!.dispose();
    await theme.onDisable!(oldContext);
    expect(document.getElementById('nsp-color-theme-style')).toBe(style); expect(artifacts().active).toBe(true);
    await latestContext.scope!.dispose(); expect(artifacts()).toEqual(noTheme);
  });
  it('ignores old context disable while honoring a scope-less global disable', async () => {
    const oldContext = context(), latestContext = context(); delete oldContext.scope;
    await theme.onEnable!(oldContext); await theme.onPageLoad!(latestContext);
    const style = document.getElementById('nsp-color-theme-style');
    await theme.onDisable!(oldContext); expect(document.getElementById('nsp-color-theme-style')).toBe(style);
    await theme.onDisable!({ url: location.href }); expect(artifacts()).toEqual(noTheme);
  });
  it('direct disable cleans tracked theme documents when the actual adapter getter becomes inaccessible', async () => {
    const ctx = context(); await theme.onEnable!(ctx); expect(artifacts().active).toBe(true);
    const foreign = document.createElement('style'); foreign.id = 'other-feature'; document.head.append(foreign);
    const getter = vi.spyOn(ctx.uiAdapter!, 'contentDocument', 'get').mockImplementation(() => { throw new DOMException('Protected', 'SecurityError'); });
    try { await theme.onDisable!(ctx); expect(artifacts()).toEqual(noTheme); expect(foreign.isConnected).toBe(true); }
    finally { getter.mockRestore(); }
  });
  it.each(['route-aba', 'body-aba', 'root-aba', 'frame-src-aba', 'frame-load', 'property-error'] as const)(
    'adds zero transient styles/switchers after %s while pending', async retirement => {
      let frame: HTMLIFrameElement | undefined;
      if (retirement.startsWith('frame')) {
        document.body.dataset.pageTheme = 'next'; (window as any).happyDOM.setURL('https://12345.app.netsuite.com/next/sales-order/1');
        frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
        frame.contentDocument!.body.innerHTML = '<form class="uir-classic"></form>';
      }
      const gate = deferred<any>(); io.get.mockReturnValue(gate.promise); const task = theme.onEnable!(context());
      let additions = 0; const observer = new MutationObserver(records => { for (const r of records) for (const node of r.addedNodes) {
        if (node instanceof Element && (node.id === 'nsp-color-theme-style' || node.hasAttribute('data-nsp-color-theme-switcher'))) additions++;
      } }); observer.observe(document, { childList: true, subtree: true });
      const descriptor = Object.getOwnPropertyDescriptor(document, 'location');
      if (retirement === 'route-aba') { history.replaceState(null, '', '?retired=1'); history.replaceState(null, '', location.origin + '/app/common/scripting/scriptlist.nl'); }
      if (retirement === 'body-aba' || retirement === 'root-aba') { const node = retirement === 'body-aba' ? document.body : document.documentElement; const parent = node.parentNode!; parent.removeChild(node); parent.appendChild(node); }
      if (retirement === 'frame-src-aba') { frame!.setAttribute('src', '/app/other'); frame!.removeAttribute('src'); }
      if (retirement === 'frame-load') frame!.dispatchEvent(new Event('load'));
      if (retirement === 'property-error') Object.defineProperty(document, 'location', { configurable: true, get() { throw new DOMException('Protected', 'SecurityError'); } });
      try { await turn(); gate.resolve({ colorThemeLibrary: { customThemes: [] } }); await task; await turn(); expect(additions).toBe(0); expect(artifacts()).toEqual(noTheme); }
      finally { observer.disconnect(); if (retirement === 'property-error') { if (descriptor) Object.defineProperty(document, 'location', descriptor); else Reflect.deleteProperty(document, 'location'); } }
    });
  it('retires mounted resources on an observed route and preserves foreign modules', async () => {
    const ctx = context(); await theme.onEnable!(ctx);
    const style = document.createElement('style'); style.id = 'other-feature'; document.head.append(style);
    const host = document.createElement('div'); host.dataset.nspInjected = 'other-feature'; document.body.append(host);
    await turn(); expect(artifacts().active).toBe(true);
    history.replaceState(null, '', '?retired=1'); await turn();
    expect(artifacts()).toEqual(noTheme); expect(style.isConnected).toBe(true); expect(host.isConnected).toBe(true);
  });
});
afterEach(async () => {
  await theme.onDisable?.({ url: location.href });
  for (const scope of scopes.splice(0)) await scope.dispose();
});
describe('actual theme entry awaiting actual library storage IO', () => {
  it.each(['onEnable', 'onPageLoad'] as const)('%s baseline awaits and then mounts', async hook => {
    const gate = deferred<any>(); io.get.mockImplementation(key => key === 'colorThemeLibrary' ? gate.promise : Promise.resolve({}));
    const task = theme[hook]!(context());
    expect(io.get).toHaveBeenCalledWith('colorThemeLibrary');
    expect(artifacts()).toEqual(noTheme);
    gate.resolve({ colorThemeLibrary: { customThemes: [] } }); await task;
    expect(artifacts().active).toBe(true);
  });
  it.each((['onEnable', 'onPageLoad'] as const).flatMap(hook =>
    ['scope-dispose', 'onDisable', 'route', 'body', 'adapter-document'].map(retirement => ({ hook, retirement }))))(
    '$hook cannot mount after $retirement during IO', async ({ hook, retirement }) => {
      if (retirement === 'adapter-document') {
        (window as any).happyDOM.setURL('https://12345.app.netsuite.com/next/sales-order/123');
        document.body.dataset.pageTheme = 'next';
        document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
        document.querySelector('iframe')!.contentDocument!.body.innerHTML = '<form class="uir-classic"><input id="entity"></form>';
      }
      const gate = deferred<any>(); io.get.mockImplementation(key => key === 'colorThemeLibrary' ? gate.promise : Promise.resolve({}));
      const ctx = context(), originalDoc = ctx.uiAdapter!.contentDocument;
      const task = theme[hook]!(ctx);
      expect(io.get).toHaveBeenCalledWith('colorThemeLibrary');
      expect(artifacts()).toEqual(noTheme);
      if (retirement === 'scope-dispose') await ctx.scope!.dispose();
      if (retirement === 'onDisable') await theme.onDisable!(ctx);
      if (retirement === 'route') history.replaceState(null, '', '/app/common/scripting/scriptlist.nl?retired=1');
      if (retirement === 'body') { const body = document.createElement('body'); body.innerHTML = '<div id="div__header"></div>'; document.body.replaceWith(body); }
      if (retirement === 'adapter-document') {
        const frame = document.createElement('iframe'); frame.id = 'classicIframe';
        document.querySelector('iframe')!.replaceWith(frame);
        frame.contentDocument!.body.innerHTML = '<form class="uir-classic"><input id="entity"></form>';
        expect(ctx.uiAdapter!.contentDocument).not.toBe(originalDoc);
      }
      gate.resolve({ colorThemeLibrary: { customThemes: [] } }); await task; await turn();
      expect(artifacts()).toEqual(noTheme);
      expect(artifacts(originalDoc)).toEqual(noTheme);
    });
});
