// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import type { ContentScriptHealthRequest } from '../src/core/browser/content-script-reinjection';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';

const io = vi.hoisted(() => ({
  toggles: { 'command-palette': true, 'color-theme': false } as Record<string, boolean>,
  settings: {} as Record<string, Record<string, boolean>>,
  themeWait: undefined as Promise<void> | undefined,
  shortcutWait: undefined as Promise<void> | undefined,
  preferenceFailure: undefined as 'io' | 'malformed' | undefined,
  missingPreferences: false,
  messages: new Set<(message: unknown, sender: { id: string }) => unknown>(),
  storage: new Set<(changes: Record<string, unknown>, area: string) => void>(),
  watchers: [] as Array<{ callback: (url: string, details: { documentChanged: boolean }) => void; stop: ReturnType<typeof vi.fn> }>,
  page: vi.fn(), suspend: vi.fn(), resume: vi.fn(), launch: vi.fn(), toggle: vi.fn(), invalidation: vi.fn(), disable: vi.fn(),
  themeResolve: vi.fn(), unicodeStop: vi.fn(),
}));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { id: 'runtime117', sendMessage: vi.fn(async () => undefined), onMessage: {
    addListener: (listener: (message: unknown, sender: { id: string }) => unknown) => io.messages.add(listener),
    removeListener: (listener: (message: unknown, sender: { id: string }) => unknown) => io.messages.delete(listener),
  } },
  storage: { local: { get: async (keys: string | string[]) => {
    const state = io.missingPreferences ? {} : { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: io.preferenceFailure === 'malformed' ? [] : { ...io.toggles }, featureSettings: structuredClone(io.settings) };
    if (Array.isArray(keys) && keys.includes('featureToggles')) await io.shortcutWait; else await io.themeWait;
    if (io.preferenceFailure === 'io') throw Error('fixture storage unavailable');
    return state;
  } },
    onChanged: { addListener: (listener: (changes: Record<string, unknown>, area: string) => void) => io.storage.add(listener),
      removeListener: (listener: (changes: Record<string, unknown>, area: string) => void) => io.storage.delete(listener) } },
} }));
vi.mock('../src/core/content-orchestrator', () => ({
  handlePageLoad: io.page, handleFeatureTogglesChanged: io.toggle, launchFeature: io.launch,
  disableActiveContentFeatures: io.disable, disposeActiveContentFeaturesForInvalidation: io.invalidation,
  suspendContentFeaturesForPageHide: io.suspend, resumeContentFeaturesAfterPageShow: io.resume,
}));
vi.mock('../src/core/storage/feature-toggles', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/core/storage/feature-toggles')>()),
  getFeatureSettings: async () => { const state = io.preferenceFailure || io.missingPreferences ? {} : structuredClone(io.settings); await io.shortcutWait; return state; },
  getFeatureToggles: async () => { const state = io.preferenceFailure || io.missingPreferences ? {} : { ...io.toggles }; await io.shortcutWait; return state; },
}));
vi.mock('../src/core/navigation/location-change-watcher', () => ({ watchLocationChanges: (callback: (url: string, details: { documentChanged: boolean }) => void) => {
  const stop = vi.fn(); io.watchers.push({ callback, stop }); return stop;
} }));
vi.mock('../src/core/icons/native-icon-catalog', () => ({ discoverAndCacheNativeIcons: vi.fn(), preloadNativeIconCatalog: vi.fn() }));
vi.mock('../src/core/icons/unicode-icon-normalizer', () => ({ observeRaccoDeckUnicodeIcons: () => io.unicodeStop }));
vi.mock('../src/ui/i18n', () => ({ initializeLocale: async () => undefined, t: (key: string, fallback?: string) => fallback ?? key }));
vi.mock('../src/modules/color-theme/early-theme', () => ({
  COLOR_THEME_EARLY_CLASS: 'early117', COLOR_THEME_EARLY_STYLE_ID: 'early-style117',
  isColorThemeIncompatiblePage: () => false, resolveColorThemeForSettings: io.themeResolve,
  getEarlyColorThemeStyleText: () => '/* fixture theme */',
}));

