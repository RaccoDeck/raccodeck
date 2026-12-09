import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureEntry } from '../src/core/feature-contract';

const control = vi.hoisted(() => ({
  browserSupport: { chromium: true, firefox: true, safari: true },
  enabled: true,
  entry: {} as FeatureEntry,
  id: 'background-lifecycle-test',
  optionalPermissions: ['contextMenus', 'tabGroups'],
}));

const permissionControl = vi.hoisted(() => ({
  contains: vi.fn(async (_permissions: readonly string[]) => true),
  disableMissing: vi.fn(async (toggles: Record<string, boolean>) => toggles),
  removeUnused: vi.fn(async () => [] as string[]),
}));

vi.mock('../src/core/browser/capabilities', () => ({
  getBrowserSupport: vi.fn(async () => ({ chromium: true, firefox: true, safari: true })),
  isFeatureSupported: vi.fn(() => true),
}));

vi.mock('../src/core/background-feature-registry', () => ({
  backgroundFeatureRegistry: [{
    get browserSupport() { return control.browserSupport; },
    cleanupRequired: true,
    contributors: [],
    defaultEnabled: false,
    descriptionKey: 'testDescription',
    experimental: false,
    groupKey: 'experimental',
    iconKey: 'wrench',
    get id() { return control.id; },
    inspirations: [],
    keywords: [],
    license: 'MIT',
    load: async () => control.entry,
    nameKey: 'testName',
    categoryKey: 'testCategory',
    netSuiteApis: [],
    get optionalPermissions() { return control.optionalPermissions; },
    recommended: false,
    riskLevel: 'read',
    runtime: 'background',
    surface: 'background',
    type: 'auto',
    version: '1.0.0',
    author: 'test',
  }],
}));

vi.mock('../src/core/feature-loader', () => ({
  loadFeatureEntry: vi.fn(async () => control.entry),
}));

vi.mock('../src/core/permissions/background-permission-reconciler', () => ({
  disableFeaturesMissingBrowserPermissions: permissionControl.disableMissing,
  removeUnusedBrowserPermissions: permissionControl.removeUnused,
}));

vi.mock('../src/core/permissions/browser-permission-broker', () => ({
  containsBrowserPermissions: permissionControl.contains,
}));

vi.mock('../src/core/storage/feature-toggles', () => ({
  getFeatureSettings: vi.fn(async () => ({})),
  getFeatureToggles: vi.fn(async () => ({ [control.id]: control.enabled })),
  getResolvedFeatureSettings: vi.fn(() => ({})),
  isFeatureEnabled: vi.fn(() => control.enabled),
}));

