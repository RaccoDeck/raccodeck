// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeatureInitializationLifetime } from '../src/core/netsuite/feature-initialization-lifetime';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import theme from '../src/modules/color-theme/module.entry';
import { cleanup, startBundleDropdownEnhancer, STYLE_ID } from '../src/modules/bundle-dropdown-enhancer/module.entry';
const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { getURL: (p: string) => `chrome-extension://fixture/${p}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } } } }));
const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const scopes: LifecycleScope[] = [];
function context() { const scope = new LifecycleScope(); scopes.push(scope); return { url: PAGE, scope, uiAdapter: resolveNetSuiteUiAdapter(document), settings: { themeMode: 'dark', themePalette: 'graphite' } }; }
beforeEach(() => { (window as any).happyDOM.setURL(PAGE); document.documentElement.innerHTML = '<head></head><body class="uir-classic"><div id="div__header"></div></body>'; localStorage.clear(); io.get.mockReset().mockResolvedValue({}); io.send.mockReset().mockRejectedValue(new Error('No native receiver')); });
afterEach(async () => { await theme.onDisable?.({ url: PAGE }); await cleanup(); for (const scope of scopes.splice(0)) await scope.dispose(); });
describe('abandoned initialization IO', () => {
  it('retires unresolved waits immediately and consumes abandoned rejection', async () => {
    const ctx = context(); const owner = new FeatureInitializationLifetime(ctx);
    let reject!: (error: Error) => void; const io = new Promise<string>((_, fail) => { reject = fail; });
    const pending = owner.wait(io); const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    owner.retire(); await rejection; reject(new Error('Late failure')); await Promise.resolve(); expect(owner.current()).toBe(false);
  });
  it.each(['onEnable', 'onPageLoad'] as const)('finishes theme %s without resolving storage and preserves successor', async hook => {
    let reject!: (e: Error) => void; io.get.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    const old = context(); const pending = theme[hook]!(old); await old.scope.dispose(); await pending;
    const fresh = context(); await theme[hook]!(fresh); const style = document.getElementById('nsp-color-theme-style'); expect(style).not.toBeNull();
    reject(new Error('Abandoned library read')); await Promise.resolve(); expect(document.getElementById('nsp-color-theme-style')).toBe(style);
  });
  it.each(['onEnable', 'onPageLoad'] as const)('retires pending theme %s on physical body ABA and preserves its fresh owner', async hook => {
    let reject!: (e: Error) => void; io.get.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    const old = context(); const pending = theme[hook]!(old);
    const body = document.body; body.remove(); document.documentElement.append(body);
    await pending; expect(old.scope.signal.aborted).toBe(false);
    const fresh = context(); await theme[hook]!(fresh);
    const style = document.getElementById('nsp-color-theme-style'); expect(style).not.toBeNull();
    reject(new Error('Late abandoned library rejection')); await Promise.resolve(); await Promise.resolve();
    expect(document.getElementById('nsp-color-theme-style')).toBe(style);
    await old.scope.dispose(); expect(document.getElementById('nsp-color-theme-style')).toBe(style);
  });
  it('finishes a dropdown fetch that ignores abort, with no late body parsing/cache/fallback', async () => {
    let resolve!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
    const ctx = context(); const pending = startBundleDropdownEnhancer(ctx, fetcher as typeof fetch);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1)); await ctx.scope.dispose(); await pending;
    expect(document.getElementById(STYLE_ID)).toBeNull(); const json = vi.fn(async () => ({ result: [] }));
    resolve({ ok: true, json } as unknown as Response); await Promise.resolve(); await Promise.resolve();
    expect(json).not.toHaveBeenCalled(); expect(fetcher).toHaveBeenCalledTimes(1); expect(localStorage.length).toBe(0);
  });
  it('retires a pending dropdown fetch on physical root ABA without late parsing or fallback', async () => {
    let resolve!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(done => { resolve = done; }));
    const ctx = context(); const pending = startBundleDropdownEnhancer(ctx, fetcher as typeof fetch);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const root = document.documentElement; root.remove(); document.append(root); await pending;
    expect(ctx.scope.signal.aborted).toBe(false); expect(document.getElementById(STYLE_ID)).toBeNull();
    const json = vi.fn(async () => ({ result: [] })); resolve({ ok: true, json } as unknown as Response);
    await Promise.resolve(); await Promise.resolve();
    expect(json).not.toHaveBeenCalled(); expect(fetcher).toHaveBeenCalledTimes(1); expect(localStorage.length).toBe(0);
  });
});
