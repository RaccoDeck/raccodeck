// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeatureEntry } from '../src/core/feature-contract';
import type { FeatureLaunchResolution } from '../src/core/feature-launch-service';

const control = vi.hoisted(() => ({
  contentLifecycle: undefined as boolean | undefined,
  enabled: true,
  entry: {} as FeatureEntry,
  matchesPattern: true,
  type: 'auto' as 'auto' | 'manual',
}));

vi.mock('../src/core/browser/capabilities', () => ({
  getBrowserSupport: vi.fn(async () => ({ chromium: true, firefox: true, safari: true })),
  isFeatureSupported: vi.fn(() => true),
}));

vi.mock('../src/core/content-feature-registry', () => ({
  contentFeatureRegistry: [{
    browserSupport: { chromium: true, firefox: true, safari: true },
    cleanupRequired: true,
    contributors: [],
    defaultEnabled: false,
    descriptionKey: 'testDescription',
    experimental: false,
    groupKey: 'experimental',
    iconKey: 'wrench',
    id: 'lifecycle-test',
    inspirations: [],
    keywords: [],
    license: 'MIT',
    matchPatterns: ['https://*.netsuite.com/app/common/search/search.nl*'],
    load: async () => control.entry,
    nameKey: 'testName',
    categoryKey: 'testCategory',
    netSuiteApis: ['dom'],
    recommended: false,
    riskLevel: 'read',
    runtime: 'content',
    surface: 'inline',
    get type() { return control.type; },
    get contentLifecycle() { return control.contentLifecycle; },
    version: '1.0.0',
    author: 'test',
  }],
}));

vi.mock('../src/core/feature-launch-service', () => ({
  resolveFeatureLaunch: vi.fn(),
}));
vi.mock('../src/core/ui-kit/workbench', () => ({
  presentWorkbench: vi.fn(),
}));
vi.mock('../src/core/feature-loader', () => ({
  loadFeatureEntry: vi.fn(async () => control.entry),
}));

vi.mock('../src/core/storage/feature-toggles', () => ({
  getFeaturePreferencesSnapshot: vi.fn(async () => ({ toggles: { 'lifecycle-test': control.enabled }, settings: {} })),
  getFeatureSettings: vi.fn(async () => ({})),
  getFeatureToggles: vi.fn(async () => ({ 'lifecycle-test': control.enabled })),
  getResolvedFeatureSettings: vi.fn(() => ({})),
  isFeatureEnabled: vi.fn(() => control.enabled),
}));

vi.mock('../src/core/storage/feature-exclusions', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/storage/feature-exclusions')>();
  return {
    ...actual,
    buildFeatureExclusionContext: vi.fn(() => ({})),
    evaluateFeatureExclusion: vi.fn(() => ({ excluded: false })),
    FEATURE_EXCLUSION_POLICY_SETTING_KEY: 'policy',
    parseFeatureExclusionPolicyJson: vi.fn(() => ({ policy: undefined })),
    ROLE_ACCOUNT_FEATURE_EXCLUSIONS_ID: 'exclusions',
  };
});

vi.mock('../src/core/netsuite/hosts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/netsuite/hosts')>();
  return {
    ...actual,
    matchesWebExtensionMatchPattern: vi.fn(() => control.matchesPattern),
  };
});

