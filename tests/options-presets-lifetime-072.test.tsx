// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it as nativeIt, vi } from 'vitest';
import { currentUiFixture, UiFixtureLifetime, withUiFixtureTests } from './helpers/ui-fixture-lifetime';

const native = vi.hoisted(() => ({
  runtime: { id: 'preset-ui-071', getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })), getManifest: vi.fn(() => ({ permissions: ['storage'], optional_permissions: ['contextMenus', 'tabGroups'] })), getURL: vi.fn((p: string) => `chrome-extension://preset-ui${p}`), sendMessage: vi.fn() },
  i18n: { getMessage: vi.fn(() => ''), getUILanguage: vi.fn(() => 'en') },
  permissions: { contains: vi.fn(), request: vi.fn(), remove: vi.fn() },
  storage: { local: { get: vi.fn(), set: vi.fn() }, session: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
}));
vi.mock('wxt/browser', () => ({ browser: native }));
// Frozen bilingual fixture labels fill only keys absent from the real catalogue.
const presetLabels = vi.hoisted(() => ({
  "presetPanelTitle": {
    "en": "Role presets",
    "fr": "Profils de modules"
  },
  "presetPanelDescription": {
    "en": "Review the exact preference changes before applying a role preset.",
    "fr": "Vérifiez les changements exacts avant d’appliquer un profil."
  },
  "presetPreviewAction": {
    "en": "Review changes",
    "fr": "Vérifier les changements"
  },
  "presetReviewTitle": {
    "en": "Review preference changes",
    "fr": "Vérifier les changements de préférences"
  },
  "presetRestoreTitle": {
    "en": "Review restoration",
    "fr": "Vérifier la restauration"
  },
  "presetPreviewLoading": {
    "en": "Reading a preview…",
    "fr": "Lecture de l’aperçu…"
  },
  "presetCommitLoading": {
    "en": "Applying reviewed changes… Closing this page cannot cancel a dispatched write.",
    "fr": "Application des changements vérifiés… Fermer cette page ne peut pas annuler une écriture déjà envoyée."
  },
  "presetPreviewFailed": {
    "en": "Preview unavailable or conflicting. Refresh the preview from current preferences.",
    "fr": "Aperçu indisponible ou en conflit. Actualisez l’aperçu depuis les préférences actuelles."
  },
  "presetCommitFailed": {
    "en": "Changes were not confirmed. Refresh preferences and review again.",
    "fr": "Les changements n’ont pas été confirmés. Actualisez les préférences et vérifiez à nouveau."
  },
  "presetPreviewStale": {
    "en": "Preferences changed. Refresh this preview before applying.",
    "fr": "Les préférences ont changé. Actualisez cet aperçu avant d’appliquer."
  },
  "presetPreviewExpired": {
    "en": "This preview expired. Refresh it before applying.",
    "fr": "Cet aperçu a expiré. Actualisez-le avant d’appliquer."
  },
  "presetRawChanges": {
    "en": "Raw preferences changed",
    "fr": "Préférences enregistrées modifiées"
  },
  "presetAddedSlots": {
    "en": "New saved choices",
    "fr": "Nouveaux choix enregistrés"
  },
  "presetRemovedSlots": {
    "en": "Saved choices removed",
    "fr": "Choix enregistrés supprimés"
  },
  "presetEnabledEffects": {
    "en": "Effective activations",
    "fr": "Activations effectives"
  },
  "presetDisabledEffects": {
    "en": "Effective deactivations",
    "fr": "Désactivations effectives"
  },
  "presetDependencies": {
    "en": "Dependencies enabled",
    "fr": "Dépendances activées"
  },
  "presetConsentEffects": {
    "en": "Sensitive activations requiring consent",
    "fr": "Activations sensibles nécessitant un accord"
  },
  "presetPermissionEffects": {
    "en": "Optional browser permissions",
    "fr": "Permissions facultatives du navigateur"
  },
  "presetUnsupportedEffects": {
    "en": "Unsupported saved intent retained",
    "fr": "Choix enregistrés non pris en charge conservés"
  },
  "presetProtectedChoices": {
    "en": "Choices outside this browser’s preset scope are retained.",
    "fr": "Les choix hors du périmètre du profil pour ce navigateur sont conservés."
  },
  "presetFeatureColumn": {
    "en": "Module",
    "fr": "Module"
  },
  "presetBeforeColumn": {
    "en": "Before",
    "fr": "Avant"
  },
  "presetAfterColumn": {
    "en": "After",
    "fr": "Après"
  },
  "presetAbsentChoice": {
    "en": "Not saved; default",
    "fr": "Non enregistré ; valeur par défaut"
  },
  "presetSavedChoice": {
    "en": "Saved",
    "fr": "Enregistré"
  },
  "presetChoiceOn": {
    "en": "On",
    "fr": "Activé"
  },
  "presetChoiceOff": {
    "en": "Off",
    "fr": "Désactivé"
  },
  "presetPreviewExpires": {
    "en": "Preview expires at",
    "fr": "L’aperçu expire à"
  },
  "presetApplyReviewed": {
    "en": "Apply reviewed changes",
    "fr": "Appliquer les changements vérifiés"
  },
  "presetRefreshPreview": {
    "en": "Refresh preview",
    "fr": "Actualiser l’aperçu"
  },
  "presetCloseReview": {
    "en": "Close review",
    "fr": "Fermer la vérification"
  },
  "presetAppliedVerified": {
    "en": "Changes applied and verified.",
    "fr": "Changements appliqués et vérifiés."
  },
  "presetAppliedUnknown": {
    "en": "Write acknowledged; verification unavailable. Refresh preferences before another action.",
    "fr": "Écriture confirmée ; vérification indisponible. Actualisez les préférences avant une autre action."
  },
  "presetUnchanged": {
    "en": "No preference changes were needed.",
    "fr": "Aucun changement de préférence n’était nécessaire."
  },
  "presetCancelled": {
    "en": "Cancelled. No preset write was dispatched.",
    "fr": "Annulé. Aucune écriture du profil n’a été envoyée."
  },
  "presetUncertain": {
    "en": "Outcome unconfirmed. The write may have completed. Refresh preferences; do not replay this preview.",
    "fr": "Résultat non confirmé. L’écriture a pu aboutir. Actualisez les préférences ; ne réutilisez pas cet aperçu."
  },
  "presetCleanupWarning": {
    "en": "Permission reservation cleanup was not confirmed. The commit outcome above is unchanged.",
    "fr": "Le nettoyage de la réservation de permission n’a pas été confirmé. Le résultat de l’écriture ci-dessus reste inchangé."
  },
  "presetReviewRestore": {
    "en": "Review restoration",
    "fr": "Vérifier la restauration"
  },
  "presetReceiptLimit": {
    "en": "Restoration is held in memory for up to five minutes and may be lost after restart or eviction.",
    "fr": "La restauration reste en mémoire au plus cinq minutes et peut être perdue après un redémarrage ou une éviction."
  },
  "presetRecommendations": {
    "en": "recommended modules",
    "fr": "modules recommandés"
  },
  "presetPermissionContextMenus": {
    "en": "Context menus",
    "fr": "Menus contextuels"
  },
  "presetPermissionTabGroups": {
    "en": "Tab groups",
    "fr": "Groupes d’onglets"
  }
}));
vi.mock('../public/_locales/en/messages.json', async (original) => {
  const actual = await original<{ default: Record<string, unknown> }>();
  return { default: { ...actual.default, ...Object.fromEntries(Object.entries(presetLabels).filter(([key]) => !Object.hasOwn(actual.default, key)).map(([key, pair]) => [key, { message: pair.en }])) } };
});
vi.mock('../public/_locales/fr/messages.json', async (original) => {
  const actual = await original<{ default: Record<string, unknown> }>();
  return { default: { ...actual.default, ...Object.fromEntries(Object.entries(presetLabels).filter(([key]) => !Object.hasOwn(actual.default, key)).map(([key, pair]) => [key, { message: pair.fr }])) } };
});
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { featureRegistry } from '../src/core/feature-registry';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { setLocalePreference } from '../src/ui/i18n';
import type { FeaturePresetPreview } from '../src/core/messaging/feature-storage-mutations';

