// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeatureContext, FeatureEntry } from '../src/core/feature-contract';

const control = vi.hoisted(() => ({
  entries: {} as Record<string, FeatureEntry>,
  toggles: {} as Record<string, boolean>,
  dependencies: {} as Record<string, readonly string[]>,
  holds: {} as Record<string, (() => Promise<void>) | undefined>,
}));

vi.mock('../src/core/content-feature-registry', () => ({
  contentFeatureRegistry: ['beta', 'alpha', 'middle', 'root', 'role-account-feature-exclusions', 'manual'].map((id) => ({
    id, version: '1.0.0', author: 'synthetic', license: 'MIT',
    nameKey: 'testName', descriptionKey: 'testDescription', categoryKey: 'testCategory',
    type: id === 'manual' ? 'manual' : 'auto', runtime: 'content', surface: 'inline',
    browserSupport: { chromium: true, firefox: true, safari: false },
    defaultEnabled: false, riskLevel: 'read', netSuiteApis: ['url'],
    cleanupRequired: true, requiredUiCapabilities: [],
    get requiredFeatureIds() { return control.dependencies[id]; },
    load: async () => control.entries[id] ?? {},
  })),
}));
vi.mock('../src/core/browser/capabilities', () => ({
  getBrowserSupport: vi.fn(async () => {
    await control.holds.browser?.();
    return { chromium: true, firefox: false, safari: false };
  }),
  isFeatureSupported: vi.fn(() => true),
}));
vi.mock('../src/core/feature-loader', () => ({
  loadFeatureEntry: vi.fn(async (feature: { id: string }) => {
    await (control.holds[`entry:${feature.id}`] ?? control.holds.entry)?.();
    return control.entries[feature.id] ?? {};
  }),
}));
vi.mock('../src/core/storage/feature-toggles', () => ({
  getFeaturePreferencesSnapshot: vi.fn(async () => {
    const toggles = { ...control.toggles };
    await control.holds.toggles?.(); await control.holds.settings?.();
    return { toggles, settings: {} };
  }),
  getFeatureToggles: vi.fn(async () => {
    const snapshot = { ...control.toggles };
    await control.holds.toggles?.();
    return snapshot;
  }),
  getFeatureSettings: vi.fn(async () => {
    await control.holds.settings?.();
    return {};
  }),
  getResolvedFeatureSettings: vi.fn(() => ({})),
  isFeatureEnabled: vi.fn((feature: { id: string; defaultEnabled: boolean }, toggles: Record<string, boolean>) =>
    toggles[feature.id] ?? feature.defaultEnabled),
}));
vi.mock('../src/core/feature-launch-service', () => ({ resolveFeatureLaunch: vi.fn() }));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

function holdNext(phase: string) {
  const started = deferred();
  const release = deferred();
  control.holds[phase] = async () => {
    delete control.holds[phase];
    started.resolve();
    await release.promise;
  };
  return { started, release };
}

async function runtime() { return import('../src/core/content-orchestrator'); }
async function state(id: string) {
  const diagnostics = await import('../src/platform/runtime/feature-state');
  return diagnostics.getFeatureRuntimeSnapshot().features.find((feature) => feature.featureId === id);
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  control.entries = {};
  control.toggles = { alpha: true, beta: false, middle: false, root: false, 'role-account-feature-exclusions': false, manual: false };
  control.dependencies = {};
  control.holds = {};
  document.body.innerHTML = '<div class="uir-page-title">Synthetic lifecycle</div>';
  document.body.setAttribute('data-page-theme', 'classic');
  window.history.replaceState({}, '', '/app/common/search/search.nl?id=1');
});

// Authored registry/launch IO above; these cases keep the real orchestrator,
// LifecycleScope, diagnostics, page-context and UI adapters. Only Workbench's
// dynamic UI chunk is explicitly delayed/rejected; no MAIN receiver is mocked.
async function prepareNavigationLaunch(entry: FeatureEntry, featureId = 'manual') {
  control.toggles.alpha = featureId === 'alpha';
  control.toggles.manual = featureId === 'manual';
  control.entries[featureId] = entry;
  const { contentFeatureRegistry } = await import('../src/core/content-feature-registry');
  const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
  const feature = contentFeatureRegistry.find((candidate) => candidate.id === featureId)!;
  vi.mocked(resolveFeatureLaunch).mockImplementation(async (request) => {
    request.assertAuthorized?.();
    return { activated: false, entry, feature,
      context: { manifest: feature, url: request.url, frame: request.frame, settings: {} } };
  });
  return runtime();
}

function createAcceptedManualChild(src = '/app/common/search/search.nl?id=manual-child') {
  document.body.setAttribute('data-page-theme', 'next');
  const frame = document.createElement('iframe');
  frame.id = 'classicIframe';
  frame.src = src;
  document.body.append(frame);
  frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Manual child</div>';
  return frame;
}

