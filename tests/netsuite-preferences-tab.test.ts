// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import preferencesEntry, {
  cleanupNetSuitePreferencesTab,
  injectNetSuitePreferencesTab,
} from '../src/modules/netsuite-preferences-tab/module.entry';
import { netsuitePreferencesTabManifest } from '../src/modules/netsuite-preferences-tab/module.manifest';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';

const storageState = vi.hoisted(() => ({
  featureToggles: {} as Record<string, boolean>,
}));

const storageChangeListeners = vi.hoisted(() => new Set<(
  changes: Record<string, unknown>,
  area: string,
) => void>());

const browserMock = vi.hoisted(() => ({
  runtime: {
    getManifest: vi.fn(() => ({
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'sidePanel', 'scripting', 'userScripts'],
    })),
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test/${path.replace(/^\//, '')}`),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({ featureToggles: { ...storageState.featureToggles } })),
      set: vi.fn(async (value: Record<string, unknown>) => {
        if (value.featureToggles && typeof value.featureToggles === 'object') {
          storageState.featureToggles = {
            ...(value.featureToggles as Record<string, boolean>),
          };
        }
      }),
    },
    onChanged: {
      addListener: vi.fn((listener: (changes: Record<string, unknown>, area: string) => void) => {
        storageChangeListeners.add(listener);
      }),
      removeListener: vi.fn((listener: (changes: Record<string, unknown>, area: string) => void) => {
        storageChangeListeners.delete(listener);
      }),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

const USER_PREFS_URL = 'https://td3050000.app.netsuite.com/app/center/userprefs.nl?sc=-29';
const USER_PREFS_WHENCE_URL = 'https://td3050000.app.netsuite.com/app/center/userprefs.nl?sc=-29&whence=';
const ACCOUNT_URL = 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181';

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function emitStorageChange(changes: Record<string, unknown>, area = 'local'): void {
  for (const listener of storageChangeListeners) listener(changes, area);
}

function getFeatureSwitch(panel: HTMLElement, featureId: string): HTMLButtonElement {
  const row = panel.querySelector<HTMLElement>(`[data-feature-id="${featureId}"]`);
  const switchButton = row?.querySelector<HTMLButtonElement>('[role="switch"]');
  if (!switchButton) throw new Error(`Missing switch for ${featureId}.`);
  return switchButton;
}

function loadPreferencesFixture(ownerDocument: Document = document): void {
  ownerDocument.body.innerHTML = `
    <h1>Set Preferences</h1>
    <div class="uir-preferences-tabs">
      <a href="#general">General</a>
      <a href="#appearance">Appearance</a>
      <a href="#transactions">Transactions</a>
      <a href="#analytics">Analytics</a>
      <a href="#custom">Custom Preferences</a>
    </div>
    <section id="native-appearance">Native preferences stay visible.</section>
  `;
}

describe('NetSuite native preferences tab', () => {
  beforeEach(() => {
    storageState.featureToggles = {};
    storageChangeListeners.clear();
    browserMock.runtime.getManifest.mockReset();
    browserMock.runtime.getManifest.mockReturnValue({
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'sidePanel', 'scripting', 'userScripts'],
    });
    browserMock.runtime.getURL.mockClear();
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    browserMock.storage.onChanged.addListener.mockClear();
    browserMock.storage.onChanged.removeListener.mockClear();
    loadPreferencesFixture();
  });

  afterEach(() => {
    cleanupNetSuitePreferencesTab();
    document.body.innerHTML = '';
  });

  it('injects one native-looking RaccoDeck tab only on user preferences pages', async () => {
    expect(injectNetSuitePreferencesTab(document, ACCOUNT_URL)).toBe(false);
    expect(document.querySelector('[data-nsp-preferences-tab-button="1"]')).toBeNull();

    expect(injectNetSuitePreferencesTab(document, USER_PREFS_WHENCE_URL)).toBe(true);
    expect(injectNetSuitePreferencesTab(document, USER_PREFS_URL)).toBe(true);
    expect(document.querySelectorAll('[data-nsp-preferences-tab-button="1"]')).toHaveLength(1);
    expect(document.querySelector('[data-nsp-preferences-tab="1"]')).not.toBeNull();
    const bridgeStyle = document.querySelector<HTMLStyleElement>('style[data-nsp-native-bridge="netsuite-preferences-tab"]');
    expect(bridgeStyle?.textContent).toContain(
      'border-radius: var(--nsn-uif-redwood-border-radius-lg, 5.25px)',
    );
    expect(bridgeStyle?.textContent).toContain('height: 20px');
    expect(bridgeStyle?.textContent).toContain('width: 36px');
    expect(document.querySelector('[data-nsp-netsuite-preferences-tab]')).toBeTruthy();

    await flush();
    expect(document.body.textContent).toContain('These settings are stored in browser extension storage');
  });

  it('declares explicit shell support and content lifecycle requirements', () => {
    expect(netsuitePreferencesTabManifest.uiSupport).toEqual({
      classic: 'supported',
      next: 'needs-uat',
      redwood: 'supported',
    });
    expect(netsuitePreferencesTabManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'route-lifecycle',
    ]);
  });

  it('injects only into the active content document of a Next-style shell', async () => {
    document.body.innerHTML = '<iframe id="content"></iframe>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    loadPreferencesFixture(contentDocument);

    preferencesEntry.onPageLoad?.({
      uiAdapter: {
        contentDocument,
        hostDocument: document,
      } as any,
      url: USER_PREFS_URL,
    });
    await flush();

    expect(contentDocument.querySelector('[data-nsp-preferences-tab-button="1"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-preferences-tab="1"]')).toBeTruthy();
    expect(contentDocument.querySelector('style[data-nsp-native-bridge="netsuite-preferences-tab"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-preferences-tab-button="1"]')).toBeNull();
    expect(document.querySelector('style[data-nsp-native-bridge="netsuite-preferences-tab"]')).toBeNull();

    preferencesEntry.onDisable?.({ url: USER_PREFS_URL });
    expect(contentDocument.querySelector('[data-nsp-preferences-tab-button="1"]')).toBeNull();
    expect(contentDocument.querySelector('style[data-nsp-native-bridge="netsuite-preferences-tab"]')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-netsuite-preferences-tab]')).toBeNull();
  });

  it('reconciles external toggle changes through one disposable storage listener', async () => {
    preferencesEntry.onEnable?.({ url: USER_PREFS_URL });
    preferencesEntry.onPageLoad?.({ url: USER_PREFS_URL });
    await flush();
    await flush();

    expect(browserMock.storage.onChanged.addListener).toHaveBeenCalledTimes(1);
    expect(storageChangeListeners.size).toBe(1);

    const panel = document.querySelector<HTMLElement>('[data-nsp-preferences-tab="1"]')!;
    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'page diagnostics';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(getFeatureSwitch(panel, 'page-diagnostics').getAttribute('aria-checked')).toBe('false');

    storageState.featureToggles = { 'page-diagnostics': true };
    emitStorageChange({
      featureToggles: { oldValue: {}, newValue: storageState.featureToggles },
    });
    await flush();
    await flush();

    expect(getFeatureSwitch(panel, 'page-diagnostics').getAttribute('aria-checked')).toBe('true');

    const readsAfterToggleChange = browserMock.storage.local.get.mock.calls.length;
    emitStorageChange({ featureSettings: { oldValue: {}, newValue: {} } });
    emitStorageChange({ featureToggles: { oldValue: {}, newValue: {} } }, 'sync');
    await flush();
    expect(browserMock.storage.local.get).toHaveBeenCalledTimes(readsAfterToggleChange);

    preferencesEntry.onDisable?.({ url: USER_PREFS_URL });
    preferencesEntry.onDisable?.({ url: USER_PREFS_URL });
    expect(browserMock.storage.onChanged.removeListener).toHaveBeenCalledTimes(1);
    expect(storageChangeListeners.size).toBe(0);

    preferencesEntry.onEnable?.({ url: USER_PREFS_URL });
    await flush();
    expect(browserMock.storage.onChanged.addListener).toHaveBeenCalledTimes(2);
    expect(storageChangeListeners.size).toBe(1);
  });

  it('opens the panel, filters module rows, saves toggles, and cleans up', async () => {
    preferencesEntry.onEnable?.({ url: USER_PREFS_URL });
    await flush();

    const tab = document.querySelector<HTMLButtonElement>('[data-nsp-preferences-tab-button="1"]')!;
    const panel = document.querySelector<HTMLElement>('[data-nsp-preferences-tab="1"]')!;
    expect(panel.hidden).toBe(true);

    tab.click();
    await flush();
    await flush();
    expect(panel.hidden).toBe(false);
    expect(tab.classList.contains('is-active')).toBe(true);

    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'page diagnostics';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.textContent).toContain('page-diagnostics');

    const row = Array.from(panel.querySelectorAll<HTMLElement>('.nsp-native-preferences-row')).find((candidate) =>
      candidate.textContent?.includes('page-diagnostics'),
    )!;
    const switchButton = row.querySelector<HTMLButtonElement>('[role="switch"]')!;
    let resolveSet: (value?: PromiseLike<undefined> | undefined) => void = () => undefined;

    browserMock.storage.local.set.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          resolveSet = resolve;
        }),
    );

    expect(switchButton.getAttribute('aria-checked')).toBe('false');
    expect(switchButton.textContent).toContain('Enabled');
    switchButton.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' }));
    await flush();

    expect(browserMock.storage.local.set).toHaveBeenCalled();
    expect(switchButton.disabled).toBe(true);
    expect(switchButton.getAttribute('aria-busy')).toBe('true');
    expect(switchButton.textContent).toContain('Saving...');

    resolveSet();
    await flush();
    await flush();

    expect(switchButton.disabled).toBe(false);
    expect(switchButton.getAttribute('aria-busy')).toBe('false');
    expect(switchButton.getAttribute('aria-checked')).toBe('true');
    expect(panel.textContent).toContain('Saved page-diagnostics.');

    preferencesEntry.onDisable?.({ url: USER_PREFS_URL });
    expect(document.querySelector('[data-nsp-preferences-tab-button="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-preferences-tab="1"]')).toBeNull();
    expect(document.querySelector('style[data-nsp-native-bridge="netsuite-preferences-tab"]')).toBeNull();
    expect(document.querySelector('[data-nsp-netsuite-preferences-tab]')).toBeNull();
  });

  it('leaves optional-permission activations unchanged and directs users to full Options', async () => {
    preferencesEntry.onEnable?.({ url: USER_PREFS_URL });
    await flush();

    const tab = document.querySelector<HTMLButtonElement>('[data-nsp-preferences-tab-button="1"]')!;
    tab.click();
    await flush();
    await flush();

    const panel = document.querySelector<HTMLElement>('[data-nsp-preferences-tab="1"]')!;
    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'browser-context-menu';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    const switchButton = getFeatureSwitch(panel, 'browser-context-menu');
    const writesBeforeClick = browserMock.storage.local.set.mock.calls.length;
    switchButton.click();
    await flush();

    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writesBeforeClick);
    expect(switchButton.getAttribute('aria-checked')).toBe('false');
    expect(panel.textContent).toContain('Open full Options to grant it.');
  });

  it('activates an install-time Firefox capability without redirecting to full Options', async () => {
    browserMock.runtime.getManifest.mockReturnValue({
      optional_permissions: [],
      permissions: ['storage', 'contextMenus'],
    });
    preferencesEntry.onEnable?.({ url: USER_PREFS_URL });
    await flush();

    const tab = document.querySelector<HTMLButtonElement>('[data-nsp-preferences-tab-button="1"]')!;
    tab.click();
    await flush();
    await flush();

    const panel = document.querySelector<HTMLElement>('[data-nsp-preferences-tab="1"]')!;
    const search = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'browser-context-menu';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    const switchButton = getFeatureSwitch(panel, 'browser-context-menu');
    switchButton.click();
    await flush();
    await flush();

    expect(switchButton.getAttribute('aria-checked')).toBe('true');
    expect(panel.textContent).toContain('Saved browser-context-menu.');
    expect(panel.textContent).not.toContain('Open full Options to grant it.');
    expect(storageState.featureToggles['browser-context-menu']).toBe(true);
  });
});