// WXT context and browser IO are lifecycle seams. No native/main-world receiver,
// draft storage or operation API is invented by this runtime test.
function context() {
  let invalid = false; const listeners: Array<() => void> = [], callbacks: Array<() => void> = [], timers: number[] = [];
  const ctx = { get isInvalid() { return invalid; },
    addEventListener(target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions) {
      target.addEventListener(type, listener, options); listeners.push(() => target.removeEventListener(type, listener, options));
    },
    setTimeout(callback: () => void, delay: number) { const id = window.setTimeout(callback, delay); timers.push(id); return id; },
    onInvalidated(callback: () => void) { callbacks.push(callback); },
  } as unknown as ContentScriptContext;
  return { ctx, invalidate() { invalid = true; callbacks.forEach(callback => callback()); listeners.forEach(remove => remove()); timers.forEach(id => window.clearTimeout(id)); } };
}
function pageEvent(type: string, persisted = true) { const event = new Event(type); Object.defineProperty(event, 'persisted', { value: persisted }); window.dispatchEvent(event); }
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
let owner: ReturnType<typeof context>;
async function start() { const { runContentRuntime } = await import('../src/content-runtime'); owner = context(); await runContentRuntime(owner.ctx); document.dispatchEvent(new Event('DOMContentLoaded')); await vi.waitFor(() => expect(io.watchers).toHaveLength(1)); }
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); io.messages.clear(); io.storage.clear(); io.watchers = [];
  io.themeWait = undefined; io.shortcutWait = undefined; io.toggles = { 'command-palette': true, 'color-theme': false }; io.settings = {};
  io.preferenceFailure = undefined; io.missingPreferences = false;
  for (const mock of [io.page, io.resume, io.launch, io.toggle, io.invalidation, io.disable]) mock.mockResolvedValue(undefined);
  io.launch.mockResolvedValue({ ok: true }); io.themeResolve.mockReturnValue({});
  document.body.innerHTML = '<div class="uir-page-title">Runtime fixture</div>'; document.body.dataset.pageTheme = 'classic';
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://123.app.netsuite.com/app/common/search/search.nl?id=1');
});
afterEach(() => { owner?.invalidate(); document.getElementById('early-style117')?.remove(); document.documentElement.classList.remove('early117'); vi.restoreAllMocks(); });