async function assertAcceptedManualChild(frame: HTMLIFrameElement) {
  const { resolveNetSuitePageContext } = await import('../src/platform/netsuite/page-context');
  const { resolveNetSuiteUiAdapter } = await import('../src/core/netsuite/ui-adapter');
  const pageContext = resolveNetSuitePageContext(document, { hostUrl: location.href });
  expect(pageContext.targetDocument).toBe(frame.contentDocument);
  expect(resolveNetSuiteUiAdapter(document, pageContext).contentDocument).toBe(frame.contentDocument);
  return pageContext;
}

describe('Next frame hydration during policy reads', () => {
  it.each(['browser', 'settings'])('retires pending %s work when the child becomes unreadable before the next navigation callback', async phase => {
    window.history.replaceState({}, '', '/next/invoice/123');
    const frame = createAcceptedManualChild('/app/accounting/transactions/custinvc.nl?id=123&classicIframe=T');
    await assertAcceptedManualChild(frame);
    const enable = vi.fn();
    control.entries.alpha = { onEnable: enable };
    const orchestrator = await runtime();
    const hold = holdNext(phase);
    const opening = orchestrator.handlePageLoad(location.href);
    await hold.started.promise;

    // The shell and iframe element survive hydration, but the child document is no longer exposed.
    Object.defineProperty(frame, 'contentDocument', { configurable: true, get: () => null });
    hold.release.resolve();
    await expect(opening).resolves.toBeUndefined();
    expect(enable).not.toHaveBeenCalled();
    await orchestrator.handlePageLoad(location.href);
    expect(enable).toHaveBeenCalledOnce();
  });

  it('propagates a browser AbortError from the current target', async () => {
    const failure = new DOMException('Synthetic capability read failed', 'AbortError');
    control.holds.browser = async () => { throw failure; };
    const orchestrator = await runtime();
    await expect(orchestrator.handlePageLoad(location.href)).rejects.toBe(failure);
  });
});

