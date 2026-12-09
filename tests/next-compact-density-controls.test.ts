// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';

const storage = vi.hoisted(() => ({
  values: {} as Record<string, unknown>,
  listeners: new Set<(changes: Record<string, unknown>, area: string) => void>(),
  get: vi.fn(), set: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
}));
const launch = vi.hoisted(() => vi.fn());
vi.mock('wxt/browser', () => ({ browser: {
  storage: { local: { get: storage.get, set: storage.set }, onChanged: {
    addListener: storage.addListener, removeListener: storage.removeListener,
  } }, runtime: {}, i18n: { getMessage: () => '' },
} }));
vi.mock('../src/core/content-orchestrator', () => ({ launchFeature: launch }));

import { LifecycleScope, type FeatureContext } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { NEXT_COMPACT_DENSITY_ID, NEXT_DENSITY_COMMAND_ID } from '../src/core/netsuite/next-density-target';
import { toggleNextCompactDensity } from '../src/core/next-compact-density-toggle';
import { createNextCompactDensityControl } from '../src/core/ui-kit/next-compact-density-control';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { nextCompactDensityManifest } from '../src/modules/next-compact-density/module.manifest';
import palette, { getCommandPaletteDescriptors } from '../src/modules/command-palette/module.entry';
import { mountContextualActionsToolbar, cleanupContextualActionsToolbar } from '../src/modules/contextual-actions-toolbar/module.entry';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import * as locale from '../src/ui/i18n';
import * as densityCommands from '../src/core/next-compact-density-toggle';

const fixture = readFileSync('tests/fixtures/next-compact-density.html', 'utf8');
const URL_NEXT = 'https://fixture.app.netsuite.com/next/sales-order/123';
const cleanups: Array<() => void | Promise<void>> = [];
let roots: WeakMap<Element, ShadowRoot>;
let shadowHosts: Element[];
function context(): FeatureContext {
  const scope = new LifecycleScope(); cleanups.push(() => scope.dispose());
  return { scope, url: location.href, uiAdapter: resolveNetSuiteUiAdapter(document), frame: { isTopFrame: true } };
}
async function settle() { await new Promise(resolve => setTimeout(resolve, 20)); }
function control(parent: ParentNode) {
  const host = parent.querySelector<HTMLElement>('[data-nsp-shadow-surface="next-compact-density-control"]')!;
  expect(host).not.toBeNull();
  expect(host.shadowRoot).toBeNull();
  const root = roots.get(host)!;
  return { host, root, button: root.querySelector<HTMLButtonElement>('button')! };
}
function makeControl(ctx = context(), placement: 'palette' | 'toolbar' = 'palette') {
  const current = createNextCompactDensityControl(document, ctx, placement);
  cleanups.push(current.dispose);
  document.body.append(current.host);
  return { ...current, button: roots.get(current.host)!.querySelector<HTMLButtonElement>('button')!, root: roots.get(current.host)! };
}

function hybridFixture() {
  document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><main><iframe id="classicIframe"></iframe></main></body>';
  const iframe = document.querySelector<HTMLIFrameElement>('iframe')!;
  const doc = iframe.contentDocument!;
  const childFrame = new WindowBrowserContext(doc.defaultView as unknown as BrowserWindow).getBrowserFrame()!;
  const url = 'https://fixture.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123';
  childFrame.url = url; iframe.src = url;
  doc.documentElement.innerHTML = readFileSync('tests/fixtures/next-record-surface.html', 'utf8');
  return { iframe, doc, childFrame, url };
}

