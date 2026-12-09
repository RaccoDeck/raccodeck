// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeEach, describe, expect, it as nativeIt, vi } from 'vitest';
import { currentUiFixture, UiFixtureLifetime, withUiFixtureTests } from './helpers/ui-fixture-lifetime';

const native = vi.hoisted(() => ({
  runtime: { id: 'preset-ui-071', getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })), getManifest: vi.fn(() => ({ permissions: ['storage'], optional_permissions: ['contextMenus', 'tabGroups'] })), getURL: vi.fn((p: string) => `chrome-extension://preset-ui${p}`), sendMessage: vi.fn() },
  i18n: { getMessage: vi.fn(() => ''), getUILanguage: vi.fn(() => 'en') },
  permissions: { contains: vi.fn(), request: vi.fn(), remove: vi.fn() },
  storage: { local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, session: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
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
import { featureSettingsMigrationDefinitions } from '../src/core/feature-runtime-metadata';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { setLocalePreference } from '../src/ui/i18n';
import type { FeaturePresetPreview } from '../src/core/messaging/feature-storage-mutations';

let owner = new UiFixtureLifetime();
const it = withUiFixtureTests(nativeIt, () => owner);
let mounted: Root | undefined;
let container: HTMLDivElement;
let fixtureUrl: string;
let fixtureHistoryState: unknown;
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
  fixtureUrl = window.location.href; fixtureHistoryState = window.history.state;
  owner = new UiFixtureLifetime();
  state = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: Object.fromEntries(featureRegistry.map(f => [f.id, false])), featureSettings: {}, featureSettingsVersions: {}, uiLanguagePreference: 'en' };
  session = {}; listeners = new Set(); grants = new Set(); calls = []; loseReply = false; unknownVerification = false; releaseFailure = false;
  vi.clearAllMocks();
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
  native.storage.local.remove.mockImplementation(async keys => { for (const key of Array.isArray(keys) ? keys : [keys]) delete state[key]; });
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
  native.runtime.sendMessage.mockImplementation(async request => {
    calls.push(request.mutation.type);
    const response = await runFeatureStorageMutationInBackground(request, { id: native.runtime.id }, executor);
    if (response.ok && response.presetResult?.kind === 'preview') lastPreview = response.presetResult;
    if (loseReply && ['feature.preset-apply', 'feature.preferences-import-apply'].includes(request.mutation.type)) { loseReply = false; throw new Error('PRIVATE lost reply'); }
    return response;
  });
});