describe('manual navigation execution ownership and genuine enable failures', () => {
  it.each(['browser', 'toggles', 'settings', 'entry', 'enable', 'page'] as const)(
    'relinquishes retired %s IO without requiring its promise to settle', async phase => {
      const started = deferred(); let reject!: (error: Error) => void;
      const never = new Promise<void>((_, fail) => { reject = fail; });
      let context: FeatureContext | undefined;
      const wait = async (next?: FeatureContext) => { context = next; started.resolve(); await never; };
      const enable = vi.fn(); const page = vi.fn();
      control.entries.alpha = { onEnable: phase === 'enable' ? wait : enable, onPageLoad: phase === 'page' ? wait : page };
      if (!['enable', 'page'].includes(phase)) control.holds[phase] = async () => { delete control.holds[phase]; await wait(); };
      const orchestrator = await runtime(); const mounting = orchestrator.handlePageLoad(location.href); await started.promise;
      control.toggles.alpha = false;
      const off = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['alpha']);
      if (context?.scope) expect(context.scope.signal.aborted).toBe(true);
      await Promise.all([mounting, off]);
      expect(await state('alpha')).toMatchObject({ requestedEnabled: false, state: 'disabled' });
      reject(new Error('Abandoned IO rejected late')); await Promise.resolve(); await Promise.resolve();
      expect(await state('alpha')).toMatchObject({ state: 'disabled' });
    });
  it.each(['first-enable', 'held-action'] as const)('retires pending manual %s synchronously on actual navigation', async (phase) => {
    const started = deferred(); const release = deferred();
    let held!: FeatureContext;
    const cleanup = vi.fn(); const disable = vi.fn(); const late = vi.fn(); const action = vi.fn();
    const wait = async (context: FeatureContext) => {
      held = context;
      context.scope!.add(cleanup);
      started.resolve(); await release.promise;
      if (!context.scope!.signal.aborted) late();
      context.reportState?.('ready', 'awaiting-action');
    };
    const entry: FeatureEntry = phase === 'first-enable'
      ? { onEnable: wait, onAction: action, onDisable: disable }
      : { onAction: wait, onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry);
    if (phase === 'held-action') await orchestrator.handlePageLoad(location.href);
    const oldUrl = location.href;
    const launching = orchestrator.launchFeature('manual', oldUrl); await started.promise;
    const navigationHold = holdNext('browser');
    window.history.pushState({}, '', '/app/common/search/search.nl?id=manual-next');
    const navigation = orchestrator.handlePageLoad(location.href);
    try {
      expect(location.href).not.toBe(oldUrl);
      expect(held.scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ requestedEnabled: true, state: 'blocked', reason: 'runtime-disposed' });
    } finally { release.resolve(); navigationHold.release.resolve(); }
    expect(await launching).toMatchObject({ ok: false }); await navigation;
    expect(late).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1); expect(disable).toHaveBeenCalledTimes(1);
    expect(await state('manual')).toMatchObject({ state: 'ready', reason: 'awaiting-action' });
  });

  it('suppresses a held action late rejection while preserving exact unrelated B and native resources', async () => {
    control.toggles.beta = true;
    let beta!: FeatureContext; let memoReader!: () => object;
    const input = document.createElement('input'); input.value = 'B unsaved draft';
    const style = document.createElement('style'); const handler = vi.fn(); const betaDisable = vi.fn();
    const nativeInput = document.createElement('input'); nativeInput.id = 'native-memo'; nativeInput.value = 'native unsaved value';
    document.body.append(nativeInput);
    const nativeHandler = vi.fn(); nativeInput.addEventListener('change', nativeHandler);
    control.entries.beta = { onEnable(context) {
      beta = context; const memo = {}; memoReader = () => memo;
      context.scope!.trackNode(document.body.appendChild(input));
      context.scope!.trackNode(document.head.appendChild(style));
      context.scope!.listen(input, 'input', handler);
    }, onDisable: betaDisable };
    const started = deferred(); const release = deferred(); let held!: FeatureContext;
    const cleanup = vi.fn(); const disable = vi.fn();
    const entry: FeatureEntry = { async onAction(context) {
      held = context; context.scope!.add(cleanup); started.resolve(); await release.promise;
      context.reportState?.('ready', 'awaiting-action');
      throw new Error('late authored action rejection');
    }, onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry); await orchestrator.handlePageLoad(location.href);
    const scope = beta.scope; const memo = memoReader(); const nativeNode = document.querySelector('#native-memo');
    const launching = orchestrator.launchFeature('manual', location.href); await started.promise;
    const diagnostics = await import('../src/platform/runtime/feature-state');
    const history: string[] = [];
    const unsubscribe = diagnostics.subscribeFeatureRuntimeState(() => {
      const manual = diagnostics.getFeatureRuntimeSnapshot().features.find((candidate) => candidate.featureId === 'manual');
      if (manual) history.push(`${manual.state}/${manual.reason ?? ''}`);
    });
    window.history.pushState({}, '', '/app/common/search/search.nl?id=manual-reject');
    const navigationHold = holdNext('browser'); const navigation = orchestrator.handlePageLoad(location.href);
    const retirement = history.length;
    try {
      expect(held.scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
      expect(beta.scope).toBe(scope); expect(scope!.signal.aborted).toBe(false);
      expect(document.body.querySelector('input:not(#native-memo)')).toBe(input);
      expect(document.head.contains(style)).toBe(true); expect(input.value).toBe('B unsaved draft');
      expect(memoReader()).toBe(memo); expect(document.querySelector('#native-memo')).toBe(nativeNode);
      expect(nativeInput.value).toBe('native unsaved value');
      release.resolve();
      expect(await launching).toMatchObject({ ok: false, error: 'late authored action rejection' });
      await navigationHold.started.promise;
      expect(history.slice(retirement)).not.toContain('ready/awaiting-action');
      expect(history.slice(retirement)).not.toContain('error/action-failed');
      expect(beta.scope).toBe(scope); expect(scope!.signal.aborted).toBe(false);
      input.dispatchEvent(new Event('input')); expect(handler).toHaveBeenCalledTimes(1);
      nativeInput.dispatchEvent(new Event('change')); expect(nativeHandler).toHaveBeenCalledTimes(1);
      expect(betaDisable).not.toHaveBeenCalled();
    } finally { release.resolve(); navigationHold.release.resolve(); await Promise.all([launching, navigation]); unsubscribe(); }
    expect(cleanup).toHaveBeenCalledTimes(1); expect(disable).toHaveBeenCalledTimes(1);
    expect(beta.scope).toBe(scope); expect(scope!.signal.aborted).toBe(false);
    expect(document.head.contains(style)).toBe(true); expect(memoReader()).toBe(memo);
    expect(document.querySelector('#native-memo')).toBe(nativeNode);
  });

  it('registers an established manual owner during its second held action', async () => {
    const started = deferred(); const release = deferred(); let first!: FeatureContext; let second!: FeatureContext;
    let calls = 0; const enable = vi.fn(); const cleanup = vi.fn(); const disable = vi.fn(); const late = vi.fn();
    const entry: FeatureEntry = { onEnable: enable, async onAction(context) {
      if (++calls === 1) { first = context; context.scope!.add(cleanup); return; }
      second = context; started.resolve(); await release.promise;
      if (!context.scope!.signal.aborted) late();
    }, onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry);
    expect(await orchestrator.launchFeature('manual', location.href)).toEqual({ ok: true });
    const launching = orchestrator.launchFeature('manual', location.href); await started.promise;
    window.history.pushState({}, '', '/app/common/search/search.nl?id=second-action');
    const navigation = orchestrator.handlePageLoad(location.href);
    try {
      expect(second.scope).toBe(first.scope); expect(first.scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
    } finally { release.resolve(); }
    expect(await launching).toMatchObject({ ok: false }); await navigation;
    expect(enable).toHaveBeenCalledTimes(1); expect(cleanup).toHaveBeenCalledTimes(1);
    expect(disable).toHaveBeenCalledTimes(1); expect(late).not.toHaveBeenCalled();
  });

  it.each(['action', 'panel'] as const)('removes successful %s pending registration so an eligible established enable survives later navigation', async (mode) => {
    let enabled!: FeatureContext; const cleanup = vi.fn(); const disable = vi.fn(); const action = vi.fn();
    const entry: FeatureEntry = { onEnable(context) { enabled = context; context.scope!.add(cleanup); }, onAction: action, onDisable: disable };
    const presentWorkbench = vi.fn();
    if (mode === 'panel') {
      entry.renderPanel = vi.fn();
      vi.doMock('../src/core/ui-kit/workbench', () => ({ presentWorkbench }));
    }
    const orchestrator = await prepareNavigationLaunch(entry, 'alpha');
    try {
      expect(await orchestrator.launchFeature('alpha', location.href)).toEqual({ ok: true });
      const scope = enabled.scope;
      window.history.pushState({}, '', '/app/common/search/search.nl?id=completed-action');
      const navigation = orchestrator.handlePageLoad(location.href);
      expect(scope!.signal.aborted).toBe(false); await navigation;
      expect(enabled.scope).toBe(scope); expect(scope!.signal.aborted).toBe(false);
      expect(cleanup).not.toHaveBeenCalled(); expect(disable).not.toHaveBeenCalled();
      expect(action).toHaveBeenCalledTimes(mode === 'action' ? 1 : 0);
      expect(presentWorkbench).toHaveBeenCalledTimes(mode === 'panel' ? 1 : 0);
    } finally { if (mode === 'panel') vi.doUnmock('../src/core/ui-kit/workbench'); }
  });

  it.each(['enable', 'action'] as const)('retires held manual %s when an accepted same-URL child is replaced', async (phase) => {
    const original = createAcceptedManualChild(); const oldContext = await assertAcceptedManualChild(original);
    const oldDocument = original.contentDocument!; const oldRoot = oldDocument.documentElement; const hostUrl = location.href;
    const started = deferred(); const release = deferred(); let held!: FeatureContext; const late = vi.fn(); const cleanup = vi.fn();
    const wait = async (context: FeatureContext) => {
      held = context; context.scope!.add(cleanup); started.resolve(); await release.promise;
      if (!context.scope!.signal.aborted) late();
    };
    const entry: FeatureEntry = phase === 'enable' ? { onEnable: wait, onAction: vi.fn() } : { onAction: wait };
    const orchestrator = await prepareNavigationLaunch(entry);
    const launching = orchestrator.launchFeature('manual', hostUrl); await started.promise;
    expect(held.uiAdapter!.contentDocument).toBe(oldDocument);
    original.remove(); const replacement = createAcceptedManualChild(); const nextContext = await assertAcceptedManualChild(replacement);
    expect(location.href).toBe(hostUrl); expect(nextContext.transport.contentUrl).toBe(oldContext.transport.contentUrl);
    expect(replacement.contentDocument).not.toBe(oldDocument); expect(replacement.contentDocument!.documentElement).not.toBe(oldRoot);
    const navigation = orchestrator.handlePageLoad(hostUrl);
    try {
      expect(held.scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
    } finally { release.resolve(); }
    expect(await launching).toMatchObject({ ok: false }); await navigation;
    expect(late).not.toHaveBeenCalled(); expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it.each(['resolve', 'reject', 'same-url-child', 'established-owner'] as const)('retires the manual owner through held Workbench import: %s', async (mode) => {
    const original = mode === 'same-url-child' ? createAcceptedManualChild() : undefined;
    if (original) await assertAcceptedManualChild(original);
    const importStarted = deferred(); const releaseImport = deferred();
    const presentWorkbench = vi.fn();
    vi.doMock('../src/core/ui-kit/workbench', async () => {
      importStarted.resolve(); await releaseImport.promise;
      if (mode === 'reject') throw new Error('late authored UI chunk rejection');
      return { presentWorkbench };
    });
    let owner!: FeatureContext; const enable = vi.fn((context: FeatureContext) => { owner = context; }); const disable = vi.fn();
    const entry: FeatureEntry = { onEnable: enable, onAction: vi.fn(), onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry);
    if (mode === 'established-owner') expect(await orchestrator.launchFeature('manual', location.href)).toEqual({ ok: true });
    entry.renderPanel = vi.fn();
    const launching = orchestrator.launchFeature('manual', location.href); await importStarted.promise;
    const scope = owner.scope;
    if (original) { original.remove(); await assertAcceptedManualChild(createAcceptedManualChild()); }
    else window.history.pushState({}, '', '/app/common/search/search.nl?id=workbench-next');
    const navigationHold = holdNext('browser'); const navigation = orchestrator.handlePageLoad(location.href);
    try {
      expect(scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
      releaseImport.resolve();
      expect(await launching).toMatchObject({ ok: false }); await navigationHold.started.promise;
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
      expect(presentWorkbench).not.toHaveBeenCalled(); expect(enable).toHaveBeenCalledTimes(1); expect(disable).toHaveBeenCalledTimes(1);
    } finally {
      releaseImport.resolve(); navigationHold.release.resolve(); await Promise.all([launching, navigation]);
      vi.doUnmock('../src/core/ui-kit/workbench');
    }
  });

  it('reports a current genuine onEnable failure despite its own teardown abort and allows a fresh retry', async () => {
    const cleanup = vi.fn(); const disable = vi.fn(); const action = vi.fn(); const contexts: FeatureContext[] = [];
    const entry: FeatureEntry = { onEnable(context) {
      contexts.push(context); context.scope!.add(cleanup);
      if (contexts.length === 1) throw new Error('genuine current enable failure');
    }, onAction: action, onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry);
    expect(await orchestrator.launchFeature('manual', location.href)).toEqual({ ok: false, error: 'genuine current enable failure' });
    expect(contexts[0].scope!.signal.aborted).toBe(true);
    expect(await state('manual')).toMatchObject({ state: 'error', reason: 'action-failed', requestedEnabled: true });
    expect(cleanup).toHaveBeenCalledTimes(1); expect(disable).toHaveBeenCalledTimes(1); expect(action).not.toHaveBeenCalled();
    expect(await orchestrator.launchFeature('manual', location.href)).toEqual({ ok: true });
    expect(contexts).toHaveLength(2); expect(contexts[1].scope).not.toBe(contexts[0].scope);
    expect(contexts[1].scope!.signal.aborted).toBe(false); expect(action).toHaveBeenCalledTimes(1);
  });

  it('rejects an accepted child replacement during stable launch resolution before creating an owner', async () => {
    const original = createAcceptedManualChild(); await assertAcceptedManualChild(original);
    const started = deferred(); const release = deferred(); const enable = vi.fn(); const action = vi.fn();
    const entry: FeatureEntry = { onEnable: enable, onAction: action };
    const orchestrator = await prepareNavigationLaunch(entry);
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    const stableResolver = vi.mocked(resolveFeatureLaunch).getMockImplementation()!;
    let resolutions = 0;
    vi.mocked(resolveFeatureLaunch).mockImplementation(async (request) => {
      if (++resolutions === 2) { started.resolve(); await release.promise; }
      return stableResolver(request);
    });
    const launching = orchestrator.launchFeature('manual', location.href); await started.promise;
    original.remove(); await assertAcceptedManualChild(createAcceptedManualChild());
    release.resolve(); expect(await launching).toMatchObject({ ok: false });
    expect(enable).not.toHaveBeenCalled(); expect(action).not.toHaveBeenCalled();
    const fresh = await orchestrator.launchFeature('manual', location.href);
    expect(fresh).toEqual({ ok: true }); expect(enable).toHaveBeenCalledTimes(1); expect(action).toHaveBeenCalledTimes(1);
  });

  it('does not seed a denied first target that could retire a later authorized same-target execution', async () => {
    const started = deferred(); const release = deferred(); let held!: FeatureContext;
    const entry: FeatureEntry = { async onAction(context) { held = context; started.resolve(); await release.promise; } };
    const orchestrator = await prepareNavigationLaunch(entry);
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    vi.mocked(resolveFeatureLaunch).mockRejectedValueOnce(new Error('authored consent denial'));
    expect(await orchestrator.launchFeature('manual', location.href, undefined, { activateIfDisabled: true })).toMatchObject({ ok: false });
    window.history.pushState({}, '', '/app/common/search/search.nl?id=later-authorized');
    const launching = orchestrator.launchFeature('manual', location.href); await started.promise;
    const sameTargetRefresh = orchestrator.handlePageLoad(location.href);
    try { expect(held.scope!.signal.aborted).toBe(false); }
    finally { release.resolve(); await Promise.all([launching, sameTargetRefresh]); }
  });

  it.each(['off', 'navigation', 'terminal'] as const)('suppresses a genuine enable failure revoked during held cleanup: %s', async (mode) => {
    const cleanupStarted = deferred(); const releaseCleanup = deferred(); let owner!: FeatureContext;
    const disable = vi.fn(); const action = vi.fn(); const cleanup = vi.fn(async () => {
      cleanupStarted.resolve(); await releaseCleanup.promise;
    });
    const entry: FeatureEntry = { onEnable(context) {
      owner = context; context.scope!.add(cleanup); throw new Error('enable failed before held cleanup');
    }, onAction: action, onDisable: disable };
    const orchestrator = await prepareNavigationLaunch(entry);
    const launching = orchestrator.launchFeature('manual', location.href); await cleanupStarted.promise;
    const diagnostics = await import('../src/platform/runtime/feature-state'); const history: string[] = [];
    const unsubscribe = diagnostics.subscribeFeatureRuntimeState(() => {
      history.push(diagnostics.getFeatureRuntimeSnapshot().features.find((candidate) => candidate.featureId === 'manual')?.state ?? 'missing');
    });
    let revoked: Promise<unknown>;
    if (mode === 'terminal') revoked = orchestrator.disposeActiveContentFeaturesForInvalidation();
    else if (mode === 'navigation') {
      window.history.pushState({}, '', '/app/common/search/search.nl?id=cleanup-next');
      revoked = orchestrator.handlePageLoad(location.href);
    } else {
      control.toggles.manual = false; revoked = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['manual']);
    }
    try {
      expect(owner.scope!.signal.aborted).toBe(true);
      expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
    } finally { releaseCleanup.resolve(); }
    expect(await launching).toMatchObject({ ok: false }); await revoked; unsubscribe();
    expect(history).not.toContain('error'); expect(action).not.toHaveBeenCalled(); expect(cleanup).toHaveBeenCalledTimes(1);
    expect(disable).toHaveBeenCalledTimes(mode === 'terminal' ? 0 : 1);
    if (mode === 'off') expect(await state('manual')).toMatchObject({ state: 'disabled', requestedEnabled: false });
    if (mode === 'terminal') expect(await state('manual')).toMatchObject({ state: 'blocked', reason: 'runtime-disposed' });
  });
});
afterEach(async () => {
  const orchestrator = await runtime();
  await orchestrator.disposeActiveContentFeaturesForInvalidation();
  document.body.removeAttribute('data-page-theme');
});

describe('content policy cancellation through the real lifecycle orchestrator', () => {
  it.each(['enable', 'page'] as const)('retires a held auto %s scope before off can enter the queue', async (phase) => {
    const started = deferred(); const release = deferred();
    let context!: FeatureContext;
    const page = vi.fn(); const disable = vi.fn(); const late = vi.fn();
    const hook = async (current: FeatureContext) => {
      context = current;
      current.scope!.trackNode(document.body.appendChild(document.createElement('div')));
      started.resolve(); await release.promise;
      if (!current.scope!.signal.aborted) late();
      current.reportState?.('running');
    };
    control.entries.alpha = phase === 'enable'
      ? { onEnable: hook, onPageLoad: page, onDisable: disable }
      : { onPageLoad: hook, onDisable: disable };
    const orchestrator = await runtime(); const url = location.href;
    const mounting = orchestrator.handlePageLoad(url);
    await started.promise;
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    try {
      expect(context.scope!.signal.aborted).toBe(true);
      expect(await state('alpha')).toMatchObject({ requestedEnabled: true, state: 'blocked', reason: 'runtime-disposed' });
      expect(document.body.children).toHaveLength(1);
    } finally { release.resolve(); await Promise.all([mounting, off]); }
    expect(late).not.toHaveBeenCalled(); expect(page).not.toHaveBeenCalled();
    expect(disable).toHaveBeenCalledTimes(1);
    expect(await state('alpha')).toMatchObject({ requestedEnabled: false, state: 'disabled', reason: 'preference-disabled' });
  });

  it('starts page and enable disposal together despite suspended page cleanup', async () => {
    const cleanupStarted = deferred(); const release = deferred();
    let enable!: FeatureContext; let page!: FeatureContext;
    control.entries.alpha = {
      onEnable(context) { enable = context; },
      onPageLoad(context) {
        page = context;
        context.scope!.add(async () => { cleanupStarted.resolve(); await release.promise; });
      },
    };
    const orchestrator = await runtime(); const url = location.href;
    await orchestrator.handlePageLoad(url);
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    try {
      expect(page.scope!.signal.aborted).toBe(true);
      expect(enable.scope!.signal.aborted).toBe(true);
      await cleanupStarted.promise;
    } finally { release.resolve(); await off; }
  });

  it.each(['browser', 'toggles', 'settings', 'entry:alpha'])('rejects a per-feature stale %s wait before any scope exists', async (phase) => {
    const held = holdNext(phase); const enable = vi.fn();
    control.entries.alpha = { onEnable: enable };
    const orchestrator = await runtime(); const url = location.href;
    const mounting = orchestrator.handlePageLoad(url);
    await held.started.promise;
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    held.release.resolve(); await Promise.all([mounting, off]);
    expect(enable).not.toHaveBeenCalled();
    expect(await state('alpha')).toMatchObject({ state: 'disabled', requestedEnabled: false });
  });

  it('preserves unrelated pending B while retiring A before storage completes', async () => {
    control.toggles.beta = true;
    const started = deferred(); const release = deferred();
    let beta!: FeatureContext; const alphaEnable = vi.fn();
    control.entries.beta = { async onEnable(context) { beta = context; started.resolve(); await release.promise; } };
    control.entries.alpha = { onEnable: alphaEnable };
    const orchestrator = await runtime(); const url = location.href;
    const mounting = orchestrator.handlePageLoad(url); await started.promise;
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    try { expect(beta.scope!.signal.aborted).toBe(false); }
    finally { release.resolve(); await Promise.all([mounting, off]); }
    expect(alphaEnable).not.toHaveBeenCalled();
    expect(await state('beta')).toMatchObject({ state: 'running', requestedEnabled: true });
  });

  it('preserves exact unrelated active B resources, handlers, memo and draft input', async () => {
    control.toggles.beta = true;
    let beta!: FeatureContext;
    const node = document.createElement('input'); node.value = 'unsaved synthetic draft';
    const style = document.createElement('style'); const handler = vi.fn();
    let readMemo!: () => { held: string };
    control.entries.beta = {
      onEnable(context) {
        const memo = { held: 'owner B' }; readMemo = () => memo;
        beta = context; context.scope!.trackNode(document.body.appendChild(node));
        context.scope!.trackNode(document.head.appendChild(style)); context.scope!.listen(node, 'input', handler);
      },
      onDisable: vi.fn(),
    };
    const orchestrator = await runtime(); const url = location.href;
    await orchestrator.handlePageLoad(url);
    const scope = beta.scope; const memo = readMemo();
    control.toggles.alpha = false;
    await orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    expect(beta.scope).toBe(scope); expect(scope!.signal.aborted).toBe(false);
    expect(node.isConnected).toBe(true); expect(style.isConnected).toBe(true);
    expect(node.value).toBe('unsaved synthetic draft'); expect(readMemo()).toBe(memo);
    node.dispatchEvent(new Event('input')); expect(handler).toHaveBeenCalledTimes(1);
    expect(control.entries.beta.onDisable).not.toHaveBeenCalled();
  });

  it('drains retired cleanup and onDisable before rapid off-on can mount a new owner', async () => {
    const started = deferred(); const release = deferred(); const events: string[] = [];
    let enableCount = 0; let first!: FeatureContext;
    control.entries.alpha = {
      onEnable(context) { if (++enableCount === 1) first = context; events.push(`enable-${enableCount}`); },
      async onDisable() { events.push('disable-start'); started.resolve(); await release.promise; events.push('disable-end'); },
    };
    const orchestrator = await runtime(); const url = location.href;
    await orchestrator.handlePageLoad(url);
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    control.toggles.alpha = true;
    const on = orchestrator.handleFeatureTogglesChanged(url, undefined, ['alpha']);
    try {
      expect(first.scope!.signal.aborted).toBe(true);
      await started.promise;
      expect(enableCount).toBe(1);
    } finally { release.resolve(); await Promise.all([off, on]); }
    expect(events).toEqual(['enable-1', 'disable-start', 'disable-end', 'enable-2']);
  });

  it('suppresses a non-cooperative late enable rejection after retirement', async () => {
    const started = deferred(); const release = deferred();
    control.entries.alpha = { async onEnable() { started.resolve(); await release.promise; throw new Error('late native exception'); } };
    const orchestrator = await runtime(); const diagnostics = await import('../src/platform/runtime/feature-state');
    const history: string[] = []; const unsubscribe = diagnostics.subscribeFeatureRuntimeState(() => {
      history.push(diagnostics.getFeatureRuntimeSnapshot().features.find((entry) => entry.featureId === 'alpha')?.state ?? 'missing');
    });
    const mounting = orchestrator.handlePageLoad(location.href); await started.promise;
    control.toggles.alpha = false;
    const off = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['alpha']);
    const retirement = history.length;
    release.resolve(); await Promise.all([mounting, off]); unsubscribe();
    expect(history.slice(retirement)).not.toContain('error');
    expect(history.slice(retirement)).not.toContain('running');
  });

  it('retires transitive dependants immediately when a root dependency is disabled', async () => {
    control.dependencies = { alpha: ['middle'], middle: ['root'] };
    control.toggles.middle = true; control.toggles.root = true;
    let alpha!: FeatureContext; let middle!: FeatureContext;
    control.entries.alpha = { onEnable(context) { alpha = context; } };
    control.entries.middle = { onEnable(context) { middle = context; } };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href);
    control.toggles.root = false;
    const off = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['root']);
    expect(alpha.scope!.signal.aborted).toBe(true); expect(middle.scope!.signal.aborted).toBe(true);
    await off;
    expect(await state('alpha')).toMatchObject({ state: 'blocked', reason: 'dependency-disabled', requestedEnabled: true });
  });

  it.each(['unknown', 'controller', 'global'] as const)('retires pending enable through %s invalidation before the queue', async (mode) => {
    const started = deferred(); const release = deferred(); let context!: FeatureContext;
    control.entries.alpha = { async onEnable(current) { context = current; started.resolve(); await release.promise; } };
    const orchestrator = await runtime(); const mounting = orchestrator.handlePageLoad(location.href); await started.promise;
    control.toggles.alpha = false;
    const off = mode === 'global' ? orchestrator.disableActiveContentFeatures(location.href)
      : orchestrator.handleFeatureTogglesChanged(location.href, undefined, mode === 'unknown' ? undefined : ['role-account-feature-exclusions']);
    try { expect(context.scope!.signal.aborted).toBe(true); }
    finally { release.resolve(); await Promise.all([mounting, off]); }
  });

  it('retires a pending enable on real route change but keeps established enable ownership', async () => {
    const started = deferred(); const release = deferred(); let held!: FeatureContext;
    control.toggles.beta = true; let beta!: FeatureContext;
    control.entries.beta = { onEnable(context) { beta = context; } };
    control.entries.alpha = { async onEnable(context) { held = context; started.resolve(); await release.promise; } };
    const orchestrator = await runtime(); const mounting = orchestrator.handlePageLoad(location.href); await started.promise;
    window.history.pushState({}, '', '/app/common/search/search.nl?id=2');
    const navigation = orchestrator.handlePageLoad(location.href);
    try { expect(held.scope!.signal.aborted).toBe(true); expect(beta.scope!.signal.aborted).toBe(false); }
    finally { release.resolve(); await Promise.all([mounting, navigation]); }
  });

  it('rejects an accepted child replaced at the same URL while entry import is held', async () => {
    document.body.setAttribute('data-page-theme', 'next');
    const createFrame = () => {
      const frame = document.createElement('iframe'); frame.id = 'classicIframe';
      frame.src = '/app/common/search/search.nl?id=child'; document.body.append(frame);
      frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Synthetic child</div>';
      return frame;
    };
    const original = createFrame(); const oldDocument = original.contentDocument!;
    const { resolveNetSuitePageContext } = await import('../src/platform/netsuite/page-context');
    const { resolveNetSuiteUiAdapter } = await import('../src/core/netsuite/ui-adapter');
    const pageContext = resolveNetSuitePageContext(document, { hostUrl: location.href });
    expect(pageContext.targetDocument).toBe(oldDocument);
    expect(resolveNetSuiteUiAdapter(document, pageContext).contentDocument).toBe(oldDocument);
    const held = holdNext('entry:alpha'); const enable = vi.fn();
    control.entries.alpha = { onEnable: enable };
    const orchestrator = await runtime(); const mounting = orchestrator.handlePageLoad(location.href); await held.started.promise;
    original.remove(); const replacement = createFrame();
    expect(replacement.contentDocument).not.toBe(oldDocument);
    held.release.resolve(); await mounting;
    expect(enable).not.toHaveBeenCalled();
  });

  it('retains ten serialized same-target page refreshes and one enable', async () => {
    const enable = vi.fn(); const cleanup = vi.fn(); const page = vi.fn((context: FeatureContext) => { context.scope!.add(cleanup); });
    control.entries.alpha = { onEnable: enable, onPageLoad: page };
    const orchestrator = await runtime(); const url = location.href;
    await Promise.all(Array.from({ length: 10 }, () => orchestrator.handlePageLoad(url)));
    expect(enable).toHaveBeenCalledTimes(1); expect(page).toHaveBeenCalledTimes(10); expect(cleanup).toHaveBeenCalledTimes(9);
  });

  it('terminal invalidation includes retired and pending scopes without broad onDisable hooks', async () => {
    const started = deferred(); const release = deferred(); let context!: FeatureContext; const disable = vi.fn();
    control.entries.alpha = { async onEnable(current) { context = current; started.resolve(); await release.promise; }, onDisable: disable };
    const orchestrator = await runtime(); const mounting = orchestrator.handlePageLoad(location.href); await started.promise;
    const off = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['alpha']);
    await orchestrator.disposeActiveContentFeaturesForInvalidation();
    expect(context.scope!.signal.aborted).toBe(true);
    release.resolve(); await Promise.all([mounting, off]);
    expect(disable).not.toHaveBeenCalled();
  });

  it('fails a held manual action after retirement instead of returning ready or ok', async () => {
    control.toggles.alpha = false; control.toggles.manual = true;
    const started = deferred(); const release = deferred(); let action!: FeatureContext;
    const entry: FeatureEntry = { async onAction(context) { action = context; started.resolve(); await release.promise; } };
    control.entries.manual = entry;
    const { contentFeatureRegistry } = await import('../src/core/content-feature-registry');
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    const feature = contentFeatureRegistry.find((candidate) => candidate.id === 'manual')!;
    vi.mocked(resolveFeatureLaunch).mockResolvedValue({ activated: false, entry, feature,
      context: { manifest: feature, url: location.href, frame: { isTopFrame: true }, settings: {} } });
    const orchestrator = await runtime(); const launching = orchestrator.launchFeature('manual', location.href); await started.promise;
    control.toggles.manual = false;
    const off = orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['manual']);
    try { expect(action.scope!.signal.aborted).toBe(true); }
    finally { release.resolve(); }
    expect(await launching).toMatchObject({ ok: false }); await off;
    expect(await state('manual')).toMatchObject({ state: 'disabled', requestedEnabled: false });
  });

  it('a native cleanup exception still releases the other owner resources', async () => {
    let context!: FeatureContext; const cleanup = vi.fn();
    control.entries.alpha = { onEnable(current) {
      context = current; current.scope!.add(cleanup);
      current.scope!.add(() => { throw new Error('synthetic native cleanup'); });
    } };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href);
    control.toggles.alpha = false; await orchestrator.handleFeatureTogglesChanged(location.href, undefined, ['alpha']);
    expect(context.scope!.signal.aborted).toBe(true); expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('does not log warnings or report load-failed when entry load is aborted due to target invalidation', async () => {
    document.body.setAttribute('data-page-theme', 'next');
    const createFrame = () => {
      const frame = document.createElement('iframe'); frame.id = 'classicIframe';
      frame.src = '/app/common/search/search.nl?id=child'; document.body.append(frame);
      frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Synthetic child</div>';
      return frame;
    };
    const original = createFrame();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    control.toggles.alpha = true;
    control.toggles.beta = true;
    const held = holdNext('entry:alpha');
    const orchestrator = await runtime();
    const mounting = orchestrator.handlePageLoad(location.href);
    await held.started.promise;

    // Replace child frame while entry load is in-flight, invalidating ContentTarget
    original.remove();
    createFrame();
    held.release.resolve();
    await mounting;

    expect(warnSpy).not.toHaveBeenCalledWith(
      expect.stringContaining('failed to load entry'),
      expect.anything(),
    );
    const alphaState = await state('alpha');
    expect(alphaState?.state).not.toBe('error');
    warnSpy.mockRestore();
  });
});
