// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyColorTheme,
  cleanupColorTheme,
  findColorThemeSwitcherHeaderTarget,
  findColorThemeSwitcherQuickLinkAnchor,
  mountColorThemeHeaderSwitcher,
} from '../src/modules/color-theme/module.entry';
import type { CustomColorTheme } from '../src/modules/color-theme/theme-registry';
import { colorThemeManifest } from '../src/modules/color-theme/module.manifest';
import { Z_INDEX } from '../src/core/ui-kit/z-index';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181';
const NEXT_RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

const storageState = vi.hoisted(() => ({
  featureSettings: {} as Record<string, Record<string, string | number | boolean>>,
}));

const browserMock = vi.hoisted(() => ({
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
  },
  storage: {
    local: {
      get: vi.fn(async (key?: string) => {
        if (key === 'featureSettings') return { featureSettings: storageState.featureSettings };
        return { featureSettings: storageState.featureSettings };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        if ('featureSettings' in value) {
          storageState.featureSettings = value.featureSettings as typeof storageState.featureSettings;
        }
      }),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    create: vi.fn(async () => ({ id: 1 })),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function getSwitcher(): HTMLElement {
  const switcher = document.querySelector<HTMLElement>('[data-nsp-color-theme-switcher="1"]');
  if (!switcher) throw new Error('Missing color theme switcher');
  return switcher;
}

function getSwitcherRoot(): ShadowRoot {
  const root = getSwitcher().shadowRoot;
  if (!root) throw new Error('Missing color theme switcher shadow root');
  return root;
}

function getButtonByText(text: string): HTMLButtonElement {
  const button = Array.from(getSwitcherRoot().querySelectorAll<HTMLButtonElement>('button')).find((candidate) =>
    candidate.textContent?.includes(text),
  );
  if (!button) throw new Error(`Missing button: ${text}`);
  return button;
}

function getButtonsByText(text: string): HTMLButtonElement[] {
  return Array.from(getSwitcherRoot().querySelectorAll<HTMLButtonElement>('button')).filter((candidate) =>
    candidate.textContent?.includes(text),
  );
}

function getButtonByTextAt(text: string, index: number): HTMLButtonElement {
  const button = getButtonsByText(text)[index];
  if (!button) throw new Error(`Missing button: ${text} at index ${index}`);
  return button;
}

function setElementRect(element: HTMLElement, rect: Partial<DOMRect>): void {
  element.getBoundingClientRect = vi.fn(() => ({
    bottom: rect.bottom ?? (rect.top ?? 0) + (rect.height ?? 0),
    height: rect.height ?? 0,
    left: rect.left ?? 0,
    right: rect.right ?? (rect.left ?? 0) + (rect.width ?? 0),
    top: rect.top ?? 0,
    width: rect.width ?? 0,
    x: rect.x ?? rect.left ?? 0,
    y: rect.y ?? rect.top ?? 0,
    toJSON: () => ({}),
  } as DOMRect));
}

describe('Color Theme header switcher', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1920 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1080 });
    storageState.featureSettings = {
      'color-theme': { themeMode: 'dark', themePalette: 'graphite' },
    };
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.runtime.getURL.mockClear();
    browserMock.tabs.create.mockClear();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.documentElement.className = '';
    delete document.documentElement.dataset.nspColorThemePalette;
  });

  afterEach(() => {
    cleanupColorTheme();
    document.body.innerHTML = '';
    document.head.innerHTML = '';
    document.documentElement.className = '';
    delete document.documentElement.dataset.nspColorThemePalette;
    vi.restoreAllMocks();
  });

  it('mounts a managed NetSuite-header singleton on repeated page loads', () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader" style="display: flex">header</div>';
    const header = findColorThemeSwitcherHeaderTarget(document);

    expect(header?.getAttribute('data-widget')).toBe('ApplicationHeader');
    expect(mountColorThemeHeaderSwitcher({ url: RECORD_URL, frame: { isTopFrame: true }, settings: storageState.featureSettings['color-theme'] })).toBe(
      true,
    );
    expect(header?.querySelectorAll('[data-nsp-color-theme-switcher="1"]')).toHaveLength(1);
    const firstSwitcher = getSwitcher();
    expect(firstSwitcher.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(firstSwitcher.getAttribute('data-nsp-overlay-depth')).toBe('0');
    expect(firstSwitcher.style.zIndex).toBe(String(Z_INDEX.panel));
    expect(firstSwitcher.shadowRoot).not.toBeNull();
    expect(firstSwitcher.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');

    expect(mountColorThemeHeaderSwitcher({ url: RECORD_URL, frame: { isTopFrame: true }, settings: storageState.featureSettings['color-theme'] })).toBe(
      true,
    );
    expect(document.querySelectorAll('[data-nsp-color-theme-switcher="1"]')).toHaveLength(1);
    const secondSwitcher = getSwitcher();
    expect(secondSwitcher).not.toBe(firstSwitcher);
    expect(secondSwitcher.getAttribute('data-nsp-overlay-layer')).toBe('panel');
    expect(secondSwitcher.style.zIndex).toBe(String(Z_INDEX.panel));
    expect(header?.querySelector('[data-nsp-color-theme-switcher="1"]')).not.toBeNull();
  });

  it('removes every stale switcher host before mounting a replacement', () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader"></div>';
    for (let index = 0; index < 3; index += 1) {
      const staleHost = document.createElement('div');
      staleHost.setAttribute('data-nsp-color-theme-switcher', '1');
      staleHost.setAttribute('data-nsp-shadow-surface', 'color-theme');
      document.body.append(staleHost);
    }

    expect(mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] })).toBe(true);
    expect(document.querySelectorAll('[data-nsp-color-theme-switcher="1"]')).toHaveLength(1);

    cleanupColorTheme();
    expect(document.querySelectorAll('[data-nsp-color-theme-switcher="1"]')).toHaveLength(0);
  });

  it('declares the UI-shell contract required by its multi-document theme and host switcher', () => {
    expect(colorThemeManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(colorThemeManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'host-document',
      'overlay-host',
    ]);
  });

  it('themes both Next shell documents while mounting the singleton only in the host document', () => {
    document.body.innerHTML = `
      <div data-widget="ApplicationHeader" style="display: flex">header</div>
      <iframe title="NetSuite Next content"></iframe>
    `;
    const contentDocument = document.querySelector('iframe')?.contentDocument;
    if (!contentDocument) throw new Error('Missing embedded Next content document');
    contentDocument.body.innerHTML = '<main data-next-record="sales-order">Sales order</main>';
    const context = {
      url: NEXT_RECORD_URL,
      frame: { isTopFrame: true },
      settings: storageState.featureSettings['color-theme'],
      uiAdapter: { contentDocument, hostDocument: document } as never,
    };

    expect(applyColorTheme(context)).toBe(true);
    expect(mountColorThemeHeaderSwitcher(context)).toBe(true);

    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(contentDocument.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.getElementById('nsp-color-theme-style')).not.toBeNull();
    expect(contentDocument.getElementById('nsp-color-theme-style')).not.toBeNull();
    expect(document.querySelectorAll('[data-nsp-color-theme-switcher="1"]')).toHaveLength(1);
    expect(contentDocument.querySelector('[data-nsp-color-theme-switcher="1"]')).toBeNull();

    cleanupColorTheme();
    expect(document.getElementById('nsp-color-theme-style')).toBeNull();
    expect(contentDocument.getElementById('nsp-color-theme-style')).toBeNull();
  });

  it('does not rewrite the theme stylesheet for unrelated DOM mutations', async () => {
    applyColorTheme({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    const style = document.getElementById('nsp-color-theme-style');
    if (!style) throw new Error('Missing color theme stylesheet');
    let styleMutations = 0;
    const observer = new MutationObserver(() => {
      styleMutations += 1;
    });
    observer.observe(style, { childList: true });

    document.body.append(document.createElement('div'));
    await flush();
    await new Promise((resolve) => window.setTimeout(resolve, 80));

    expect(styleMutations).toBe(0);
    observer.disconnect();
  });

  it('themes an iframe added after the initial theme application', async () => {
    applyColorTheme({ url: NEXT_RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const frameDocument = frame.contentDocument;
    if (!frameDocument) throw new Error('Missing iframe document');

    await flush();
    await new Promise((resolve) => window.setTimeout(resolve, 80));

    expect(frameDocument.getElementById('nsp-color-theme-style')).not.toBeNull();
    expect(frameDocument.documentElement.dataset.nspColorTheme).toBe('graphite');
  });

  it('releases theme artifacts from an iframe detached during navigation', async () => {
    applyColorTheme({ url: NEXT_RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    const frame = document.createElement('iframe');
    document.body.append(frame);
    const frameDocument = frame.contentDocument;
    if (!frameDocument) throw new Error('Missing iframe document');

    await flush();
    await new Promise((resolve) => window.setTimeout(resolve, 80));
    expect(frameDocument.getElementById('nsp-color-theme-style')).not.toBeNull();

    frame.remove();
    applyColorTheme({ url: NEXT_RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    expect(frameDocument.getElementById('nsp-color-theme-style')).toBeNull();
    expect(frameDocument.documentElement.classList.contains('nsp-color-theme-active')).toBe(false);
  });

  it('places the SVG trigger immediately before the NetSuite quick-link menu button', () => {
    document.body.innerHTML = `
      <div data-widget="ApplicationHeader" style="display: flex">
        <button data-automation-id="QuickLinkMenuItem" data-header-section="quick-link-menu" data-widget="MenuButton" aria-label="Create New" hidden></button>
        <button data-automation-id="QuickLinkMenuItem" data-header-section="quick-link-menu" data-widget="MenuButton" aria-label="Create New"></button>
      </div>
    `;
    const quickLinks = document.querySelectorAll<HTMLElement>('[data-automation-id="QuickLinkMenuItem"]');
    setElementRect(quickLinks[0], { height: 0, left: 0, top: 0, width: 0 });
    setElementRect(quickLinks[1], { height: 40, left: 1344, top: 136, width: 38 });
    const quickLink = findColorThemeSwitcherQuickLinkAnchor(document);

    expect(quickLink?.getAttribute('data-automation-id')).toBe('QuickLinkMenuItem');
    expect(quickLink).toBe(quickLinks[1]);
    expect(mountColorThemeHeaderSwitcher({ url: RECORD_URL, frame: { isTopFrame: true }, settings: storageState.featureSettings['color-theme'] })).toBe(
      true,
    );

    const switcher = getSwitcher();
    const trigger = getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger');
    expect(switcher.parentElement).toBe(document.body);
    expect(switcher.classList.contains('nsp-color-theme-switcher-anchored')).toBe(true);
    expect(switcher.style.left).toBe('1302px');
    expect(switcher.style.top).toBe('136px');
    expect(trigger?.querySelector('svg')).not.toBeNull();
    expect(trigger?.textContent).toBe('');
    expect(trigger?.getAttribute('aria-label')).toBe('Color theme: Graphite');
  });

  it('observes placement only while the menu is open and releases the separate shared theme observer at cleanup', () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    const baseline = getObserverBusDiagnostics();
    const observed: Array<{ observer: MutationObserver; target: Node; options?: MutationObserverInit }> = [];
    const disconnected: MutationObserver[] = [];
    const nativeObserve = window.MutationObserver.prototype.observe;
    const nativeDisconnect = window.MutationObserver.prototype.disconnect;
    const observeSpy = vi.spyOn(window.MutationObserver.prototype, 'observe').mockImplementation(function (
      this: MutationObserver, target: Node, options?: MutationObserverInit,
    ) {
      observed.push({ observer: this, target, options });
      nativeObserve.call(this, target, options);
    });
    const disconnectSpy = vi.spyOn(window.MutationObserver.prototype, 'disconnect').mockImplementation(function (this: MutationObserver) {
      disconnected.push(this);
      nativeDisconnect.call(this);
    });
    const placementObservations = () => observed.filter(({ target, options }) =>
      target === document.documentElement && options?.attributes !== true,
    );

    try {
      mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });
      const sharedTheme = observed.find(({ target }) => target === document);
      expect(sharedTheme).toBeDefined();
      expect(sharedTheme?.options).toEqual({
        childList: true, subtree: true, attributes: true, attributeFilter: ['data-theme', 'src'],
      });
      expect(placementObservations()).toHaveLength(0);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline.activeSubscriptions + 1);

      getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
      const placement = placementObservations()[0];
      expect(placementObservations()).toHaveLength(1);
      expect(placement.target).toBe(document.documentElement);
      expect(placement.options).toEqual({ childList: true, subtree: true });
      expect(placement.observer).not.toBe(sharedTheme?.observer);

      getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
      expect(disconnected.filter((observer) => observer === placement.observer)).toHaveLength(1);
      expect(disconnected).not.toContain(sharedTheme?.observer);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline.activeSubscriptions + 1);

      getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
      expect(placementObservations()).toHaveLength(2);
      expect(placementObservations()[1].observer).toBe(placement.observer);
      cleanupColorTheme();
      expect(disconnected.filter((observer) => observer === placement.observer)).toHaveLength(2);
      expect(disconnected.filter((observer) => observer === sharedTheme?.observer)).toHaveLength(1);
      expect(document.querySelector('[data-nsp-color-theme-switcher="1"]')).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(baseline.activeSubscriptions);
      expect(getObserverBusDiagnostics().activeRoots).toBe(baseline.activeRoots);
      const disconnectCount = disconnected.length;
      cleanupColorTheme();
      expect(disconnected).toHaveLength(disconnectCount);
    } finally {
      cleanupColorTheme();
      observeSpy.mockRestore();
      disconnectSpy.mockRestore();
    }
  });

  it('opens a mode and palette menu with built-in and custom themes', () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    const customThemes: CustomColorTheme[] = [
      {
        baseThemeId: 'graphite',
        createdAt: '2026-05-23T00:00:00.000Z',
        id: 'custom-night',
        name: 'Night Ops',
        tokens: { accent: '#abcdef', bg: '#010203' },
        updatedAt: '2026-05-23T00:00:00.000Z',
      },
    ];

    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] }, customThemes);
    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();

    expect(getSwitcherRoot().textContent).toContain('Feature');
    expect(getSwitcherRoot().textContent).toContain('Color Theme enabled');
    expect(getSwitcherRoot().textContent).toContain('Create custom theme');
    expect(getSwitcherRoot().textContent).toContain('Appearance');
    expect(getSwitcherRoot().textContent).toContain('Summary');
    expect(getSwitcherRoot().textContent).toContain('Floating');
    expect(getSwitcherRoot().textContent).toContain('Buttons');
    expect(getSwitcherRoot().textContent).toContain('Palette');
    expect(getSwitcherRoot().textContent).toContain('Dark palettes');
    expect(getSwitcherRoot().textContent).toContain('Graphite');
    expect(getSwitcherRoot().textContent).not.toContain('Light palettes');
    expect(getSwitcherRoot().textContent).not.toContain('Graphite Light');
    expect(getSwitcherRoot().textContent).toContain('Night Ops (custom)');
    expect(getSwitcherRoot().querySelectorAll('.nsp-color-theme-switcher-palette-group')).toHaveLength(1);
    expect(getSwitcherRoot().querySelector('.nsp-color-theme-switcher-palette-groups')).not.toBeNull();
  });

  it('shows only light palettes after switching to Light appearance', async () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    getButtonByText('Light').click();

    await vi.waitFor(() => expect(storageState.featureSettings['color-theme'].themeMode).toBe('light'));
    expect(storageState.featureSettings['color-theme'].themePalette).toBe('graphiteLight');
    expect(getSwitcherRoot().textContent).toContain('Light palettes');
    expect(getSwitcherRoot().textContent).toContain('Graphite Light');
    expect(getSwitcherRoot().textContent).not.toContain('Dark palettes');
  });

  it('opens Theme Studio from the switcher shortcut', async () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    getButtonByText('Create custom theme').click();

    await vi.waitFor(() => expect(browserMock.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://nsp-test/options.html#modules',
    }));
    expect(getSwitcherRoot().textContent).toContain('Opened Theme Studio.');
  });

  it('saves palette changes and applies the selected theme immediately', async () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    getButtonByText('Warm').click();
    expect(getButtonByText('Warm').getAttribute('aria-busy')).toBe('true');

    await vi.waitFor(() => expect(storageState.featureSettings['color-theme'].themePalette).toBe('warm'));
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.documentElement.dataset.nspColorThemePalette).toBe('warm');
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('--nsp-theme-bg: #12110f');
    expect(getSwitcherRoot().textContent).toContain('Applied Warm.');
  });

  it('saves summary placement changes and applies floating summary CSS immediately', async () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    storageState.featureSettings = {
      'color-theme': { themeMode: 'dark', themePalette: 'graphite', summaryPlacement: 'static' },
    };
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    getButtonByText('Floating').click();
    expect(getButtonByText('Floating').getAttribute('aria-busy')).toBe('true');

    await vi.waitFor(() => expect(storageState.featureSettings['color-theme'].summaryPlacement).toBe('floating'));
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('position: sticky');
    expect(getSwitcherRoot().textContent).toContain('Applied Floating.');
  });

  it('saves bottom button placement changes and applies floating action bar CSS immediately', async () => {
    document.body.innerHTML = '<div id="ns-header"></div>';
    storageState.featureSettings = {
      'color-theme': { themeMode: 'dark', themePalette: 'graphite', actionBarPlacement: 'static' },
    };
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    const actionFloating = getButtonByTextAt('Floating', 1);
    actionFloating.click();
    expect(getButtonByTextAt('Floating', 1).getAttribute('aria-busy')).toBe('true');

    await vi.waitFor(() => expect(storageState.featureSettings['color-theme'].actionBarPlacement).toBe('floating'));
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('.uir-buttons-bottom.uir-secondary-buttons');
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('position: fixed');
  });

  it('keeps the header switcher mounted and applies a light palette when switching to Light mode', async () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader"></div>';
    applyColorTheme({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });

    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);

    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')?.click();
    getButtonByText('Light').click();
    await vi.waitFor(() => expect(storageState.featureSettings['color-theme'].themeMode).toBe('light'));
    expect(storageState.featureSettings['color-theme'].themePalette).toBe('graphiteLight');
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(true);
    expect(document.documentElement.dataset.nspColorThemePalette).toBe('graphiteLight');
    expect(document.getElementById('nsp-color-theme-style')?.textContent).toContain('--nsp-theme-bg: #f6f5f2');
    expect(document.querySelector('[data-nsp-color-theme-switcher="1"]')).not.toBeNull();
    expect(getSwitcherRoot().textContent).toContain('Applied Light.');
  });

  it('removes the switcher, its managed layer, and theme artifacts on full cleanup', () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader"></div>';
    applyColorTheme({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] });
    const switcher = getSwitcher();
    expect(switcher.getAttribute('data-nsp-overlay-layer')).toBe('panel');

    cleanupColorTheme();

    expect(document.querySelector('[data-nsp-color-theme-switcher="1"]')).toBeNull();
    expect(switcher.isConnected).toBe(false);
    expect(switcher.style.zIndex).toBe('');
    expect(switcher.hasAttribute('data-nsp-overlay-layer')).toBe(false);
    expect(switcher.hasAttribute('data-nsp-overlay-depth')).toBe(false);
    expect(document.querySelector('[data-nsp-shadow-surface="color-theme"]')).toBeNull();
    expect(document.getElementById('nsp-color-theme-style')).toBeNull();
    expect(document.documentElement.classList.contains('nsp-color-theme-active')).toBe(false);
  });

  it('uses a top-right fallback when no NetSuite header is present', () => {
    expect(mountColorThemeHeaderSwitcher({ url: RECORD_URL, settings: storageState.featureSettings['color-theme'] })).toBe(true);

    const switcher = getSwitcher();
    expect(switcher.parentElement).toBe(document.body);
    expect(switcher.classList.contains('nsp-color-theme-switcher-fallback')).toBe(true);
  });

  it('does not mount the switcher in child frames', () => {
    document.body.innerHTML = '<div data-widget="ApplicationHeader"></div>';

    expect(
      mountColorThemeHeaderSwitcher({
        url: RECORD_URL,
        frame: { isTopFrame: false },
        settings: storageState.featureSettings['color-theme'],
      }),
    ).toBe(false);
    expect(document.querySelector('[data-nsp-color-theme-switcher="1"]')).toBeNull();
  });
});

