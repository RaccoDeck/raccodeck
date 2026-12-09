// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({
  runtime: { id: 'anonymous-options-087', getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })), getManifest: vi.fn(() => ({ permissions: ['storage'], optional_permissions: ['contextMenus', 'tabGroups'] })), getURL: (p: string) => `chrome-extension://anonymous-options/${p}`, sendMessage: vi.fn() },
  i18n: { getMessage: () => '', getUILanguage: () => 'en' },
  storage: { local: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, session: { get: vi.fn(), set: vi.fn(), remove: vi.fn() }, onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
  permissions: { contains: vi.fn(async () => false), request: vi.fn(), remove: vi.fn(async () => true) },
}));
vi.mock('wxt/browser', () => ({ browser: native }));
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { featureRegistry } from '../src/core/feature-registry';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor, runFeatureStorageMutationInBackground } from '../src/core/storage/feature-storage-background';
import { featureSettingsMigrationDefinitions } from '../src/core/feature-runtime-metadata';
import { disposeLocaleRuntime, getLocaleSnapshot, setTestLocale } from '../src/ui/i18n';
import english from '../public/_locales/en/messages.json';
import french from '../public/_locales/fr/messages.json';

let state: Record<string, any>, session: Record<string, unknown>, listeners: Set<(changes: Record<string, unknown>, area: string) => void>;
let container: HTMLDivElement, root: Root | undefined;
let fixtureUrl: string;
let fixtureHistoryState: unknown;
const priorAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
function read(store: Record<string, unknown>, keys: unknown) {
  if (keys == null) return structuredClone(store);
  const requested = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys as object);
  return Object.fromEntries(requested.filter(key => Object.hasOwn(store, key)).map(key => [key, structuredClone(store[key])]));
}
async function settle(condition: () => boolean) {
  for (let i = 0; i < 60; i++) { if (condition()) return; await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); }
  throw new Error('Options fixture did not settle');
}
async function render(language: 'en' | 'fr') {
  window.history.replaceState(window.history.state, '', '#overview');
  state.uiLanguagePreference = language; setTestLocale(language);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(React.createElement(OptionsApp)));
  expect(container.querySelector('main[data-section="overview"]')).not.toBeNull();
  await settle(() => getLocaleSnapshot().language === language && Boolean(container.querySelector('.nsp-presets-section')) && !container.querySelector('.nsp-presets-section')!.hasAttribute('disabled'));
  native.storage.local.set.mockClear(); native.storage.local.remove.mockClear(); native.permissions.request.mockClear();
}
async function preview() {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const text = JSON.stringify({ version: '0.1.0', exportDate: '2026-10-03T00:00:00Z', toggles: { 'color-theme': false }, settings: { 'color-theme': { themeMode: 'dark' }, 'unrecognized-anonymous-owner': { themeMode: 'literal' } } });
  const file = new File([text], 'anonymous-preferences.json', { type: 'application/json' }); Object.defineProperty(file, 'text', { value: async () => text });
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await settle(() => Boolean(container.querySelector('[data-testid="preferences-import-apply"]')));
}
beforeEach(() => {
  fixtureUrl = window.location.href; fixtureHistoryState = window.history.state;
  vi.clearAllMocks(); Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true, writable: true });
  state = { uiLanguagePreference: 'en', featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: Object.fromEntries(featureRegistry.map(feature => [feature.id, false])), featureSettings: {}, featureSettingsVersions: {} };
  session = {}; listeners = new Set();
  native.storage.onChanged.addListener.mockImplementation(listener => listeners.add(listener)); native.storage.onChanged.removeListener.mockImplementation(listener => listeners.delete(listener));
  native.storage.local.get.mockImplementation(async keys => read(state, keys));
  native.storage.local.set.mockImplementation(async values => { Object.assign(state, structuredClone(values)); for (const listener of listeners) listener(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { newValue: structuredClone(value) }])), 'local'); });
  native.storage.local.remove.mockImplementation(async keys => { for (const key of typeof keys === 'string' ? [keys] : keys) delete state[key]; });
  native.storage.session.get.mockImplementation(async keys => read(session, keys)); native.storage.session.set.mockImplementation(async values => Object.assign(session, structuredClone(values))); native.storage.session.remove.mockImplementation(async keys => { for (const key of typeof keys === 'string' ? [keys] : keys) delete session[key]; });
  native.permissions.request.mockImplementation(() => { throw new Error('No grant request is permitted in display-only fixture'); });
  const executor = new FeatureStorageMutationExecutor(native.storage.local, featureRegistry, undefined, featureSettingsMigrationDefinitions);
  native.runtime.sendMessage.mockImplementation(request => runFeatureStorageMutationInBackground(request, { id: native.runtime.id }, executor));
});
afterEach(async () => {
  try {
    await act(async () => root?.unmount()); root = undefined; container?.remove(); disposeLocaleRuntime(); vi.restoreAllMocks();
    if (priorAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', priorAct); else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  } finally {
    window.history.replaceState(fixtureHistoryState, '', fixtureUrl);
  }
});
describe('Options transfer display through the actual import owner (0.4.87)', () => {
  it.each(['en', 'fr'] as const)('uses production %s labels, SVG controls and wrapping without dispatching import', async language => {
    await render(language);
    const actions = container.querySelector<HTMLElement>('.nsp-config-transfer-actions')!;
    expect(actions.style.flexWrap).toBe('wrap');
    const buttons = [...actions.querySelectorAll('button')];
    expect(buttons.map(button => button.textContent?.trim())).toEqual(language === 'fr' ? ['Exporter les préférences (JSON)', 'Importer les préférences (JSON)'] : ['Export preferences (JSON)', 'Import preferences (JSON)']);
    expect(buttons.every(button => Boolean(button.querySelector('svg')))).toBe(true);
    expect(buttons.every(button => !button.getAttribute('style')?.includes('#f8fafc'))).toBe(true);
    await preview();
    const panel = container.querySelector<HTMLElement>('[data-testid="preferences-import-panel"]')!;
    const catalog = language === 'fr' ? french : english;
    expect(panel.textContent).toContain(catalog.settingColorThemeModeLabel.message);
    expect(panel.textContent).toContain('themeMode');
    expect(panel.textContent).toContain('unrecognized-anonymous-owner');
    expect(panel.textContent).toContain('"dark"');
    expect(native.storage.local.set).not.toHaveBeenCalled(); expect(native.storage.local.remove).not.toHaveBeenCalled(); expect(native.permissions.request).not.toHaveBeenCalled();
    expect(state.featureSettings).toEqual({}); expect(state.featureToggles['color-theme']).toBe(false);
  });
});
