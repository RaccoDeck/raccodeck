// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import type { FeatureContext, FeatureEntry } from '../src/core/feature-contract';

const control = vi.hoisted(() => ({
  entries: {} as Record<string, FeatureEntry>, toggles: {} as Record<string, boolean>,
  settings: {} as Record<string, Record<string, string | boolean | number>>,
  holds: {} as Record<string, (() => Promise<void>) | undefined>,
  preferenceFailure: undefined as 'io' | 'malformed' | 'settings' | undefined, missingPreferences: false, legacyDefault: false,
}));
vi.mock('../src/core/content-feature-registry', () => ({
  contentFeatureRegistry: ['auto', 'persistent', 'manual', 'dependency', 'role-account-feature-exclusions'].map(id => ({
    id, version: '1', author: 'fixture', license: 'MIT', nameKey: 'fixture', descriptionKey: 'fixture', categoryKey: 'fixture',
    type: id === 'persistent' || id === 'manual' ? 'manual' : 'auto', contentLifecycle: id === 'persistent', runtime: 'content',
    surface: 'inline', get defaultEnabled() { return id === 'auto' && control.legacyDefault; }, riskLevel: 'read', netSuiteApis: ['url'], requiredUiCapabilities: [],
    browserSupport: { chromium: true, firefox: true, safari: false }, cleanupRequired: true,
    requiredFeatureIds: id === 'persistent' ? ['dependency'] : undefined,
    load: async () => control.entries[id] ?? {},
  })),
}));
vi.mock('../src/core/browser/capabilities', () => ({
  getBrowserSupport: async () => { await control.holds.browser?.(); return { chromium: true, firefox: false, safari: false }; },
  isFeatureSupported: () => true,
}));
vi.mock('../src/core/feature-loader', () => ({ loadFeatureEntry: async (feature: { id: string }) => {
  await control.holds.entry?.(); return control.entries[feature.id] ?? {};
} }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: async () => {
  const failure = control.preferenceFailure;
  const snapshot = control.missingPreferences ? {} : { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: failure === 'malformed' ? [] : { ...control.toggles }, featureSettings: failure === 'settings' ? { auto: [] } : structuredClone(control.settings) };
  await control.holds.toggles?.(); await control.holds.settings?.();
  if (failure === 'io') throw Error('fixture storage unavailable'); return snapshot;
} } } } }));
vi.mock('../src/core/storage/feature-toggles', async importOriginal => ({
  ...(await importOriginal<typeof import('../src/core/storage/feature-toggles')>()),
  getFeatureToggles: async () => { const snapshot = control.preferenceFailure ? {} : { ...control.toggles }; await control.holds.toggles?.(); return snapshot; },
  getFeatureSettings: async () => { const snapshot = structuredClone(control.settings); await control.holds.settings?.(); return snapshot; },
  getResolvedFeatureSettings: (feature: { id: string }, settings: typeof control.settings) => settings[feature.id] ?? {},
  isFeatureEnabled: (feature: { id: string; defaultEnabled: boolean }, toggles: typeof control.toggles) => toggles[feature.id] ?? feature.defaultEnabled,
}));
// Authored registry/storage IO only. The orchestrator, scopes, target adapters,
// exclusion parser and Saved Search grant are real; no native operation receiver.
vi.mock('../src/core/feature-launch-service', () => ({ resolveFeatureLaunch: vi.fn() }));
function deferred() { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; }
async function runtime() { return import('../src/core/content-orchestrator'); }
type Runtime = Awaited<ReturnType<typeof runtime>> & {
  suspendContentFeaturesForPageHide?: () => void;
  resumeContentFeaturesAfterPageShow?: (url: string) => Promise<void>;
};
// Before correction117 these transitions are absent; assertions below exercise
// the resulting live scopes/queued work rather than merely asserting an export.
function suspend(orchestrator: Runtime) { orchestrator.suspendContentFeaturesForPageHide?.(); }
function resume(orchestrator: Runtime) { return orchestrator.resumeContentFeaturesAfterPageShow?.(location.href) ?? orchestrator.handlePageLoad(location.href); }
async function hold(phase: string) {
  const started = deferred(), release = deferred();
  control.holds[phase] = async () => { delete control.holds[phase]; started.resolve(); await release.promise; };
  return { started, release };
}
beforeEach(() => {
  vi.resetModules(); vi.clearAllMocks(); control.entries = {}; control.holds = {}; control.settings = {};
  control.preferenceFailure = undefined; control.missingPreferences = false; control.legacyDefault = false;
  control.toggles = { auto: true, persistent: true, dependency: true, manual: true };
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://123.app.netsuite.com/app/common/search/search.nl?id=1');
  document.body.innerHTML = '<div class="uir-page-title">Fixture</div><input id="native" value="server">';
  document.body.dataset.pageTheme = 'classic';
});
afterEach(async () => { const orchestrator = await runtime(); await orchestrator.disposeActiveContentFeaturesForInvalidation(); vi.restoreAllMocks(); });

