// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import React, { act as reactAct } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it as vitestIt, vi } from 'vitest';
import { currentUiFixture, fixtureAwait, UiFixtureLifetime, withUiFixtureTests } from './helpers/ui-fixture-lifetime';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { PopupApp } from '../src/ui/components/PopupApp';
import { bundledGuideScreenshots } from '../src/core/guide-screenshots';
import { featureRegistry } from '../src/core/feature-registry';
import { ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY } from '../src/modules/role-account-switcher/account-catalog';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { isPreferenceSnapshotRead } from './helpers/preference-snapshot-read';
import { FEATURE_TOGGLE_MIGRATION_VERSION, getFeaturePreferencesSnapshot } from '../src/core/storage/feature-toggles';
import type { TabGroupingRepairPreview } from '../src/modules/tab-grouping/repair-contract';
import { TAB_GROUPING_REPAIR_TIMEOUT_MS } from '../src/modules/tab-grouping/repair-client';
import { setLocalePreference } from '../src/ui/i18n';
import {
  TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
  TEMPORARY_PAGE_BYPASS_MESSAGE,
  TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
  TEMPORARY_PAGE_BYPASS_SOURCE,
} from '../src/core/messaging/page-bypass';

const grantedPermissions = vi.hoisted(() => new Set<string>());
const permissionSessionState = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const closeWindowMock = vi.hoisted(() => vi.fn());

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn((key: string) => {
      const messages: Record<string, string> = {
        settingColorThemePaletteLabel: 'Theme palette',
        settingColorThemePaletteGraphiteLabel: 'Graphite',
        settingColorThemePaletteGraphiteLightLabel: 'Graphite Light',
        settingColorThemePaletteRedwoodGraphiteLabel: 'Redwood Graphite',
        settingColorThemePaletteRedwoodGraphiteLightLabel: 'Redwood Graphite Light',
        settingColorThemePaletteSlateMistLabel: 'Slate Mist',
        settingColorThemePaletteSlateMistLightLabel: 'Slate Mist Light',
        settingColorThemePaletteAmberConsoleLabel: 'Amber Console',
        settingColorThemePaletteAmberConsoleLightLabel: 'Amber Console Light',
        settingColorThemePaletteWarmLabel: 'Warm',
        settingColorThemePaletteWarmLightLabel: 'Warm Light',
        settingColorThemePaletteHighContrastLabel: 'High contrast',
        settingColorThemePaletteHighContrastLightLabel: 'High contrast Light',
        settingAccountSwitcherGroupingConfigJsonLabel: 'Grouping Studio',
        settingAccountSwitcherGroupingConfigJsonDescription: 'Rename detected account groups and category layout.',
        settingPlacementModeLabel: 'Placement mode',
        settingPlacementModeAutoLabel: 'Automatic',
        settingPlacementModeTopLabel: 'Top',
        settingAccountSwitcherCollapseDefaultModeLabel: 'Default collapse mode',
        settingAccountSwitcherCollapseModeCurrentContextLabel: 'Current context',
        settingAccountSwitcherCollapseModeAllCollapsedLabel: 'All collapsed',
        settingAccountSwitcherCollapseModeFavoritesOpenLabel: 'Favorites open',
        settingAccountSwitcherCollapseModeAllExpandedLabel: 'All expanded',
        settingAccountSwitcherCollapsePolicyJsonLabel: 'Advanced collapse policy JSON',
        settingAccountSwitcherCollapsePolicyJsonDescription: 'Optional section-level JSON override.',
        optionsModuleSettingsBadgePlural: 'settings',
        optionsModuleSettingsBadgeSingular: 'setting',
        optionsModuleSettingsBadgeAria: 'This module has additional settings',
        optionsModuleSettingsHeading: 'Module settings',
        settingCommandPaletteShortcutLabel: 'Enable Ctrl/Command+Shift+K shortcut',
        featureAdvancedPdfTemplateDocumenterName: 'Advanced PDF RaccoDeck',
        featureBulkAdminStudioName: 'Bulk Admin Studio',
        featureCommandPaletteName: 'Command Center',
        featureContextualActionsToolbarName: 'RaccoDeck Quick Actions',
        featureFieldIdOverlayName: 'Field ID Overlay',
        featureRecordScriptWorkflowViewerName: 'Record Scripts & Workflows',
        featureSearchResultExporterName: 'Search Result Exporter',
        featureSuiteletContextPanelName: 'Suitelet Context Panel',
        featureContextualActionsToolbarDescription: 'Adds a contextual RaccoDeck action button beside NetSuite page actions.',
        optionsFeatureRequiresLabel: 'Requires:',
      };
      return messages[key] ?? '';
    }),
  },
  runtime: {
    getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })),
    getManifest: vi.fn(() => ({
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'alarms', 'sidePanel', 'scripting', 'userScripts'],
    })),
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
    openOptionsPage: vi.fn(async () => undefined),
    sendMessage: vi.fn(),
  },
  permissions: {
    contains: vi.fn(async ({ permissions }: { permissions: string[] }) =>
      permissions.every((permission) => grantedPermissions.has(permission))),
    remove: vi.fn(async ({ permissions }: { permissions: string[] }) => {
      for (const permission of permissions) grantedPermissions.delete(permission);
      return true;
    }),
    request: vi.fn(({ permissions }: { permissions: string[] }) => {
      for (const permission of permissions) grantedPermissions.add(permission);
      return Promise.resolve(true);
    }),
  },
  sidePanel: {
    close: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    setOptions: vi.fn(async () => undefined),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async (_items: Record<string, unknown>) => undefined),
    },
    session: {
      get: vi.fn(async () => ({ ...permissionSessionState.value })),
      remove: vi.fn(async (keys: string | string[]) => {
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          delete permissionSessionState.value[key];
        }
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        Object.assign(permissionSessionState.value, items);
      }),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    create: vi.fn(async () => ({ id: 11 })),
    sendMessage: vi.fn(async (_tabId: number, message: {
      correlationId?: string;
      frameScope?: string;
      operation?: string;
      requestId?: string;
      schemaVersion?: number;
      source?: string;
    }) => message.requestId
      ? ({ ok: true, requestId: message.requestId })
      : ({
          correlationId: message.correlationId,
          disabledCount: 0,
          frameScope: message.frameScope,
          ok: true,
          operation: message.operation,
          schemaVersion: message.schemaVersion,
          source: message.source,
        })),
    onActivated: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    onUpdated: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    query: vi.fn(async () => [
      {
        id: 11,
        title: 'Account - NetSuite',
        url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
      },
    ]),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const featureStorageExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
const uninstallFeatureStorageExecutor = installLocalFeatureStorageMutationExecutor((mutation) => featureStorageExecutor.execute(mutation));

const confirmMock = vi.fn(() => true);
let fixtureLifetime = new UiFixtureLifetime();
const it = withUiFixtureTests(vitestIt, () => fixtureLifetime);
const mountedRoots = new Map<Root, { owner: UiFixtureLifetime; container: HTMLDivElement }>();

async function act(callback: () => Promise<void>): Promise<void> {
  const owner = currentUiFixture();
  const pending = owner.track(Promise.resolve(reactAct(async () => { owner.assertActive(); await owner.wait(callback); owner.assertActive(); })));
  await owner.wait(() => pending);
}
const initialActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');

beforeAll(() => {
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
    configurable: true, writable: true, value: true,
  });
});

afterAll(() => {
  uninstallFeatureStorageExecutor();
  if (initialActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialActEnvironment);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

function flush(): Promise<void> {
  return currentUiFixture().delay();
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((nextResolve) => {
    resolve = nextResolve;
  });
  return { promise, resolve };
}

async function waitForCondition(
  condition: () => boolean,
  failureMessage: string,
  maxAttempts = 40,
): Promise<void> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (condition()) return;
    await fixtureAwait(() => act(async () => {
      await fixtureAwait(() => flush());
    }));
  }
  throw new Error(failureMessage);
}

async function render(element: React.ReactElement): Promise<{ container: HTMLDivElement; root: Root }> {
  const owner = currentUiFixture();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  // Own the real root before the awaited render, so rejected/unfinished tests
  // cannot bypass disposal by failing before render() returns its handle.
  mountedRoots.set(root, { owner, container });
  const unmount = root.unmount.bind(root);
  root.unmount = () => {
    if (!mountedRoots.has(root)) return;
    try { unmount(); } finally { mountedRoots.delete(root); }
  };
  await fixtureAwait(() => act(async () => {
    root.render(element);
    await fixtureAwait(() => flush());
  }));
  return { container, root };
}

async function cleanupRenderedSurfaces(owner = currentUiFixture()): Promise<void> {
  const owned = [...mountedRoots].filter(([, resource]) => resource.owner === owner);
  const failures: unknown[] = [];
  try {
    await reactAct(async () => {
      for (const [root] of owned) { try { root.unmount(); } catch (error) { failures.push(error); } }
    });
  } finally {
    for (const [root, resource] of owned) { mountedRoots.delete(root); resource.container.remove(); }
  }
  if (failures.length) throw new AggregateError(failures, 'Fixture root cleanup failed.');
}

function getByTestId(container: ParentNode, testId: string): HTMLElement {
  currentUiFixture().assertActive();
  const element = container.querySelector(`[data-testid="${testId}"]`);
  if (!(element instanceof HTMLElement)) {
    throw new Error(`Missing test id: ${testId}`);
  }
  return element;
}

function repairPreviewFixture(): TabGroupingRepairPreview {
  return {
    candidateGroups: 1, digest: 'D'.repeat(64), duplicateGroups: 0, fragmentedGroups: 0,
    outdatedGroups: 1, ignoredTabs: 0, nonNetSuiteTabs: 0, detachableNonNetSuiteTabs: 0,
    movableTabs: 0, scannedTabs: 2,
    groups: [{ bucketKey: '1000000:PROD', duplicate: false, fragmented: false, outdated: true,
      groupId: 50, ignoredTabs: 0, movableTabs: 0, tabCount: 2, title: '1000000 - PROD', windowId: 1 }],
  };
}

async function renderRepairSurface(surface: 'options' | 'popup') {
  grantedPermissions.add('tabGroups');
  if (surface === 'options') window.history.replaceState(null, '', '/options.html#modules');
  const mounted = await fixtureAwait(() => render(surface === 'options' ? <OptionsApp /> : <PopupApp />));
  const scanId = `${surface}-tab-repair-scan`;
  const runId = `${surface}-tab-repair-run`;
  await fixtureAwait(() => act(async () => {
    getByTestId(mounted.container, surface === 'popup' ? 'popup-tab-group-repair' : scanId).click();
    await fixtureAwait(() => flush());
    await fixtureAwait(() => flush());
  }));
  return { ...mounted, scanId, runId };
}

