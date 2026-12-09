// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope, type FeatureContext } from '../src/platform/contracts';
import definition from '../src/modules/next-compact-density/module.definition';
import entry, { installNextCompactDensity, nextDensityCss } from '../src/modules/next-compact-density/module.entry';
import { resolveNextDensityTarget, watchNextDensityTarget } from '../src/core/netsuite/next-density-target';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import fixedHeaders from '../src/modules/fixed-sublist-headers/module.entry';
import { applyNavigationFilter } from '../src/modules/nav-manager/module.entry';
import { applyColorTheme, cleanupColorTheme } from '../src/modules/color-theme/module.entry';

vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '' } } }));
const fixture = readFileSync('tests/fixtures/next-compact-density.html', 'utf8');
const NEXT_URL = 'https://fixture.app.netsuite.com/next/sales-order/123';
const MARKER = 'data-nsp-next-compact-density';
const STYLE = '[data-nsp-native-bridge="next-compact-density"]';
const disposers: Array<() => void | Promise<void>> = [];
function context(): FeatureContext {
  const scope = new LifecycleScope();
  disposers.push(() => scope.dispose());
  return { scope, url: location.href, uiAdapter: resolveNetSuiteUiAdapter(document), frame: { isTopFrame: true } };
}
async function flush() { await new Promise(resolve => setTimeout(resolve, 0)); }
async function mount() { const ctx = context(); await entry.onPageLoad?.(ctx); return ctx; }