describe('content orchestrator lifecycle', () => {
  beforeEach(() => {
    control.contentLifecycle = undefined;
    control.enabled = true;
    control.entry = {};
    control.matchesPattern = true;
    control.type = 'auto';
    vi.clearAllMocks();
    vi.resetModules();
    window.history.replaceState({}, '', '/');
  });

  it('reports an effective error when a page hook fails and disposes its resources', async () => {
    const cleanup = vi.fn();
    control.entry = { onPageLoad(context) { context.scope?.add(cleanup); throw new Error('private details'); } };
    const orchestrator = await import('../src/core/content-orchestrator');
    const diagnostics = await import('../src/platform/runtime/feature-state');
    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/center/card.nl');
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(diagnostics.getFeatureRuntimeSnapshot().features).toMatchObject([
      { featureId: 'lifecycle-test', requestedEnabled: true, state: 'error', reason: 'page-failed' },
    ]);
    expect(JSON.stringify(diagnostics.getFeatureRuntimeSnapshot())).not.toContain('private details');
  });

  it('preserves module availability and ignores late reports after disabling its scope', async () => {
    let context!: FeatureContext;
    control.entry = { onPageLoad(next) { context = next; next.reportState?.('blocked', 'anchor-unavailable'); } };
    const orchestrator = await import('../src/core/content-orchestrator');
    const diagnostics = await import('../src/platform/runtime/feature-state');
    const url = 'https://123.app.netsuite.com/app/center/card.nl';
    await orchestrator.handlePageLoad(url);
    expect(diagnostics.getFeatureRuntimeSnapshot().features[0].state).toBe('blocked');
    control.enabled = false;
    await orchestrator.handleFeatureTogglesChanged(url);
    context.reportState?.('running');
    expect(diagnostics.getFeatureRuntimeSnapshot().features[0]).toMatchObject({ state: 'disabled', requestedEnabled: false });
  });

  it('does not leave disposed features marked running', async () => {
    const orchestrator = await import('../src/core/content-orchestrator');
    const diagnostics = await import('../src/platform/runtime/feature-state');
    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/center/card.nl');
    await orchestrator.disposeActiveContentFeaturesForInvalidation();
    expect(diagnostics.getFeatureRuntimeSnapshot().features[0]).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
  });

  async function createLaunchResolution(
    entry: FeatureEntry,
    url: string,
  ): Promise<FeatureLaunchResolution> {
    const { contentFeatureRegistry } = await import(
      '../src/core/content-feature-registry'
    );
    const feature = contentFeatureRegistry[0];
    return {
      activated: false,
      context: {
        frame: { isTopFrame: true },
        manifest: feature,
        settings: {},
        url,
      },
      entry,
      feature,
    };
  }

  function deferred<T = void>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    const promise = new Promise<T>((resolvePromise) => {
      resolve = resolvePromise;
    });
    return { promise, resolve };
  }

  it('reuses one UI adapter across feature enable and page lifecycle work', async () => {
    let enableAdapter: FeatureContext['uiAdapter'];
    let pageAdapter: FeatureContext['uiAdapter'];
    control.entry = {
      onEnable(context) {
        enableAdapter = context.uiAdapter;
      },
      onPageLoad(context) {
        pageAdapter = context.uiAdapter;
      },
    };

    const orchestrator = await import('../src/core/content-orchestrator');
    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/center/card.nl');

    expect(enableAdapter).toBeDefined();
    expect(pageAdapter).toBe(enableAdapter);
  });

  it('skips the dynamic feature import when the current URL is outside its manifest contract', async () => {
    control.matchesPattern = false;
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    const orchestrator = await import('../src/core/content-orchestrator');

    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42');

    expect(loadFeatureEntry).not.toHaveBeenCalled();
  });

  it('defers manual feature entries until explicitly launched unless they declare page lifecycle work', async () => {
    control.type = 'manual';
    const onEnable = vi.fn();
    const pageContexts: FeatureContext[] = [];
    control.entry = { onEnable, onPageLoad(context) { pageContexts.push(context); } };
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    const orchestrator = await import('../src/core/content-orchestrator');

    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/common/search/search.nl?id=42');
    expect(loadFeatureEntry).not.toHaveBeenCalled();
    expect(onEnable).not.toHaveBeenCalled();

    control.contentLifecycle = true;
    await orchestrator.handlePageLoad('https://123.app.netsuite.com/app/common/search/search.nl?id=42');
    expect(onEnable).toHaveBeenCalledTimes(1);
    expect(pageContexts).toHaveLength(1);
    expect(pageContexts[0].scope?.signal.aborted).toBe(false);
    await orchestrator.disableActiveContentFeatures('https://123.app.netsuite.com/app/common/search/search.nl?id=42');
    expect(pageContexts[0].scope?.signal.aborted).toBe(true);
  });

  it.each(['manual', 'auto'] as const)('retires only the prior page scope of a %s lifecycle and keeps native values intact', async type => {
    control.type = type; control.contentLifecycle = true;
    const enableContexts: FeatureContext[] = [], pageContexts: FeatureContext[] = [];
    document.body.innerHTML = '<input id="native-memo" value="unchanged">';
    const native = document.querySelector<HTMLInputElement>('#native-memo')!;
    control.entry = {
      onEnable(context) {
        enableContexts.push(context);
        const host = document.createElement('div'); host.id = 'nsp-test-enable'; document.body.append(host); context.scope!.trackNode(host);
      },
      onPageLoad(context) {
        pageContexts.push(context);
        const host = document.createElement('div'); host.id = 'nsp-test-page'; document.body.append(host); context.scope!.trackNode(host);
      },
    };
    const orchestrator = await import('../src/core/content-orchestrator');
    const url = 'https://123.app.netsuite.com/app/common/search/search.nl?id=42';
    await orchestrator.handlePageLoad(url);
    const enableHost = document.querySelector('#nsp-test-enable'), pageHost = document.querySelector('#nsp-test-page');
    expect(enableHost).not.toBeNull(); expect(pageHost).not.toBeNull();
    await orchestrator.handlePageLoad(url);
    expect(enableContexts).toHaveLength(1); expect(enableContexts[0].scope!.signal.aborted).toBe(false);
    expect(pageContexts).toHaveLength(2); expect(pageContexts[0].scope!.signal.aborted).toBe(true);
    expect(pageContexts[1].scope!.signal.aborted).toBe(false);
    expect(document.querySelector('#nsp-test-enable')).toBe(enableHost);
    expect(pageHost!.isConnected).toBe(false); expect(document.querySelectorAll('#nsp-test-page')).toHaveLength(1);
    control.enabled = false; await orchestrator.handleFeatureTogglesChanged(url);
    expect(enableContexts[0].scope!.signal.aborted).toBe(true); expect(pageContexts[1].scope!.signal.aborted).toBe(true);
    expect(document.querySelector('[id^="nsp-test-"]')).toBeNull();
    expect(native.isConnected).toBe(true); expect(native.value).toBe('unchanged');
  });

  it('disposes a launched manual feature when its toggle is disabled', async () => {
    control.type = 'manual';
    const onDisable = vi.fn();
    const entry: FeatureEntry = {
      onAction: vi.fn(),
      onDisable,
      onEnable(context) {
        const node = document.createElement('div');
        node.id = 'nsp-manual-feature-node';
        document.body.append(node);
        context.scope?.trackNode(node);
      },
    };
    control.entry = entry;
    const url = window.location.href;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    vi.mocked(resolveFeatureLaunch).mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    await expect(orchestrator.launchFeature('lifecycle-test', url)).resolves.toEqual({ ok: true });
    expect(document.getElementById('nsp-manual-feature-node')).not.toBeNull();

    control.enabled = false;
    await orchestrator.handleFeatureTogglesChanged(url);

    expect(document.getElementById('nsp-manual-feature-node')).toBeNull();
    expect(onDisable).toHaveBeenCalledTimes(1);
  });

  it('serializes concurrent reconciliations and disposes each page scope before refresh', async () => {
    const events: string[] = [];
    let running = 0;
    let maximumRunning = 0;
    let page = 0;
    control.entry = {
      onEnable(context: FeatureContext) {
        events.push('enable');
        context.scope?.add(() => { events.push('enable-cleanup'); });
      },
      async onPageLoad(context: FeatureContext) {
        const current = ++page;
        running += 1;
        maximumRunning = Math.max(maximumRunning, running);
        events.push(`page-${current}-start`);
        context.scope?.add(() => {
          expect(context.scope?.signal.aborted).toBe(true);
          events.push(`page-${current}-cleanup`);
        });
        await Promise.resolve();
        running -= 1;
        events.push(`page-${current}-end`);
      },
      onDisable() {
        events.push('disable');
      },
    };
    const orchestrator = await import('../src/core/content-orchestrator');
    await Promise.all(Array.from({ length: 10 }, () =>
      orchestrator.handlePageLoad('https://123.app.netsuite.com/app/common/search/search.nl?id=42')));

    expect(maximumRunning).toBe(1);
    expect(events.filter((event) => event === 'enable')).toHaveLength(1);
    expect(events.filter((event) => event.endsWith('-start'))).toHaveLength(10);
    expect(events.filter((event) => event.endsWith('-cleanup'))).toHaveLength(9);
    for (let current = 1; current < 10; current += 1) {
      expect(events.indexOf(`page-${current}-end`)).toBeLessThan(events.indexOf(`page-${current}-cleanup`));
      expect(events.indexOf(`page-${current}-cleanup`)).toBeLessThan(events.indexOf(`page-${current + 1}-start`));
    }

    control.enabled = false;
    await orchestrator.handleFeatureTogglesChanged(
      'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
    );
    expect(events.slice(-3)).toEqual(['page-10-cleanup', 'enable-cleanup', 'disable']);
  });

  it('does not refresh unrelated active features for a targeted toggle change', async () => {
    const onPageLoad = vi.fn();
    control.entry = { onPageLoad };
    const orchestrator = await import('../src/core/content-orchestrator');
    const url = 'https://123.app.netsuite.com/app/center/card.nl';

    await orchestrator.handlePageLoad(url);
    await orchestrator.handleFeatureTogglesChanged(url, { isTopFrame: true }, ['unrelated-feature']);

    expect(onPageLoad).toHaveBeenCalledTimes(1);
  });

  it('invalidates active scopes immediately without disable or storage access and reconciles from fresh state', async () => {
    const url =
      'https://123.app.netsuite.com/app/common/search/search.nl?id=invalidation';
    const enableScopes: NonNullable<FeatureContext['scope']>[] = [];
    const pageScopes: NonNullable<FeatureContext['scope']>[] = [];
    const enableCleanupSignals: boolean[] = [];
    const pageCleanupSignals: boolean[] = [];
    const onDisable = vi.fn();
    control.entry = {
      onDisable,
      onEnable(context) {
        const scope = context.scope!;
        enableScopes.push(scope);
        scope.add(() => {
          enableCleanupSignals.push(scope.signal.aborted);
        });
      },
      onPageLoad(context) {
        const scope = context.scope!;
        pageScopes.push(scope);
        scope.add(() => {
          pageCleanupSignals.push(scope.signal.aborted);
        });
      },
    };
    const orchestrator = await import('../src/core/content-orchestrator');
    let cleanupOrchestrator = orchestrator;
    const {
      subscribeToFeatureDeactivation,
    } = await import('../src/core/feature-lifecycle-events');
    const storage = await import('../src/core/storage/feature-toggles');
    const deactivated = vi.fn();
    let unsubscribe = subscribeToFeatureDeactivation(({ featureId }) => {
      deactivated(featureId);
    });

    try {
      await orchestrator.handlePageLoad(url);
      expect(enableScopes).toHaveLength(1);
      expect(pageScopes).toHaveLength(1);
      expect(enableScopes[0].signal.aborted).toBe(false);
      expect(pageScopes[0].signal.aborted).toBe(false);

      vi.mocked(storage.getFeatureSettings).mockClear();
      vi.mocked(storage.getFeatureToggles).mockClear();
      vi.mocked(storage.getResolvedFeatureSettings).mockClear();
      vi.mocked(storage.isFeatureEnabled).mockClear();

      const invalidation =
        orchestrator.disposeActiveContentFeaturesForInvalidation();
      const redundantInvalidation =
        orchestrator.disposeActiveContentFeaturesForInvalidation();

      expect(deactivated).toHaveBeenCalledTimes(1);
      expect(deactivated).toHaveBeenCalledWith('lifecycle-test');
      expect(pageScopes[0].signal.aborted).toBe(true);
      expect(enableScopes[0].signal.aborted).toBe(true);
      expect(onDisable).not.toHaveBeenCalled();
      expect(storage.getFeatureSettings).not.toHaveBeenCalled();
      expect(storage.getFeatureToggles).not.toHaveBeenCalled();
      expect(storage.getResolvedFeatureSettings).not.toHaveBeenCalled();
      expect(storage.isFeatureEnabled).not.toHaveBeenCalled();

      await Promise.all([invalidation, redundantInvalidation]);

      expect(pageCleanupSignals).toEqual([true]);
      expect(enableCleanupSignals).toEqual([true]);
      expect(onDisable).not.toHaveBeenCalled();
      expect(storage.getFeatureSettings).not.toHaveBeenCalled();
      expect(storage.getFeatureToggles).not.toHaveBeenCalled();
      expect(storage.getResolvedFeatureSettings).not.toHaveBeenCalled();
      expect(storage.isFeatureEnabled).not.toHaveBeenCalled();

      await orchestrator.handlePageLoad(url);

      expect(enableScopes).toHaveLength(1);
      expect(pageScopes).toHaveLength(1);

      unsubscribe();
      unsubscribe = () => undefined;
      vi.resetModules();
      cleanupOrchestrator = await import('../src/core/content-orchestrator');
      await cleanupOrchestrator.handlePageLoad(url);

      expect(enableScopes).toHaveLength(2);
      expect(pageScopes).toHaveLength(2);
      expect(enableScopes[1]).not.toBe(enableScopes[0]);
      expect(pageScopes[1]).not.toBe(pageScopes[0]);
      expect(enableScopes[1].signal.aborted).toBe(false);
      expect(pageScopes[1].signal.aborted).toBe(false);
      expect(onDisable).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      await cleanupOrchestrator.disposeActiveContentFeaturesForInvalidation();
    }
  });

  it('invalidates a suspended enable scope before it can commit activation or page work', async () => {
    const url =
      'https://123.app.netsuite.com/app/common/search/search.nl?id=pending-invalidation';
    const enableStarted = deferred();
    const releaseEnable = deferred();
    const enableCleanup = vi.fn();
    const onPageLoad = vi.fn();
    const onDisable = vi.fn();
    let enableScope: NonNullable<FeatureContext['scope']> | undefined;
    const onEnable = vi.fn(async (context: FeatureContext) => {
      const scope = context.scope!;
      enableScope = scope;
      scope.add(enableCleanup);
      const earlyNode = document.createElement('div');
      earlyNode.id = 'nsp-pending-enable-early';
      document.body.append(earlyNode);
      scope.trackNode(earlyNode);
      enableStarted.resolve();

      await releaseEnable.promise;

      const lateNode = document.createElement('div');
      lateNode.id = 'nsp-pending-enable-late';
      document.body.append(lateNode);
      scope.trackNode(lateNode);
    });
    control.entry = {
      onDisable,
      onEnable,
      onPageLoad,
    };
    const orchestrator = await import('../src/core/content-orchestrator');
    const reconciliation = orchestrator.handlePageLoad(url);
    await enableStarted.promise;

    try {
      expect(enableScope).toBeDefined();
      expect(enableScope?.disposed).toBe(false);
      expect(enableScope?.signal.aborted).toBe(false);
      expect(document.getElementById('nsp-pending-enable-early')).not.toBeNull();

      const invalidation =
        orchestrator.disposeActiveContentFeaturesForInvalidation();

      expect(enableScope?.disposed).toBe(true);
      expect(enableScope?.signal.aborted).toBe(true);
      expect(document.getElementById('nsp-pending-enable-early')).toBeNull();
      expect(onPageLoad).not.toHaveBeenCalled();
      expect(onDisable).not.toHaveBeenCalled();

      await invalidation;
      expect(enableCleanup).toHaveBeenCalledTimes(1);

      releaseEnable.resolve();
      await reconciliation;
      await Promise.resolve();

      expect(document.getElementById('nsp-pending-enable-early')).toBeNull();
      expect(document.getElementById('nsp-pending-enable-late')).toBeNull();
      expect(onEnable).toHaveBeenCalledTimes(1);
      expect(onPageLoad).not.toHaveBeenCalled();
      expect(onDisable).not.toHaveBeenCalled();

      await orchestrator.handlePageLoad(url);
      expect(onEnable).toHaveBeenCalledTimes(1);
      expect(onPageLoad).not.toHaveBeenCalled();
      expect(onDisable).not.toHaveBeenCalled();
    } finally {
      releaseEnable.resolve();
      await reconciliation.catch(() => undefined);
      document.getElementById('nsp-pending-enable-early')?.remove();
      document.getElementById('nsp-pending-enable-late')?.remove();
      await orchestrator.disposeActiveContentFeaturesForInvalidation();
    }
  });

  it('does not enable a feature when invalidation occurs while its entry is loading', async () => {
    const url =
      'https://123.app.netsuite.com/app/common/search/search.nl?id=loading-invalidation';
    const loadStarted = deferred();
    const releaseLoad = deferred<FeatureEntry>();
    const onEnable = vi.fn();
    const onPageLoad = vi.fn();
    const onDisable = vi.fn();
    control.entry = { onDisable, onEnable, onPageLoad };
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    vi.mocked(loadFeatureEntry).mockImplementationOnce(() => {
      loadStarted.resolve();
      return releaseLoad.promise;
    });
    const orchestrator = await import('../src/core/content-orchestrator');
    const reconciliation = orchestrator.handlePageLoad(url);
    await loadStarted.promise;

    try {
      const invalidation =
        orchestrator.disposeActiveContentFeaturesForInvalidation();
      expect(onEnable).not.toHaveBeenCalled();
      await invalidation;

      releaseLoad.resolve(control.entry);
      await reconciliation;

      expect(loadFeatureEntry).toHaveBeenCalledTimes(1);
      expect(onEnable).not.toHaveBeenCalled();
      expect(onPageLoad).not.toHaveBeenCalled();
      expect(onDisable).not.toHaveBeenCalled();
    } finally {
      releaseLoad.resolve(control.entry);
      await reconciliation.catch(() => undefined);
      await orchestrator.disposeActiveContentFeaturesForInvalidation();
    }
  });

  it('does not create a replacement page scope when invalidated during prior page disposal', async () => {
    const url =
      'https://123.app.netsuite.com/app/common/search/search.nl?id=page-disposal-invalidation';
    const pageCleanupStarted = deferred();
    const releasePageCleanup = deferred();
    const pageScopes: NonNullable<FeatureContext['scope']>[] = [];
    const onEnable = vi.fn();
    const onDisable = vi.fn();
    const onPageLoad = vi.fn((context: FeatureContext) => {
      const scope = context.scope!;
      pageScopes.push(scope);
      if (pageScopes.length === 1) {
        scope.add(async () => {
          pageCleanupStarted.resolve();
          await releasePageCleanup.promise;
        });
      }
    });
    control.entry = { onDisable, onEnable, onPageLoad };
    const orchestrator = await import('../src/core/content-orchestrator');
    await orchestrator.handlePageLoad(url);
    const refresh = orchestrator.handlePageLoad(url);
    await pageCleanupStarted.promise;

    try {
      expect(pageScopes).toHaveLength(1);
      expect(pageScopes[0].signal.aborted).toBe(true);
      const invalidation =
        orchestrator.disposeActiveContentFeaturesForInvalidation();
      releasePageCleanup.resolve();
      await Promise.all([refresh, invalidation]);

      expect(pageScopes).toHaveLength(1);
      expect(onEnable).toHaveBeenCalledTimes(1);
      expect(onPageLoad).toHaveBeenCalledTimes(1);
      expect(onDisable).not.toHaveBeenCalled();
    } finally {
      releasePageCleanup.resolve();
      await refresh.catch(() => undefined);
      await orchestrator.disposeActiveContentFeaturesForInvalidation();
    }
  });

  it('does not begin a queued activation after the target page changed', async () => {
    const originalUrl = window.location.href;
    const changedUrl = new URL(
      '/app/common/search/search.nl?id=queued-navigation',
      originalUrl,
    ).href;
    const firstResolveStarted = deferred();
    const releaseFirstResolve = deferred();
    const entry: FeatureEntry = { onAction: vi.fn() };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, originalUrl);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch)
      .mockImplementationOnce(async () => {
        firstResolveStarted.resolve();
        await releaseFirstResolve.promise;
        return resolution;
      })
      .mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    const occupyingLaunch = orchestrator.launchFeature(
      'lifecycle-test',
      originalUrl,
    );
    await firstResolveStarted.promise;
    const staleActivation = orchestrator.launchFeature(
      'lifecycle-test',
      originalUrl,
      { isTopFrame: true },
      { activateIfDisabled: true },
    );
    window.history.pushState({}, '', changedUrl);
    const navigation = orchestrator.handlePageLoad(changedUrl);
    releaseFirstResolve.resolve();

    await expect(occupyingLaunch).resolves.toMatchObject({ ok: false });
    await expect(staleActivation).resolves.toMatchObject({
      ok: false,
      error: 'The NetSuite page or feature authorization changed before activation.',
    });
    await navigation;
    expect(resolveFeatureLaunch).toHaveBeenCalledTimes(1);
    expect(entry.onAction).not.toHaveBeenCalled();
  });
  it('rejects a launch when navigation changes during stable resolution', async () => {
    const originalUrl = window.location.href;
    const changedUrl = new URL('/app/common/search/search.nl?id=2', originalUrl).href;
    const secondResolveStarted = deferred();
    const releaseSecondResolve = deferred();
    const onEnable = vi.fn();
    const onAction = vi.fn();
    const renderPanel = vi.fn();
    const entry: FeatureEntry = { onAction, onEnable, renderPanel };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, originalUrl);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch)
      .mockResolvedValueOnce(resolution)
      .mockImplementationOnce(async () => {
        secondResolveStarted.resolve();
        await releaseSecondResolve.promise;
        return resolution;
      });
    const { presentWorkbench } = await import('../src/core/ui-kit/workbench');
    const orchestrator = await import('../src/core/content-orchestrator');

    const launch = orchestrator.launchFeature(
      'lifecycle-test',
      originalUrl,
    );
    await secondResolveStarted.promise;
    control.enabled = false;
    window.history.pushState({}, '', changedUrl);
    const navigation = orchestrator.handlePageLoad(changedUrl);
    releaseSecondResolve.resolve();

    await expect(launch).resolves.toMatchObject({ ok: false });
    await navigation;
    expect(resolveFeatureLaunch).toHaveBeenCalledTimes(2);
    expect(onEnable).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
    expect(renderPanel).not.toHaveBeenCalled();
    expect(presentWorkbench).not.toHaveBeenCalled();
  });

  it('revalidates a policy change during resolution before executing the feature', async () => {
    const url = window.location.href;
    const secondResolveStarted = deferred();
    const releaseSecondResolve = deferred();
    const onEnable = vi.fn();
    const onAction = vi.fn();
    const renderPanel = vi.fn();
    const entry: FeatureEntry = { onAction, onEnable, renderPanel };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    let resolveCount = 0;
    vi.mocked(resolveFeatureLaunch).mockImplementation(async () => {
      resolveCount += 1;
      const enabledAtResolveStart = control.enabled;
      if (resolveCount === 2) {
        secondResolveStarted.resolve();
        await releaseSecondResolve.promise;
      }
      if (!enabledAtResolveStart) {
        throw new Error('Feature disabled by updated policy.');
      }
      return resolution;
    });
    const { presentWorkbench } = await import('../src/core/ui-kit/workbench');
    const orchestrator = await import('../src/core/content-orchestrator');

    const launch = orchestrator.launchFeature('lifecycle-test', url);
    await secondResolveStarted.promise;
    control.enabled = false;
    const policyChange = orchestrator.handleFeatureTogglesChanged(url);
    releaseSecondResolve.resolve();

    await expect(launch).resolves.toMatchObject({ ok: false });
    await policyChange;
    expect(resolveFeatureLaunch).toHaveBeenCalledTimes(3);
    expect(onEnable).not.toHaveBeenCalled();
    expect(onAction).not.toHaveBeenCalled();
    expect(renderPanel).not.toHaveBeenCalled();
    expect(presentWorkbench).not.toHaveBeenCalled();
  });

  it('disposes an in-flight enable scope when policy changes and does not retain it as active', async () => {
    const url = window.location.href;
    const enableStarted = deferred();
    const releaseEnable = deferred();
    const cleanup = vi.fn();
    let enableCount = 0;
    const entry: FeatureEntry = {
      onAction: vi.fn(),
      async onEnable(context) {
        enableCount += 1;
        context.scope?.add(cleanup);
        if (enableCount === 1) {
          enableStarted.resolve();
          await releaseEnable.promise;
        }
      },
    };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch).mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    const firstLaunch = orchestrator.launchFeature('lifecycle-test', url);
    await enableStarted.promise;
    control.enabled = false;
    const policyChange = orchestrator.handleFeatureTogglesChanged(url);
    releaseEnable.resolve();

    await expect(firstLaunch).resolves.toMatchObject({ ok: false });
    await policyChange;
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(enableCount).toBe(1);
    expect(entry.onAction).not.toHaveBeenCalled();

    control.enabled = true;
    await expect(
      orchestrator.launchFeature('lifecycle-test', url),
    ).resolves.toEqual({ ok: true });
    expect(enableCount).toBe(2);
    expect(entry.onAction).toHaveBeenCalledTimes(1);
  });

  it('does not remember a failed onEnable and retries it on the next launch', async () => {
    const url = window.location.href;
    const cleanup = vi.fn();
    const onAction = vi.fn();
    const onDisable = vi.fn();
    let enableCount = 0;
    const entry: FeatureEntry = {
      onAction,
      onDisable,
      onEnable(context) {
        enableCount += 1;
        context.scope?.add(cleanup);
        if (enableCount === 1) {
          throw new Error('Transient enable failure.');
        }
      },
    };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch).mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    await expect(
      orchestrator.launchFeature('lifecycle-test', url),
    ).resolves.toMatchObject({ ok: false });
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(enableCount).toBe(1);
    expect(onDisable).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();

    await expect(
      orchestrator.launchFeature('lifecycle-test', url),
    ).resolves.toEqual({ ok: true });
    expect(enableCount).toBe(2);
    expect(onDisable).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('notifies active panels synchronously when navigation begins', async () => {
    const url = window.location.href;
    const entry: FeatureEntry = { onAction: vi.fn() };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch).mockResolvedValue(resolution);
    const { subscribeToFeatureDeactivation } = await import(
      '../src/core/feature-lifecycle-events'
    );
    const deactivated = vi.fn();
    const unsubscribe = subscribeToFeatureDeactivation(({ featureId }) => {
      deactivated(featureId);
    });
    const orchestrator = await import('../src/core/content-orchestrator');

    await expect(
      orchestrator.launchFeature('lifecycle-test', url),
    ).resolves.toEqual({ ok: true });
    const navigation = orchestrator.handlePageLoad(url);
    expect(deactivated).toHaveBeenCalledWith('lifecycle-test');
    unsubscribe();
    await navigation;
  });
  it('rejects a headless entry without reporting a false launch success', async () => {
    const url = window.location.href;
    const onEnable = vi.fn();
    const entry: FeatureEntry = { onEnable };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch).mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    await expect(
      orchestrator.launchFeature('lifecycle-test', url),
    ).resolves.toEqual({
      ok: false,
      error: 'Feature has no launchable panel or action: lifecycle-test',
    });
    expect(onEnable).not.toHaveBeenCalled();
  });
  it('does not execute a launch that expires while waiting in the operation queue', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-30T12:00:00.000Z'));
    const url = window.location.href;
    const firstResolveStarted = deferred();
    const releaseFirstResolve = deferred();
    const onAction = vi.fn();
    const entry: FeatureEntry = { onAction };
    control.entry = entry;
    const resolution = await createLaunchResolution(entry, url);
    const { resolveFeatureLaunch } = await import(
      '../src/core/feature-launch-service'
    );
    vi.mocked(resolveFeatureLaunch)
      .mockImplementationOnce(async () => {
        firstResolveStarted.resolve();
        await releaseFirstResolve.promise;
        return resolution;
      })
      .mockResolvedValue(resolution);
    const orchestrator = await import('../src/core/content-orchestrator');

    try {
      const firstLaunch = orchestrator.launchFeature('lifecycle-test', url);
      await firstResolveStarted.promise;
      const expiredLaunch = orchestrator.launchFeature(
        'lifecycle-test',
        url,
        { isTopFrame: true },
        { expiresAt: Date.now() + 1_000 },
      );
      await vi.advanceTimersByTimeAsync(1_001);
      releaseFirstResolve.resolve();

      await expect(firstLaunch).resolves.toEqual({ ok: true });
      await expect(expiredLaunch).resolves.toMatchObject({
        ok: false,
        error: 'The feature launch request expired before execution.',
      });
      expect(resolveFeatureLaunch).toHaveBeenCalledTimes(2);
      expect(onAction).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('isolates entry loading failures during page load without rejecting handlePageLoad', async () => {
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    vi.mocked(loadFeatureEntry).mockRejectedValueOnce(
      new TypeError('Failed to fetch dynamically imported module: chrome-extension://test/chunk.js'),
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const orchestrator = await import('../src/core/content-orchestrator');
    await expect(
      orchestrator.handlePageLoad('https://4290000.app.netsuite.com/app/common/search/search.nl'),
    ).resolves.toBeUndefined();

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('failed to load entry for lifecycle-test'),
      expect.any(TypeError),
    );
    warnSpy.mockRestore();
  });

  it('isolates onPageLoad hook errors during page load without rejecting handlePageLoad', async () => {
    const onPageLoad = vi.fn(async () => {
      throw new Error('Explosion during onPageLoad');
    });
    control.entry = { onPageLoad };
    const { loadFeatureEntry } = await import('../src/core/feature-loader');
    vi.mocked(loadFeatureEntry).mockResolvedValue(control.entry);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const orchestrator = await import('../src/core/content-orchestrator');
    await expect(
      orchestrator.handlePageLoad('https://4290000.app.netsuite.com/app/common/search/search.nl'),
    ).resolves.toBeUndefined();

    warnSpy.mockRestore();
  });
});