describe('background orchestrator lifecycle', () => {
  beforeEach(() => {
    control.browserSupport = { chromium: true, firefox: true, safari: true };
    control.enabled = true;
    control.entry = {};
    control.id = 'background-lifecycle-test';
    control.optionalPermissions = ['contextMenus', 'tabGroups'];
    permissionControl.disableMissing.mockClear();
    permissionControl.contains.mockClear();
    permissionControl.contains.mockResolvedValue(true);
    permissionControl.removeUnused.mockClear();
    vi.resetModules();
  });

  it('does not load or execute an unsupported permission owner despite its saved true preference', async () => {
    const { tabGroupingManifest } = await import('../src/modules/tab-grouping/module.manifest');
    const actualCapabilities = await vi.importActual<typeof import('../src/core/browser/capabilities')>('../src/core/browser/capabilities');
    const actualToggles = await vi.importActual<typeof import('../src/core/storage/feature-toggles')>('../src/core/storage/feature-toggles');
    const capabilities = await import('../src/core/browser/capabilities');
    const toggles = await import('../src/core/storage/feature-toggles');
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    vi.mocked(capabilities.getBrowserSupport).mockResolvedValueOnce({ chromium: false, firefox: true, safari: false });
    vi.mocked(capabilities.isFeatureSupported).mockImplementationOnce(actualCapabilities.isFeatureSupported);
    vi.mocked(toggles.isFeatureEnabled).mockImplementationOnce(actualToggles.isFeatureEnabled);
    control.browserSupport = { ...tabGroupingManifest.browserSupport };
    control.id = tabGroupingManifest.id;
    control.optionalPermissions = [...(tabGroupingManifest.optionalPermissions ?? [])];
    control.entry = { onEnable: vi.fn(), onPageLoad: vi.fn(), onDisable: vi.fn() };
    vi.mocked(loadFeatureEntry).mockClear();

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();

    expect(control.enabled).toBe(true);
    expect(permissionControl.disableMissing).toHaveBeenCalledWith(
      { 'tab-grouping': true }, { chromium: false, firefox: true, safari: false }, { knownRevokedPermissions: [] },
    );
    expect(loadFeatureEntry).not.toHaveBeenCalled();
    expect(control.entry.onEnable).not.toHaveBeenCalled();
    expect(control.entry.onPageLoad).not.toHaveBeenCalled();
    expect(permissionControl.contains).not.toHaveBeenCalled();
  });

  it('does not disable a feature until its pending enable operation finishes', async () => {
    const events: string[] = [];
    let releaseEnable: (() => void) | undefined;
    control.entry = {
      async onEnable(context) {
        events.push('enable-start');
        context.scope?.add(() => { events.push('scope-cleanup'); });
        await new Promise<void>((resolve) => { releaseEnable = resolve; });
        events.push('enable-end');
      },
      onDisable() {
        events.push('disable');
      },
    };
    const orchestrator = await import('../src/core/background-orchestrator');
    const starting = orchestrator.handleBackgroundStart();
    await vi.waitFor(() => expect(events).toEqual(['enable-start']));
    control.enabled = false;
    const disabling = orchestrator.handleBackgroundTogglesChanged();
    await Promise.resolve();
    expect(events).toEqual(['enable-start']);
    releaseEnable?.();
    await Promise.all([starting, disabling]);
    expect(events).toEqual(['enable-start', 'enable-end', 'scope-cleanup', 'disable']);
  });

  it('passes the exact native revocation signal into feature cleanup', async () => {
    let revokedPermissions: readonly string[] | undefined;
    control.entry = {
      onDisable(context) {
        revokedPermissions = context.revokedPermissions;
      },
    };

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();
    control.enabled = false;

    await orchestrator.handleBackgroundPermissionsRemoved(['contextMenus']);

    expect(revokedPermissions).toEqual(['contextMenus']);
    expect(permissionControl.disableMissing).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { knownRevokedPermissions: ['contextMenus'] },
    );
    expect(permissionControl.removeUnused).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      { knownRevokedPermissions: ['contextMenus'] },
    );
  });

  it('derives a missing permission when toggle reconciliation wins the revocation race', async () => {
    let revokedPermissions: readonly string[] | undefined;
    control.entry = {
      onDisable(context) {
        revokedPermissions = context.revokedPermissions;
      },
    };

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();
    control.enabled = false;
    permissionControl.contains.mockImplementation(async (permissions: readonly string[]) =>
      !permissions.includes('tabGroups'));

    await orchestrator.handleBackgroundTogglesChanged();

    expect(revokedPermissions).toEqual(['tabGroups']);
  });
  it('finishes feature cleanup before removing an unused permission', async () => {
    const events: string[] = [];
    control.entry = {
      onEnable(context) {
        context.scope?.add(() => { events.push('scope-cleanup'); });
      },
      onDisable() {
        events.push('feature-cleanup');
      },
    };
    permissionControl.removeUnused.mockImplementation(async () => {
      events.push('permission-remove');
      return [];
    });

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();
    events.length = 0;
    control.enabled = false;

    await orchestrator.handleBackgroundTogglesChanged();

    expect(events).toEqual([
      'scope-cleanup',
      'feature-cleanup',
      'permission-remove',
    ]);
  });

  it('does not remove permissions when feature cleanup fails', async () => {
    const cleanupError = new Error('cleanup failed');
    control.entry = {
      onDisable() {
        throw cleanupError;
      },
    };

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();
    permissionControl.removeUnused.mockClear();
    control.enabled = false;

    await expect(orchestrator.handleBackgroundTogglesChanged()).rejects.toBe(cleanupError);
    expect(permissionControl.removeUnused).not.toHaveBeenCalled();
  });

  it('finishes failed cleanup before reactivating with a fresh scope', async () => {
    const events: string[] = [];
    let enableAttempt = 0;
    let disableAttempt = 0;
    control.entry = {
      onEnable(context) {
        enableAttempt += 1;
        const attempt = enableAttempt;
        events.push(`enable-${attempt}`);
        context.scope?.add(() => { events.push(`scope-cleanup-${attempt}`); });
      },
      onDisable() {
        disableAttempt += 1;
        events.push(`disable-${disableAttempt}`);
        if (disableAttempt === 1) throw new Error('transient cleanup failure');
      },
    };

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();
    permissionControl.removeUnused.mockClear();
    control.enabled = false;

    await expect(orchestrator.handleBackgroundTogglesChanged())
      .rejects.toThrow('transient cleanup failure');
    expect(events).toEqual([
      'enable-1',
      'scope-cleanup-1',
      'disable-1',
    ]);
    expect(permissionControl.removeUnused).not.toHaveBeenCalled();

    control.enabled = true;
    await orchestrator.handleBackgroundTogglesChanged();

    expect(events).toEqual([
      'enable-1',
      'scope-cleanup-1',
      'disable-1',
      'disable-2',
      'enable-2',
    ]);
    expect(permissionControl.removeUnused).toHaveBeenCalledTimes(1);

    control.enabled = false;
    await orchestrator.handleBackgroundTogglesChanged();
    expect(events).toEqual([
      'enable-1',
      'scope-cleanup-1',
      'disable-1',
      'disable-2',
      'enable-2',
      'scope-cleanup-2',
      'disable-3',
    ]);
  });

  it('releases a failed enable scope and retries activation on the next reconciliation', async () => {
    const events: string[] = [];
    let attempts = 0;
    control.entry = {
      onEnable(context) {
        attempts += 1;
        events.push(`enable-${attempts}`);
        context.scope?.add(() => { events.push(`scope-cleanup-${attempts}`); });
        if (attempts === 1) throw new Error('transient enable failure');
      },
      onDisable() {
        events.push('disable');
      },
    };

    const orchestrator = await import('../src/core/background-orchestrator');
    await orchestrator.handleBackgroundStart();

    expect(events).toEqual(['enable-1', 'scope-cleanup-1', 'disable']);

    await orchestrator.handleBackgroundTogglesChanged();
    expect(events).toEqual([
      'enable-1',
      'scope-cleanup-1',
      'disable',
      'enable-2',
    ]);

    control.enabled = false;
    await orchestrator.handleBackgroundTogglesChanged();
    expect(events).toEqual([
      'enable-1',
      'scope-cleanup-1',
      'disable',
      'enable-2',
      'scope-cleanup-2',
      'disable',
    ]);
  });
});
