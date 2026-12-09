// @vitest-environment happy-dom
import fixture from './fixtures/script-log-controls.html?raw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext } from '../src/core/feature-contract';
import status, { STORAGE_KEY_AUTOSTART } from '../src/modules/status-page-auto-refresh/module.entry';
import shortcut from '../src/modules/script-execution-log-shortcut/module.entry';
import live from '../src/modules/script-log-live-mode/module.entry';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { LifecycleScope } from '../src/platform/contracts';

const entries = { status, shortcut, live };
type Owner = keyof typeof entries;
const ids = { status: 'nsp-status-page-auto-refresh', shortcut: 'nsp-script-execution-log-shortcut', live: 'nsp-script-log-live-mode' };
const owners: Owner[] = ['status', 'shortcut', 'live'];
function context(doc = document): FeatureContext {
  return { url: 'https://fixture.netsuite.com/app/common/scripting/script.nl?id=1670', uiAdapter: { contentDocument: doc } } as FeatureContext;
}

describe('Script Refresh controls coexistence (structural fixture, not browser geometry)', () => {
  beforeEach(() => {
    document.body.innerHTML = fixture;
    localStorage.clear();
    // Existing preference explicitly paused: placement never invokes Refresh.
    localStorage.setItem(STORAGE_KEY_AUTOSTART, 'false');
    vi.useFakeTimers();
  });
  afterEach(async () => {
    for (const entry of Object.values(entries)) await entry.onDisable?.(context());
    resetObserverBus();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  for (let mask = 0; mask < 8; mask++) {
    for (const order of [owners, [...owners].reverse()]) {
      it(`keeps native button tables untouched for combination ${mask} in ${order.join('/')} order`, async () => {
        const bar = document.querySelector('.uir-list-control-bar')!;
        const nativeMarkup = bar.outerHTML;
        const nativeRefresh = document.getElementById('refreshscriptnote')!;
        const nativeParent = nativeRefresh.parentElement;
        const click = vi.spyOn(nativeRefresh, 'click');
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        const enabled = owners.filter((_, index) => (mask & (1 << index)) !== 0);
        for (const owner of order.filter((owner) => enabled.includes(owner))) await entries[owner].onEnable?.(context());
        const hosts = document.querySelectorAll('[data-nsp-script-log-controls]');
        expect(hosts).toHaveLength(enabled.length ? 1 : 0);
        if (enabled.length) {
          const host = hosts[0];
          expect(host.previousElementSibling).toBe(bar);
          expect(host.parentElement).toBe(document.getElementById('scriptnote_main_form'));
          expect([...host.children].map((node) => node.getAttribute('data-nsp-script-log-owner'))).toEqual(enabled);
          for (const owner of enabled) expect(host.querySelector(`#${ids[owner]}`)).not.toBeNull();
          expect((host as HTMLElement).style.flexWrap).toBe('wrap');
        }
        expect(bar.outerHTML).toBe(nativeMarkup);
        expect(nativeRefresh.parentElement).toBe(nativeParent);
        vi.advanceTimersByTime(60_000);
        expect(click).not.toHaveBeenCalled();
        expect(open).not.toHaveBeenCalled();
        for (const owner of enabled) {
          await entries[owner].onDisable?.(context());
          expect(document.getElementById(ids[owner])).toBeNull();
          for (const peer of enabled.slice(enabled.indexOf(owner) + 1)) expect(document.getElementById(ids[peer])).not.toBeNull();
        }
        expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
        expect(bar.outerHTML).toBe(nativeMarkup);
      });
    }
  }

  it('wraps the status and live groups instead of forcing a single line', async () => {
    await status.onEnable?.(context());
    await live.onEnable?.(context());
    for (const id of [ids.status, ids.live]) {
      const group = document.getElementById(id)!;
      expect(group.style.flexWrap).toBe('wrap');
      expect(group.style.whiteSpace).not.toBe('nowrap');
      expect(parseFloat(group.style.minWidth)).toBe(0);
    }
  });

  it('keeps a newer Status lifecycle and peer controls alive after stale scope cleanup', async () => {
    const oldScope = new LifecycleScope();
    const nextScope = new LifecycleScope();
    await status.onEnable?.({ ...context(), scope: oldScope });
    await live.onEnable?.(context());
    await shortcut.onEnable?.(context());
    await status.onPageLoad?.({ ...context(), scope: nextScope });
    const current = document.getElementById(ids.status);
    await oldScope.dispose();
    expect(document.getElementById(ids.status)).toBe(current);
    expect(current?.isConnected).toBe(true);
    expect(document.querySelectorAll('[data-nsp-script-log-owner]')).toHaveLength(3);
    await nextScope.dispose();
    expect(document.getElementById(ids.status)).toBeNull();
    expect(document.querySelectorAll('[data-nsp-script-log-owner]')).toHaveLength(2);
  });

  it('preserves the existing Live countdown and single timer across a verified Refresh replacement', async () => {
    const intervals = vi.spyOn(window, 'setInterval');
    await live.onEnable?.(context());
    const original = document.getElementById('refreshscriptnote')!;
    const originalClick = vi.spyOn(original, 'click').mockImplementation(() => undefined);
    const toggle = document.querySelector<HTMLInputElement>(`#${ids.live} input[type="checkbox"]`)!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    vi.advanceTimersByTime(1000);
    const oldControl = document.getElementById(ids.live)!;
    const before = oldControl.textContent;
    const replacement = original.cloneNode(true) as HTMLElement;
    const replacementClick = vi.spyOn(replacement, 'click').mockImplementation(() => undefined);
    original.replaceWith(replacement);
    await vi.waitFor(() => {
      expect(document.getElementById(ids.live)).not.toBe(oldControl);
      expect(document.querySelector<HTMLInputElement>(`#${ids.live} input[type="checkbox"]`)?.checked).toBe(true);
      expect(document.getElementById(ids.live)?.textContent).toBe(before);
    });
    expect(originalClick).not.toHaveBeenCalled();
    expect(replacementClick).not.toHaveBeenCalled();
    expect(intervals).toHaveBeenCalledTimes(1);
    await live.onDisable?.(context());
    vi.advanceTimersByTime(10_000);
    expect(replacementClick).not.toHaveBeenCalled();
  });

  it('stops an active Live timer when the native Refresh is removed', async () => {
    await live.onEnable?.(context());
    const refresh = document.getElementById('refreshscriptnote')!;
    const click = vi.spyOn(refresh, 'click').mockImplementation(() => undefined);
    const toggle = document.querySelector<HTMLInputElement>(`#${ids.live} input[type="checkbox"]`)!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    refresh.remove();
    await vi.waitFor(() => expect(document.getElementById(ids.live)).toBeNull());
    vi.advanceTimersByTime(10_000);
    expect(click).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['bar', 'form', 'refresh'] as const)('rediscovers replaced native %s using the shared observer bus', async (part) => {
    for (const entry of Object.values(entries)) await entry.onEnable?.(context());
    const oldHost = document.querySelector('[data-nsp-script-log-controls]')!;
    const selector = { bar: '.uir-list-control-bar', form: '#scriptnote_main_form', refresh: '#refreshscriptnote' }[part];
    const old = document.querySelector(selector)!;
    const template = document.createElement('template');
    template.innerHTML = old.outerHTML;
    const replacement = template.content.firstElementChild as HTMLElement;
    replacement.querySelectorAll('[data-nsp-script-log-controls]').forEach((node) => node.remove());
    const replacementRefresh = part === 'refresh' ? replacement : replacement.querySelector('#refreshscriptnote');
    const click = replacementRefresh ? vi.spyOn(replacementRefresh as HTMLElement, 'click') : undefined;
    old.replaceWith(replacement);
    await vi.waitFor(() => {
      const host = document.querySelector('[data-nsp-script-log-controls]');
      expect(host).not.toBe(oldHost);
      expect(host?.querySelectorAll('[data-nsp-script-log-owner]')).toHaveLength(3);
    });
    expect(oldHost.isConnected).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });

  it.each(['duplicate-form', 'duplicate-refresh', 'foreign-refresh', 'hidden-refresh', 'missing-bar'] as const)('refuses %s without falling back to native caps', async (fault) => {
    const form = document.getElementById('scriptnote_main_form')!;
    const refresh = document.getElementById('refreshscriptnote')!;
    if (fault === 'duplicate-form') document.body.append(form.cloneNode(true));
    if (fault === 'duplicate-refresh') refresh.after(refresh.cloneNode(true));
    if (fault === 'foreign-refresh') document.body.append(refresh);
    if (fault === 'hidden-refresh') refresh.style.display = 'none';
    if (fault === 'missing-bar') document.querySelector('.uir-list-control-bar')!.className = '';
    const before = document.body.innerHTML;
    for (const entry of Object.values(entries)) await entry.onEnable?.(context());
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
    for (const id of Object.values(ids)) expect(document.getElementById(id)).toBeNull();
    expect(document.body.innerHTML).toBe(before);
  });

  it('uses only the adapter embedded content document', async () => {
    const frame = document.createElement('iframe');
    document.body.innerHTML = '';
    document.body.append(frame);
    const embedded = frame.contentDocument!;
    embedded.body.innerHTML = fixture;
    frame.contentWindow!.localStorage.setItem(STORAGE_KEY_AUTOSTART, 'false');
    const click = vi.spyOn(embedded.getElementById('refreshscriptnote')!, 'click');
    const open = vi.spyOn(frame.contentWindow!, 'open').mockImplementation(() => null);
    for (const entry of Object.values(entries)) await entry.onEnable?.(context(embedded));
    expect(document.querySelector('[data-nsp-script-log-controls]')).toBeNull();
    expect(embedded.querySelectorAll('[data-nsp-script-log-owner]')).toHaveLength(3);
    for (const entry of Object.values(entries)) await entry.onDisable?.(context(embedded));
    expect(embedded.querySelector('[data-nsp-script-log-controls]')).toBeNull();
    expect(click).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
