// @vitest-environment happy-dom

import React, { act } from 'react';
import { readFileSync } from 'node:fs';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PopupApp } from '../src/ui/components/PopupApp';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { isPreferenceSnapshotRead } from './helpers/preference-snapshot-read';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';

type FixtureTab = { id?: number; title: string; url: string };
const storageState = vi.hoisted(() => ({ values: {} as Record<string, unknown> }));

function readStorage(keys?: string | string[]): Record<string, unknown> {
  const requested = keys === undefined ? Object.keys(storageState.values) : typeof keys === 'string' ? [keys] : keys;
  return structuredClone(Object.fromEntries(requested.filter((key) => key in storageState.values).map((key) => [key, storageState.values[key]])));
}

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn(() => ''),
  },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
  },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]): Promise<Record<string, unknown>> => {
        const requested = keys === undefined ? Object.keys(storageState.values) : typeof keys === 'string' ? [keys] : keys;
        return structuredClone(Object.fromEntries(requested.filter((key) => key in storageState.values).map((key) => [key, storageState.values[key]])));
      }),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(storageState.values, structuredClone(values)); }),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    create: vi.fn(async () => ({ id: 11 })),
    query: vi.fn(async (): Promise<FixtureTab[]> => []),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

const mountedRoots = new Set<Root>();
const initialActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
beforeAll(() => Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true, writable: true }));
afterAll(() => {
  if (initialActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialActEnvironment);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
let uninstallFeatureStorageExecutor: (() => void) | undefined;
const activeTab: FixtureTab = {
  id: 11,
  title: 'Sales Order - NetSuite (Example Company)',
  url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123',
};

async function render(element: React.ReactElement): Promise<{ container: HTMLDivElement; root: Root }> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.add(root);
  const unmount = root.unmount.bind(root);
  root.unmount = () => { try { unmount(); } finally { mountedRoots.delete(root); } };
  await act(async () => {
    root.render(element);
    await flush();
  });
  return { container, root };
}

function getByTestId(container: ParentNode, testId: string): HTMLElement {
  const element = container.querySelector(`[data-testid="${testId}"]`);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing test id: ${testId}`);
  }
  return element;
}

describe('popup initial loading state', () => {
  beforeEach(() => {
    browserMock.storage.local.get.mockReset();
    browserMock.storage.local.get.mockImplementation(async (keys) => readStorage(keys));
    browserMock.storage.local.set.mockClear();
    browserMock.tabs.create.mockClear();
    browserMock.tabs.query.mockReset();
    browserMock.tabs.query.mockResolvedValue([]);
    storageState.values = {
      featureToggles: {
        'command-palette': true,
        'contextual-actions-toolbar': true,
        'field-id-overlay': true,
        'sublist-workbench': true,
      },
      featureSettings: {},
      featureSettingsVersions: {},
      featureToggleMigrationVersion: 0,
    };
    const executor = new FeatureStorageMutationExecutor(browserMock.storage.local);
    uninstallFeatureStorageExecutor = installLocalFeatureStorageMutationExecutor((mutation) => executor.execute(mutation));
  });

  afterEach(async () => {
    try {
      await act(async () => { for (const root of [...mountedRoots]) root.unmount(); });
    } finally {
      uninstallFeatureStorageExecutor?.();
      uninstallFeatureStorageExecutor = undefined;
      document.body.innerHTML = '';
    }
  });

  it('keeps a stable loading state until storage and active tab context resolve', async () => {
    let releaseVerifiedSnapshot: (() => void) | undefined;
    let releaseRepairContext: (() => void) | undefined;
    let resolveTabs: (value: FixtureTab[]) => void = () => undefined;

    browserMock.storage.local.get.mockImplementation(async (keys) => {
      const stored = readStorage(keys);
      if (isPreferenceSnapshotRead(keys) && stored.featureToggleMigrationVersion === FEATURE_TOGGLE_MIGRATION_VERSION) {
        return new Promise<Record<string, unknown>>(resolve => { releaseVerifiedSnapshot = () => resolve(stored); });
      }
      if (Array.isArray(keys) && keys.length === 2 && keys.includes('featureToggles') && keys.includes('featureSettings')) {
        return new Promise<Record<string, unknown>>(resolve => { releaseRepairContext = () => resolve(stored); });
      }
      return stored;
    });
    browserMock.tabs.query.mockImplementationOnce(
      () =>
        new Promise<FixtureTab[]>((resolve) => {
          resolveTabs = resolve;
        }),
    );

    const { container, root } = await render(<PopupApp />);
    const commandButton = getByTestId(container, 'popup-open-command-center') as HTMLButtonElement;

    expect(container.textContent).toContain('Checking active tab');
    expect(container.textContent).toContain('Loading active tab...');
    expect(container.textContent).toContain('Loading active modules...');
    expect(container.textContent).not.toContain('Not NetSuite');
    expect(container.textContent).not.toContain('No enabled module is active on this page.');
    expect(commandButton.disabled).toBe(true);
    expect(container.querySelectorAll('.nsp-module-row-skeleton')).toHaveLength(5);
    const loadingStyle = container.querySelector('[data-nsp-style="popup-loading"]');
    expect(loadingStyle?.textContent).toContain('min-height: 552px');
    expect(loadingStyle?.textContent).toContain('min-height: 204px');
    expect(releaseRepairContext).toBeTypeOf('function');
    expect(releaseVerifiedSnapshot).toBeTypeOf('function');
    expect(storageState.values.featureToggleMigrationVersion).toBe(FEATURE_TOGGLE_MIGRATION_VERSION);

    await act(async () => {
      resolveTabs([activeTab]);
      releaseRepairContext!();
      await flush();
    });
    expect(commandButton.disabled).toBe(true);
    expect(container.querySelectorAll('.nsp-module-row-skeleton')).toHaveLength(5);

    await act(async () => {
      releaseVerifiedSnapshot!();
      await flush();
      await flush();
    });

    expect(container.textContent).toContain('3050000');
    expect(container.textContent).toContain('Sales Order - NetSuite (Example Company)');
    expect(container.textContent).not.toContain('Loading active tab...');
    expect(container.querySelector('.nsp-module-row-skeleton')).toBeNull();
    expect(commandButton.disabled).toBe(false);

    await act(async () => root.unmount());
  });

  it('keeps a NetSuite tab without a numeric target id unknown and disabled', async () => {
    browserMock.tabs.query.mockResolvedValue([{ title: activeTab.title, url: activeTab.url }]);
    const { container } = await render(<PopupApp />);
    expect(container.textContent).toContain('Active tab unavailable');
    expect(container.textContent).toContain('Unknown');
    expect(container.querySelector('.nsp-module-row-skeleton')).toBeNull();
    expect((getByTestId(container, 'popup-open-command-center') as HTMLButtonElement).disabled).toBe(true);
  });

  it('keeps actions disabled when the actual native preference read fails', async () => {
    browserMock.tabs.query.mockResolvedValue([activeTab]);
    browserMock.storage.local.get.mockImplementation(async (keys) => {
      if (isPreferenceSnapshotRead(keys)) throw new Error('native storage read refused');
      return readStorage(keys);
    });
    const { container } = await render(<PopupApp />);
    expect(container.textContent).toContain('3050000');
    expect(container.textContent).toContain('Preferences unavailable. Choices are unknown.');
    expect((getByTestId(container, 'popup-open-command-center') as HTMLButtonElement).disabled).toBe(true);
    expect(browserMock.tabs.create).not.toHaveBeenCalled();
  });

  it('guarantees fixed 429px x 600px popup sizing without circular viewport collapse', () => {
    const mainCss = readFileSync('entrypoints/popup/main.css', 'utf8');
    expect(mainCss).toMatch(/width:\s*429px\s*!important/);
    expect(mainCss).toMatch(/min-width:\s*429px\s*!important/);
    expect(mainCss).toMatch(/max-width:\s*429px\s*!important/);
    expect(mainCss).toMatch(/height:\s*600px\s*!important/);
    expect(mainCss).toMatch(/min-height:\s*600px\s*!important/);
    expect(mainCss).not.toContain('max-width: 100vw');
    expect(mainCss).not.toContain('min-width: 0');

    const indexHtml = readFileSync('entrypoints/popup/index.html', 'utf8');
    expect(indexHtml).toContain('<link rel="stylesheet" href="./main.css" />');

    const popupCss = readFileSync('src/ui/components/PopupApp.css', 'utf8');
    expect(popupCss).toMatch(/\.nsp-popup\s*\{[^}]*width:\s*429px;/);
    expect(popupCss).toMatch(/\.nsp-popup\s*\{[^}]*min-width:\s*429px;/);
    expect(popupCss).toMatch(/\.nsp-popup\s*\{[^}]*max-width:\s*429px;/);
    // @media (max-width: 400px) must not collapse .nsp-popup to 100vw
    const narrowMedia = popupCss.match(/@media\s*\(max-width:\s*400px\)\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(narrowMedia).not.toContain('.nsp-popup,');
    expect(narrowMedia).toContain('.nsp-popup-sidepanel');
  });
});