describe('Color Theme system producer 111', () => {
  afterEach(() => { cleanupColorTheme(); vi.restoreAllMocks(); document.body.innerHTML = ''; document.head.innerHTML = ''; document.documentElement.className = ''; });
  it('applies the real system change and updates an open owned switcher in place without writing settings', () => {
    const media = new EventTarget() as MediaQueryList; let dark = true;
    Object.defineProperty(media, 'matches', { get: () => dark }); Object.defineProperty(media, 'media', { value: '(prefers-color-scheme: dark)' });
    vi.spyOn(window, 'matchMedia').mockReturnValue(media);
    document.body.innerHTML = '<div data-widget="ApplicationHeader">Header</div><input id="native-value" value="unchanged">';
    const context = { url: RECORD_URL, settings: { themeMode: 'system', themePalette: 'graphite' } };
    applyColorTheme(context); mountColorThemeHeaderSwitcher(context);
    getSwitcherRoot().querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!.click();
    const host = getSwitcher(), root = host.shadowRoot!, trigger = root.querySelector<HTMLButtonElement>('.nsp-color-theme-switcher-trigger')!, menu = root.querySelector<HTMLElement>('.nsp-color-theme-switcher-menu')!;
    const buttons = Array.from(root.querySelectorAll('button')); buttons.at(-1)!.focus(); const focused = root.activeElement;
    const input = document.createElement('input'); input.value = 'owned draft'; menu.append(input);
    const writes = browserMock.storage.local.set.mock.calls.length;
    dark = false; media.dispatchEvent(new Event('change'));
    expect(document.documentElement.dataset.nspColorTheme).toBe('graphiteLight'); expect(root.querySelector('.nsp-color-theme-switcher-trigger')).toBe(trigger); expect(root.querySelector('.nsp-color-theme-switcher-menu')).toBe(menu);
    expect(menu.hidden).toBe(false); expect(Array.from(root.querySelectorAll('button'))).toEqual(buttons); expect(root.activeElement).toBe(focused); expect(input.value).toBe('owned draft'); expect(trigger.getAttribute('aria-label')).toContain('Graphite Light');
    expect(root.querySelectorAll('.nsp-color-theme-switcher-mode')[0].getAttribute('aria-pressed')).toBe('false'); expect(root.querySelectorAll('.nsp-color-theme-switcher-mode')[1].getAttribute('aria-pressed')).toBe('true'); expect(browserMock.storage.local.set.mock.calls.length).toBe(writes);
    cleanupColorTheme(); dark = true; media.dispatchEvent(new Event('change')); expect(document.getElementById('nsp-color-theme-style')).toBeNull();
  });
});