describe('Redwood popup and options surfaces', { timeout: 15_000 }, () => {
  beforeEach(() => {
    fixtureLifetime = new UiFixtureLifetime();
    grantedPermissions.clear();
    permissionSessionState.value = {};
    confirmMock.mockReset();
    confirmMock.mockReturnValue(true);
    Object.defineProperty(window, 'confirm', { configurable: true, value: confirmMock });
    Object.defineProperty(window, 'close', { configurable: true, value: closeWindowMock });
    closeWindowMock.mockClear();
    browserMock.i18n.getMessage.mockClear();
    browserMock.runtime.getBrowserInfo.mockReset();
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Chrome' });
    browserMock.runtime.getManifest.mockReset();
    browserMock.runtime.getManifest.mockReturnValue({
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'sidePanel', 'scripting', 'userScripts'],
    });
    browserMock.runtime.getURL.mockClear();
    browserMock.runtime.openOptionsPage.mockClear();
    browserMock.runtime.sendMessage.mockReset();
    browserMock.permissions.contains.mockClear();
    browserMock.permissions.remove.mockClear();
    browserMock.permissions.request.mockClear();
    browserMock.sidePanel.close.mockClear();
    browserMock.sidePanel.open.mockClear();
    browserMock.sidePanel.setOptions.mockClear();
    browserMock.storage.local.get.mockReset();
    browserMock.storage.local.get.mockResolvedValue({});
    browserMock.storage.local.set.mockReset();
    browserMock.storage.local.set.mockResolvedValue(undefined);
    browserMock.storage.onChanged.addListener.mockClear();
    browserMock.storage.onChanged.removeListener.mockClear();
    browserMock.tabs.create.mockClear();
    browserMock.tabs.sendMessage.mockClear();
    browserMock.tabs.onActivated.addListener.mockClear();
    browserMock.tabs.onActivated.removeListener.mockClear();
    browserMock.tabs.onUpdated.addListener.mockClear();
    browserMock.tabs.onUpdated.removeListener.mockClear();
    browserMock.tabs.query.mockClear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(async () => {
    const owner = fixtureLifetime;
    owner.dispose();
    await owner.drain();
    await cleanupRenderedSurfaces(owner);
  });

  it.each(['options', 'popup'] as const)('catalogue preferences failure stays unknown and offers retry in %s', async (surface) => {
    browserMock.storage.local.get.mockRejectedValue(new Error('Preferences unavailable'));
    window.history.replaceState(null, '', '/options.html#modules');
    const { container } = await fixtureAwait(() => render(surface === 'options' ? <OptionsApp /> : <PopupApp surface="sidepanel" />));
    await fixtureAwait(() => waitForCondition(() => Boolean(container.querySelector('[data-testid="preferences-state"]')), 'Missing preference read failure'));
    expect(container.querySelector('[data-testid="preferences-state"]')?.textContent).toContain('Preferences unavailable');
    expect(container.querySelector('[data-testid="preferences-retry"]')).not.toBeNull();
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('catalogue holds mutations during the complete read while keeping the search node, query and caret', async () => {
    const held = deferred<Record<string, unknown>>();
    browserMock.storage.local.get.mockImplementation(async (...args: unknown[]) => isPreferenceSnapshotRead(args[0])
      ? held.promise : { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container } = await fixtureAwait(() => render(<OptionsApp />));
    const search = getByTestId(container, 'options-module-search') as HTMLInputElement;
    const toggle = getByTestId(container, 'options-feature-toggle-command-palette') as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(container.querySelector('[data-testid="preferences-state"]')?.textContent).toContain('Loading preferences');
    await fixtureAwait(() => act(async () => {
      search.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, 'Command');
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.setSelectionRange(1, 3);
    }));
    const writes = browserMock.storage.local.set.mock.calls.length;
    await fixtureAwait(() => act(async () => { toggle.click(); await fixtureAwait(() => flush()); }));
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writes);
    await fixtureAwait(() => act(async () => { held.resolve({ featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'command-palette': true }, featureSettings: {} }); await fixtureAwait(() => flush()); }));
    expect(getByTestId(container, 'options-module-search')).toBe(search);
    expect(search.value).toBe('Command');
    expect(document.activeElement).toBe(search);
    expect([search.selectionStart, search.selectionEnd]).toEqual([1, 3]);
    expect(getByTestId(container, 'options-feature-toggle-command-palette').getAttribute('aria-checked')).toBe('true');
  });

  it.each(['options', 'popup'] as const)('catalogue retains verified choices on failure then retries without resetting %s', async (surface) => {
    const state = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'command-palette': true }, featureSettings: {} };
    let snapshotReply = () => Promise.resolve(state);
    let snapshotReads = 0;
    browserMock.storage.local.get.mockImplementation(async (keys?: unknown) => {
      if (isPreferenceSnapshotRead(keys)) {
        snapshotReads += 1;
        return snapshotReply();
      }
      // Migration is ready; this scenario exercises snapshot failure/retry.
      return state;
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container } = await fixtureAwait(() => render(surface === 'options' ? <OptionsApp /> : <PopupApp surface="sidepanel" />));
    const id = surface === 'options' ? 'options-feature-toggle-command-palette' : 'sidepanel-feature-toggle-command-palette';
    await fixtureAwait(() => waitForCondition(() => container.querySelector(`[data-testid="${id}"]`)?.getAttribute('aria-checked') === 'true', 'Verified saved choice missing'));
    const initiallyDisabled = (getByTestId(container, id) as HTMLButtonElement).disabled;
    let rejectSnapshot!: (reason: Error) => void;
    const failedSnapshot = new Promise<typeof state>((_resolve, reject) => { rejectSnapshot = reject; });
    snapshotReply = () => failedSnapshot;
    const readsBeforeFailure = snapshotReads;
    const writes = browserMock.storage.local.set.mock.calls.length;
    await fixtureAwait(() => act(async () => {
      for (const [listener] of browserMock.storage.onChanged.addListener.mock.calls) (listener as any)({ featureToggles: {} }, 'local');
      getByTestId(container, id).click();
    }));
    await fixtureAwait(() => waitForCondition(() => snapshotReads > readsBeforeFailure, 'Snapshot recheck did not start'));
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writes);
    expect(getByTestId(container, id).getAttribute('aria-checked')).toBe('true');
    await fixtureAwait(() => act(async () => { rejectSnapshot(new Error('PRIVATE FAILURE CONTENT')); }));
    await fixtureAwait(() => waitForCondition(() => container.querySelector('[data-testid="preferences-state"]')?.textContent?.includes('last verified choices') === true, 'Snapshot failure was not shown'));
    expect(getByTestId(container, id).getAttribute('aria-checked')).toBe('true');
    expect((getByTestId(container, id) as HTMLButtonElement).disabled).toBe(true);
    expect(getByTestId(container, 'preferences-state').textContent).toContain('last verified choices');
    expect(container.textContent).not.toContain('PRIVATE FAILURE CONTENT');
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writes);
    const retrySnapshot = deferred<typeof state>();
    snapshotReply = () => retrySnapshot.promise;
    const readsBeforeRetry = snapshotReads;
    await fixtureAwait(() => act(async () => { getByTestId(container, 'preferences-retry').click(); }));
    await fixtureAwait(() => waitForCondition(() => snapshotReads > readsBeforeRetry, 'Snapshot retry did not start'));
    if (surface === 'options') {
      expect((getByTestId(container, id) as HTMLButtonElement).disabled).toBe(true);
      expect(getByTestId(container, id).getAttribute('aria-checked')).toBe('true');
    } else {
      // Popup rehydrates its target together with preferences and temporarily
      // hides page-specific rows; it must not expose an actionable stale row.
      expect(getByTestId(container, 'preferences-state').textContent).toContain('Loading preferences');
      expect(container.querySelector(`[data-testid="${id}"]`)).toBeNull();
    }
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writes);
    await fixtureAwait(() => act(async () => { retrySnapshot.resolve(state); }));
    await fixtureAwait(() => waitForCondition(() => !container.querySelector('[data-testid="preferences-state"]'), 'Retry did not verify preferences'));
    expect((getByTestId(container, id) as HTMLButtonElement).disabled).toBe(initiallyDisabled);
    expect(getByTestId(container, id).getAttribute('aria-checked')).toBe('true');
  });

  it('catalogue ignores an older snapshot after a newer storage event and keeps disabled saved intent', async () => {
    const older = deferred<Record<string, unknown>>();
    let snapshotReads = 0;
    const ready = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION };
    browserMock.storage.local.get.mockImplementation(async (...args: unknown[]) => {
      if (isPreferenceSnapshotRead(args[0])) return ++snapshotReads === 1 ? older.promise : { ...ready, featureToggles: { 'command-palette': false }, featureSettings: {} };
      return ready;
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container } = await fixtureAwait(() => render(<OptionsApp />));
    await fixtureAwait(() => act(async () => {
      for (const [listener] of browserMock.storage.onChanged.addListener.mock.calls) (listener as any)({ featureToggles: {} }, 'local');
      await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
    }));
    expect(getByTestId(container, 'options-feature-toggle-command-palette').getAttribute('aria-checked')).toBe('false');
    await fixtureAwait(() => act(async () => { older.resolve({ ...ready, featureToggles: { 'command-palette': true }, featureSettings: {} }); await fixtureAwait(() => flush()); }));
    expect(getByTestId(container, 'options-feature-toggle-command-palette').getAttribute('aria-checked')).toBe('false');
    expect(container.querySelector('[data-testid="preferences-state"]')).toBeNull();
  });

  it('catalogue separates unsupported saved intent and inactive dependencies from execution', async () => {
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    browserMock.storage.local.get.mockResolvedValue({ featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true, 'search-result-exporter': true, 'contextual-actions-toolbar': false, 'command-palette': false }, featureSettings: {} });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container } = await fixtureAwait(() => render(<OptionsApp />));
    expect(getByTestId(container, 'options-feature-toggle-tab-grouping').getAttribute('aria-checked')).toBe('true');
    expect(getByTestId(container, 'options-feature-availability-tab-grouping').textContent).toContain('Unavailable in this browser');
    expect(getByTestId(container, 'options-feature-availability-search-result-exporter').textContent).toContain('Required dependency is off');
    expect(browserMock.permissions.request).not.toHaveBeenCalled();
  });

  it('catalogue keeps navigation usable when the popup target cannot be verified', async () => {
    browserMock.tabs.query.mockRejectedValueOnce(new Error('PRIVATE TAB ERROR'));
    const { container } = await fixtureAwait(() => render(<PopupApp />));
    expect(container.textContent).toContain('Active tab unavailable');
    expect((getByTestId(container, 'popup-open-command-center') as HTMLButtonElement).disabled).toBe(true);
    expect((getByTestId(container, 'popup-open-guide') as HTMLButtonElement).disabled).toBe(false);
    expect(container.textContent).not.toContain('PRIVATE TAB ERROR');
    expect(browserMock.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it('disposes fixture-owned roots and pending repair resources when a test exits before its explicit unmount', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true },
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
    });
    browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
      action: 'scan', correlationId: request.correlationId, ok: true,
      recoveryBlocked: false, preview: repairPreviewFixture(),
    }));
    const { container, root, runId } = await fixtureAwait(() => renderRepairSurface('options'));
    const addedListeners = browserMock.storage.onChanged.addListener.mock.calls.map(([listener]) => listener);
    expect(addedListeners.length).toBeGreaterThan(0);
    const pending = deferred<unknown>();
    let correlationId = '';
    browserMock.runtime.sendMessage.mockImplementation((request) => {
      correlationId = request.correlationId;
      return pending.promise;
    });
    browserMock.storage.onChanged.removeListener.mockClear();
    vi.useFakeTimers();
    try {
      await fixtureAwait(() => act(async () => {
        getByTestId(container, runId).click();
        await fixtureAwait(() => Promise.resolve());
      }));
      expect(vi.getTimerCount()).toBe(1);
      const callsBeforeCleanup = browserMock.runtime.sendMessage.mock.calls.length;
      // Exercise the real root/resource cleanup while keeping this verification body alive.
      // Actual afterEach retires the test owner synchronously before this cleanup.
      await fixtureAwait(() => cleanupRenderedSurfaces());
      expect(vi.getTimerCount()).toBe(0);
      for (const listener of addedListeners) {
        expect(browserMock.storage.onChanged.removeListener).toHaveBeenCalledWith(listener);
      }
      await fixtureAwait(() => act(async () => {
        pending.resolve({ action: 'repair', correlationId, ok: true, outcome: 'complete',
          confirmed: { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 },
          preview: repairPreviewFixture(), recoveryBlocked: false });
        await fixtureAwait(() => Promise.resolve());
      }));
      expect(container.childElementCount).toBe(0);
      expect(document.body.childElementCount).toBe(0);
      expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(callsBeforeCleanup);
    } finally {
      await fixtureAwait(() => act(async () => root.unmount()));
      vi.useRealTimers();
    }
  });

  it('renders the full-page Guide & UAT options section with bundled usage guides', async () => {
    window.history.replaceState(null, '', '/options.html#guide');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));

    expect(container.textContent).toContain('Everyday Guide & Guided UAT');
    expect(container.textContent).toContain('Usage guides');
    expect(container.textContent).toContain('Navigation, Platform & Role');
    expect(container.querySelector('.nsp-guide-list select')).toBeNull();
    expect(container.querySelector('.nsp-nav-developer-toggle')?.getAttribute('aria-expanded')).toBe('true');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('links the Options overview to the open-source showcase page', async () => {
    window.history.replaceState(null, '', '/options.html#overview');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const showcaseLink = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find(
      (link) => link.textContent?.includes('Open Source Showcase'),
    );

    expect(showcaseLink?.getAttribute('href')).toBe('chrome-extension://nsp-test/showcase.html');
    expect(showcaseLink?.getAttribute('target')).toBe('_blank');
    expect(showcaseLink?.getAttribute('rel')).toBe('noreferrer');
    const developerToggle = container.querySelector<HTMLButtonElement>('.nsp-nav-developer-toggle');
    expect(developerToggle?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('#nsp-developer-navigation')).toBeNull();
    expect(container.querySelector('label[for="nsp-ui-language"], .nsp-language-control')).not.toBeNull();
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent)
      .toContain('.nsp-sidebar .nsp-language-control > .nsp-rds-field-label { color: var(--nsp-rds-text-inverse); }');
    await fixtureAwait(() => act(async () => {
      developerToggle?.click();
      await fixtureAwait(() => flush());
    }));
    expect(container.querySelector('#nsp-developer-navigation')?.textContent).toContain('Guide & UAT');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('scopes the Redwood decorative band to the Options and Popup shells', async () => {
    const options = await fixtureAwait(() => render(<OptionsApp />));
    try {
      expect(options.container.querySelector('.nsp-options')).not.toBeNull();
      const optionsCss = options.container.querySelector('[data-nsp-style="options"]')?.textContent ?? '';
      // Vitest stubs CSS imports; inspect the shipped stylesheet contract directly.
      const popupCss = readFileSync('src/ui/components/PopupApp.css', 'utf8');
      for (const [css, selector] of [[optionsCss, 'nsp-options'], [popupCss, 'nsp-popup']]) {
        expect(css, selector).toContain('--nsp-redwood-band: linear-gradient(');
        const band = css.match(new RegExp(`\\.${selector}::before\\s*\\{([^}]*)\\}`))?.[1];
        expect(band).toBeDefined();
        expect(band).toMatch(/background:\s*var\(--nsp-redwood-band\)/);
        expect(band).toMatch(/content:\s*""/);
        expect(band).toMatch(/height:\s*6px/);
        expect(band).toMatch(/top:\s*0/);
      }
    } finally {
      await fixtureAwait(() => act(async () => options.root.unmount()));
    }

    const popup = await fixtureAwait(() => render(<PopupApp />));
    try {
      expect(popup.container.querySelector('.nsp-popup')).not.toBeNull();
    } finally {
      await fixtureAwait(() => act(async () => popup.root.unmount()));
    }
  });

  it('filters feature guides with a stable Redwood-style list instead of a native dropdown', async () => {
    window.history.replaceState(null, '', '/options.html#guide');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const search = getByTestId(container, 'guide-feature-search') as HTMLInputElement;

    await fixtureAwait(() => act(async () => {
      search.value = 'field option';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(getByTestId(container, 'guide-feature-choice-field-option-inspector').textContent).toContain('field-option-inspector');
    expect(container.textContent).not.toContain('No feature guide matches this filter.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('renders packaged sanitized screenshot previews from the manifest', async () => {
    window.history.replaceState(null, '', '/options.html#overview');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));

    for (const screenshot of bundledGuideScreenshots) {
      const figure = getByTestId(container, `guide-screenshot-${screenshot.fileName}`);
      expect(figure.textContent).toContain(screenshot.title);
      expect(figure.textContent).toContain(screenshot.kind);
      expect(figure.querySelector('img')?.getAttribute('src')).toBe(`chrome-extension://nsp-test/guide/screenshots/${screenshot.fileName}`);
    }

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('opens Guide & UAT from the popup as an extension tab with immediate status feedback', async () => {
    const { container, root } = await fixtureAwait(() => render(<PopupApp />));

    expect(container.textContent).toContain('Enabled features');
    expect(container.textContent).not.toContain('Enabled for this page');
    expect(container.textContent).not.toContain('Active on this page');
    expect(container.textContent).toMatch(/\d+ launcher tools/);
    expect(getByTestId(container, 'popup-open-command-center').dataset.nspComponent).toBe('button');

    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'popup-open-guide').click();
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.tabs.create).toHaveBeenCalledWith({
      url: 'chrome-extension://nsp-test/options.html#guide',
    });
    expect(container.textContent).toContain('Opened Guide & UAT.');
    expect(container.querySelector('.nsp-status')?.getAttribute('role')).toBe('status');
    expect(getByTestId(container, 'popup-open-guide').getAttribute('aria-busy')).toBe('false');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  describe.each(['options', 'popup'] as const)('%s Tab Grouping browser availability', (surface) => {
    const unavailable = {
      en: 'Tab group inspection and repair are unavailable in this browser. Your saved preferences are unchanged.',
      fr: 'L’analyse et la réparation des groupes d’onglets sont indisponibles dans ce navigateur. Vos préférences enregistrées sont inchangées.',
    };
    const importedState = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true },
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false, useAccountInitials: true } },
    };
    const mount = async () => {
      if (surface === 'options') window.history.replaceState(null, '', '/options.html#modules');
      return render(surface === 'options' ? <OptionsApp /> : <PopupApp />);
    };
    const launcher = (container: ParentNode) => getByTestId(container,
      surface === 'popup' ? 'popup-tab-group-repair' : 'options-tab-repair-scan') as HTMLButtonElement;
    const reason = (container: ParentNode) => surface === 'popup'
      ? launcher(container).title
      : getByTestId(container, 'tab-grouping-repair-panel').querySelector('.nsp-row-status')?.textContent;
    const assertNoRepairOrPreferenceWrite = () => {
      expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
      expect(browserMock.permissions.request).not.toHaveBeenCalled();
      expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    };

    beforeEach(() => {
      browserMock.storage.local.get.mockResolvedValue(structuredClone(importedState));
      browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    });

    it.each(['en', 'fr'] as const)('preserves imported enabled preferences and explains unsupported repair in %s', async (locale) => {
      await fixtureAwait(() => act(async () => { await fixtureAwait(() => setLocalePreference(locale)); }));
      browserMock.storage.local.set.mockClear();
      const { container, root } = await fixtureAwait(() => mount());
      try {
        expect(reason(container)).toBe(unavailable[locale]);
        expect(launcher(container).disabled).toBe(true);
        if (surface === 'popup') {
          expect(launcher(container).getAttribute('aria-label')).toBe(unavailable[locale]);
          await fixtureAwait(() => act(async () => { launcher(container).click(); await fixtureAwait(() => flush()); }));
          expect(container.querySelector('[data-testid="popup-tab-group-repair-panel"]')).toBeNull();
        } else {
          expect(getByTestId(container, 'options-feature-toggle-tab-grouping').getAttribute('aria-checked')).toBe('true');
          for (const id of ['options-tab-repair-run', 'options-setting-tab-grouping-detachNonNetSuiteTabs', 'options-reset-tab-grouping']) {
            const button = getByTestId(container, id) as HTMLButtonElement;
            expect(button.disabled).toBe(true);
            await fixtureAwait(() => act(async () => { button.click(); await fixtureAwait(() => flush()); }));
          }
          expect(getByTestId(container, 'options-setting-tab-grouping-detachNonNetSuiteTabs').getAttribute('aria-checked')).toBe('false');
        }
        // The action handler must also refuse if a DOM consumer removes the
        // visual disabled attribute; this is not a production receiver mock.
        await fixtureAwait(() => act(async () => {
          launcher(container).disabled = false;
          launcher(container).click();
          if (surface === 'options') {
            for (const id of ['options-setting-tab-grouping-detachNonNetSuiteTabs', 'options-reset-tab-grouping']) {
              const button = getByTestId(container, id) as HTMLButtonElement;
              button.disabled = false;
              button.click();
            }
          }
          await fixtureAwait(() => flush());
        }));
        assertNoRepairOrPreferenceWrite();
        expect(await fixtureAwait(() => browserMock.storage.local.get())).toEqual(importedState);
        expect(container.querySelector('[data-testid="popup-tab-group-repair-panel"]')).toBeNull();
      } finally {
        await fixtureAwait(() => act(async () => root.unmount()));
        await fixtureAwait(() => act(async () => { await fixtureAwait(() => setLocalePreference('en')); }));
      }
    });

    it('blocks while browser detection is pending and makes Chrome available without an automatic scan', async () => {
      const detected = deferred<{ name: string }>();
      browserMock.runtime.getBrowserInfo.mockReturnValue(detected.promise);
      browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
        action: 'scan', correlationId: request.correlationId, ok: true,
        recoveryBlocked: false, preview: repairPreviewFixture(),
      }));
      const { container, root } = await fixtureAwait(() => mount());
      try {
        expect(reason(container)).toBe('Checking browser support for tab group inspection and repair…');
        expect(launcher(container).disabled).toBe(true);
        await fixtureAwait(() => act(async () => {
          launcher(container).disabled = false;
          launcher(container).click();
          launcher(container).disabled = true;
          await fixtureAwait(() => flush());
        }));
        assertNoRepairOrPreferenceWrite();
        await fixtureAwait(() => act(async () => { detected.resolve({ name: 'Chrome' }); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect(launcher(container).disabled).toBe(false);
        assertNoRepairOrPreferenceWrite();
        await fixtureAwait(() => act(async () => { launcher(container).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect(browserMock.runtime.sendMessage).toHaveBeenCalledOnce();
        expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ action: 'scan', detachNonNetSuiteTabs: false }));
        expect((getByTestId(container, `${surface}-tab-repair-run`) as HTMLButtonElement).disabled).toBe(false);
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('ignores browser detection completing after unmount', async () => {
      const detected = deferred<{ name: string }>();
      browserMock.runtime.getBrowserInfo.mockReturnValue(detected.promise);
      const { container, root } = await fixtureAwait(() => mount());
      expect(launcher(container).disabled).toBe(true);
      await fixtureAwait(() => act(async () => root.unmount()));
      await fixtureAwait(() => act(async () => { detected.resolve({ name: 'Chrome' }); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
      expect(container.childElementCount).toBe(0);
      assertNoRepairOrPreferenceWrite();
    });

    it.each(['missing', 'rejected'] as const)('recognizes the Firefox extension in an emulated tab when getBrowserInfo is %s', async (mode) => {
      const userAgent = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 Chrome/132 Safari/537.36');
      const originalGetURL = browserMock.runtime.getURL.getMockImplementation()!;
      browserMock.runtime.getURL.mockImplementation(path => `moz-extension://nsp-test${path}`);
      const originalBrowserInfo = Object.getOwnPropertyDescriptor(browserMock.runtime, 'getBrowserInfo')!;
      if (mode === 'missing') Object.defineProperty(browserMock.runtime, 'getBrowserInfo', { configurable: true, value: undefined });
      else browserMock.runtime.getBrowserInfo.mockRejectedValue(new Error('Browser metadata unavailable'));
      let mounted: Awaited<ReturnType<typeof mount>> | undefined;
      try {
        mounted = await fixtureAwait(() => mount());
        expect(reason(mounted.container)).toBe(unavailable.en);
        expect(launcher(mounted.container).disabled).toBe(true);
        await fixtureAwait(() => act(async () => { launcher(mounted!.container).click(); await fixtureAwait(() => flush()); }));
        assertNoRepairOrPreferenceWrite();
        expect(await fixtureAwait(() => browserMock.storage.local.get())).toEqual(importedState);
      } finally {
        if (mounted) await fixtureAwait(() => act(async () => mounted!.root.unmount()));
        Object.defineProperty(browserMock.runtime, 'getBrowserInfo', originalBrowserInfo);
        browserMock.runtime.getURL.mockImplementation(originalGetURL);
        userAgent.mockRestore();
      }
    });
  });

  it('previews and repairs duplicate, fragmented and external tabs from the popup', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true },
    });
    browserMock.runtime.sendMessage.mockImplementation(async (request: {
      action: string;
      correlationId: string;
    }) => ({
      action: request.action,
      correlationId: request.correlationId,
      ok: true,
      recoveryBlocked: false,
      ...(request.action === 'repair' ? { outcome: 'complete', confirmed: { normalizedGroups: 1, repairedTabs: 2, outdatedGroups: 0 } } : {}),
      preview: {
        candidateGroups: 1,
        detachableNonNetSuiteTabs: 0,
        digest: 'B'.repeat(64),
        duplicateGroups: 1,
        fragmentedGroups: 1,
        groups: [{ bucketKey: '1000000:PROD', duplicate: true, fragmented: true, groupId: 50,
          ignoredTabs: 3, movableTabs: 1, tabCount: 17, title: '1000000 - PROD', windowId: 1 }],
        ignoredTabs: 3,
        movableTabs: 1,
        nonNetSuiteTabs: 3,
        scannedTabs: 17,
      },
    }));
    const { container, root } = await fixtureAwait(() => render(<PopupApp />));

    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'popup-tab-group-repair').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    const panel = getByTestId(container, 'popup-tab-group-repair-panel');
    expect(panel.textContent).toContain('1 fragmented');
    expect(panel.textContent).toContain('3 external');
    expect(panel.textContent).toContain('3 external tab(s) retained because this setting is off.');
    const repairLauncher = getByTestId(container, 'popup-tab-group-repair');
    expect(repairLauncher.getAttribute('aria-expanded')).toBe('true');

    await fixtureAwait(() => act(async () => {
      repairLauncher.click();
      await fixtureAwait(() => flush());
    }));
    expect(container.querySelector('[data-testid="popup-tab-group-repair-panel"]')).toBeNull();
    expect(repairLauncher.getAttribute('aria-expanded')).toBe('false');

    await fixtureAwait(() => act(async () => {
      repairLauncher.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));
    const reopenedPanel = getByTestId(container, 'popup-tab-group-repair-panel');
    const repair = [...reopenedPanel.querySelectorAll('button')]
      .find((button) => button.textContent === 'Repair')!;
    expect(repair.disabled).toBe(false);

    await fixtureAwait(() => act(async () => {
      repair.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));
    expect(browserMock.runtime.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      action: 'repair',
      detachNonNetSuiteTabs: false,
      expectedDigest: 'B'.repeat(64),
    }));
    expect(container.textContent).toContain('Confirmed: 2 tab(s) repaired; 1 fragmented group(s) normalized; 0 group(s) updated.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  describe.each(['options', 'popup'] as const)('%s tab-group repair boundary', (surface) => {
    beforeEach(() => {
      browserMock.storage.local.get.mockResolvedValue({
        featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
        featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'tab-grouping': true },
      });
      browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
        action: 'scan', correlationId: request.correlationId, ok: true,
        preview: repairPreviewFixture(), recoveryBlocked: false,
      }));
    });

    it.each(['complete', 'partial', 'uncertain', 'refused'] as const)('reports only confirmed counts for %s and permits outdated-only repair', async (outcome) => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        const run = getByTestId(container, runId) as HTMLButtonElement;
        expect(run.disabled).toBe(false);
        browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
          action: 'repair', correlationId: request.correlationId, ok: outcome === 'complete', outcome,
          confirmed: { repairedTabs: 2, normalizedGroups: 1, outdatedGroups: 1 },
          recoveryBlocked: outcome === 'uncertain',
          ...(outcome === 'complete' ? { preview: repairPreviewFixture() } : { error: 'PRIVATE RAW ERROR' }),
        }));
        await fixtureAwait(() => act(async () => { run.click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect(container.textContent).toContain('Confirmed: 2 tab(s) repaired; 1 fragmented group(s) normalized; 1 group(s) updated.');
        expect(container.textContent).not.toContain('PRIVATE RAW ERROR');
        if (outcome === 'complete') expect(container.textContent).toContain('Repair completed.');
        else {
          expect(run.disabled).toBe(true);
          expect(container.textContent).not.toContain('Repair completed.');
          expect(container.querySelector('[data-testid="tab-grouping-repair-summary"], .nsp-tab-repair-metrics')).toBeNull();
          expect(container.querySelector('[role="alert"]')?.textContent).toContain('Confirmed: 2');
        }
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(false);
        if (outcome === 'uncertain') expect(container.textContent).toContain('Further repair is blocked');
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('invalidates a successful preview after a malformed scan without exposing raw errors', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        browserMock.runtime.sendMessage.mockResolvedValue({ ok: true, preview: repairPreviewFixture(), error: 'PRIVATE RAW ERROR' });
        await fixtureAwait(() => act(async () => { getByTestId(container, scanId).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect(container.textContent).toContain('Unable to obtain a valid group scan.');
        expect(container.textContent).toContain('RaccoDeck returned an invalid scan response.');
        expect(container.textContent).not.toContain('PRIVATE RAW ERROR');
        expect(container.querySelector('[data-testid="tab-grouping-repair-summary"], .nsp-tab-repair-metrics')).toBeNull();
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('distinguishes an unreachable engine from an invalid scan response', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        browserMock.runtime.sendMessage.mockRejectedValue(new Error('PRIVATE RAW ERROR'));
        await fixtureAwait(() => act(async () => { getByTestId(container, scanId).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect(container.textContent).toContain('RaccoDeck could not reach the grouping engine.');
        expect(container.textContent).not.toContain('PRIVATE RAW ERROR');
        expect(container.textContent).not.toContain('RaccoDeck returned an invalid scan response.');
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('treats a lost repair response as uncertain, without inventing zero successful operations', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        browserMock.runtime.sendMessage.mockRejectedValue(new Error('PRIVATE RAW ERROR'));
        await fixtureAwait(() => act(async () => { getByTestId(container, runId).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect(container.textContent).toContain('The repair outcome is uncertain.');
        expect(container.textContent).not.toContain('Confirmed:');
        expect(container.textContent).not.toContain('PRIVATE RAW ERROR');
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(false);
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('blocks mutation during recovery but allows a fresh read-only scan to clear the block', async () => {
      browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
        action: 'scan', correlationId: request.correlationId, ok: true,
        preview: repairPreviewFixture(), recoveryBlocked: true,
      }));
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(false);
        browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
          action: 'scan', correlationId: request.correlationId, ok: true,
          preview: repairPreviewFixture(), recoveryBlocked: false,
        }));
        await fixtureAwait(() => act(async () => { getByTestId(container, scanId).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(false);
        expect(container.textContent).not.toContain('Further repair is blocked');
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('serializes same-turn clicks synchronously and clears the old preview while waiting', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      const pending = deferred<unknown>();
      let request: { action: string; correlationId: string } | undefined;
      browserMock.runtime.sendMessage.mockImplementation((value) => { request = value; return pending.promise; });
      const before = browserMock.runtime.sendMessage.mock.calls.length;
      try {
        await fixtureAwait(() => act(async () => {
          const scan = getByTestId(container, scanId);
          scan.click(); scan.click();
          await fixtureAwait(() => flush());
        }));
        expect(browserMock.runtime.sendMessage.mock.calls.length - before).toBe(1);
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect(container.querySelector('[data-testid="tab-grouping-repair-summary"], .nsp-tab-repair-metrics')).toBeNull();
        await fixtureAwait(() => act(async () => {
          pending.resolve({ action: request?.action, correlationId: request?.correlationId, ok: true, preview: repairPreviewFixture(), recoveryBlocked: false });
          await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
        }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(false);
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it.each(['disable', 'policy'] as const)('discards an in-flight scan when an external %s changes its context', async (change) => {
      let storageState = {
        featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
        featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'tab-grouping': true },
      };
      browserMock.storage.local.get.mockImplementation(async () => storageState);
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      const pending = deferred<unknown>();
      let request: { action: string; correlationId: string } | undefined;
      browserMock.runtime.sendMessage.mockImplementation((value) => { request = value; return pending.promise; });
      try {
        await fixtureAwait(() => act(async () => { getByTestId(container, scanId).click(); await fixtureAwait(() => flush()); }));
        storageState = { ...storageState,
          featureToggles: { 'tab-grouping': change !== 'disable' },
          featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: change === 'policy' } },
        };
        await fixtureAwait(() => act(async () => {
          for (const [listener] of browserMock.storage.onChanged.addListener.mock.calls) {
            (listener as (changes: Record<string, unknown>, area: string) => void)(
              change === 'disable' ? { featureToggles: {} } : { featureSettings: {} }, 'local');
          }
          await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
        }));
        await fixtureAwait(() => act(async () => {
          pending.resolve({ action: request?.action, correlationId: request?.correlationId, ok: true, preview: repairPreviewFixture(), recoveryBlocked: false });
          await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
        }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect(container.querySelector('[data-testid="tab-grouping-repair-summary"], .nsp-tab-repair-metrics')).toBeNull();
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(change === 'disable');
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('translates the repair preview and status without replacing the focused action', async () => {
      const { container, root, runId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        const run = getByTestId(container, runId) as HTMLButtonElement;
        run.focus();
        await fixtureAwait(() => act(async () => { await fixtureAwait(() => setLocalePreference('fr')); await fixtureAwait(() => flush()); }));
        expect(getByTestId(container, runId)).toBe(run);
        expect(run.textContent).toContain('Réparer');
        expect(document.activeElement).toBe(run);
        expect(container.textContent).toContain('groupe(s) candidat(s)');
        expect(run.disabled).toBe(false);
      } finally {
        await fixtureAwait(() => act(async () => root.unmount()));
        await fixtureAwait(() => setLocalePreference('en'));
      }
    });

    it('invalidates before a failed storage re-read can preserve or dispatch the old repair', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      try {
        const callsBefore = browserMock.runtime.sendMessage.mock.calls.length;
        browserMock.storage.local.get.mockRejectedValue(new Error('PRIVATE STORAGE ERROR'));
        await fixtureAwait(() => act(async () => {
          // The DOM has not rendered disabled yet. The imperative lock must
          // already reject a click in the same notification turn.
          for (const [listener] of browserMock.storage.onChanged.addListener.mock.calls) {
            (listener as (changes: Record<string, unknown>, area: string) => void)({ featureSettings: {} }, 'local');
          }
          getByTestId(container, runId).click();
          expect(browserMock.runtime.sendMessage.mock.calls.length).toBe(callsBefore);
          await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
        }));
        expect(container.querySelector('[data-testid="tab-grouping-repair-summary"], .nsp-tab-repair-metrics')).toBeNull();
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(true);
        expect(container.textContent).toContain('Tab Grouping settings could not be verified.');
        expect(container.textContent).not.toContain('PRIVATE STORAGE ERROR');
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('ignores an older settings response arriving after the latest policy was verified', async () => {
      const { container, root, scanId, runId } = await fixtureAwait(() => renderRepairSurface(surface));
      const older = deferred<Record<string, unknown>>();
      const state = {
        featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'tab-grouping': true },
        featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: true } },
      };
      const notifySettings = () => {
        for (const [listener] of browserMock.storage.onChanged.addListener.mock.calls) {
          (listener as (changes: Record<string, unknown>, area: string) => void)({ featureSettings: {} }, 'local');
        }
      };
      try {
        browserMock.storage.local.get.mockImplementation(() => older.promise);
        await fixtureAwait(() => act(async () => { notifySettings(); await fixtureAwait(() => flush()); }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        browserMock.storage.local.get.mockResolvedValue(state);
        await fixtureAwait(() => act(async () => { notifySettings(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        await fixtureAwait(() => act(async () => {
          older.resolve({ ...state, featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } } });
          await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
        }));
        await fixtureAwait(() => act(async () => { getByTestId(container, scanId).click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
        expect(browserMock.runtime.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
          action: 'scan', detachNonNetSuiteTabs: true,
        }));
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(false);
      } finally { await fixtureAwait(() => act(async () => root.unmount())); }
    });

    it('bounds a repair wait, keeps the outcome uncertain and ignores late success without replay', async () => {
      const { container, root, runId, scanId } = await fixtureAwait(() => renderRepairSurface(surface));
      const pending = deferred<unknown>();
      let correlationId = '';
      browserMock.runtime.sendMessage.mockImplementation((request) => { correlationId = request.correlationId; return pending.promise; });
      vi.useFakeTimers();
      try {
        const callsBefore = browserMock.runtime.sendMessage.mock.calls.length;
        await fixtureAwait(() => act(async () => { getByTestId(container, runId).click(); await fixtureAwait(() => Promise.resolve()); }));
        expect(vi.getTimerCount()).toBe(1);
        await fixtureAwait(() => act(async () => { await fixtureAwait(() => vi.advanceTimersByTimeAsync(TAB_GROUPING_REPAIR_TIMEOUT_MS)); }));
        expect(vi.getTimerCount()).toBe(0);
        expect(container.textContent).toContain('The repair outcome is uncertain.');
        expect(container.textContent).toContain('Further repair is blocked');
        expect(container.textContent).not.toContain('Confirmed:');
        expect((getByTestId(container, scanId) as HTMLButtonElement).disabled).toBe(false);
        expect((getByTestId(container, runId) as HTMLButtonElement).disabled).toBe(true);
        await fixtureAwait(() => act(async () => {
          pending.resolve({ action: 'repair', correlationId, ok: true, outcome: 'complete',
            confirmed: { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 },
            preview: repairPreviewFixture(), recoveryBlocked: false });
          await fixtureAwait(() => Promise.resolve()); await fixtureAwait(() => Promise.resolve());
        }));
        expect(container.textContent).toContain('The repair outcome is uncertain.');
        expect(container.textContent).not.toContain('Repair completed.');
        expect(browserMock.runtime.sendMessage.mock.calls.length - callsBefore).toBe(1);
      } finally {
        await fixtureAwait(() => act(async () => root.unmount()));
        vi.useRealTimers();
      }
    });

    it('releases its pending request when unmounted and never renders a late response', async () => {
      const { container, root, runId } = await fixtureAwait(() => renderRepairSurface(surface));
      const pending = deferred<unknown>();
      let correlationId = '';
      browserMock.runtime.sendMessage.mockImplementation((request) => { correlationId = request.correlationId; return pending.promise; });
      let unmounted = false;
      vi.useFakeTimers();
      try {
        const callsBefore = browserMock.runtime.sendMessage.mock.calls.length;
        await fixtureAwait(() => act(async () => { getByTestId(container, runId).click(); await fixtureAwait(() => Promise.resolve()); }));
        expect(vi.getTimerCount()).toBe(1);
        await fixtureAwait(() => act(async () => { root.unmount(); unmounted = true; await fixtureAwait(() => Promise.resolve()); }));
        expect(vi.getTimerCount()).toBe(0);
        await fixtureAwait(() => act(async () => {
          pending.resolve({ action: 'repair', correlationId, ok: true, outcome: 'complete',
            confirmed: { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 },
            preview: repairPreviewFixture(), recoveryBlocked: false });
          await fixtureAwait(() => Promise.resolve()); await fixtureAwait(() => Promise.resolve());
        }));
        expect(container.childElementCount).toBe(0);
        expect(browserMock.runtime.sendMessage.mock.calls.length - callsBefore).toBe(1);
      } finally {
        if (!unmounted) await fixtureAwait(() => act(async () => root.unmount()));
        vi.useRealTimers();
      }
    });
  });

  it('cancels the popup repair wait when its card closes, and reopening scans without replaying repair', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'tab-grouping': true },
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
    });
    const scanResponse = (request: { correlationId: string }) => ({
      action: 'scan', correlationId: request.correlationId, ok: true,
      preview: repairPreviewFixture(), recoveryBlocked: false,
    });
    browserMock.runtime.sendMessage.mockImplementation(async (request) => scanResponse(request));
    const { container, root, runId } = await fixtureAwait(() => renderRepairSurface('popup'));
    const pending = deferred<unknown>();
    browserMock.runtime.sendMessage.mockImplementation(() => pending.promise);
    vi.useFakeTimers();
    try {
      await fixtureAwait(() => act(async () => { getByTestId(container, runId).click(); await fixtureAwait(() => Promise.resolve()); }));
      expect(vi.getTimerCount()).toBe(1);
      await fixtureAwait(() => act(async () => {
        container.querySelector<HTMLButtonElement>('.nsp-tab-repair-close')!.click();
        await fixtureAwait(() => Promise.resolve()); await fixtureAwait(() => Promise.resolve());
      }));
      expect(vi.getTimerCount()).toBe(0);
      expect(container.querySelector('[data-testid="popup-tab-group-repair-panel"]')).toBeNull();
      browserMock.runtime.sendMessage.mockImplementation(async (request) => scanResponse(request));
      await fixtureAwait(() => act(async () => { getByTestId(container, 'popup-tab-group-repair').click(); await fixtureAwait(() => Promise.resolve()); await fixtureAwait(() => Promise.resolve()); }));
      expect(browserMock.runtime.sendMessage.mock.calls.map(([request]) => request.action)).toEqual(['scan', 'repair', 'scan']);
      await fixtureAwait(() => act(async () => { pending.resolve({ ok: true }); await fixtureAwait(() => Promise.resolve()); }));
      expect(container.textContent).not.toContain('Repair completed.');
    } finally {
      await fixtureAwait(() => act(async () => root.unmount()));
      vi.useRealTimers();
    }
  });

  it('keeps a partial repair result visible when another popup action completes during the repair', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: { 'tab-grouping': true },
      featureSettings: { 'tab-grouping': { detachNonNetSuiteTabs: false } },
    });
    browserMock.runtime.sendMessage.mockImplementation(async (request) => ({
      action: 'scan', correlationId: request.correlationId, ok: true,
      preview: repairPreviewFixture(), recoveryBlocked: false,
    }));
    const { container, root, runId } = await fixtureAwait(() => renderRepairSurface('popup'));
    const pending = deferred<unknown>();
    let correlationId = '';
    browserMock.runtime.sendMessage.mockImplementation((request) => { correlationId = request.correlationId; return pending.promise; });
    try {
      await fixtureAwait(() => act(async () => { getByTestId(container, runId).click(); await fixtureAwait(() => flush()); }));
      await fixtureAwait(() => act(async () => {
        getByTestId(container, 'popup-temporary-page-bypass').click();
        await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
      }));
      expect(container.textContent).toContain('RaccoDeck paused on this page until reload.');
      await fixtureAwait(() => act(async () => {
        pending.resolve({ action: 'repair', correlationId, ok: false, outcome: 'partial',
          confirmed: { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 },
          error: 'operation-failed', recoveryBlocked: false });
        await fixtureAwait(() => flush()); await fixtureAwait(() => flush());
      }));
      const repairStatus = getByTestId(container, 'popup-tab-repair-status');
      expect(repairStatus.getAttribute('role')).toBe('alert');
      expect(repairStatus.textContent).toContain('Repair partially completed.');
      expect(repairStatus.textContent).toContain('Confirmed: 1 tab(s) repaired;');
      expect(container.textContent).toContain('RaccoDeck paused on this page until reload.');
      await fixtureAwait(() => act(async () => { await fixtureAwait(() => setLocalePreference('fr')); await fixtureAwait(() => flush()); }));
      expect(getByTestId(container, 'popup-tab-repair-status')).toBe(repairStatus);
      expect(repairStatus.textContent).toContain('Réparation partielle.');
      expect(repairStatus.textContent).toContain('Confirmé : 1 onglet(s) réparés');
    } finally {
      await fixtureAwait(() => act(async () => root.unmount()));
      await fixtureAwait(() => setLocalePreference('en'));
    }
  });

  it('refreshes side panel toggles after an external storage change', async () => {
    let storageState: Record<string, unknown> = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'field-id-overlay': true },
    };
    browserMock.storage.local.get.mockImplementation(async () => storageState);

    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));
    const toggle = getByTestId(container, 'sidepanel-feature-toggle-field-id-overlay');
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    const storageListener = browserMock.storage.onChanged.addListener.mock.calls.at(-1)?.[0] as
      | ((changes: Record<string, unknown>, area: string) => void)
      | undefined;
    expect(storageListener).toBeTypeOf('function');
    storageState = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'field-id-overlay': false },
    };

    await fixtureAwait(() => act(async () => {
      storageListener?.({ featureToggles: {} }, 'local');
    }));
    await fixtureAwait(() => waitForCondition(
      () => container.querySelector('[data-testid="sidepanel-feature-toggle-field-id-overlay"]')?.getAttribute('aria-checked') !== 'true',
      'The side panel did not converge to the externally disabled toggle state.',
    ));

    // A disabled, non-recommended module can leave the bounded preview list.
    expect(container.querySelector('[data-testid="sidepanel-feature-toggle-field-id-overlay"]')?.getAttribute('aria-checked')).not.toBe('true');

    await fixtureAwait(() => act(async () => root.unmount()));
    expect(browserMock.storage.onChanged.removeListener).toHaveBeenCalledWith(storageListener);
  });

  it('renders the accepted three-module pause count in English and French without changing active IDs or feature preferences', async () => {
    const activeIds = ['color-theme', 'contextual-actions-toolbar', 'role-account-switcher'];
    const storedPreferences = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: Object.fromEntries(featureRegistry.map((feature) => [feature.id, activeIds.includes(feature.id)])),
      featureSettings: { 'color-theme': { themeMode: 'dark', themePalette: 'graphite' } },
    };
    browserMock.storage.local.get.mockImplementation(async () => structuredClone(storedPreferences));
    browserMock.tabs.sendMessage.mockImplementationOnce(async (_tabId, message) => ({
      correlationId: message.correlationId,
      disabledCount: 3,
      frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
      ok: true,
      operation: message.operation,
      schemaVersion: TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
      source: TEMPORARY_PAGE_BYPASS_SOURCE,
    }));
    const native = document.createElement('input');
    native.setAttribute('value', 'Anonymous page memo 092');
    document.body.append(native);
    const nativeBefore = native.outerHTML;
    const { container, root } = await fixtureAwait(() => render(<PopupApp />));
    const preferencesBefore = await fixtureAwait(() => getFeaturePreferencesSnapshot());
    expect(Object.entries(preferencesBefore.toggles).filter(([, enabled]) => enabled).map(([id]) => id).sort()).toEqual(activeIds);
    const renderedActiveIds = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid^="popup-feature-availability-"]'),
      (row) => row.dataset.testid!.replace('popup-feature-availability-', ''));
    const rowsBefore = renderedActiveIds();
    expect([...rowsBefore].sort()).toEqual(activeIds);
    const pause = getByTestId(container, 'popup-temporary-page-bypass');

    try {
      await fixtureAwait(() => act(async () => {
        pause.click();
        await fixtureAwait(() => flush());
        await fixtureAwait(() => flush());
      }));

      expect(browserMock.tabs.sendMessage).toHaveBeenCalledTimes(1);
      expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
        11,
        expect.objectContaining({
          expectedUrl: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
          frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
          operation: 'pause',
          schemaVersion: TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
          source: TEMPORARY_PAGE_BYPASS_SOURCE,
          type: TEMPORARY_PAGE_BYPASS_MESSAGE,
        }),
        { frameId: 0 },
      );
      expect(browserMock.tabs.query).toHaveBeenLastCalledWith({ active: true, currentWindow: true });
      expect(browserMock.tabs.query.mock.invocationCallOrder.at(-1)!).toBeLessThan(browserMock.tabs.sendMessage.mock.invocationCallOrder[0]);
      expect(browserMock.storage.local.set).not.toHaveBeenCalled();
      const status = container.querySelector<HTMLElement>('.nsp-status');
      expect(status?.textContent).toBe('RaccoDeck paused on this page until reload. 3 active modules disabled.');
      expect(await fixtureAwait(() => getFeaturePreferencesSnapshot())).toEqual(preferencesBefore);
      expect(renderedActiveIds()).toEqual(rowsBefore);
      expect(native.outerHTML).toBe(nativeBefore);
      expect(native.value).toBe('Anonymous page memo 092');

      await fixtureAwait(() => act(async () => { await fixtureAwait(() => setLocalePreference('fr')); await fixtureAwait(() => flush()); }));
      expect(container.querySelector('.nsp-status')).toBe(status);
      expect(status?.textContent).toBe('RaccoDeck en pause sur cette page jusqu’au rechargement. 3 modules actifs désactivés.');
      expect(getByTestId(container, 'popup-temporary-page-bypass')).toBe(pause);
      expect(browserMock.tabs.sendMessage).toHaveBeenCalledTimes(1);
      expect(await fixtureAwait(() => getFeaturePreferencesSnapshot())).toEqual(preferencesBefore);
      expect(renderedActiveIds()).toEqual(rowsBefore);
      expect(browserMock.storage.local.set.mock.calls.map(([items]) => items)).toEqual([{ uiLanguagePreference: 'fr' }]);
      expect(native.outerHTML).toBe(nativeBefore);
      expect(native.value).toBe('Anonymous page memo 092');
    } finally {
      await fixtureAwait(() => act(async () => root.unmount()));
      await fixtureAwait(() => setLocalePreference('en'));
      native.remove();
    }
  });

  it('renders a side panel-specific shell with refresh and richer active module rows', async () => {
    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    expect(container.textContent).toContain('Side Panel');
    expect(getByTestId(container, 'sidepanel-refresh-context')).toBeInstanceOf(HTMLButtonElement);
    expect(getByTestId(container, 'sidepanel-close')).toBeInstanceOf(HTMLButtonElement);
    expect(container.querySelector('.nsp-module-copy small')?.textContent).toMatch(
      /Record Editing|Navigation|Saved Searches|Developer Tools|QoL|Quality of Life/,
    );

    const activatedListener = browserMock.tabs.onActivated.addListener.mock.calls.at(-1)?.[0];
    const updatedListener = browserMock.tabs.onUpdated.addListener.mock.calls.at(-1)?.[0];
    expect(activatedListener).toBeTypeOf('function');
    expect(updatedListener).toBeTypeOf('function');

    await fixtureAwait(() => act(async () => root.unmount()));

    expect(browserMock.tabs.onActivated.removeListener).toHaveBeenCalledWith(activatedListener);
    expect(browserMock.tabs.onUpdated.removeListener).toHaveBeenCalledWith(updatedListener);
  });

  it('closes the persistent side panel from the side panel header when supported', async () => {
    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'sidepanel-close').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.sidePanel.close).toHaveBeenCalledWith({ tabId: 11 });
    expect(container.textContent).toContain('Side panel closed.');
    expect(getByTestId(container, 'sidepanel-close').getAttribute('aria-busy')).toBe('false');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('closes the Firefox sidebar directly from the side panel header', async () => {
    const chromeClose = browserMock.sidePanel.close;
    const firefoxClose = vi.fn(async () => undefined);
    Reflect.deleteProperty(browserMock.sidePanel, 'close');
    Reflect.set(browserMock, 'sidebarAction', { close: firefoxClose });

    try {
      const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

      await fixtureAwait(() => act(async () => {
        getByTestId(container, 'sidepanel-close').click();
        await fixtureAwait(() => flush());
        await fixtureAwait(() => flush());
      }));

      expect(firefoxClose).toHaveBeenCalledWith();
      expect(container.textContent).toContain('Side panel closed.');
      await fixtureAwait(() => act(async () => root.unmount()));
    } finally {
      Reflect.deleteProperty(browserMock, 'sidebarAction');
      Reflect.set(browserMock.sidePanel, 'close', chromeClose);
    }
  });

  it('hides the custom close action when the browser has no close API', async () => {
    const chromeClose = browserMock.sidePanel.close;
    Reflect.deleteProperty(browserMock.sidePanel, 'close');

    try {
      const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

      expect(container.querySelector('[data-testid="sidepanel-close"]')).toBeNull();
      expect(getByTestId(container, 'sidepanel-refresh-context')).toBeInstanceOf(HTMLButtonElement);
      await fixtureAwait(() => act(async () => root.unmount()));
    } finally {
      Reflect.set(browserMock.sidePanel, 'close', chromeClose);
    }
  });

  it('locks the side panel shell outside a logged-in NetSuite tab', async () => {
    browserMock.tabs.query.mockResolvedValueOnce([
      {
        id: 22,
        title: 'Extensions',
        url: 'vivaldi://extensions',
      },
    ]);

    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    expect(container.textContent).toContain('Side Panel');
    expect(container.textContent).toContain('Not NetSuite');
    expect(container.textContent).toContain('Open a logged-in NetSuite page to use the side panel.');
    expect(container.textContent).not.toContain('Page modules');
    expect(container.querySelector('[data-testid="popup-open-command-center"]')).toBeNull();
    expect(container.querySelector('[data-testid^="sidepanel-feature-toggle-"]')).toBeNull();

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('opens the persistent side panel explicitly for the active tab', async () => {
    const { container, root } = await fixtureAwait(() => render(<PopupApp />));

    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'popup-open-side-panel').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.sidePanel.setOptions).toHaveBeenCalledWith({
      tabId: 11,
      path: 'sidepanel.html',
      enabled: true,
    });
    expect(browserMock.sidePanel.open).toHaveBeenCalledWith({ tabId: 11 });
    expect(container.textContent).toContain('Side panel opened for this tab.');
    expect(closeWindowMock).toHaveBeenCalledTimes(1);

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('refreshes the persistent side panel context on demand', async () => {
    browserMock.tabs.query
      .mockResolvedValueOnce([
        {
          id: 11,
          title: 'Account - NetSuite',
          url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 12,
          title: 'Oracle Help Center',
          url: 'https://docs.oracle.com/',
        },
      ]);

    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    expect(container.textContent).toContain('Account - NetSuite');

    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'sidepanel-refresh-context').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.tabs.query).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Oracle Help Center');
    expect(container.textContent).toContain('Active tab refreshed.');
    expect(container.textContent).toContain('Not NetSuite');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('refreshes the persistent side panel when the active browser tab changes', async () => {
    let activatedListener: (() => void) | undefined;
    browserMock.tabs.onActivated.addListener.mockImplementationOnce((callback: () => void) => {
      activatedListener = callback;
    });
    browserMock.tabs.query
      .mockResolvedValueOnce([
        {
          id: 11,
          title: 'Account - NetSuite',
          url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 13,
          title: 'Customer - NetSuite',
          url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=42',
        },
      ]);

    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    expect(container.textContent).toContain('Account - NetSuite');
    expect(activatedListener).toBeTypeOf('function');

    await fixtureAwait(() => act(async () => {
      activatedListener?.();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.tabs.query).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Customer - NetSuite');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('ignores an obsolete active-tab hydration that resolves after a newer browser event', async () => {
    let activatedListener: (() => void) | undefined;
    const firstQuery = deferred<Array<{ id: number; title: string; url: string }>>();
    const secondQuery = deferred<Array<{ id: number; title: string; url: string }>>();
    browserMock.tabs.onActivated.addListener.mockImplementationOnce((callback: () => void) => {
      activatedListener = callback;
    });
    browserMock.tabs.query
      .mockImplementationOnce(() => firstQuery.promise)
      .mockImplementationOnce(() => secondQuery.promise);

    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));
    expect(activatedListener).toBeTypeOf('function');

    await fixtureAwait(() => act(async () => {
      activatedListener?.();
      secondQuery.resolve([
        {
          id: 13,
          title: 'Customer - NetSuite',
          url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=42',
        },
      ]);
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));
    expect(container.textContent).toContain('Customer - NetSuite');

    await fixtureAwait(() => act(async () => {
      firstQuery.resolve([
        {
          id: 11,
          title: 'Account - NetSuite',
          url: 'https://td3050000.app.netsuite.com/app/accounting/account/account.nl?id=2181&e=T',
        },
      ]);
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(container.textContent).toContain('Customer - NetSuite');
    expect(container.textContent).not.toContain('Account - NetSuite');
    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('toggles applicable side panel modules without leaving the panel', async () => {
    let storageState: Record<string, unknown> = {
      featureToggleMigrationVersion: 1,
      featureToggles: { 'field-id-overlay': true },
    };
    browserMock.storage.local.get.mockImplementation(async () => storageState);
    browserMock.storage.local.set.mockImplementation(async (...args: unknown[]) => {
      const updates = (args[0] ?? {}) as Record<string, unknown>;
      storageState = { ...storageState, ...updates };
    });
    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));
    const toggle = getByTestId(container, 'sidepanel-feature-toggle-field-id-overlay') as HTMLButtonElement;

    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    await fixtureAwait(() => act(async () => {
      toggle.click();
    }));
    await fixtureAwait(() => waitForCondition(
      () =>
        container.querySelector('[data-testid="sidepanel-feature-toggle-field-id-overlay"]')?.getAttribute('aria-checked') !== 'true'
        && container.textContent?.includes('disabled for matching NetSuite pages.') === true,
      'The side panel did not converge after disabling the module.',
    ));

    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureToggles: expect.objectContaining({ 'field-id-overlay': false }),
      }),
    );
    expect(
      container.querySelector('[data-testid="sidepanel-feature-toggle-field-id-overlay"]')?.getAttribute('aria-checked'),
    ).not.toBe('true');
    expect(container.textContent).toContain('disabled for matching NetSuite pages.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('routes quick record admin actions through the central NetSuite launch boundary', async () => {
    const { container, root } = await fixtureAwait(() => render(<PopupApp surface="sidepanel" />));

    expect(container.textContent).toContain('Record admin');
    expect(container.textContent).toContain('2181');
    browserMock.tabs.create.mockClear();

    await fixtureAwait(() => act(async () => {
      Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-record-actions button'))
        .find((button) => button.textContent?.includes('Edit'))
        ?.click();
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.tabs.create).toHaveBeenCalledWith({
      url: expect.stringContaining('e=T'),
    });

    browserMock.storage.local.set.mockClear();
    confirmMock.mockClear();
    await fixtureAwait(() => act(async () => {
      container.querySelector<HTMLButtonElement>('.nsp-record-actions button.is-write')?.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({
        activateIfDisabled: true,
        expectedUrl: expect.stringContaining('td3050000.app.netsuite.com'),
        featureId: 'record-editor-power-mode',
      }),
      { frameId: 0 },
    );
    expect(confirmMock).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Power Mode');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('refreshes Options toggles and settings after an external storage change', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    let storageState: Record<string, unknown> = {
      featureSettings: { 'color-theme': { themePalette: 'graphite' } },
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'command-palette': false },
    };
    browserMock.storage.local.get.mockImplementation(async () => storageState);

    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const commandToggle = getByTestId(container, 'options-feature-toggle-command-palette');
    const palette = getByTestId(container, 'options-setting-color-theme-themePalette') as HTMLSelectElement;
    expect(commandToggle.getAttribute('aria-checked')).toBe('false');
    expect(palette.value).toBe('graphite');

    const storageListener = browserMock.storage.onChanged.addListener.mock.calls.at(-1)?.[0] as
      | ((changes: Record<string, unknown>, area: string) => void)
      | undefined;
    expect(storageListener).toBeTypeOf('function');
    storageState = {
      featureSettings: { 'color-theme': { themePalette: 'warm' } },
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'command-palette': true },
    };

    await fixtureAwait(() => act(async () => {
      storageListener?.({ featureSettings: {}, featureToggles: {} }, 'local');
    }));
    await fixtureAwait(() => waitForCondition(
      () => commandToggle.getAttribute('aria-checked') === 'true' && palette.value === 'warm',
      'Options did not converge to the externally updated toggles and settings.',
    ));

    expect(commandToggle.getAttribute('aria-checked')).toBe('true');
    expect(palette.value).toBe('warm');

    await fixtureAwait(() => act(async () => root.unmount()));
    expect(browserMock.storage.onChanged.removeListener).toHaveBeenCalledWith(storageListener);
  }, 45_000);

  it('uses human-readable module filter labels in Options', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const filters = Array.from(container.querySelectorAll('.nsp-filter-bar button')).map((button) => button.textContent);

    expect(filters).toContain('Read-only');
    expect(filters).toContain('Automatic');
    expect(filters).not.toContain('auto');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('hides legacy global privilege controls in Options', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));

    expect(container.querySelector('[data-testid="options-write-power-mode-toggle"]')).toBeNull();
    expect(container.querySelector('[data-testid="options-high-risk-mode-power-user"]')).toBeNull();
    expect(container.querySelector('[data-testid="options-write-power-mode-indicator-toggle"]')).toBeNull();
    expect(container.querySelector('[data-testid="pii-redaction-toggle"]')).toBeNull();
    expect(container.textContent).not.toContain('Standard keeps write, destructive, debug, and session modules locked.');
    expect(container.textContent).not.toContain('PII Redaction');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('requires one simple consent for every privileged feature activation and none for deactivation', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const consentFeatureIds = [
      'record-editor-power-mode',
      'bulk-admin-studio',
      'session-browser-studio',
      'suite-runner-gated',
    ];

    browserMock.storage.local.set.mockClear();
    confirmMock.mockReturnValue(false);
    for (const featureId of consentFeatureIds) {
      await fixtureAwait(() => act(async () => {
        getByTestId(container, `options-feature-toggle-${featureId}`).click();
        await fixtureAwait(() => flush());
      }));
    }

    expect(confirmMock).toHaveBeenCalledTimes(consentFeatureIds.length);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    confirmMock.mockReturnValue(true);
    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'options-feature-toggle-record-editor-power-mode').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureToggles: expect.objectContaining({
          'command-palette': true,
          'record-editor-power-mode': true,
        }),
      }),
    );
    expect(confirmMock).toHaveBeenCalledTimes(consentFeatureIds.length + 1);

    confirmMock.mockClear();
    await fixtureAwait(() => act(async () => {
      getByTestId(container, 'options-feature-toggle-record-editor-power-mode').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));
    expect(confirmMock).not.toHaveBeenCalled();

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 30_000);

  it('renders a global bulk toggle that enables all modules', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(container, 'options-global-safe-toggle') as HTMLButtonElement;
    const disclosure = getByTestId(container, 'options-global-bulk-disclosure') as HTMLDetailsElement;
    expect(disclosure.open).toBe(false);
    expect(toggle.closest('details')).toBe(disclosure);
    await fixtureAwait(() => act(async () => {
      disclosure.open = true;
      disclosure.dispatchEvent(new Event('toggle'));
      await fixtureAwait(() => flush());
    }));

    expect(container.textContent).toContain('Bulk module toggles');
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.textContent).toMatch(/Off|Mixed/);

    await fixtureAwait(() => act(async () => {
      toggle.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    const lastSetCall = browserMock.storage.local.set.mock.calls.at(-1) as
      | [{ featureToggles?: Record<string, boolean> }]
      | undefined;
    const setPayload = lastSetCall?.[0] ?? {};
    expect(setPayload.featureToggles).toBeTruthy();
    expect(setPayload.featureToggles?.['command-palette']).toBe(true);
    expect(setPayload.featureToggles?.['field-id-overlay']).toBe(true);
    expect(setPayload.featureToggles?.['record-editor-power-mode']).toBe(true);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(getByTestId(container, 'options-bulk-toggle-status').textContent).toContain('Saved module updates.');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('excludes Chromium-only modules and permissions from Firefox bulk activation', async () => {
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    browserMock.runtime.getManifest.mockReturnValue({
      optional_permissions: [],
      permissions: ['storage', 'contextMenus'],
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const tabGroupingToggle = getByTestId(
      container,
      'options-feature-toggle-tab-grouping',
    ) as HTMLButtonElement;

    await fixtureAwait(() => waitForCondition(
      () => tabGroupingToggle.textContent?.includes('Unavailable') === true,
      'Firefox compatibility state was not rendered.',
    ));

    expect(tabGroupingToggle.disabled).toBe(true);
    expect(getByTestId(container, 'options-feature-tab-grouping').textContent)
      .toContain('unavailable in this browser');

    await fixtureAwait(() => act(async () => {
      const disclosure = getByTestId(container, 'options-global-bulk-disclosure') as HTMLDetailsElement;
      expect(disclosure.open).toBe(false);
      disclosure.open = true;
      disclosure.dispatchEvent(new Event('toggle'));
      getByTestId(container, 'options-global-safe-toggle').click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.permissions.request).not.toHaveBeenCalled();
    expect(browserMock.permissions.request).not.toHaveBeenCalledWith({
      permissions: expect.arrayContaining(['tabGroups']),
    });
    const lastSetCall = browserMock.storage.local.set.mock.calls.at(-1) as
      | [{ featureToggles?: Record<string, boolean> }]
      | undefined;
    expect(lastSetCall?.[0].featureToggles?.['tab-grouping']).not.toBe(true);
    expect(lastSetCall?.[0].featureToggles?.['browser-context-menu']).toBe(true);

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders subgroup bulk toggles scoped to the selected feature group', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(container, 'options-group-toggle-record-editing') as HTMLButtonElement;

    expect(container.textContent).toContain('Record Editing');
    expect(toggle.getAttribute('role')).toBe('switch');

    await fixtureAwait(() => act(async () => {
      toggle.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    const lastSetCall = browserMock.storage.local.set.mock.calls.at(-1) as
      | [{ featureToggles?: Record<string, boolean> }]
      | undefined;
    const setPayload = lastSetCall?.[0] ?? {};
    const recordFieldFeatureIds = featureRegistry
      .filter((feature) => feature.groupKey === 'record-editing')
      .map((feature) => feature.id);

    for (const featureId of recordFieldFeatureIds) {
      expect(setPayload.featureToggles?.[featureId], featureId).toBe(true);
    }
    expect(setPayload.featureToggles?.['saved-search-exporter']).toBe(false);
    expect(setPayload.featureToggles?.['record-editor-power-mode']).toBe(true);
    expect(confirmMock).toHaveBeenCalledTimes(1);

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders and persists the Color Theme palette setting', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-color-theme') as HTMLDetailsElement;
    const mode = getByTestId(container, 'options-setting-color-theme-themeMode') as HTMLSelectElement;
    const palette = getByTestId(container, 'options-setting-color-theme-themePalette') as HTMLSelectElement;

    row.open = true;
    expect(mode.value).toBe('system');
    expect(palette.value).toBe('graphite');
    expect(Array.from(palette.options).map((option) => option.textContent)).toEqual([
      'Graphite',
      'Graphite Light',
      'Redwood Graphite',
      'Redwood Graphite Light',
      'Slate Mist',
      'Slate Mist Light',
      'Amber Console',
      'Amber Console Light',
      'Warm',
      'Warm Light',
      'High contrast',
      'High contrast Light',
    ]);
    expect(row.textContent).toContain('Theme palette');
    expect(container.textContent).toContain('Theme Studio');

    await fixtureAwait(() => act(async () => {
      palette.value = 'warm';
      palette.dispatchEvent(new Event('change', { bubbles: true }));
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureSettings: expect.objectContaining({
          'color-theme': expect.objectContaining({ themePalette: 'warm' }),
        }),
      }),
    );

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders the default-off RaccoDeck Quick Actions module in Options', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-contextual-actions-toolbar') as HTMLDetailsElement;
    const toggle = getByTestId(container, 'options-feature-toggle-contextual-actions-toolbar');

    expect(row.textContent).toContain('RaccoDeck Quick Actions');
    expect(row.textContent).toContain('Adds a contextual RaccoDeck action button beside NetSuite page actions.');
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('marks configurable module rows with a settings affordance and expandable chevron', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const configurableRow = getByTestId(container, 'options-feature-color-theme') as HTMLDetailsElement;
    const quickActionsRow = getByTestId(container, 'options-feature-contextual-actions-toolbar') as HTMLDetailsElement;
    const badge = getByTestId(container, 'options-feature-settings-badge-color-theme');
    const chevron = getByTestId(container, 'options-feature-chevron-color-theme');

    expect(badge.textContent).toContain('4 settings');
    expect(badge.getAttribute('aria-label')).toBe('This module has additional settings');
    expect(badge.getAttribute('title')).toBe('This module has additional settings');
    expect(quickActionsRow.querySelector('[data-testid="options-feature-settings-badge-contextual-actions-toolbar"]')).toBeNull();
    expect(chevron.getAttribute('data-state')).toBe('closed');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-feature-row[open] .nsp-feature-chevron svg');

    await fixtureAwait(() => act(async () => {
      configurableRow.open = true;
      configurableRow.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(chevron.getAttribute('data-state')).toBe('open');
    expect(configurableRow.textContent).toContain('Module settings');
    expect(getByTestId(configurableRow, 'options-setting-color-theme-themePalette')).toBeInstanceOf(HTMLSelectElement);
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-setting-row');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-settings-grid { display: grid; gap: 9px; max-width: none; width: 100%; }');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-setting-row.is-multiline { align-items: start; grid-template-columns: minmax(180px, 320px) minmax(0, 1fr); }');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('keeps editable module settings focused and saves their final value on blur', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-fixed-sublist-headers') as HTMLDetailsElement;

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const input = getByTestId(
      row,
      'options-setting-fixed-sublist-headers-navigationPixelHeight',
    ) as HTMLInputElement;
    browserMock.storage.local.set.mockClear();
    input.focus();

    await fixtureAwait(() => act(async () => {
      input.value = '2';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('2');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await fixtureAwait(() => act(async () => {
      input.value = '28';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('28');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await fixtureAwait(() => act(async () => {
      input.blur();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureSettings: expect.objectContaining({
          'fixed-sublist-headers': expect.objectContaining({ navigationPixelHeight: 28 }),
        }),
      }),
    );
    expect(input.value).toBe('28');
    expect(getByTestId(container, 'options-feature-status-fixed-sublist-headers').textContent)
      .toContain('Saved.');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders account switcher grouping studio with guided import/export controls', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-role-account-switcher') as HTMLDetailsElement;

    expect(getByTestId(row, 'options-feature-settings-badge-role-account-switcher').textContent).toContain('3 settings');

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(row.querySelector('[data-testid$="placementMode"]')).toBeNull();
    expect(getByTestId(row, 'options-setting-role-account-switcher-configJson')).toBeInstanceOf(HTMLTextAreaElement);
    expect(getByTestId(row, 'account-switcher-grouping-studio')).toBeInstanceOf(HTMLElement);
    expect(row.textContent).toContain('Grouping Studio');
    expect(row.textContent).toContain('Save config');
    expect(row.textContent).toContain('Use detected');
    expect(row.textContent).toContain('Categories');
    expect(row.textContent).toContain('Groups');
    expect(row.textContent).toContain('Accounts & aliases');
    const exactAccountId = row.querySelector<HTMLInputElement>('input[aria-label="Account ID for exact alias"]')!;
    const exactAlias = row.querySelector<HTMLInputElement>('input[aria-label="Exact account alias"]')!;
    expect(exactAccountId).toBeInstanceOf(HTMLInputElement);
    expect(exactAlias).toBeInstanceOf(HTMLInputElement);
    browserMock.storage.local.set.mockClear();

    await fixtureAwait(() => act(async () => {
      browserMock.storage.local.get.mockResolvedValue({
        [ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY]: [{
          accountId: '5187280_SB1', capturedAt: Date.now(), environmentLabel: 'SB1',
          groupKey: 'account-5187280', groupLabel: 'Dex Example Integrated Facilities Management',
          originalLabel: 'Dex Example Integrated Facilities Management, a division of Dex Example Group Inc.',
          sortPriority: 2,
        }],
      });
      Array.from(row.querySelectorAll('button')).find((button) => button.textContent?.includes('Import accounts'))?.click();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));
    expect(row.querySelector('[aria-label="Captured accounts and aliases"]')).toBeInstanceOf(HTMLElement);
    expect(row.textContent).toContain('Dex Example Integrated Facilities Management');
    expect(row.querySelector('[data-testid="account-switcher-grouping-row-account-5187280"] input[aria-label="Label for account-5187280"]'))
      .toHaveProperty('value', 'Dex Example Integrated Facilities Management');

    await fixtureAwait(() => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        exactAccountId,
        '5187280-sb1',
      );
      exactAccountId.dispatchEvent(new Event('input', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));
    await fixtureAwait(() => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        exactAlias,
        'Dex Example UAT',
      );
      exactAlias.dispatchEvent(new Event('input', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));
    await fixtureAwait(() => act(async () => {
      Array.from(row.querySelectorAll('button')).find((button) => button.textContent?.includes('Add alias'))?.click();
      await fixtureAwait(() => flush());
    }));
    expect(row.querySelector('input[aria-label="Filter groups"]')).toBeInstanceOf(HTMLInputElement);
    expect(row.querySelector('button[aria-label="Move category default down"]')).toBeInstanceOf(HTMLButtonElement);
    expect(row.querySelector<HTMLButtonElement>('button[aria-label="Delete category default"]')?.disabled).toBe(true);
    expect(row.querySelector('button[aria-label="Delete category demo"]')).toBeInstanceOf(HTMLButtonElement);

    const defaultDisplayMode = row.querySelector<HTMLSelectElement>('select[aria-label="Display mode for category default"]');
    expect(defaultDisplayMode).toBeInstanceOf(HTMLSelectElement);
    expect(defaultDisplayMode?.value).toBe('grouped');

    await fixtureAwait(() => act(async () => {
      defaultDisplayMode!.value = 'flat';
      defaultDisplayMode!.dispatchEvent(new Event('change', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const configText = getByTestId(row, 'options-setting-role-account-switcher-configJson') as HTMLTextAreaElement;
    expect(JSON.parse(configText.value).bucketDisplayModes.default).toBe('flat');
    expect(JSON.parse(configText.value).accountAliases).toEqual({ '5187280_SB1': 'Dex Example UAT' });
    expect(row.textContent).toContain('Import / export JSON');

    await fixtureAwait(() => act(async () => {
      await fixtureAwait(() => new Promise((resolve) => window.setTimeout(resolve, 500)));
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalled();
    const storageSetCalls = browserMock.storage.local.set.mock.calls as unknown as Array<[
      { featureSettings?: Record<string, Record<string, unknown>> },
    ]>;
    const latestStoredSettings = storageSetCalls.at(-1)?.[0] ?? {};
    const savedGroupingConfig = JSON.parse(String(
      latestStoredSettings.featureSettings?.['role-account-switcher']?.configJson,
    ));
    expect(savedGroupingConfig.bucketDisplayModes.default).toBe('flat');
    expect(savedGroupingConfig.accountAliases).toEqual({ '5187280_SB1': 'Dex Example UAT' });
    expect(row.textContent).toContain('Saved automatically.');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders granular account switcher collapse settings', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-role-account-switcher') as HTMLDetailsElement;

    expect(getByTestId(row, 'options-feature-settings-badge-role-account-switcher').textContent).toContain('3 settings');

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const defaultMode = getByTestId(
      row,
      'options-setting-role-account-switcher-defaultCollapseMode',
    ) as HTMLSelectElement;
    const policyJson = getByTestId(
      row,
      'options-setting-role-account-switcher-collapsePolicyJson',
    ) as HTMLTextAreaElement;

    expect(row.querySelector('[data-testid$="placementMode"]')).toBeNull();
    expect(defaultMode).toBeInstanceOf(HTMLSelectElement);
    expect(defaultMode.value).toBe('current-context');
    expect(Array.from(defaultMode.options).map((option) => option.value)).toEqual([
      'current-context',
      'all-collapsed',
      'favorites-open',
      'all-expanded',
    ]);
    expect(policyJson).toBeInstanceOf(HTMLTextAreaElement);
    expect(row.textContent).toContain('Advanced collapse policy JSON');

    await fixtureAwait(() => act(async () => {
      defaultMode.value = 'favorites-open';
      defaultMode.dispatchEvent(new Event('change', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureSettings: expect.objectContaining({
          'role-account-switcher': expect.objectContaining({ defaultCollapseMode: 'favorites-open' }),
        }),
      }),
    );

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders clean-room inspiration credits separately from maintainers', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-field-id-overlay') as HTMLDetailsElement;

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const maintainer = getByTestId(row, 'options-feature-contributor-field-id-overlay');
    const inspirations = getByTestId(row, 'options-feature-inspirations-field-id-overlay');
    const governance = getByTestId(row, 'options-governance-credits-field-id-overlay');

    expect(maintainer.textContent).toContain('RaccoDeck maintainers');
    expect(inspirations.textContent).toContain('Inspired by');
    expect(inspirations.textContent).toContain('Clean-room requirement references, not RaccoDeck code contributors.');
    expect(inspirations.textContent).toContain('NetSuite Field ID Helper');
    expect(inspirations.textContent).not.toContain('RaccoDeck maintainers');
    expect(inspirations.querySelectorAll('[data-testid="options-feature-inspiration-field-id-overlay"]')).toHaveLength(6);
    expect(governance.textContent).toContain('Original implementation authors');
    expect(governance.textContent).toContain('Current maintainers');
    expect(governance.textContent).toContain('Absorbed lineage');
    expect(governance.textContent).toContain('Definition: Experimental');
    expect(governance.textContent).toContain('not evidence of verified qualification');

    const firstPublicLink = getByTestId(inspirations, 'options-feature-inspiration-link-field-id-overlay');
    expect(firstPublicLink.getAttribute('href')).toMatch(/^https:\/\//);
    expect(firstPublicLink.getAttribute('target')).toBe('_blank');
    expect(firstPublicLink.getAttribute('rel')).toBe('noreferrer');

    await fixtureAwait(() => act(async () => {
      getByTestId(inspirations, 'options-feature-inspirations-show-all-field-id-overlay').click();
      await fixtureAwait(() => flush());
    }));

    expect(inspirations.querySelectorAll('[data-testid="options-feature-inspiration-field-id-overlay"]').length).toBeGreaterThan(6);
    expect(inspirations.textContent).toContain('NetSuite Utils');
    expect(inspirations.textContent).toContain('SuitePreferences for NetSuite');
    const emailLinks = Array.from(
      inspirations.querySelectorAll<HTMLAnchorElement>('[data-testid="options-feature-inspiration-email-field-id-overlay"]'),
    );
    expect(emailLinks.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining(['mailto:caleb@suitepreferences.com', 'mailto:info@rocketme.ai']),
    );
    const fundingLinks = Array.from(
      inspirations.querySelectorAll<HTMLAnchorElement>('[data-testid="options-feature-inspiration-funding-field-id-overlay"]'),
    );
    expect(fundingLinks.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining(['https://buymeacoffee.com/georgeharr', 'https://buymeacoffee.com/jcadev']),
    );
    expect(fundingLinks.every((link) => link.getAttribute('target') === '_blank')).toBe(true);
    expect(fundingLinks.every((link) => link.getAttribute('rel') === 'noreferrer')).toBe(true);
    expect(fundingLinks.every((link) => link.classList.contains('is-buy-me-a-coffee'))).toBe(true);
    expect(inspirations.querySelectorAll('[data-testid="buy-me-a-coffee-logo"]')).toHaveLength(2);
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-funding-link.is-buy-me-a-coffee');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders exhaustive and separate contributor and inspiration tables', async () => {
    window.history.replaceState(null, '', '/options.html#contributors');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));

    const contributors = getByTestId(container, 'options-contributors-table');
    const inspirations = getByTestId(container, 'options-inspirations-table');
    const governanceOverview = getByTestId(container, 'options-governance-overview');
    const maintainer = getByTestId(contributors, 'options-contributor-RaccoDeck maintainers');
    const mattProject = getByTestId(inspirations, 'options-inspiration-netsuite-utilities');
    const fieldFinderProject = getByTestId(inspirations, 'options-inspiration-field-finder');
    const suiteAdvancedProject = getByTestId(inspirations, 'options-inspiration-suiteadvanced-for-netsuite');

    expect(contributors.textContent).toContain('Maintainers');
    expect(governanceOverview.textContent).toContain('Attribution governance status');
    expect(governanceOverview.textContent).toContain('incomplete modules');
    expect(maintainer.textContent).toContain('console-module-loader');
    expect(maintainer.querySelector('a[href="https://github.com/RaccoDeck"]')).toBeTruthy();
    expect(contributors.textContent).not.toContain('Matt Bernstein');
    expect(contributors.textContent).not.toContain('SuiteAdvanced');
    expect(inspirations.querySelector('th[data-label="Source"], td[data-label="Source"]')).toBeNull();
    expect(inspirations.textContent).not.toContain('Verified public metadata');
    expect(mattProject.textContent).toContain('Matt Bernstein');
    expect(mattProject.textContent).toContain('console-module-loader');
    expect(mattProject.querySelector('a[aria-label="GitHub"]')).toBeTruthy();
    expect(fieldFinderProject.textContent).toContain('ratings');
    expect(fieldFinderProject.textContent).toContain('10K users');
    expect(fieldFinderProject.querySelector('.nsp-store-signals')).toBeTruthy();
    expect(fieldFinderProject.querySelector('a[aria-label="Chrome Web Store"]')?.textContent).toBe('');
    expect(suiteAdvancedProject.textContent).toContain('Commercial');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-credit-table td::before');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('.nsp-public-icon-link:focus-visible');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('table-layout: fixed');
    expect(inspirations.querySelectorAll('colgroup col')).toHaveLength(5);

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('does not render inspiration credits for modules without local inspiration references', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-page-diagnostics') as HTMLDetailsElement;

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    expect(row.querySelector('[data-testid="options-feature-inspirations-page-diagnostics"]')).toBeNull();

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('renders commercial inspiration suites at the end with a discreet badge', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-color-theme') as HTMLDetailsElement;

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const inspirations = Array.from(row.querySelectorAll('[data-testid="options-feature-inspiration-color-theme"]'));

    expect(inspirations.at(-2)?.textContent).toContain('SuiteAdvanced for NetSuite');
    expect(inspirations.at(-2)?.textContent).toContain('Commercial suite');
    expect(inspirations.at(-1)?.textContent).toContain('SuitePreferences for NetSuite');
    expect(inspirations.at(-1)?.textContent).toContain('Commercial suite');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('uses compact Redwood switches for boolean module settings', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const row = getByTestId(container, 'options-feature-command-palette') as HTMLDetailsElement;
    let resolveSet: (value?: PromiseLike<undefined> | undefined) => void = () => undefined;

    await fixtureAwait(() => act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle', { bubbles: true }));
      await fixtureAwait(() => flush());
    }));

    const settingsPanel = row.querySelector('.nsp-module-settings-panel');
    const settingSwitch = getByTestId(row, 'options-setting-command-palette-keyboardShortcut') as HTMLButtonElement;

    expect(settingsPanel?.querySelector('input[type="checkbox"]')).toBeNull();
    expect(settingSwitch.getAttribute('role')).toBe('switch');
    expect(settingSwitch.getAttribute('aria-checked')).toBe('true');
    expect(settingSwitch.getAttribute('aria-labelledby')).toBe('options-setting-command-palette-keyboardShortcut-label');
    expect(row.textContent).toContain('Enable Ctrl/Command+Shift+K shortcut');
    expect(settingSwitch.textContent).toContain('On');

    browserMock.storage.local.set.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          resolveSet = resolve;
        }),
    );

    await fixtureAwait(() => act(async () => {
      settingSwitch.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: ' ' }));
      await fixtureAwait(() => flush());
      settingSwitch.click();
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureSettings: expect.objectContaining({
          'command-palette': expect.objectContaining({ keyboardShortcut: false }),
        }),
      }),
    );
    expect(settingSwitch.disabled).toBe(true);
    expect(settingSwitch.getAttribute('aria-busy')).toBe('true');
    expect(settingSwitch.textContent).toContain('Saving...');

    await fixtureAwait(() => act(async () => {
      resolveSet();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(settingSwitch.disabled).toBe(false);
    expect(settingSwitch.getAttribute('aria-busy')).toBe('false');
    expect(settingSwitch.getAttribute('aria-checked')).toBe('false');
    expect(getByTestId(container, 'options-feature-status-command-palette').textContent).toContain('Saved.');

    browserMock.storage.local.set.mockClear();

    await fixtureAwait(() => act(async () => {
      settingSwitch.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureSettings: expect.objectContaining({
          'command-palette': expect.objectContaining({ keyboardShortcut: true }),
        }),
      }),
    );
    expect(settingSwitch.getAttribute('aria-checked')).toBe('true');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('shows accessible Redwood switch feedback when an option toggle is changed from the keyboard', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(container, 'options-feature-toggle-command-palette') as HTMLButtonElement;
    let resolveSet: (value?: PromiseLike<undefined> | undefined) => void = () => undefined;

    browserMock.storage.local.set.mockImplementationOnce(
      () =>
        new Promise<undefined>((resolve) => {
          resolveSet = resolve;
        }),
    );

    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.textContent).toContain('Enabled');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('--nsp-redwood-switch-radius');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('height: 20px');
    expect(container.querySelector('[data-nsp-style="options"]')?.textContent).toContain('width: 36px');

    await fixtureAwait(() => act(async () => {
      toggle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }));
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).toHaveBeenCalled();
    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute('aria-busy')).toBe('true');
    expect(toggle.textContent).toContain('Saving...');

    await fixtureAwait(() => act(async () => {
      resolveSet();
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(toggle.disabled).toBe(false);
    expect(toggle.getAttribute('aria-busy')).toBe('false');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(container.querySelector('[data-testid="sidepanel-feature-toggle-field-id-overlay"]')).toBeNull();
    expect(getByTestId(container, 'options-feature-status-command-palette').textContent).toContain('Saved.');

    await fixtureAwait(() => act(async () => root.unmount()));
  }, 45_000);

  it('requests optional browser permissions directly from the Options gesture before queued storage work', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-browser-context-menu',
    ) as HTMLButtonElement;
    const readsBeforeClick = browserMock.storage.local.get.mock.calls.length;

    await fixtureAwait(() => act(async () => {
      toggle.click();

      expect(browserMock.permissions.request).toHaveBeenCalledOnce();
      expect(browserMock.permissions.request).toHaveBeenCalledWith({
        permissions: ['contextMenus'],
      });
      expect(browserMock.storage.local.get).toHaveBeenCalledTimes(readsBeforeClick);

      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.permissions.contains).toHaveBeenCalledWith({
      permissions: ['contextMenus'],
    });
    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureToggles: expect.objectContaining({
          'browser-context-menu': true,
        }),
      }),
    );
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(confirmMock).not.toHaveBeenCalled();

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('keeps Browser Context Menu disabled when the Options permission request is denied', async () => {
    browserMock.permissions.request.mockImplementationOnce(
      () => Promise.resolve(false),
    );
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-browser-context-menu',
    ) as HTMLButtonElement;

    await fixtureAwait(() => act(async () => {
      toggle.click();
      expect(browserMock.permissions.request).toHaveBeenCalledWith({
        permissions: ['contextMenus'],
      });
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(getByTestId(container, 'options-feature-status-browser-context-menu').textContent)
      .toContain('Activation cancelled.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('requests and grants tabGroups directly from the Options activation gesture', async () => {
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-tab-grouping',
    ) as HTMLButtonElement;
    const readsBeforeClick = browserMock.storage.local.get.mock.calls.length;

    await fixtureAwait(() => act(async () => {
      toggle.click();

      expect(browserMock.permissions.request).toHaveBeenCalledOnce();
      expect(browserMock.permissions.request).toHaveBeenCalledWith({
        permissions: ['tabGroups'],
      });
      expect(browserMock.storage.local.get).toHaveBeenCalledTimes(readsBeforeClick);

      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.permissions.contains).toHaveBeenCalledWith({
      permissions: ['tabGroups'],
    });
    expect(browserMock.storage.local.set).toHaveBeenCalledWith(
      expect.objectContaining({
        featureToggles: expect.objectContaining({
          'tab-grouping': true,
        }),
      }),
    );
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(getByTestId(container, 'options-feature-status-tab-grouping').textContent)
      .toContain('Saved.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('scans and previews explicit Tab Grouping repairs before enabling Repair', async () => {
    grantedPermissions.add('tabGroups');
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true },
    });
    browserMock.runtime.sendMessage.mockImplementation(async (request: { action: string; correlationId: string }) => ({
      action: request.action,
      correlationId: request.correlationId,
      ok: true,
      recoveryBlocked: false,
      ...(request.action === 'repair' ? { outcome: 'complete', confirmed: { normalizedGroups: 1, repairedTabs: 2, outdatedGroups: 0 } } : {}),
      preview: {
        candidateGroups: 1,
        detachableNonNetSuiteTabs: 0,
        digest: 'A'.repeat(64),
        duplicateGroups: 1,
        fragmentedGroups: 1,
        groups: [{
          bucketKey: '3720000:PROD', duplicate: true, fragmented: true, groupId: 50,
          ignoredTabs: 1, movableTabs: 2, tabCount: 4,
          title: '3720000 - PROD', windowId: 1,
        }],
        ignoredTabs: 1,
        nonNetSuiteTabs: 1,
        movableTabs: 2,
        scannedTabs: 4,
      },
    }));
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const feature = getByTestId(container, 'options-feature-tab-grouping') as HTMLDetailsElement;
    feature.open = true;
    await fixtureAwait(() => act(async () => { await fixtureAwait(() => flush()); }));
    const panel = getByTestId(container, 'tab-grouping-repair-panel');
    expect(getByTestId(container, 'options-feature-settings-badge-tab-grouping').textContent)
      .toContain('3 settings');
    const scan = [...panel.querySelectorAll('button')].find((button) => button.textContent?.includes('Scan groups'))!;

    await fixtureAwait(() => act(async () => { scan.click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));

    expect(getByTestId(container, 'tab-grouping-repair-summary').textContent)
      .toContain('2 tab(s) to move');
    expect([...panel.querySelectorAll('button')].find((button) => button.textContent === 'Repair')?.disabled)
      .toBe(false);
    const repair = [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Repair')!;
    await fixtureAwait(() => act(async () => { repair.click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));
    expect(browserMock.runtime.sendMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      action: 'repair',
      detachNonNetSuiteTabs: false,
      expectedDigest: 'A'.repeat(64),
    }));
    expect(panel.textContent).toContain('2 tab(s) repaired');
    expect(panel.textContent).toContain('1 fragmented group(s) normalized');
    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('reports a failed Tab Grouping repair scan without exposing Repair', async () => {
    grantedPermissions.add('tabGroups');
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: { 'tab-grouping': true },
    });
    browserMock.runtime.sendMessage.mockResolvedValue({
      correlationId: 'stale-correlation',
      error: 'Tab Groups permission is unavailable.',
      ok: false,
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const panel = getByTestId(container, 'tab-grouping-repair-panel');
    const scan = [...panel.querySelectorAll('button')].find((button) => button.textContent?.includes('Scan groups'))!;

    await fixtureAwait(() => act(async () => { scan.click(); await fixtureAwait(() => flush()); await fixtureAwait(() => flush()); }));

    expect(panel.textContent).toContain('Unable to obtain a valid group scan.');
    expect(panel.textContent).not.toContain('Tab Groups permission is unavailable.');
    expect([...panel.querySelectorAll('button')].find((button) => button.textContent === 'Repair')?.disabled)
      .toBe(true);
    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('keeps Tab Grouping disabled when the Options permission request is denied', async () => {
    browserMock.permissions.request.mockImplementationOnce(
      () => Promise.resolve(false),
    );
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-tab-grouping',
    ) as HTMLButtonElement;

    await fixtureAwait(() => act(async () => {
      toggle.click();
      expect(browserMock.permissions.request).toHaveBeenCalledWith({
        permissions: ['tabGroups'],
      });
      await fixtureAwait(() => flush());
      await fixtureAwait(() => flush());
    }));

    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(getByTestId(container, 'options-feature-status-tab-grouping').textContent)
      .toContain('Activation cancelled.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('explains why Command Center cannot be disabled while a launcher still requires it', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: {
        'bulk-admin-studio': true,
        'command-palette': true,
        'field-id-overlay': true,
        'record-script-workflow-viewer': true,
        'suitelet-context-panel': true,
      },
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-command-palette',
    ) as HTMLButtonElement;
    const lock = getByTestId(container, 'options-feature-dependency-lock-command-palette');

    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.disabled).toBe(true);
    expect(toggle.textContent).toContain('Required');
    expect(toggle.getAttribute('aria-describedby')).toBe('options-feature-dependency-lock-command-palette');
    expect(lock.textContent).toContain('Command Center stays enabled.');
    expect(lock.textContent).toContain('Bulk Admin Studio');
    expect(lock.textContent).toContain('Field ID Overlay');
    expect(lock.textContent).toContain('Record Scripts & Workflows');
    expect(lock.textContent).toContain('Suitelet Context Panel');
    expect(lock.textContent).not.toContain('more');
    expect(lock.querySelectorAll('.nsp-dependency-chip.is-active').length).toBeGreaterThanOrEqual(4);
    expect(lock.textContent).toContain('Disable these modules first.');

    browserMock.storage.local.set.mockClear();
    await fixtureAwait(() => act(async () => {
      toggle.click();
      await fixtureAwait(() => flush());
    }));
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('unlocks Command Center as soon as its final enabled launcher consumer is disabled', async () => {
    let storageState: Record<string, unknown> = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: {
        ...Object.fromEntries(featureRegistry.map((feature) => [feature.id, false])),
        'advanced-pdf-template-documenter': true,
        'copy-smart-link': false,
        'command-palette': true,
        'export-history-audit': false,
        'field-id-overlay': true,
        'field-option-inspector': false,
        'formula-helper-documenter': false,
        'search-result-column-inspector': false,
        'search-result-exporter': false,
        'saved-search-exporter': false,
        'record-tab-presets': false,
      },
    };
    browserMock.storage.local.get.mockImplementation(async () => storageState);
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const toggle = getByTestId(
      container,
      'options-feature-toggle-command-palette',
    ) as HTMLButtonElement;
    const storageListener = browserMock.storage.onChanged.addListener.mock.calls.at(-1)?.[0] as
      | ((changes: Record<string, unknown>, area: string) => void)
      | undefined;

    expect(toggle.disabled).toBe(true);
    expect(getByTestId(container, 'options-feature-dependency-lock-command-palette').textContent)
      .toContain('Advanced PDF RaccoDeck');
    expect(getByTestId(container, 'options-feature-dependency-lock-command-palette').textContent)
      .toContain('Field ID Overlay');

    storageState = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: {
        ...Object.fromEntries(featureRegistry.map((feature) => [feature.id, false])),
        'advanced-pdf-template-documenter': false,
        'copy-smart-link': false,
        'command-palette': true,
        'export-history-audit': false,
        'field-id-overlay': true,
        'field-option-inspector': false,
        'formula-helper-documenter': false,
        'search-result-column-inspector': false,
        'search-result-exporter': false,
        'saved-search-exporter': false,
        'record-tab-presets': false,
      },
    };
    await fixtureAwait(() => act(async () => {
      storageListener?.({ featureToggles: {} }, 'local');
    }));
    await fixtureAwait(() => waitForCondition(
      () => !getByTestId(container, 'options-feature-dependency-lock-command-palette').textContent?.includes('Advanced PDF RaccoDeck'),
      'Expected the dependency message to drop the disabled Advanced PDF consumer.',
    ));
    expect(toggle.disabled).toBe(true);
    expect(getByTestId(container, 'options-feature-dependency-lock-command-palette').textContent)
      .toContain('Field ID Overlay');

    storageState = {
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: {
        ...Object.fromEntries(featureRegistry.map((feature) => [feature.id, false])),
        'advanced-pdf-template-documenter': false,
        'copy-smart-link': false,
        'command-palette': true,
        'export-history-audit': false,
        'field-id-overlay': false,
        'field-option-inspector': false,
        'formula-helper-documenter': false,
        'search-result-column-inspector': false,
        'search-result-exporter': false,
        'saved-search-exporter': false,
        'record-tab-presets': false,
      },
    };
    await fixtureAwait(() => act(async () => {
      storageListener?.({ featureToggles: {} }, 'local');
    }));
    await fixtureAwait(() => waitForCondition(
      () => !toggle.disabled,
      'Expected Command Center to unlock after the final launcher consumer was disabled.',
    ));
    expect(container.querySelector('[data-testid="options-feature-dependency-lock-command-palette"]')).toBeNull();
    expect(toggle.textContent).toContain('On');
    const inactiveInfo = getByTestId(container, 'options-feature-dependent-info-command-palette');
    expect(inactiveInfo.textContent).toContain('modules also require Command Center when enabled');
    expect(inactiveInfo.textContent).toContain('Advanced PDF RaccoDeck');
    expect(inactiveInfo.textContent).toContain('Field ID Overlay');
    expect(inactiveInfo.querySelectorAll('.nsp-dependency-chip.is-active')).toHaveLength(0);

    await fixtureAwait(() => act(async () => root.unmount()));
  });

  it('renders required dependency chips and enforces Quick Actions dependency on search-result-exporter', async () => {
    browserMock.storage.local.get.mockResolvedValue({
      featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION,
      featureToggles: {
        'search-result-exporter': true,
        'contextual-actions-toolbar': true,
        'command-palette': true,
      },
    });
    window.history.replaceState(null, '', '/options.html#modules');
    const { container, root } = await fixtureAwait(() => render(<OptionsApp />));
    const exporterRow = getByTestId(container, 'options-feature-search-result-exporter') as HTMLDetailsElement;

    // Verify required info is displayed in search-result-exporter
    const requiredInfo = getByTestId(exporterRow, 'options-feature-required-info-search-result-exporter');
    expect(requiredInfo.textContent).toContain('Requires:');
    expect(requiredInfo.textContent).toContain('Command Center');
    expect(requiredInfo.textContent).toContain('RaccoDeck Quick Actions');

    // Verify contextual-actions-toolbar is locked by search-result-exporter
    const toolbarToggle = getByTestId(
      container,
      'options-feature-toggle-contextual-actions-toolbar',
    ) as HTMLButtonElement;
    const lock = getByTestId(container, 'options-feature-dependency-lock-contextual-actions-toolbar');

    expect(toolbarToggle.getAttribute('aria-checked')).toBe('true');
    expect(toolbarToggle.disabled).toBe(true);
    expect(toolbarToggle.textContent).toContain('Required');
    expect(lock.textContent).toContain('RaccoDeck Quick Actions stays enabled.');
    expect(lock.textContent).toContain('Search Result Exporter');
    expect(lock.textContent).toContain('Disable this module first.');

    await fixtureAwait(() => act(async () => root.unmount()));
  });
});
