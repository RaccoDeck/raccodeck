// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import theme from '../src/modules/color-theme/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const io = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { getURL: (path: string) => `chrome-extension://cleanup-fixture/${path}`, sendMessage: io.send },
  storage: { local: { get: io.get }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
} }));
const scopes: LifecycleScope[] = [];
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const artifacts = () => ({ style: !!document.getElementById('nsp-color-theme-style'),
  active: !!document.documentElement.dataset.nspColorTheme,
  header: !!document.querySelector('[data-nsp-color-theme-switcher="1"]') });

beforeEach(() => {
  (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl');
  document.documentElement.innerHTML = '<head></head><body class="uir-classic"><div id="div__header"></div></body>';
  document.documentElement.className = ''; localStorage.clear();
  io.get.mockReset().mockImplementation(key => Promise.resolve(key === 'colorThemeLibrary'
    ? { colorThemeLibrary: { customThemes: [] } } : {}));
  io.send.mockReset().mockRejectedValue(new Error('Native operations declined in this fixture'));
});
afterEach(async () => {
  vi.restoreAllMocks();
  try { await theme.onDisable!({ url: location.href }); } catch {}
  for (const scope of scopes.splice(0)) await scope.dispose();
});

describe('terminal theme callbacks and independent owned cleanup', () => {
  for (const hook of ['onEnable', 'onPageLoad'] as const)
    for (const path of ['disable', 'scope'] as const)
      for (const fault of ['none', 'frame', 'observer', 'timer'] as const)
        it(`${hook}/${path}/${fault}: old faulting resources cannot affect a successor`, async () => {
          const scope = new LifecycleScope(); scopes.push(scope);
          const ctx = { url: location.href, scope, uiAdapter: resolveNetSuiteUiAdapter(document),
            settings: { themeMode: 'dark', themePalette: 'graphite' } };
          const frame = document.createElement('iframe'); document.body.append(frame);
          frame.contentDocument!.body.innerHTML = '<form class="uir-classic"></form>';
          const added: any[] = [], removed: any[] = [], observers: any[] = [], disconnected: any[] = [];
          const scheduled: any[] = [], cleared: any[] = [];
          const docAdd = document.addEventListener.bind(document), docRemove = document.removeEventListener.bind(document);
          vi.spyOn(document, 'addEventListener').mockImplementation((name, callback, options) => {
            added.push({ name, callback, options }); docAdd(name, callback, options);
          });
          const observe = window.MutationObserver.prototype.observe;
          const disconnect = window.MutationObserver.prototype.disconnect;
          vi.spyOn(window.MutationObserver.prototype, 'observe').mockImplementation(function(this: MutationObserver, target, options) {
            if (target === document.head) observers.push(this);
            return observe.call(this, target, options);
          });
          await theme[hook]!(ctx);
          expect(artifacts()).toEqual({ style: true, active: true, header: true });
          const load = added.find(item => item.name === 'load' && item.options === true && item.callback.name === 'onFrameLoad');
          expect(load).toBeTruthy();
          const foreign = document.createElement('style'); foreign.id = 'foreign-feature-style'; document.head.append(foreign);
          const foreignListener = vi.fn(); docAdd('load', foreignListener, true);
          const set: (...args: any[]) => any = window.setTimeout.bind(window);
          const clear = window.clearTimeout.bind(window);
          vi.spyOn(window, 'setTimeout').mockImplementation((callback, delay, ...args) => {
            const id = set(callback, delay, ...args);
            if (delay === 40) scheduled.push({ id, callback });
            return id;
          });
          document.getElementById('nsp-color-theme-style')!.remove(); await pause(0);
          expect(scheduled.length).toBeGreaterThan(0);
          let faultAttempts = 0;
          vi.spyOn(document, 'removeEventListener').mockImplementation((name, callback, options) => {
            if (fault === 'frame' && name === 'load' && callback === load.callback && options === true) {
              faultAttempts++; throw new DOMException('Owned load removal inaccessible', 'SecurityError');
            }
            docRemove(name, callback, options); removed.push({ name, callback });
          });
          vi.spyOn(window.MutationObserver.prototype, 'disconnect').mockImplementation(function(this: MutationObserver) {
            disconnected.push(this);
            if (fault === 'observer' && observers.includes(this)) {
              faultAttempts++; throw new DOMException('Owned observer removal inaccessible', 'SecurityError');
            }
            disconnect.call(this);
          });
          vi.spyOn(window, 'clearTimeout').mockImplementation(id => {
            cleared.push(id);
            if (fault === 'timer' && scheduled.some(item => item.id === id)) {
              faultAttempts++; throw new DOMException('Owned timer removal inaccessible', 'SecurityError');
            }
            clear(id);
          });
          let error: unknown;
          try { if (path === 'disable') await theme.onDisable!(ctx); else await scope.dispose(); } catch (e) { error = e; }
          await pause(65);
          expect(artifacts()).toEqual({ style: false, active: false, header: false });
          expect(frame.contentDocument!.getElementById('nsp-color-theme-style')).toBeNull();
          expect(scheduled.every(item => cleared.includes(item.id))).toBe(true);
          expect(observers.every(item => disconnected.includes(item))).toBe(true);
          expect(removed.some(item => item.name === 'pointerdown' && item.callback.name === 'onPointerDown')).toBe(true);
          expect(removed.some(item => item.name === 'keydown' && item.callback.name === 'onKeyDown')).toBe(true);
          frame.dispatchEvent(new Event('load'));
          load.callback({ target: frame });
          scheduled.forEach(item => item.callback());
          expect(artifacts()).toEqual({ style: false, active: false, header: false });
          if (fault === 'none') expect(error).toBeUndefined();
          else {
            expect(faultAttempts).toBeGreaterThan(0);
            if (path === 'disable') expect(error).toBeInstanceOf(DOMException);
          }
          const attemptsBeforeSuccessor = faultAttempts;
          const successorScope = new LifecycleScope(); scopes.push(successorScope);
          const successor = { ...ctx, scope: successorScope, uiAdapter: resolveNetSuiteUiAdapter(document),
            settings: { themeMode: 'light', themePalette: 'graphite' } };
          await theme.onPageLoad!(successor);
          const style = document.getElementById('nsp-color-theme-style');
          const text = style!.textContent;
          const childStyle = frame.contentDocument!.getElementById('nsp-color-theme-style');
          const header = document.querySelector('[data-nsp-color-theme-switcher="1"]');
          // Keep the old native remover fault active; no fixture recovery precedes these assertions.
          load.callback({ target: frame }); scheduled.forEach(item => item.callback());
          frame.dispatchEvent(new Event('load'));
          await scope.dispose(); await theme.onDisable!(ctx); await pause(0);
          expect(document.getElementById('nsp-color-theme-style')).toBe(style);
          expect(style!.textContent).toBe(text);
          expect(frame.contentDocument!.getElementById('nsp-color-theme-style')).toBe(childStyle);
          expect(document.querySelector('[data-nsp-color-theme-switcher="1"]')).toBe(header);
          expect(faultAttempts).toBe(attemptsBeforeSuccessor);
          document.dispatchEvent(new Event('load'));
          expect(foreign.isConnected).toBe(true); expect(foreignListener).toHaveBeenCalled();
          await successorScope.dispose();
          // End-of-test hygiene only, after the unrecovered-old-owner proof.
          docRemove('load', foreignListener, true);
        });
});
