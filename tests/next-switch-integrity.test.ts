// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const storage = vi.hoisted(() => ({ values: {} as Record<string, unknown> }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://fixture${path}` },
  storage: { local: {
    get: vi.fn(async () => ({ ...storage.values })),
    set: vi.fn(async (values) => { Object.assign(storage.values, values); }),
  }, session: { get: async () => ({}), set: async () => undefined } },
} }));
import entry, { handleSwitchToNetSuiteNext } from '../src/modules/role-account-switcher/module.entry';
import { roleAccountSwitcherManifest } from '../src/modules/role-account-switcher/module.manifest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { browser } from 'wxt/browser';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';

describe('Next session switch integrity through the actual producer', () => {
  let originalLocation: Location;
  let originalFetch: typeof fetch;
  let scope: LifecycleScope;
  let removeAudit: () => void;
  let assign: ReturnType<typeof vi.fn>;
  const sourceUrl = 'https://demo.app.netsuite.com/app/center/card.nl?sc=-29#home';
  beforeEach(async () => {
    storage.values = { featureToggles: { 'role-account-switcher': true } };
    originalLocation = window.location; originalFetch = window.fetch;
    assign = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: {
      href: sourceUrl, origin: 'https://demo.app.netsuite.com', pathname: '/app/center/card.nl',
      search: '?sc=-29', hash: '#home', assign,
    } });
    document.body.innerHTML = '<button aria-label="Change Role"><span data-nsp-principal>Demo User — Administrator</span></button>';
    scope = new LifecycleScope();
    const executor = new AuditStorageMutationExecutor({
      get: async () => ({ ...storage.values }),
      set: async (values) => { Object.assign(storage.values, values); },
    });
    removeAudit = installLocalAuditStorageMutationExecutor((mutation) => executor.execute(mutation));
    await entry.onEnable?.({ manifest: roleAccountSwitcherManifest, scope, url: sourceUrl, settings: {} });
    localStorage.setItem('ns-ui-query-cache', 'retained');
  });
  afterEach(async () => {
    await entry.onDisable?.({ url: sourceUrl }); scope.dispose(); removeAudit();
    window.fetch = originalFetch;
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    document.body.innerHTML = ''; localStorage.clear(); vi.restoreAllMocks();
  });
  it.each([400, 401, 403, 500])('retains the page and cache after HTTP %s', async (status) => {
    const request = vi.fn(async () => new Response('', { status })); window.fetch = request;
    await handleSwitchToNetSuiteNext();
    expect(request).toHaveBeenCalledOnce(); expect(assign).not.toHaveBeenCalled();
    expect(localStorage.getItem('ns-ui-query-cache')).toBe('retained');
  });
  it('retains the page and cache when transport throws', async () => {
    window.fetch = vi.fn(async () => { throw new TypeError('offline'); });
    await handleSwitchToNetSuiteNext();
    expect(assign).not.toHaveBeenCalled(); expect(localStorage.getItem('ns-ui-query-cache')).toBe('retained');
  });
  it.each(['disable', 'route', 'role', 'body', 'preference'])('does not publish a late response after %s changes', async (change) => {
    let resolve!: (response: Response) => void;
    window.fetch = vi.fn(() => new Promise<Response>((done) => { resolve = done; }));
    const pending = handleSwitchToNetSuiteNext();
    await vi.waitFor(() => expect(window.fetch).toHaveBeenCalledOnce());
    if (change === 'disable') await entry.onDisable?.({ url: sourceUrl });
    if (change === 'route') window.location.href = sourceUrl + '-changed';
    if (change === 'role') document.querySelector('[data-nsp-principal]')!.textContent = 'Demo User — Accountant';
    if (change === 'body') document.body.replaceWith(document.createElement('body'));
    if (change === 'preference') storage.values.featureToggles = { 'role-account-switcher': false };
    resolve(new Response('', { status: 200 })); await pending;
    expect(assign).not.toHaveBeenCalled(); expect(localStorage.getItem('ns-ui-query-cache')).toBe('retained');
  });
  it('sends a single fixed request and records durable session intent before delegation', async () => {
    window.fetch = vi.fn(async () => {
      const entries = Object.values(storage.values).find((value) => Array.isArray(value));
      expect(entries).toEqual(expect.arrayContaining([expect.objectContaining({
        featureId: 'role-account-switcher', riskLevel: 'session', status: 'delegation-authorized',
      })]));
      return new Response('', { status: 200 });
    });
    await Promise.all([handleSwitchToNetSuiteNext(), handleSwitchToNetSuiteNext()]);
    expect(window.fetch).toHaveBeenCalledOnce();
    expect(assign).toHaveBeenCalledWith('/next/app/center/card.nl?sc=-29#home');
    expect(localStorage.getItem('ns-ui-query-cache')).toBeNull();
    expect(roleAccountSwitcherManifest.riskLevel).toBe('session');
    expect(roleAccountSwitcherManifest.netSuiteApis).toContain('rest');
  });
  it('does not issue a request when audit persistence fails', async () => {
    const removeFailure = installLocalAuditStorageMutationExecutor(async () => { throw new Error('unavailable'); });
    window.fetch = vi.fn(async () => new Response('', { status: 200 }));
    try { await handleSwitchToNetSuiteNext(); expect(window.fetch).not.toHaveBeenCalled(); }
    finally { removeFailure(); }
  });
  it('does not issue a request when reading the current preference fails', async () => {
    vi.mocked(browser.storage.local.get).mockRejectedValueOnce(new Error('unavailable'));
    window.fetch = vi.fn(); await handleSwitchToNetSuiteNext(); expect(window.fetch).not.toHaveBeenCalled();
  });
  it.each(['frame', 'parent-url'])('does not navigate a retired embedded document after %s replacement', async (change) => {
    await scope.dispose(); scope = new LifecycleScope();
    const frame = document.createElement('iframe'); document.body.append(frame);
    const child = frame.contentDocument!, childWindow = frame.contentWindow!;
    // happy-dom omits this browser property; the DOM/frame and producer remain real.
    Object.defineProperty(childWindow, 'frameElement', { configurable: true, value: frame });
    expect(childWindow.frameElement).toBe(frame);
    const childAssign = vi.fn();
    Object.defineProperty(childWindow, 'location', { configurable: true, value: {
      href: sourceUrl, origin: 'https://demo.app.netsuite.com', pathname: '/app/center/card.nl',
      search: '?sc=-29', hash: '#home', assign: childAssign,
    } });
    child.body.innerHTML = '<button aria-label="Change Role">Demo User — Administrator</button>';
    let release!: (response: Response) => void;
    childWindow.fetch = vi.fn(() => new Promise<Response>((resolve) => { release = resolve; }));
    await entry.onEnable?.({ manifest: roleAccountSwitcherManifest, scope, url: sourceUrl, settings: {}, uiAdapter: resolveNetSuiteUiAdapter(child) });
    const pending = handleSwitchToNetSuiteNext();
    await vi.waitFor(() => expect(childWindow.fetch).toHaveBeenCalledOnce());
    if (change === 'frame') frame.replaceWith(document.createElement('iframe'));
    else window.location.href = sourceUrl + '-changed';
    release(new Response('', { status: 200 })); await pending;
    expect(childAssign).not.toHaveBeenCalled();
  });
  it('cancels before HTTP when the scope ends during intent persistence', async () => {
    let release!: () => void, waiting = false;
    const executor = new AuditStorageMutationExecutor({ get: async () => storage.values, set: async (values) => { Object.assign(storage.values, values); } });
    const restore = installLocalAuditStorageMutationExecutor(async (mutation) => {
      waiting = true; await new Promise<void>((resolve) => { release = resolve; });
      await executor.execute(mutation);
    });
    window.fetch = vi.fn(); const pending = handleSwitchToNetSuiteNext();
    await vi.waitFor(() => expect(waiting).toBe(true)); await scope.dispose();
    // Completion persistence also uses the real executor without the artificial wait.
    restore(); removeAudit = installLocalAuditStorageMutationExecutor((mutation) => executor.execute(mutation));
    release(); await pending; expect(window.fetch).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled();
  });
  it('bounds an interrupted HTTP request and retains its unknown server outcome', async () => {
    vi.useFakeTimers();
    try {
      let sent = false;
      window.fetch = vi.fn((_input, init) => new Promise<Response>((_resolve, reject) => {
        sent = true; init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
      const pending = handleSwitchToNetSuiteNext();
      for (let index = 0; index < 30 && !sent; index++) await Promise.resolve();
      expect(sent).toBe(true); await vi.advanceTimersByTimeAsync(8_000); await pending;
      expect(assign).not.toHaveBeenCalled(); expect(localStorage.getItem('ns-ui-query-cache')).toBe('retained');
      const entries = Object.values(storage.values).find(Array.isArray) as { status: string }[];
      expect(entries).toEqual(expect.arrayContaining([expect.objectContaining({ status: 'delegated-unobservable' })]));
    } finally { vi.useRealTimers(); }
  });
});