describe('actual preference import in Options through production handler and owner', () => {
  const importConfig = (toggles: Record<string, boolean> = {}, settings?: Record<string, Record<string, string | boolean>>) =>
    ({ version: '0.1.0', exportDate: '2026-10-03T00:00:00Z', toggles, ...(settings ? { settings } : {}) });
  const useImportOwner = () => { executor = new FeatureStorageMutationExecutor(native.storage.local, featureRegistry, undefined, featureSettingsMigrationDefinitions); };
  async function selectImport(config: unknown) {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const text = JSON.stringify(config);
    const file = new File([text], 'synthetic-preferences.json', { type: 'application/json' });
    Object.defineProperty(file, 'text', { value: async () => text });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await currentUiFixture().wait(() => act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); await currentUiFixture().delay(); }));
    await until(() => !!container.querySelector('[data-testid="preferences-import-apply"]') || container.querySelector('[data-testid="preferences-import-notice"]')?.getAttribute('data-state') === 'error');
  }
  async function applyImport() {
    await click('preferences-import-apply');
    await until(() => !!container.querySelector('[data-testid="preferences-import-outcome"]'));
    await until(() => !container.querySelector('.nsp-presets-section')?.hasAttribute('disabled'));
  }
  it('previews settings without writes, then explicitly imports settings and leaves unknowns unapplied', async () => {
    useImportOwner(); await render();
    await selectImport(importConfig({ 'color-theme': true, unknown: true }, { 'color-theme': { themeMode: 'dark' } }));
    expect(calls).toContain('feature.preferences-import-preview'); expect(native.storage.local.set).not.toHaveBeenCalled();
    expect(node('preferences-import-panel').textContent).toContain('themeMode');
    await applyImport();
    expect(node('preferences-import-outcome').dataset.outcome).toBe('applied-verified');
    expect(state.featureSettings['color-theme'].themeMode).toBe('dark'); expect(state.featureToggles['color-theme']).toBe(true);
    expect(state.featureToggles).not.toHaveProperty('unknown'); expect(node('preferences-import-panel').textContent).toContain('unknown');
  });
  it('announces cancellation without dispatching a sensitive import', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'console-module-loader': true }));
    confirmMock.mockReturnValue(false); await applyImport();
    expect(node('preferences-import-outcome').dataset.outcome).toBe('cancelled');
    expect(calls).not.toContain('feature.preferences-import-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('retains a committed lost reply as uncertain without retry or restore', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'color-theme': true })); loseReply = true; await applyImport();
    expect(state.featureToggles['color-theme']).toBe(true); expect(node('preferences-import-outcome').dataset.outcome).toBe('uncertain');
    expect(container.querySelector('[data-testid="preferences-import-restore"]')).toBeNull();
    expect(container.querySelector('[data-testid="preferences-import-refresh"]')).toBeNull(); expect(container.textContent).not.toContain('PRIVATE');
  });
  it('reviews restoration and preserves later unrelated choices through the actual owner', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'color-theme': true }, { 'color-theme': { themeMode: 'dark' } })); await applyImport();
    state.featureSettings.future = { value: 'keep' }; emit({ featureSettings: state.featureSettings }); await tick();
    await click('preferences-import-restore'); await until(() => !!container.querySelector('[data-testid="preferences-import-apply"]'));
    const writes = native.storage.local.set.mock.calls.length; expect(node('preferences-import-panel').textContent).toContain('Review preference restoration');
    expect(native.storage.local.set.mock.calls.length).toBe(writes); await applyImport();
    expect(node('preferences-import-outcome').dataset.outcome).toBe('applied-verified');
    expect(state.featureSettings.future).toEqual({ value: 'keep' }); expect(state.featureToggles['color-theme']).toBe(false);
  });
  it('rejects malformed values and future formats without silently filtering them', async () => {
    useImportOwner(); await render(); await selectImport({ ...importConfig(), version: '9.0.0' });
    expect(node('preferences-import-notice').getAttribute('data-state')).toBe('error');
    expect(calls).not.toContain('feature.preferences-import-preview'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('keeps verified import acknowledgement when reservation cleanup fails', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'browser-context-menu': true }));
    releaseFailure = true; await applyImport();
    expect(node('preferences-import-outcome').dataset.outcome).toBe('applied-verified');
    expect(node('preferences-import-panel').textContent).toContain('cleanup was not confirmed');
    expect(node('preferences-import-restore')).toBeDefined(); expect(container.textContent).not.toContain('PRIVATE');
  });
  it('starts permission request in Apply and refuses dispatch after drift during its wait', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'browser-context-menu': true }));
    let decide!: (value: boolean) => void;
    native.permissions.request.mockImplementation(() => { calls.push('import-request'); return new Promise<boolean>(resolve => { decide = resolve; }); });
    act(() => node('preferences-import-apply').click()); expect(calls.at(-1)).toBe('import-request');
    state.featureSettings.future = { changed: true }; emit({ featureSettings: state.featureSettings }); await tick();
    grants.add('contextMenus'); decide(true);
    await until(() => container.querySelector('[data-testid="preferences-import-notice"]')?.getAttribute('data-state') === 'error');
    expect(calls).not.toContain('feature.preferences-import-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('dismisses only its review with Escape and allows a new explicit import', async () => {
    useImportOwner(); await render(); await selectImport(importConfig({ 'color-theme': true }));
    node('preferences-import-search').focus();
    await act(async () => node('preferences-import-panel').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(container.querySelector('[data-testid="preferences-import-panel"]')).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('.nsp-config-transfer-actions button:nth-child(2)'));
    await selectImport(importConfig({ 'color-theme': false })); expect(node('preferences-import-apply')).toBeDefined();
    expect(native.storage.local.set).not.toHaveBeenCalled();
  });
});
afterEach(async () => {
  try {
    const retired = owner; retired.dispose(); await retired.drain();
    await act(async () => mounted?.unmount()); mounted = undefined; container?.remove();
    vi.restoreAllMocks();
  } finally {
    window.history.replaceState(fixtureHistoryState, '', fixtureUrl);
  }
});
async function tick() { const captured = currentUiFixture(); await captured.wait(() => captured.track(Promise.resolve(act(async () => { await captured.delay(); })))); }
async function until(condition: () => boolean) { const captured = currentUiFixture(); for (let i = 0; i < 40; i++) { captured.assertActive(); if (condition()) return; await captured.wait(tick); } throw new Error('Expected UI did not settle'); }
function node(id: string): HTMLElement { currentUiFixture().assertActive(); const n = container.querySelector(`[data-testid="${id}"]`); if (!(n instanceof HTMLElement)) throw new Error(`Missing ${id}`); return n; }
async function click(id: string) { const captured = currentUiFixture(); await captured.wait(() => captured.track(Promise.resolve(act(async () => { node(id).click(); await captured.delay(); })))); }
async function render() {
  const captured = currentUiFixture();
  window.history.replaceState(window.history.state, '', '#overview');
  container = document.createElement('div'); document.body.append(container); mounted = createRoot(container);
  await captured.wait(() => captured.track(Promise.resolve(act(async () => { mounted!.render(<OptionsApp />); await captured.delay(); }))));
  expect(container.querySelector('main[data-section="overview"]')).not.toBeNull();
  await until(() => !!container.querySelector('[data-testid="preset-preview-developer-pro"]') && !node('preset-preview-developer-pro').hasAttribute('disabled') && !container.querySelector('.nsp-presets-section')?.hasAttribute('disabled'));
  calls = []; native.storage.local.set.mockClear(); native.permissions.request.mockClear();
}
async function preview() { await click('preset-preview-developer-pro'); await until(() => !!container.querySelector('[data-testid="preset-review"]')); }
async function apply() { await click('preset-apply-reviewed'); await until(() => !!container.querySelector('[data-testid="preset-outcome"]')); }
async function restorePreview() { await until(() => !container.querySelector('.nsp-presets-section')?.hasAttribute('disabled')); await click('preset-restore-preview'); await until(() => !!container.querySelector('[data-testid="preset-review"]')); }