describe('runtime cached-page lifecycle117', () => {
  it.each(['io', 'malformed'] as const)('does not start or launch with %s preferences and recovers only from a fresh valid read130', async failure => {
    io.preferenceFailure = failure;
    const { runContentRuntime } = await import('../src/content-runtime'); owner = context(); await runContentRuntime(owner.ctx);
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(io.page).not.toHaveBeenCalled(); expect(io.watchers).toHaveLength(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
    expect(io.launch).not.toHaveBeenCalled();
    io.preferenceFailure = undefined; io.toggles['command-palette'] = false;
    for (const listener of io.storage) listener({ featureToggles: { newValue: io.toggles } }, 'local');
    await vi.waitFor(() => expect(io.watchers).toHaveLength(1));
    expect(io.page).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
    expect(io.launch).not.toHaveBeenCalled();
  });

  it('accepts absent preference keys from a successful plain snapshot130', async () => {
    io.missingPreferences = true; await start(); expect(io.page).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true })); expect(io.launch).not.toHaveBeenCalled();
  });

  it('retires active authority when a fresh shortcut preference read fails130', async () => {
    await start(); io.preferenceFailure = 'io';
    for (const listener of io.storage) listener({ featureSettings: { newValue: {} } }, 'local');
    await vi.waitFor(() => expect(io.disable).toHaveBeenCalled());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true })); expect(io.launch).not.toHaveBeenCalled();
  });

  it('denies a cached return with unreadable preferences and restarts once after recovery130', async () => {
    await start(); pageEvent('pagehide'); io.preferenceFailure = 'io'; pageEvent('pageshow');
    await vi.waitFor(() => expect(io.disable).toHaveBeenCalled());
    expect(io.resume).not.toHaveBeenCalled(); expect(io.watchers).toHaveLength(1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true })); expect(io.launch).not.toHaveBeenCalled();
    io.preferenceFailure = undefined;
    for (const listener of io.storage) listener({ featureSettings: { newValue: {} } }, 'local');
    await vi.waitFor(() => expect(io.watchers).toHaveLength(2)); expect(io.resume).toHaveBeenCalledTimes(1);
    for (const listener of io.storage) listener({ featureSettings: { newValue: {} } }, 'local');
    await vi.waitFor(() => expect(io.toggle).toHaveBeenCalledTimes(1)); expect(io.watchers).toHaveLength(2);
  });
  it('ignores initial pageshow, retires immediately on every departure and restarts exactly one route watcher per persisted return', async () => {
    await start(); expect(io.page).toHaveBeenCalledTimes(1); pageEvent('pageshow', false); expect(io.watchers).toHaveLength(1);
    for (let cycle = 0; cycle < 3; cycle++) {
      pageEvent('pagehide'); expect(io.suspend).toHaveBeenCalledTimes(cycle + 1); expect(io.watchers[cycle].stop).toHaveBeenCalledTimes(1);
      pageEvent('pageshow'); pageEvent('pageshow');
      await vi.waitFor(() => expect(io.watchers).toHaveLength(cycle + 2));
      expect(io.resume).toHaveBeenCalledTimes(cycle + 1);
    }
    const last = io.watchers.at(-1)!; window.history.pushState({}, '', '?id=returned-route'); last.callback(location.href, { documentChanged: false });
    expect(io.page).toHaveBeenLastCalledWith(location.href, { isTopFrame: true });
  });

  it('does not reconcile or launch from storage, shortcut or runtime messages while cached and refreshes missed shortcut OFF on return', async () => {
    await start(); pageEvent('pagehide');
    io.toggles['command-palette'] = false;
    for (const listener of io.storage) listener({ featureToggles: { oldValue: {}, newValue: { 'command-palette': true } } }, 'local');
    const request = { type: 'nsp:feature-action', featureId: 'command-palette', expectedUrl: location.href,
      requestId: 'cached-request117', expiresAt: Date.now() + 10_000, activateIfDisabled: false, source: 'popup', version: 2 };
    const { isFeatureActionRequest } = await import('../src/core/messaging/feature-actions'); expect(isFeatureActionRequest(request)).toBe(true);
    for (const listener of io.messages) await listener(request, { id: 'runtime117' });
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
    expect(io.launch).not.toHaveBeenCalled(); expect(io.toggle).not.toHaveBeenCalled();
    pageEvent('pageshow'); await vi.waitFor(() => expect(io.watchers).toHaveLength(2));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true })); expect(io.launch).not.toHaveBeenCalled();
  });

  it.each(['theme', 'shortcut'] as const)('rejects the old %s bootstrap continuation after departure and uses a fresh return generation', async phase => {
    const wait = deferred(); if (phase === 'theme') { io.themeWait = wait.promise; io.toggles['color-theme'] = true; } else io.shortcutWait = wait.promise;
    const { runContentRuntime } = await import('../src/content-runtime'); owner = context(); const startup = runContentRuntime(owner.ctx);
    // Allow bootstrap to enter its actual awaited IO phase.
    await Promise.resolve(); await Promise.resolve(); pageEvent('pagehide');
    expect(io.suspend).toHaveBeenCalledTimes(1);
    io.themeWait = undefined; io.shortcutWait = undefined; io.toggles['color-theme'] = false; io.toggles['command-palette'] = false;
    pageEvent('pageshow'); wait.resolve(); await startup; document.dispatchEvent(new Event('DOMContentLoaded'));
    await vi.waitFor(() => expect(io.watchers).toHaveLength(1));
    expect(document.getElementById('early-style117')).toBeNull(); expect(io.themeResolve).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true })); expect(io.launch).not.toHaveBeenCalled();
  });

  it('keeps temporary bypass and terminal invalidation through persisted pageshow', async () => {
    await start();
    const { createTemporaryPageBypassRequest } = await import('../src/core/messaging/page-bypass');
    const request = createTemporaryPageBypassRequest(location.href, 'pause');
    for (const listener of io.messages) await listener(request, { id: 'runtime117' });
    const pages = io.page.mock.calls.length; pageEvent('pagehide'); pageEvent('pageshow');
    await vi.waitFor(() => expect(io.watchers).toHaveLength(2)); expect(io.page).toHaveBeenCalledTimes(pages);
    expect(io.resume).toHaveBeenLastCalledWith(location.href, { isTopFrame: true }, { reconcile: false });
    const unpause = createTemporaryPageBypassRequest(location.href, 'resume');
    for (const listener of io.messages) await listener(unpause, { id: 'runtime117' });
    expect(io.page).toHaveBeenCalledTimes(pages + 1);
    owner.invalidate(); pageEvent('pageshow'); expect(io.watchers).toHaveLength(2);
  });

  it('prevents a stale shortcut snapshot from overriding preferences changed during resume bootstrap', async () => {
    await start(); const wait = deferred(); pageEvent('pagehide'); io.shortcutWait = wait.promise; pageEvent('pageshow');
    await Promise.resolve(); await Promise.resolve();
    io.shortcutWait = undefined; io.toggles['command-palette'] = false;
    for (const listener of io.storage) listener({ featureToggles: { oldValue: { 'command-palette': true }, newValue: { 'command-palette': false } } }, 'local');
    await vi.waitFor(() => expect(io.watchers).toHaveLength(2)); wait.resolve(); await Promise.resolve(); await Promise.resolve();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
    expect(io.launch).not.toHaveBeenCalled(); expect(io.resume).toHaveBeenCalledTimes(1);
  });

  it('prevents bootstrap storage from applying after terminal invalidation', async () => {
    const wait = deferred(); io.themeWait = wait.promise; io.toggles['color-theme'] = true;
    const { runContentRuntime } = await import('../src/content-runtime'); owner = context(); const startup = runContentRuntime(owner.ctx);
    await Promise.resolve(); owner.invalidate(); wait.resolve(); await startup;
    expect(document.getElementById('early-style117')).toBeNull(); expect(io.themeResolve).not.toHaveBeenCalled(); expect(io.watchers).toHaveLength(0);
  });

  it('keeps health and unknown messages separate from typed nonexecuting action rejections during bootstrap and suspension', async () => {
    const wait = deferred(); io.themeWait = wait.promise;
    const { runContentRuntime } = await import('../src/content-runtime'); owner = context(); const startup = runContentRuntime(owner.ctx);
    const health = await import('../src/core/browser/content-script-reinjection');
    const actions = await import('../src/core/messaging/feature-actions');
    const bypass = await import('../src/core/messaging/page-bypass');
    const sessions = await import('../src/core/messaging/session-browser-actions');
    const healthRequest: ContentScriptHealthRequest = { expectedUrl: location.href, type: health.CONTENT_SCRIPT_HEALTH_MESSAGE, version: health.CONTENT_SCRIPT_HEALTH_VERSION };
    expect(health.isContentScriptHealthRequest(healthRequest)).toBe(true);
    const actionRequest = { type: actions.FEATURE_ACTION_MESSAGE, version: actions.FEATURE_ACTION_MESSAGE_VERSION,
      featureId: 'command-palette', expectedUrl: location.href, requestId: 'bootstrap-request117', expiresAt: Date.now() + 10_000, source: 'popup' };
    expect(actions.isFeatureActionRequest(actionRequest)).toBe(true);
    const bypassRequest = bypass.createTemporaryPageBypassRequest(location.href, 'resume');
    const challenge = { correlationId: 'nsp_session_cached117', documentNonce: sessions.getSessionBrowserDocumentNonce(),
      expectedPageUrl: location.href, schemaVersion: sessions.SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION,
      source: sessions.SESSION_BROWSER_ACTION_SOURCE, type: sessions.SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE };
    expect(sessions.isSessionBrowserSourceChallengeRequest(challenge)).toBe(true);
    const responses = async (request: unknown) => (await Promise.all(Array.from(io.messages, listener => listener(request, { id: 'runtime117' })))).filter(response => response !== undefined);
    try {
      for (const phase of ['bootstrap', 'suspended']) {
        if (phase === 'suspended') pageEvent('pagehide');
        expect(await responses(healthRequest)).toEqual([health.buildContentScriptHealthResponse(healthRequest, location.href, true)]);
        expect(await responses({ type: 'unhandled-runtime117' })).toEqual([]);
        const rejected = (await responses(actionRequest))[0];
        expect(actions.isFeatureActionResponse(rejected, actionRequest.requestId)).toBe(true); expect(rejected).toMatchObject({ ok: false });
        const paused = (await responses(bypassRequest))[0];
        expect(bypass.isTemporaryPageBypassResponse(paused, bypassRequest)).toBe(true); expect(paused).toMatchObject({ ok: false });
        const refusedChallenge = (await responses(challenge))[0];
        expect(sessions.isSessionBrowserSourceChallengeResponse(refusedChallenge)).toBe(true); expect(refusedChallenge).toMatchObject({ ok: false, correlationId: challenge.correlationId });
        expect(io.launch).not.toHaveBeenCalled(); expect(io.page).not.toHaveBeenCalled(); expect(io.disable).not.toHaveBeenCalled();
      }
    } finally { wait.resolve(); await startup; }
    io.themeWait = undefined; pageEvent('pageshow'); document.dispatchEvent(new Event('DOMContentLoaded'));
    await vi.waitFor(() => expect(io.watchers).toHaveLength(1));
    const replay = (await responses(actionRequest))[0];
    expect(actions.isFeatureActionResponse(replay, actionRequest.requestId)).toBe(true); expect(replay).toMatchObject({ ok: false });
    expect(io.launch).not.toHaveBeenCalled();
  });

  it('retains a consumed accepted iframe shortcut relay through cached return and accepts a fresh request118', async () => {
    const topUrl = 'https://123.app.netsuite.com/next/app/common/search/search.nl?id=1';
    const childUrl = 'https://123.app.netsuite.com/app/common/search/search.nl?id=1&classicIframe=T&noNextRedirect=T';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(topUrl);
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = childUrl; document.body.append(frame);
    frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Accepted child</div>';
    await start();
    const relay = await import('../src/core/messaging/command-center-shortcut-relay');
    const request = relay.createCommandCenterShortcutRelayRequest(childUrl, topUrl);
    expect(relay.isCommandCenterShortcutRelayRequest(request)).toBe(true);
    expect(relay.isCommandCenterShortcutRelayWindowTarget(request, { currentTopUrl: location.href,
      eventOrigin: new URL(topUrl).origin, frameUrl: frame.src, sourceMatchesFrame: true })).toBe(true);
    const send = (data: typeof request) => window.dispatchEvent(new MessageEvent('message', {
      data, origin: new URL(topUrl).origin, source: frame.contentWindow,
    }));
    send(request); expect(io.launch).toHaveBeenCalledTimes(1);
    pageEvent('pagehide'); send(request); expect(io.launch).toHaveBeenCalledTimes(1);
    pageEvent('pageshow'); await vi.waitFor(() => expect(io.watchers).toHaveLength(2));
    expect(relay.isCommandCenterShortcutRelayRequest(request)).toBe(true);
    send(request); expect(io.launch).toHaveBeenCalledTimes(1);
    const fresh = relay.createCommandCenterShortcutRelayRequest(childUrl, topUrl);
    expect(fresh.correlationId).not.toBe(request.correlationId); send(fresh);
    expect(io.launch).toHaveBeenCalledTimes(2);
  });
});