describe('native Next compact density', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(NEXT_URL);
    document.documentElement.innerHTML = fixture;
  });
  afterEach(async () => {
    for (const dispose of disposers.splice(0).reverse()) await dispose();
    await fixedHeaders.onDisable?.({ url: location.href });
    cleanupColorTheme();
    resetObserverBus();
    vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
  });

  it('is canonical, lazy, experimental, default-off, and only Next needs UAT', async () => {
    expect(definition.status).toBe('experimental');
    expect(definition.manifest).toMatchObject({ defaultEnabled: false, experimental: true, riskLevel: 'read', uiIsolation: 'native-bridge', nativeImportantBudget: 3,
      uiSupport: { classic: 'not-applicable', redwood: 'not-applicable', next: 'needs-uat' } });
    expect(await definition.loaders.content!()).toBe(entry);
    expect(document.querySelector(STYLE)).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('only marks native main JET forms and rendered data cells, preserving all values and inline styles', async () => {
    const ctx = context();
    const before = document.body.innerHTML;
    const events = vi.fn();
    document.addEventListener('change', events);
    document.addEventListener('input', events);
    disposers.push(() => { document.removeEventListener('change', events); document.removeEventListener('input', events); });
    await entry.onPageLoad?.(ctx);
    expect(document.querySelectorAll(`[${MARKER}]`)).toHaveLength(3);
    expect(document.querySelector('#record-layout')?.hasAttribute(MARKER)).toBe(true);
    expect(document.querySelector('#header-layout')?.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelector('#dialog-layout')?.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelector('#injected-layout')?.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelector('#ordinary-table td')?.hasAttribute(MARKER)).toBe(false);
    expect((document.querySelector('#memo') as HTMLInputElement).value).toBe('Unchanged native value');
    expect(nextDensityCss).not.toMatch(/--oj-core-spacing|font-size|line-height|height:|z-index/);
    expect(document.documentElement.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    await ctx.scope!.dispose();
    await ctx.scope!.dispose();
    expect(document.querySelector(STYLE)).toBeNull();
    expect(document.body.innerHTML).toBe(before);
    expect(events).not.toHaveBeenCalled();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it.each(['classic', 'redwood', 'refreshed'])('rejects explicit %s even with Next URL and JET elements', async theme => {
    document.body.dataset.pageTheme = theme;
    const before = document.body.innerHTML;
    await mount();
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    expect(document.querySelector(STYLE)).toBeNull();
    expect(document.body.innerHTML).toBe(before);
  });

  it('rejects JET-only shell inference, foreign and HTTP hosts, missing main surfaces and inline mixed Classic', async () => {
    document.body.removeAttribute('data-page-theme');
    (window as any).happyDOM.setURL('https://fixture.app.netsuite.com/custom');
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    document.body.dataset.pageTheme = 'next';
    for (const url of ['https://example.test/next/', 'http://fixture.app.netsuite.com/next/']) {
      (window as any).happyDOM.setURL(url);
      expect(resolveNextDensityTarget(context())).toBeUndefined();
    }
    (window as any).happyDOM.setURL(NEXT_URL);
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<form id="main_form"></form>');
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    document.querySelector('main')!.remove();
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    await mount();
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it.each(['pending', 'classic', 'next', 'inaccessible'])('rejects a %s embedded frame without touching either document', async kind => {
    const ctx = context();
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    if (kind === 'classic' || kind === 'next') frame.contentDocument!.body.dataset.pageTheme = kind;
    if (kind === 'inaccessible') Object.defineProperty(frame, 'contentDocument', { get() { throw new Error('inaccessible'); } });
    expect(resolveNextDensityTarget(ctx)).toBeUndefined();
    expect(resolveNextDensityTarget({ url: location.href })).toBeUndefined();
    await entry.onPageLoad?.(ctx);
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('reconciles inserted/replaced/detached targets once and removes effects when admission is lost', async () => {
    const ctx = await mount();
    const old = document.querySelector<HTMLElement>('#record-layout')!;
    const fresh = document.createElement('oj-form-layout');
    old.replaceWith(fresh);
    await flush();
    expect(old.hasAttribute(MARKER)).toBe(false);
    expect(fresh.hasAttribute(MARKER)).toBe(true);
    document.querySelector('main')!.append(document.createElement('p'));
    await flush();
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; document.body.append(frame);
    frame.contentDocument!.body.dataset.pageTheme = 'classic';
    await flush();
    expect(document.querySelector(STYLE)).toBeNull();
    expect(fresh.hasAttribute(MARKER)).toBe(false);
    expect(frame.contentDocument!.querySelector(`[${MARKER}]`)).toBeNull();
    frame.remove();
    await flush();
    expect(fresh.hasAttribute(MARKER)).toBe(true);
    document.body.dataset.pageTheme = 'redwood';
    await flush();
    expect(document.querySelector(STYLE)).toBeNull();
    await ctx.scope!.dispose();
    document.body.dataset.pageTheme = 'next';
    await flush();
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('restores detached document trees and follows native SPA history changes', async () => {
    document.body.removeAttribute('data-page-theme');
    const ctx = await mount();
    const oldBody = document.body;
    history.pushState({}, '', '/custom');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(document.querySelector(STYLE)).toBeNull();
    history.pushState({}, '', '/next/sales-order/124');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(document.querySelector(STYLE)).not.toBeNull();
    const newBody = document.createElement('body');
    newBody.dataset.pageTheme = 'redwood';
    oldBody.replaceWith(newBody);
    await flush();
    expect(oldBody.querySelector(`[${MARKER}]`)).toBeNull();
    expect(document.querySelector(STYLE)).toBeNull();
    await ctx.scope!.dispose();
  });

  it('preserves preexisting markers and concurrent native inline/marker changes', async () => {
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    form.setAttribute(MARKER, 'native-owner');
    const cell = document.querySelector<HTMLElement>('#lines td')!;
    const ctx = await mount();
    expect(form.getAttribute(MARKER)).toBe('native-owner');
    cell.setAttribute(MARKER, 'new-owner');
    cell.style.paddingTop = '18px';
    cell.style.color = 'red';
    await ctx.scope!.dispose();
    expect(form.getAttribute(MARKER)).toBe('native-owner');
    expect(cell.getAttribute(MARKER)).toBe('new-owner');
    expect(cell.style.paddingTop).toBe('18px');
    expect(cell.style.color).toBe('red');
  });

  it('withdraws inheritable form tokens when a nested excluded surface appears', async () => {
    await mount();
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    form.insertAdjacentHTML('beforeend', '<oj-dialog><oj-form-layout></oj-form-layout></oj-dialog>');
    await flush();
    expect(form.hasAttribute(MARKER)).toBe(false);
    expect(form.querySelector('oj-form-layout')!.hasAttribute(MARKER)).toBe(false);
    expect(document.querySelectorAll(`#lines [${MARKER}]`)).toHaveLength(2);
  });

  it.each(['data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-overlay-portal'])
  ('revalidates form admission on insertion and removal of a descendant with %s', async attribute => {
    await mount();
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    const surface = document.createElement('div');
    surface.setAttribute(attribute, 'other-feature');
    expect(form.hasAttribute(MARKER)).toBe(true);
    form.append(surface);
    await flush();
    expect(form.hasAttribute(MARKER)).toBe(false);
    expect(surface.getAttribute(attribute)).toBe('other-feature');
    expect(document.querySelectorAll(`#lines [${MARKER}]`)).toHaveLength(2);
    surface.remove();
    await flush();
    expect(form.hasAttribute(MARKER)).toBe(true);
  });

  it.each(['data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-overlay-portal'])
  ('admits a form when its initially excluded %s descendant is removed', async attribute => {
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    const surface = document.createElement('div');
    surface.setAttribute(attribute, 'other-feature');
    form.append(surface);
    await mount();
    expect(form.hasAttribute(MARKER)).toBe(false);
    surface.remove();
    await flush();
    expect(form.hasAttribute(MARKER)).toBe(true);
  });

  it.each(['data-nsp-injected', 'data-nsp-shadow-surface', 'data-nsp-overlay-portal'])
  ('revalidates form and descendant exclusion attribute changes for %s', async attribute => {
    await mount();
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    const descendant = document.createElement('div');
    form.append(descendant);
    await flush();
    for (const element of [descendant, form]) {
      expect(form.hasAttribute(MARKER)).toBe(true);
      element.setAttribute(attribute, 'first-owner');
      await flush();
      expect(form.hasAttribute(MARKER)).toBe(false);
      element.setAttribute(attribute, 'second-owner');
      await flush();
      expect(form.hasAttribute(MARKER)).toBe(false);
      element.removeAttribute(attribute);
      await flush();
      expect(form.hasAttribute(MARKER)).toBe(true);
    }
  });

  it('does not echo its own bridge styles or markers while excluded descendants retire and recreate the bridge', async () => {
    document.querySelector('#lines')!.remove();
    const ctx = context();
    const refresh = vi.fn();
    const stopWatch = watchNextDensityTarget(ctx, refresh);
    disposers.push(stopWatch);
    const stopDensity = installNextCompactDensity(ctx);
    disposers.push(stopDensity);
    await flush();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    const form = document.querySelector<HTMLElement>('#record-layout')!;
    const excluded = document.createElement('div');
    excluded.setAttribute('data-nsp-shadow-surface', 'other-feature');
    form.append(excluded);
    await flush();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(document.querySelector(STYLE)).toBeNull();
    expect(form.hasAttribute(MARKER)).toBe(false);
    excluded.remove();
    await flush();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    expect(form.hasAttribute(MARKER)).toBe(true);
    stopDensity();
    await flush();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(document.querySelector(STYLE)).toBeNull();
    expect(form.hasAttribute(MARKER)).toBe(false);
  });

  it('repeated page lifecycles dispose their prior stylesheet and observers', async () => {
    const first = await mount();
    const oldStyle = document.querySelector(STYLE)!;
    await first.scope!.dispose();
    const second = await mount();
    expect(oldStyle.isConnected).toBe(false);
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
    await second.scope!.dispose();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('rebinds a same-document Next replacement and cleans the detached head and body', async () => {
    await mount();
    const oldHead = document.head, oldBody = document.body;
    document.documentElement.innerHTML = fixture;
    await flush();
    expect(oldHead.querySelector(STYLE)).toBeNull();
    expect(oldBody.querySelector(`[${MARKER}]`)).toBeNull();
    expect(document.querySelectorAll(STYLE)).toHaveLength(1);
    expect(document.querySelectorAll(`[${MARKER}]`)).toHaveLength(3);
  });

  it('cleans earlier markers and bridge if one native marker setter throws during setup', () => {
    const cell = document.querySelector<HTMLElement>('#lines td')!;
    const original = cell.setAttribute.bind(cell);
    vi.spyOn(cell, 'setAttribute').mockImplementation((name, value) => {
      if (name === MARKER) throw new Error('detached native setter');
      return original(name, value);
    });
    expect(() => installNextCompactDensity(context())).toThrow('detached native setter');
    expect(document.querySelector(STYLE)).toBeNull();
    expect(document.querySelector(`[${MARKER}]`)).toBeNull();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('fails closed at native surface/cell bounds', () => {
    document.querySelector('main')!.innerHTML = '<oj-form-layout></oj-form-layout>'.repeat(129);
    expect(resolveNextDensityTarget(context())).toBeUndefined();
    document.querySelector('main')!.innerHTML = `<oj-table><table><tbody><tr>${'<td class="oj-table-data-cell">x</td>'.repeat(2001)}</tr></tbody></table></oj-table>`;
    expect(resolveNextDensityTarget(context())).toBeUndefined();
  });

  it('coexists with actual fixed headers, compact navigation and color-theme lifecycles', async () => {
    const ctx = context();
    const navigation = applyNavigationFilter(document, { compactMode: true });
    disposers.push(navigation.dispose);
    await fixedHeaders.onEnable?.({ ...ctx, settings: { compactDensity: true, compactNavigation: true, compactDropdownOptions: true } });
    applyColorTheme({ ...ctx, settings: { theme: 'dark' } });
    const otherStyles = Array.from(document.querySelectorAll('style'));
    expect(otherStyles.length).toBeGreaterThan(0);
    const nav = document.querySelector<HTMLElement>('nav button')!;
    expect(nav.style.paddingLeft).toBe('6px');
    const stop = installNextCompactDensity(ctx);
    disposers.push(stop);
    stop();
    expect(otherStyles.every(style => style.isConnected)).toBe(true);
    expect(nav.style.paddingLeft).toBe('6px');
    const stopAgain = installNextCompactDensity(ctx);
    disposers.push(stopAgain);
    cleanupColorTheme(ctx);
    await fixedHeaders.onDisable?.(ctx);
    navigation.dispose();
    expect(document.querySelector(STYLE)).not.toBeNull();
    expect(document.querySelectorAll(`[${MARKER}]`)).toHaveLength(3);
    stopAgain();
  });
});