let owner = new UiFixtureLifetime();
const it = withUiFixtureTests(nativeIt, () => owner);
let mounted: Root | undefined;
let container: HTMLDivElement;
let state: Record<string, any>;
let session: Record<string, any>;
let listeners: Set<(changes: any, area: string) => void>;
let grants: Set<string>;
let calls: string[];
let lastPreview: FeaturePresetPreview;
let loseReply: boolean;
let unknownVerification: boolean;
let releaseFailure: boolean;
let executor: FeatureStorageMutationExecutor;
const initialUrl = location.href;
const initialActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
const initialConfirm = Object.getOwnPropertyDescriptor(window, 'confirm');
const confirmMock = vi.fn(() => true);
afterAll(() => {
  if (initialActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialActEnvironment);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  if (initialConfirm) Object.defineProperty(window, 'confirm', initialConfirm);
  else Reflect.deleteProperty(window, 'confirm');
});
function emit(values: Record<string, unknown>) { act(() => { for (const listener of listeners) listener(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { newValue: structuredClone(v) }])), 'local'); }); }
beforeEach(() => {
  owner = new UiFixtureLifetime();
  state = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: Object.fromEntries(featureRegistry.map(f => [f.id, false])), featureSettings: {}, featureSettingsVersions: {}, uiLanguagePreference: 'en' };
  session = {}; listeners = new Set(); grants = new Set(); calls = []; loseReply = false; unknownVerification = false; releaseFailure = false;
  vi.clearAllMocks();
  history.replaceState(null, '', '#overview');
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true, writable: true });
  confirmMock.mockReset(); confirmMock.mockReturnValue(true);
  Object.defineProperty(window, 'confirm', { value: confirmMock, configurable: true, writable: true });
  native.storage.onChanged.addListener.mockImplementation(fn => listeners.add(fn));
  native.storage.onChanged.removeListener.mockImplementation(fn => listeners.delete(fn));
  native.storage.local.get.mockImplementation(async keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter(k => Object.hasOwn(state, k)).map(k => [k, structuredClone(state[k])])));
  native.storage.local.set.mockImplementation(async values => {
    calls.push('write'); Object.assign(state, structuredClone(values)); emit(values);
    if (unknownVerification) { unknownVerification = false; native.storage.local.get.mockRejectedValueOnce(new Error('PRIVATE verification failure')); }
  });
  native.storage.session.get.mockImplementation(async keys => {
    if (keys == null) return structuredClone(session);
    const requested = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
    return Object.fromEntries(requested.filter(key => Object.hasOwn(session, key) || (typeof keys === 'object' && !Array.isArray(keys)))
      .map(key => [key, structuredClone(Object.hasOwn(session, key) ? session[key] : keys[key])]));
  });
  native.storage.session.set.mockImplementation(async values => Object.assign(session, structuredClone(values)));
  native.storage.session.remove.mockImplementation(async keys => { if (releaseFailure) throw new Error('PRIVATE cleanup'); for (const k of Array.isArray(keys) ? keys : [keys]) delete session[k]; });
  native.permissions.contains.mockImplementation(async ({ permissions }) => permissions.every((p: string) => grants.has(p)));
  native.permissions.request.mockImplementation(({ permissions }) => { calls.push('request'); permissions.forEach((p: string) => grants.add(p)); return Promise.resolve(true); });
  native.permissions.remove.mockImplementation(async ({ permissions }) => { permissions.forEach((p: string) => grants.delete(p)); return true; });
  executor = new FeatureStorageMutationExecutor(native.storage.local, featureRegistry, undefined, []);
  native.runtime.sendMessage.mockImplementation(request => {
    const captured = currentUiFixture();
    return captured.track((async () => {
      calls.push(request.mutation.type);
      const response = await runFeatureStorageMutationInBackground(request, { id: native.runtime.id }, executor);
      if (response.ok && response.presetResult?.kind === 'preview') lastPreview = response.presetResult;
      if (loseReply && request.mutation.type === 'feature.preset-apply') { loseReply = false; throw new Error('PRIVATE lost reply'); }
      return response;
    })());
  });
});
afterEach(async () => {
  const retired = owner; retired.dispose(); await retired.drain();
  await act(async () => mounted?.unmount()); mounted = undefined; container?.remove();
  vi.useRealTimers(); vi.restoreAllMocks(); history.replaceState(null, '', initialUrl);
});
async function tick() { const captured = currentUiFixture(); await captured.wait(() => captured.track(Promise.resolve(act(async () => { await captured.delay(); })))); }
async function until(condition: () => boolean) { const captured = currentUiFixture(); for (let i = 0; i < 40; i++) { captured.assertActive(); if (condition()) return; await captured.wait(tick); } throw new Error('Expected UI did not settle'); }
function node(id: string): HTMLElement { currentUiFixture().assertActive(); const n = container.querySelector(`[data-testid="${id}"]`); if (!(n instanceof HTMLElement)) throw new Error(`Missing ${id}`); return n; }
async function click(id: string) { const captured = currentUiFixture(); await captured.wait(() => captured.track(Promise.resolve(act(async () => { node(id).click(); await captured.delay(); })))); }
async function render() {
  const captured = currentUiFixture(); container = document.createElement('div'); document.body.append(container); mounted = createRoot(container);
  await captured.wait(() => captured.track(Promise.resolve(act(async () => { mounted!.render(<OptionsApp />); await captured.delay(); }))));
  await until(() => !!container.querySelector('[data-testid="preset-preview-developer-pro"]') && !node('preset-preview-developer-pro').hasAttribute('disabled') && !container.querySelector('.nsp-presets-section')?.hasAttribute('disabled'));
  calls = []; native.storage.local.set.mockClear(); native.permissions.request.mockClear();
}
async function preview() { await click('preset-preview-developer-pro'); await until(() => !!container.querySelector('[data-testid="preset-review"]')); }
async function apply() { await click('preset-apply-reviewed'); await until(() => !!container.querySelector('[data-testid="preset-outcome"]')); }
async function restorePreview() { await until(() => !container.querySelector('.nsp-presets-section')?.hasAttribute('disabled')); await click('preset-restore-preview'); await until(() => !!container.querySelector('[data-testid="preset-review"]')); }

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function timerAct(action: () => void = () => {}) {
  const captured = currentUiFixture();
  await captured.wait(() => captured.track(Promise.resolve(act(async () => { action(); await vi.advanceTimersByTimeAsync(0); }))));
}
async function timerPreview() {
  await timerAct(() => node('preset-preview-developer-pro').click());
  expect(node('preset-review')).toBeDefined();
}
async function navigate(index: number) {
  const target = container.querySelectorAll<HTMLButtonElement>('.nsp-nav-button')[index];
  expect(target).toBeDefined();
  await currentUiFixture().wait(() => act(async () => { target.click(); }));
}