describe('actual preset review in Options', () => {
  for (const destination of ['native-blur', 'other-control', 'unfocused'] as const) {
    it(`preserves pending preview focus intent: ${destination}`, async () => {
      await render();
      const captured = currentUiFixture(), trigger = node('preset-preview-developer-pro');
      const bodyTabIndex = document.body.getAttribute('tabindex');
      const send = native.runtime.sendMessage.getMockImplementation()!;
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      native.runtime.sendMessage.mockImplementationOnce(request => captured.track((async () => {
        const response = await send(request);
        await held;
        return response;
      })()));
      if (destination !== 'unfocused') trigger.focus();
      try {
        await click('preset-preview-developer-pro');
        await until(() => trigger.hasAttribute('disabled'));
        const foreign = container.querySelector<HTMLSelectElement>('#nsp-ui-language')!;
        if (destination === 'other-control') foreign.focus();
        if (destination === 'native-blur') {
          // Chrome evidence074 shows disabled controls blur; happy-dom does not.
          document.body.tabIndex = -1;
          document.body.focus();
          expect(document.activeElement).toBe(document.body);
        }
        release();
        await until(() => !!container.querySelector('[data-testid="preset-review"]'));
        await tick();
        if (destination === 'native-blur') expect(document.activeElement?.id).toBe('preset-review-title');
        if (destination === 'other-control') expect(document.activeElement).toBe(foreign);
        if (destination === 'unfocused') expect(document.activeElement).toBe(document.body);
        expect(native.storage.local.set).not.toHaveBeenCalled();
        expect(native.permissions.request).not.toHaveBeenCalled();
      } finally {
        release();
        if (bodyTabIndex === null) document.body.removeAttribute('tabindex');
        else document.body.setAttribute('tabindex', bodyTabIndex);
      }
    });
  }
  it('previews exact raw slots without writes or permission requests', async () => {
    delete state.featureToggles['console-module-loader']; await render(); await preview();
    expect(native.storage.local.set).not.toHaveBeenCalled(); expect(native.permissions.request).not.toHaveBeenCalled();
    expect(container.querySelectorAll('.nsp-preset-review-table tbody tr')).toHaveLength(lastPreview.slots.length);
    expect(node('preset-review').textContent).toContain('Not saved');
    expect(node('preset-review').textContent).toContain('Saved: Off');
    expect(lastPreview.pendingConsentFeatureIds).toContain('console-module-loader');
  });
  it('cancels sensitive consent without dispatching a write', async () => {
    await render(); await preview(); vi.mocked(window.confirm).mockReturnValue(false); await apply();
    expect(node('preset-outcome').dataset.outcome).toBe('cancelled'); expect(calls).not.toContain('feature.preset-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('reports verified apply then real unchanged without another write', async () => {
    await render(); await preview(); await apply(); expect(node('preset-outcome').dataset.verification).toBe('verified'); expect(node('preset-restore-preview')).toBeDefined();
    const count = native.storage.local.set.mock.calls.length; await preview(); await apply(); expect(node('preset-outcome').dataset.outcome).toBe('unchanged'); expect(native.storage.local.set.mock.calls.length).toBe(count);
  });
  it('starts actual restore permission request in the click and reports denial', async () => {
    state.featureToggles['browser-context-menu'] = true; grants.add('contextMenus'); await render(); await preview(); await apply(); grants.clear(); await restorePreview();
    expect(lastPreview.enableOptionalPermissions).toContain('contextMenus'); native.permissions.request.mockImplementation(() => { calls.push('request-denied'); return Promise.resolve(false); });
    const writes = native.storage.local.set.mock.calls.length;
    act(() => node('preset-apply-reviewed').click()); expect(calls.at(-1)).toBe('request-denied');
    await until(() => container.querySelector<HTMLElement>('[data-testid="preset-outcome"]')?.dataset.outcome === 'cancelled');
    expect(node('preset-outcome').dataset.outcome).toBe('cancelled'); expect(native.storage.local.set.mock.calls.length).toBe(writes);
  });
  it('restores originally absent slots and preserves newer unrelated choices and settings', async () => {
    delete state.featureToggles['console-module-loader']; await render(); await preview(); await apply();
    state.featureToggles['future-unrelated'] = true; state.featureSettings = { future: { value: 'newer' } }; emit({ featureToggles: state.featureToggles, featureSettings: state.featureSettings }); await tick(); await restorePreview(); await apply();
    expect(Object.hasOwn(state.featureToggles, 'console-module-loader')).toBe(false); expect(state.featureToggles['future-unrelated']).toBe(true); expect(state.featureSettings).toEqual({ future: { value: 'newer' } });
  });
  it('fails a conflicting restoration closed and retains its review trigger', async () => {
    await render(); await preview(); await apply(); state.featureToggles['console-module-loader'] = false; emit({ featureToggles: state.featureToggles }); await tick();
    const writes = native.storage.local.set.mock.calls.length; await click('preset-restore-preview'); await until(() => !!container.querySelector('[data-testid="preset-transaction-status"]'));
    expect(container.querySelector('[data-testid="preset-review"]')).toBeNull(); expect(node('preset-restore-preview')).toBeDefined(); expect(native.storage.local.set.mock.calls.length).toBe(writes);
  });
  it('keeps a real committed lost reply uncertain without undo or private error', async () => {
    await render(); await preview(); loseReply = true; await apply(); expect(state.featureToggles['console-module-loader']).toBe(true);
    expect(node('preset-outcome').dataset.outcome).toBe('uncertain'); expect(container.querySelector('[data-testid="preset-restore-preview"]')).toBeNull(); expect(container.textContent).not.toContain('PRIVATE');
  });
  it('retains acknowledgement with unknown verification and offers no restore', async () => {
    await render(); await preview(); unknownVerification = true; await apply(); expect(node('preset-outcome').dataset.outcome).toBe('applied'); expect(node('preset-outcome').dataset.verification).toBe('unknown'); expect(container.querySelector('[data-testid="preset-restore-preview"]')).toBeNull();
  });
  it('renders cleanup warning separately from an acknowledged verified restore', async () => {
    state.featureToggles['browser-context-menu'] = true; grants.add('contextMenus'); await render(); await preview(); await apply(); grants.clear(); await restorePreview(); releaseFailure = true; await apply();
    expect(node('preset-outcome').dataset.outcome).toBe('applied'); expect(node('preset-outcome').dataset.verification).toBe('verified'); expect(node('preset-cleanup-warning')).toBeDefined(); expect(node('preset-restore-preview')).toBeDefined(); expect(container.textContent).not.toContain('PRIVATE');
  });
  it('disables a drifted preview before dispatch', async () => {
    await render(); await preview(); state.featureSettings = { future: { value: 'drift' } }; emit({ featureSettings: state.featureSettings }); await tick();
    expect(node('preset-apply-reviewed').hasAttribute('disabled')).toBe(true); await click('preset-apply-reviewed'); expect(calls).not.toContain('feature.preset-apply'); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('discards a preview read superseded by a preference change', async () => {
    await render(); let resume!: () => void; const blocked = new Promise<void>(resolve => { resume = resolve; });
    const get = native.storage.local.get.getMockImplementation()!;
    native.storage.local.get.mockImplementationOnce(async keys => { const snapshot = await get(keys); await blocked; return snapshot; });
    await click('preset-preview-developer-pro'); state.featureSettings = { future: { value: 'newer' } }; emit({ featureSettings: state.featureSettings }); resume();
    await until(() => node('preset-transaction-status').textContent!.includes('Preferences changed'));
    expect(container.querySelector('[data-testid="preset-review"]')).toBeNull(); expect(native.storage.local.set).not.toHaveBeenCalled();
  });
  it('checks current preferences again after a pending permission gesture', async () => {
    state.featureToggles['browser-context-menu'] = true; grants.add('contextMenus'); await render(); await preview(); await apply(); grants.clear(); await restorePreview();
    let decision!: (value: boolean) => void; const pending = new Promise<boolean>(resolve => { decision = resolve; }); native.permissions.request.mockImplementation(() => { calls.push('pending-request'); return pending; });
    const writes = native.storage.local.set.mock.calls.length; act(() => node('preset-apply-reviewed').click()); expect(calls.at(-1)).toBe('pending-request');
    state.featureSettings = { future: { value: 'drift' } }; emit({ featureSettings: state.featureSettings }); await tick(); decision(true);
    await until(() => !!container.querySelector('[data-testid="preset-transaction-status"]') && node('preset-transaction-status').getAttribute('aria-busy') !== 'true');
    expect(native.storage.local.set.mock.calls.length).toBe(writes); expect(container.querySelector('[data-testid="preset-outcome"]')).toBeNull();
  });
  it('owns focus and Escape and rerenders review labels in French', async () => {
    await render(); const trigger = node('preset-preview-developer-pro'); trigger.focus(); await preview(); expect(document.activeElement?.id).toBe('preset-review-title');
    await currentUiFixture().wait(() => act(async () => { await setLocalePreference('fr'); })); expect(node('preset-review').textContent).toContain('Vérifier les changements');
    const foreign = document.createElement('input'); container.append(foreign); foreign.value = 'keep caret'; foreign.focus(); foreign.setSelectionRange(2, 5); foreign.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); expect(node('preset-review')).toBeDefined(); expect(foreign.selectionStart).toBe(2);
    expect(getComputedStyle(node('preset-review')).overflowWrap).toBe('anywhere'); expect(getComputedStyle(container.querySelector('.nsp-presets-grid')!).display).toBe('grid');
    await act(async () => node('preset-review').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))); expect(container.querySelector('[data-testid="preset-review"]')).toBeNull(); expect(document.activeElement).toBe(trigger);
  });
});