describe('Next density activation controls', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(URL_NEXT);
    document.documentElement.innerHTML = fixture;
    storage.values = { featureToggleMigrationVersion: 2, featureToggles: {}, featureSettings: {} };
    storage.listeners.clear(); storage.get.mockReset(); storage.set.mockReset(); launch.mockReset();
    storage.addListener.mockReset().mockImplementation(fn => { storage.listeners.add(fn); });
    storage.removeListener.mockReset().mockImplementation(fn => { storage.listeners.delete(fn); });
    storage.get.mockImplementation(async (keys?: string | string[]) => {
      if (!keys) return structuredClone(storage.values);
      return Object.fromEntries((typeof keys === 'string' ? [keys] : keys).map(key => [key, structuredClone(storage.values[key])]));
    });
    storage.set.mockImplementation(async (values: Record<string, unknown>) => {
      const changes = Object.fromEntries(Object.entries(values).map(([key, newValue]) => [key, { oldValue: storage.values[key], newValue }]));
      Object.assign(storage.values, structuredClone(values));
      for (const listener of storage.listeners) listener(changes, 'local');
    });
    // Real background mutation executor with the new canonical manifest. Central generated
    // metadata is deliberately left to integration; neither activation service is mocked.
    const executor = new FeatureStorageMutationExecutor({ get: storage.get, set: storage.set }, [nextCompactDensityManifest], undefined, []);
    installLocalFeatureStorageMutationExecutor(mutation => executor.execute(mutation));
    roots = new WeakMap();
    shadowHosts = [];
    const original = Element.prototype.attachShadow;
    vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (this: Element, init) {
      const root = original.call(this, init); roots.set(this, root); shadowHosts.push(this); return root;
    });
  });
  afterEach(async () => {
    cleanupContextualActionsToolbar();
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    resetObserverBus(); vi.restoreAllMocks();
    document.documentElement.innerHTML = '';
  });

  it('offers density while off, uses closed SVG switch controls, and keeps the actual palette shortcut', async () => {
    const descriptors = getCommandPaletteDescriptors(URL_NEXT);
    expect(descriptors.some(row => row.id === NEXT_DENSITY_COMMAND_ID)).toBe(true);
    expect(descriptors.find(row => row.id === 'open-command-palette')?.shortcut).toBe('Ctrl/Cmd+Shift+K');
    const current = makeControl();
    await settle();
    expect(current.host.shadowRoot).toBeNull();
    expect(current.button.getAttribute('role')).toBe('switch');
    expect(current.button.getAttribute('aria-checked')).toBe('false');
    expect(current.button.getAttribute('aria-label')).toBe('Next compact density');
    expect(current.button.querySelector('svg')).not.toBeNull();
    expect(current.root.querySelector('[role="status"]')?.getAttribute('aria-atomic')).toBe('true');
    expect(current.root.querySelector('style')!.textContent).not.toContain('z-index');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it('enables from the real palette and disables from the real toolbar through the shared activation service', async () => {
    const ctx = context();
    const panel = document.createElement('div'); document.body.append(panel);
    palette.renderPanel?.(panel, ctx, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
    const paletteControl = control(panel);
    const toolbar = mountContextualActionsToolbar(ctx)!;
    expect(toolbar).toBeTruthy();
    const surfaceHost = toolbar.querySelector<HTMLElement>('[data-nsp-shadow-surface="contextual-actions-toolbar"]') ?? toolbar;
    const trigger = roots.get(surfaceHost)!.querySelector<HTMLButtonElement>('.nsp-qat-trigger')!;
    trigger.click();
    const menu = document.querySelector<HTMLElement>('.nsp-qat-popover')!;
    const toolbarControl = control(roots.get(menu)!);
    await settle();
    paletteControl.button.click();
    await vi.waitFor(() => expect((storage.values.featureToggles as any)[NEXT_COMPACT_DENSITY_ID]).toBe(true));
    await vi.waitFor(() => expect(toolbarControl.button.getAttribute('aria-checked')).toBe('true'));
    expect(toolbarControl.button.getAttribute('role')).toBe('menuitemcheckbox');
    toolbarControl.button.click();
    await vi.waitFor(() => expect((storage.values.featureToggles as any)[NEXT_COMPACT_DENSITY_ID]).toBe(false));
    await vi.waitFor(() => expect(paletteControl.button.getAttribute('aria-checked')).toBe('false'));
    expect(storage.set).toHaveBeenCalledTimes(2);
    expect(launch).not.toHaveBeenCalled();
    expect(Object.keys(storage.values).filter(key => /density/i.test(key))).toEqual([]);
    const listenersBeforeClose = storage.listeners.size;
    trigger.click();
    expect(toolbarControl.host.isConnected).toBe(false);
    expect(storage.listeners.size).toBe(listenersBeforeClose - 1);
  });

  it('coalesces concurrent commands and synchronizes externally changed preferences', async () => {
    const ctx = context();
    const a = makeControl(ctx), b = makeControl(ctx, 'toolbar');
    await settle();
    const first = toggleNextCompactDensity(ctx);
    const second = toggleNextCompactDensity(ctx);
    expect(second).toBe(first);
    await Promise.all([first, second]);
    expect(storage.set).toHaveBeenCalledTimes(1);
    await settle();
    expect(a.button.getAttribute('aria-checked')).toBe('true');
    expect(b.button.getAttribute('aria-checked')).toBe('true');
    await storage.set({ featureToggles: { [NEXT_COMPACT_DENSITY_ID]: false } });
    await settle();
    expect(a.button.getAttribute('aria-checked')).toBe('false');
    expect(b.button.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps failed writes and unknown reads out of success state', async () => {
    const current = makeControl();
    await settle();
    storage.set.mockRejectedValueOnce(new Error('disk failure'));
    current.button.click();
    await vi.waitFor(() => expect(current.root.textContent).toContain('could not be confirmed'));
    expect(current.button.getAttribute('aria-checked')).toBe('false');
    expect((storage.values.featureToggles as any)[NEXT_COMPACT_DENSITY_ID]).toBeUndefined();
    storage.get.mockRejectedValue(new Error('read failure'));
    current.button.click();
    await settle();
    expect(current.button.hasAttribute('aria-checked')).toBe(false);
    expect(current.root.textContent).toContain('could not be confirmed');
    expect(storage.set).toHaveBeenCalledTimes(1);
  });

  it('revalidates real admission before commit and rejects stale captured controls', async () => {
    const ctx = context();
    const current = makeControl(ctx);
    await settle();
    const initial = storage.get.getMockImplementation()!;
    storage.get.mockImplementationOnce(async (keys: string | string[]) => {
      document.body.dataset.pageTheme = 'redwood';
      return initial(keys);
    });
    await expect(toggleNextCompactDensity(ctx)).rejects.toThrow('target changed');
    expect(storage.set).not.toHaveBeenCalled();
    await settle();
    expect(current.host.hidden).toBe(true);
    await expect(toggleNextCompactDensity(ctx)).rejects.toThrow('unavailable');
    expect(getCommandPaletteDescriptors(URL_NEXT).some(row => row.id === NEXT_DENSITY_COMMAND_ID)).toBe(false);
  });

  it('uses the shared control and activation transaction for a hybrid view, rejecting a late record change', async () => {
    const { iframe, childFrame, url } = hybridFixture();
    const ctx = context();
    const current = makeControl(ctx, 'toolbar');
    await settle();
    expect(current.host.hidden).toBe(false);
    current.button.click(); await settle();
    expect((storage.values.featureToggles as any)[NEXT_COMPACT_DENSITY_ID]).toBe(true);
    expect(current.button.getAttribute('aria-checked')).toBe('true');
    storage.set.mockClear();
    const initial = storage.get.getMockImplementation()!;
    storage.get.mockImplementationOnce(async (keys: string | string[]) => {
      childFrame.url = url.replace('123', '124');
      iframe.src = childFrame.url;
      return initial(keys);
    });
    await expect(toggleNextCompactDensity(ctx)).rejects.toThrow('target changed');
    expect(storage.set).not.toHaveBeenCalled();
    await settle(); expect(current.host.hidden).toBe(true);
  });

  it('renders the real palette density control using the host of hybrid business content', async () => {
    const { doc, url } = hybridFixture();
    const ctx = context();
    expect(getCommandPaletteDescriptors(url, doc).some(row => row.id === NEXT_DENSITY_COMMAND_ID)).toBe(false);
    expect(getCommandPaletteDescriptors(url, doc, document).some(row => row.id === NEXT_DENSITY_COMMAND_ID)).toBe(true);
    const panel = document.createElement('div'); document.body.append(panel);
    palette.renderPanel?.(panel, ctx, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
    const current = control(panel);
    await settle();
    expect(current.host.hidden).toBe(false);
    current.button.click();
    await vi.waitFor(() => expect((storage.values.featureToggles as any)[NEXT_COMPACT_DENSITY_ID]).toBe(true));
    await vi.waitFor(() => expect(current.button.getAttribute('aria-checked')).toBe('true'));
    expect(storage.set).toHaveBeenCalledOnce();
    expect(launch).not.toHaveBeenCalled();
  });

  it('lists hybrid density in the real shortcuts view', () => {
    hybridFixture();
    const ctx = context(); ctx.panelInput = { commandPaletteView: 'shortcuts' };
    const panel = document.createElement('div'); document.body.append(panel);
    palette.renderPanel?.(panel, ctx, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
    expect(panel.querySelector('tbody')?.textContent).toContain('Next compact density');
    expect(storage.set).not.toHaveBeenCalled();
  });

  it.each(['frame load', 'page hide/show'] as const)('rejects a pending hybrid command after same-URL %s and releases its watchers', async transition => {
    const { iframe, doc } = hybridFixture();
    const ctx = context();
    const initial = storage.get.getMockImplementation()!;
    storage.get.mockImplementationOnce(async (keys: string | string[]) => {
      if (transition === 'frame load') iframe.dispatchEvent(new Event('load'));
      else {
        doc.defaultView!.dispatchEvent(new Event('pagehide'));
        doc.defaultView!.dispatchEvent(new Event('pageshow'));
      }
      return initial(keys);
    });
    await expect(toggleNextCompactDensity(ctx)).rejects.toThrow('target changed');
    expect(storage.set).not.toHaveBeenCalled();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    // A fresh explicit action may use the current generation after the old one retired.
    await expect(toggleNextCompactDensity(context())).resolves.toBe(true);
    expect(storage.set).toHaveBeenCalledOnce();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  });

  it('disposes subscriptions on panel replacement, menu close and scope abort', async () => {
    const ctx = context();
    const panel = document.createElement('div'); document.body.append(panel);
    palette.renderPanel?.(panel, ctx, { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() });
    const original = control(panel);
    await settle();
    const before = storage.listeners.size;
    const input = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'compact'; input.dispatchEvent(new Event('input'));
    expect(original.host.isConnected).toBe(false);
    expect(storage.listeners.size).toBe(before);
    const refreshed = control(panel);
    await ctx.scope!.dispose();
    expect(refreshed.host.isConnected).toBe(false);
    expect(storage.listeners.size).toBe(0);
  });

  it('releases earlier real subscriptions if the browser storage subscription throws', () => {
    const subscribeLocale = locale.subscribeToLocale;
    const releases: Array<ReturnType<typeof vi.fn>> = [];
    vi.spyOn(locale, 'subscribeToLocale').mockImplementation(callback => {
      const release = vi.fn(subscribeLocale(callback));
      releases.push(release);
      return release;
    });
    const failure = new Error('extension storage context invalidated');
    storage.addListener.mockImplementationOnce(() => { throw failure; });
    expect(() => createNextCompactDensityControl(document, context(), 'palette')).toThrow(failure);
    expect(releases).toHaveLength(1);
    expect(releases[0]).toHaveBeenCalledOnce();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(storage.listeners.size).toBe(0);
    const host = shadowHosts.find(element => element.getAttribute('data-nsp-shadow-surface') === 'next-compact-density-control')!;
    expect(host).toBeTruthy();
    expect(host.isConnected).toBe(false);
  });

  it('attempts every remaining cleanup and removes its host when browser storage removal throws', async () => {
    const subscribeLocale = locale.subscribeToLocale;
    const subscribeCommand = densityCommands.subscribeNextDensityCommand;
    const releases: Array<ReturnType<typeof vi.fn>> = [];
    vi.spyOn(locale, 'subscribeToLocale').mockImplementation(callback => {
      const release = vi.fn(subscribeLocale(callback)); releases.push(release); return release;
    });
    vi.spyOn(densityCommands, 'subscribeNextDensityCommand').mockImplementation(callback => {
      const release = vi.fn(subscribeCommand(callback)); releases.push(release); return release;
    });
    const current = makeControl();
    await settle();
    expect(current.host.isConnected).toBe(true);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBeGreaterThan(0);
    const failure = new Error('extension storage removal unavailable');
    storage.removeListener.mockImplementationOnce(() => { throw failure; });
    let result: unknown;
    try { current.dispose(); } catch (error) { result = error; }
    expect(result).toBeInstanceOf(AggregateError);
    expect((result as AggregateError).errors).toEqual([failure]);
    expect(releases).toHaveLength(2);
    for (const release of releases) expect(release).toHaveBeenCalledOnce();
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    expect(current.host.isConnected).toBe(false);
    // An API that refuses removal may retain its callback. It is now inert,
    // while all other resources were still released and the error was surfaced.
    expect(storage.listeners.size).toBe(1);
    storage.get.mockClear();
    for (const listener of storage.listeners) listener({ featureToggles: { newValue: {} } }, 'local');
    await settle();
    expect(storage.get).not.toHaveBeenCalled();
    expect(() => current.dispose()).not.toThrow();
    for (const listener of [...storage.listeners]) storage.removeListener(listener);
    expect(storage.listeners.size).toBe(0);
  });
});