describe('shared cached-page scope transitions117', () => {
  it.each(['io', 'malformed', 'settings'] as const)('denies legacy defaults with %s preferences and retries a fresh read130', async failure => {
    control.legacyDefault = true; control.preferenceFailure = failure; const enabled = vi.fn(); control.entries.auto = { onEnable: enabled };
    const orchestrator = await runtime();
    const result = await orchestrator.handlePageLoad(location.href).then(() => undefined, error => error);
    expect(enabled).not.toHaveBeenCalled(); expect(result).toBeInstanceOf(Error);
    control.preferenceFailure = undefined; control.toggles.auto = false;
    await orchestrator.handlePageLoad(location.href); expect(enabled).not.toHaveBeenCalled();
    control.toggles.auto = true; await orchestrator.handlePageLoad(location.href); expect(enabled).toHaveBeenCalledTimes(1);
  });

  it('keeps legitimate missing keys distinct from unreadable preferences130', async () => {
    control.missingPreferences = true; control.legacyDefault = true; const enabled = vi.fn(); control.entries.auto = { onEnable: enabled };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href); expect(enabled).toHaveBeenCalledTimes(1);
  });

  it('revokes unrelated active scopes when a targeted reconciliation cannot read preferences130', async () => {
    let held!: FeatureContext; const cleanup = vi.fn(); control.entries.persistent = { onEnable(context) { held = context; context.scope!.add(cleanup); } };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href); expect(held.scope!.signal.aborted).toBe(false);
    control.preferenceFailure = 'io';
    const result = await orchestrator.handleFeatureTogglesChanged(location.href, { isTopFrame: true }, ['auto']).then(() => undefined, error => error);
    expect(held.scope!.signal.aborted).toBe(true); expect(cleanup).toHaveBeenCalledTimes(1); expect(result).toBeInstanceOf(Error);
    control.preferenceFailure = undefined; await orchestrator.handlePageLoad(location.href); expect(held.scope!.signal.aborted).toBe(false);
  });

  it('does not let a pre-departure failed read revoke a fresh return owner130', async () => {
    const contexts: FeatureContext[] = []; control.entries.persistent = { onEnable(context) { contexts.push(context); } };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href);
    const wait = await hold('toggles'); control.preferenceFailure = 'io';
    const old = orchestrator.handleFeatureTogglesChanged(location.href, { isTopFrame: true }, ['auto']); await wait.started.promise;
    suspend(orchestrator); control.preferenceFailure = undefined;
    await resume(orchestrator); expect(contexts).toHaveLength(2); expect(contexts[1].scope!.signal.aborted).toBe(false);
    wait.release.resolve(); await old; await Promise.resolve(); await Promise.resolve();
    expect(contexts[1].scope!.signal.aborted).toBe(false);
  });
  it('synchronously retires active page/enable grants, preserves native values/raw drafts, and remounts persistent lifecycle without replaying manual actions', async () => {
    const contexts: FeatureContext[] = [], pages: FeatureContext[] = []; const action = vi.fn(), cleanup = vi.fn();
    const grants = await import('../src/core/write/saved-search-draft-authorization');
    control.entries.persistent = { onEnable(context) { contexts.push(context); context.scope!.add(cleanup); grants.registerSavedSearchDraftRuntime(document, location.href, context.scope!); } };
    control.entries.auto = { onPageLoad(context) { pages.push(context); context.scope!.add(() => { throw Error('faulty cleanup'); }); } };
    control.entries.manual = { onAction: action };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href);
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    const { contentFeatureRegistry } = await import('../src/core/content-feature-registry');
    vi.mocked(resolveFeatureLaunch).mockImplementation(async request => {
      request.assertAuthorized?.(); return { activated: false, entry: control.entries.manual, feature: contentFeatureRegistry.find(feature => feature.id === 'manual')!, context: { url: request.url } };
    });
    expect(await orchestrator.launchFeature('manual', location.href)).toEqual({ ok: true });
    const native = document.querySelector<HTMLInputElement>('#native')!; native.value = 'newer native draft';
    sessionStorage.setItem('raw-draft-fixture', '{"text":"raw unsaved"}');
    expect(grants.getSavedSearchDraftRuntimeError(location.href)).toBeUndefined();
    suspend(orchestrator);
    expect(contexts[0].scope!.signal.aborted).toBe(true); expect(pages[0].scope!.signal.aborted).toBe(true);
    expect(grants.getSavedSearchDraftRuntimeError(location.href)).toBeTypeOf('string');
    await resume(orchestrator);
    expect(contexts).toHaveLength(2); expect(contexts[1].scope).not.toBe(contexts[0].scope);
    expect(contexts[1].scope!.signal.aborted).toBe(false); expect(grants.getSavedSearchDraftRuntimeError(location.href)).toBeUndefined();
    expect(cleanup).toHaveBeenCalledTimes(1); expect(action).toHaveBeenCalledTimes(1);
    expect(document.querySelector('#native')).toBe(native); expect(native.value).toBe('newer native draft');
    expect(sessionStorage.getItem('raw-draft-fixture')).toBe('{"text":"raw unsaved"}');
    await resume(orchestrator); expect(contexts).toHaveLength(2);
  });

  it.each(['enable', 'page', 'manual-enable', 'manual-action'] as const)('revokes an awaiting %s owner immediately and rejects stale same-URL work after resume', async phase => {
    const started = deferred(), release = deferred(); let held!: FeatureContext; const late = vi.fn(), action = vi.fn();
    const waiting = async (context: FeatureContext) => { held = context; started.resolve(); await release.promise; if (!context.scope!.signal.aborted) late(); };
    control.toggles.persistent = false;
    control.entries.auto = phase === 'enable' ? { onEnable: waiting } : phase === 'page' ? { onPageLoad: waiting } : {};
    control.entries.manual = phase === 'manual-enable' ? { onEnable: waiting, onAction: action } : { onAction: waiting };
    const orchestrator = await runtime();
    const { resolveFeatureLaunch } = await import('../src/core/feature-launch-service');
    const { contentFeatureRegistry } = await import('../src/core/content-feature-registry');
    vi.mocked(resolveFeatureLaunch).mockImplementation(async request => { request.assertAuthorized?.(); return { activated: false, entry: control.entries.manual, feature: contentFeatureRegistry.find(feature => feature.id === 'manual')!, context: { url: request.url } }; });
    const manual = phase.startsWith('manual');
    const operation = manual ? orchestrator.launchFeature('manual', location.href) : orchestrator.handlePageLoad(location.href);
    await started.promise;
    try {
      suspend(orchestrator); expect(held.scope!.signal.aborted).toBe(true);
      expect(orchestrator.getLatestFeatureLaunchIntent().pending).toBe(false);
      control.entries.auto = {}; control.toggles.auto = false;
      const resuming = resume(orchestrator); release.resolve();
      if (manual) expect(await operation).toMatchObject({ ok: false }); else await operation;
      await resuming; expect(late).not.toHaveBeenCalled(); expect(action).not.toHaveBeenCalled();
    } finally { release.resolve(); await operation; }
  });

  it.each(['browser', 'toggles', 'settings', 'entry'])('rejects the pre-departure %s snapshot and reads fresh settings after return', async phase => {
    const enabled = vi.fn(); control.toggles.persistent = false; control.entries.auto = { onEnable: enabled };
    control.settings.auto = { marker: 'old' }; const wait = await hold(phase); const orchestrator = await runtime();
    const old = orchestrator.handlePageLoad(location.href); await wait.started.promise;
    suspend(orchestrator); control.settings.auto = { marker: 'fresh' }; const returned = resume(orchestrator); wait.release.resolve();
    await Promise.all([old, returned]); expect(enabled).toHaveBeenCalledTimes(1);
    expect(enabled.mock.calls[0][0].settings).toEqual({ marker: 'fresh' });
  });

  it.each(['off', 'dependency', 'policy'])('keeps a feature disabled after missed %s changes and blocks all public launch/page/toggle paths while suspended', async change => {
    const enabled = vi.fn(); control.entries.persistent = { onEnable: enabled };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href); suspend(orchestrator);
    if (change === 'off') control.toggles.persistent = false;
    if (change === 'dependency') control.toggles.dependency = false;
    if (change === 'policy') {
      control.toggles['role-account-feature-exclusions'] = true;
      control.settings['role-account-feature-exclusions'] = { policyJson: JSON.stringify({ rules: [{ id: 'cached', featureIds: ['persistent'], accountIds: ['123'] }] }) };
    }
    await orchestrator.handlePageLoad(location.href); await orchestrator.handleFeatureTogglesChanged(location.href);
    expect(await orchestrator.launchFeature('manual', location.href)).toMatchObject({ ok: false });
    expect(enabled).toHaveBeenCalledTimes(1); await resume(orchestrator); expect(enabled).toHaveBeenCalledTimes(1);
  });

  it('never revives terminal invalidation and rebuilds only the current accepted iframe after departure', async () => {
    document.body.dataset.pageTheme = 'next';
    const frame = document.createElement('iframe'); frame.id = 'classicIframe'; frame.src = '/app/common/search/search.nl?id=child'; document.body.append(frame);
    frame.contentDocument!.body.innerHTML = '<div class="uir-page-title">Child</div>';
    const contexts: FeatureContext[] = []; control.entries.persistent = { onEnable(context) { contexts.push(context); } };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href);
    expect(contexts[0].uiAdapter!.contentDocument).toBe(frame.contentDocument);
    suspend(orchestrator); frame.remove();
    const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; replacement.src = frame.src; document.body.append(replacement);
    replacement.contentDocument!.body.innerHTML = '<div class="uir-page-title">Replacement</div>';
    await resume(orchestrator); expect(contexts[1].uiAdapter!.contentDocument).toBe(replacement.contentDocument);
    await orchestrator.disposeActiveContentFeaturesForInvalidation(); await resume(orchestrator);
    expect(contexts).toHaveLength(2); expect(contexts[1].scope!.signal.aborted).toBe(true);
  });

  it('clears cached-page suspension without enabling features when bypassed, then accepts a fresh explicit bypass resume', async () => {
    const enabled = vi.fn(); control.entries.persistent = { onEnable: enabled };
    const orchestrator = await runtime(); await orchestrator.handlePageLoad(location.href); suspend(orchestrator);
    await orchestrator.resumeContentFeaturesAfterPageShow(location.href, { isTopFrame: true }, { reconcile: false });
    expect(enabled).toHaveBeenCalledTimes(1);
    await orchestrator.handlePageLoad(location.href); expect(enabled).toHaveBeenCalledTimes(2);
  });
});