describe('actual preset panel expiry and owner generations', () => {
  it('expires its real preview timer without changing raw preferences or grants, then prevents commit', async () => {
    delete state.featureToggles['console-module-loader'];
    state.featureToggles['future-unrelated'] = true; grants.add('contextMenus');
    await render(); const raw = structuredClone(state), originalGrants = [...grants];
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    await timerPreview();
    expect(lastPreview.slots.find(slot => slot.featureId === 'console-module-loader')?.before).toBeNull();
    expect(node('preset-apply-reviewed').hasAttribute('disabled')).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(lastPreview.expiresAt - Date.now()); });
    expect(node('preset-transaction-status').textContent).toContain('expired');
    expect(node('preset-apply-reviewed').hasAttribute('disabled')).toBe(true);
    await timerAct(() => node('preset-apply-reviewed').click());
    expect(calls).not.toContain('feature.preset-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
    expect(state).toEqual(raw); expect([...grants]).toEqual(originalGrants);
  });

  it('clears the closed preview timer and keeps the next generation valid until its own expiry', async () => {
    await render(); vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    await timerPreview(); const firstExpiry = lastPreview.expiresAt, firstToken = lastPreview.token;
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    const timersBeforeClose = vi.getTimerCount(); expect(timersBeforeClose).toBeGreaterThan(0);
    await timerAct(() => node('preset-close-review').click());
    expect(container.querySelector('[data-testid="preset-review"]')).toBeNull();
    expect(vi.getTimerCount()).toBe(timersBeforeClose - 1);
    await timerPreview(); const secondExpiry = lastPreview.expiresAt;
    expect(lastPreview.token).not.toBe(firstToken); expect(secondExpiry).toBeGreaterThan(firstExpiry);
    await act(async () => { await vi.advanceTimersByTimeAsync(firstExpiry - Date.now()); });
    expect(node('preset-apply-reviewed').hasAttribute('disabled')).toBe(false);
    expect(container.querySelector('[data-testid="preset-transaction-status"]')?.textContent ?? '').not.toContain('expired');
    await act(async () => { await vi.advanceTimersByTimeAsync(secondExpiry - Date.now()); });
    expect(node('preset-apply-reviewed').hasAttribute('disabled')).toBe(true);
    expect(calls).not.toContain('feature.preset-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });

  it('discards an actual native preview read after navigation and preserves newer absent/false/unrelated choices', async () => {
    await render(); const hold = deferred<void>(), entered = deferred<void>();
    const get = native.storage.local.get.getMockImplementation()!;
    native.storage.local.get.mockImplementationOnce(async keys => { const snapshot = await get(keys); entered.resolve(); await hold.promise; return snapshot; });
    let response: Promise<unknown> | undefined;
    try {
      await click('preset-preview-developer-pro'); await currentUiFixture().wait(() => entered.promise);
      response = native.runtime.sendMessage.mock.results.at(-1)?.value;
      expect(response).toBeInstanceOf(Promise);
      await navigate(1); expect(container.querySelector('.nsp-presets-section')).toBeNull();
      delete state.featureToggles['console-module-loader']; state.featureToggles['browser-context-menu'] = false;
      state.featureToggles['future-unrelated'] = true; state.featureSettings = { future: { value: 'newer' } };
      emit({ featureToggles: state.featureToggles, featureSettings: state.featureSettings });
      await navigate(0); await until(() => !!container.querySelector('[data-testid="preset-preview-developer-pro"]'));
      hold.resolve(); await currentUiFixture().wait(() => act(async () => { await response; })); await tick();
      expect(container.querySelector('[data-testid="preset-review"]')).toBeNull();
      expect(container.querySelector('[data-testid="preset-outcome"]')).toBeNull();
      expect(container.querySelector('[data-testid="preset-transaction-status"]')).toBeNull();
      expect(calls).not.toContain('feature.preset-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
      expect(Object.hasOwn(state.featureToggles, 'console-module-loader')).toBe(false);
      expect(state.featureToggles['browser-context-menu']).toBe(false); expect(state.featureToggles['future-unrelated']).toBe(true);
      expect(state.featureSettings).toEqual({ future: { value: 'newer' } });
    } finally {
      hold.resolve(); if (response) await currentUiFixture().wait(() => act(async () => { await response; }));
    }
  });

  it('rejects the next commit after a pending native permission resolves on an unmounted panel', async () => {
    state.featureToggles['browser-context-menu'] = true; grants.add('contextMenus');
    await render(); await preview(); await apply(); grants.clear(); await restorePreview();
    const pending = deferred<boolean>(), entered = deferred<void>();
    native.permissions.request.mockImplementation(({ permissions }) => {
      calls.push('pending-permission'); entered.resolve();
      return currentUiFixture().track(pending.promise.then(ok => { if (ok) permissions.forEach((permission: string) => grants.add(permission)); return ok; }));
    });
    const writes = native.storage.local.set.mock.calls.length, applies = calls.filter(call => call === 'feature.preset-apply').length;
    try {
      act(() => node('preset-apply-reviewed').click()); expect(calls.at(-1)).toBe('pending-permission');
      await currentUiFixture().wait(() => entered.promise);
      await navigate(1); expect(container.querySelector('.nsp-presets-section')).toBeNull();
      state.featureToggles['future-unrelated'] = false; state.featureSettings = { future: { value: 'while away' } };
      emit({ featureToggles: state.featureToggles, featureSettings: state.featureSettings });
      pending.resolve(true); await currentUiFixture().wait(() => act(async () => { await pending.promise; })); await tick();
      await navigate(0); await until(() => !!container.querySelector('[data-testid="preset-preview-developer-pro"]'));
      expect(calls.filter(call => call === 'feature.preset-apply')).toHaveLength(applies);
      expect(native.storage.local.set.mock.calls.length).toBe(writes);
      expect(container.querySelector('[data-testid="preset-review"]')).toBeNull();
      expect(container.querySelector('[data-testid="preset-outcome"]')).toBeNull();
      expect(container.querySelector('[data-testid="preset-transaction-status"]')).toBeNull();
      expect(state.featureToggles['future-unrelated']).toBe(false); expect(state.featureSettings).toEqual({ future: { value: 'while away' } });
    } finally {
      pending.resolve(false); await currentUiFixture().wait(() => act(async () => { await pending.promise; }));
    }
  });
});
