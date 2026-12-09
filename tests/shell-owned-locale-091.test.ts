// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Browser } from 'wxt/browser';

const fixture = vi.hoisted(() => {
  type Listener = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => void;
  const state: Record<string, unknown> = {};
  const listeners = new Set<Listener>();
  const controls = { firefox: false, writeGate: undefined as (() => Promise<void>) | undefined, expectedOptionsCreates: 0 };
  const tab = { id: 11, title: 'Anonymous account - NetSuite', url: 'https://example.app.netsuite.com/app/accounting/account/account.nl?id=101&e=T' };
  const unexpected = async () => { throw new Error('Unexpected native/runtime operation in shell presentation fixture.'); };
  return {
    state, listeners, controls, tab,
    browser: {
      i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
      runtime: {
        getBrowserInfo: async () => ({ name: controls.firefox ? 'Firefox' : 'Chrome' }),
        getManifest: () => ({ permissions: ['storage', 'sidePanel'], optional_permissions: [] }),
        getURL: (path: string) => `chrome-extension://shell-091/${path.replace(/^\//, '')}`,
        sendMessage: vi.fn(unexpected),
      },
      permissions: { contains: async () => false },
      get sidePanel() { return controls.firefox ? undefined : { open: unexpected, close: unexpected, setOptions: unexpected }; },
      tabs: {
        query: vi.fn(async () => [tab]),
        create: vi.fn<(properties: Browser.tabs.CreateProperties) => Promise<Browser.tabs.Tab>>(unexpected),
        sendMessage: vi.fn(unexpected),
      },
      storage: {
        local: {
          get: vi.fn(async (keys?: string | string[]) => {
            const names = keys === undefined ? Object.keys(state) : typeof keys === 'string' ? [keys] : keys;
            return structuredClone(Object.fromEntries(names.filter((key) => key in state).map((key) => [key, state[key]])));
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            await controls.writeGate?.();
            Object.assign(state, structuredClone(items));
          }),
        },
        onChanged: {
          addListener: (listener: Listener) => listeners.add(listener),
          removeListener: (listener: Listener) => listeners.delete(listener),
        },
      },
    },
  };
});
vi.mock('wxt/browser', () => ({ browser: fixture.browser }));

import { featureRegistry } from '../src/core/feature-registry';
import { buildFeatureGuide } from '../src/core/feature-guides';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { PopupApp } from '../src/ui/components/PopupApp';
import { disposeLocaleRuntime, getLocaleSnapshot, initializeLocale, t } from '../src/ui/i18n';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  createDefaultAccountSwitcherGroupingConfig,
  serializeAccountSwitcherGroupingConfig,
} from '../src/modules/account-switcher-grouping/config';
import { ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY } from '../src/modules/role-account-switcher/account-catalog';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const roots = new Set<Root>();
let disposeFeature: (() => void) | undefined;
let disposeCollection: (() => void) | undefined;
const flush = async (): Promise<void> => {
  if (vi.isFakeTimers()) { await vi.advanceTimersByTimeAsync(0); return; }
  await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
};

async function mount(element: React.ReactElement, hash = 'modules'): Promise<HTMLDivElement> {
  window.history.replaceState(null, '', `/options.html#${hash}`);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.add(root);
  await act(async () => { root.render(element); await flush(); await flush(); });
  return container;
}
async function language(value: 'en' | 'fr'): Promise<void> {
  await act(async () => {
    const oldValue = fixture.state.uiLanguagePreference;
    fixture.state.uiLanguagePreference = value;
    for (const listener of fixture.listeners) listener({ uiLanguagePreference: { oldValue, newValue: value } }, 'local');
    await flush();
  });
  expect(getLocaleSnapshot().language).toBe(value);
}
function node<T extends HTMLElement = HTMLElement>(root: ParentNode, selector: string): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Missing fixture node: ${selector}`);
  return found;
}
async function click(button: HTMLElement): Promise<void> {
  await act(async () => { button.click(); await flush(); await flush(); });
}
async function text(input: HTMLInputElement | HTMLTextAreaElement, value: string): Promise<void> {
  await act(async () => {
    const prototype = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  });
}
async function openFeature(container: ParentNode, id: string): Promise<HTMLDetailsElement> {
  const row = node<HTMLDetailsElement>(container, `[data-testid="options-feature-${id}"]`);
  await act(async () => { row.open = true; row.dispatchEvent(new Event('toggle')); await flush(); });
  return row;
}
function config(count: number) {
  const value = createDefaultAccountSwitcherGroupingConfig();
  value.hiddenBuckets = Object.keys(value.labels).filter((key) => key !== 'default');
  for (let index = 0; index < count; index += 1) {
    const id = `fixture-group-${index}`;
    value.roots[id] = `Authored group ${index}`;
    value.order.push(id);
    value.favorites.push(id);
    value.labels[`fixture-category-${index}`] = `Authored category ${index}`;
    value.bucketAssignments[id] = `fixture-category-${index}`;
  }
  return value;
}
function grouping(count: number) {
  const value = config(count);
  fixture.state.featureSettings = { 'role-account-switcher': { configJson: serializeAccountSwitcherGroupingConfig(value) } };
  fixture.state[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY] = value;
  return value;
}
async function groupingStudio(count: number) {
  const value = grouping(count);
  const container = await mount(React.createElement(OptionsApp));
  const row = await openFeature(container, 'role-account-switcher');
  return { value, container, row, studio: node(row, '[data-testid="account-switcher-grouping-studio"]') };
}
const ownState = () => JSON.stringify({ toggles: fixture.state.featureToggles, settings: fixture.state.featureSettings });

describe('shell owned locale091 through real components and storage/locale providers', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    disposeLocaleRuntime();
    fixture.listeners.clear();
    for (const key of Object.keys(fixture.state)) delete fixture.state[key];
    fixture.controls.firefox = false;
    fixture.controls.writeGate = undefined;
    fixture.controls.expectedOptionsCreates = 0;
    fixture.browser.tabs.query.mockReset();
    fixture.browser.tabs.query.mockResolvedValue([fixture.tab]);
    fixture.browser.storage.local.set.mockClear();
    fixture.browser.runtime.sendMessage.mockClear();
    fixture.browser.tabs.sendMessage.mockClear();
    fixture.browser.tabs.create.mockReset();
    fixture.browser.tabs.create.mockImplementation(async () => { throw new Error('Unexpected native/runtime operation in shell presentation fixture.'); });
    fixture.state.uiLanguagePreference = 'en';
    fixture.state.featureToggleMigrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
    fixture.state.featureToggles = Object.fromEntries(featureRegistry.map((feature) => [feature.id, false]));
    fixture.state.featureSettings = {};
    fixture.state.featureSettingsVersions = {};
    const feature = new FeatureStorageMutationExecutor(fixture.browser.storage.local);
    const collection = new CollectionStorageMutationExecutor(fixture.browser.storage.local);
    disposeFeature = installLocalFeatureStorageMutationExecutor((mutation) => feature.execute(mutation));
    disposeCollection = installLocalCollectionStorageMutationExecutor((mutation) => collection.execute(mutation));
    await initializeLocale();
  });
  afterEach(async () => {
    fixture.controls.writeGate = undefined;
    await act(async () => { for (const root of roots) root.unmount(); });
    roots.clear();
    disposeFeature?.(); disposeCollection?.(); disposeLocaleRuntime();
    expect(fixture.browser.runtime.sendMessage).not.toHaveBeenCalled();
    expect(fixture.browser.tabs.sendMessage).not.toHaveBeenCalled();
    expect(fixture.browser.tabs.create).toHaveBeenCalledTimes(fixture.controls.expectedOptionsCreates);
    if (fixture.controls.expectedOptionsCreates) {
      expect(fixture.browser.tabs.create).toHaveBeenCalledWith({ url: fixture.browser.runtime.getURL('/options.html#modules') });
    }
    expect(fixture.listeners.size).toBe(0);
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('translates the targeted Popup Edit/Delete label EN-FR-EN while preserving its actual button and preferences', async () => {
    const container = await mount(React.createElement<NonNullable<Parameters<typeof PopupApp>[0]>>(PopupApp, { surface: 'sidepanel' }));
    const button = node<HTMLButtonElement>(container, '.nsp-record-admin button.is-write');
    const saved = ownState();
    const disabled = button.disabled, busy = button.getAttribute('aria-busy');
    button.focus();
    expect(button.textContent?.trim()).toBe('Edit/Delete tools');
    await language('fr');
    expect(button.textContent?.trim()).toBe('Outils de modification/suppression');
    expect(node(container, '.nsp-record-admin button.is-write')).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(button.disabled).toBe(disabled);
    expect(button.getAttribute('aria-busy')).toBe(busy);
    await language('en');
    expect(button.textContent?.trim()).toBe('Edit/Delete tools');
    expect(document.activeElement).toBe(button);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('exposes Guide persona/UI-style selection and truthful companion instructions without losing query, focus or checklist across locale', async () => {
    const container = await mount(React.createElement(OptionsApp), 'guide');
    const persona = Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-guide-list button')).find(button => button.textContent?.trim() === 'SuiteScript')!;
    await click(persona);
    expect(persona.getAttribute('aria-pressed')).toBe('true');
    const search = node<HTMLInputElement>(container, '[data-testid="guide-feature-search"]');
    const selectedGuide = featureRegistry.find(feature => buildFeatureGuide(feature, 'en').personas?.includes('developer'))!;
    expect(selectedGuide).not.toBeUndefined();
    await text(search, selectedGuide.id);
    const guideChoice = node<HTMLButtonElement>(container, '.nsp-guide-choice');
    await click(guideChoice);
    const panel = node(container, '.nsp-guide-panel');
    const style = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === 'Classic UI')!;
    await click(style);
    expect(style.getAttribute('aria-pressed')).toBe('true');
    const checkbox = node<HTMLInputElement>(panel, 'input[type="checkbox"]');
    await click(checkbox);
    expect(checkbox.checked).toBe(true);
    const companion = node<HTMLButtonElement>(panel, '.nsp-feature-guide-button');
    // happy-dom has no native dialog function. Capture only the real UI message
    // producer; this is not a business receiver or a successful native operation.
    const alert = vi.fn<(message?: string) => void>();
    vi.stubGlobal('alert', alert);
    await click(companion);
    expect(alert).toHaveBeenLastCalledWith('On a NetSuite page with the Command Center enabled, press Ctrl/Cmd+Shift+K, then choose In-Page UAT Companion.');
    search.focus(); search.setSelectionRange(1, 4);
    const saved = ownState();
    for (const locale of ['fr', 'en'] as const) {
      await language(locale);
      expect(node(container, '[data-testid="guide-feature-search"]')).toBe(search);
      expect(search.value).toBe(selectedGuide.id);
      expect([search.selectionStart, search.selectionEnd]).toEqual([1, 4]);
      expect(document.activeElement).toBe(search);
      expect(persona.getAttribute('aria-pressed')).toBe('true');
      expect(style.getAttribute('aria-pressed')).toBe('true');
      expect(node(panel, 'input[type="checkbox"]')).toBe(checkbox);
      expect(checkbox.checked).toBe(true);
      expect(node(panel, '.nsp-feature-guide-button')).toBe(companion);
      expect(companion.textContent?.trim()).toBe(locale === 'fr' ? "Lancer l'UAT sur la page" : 'Launch In-Page UAT');
      await click(companion);
      expect(alert).toHaveBeenLastCalledWith(locale === 'fr'
        ? 'Sur une page NetSuite avec le Centre de commandes activé, appuyez sur Ctrl/Cmd+Maj+K, puis choisissez le Compagnon UAT intégré.'
        : 'On a NetSuite page with the Command Center enabled, press Ctrl/Cmd+Shift+K, then choose In-Page UAT Companion.');
      search.focus();
      expect(ownState()).toBe(saved);
    }
    vi.unstubAllGlobals();
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('refreshes Popup status/names while open and preserves pending busy state, nodes and counts', async () => {
    const container = await mount(React.createElement<NonNullable<Parameters<typeof PopupApp>[0]>>(PopupApp, { surface: 'sidepanel' }));
    const button = node<HTMLButtonElement>(container, '[data-testid="sidepanel-refresh-context"]');
    const record = node(container, '.nsp-record-admin');
    const saved = ownState();
    const count = node(container, '.nsp-active-modules .nsp-section-header strong').textContent;
    let resolve: (tabs: typeof fixture.tab[]) => void = () => undefined;
    fixture.browser.tabs.query.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    await click(button);
    expect(button.disabled).toBe(true);
    expect(record.isConnected).toBe(false);
    expect(container.querySelector('.nsp-record-admin')).toBeNull();
    await language('fr');
    expect(button.getAttribute('aria-label')).toBe('Actualiser le contexte de l’onglet actif');
    expect(container.querySelector('.nsp-record-admin')).toBeNull();
    expect(container.textContent).toContain('Actualisation de l’onglet actif...');
    expect(button.disabled).toBe(true);
    expect(node(container, '[data-testid="sidepanel-refresh-context"]')).toBe(button);
    expect(container.querySelector('.nsp-active-modules .nsp-section-header strong')).toBeNull();
    await act(async () => { resolve([fixture.tab]); await flush(); await flush(); });
    expect(container.textContent).toContain('Onglet actif actualisé.');
    expect(button.disabled).toBe(false);
    expect(node(container, '.nsp-active-modules .nsp-section-header strong').textContent).toBe(count);
    const currentRecord = node(container, '.nsp-record-admin');
    expect(currentRecord).not.toBe(record);
    expect(currentRecord.isConnected).toBe(true);
    expect(currentRecord.getAttribute('aria-label')).toBe('Actions d’administration de la fiche');
    const recordAction = node<HTMLButtonElement>(currentRecord, 'button');
    recordAction.focus();
    await language('en');
    expect(node(container, '.nsp-record-admin')).toBe(currentRecord);
    expect(currentRecord.getAttribute('aria-label')).toBe('Record admin actions');
    expect(document.activeElement).toBe(recordAction);
    expect(node(container, '[data-testid="sidepanel-refresh-context"]')).toBe(button);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('translates the unavailable sidepanel target region using a real non-NetSuite tab context', async () => {
    fixture.browser.tabs.query.mockResolvedValue([{ ...fixture.tab, title: 'Anonymous non-NetSuite fixture', url: 'https://example.invalid/fixture' }]);
    const container = await mount(React.createElement<NonNullable<Parameters<typeof PopupApp>[0]>>(PopupApp, { surface: 'sidepanel' }));
    const locked = node(container, '.nsp-sidepanel-locked');
    const saved = ownState();
    await language('fr');
    expect(locked.getAttribute('aria-label')).toBe('Panneau latéral indisponible');
    expect(node(container, '.nsp-sidepanel-locked')).toBe(locked);
    expect(ownState()).toBe(saved);
  });

  it('keeps the saved Popup toggle outcome translatable without changing readback or switch identity', async () => {
    const container = await mount(React.createElement<NonNullable<Parameters<typeof PopupApp>[0]>>(PopupApp, { surface: 'sidepanel' }));
    const button = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid^="sidepanel-feature-toggle-"]')).find((candidate) => {
      const id = candidate.dataset.testid!.replace('sidepanel-feature-toggle-', '');
      const definition = featureRegistry.find((feature) => feature.id === id)!;
      return !candidate.disabled && definition.riskLevel === 'read' && !definition.requiredFeatureIds?.length;
    })!;
    expect(Boolean(button)).toBe(true);
    const id = button.dataset.testid!.replace('sidepanel-feature-toggle-', '');
    await click(button);
    expect(button.getAttribute('aria-checked')).toBe('true');
    expect((fixture.state.featureToggles as Record<string, boolean>)[id]).toBe(true);
    const saved = ownState();
    fixture.browser.storage.local.set.mockClear();
    await language('fr');
    expect(container.textContent).toContain(`Préférences enregistrées : ${t(featureRegistry.find((feature) => feature.id === id)!.nameKey)} activé pour les pages NetSuite correspondantes.`);
    expect(node(container, `[data-testid="sidepanel-feature-toggle-${id}"]`)).toBe(button);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('translates the pending extension Options footer while preserving its busy state, button and authored target', async () => {
    const container = await mount(React.createElement<NonNullable<Parameters<typeof PopupApp>[0]>>(PopupApp, { surface: 'popup' }));
    const button = node<HTMLButtonElement>(container, 'footer button');
    const saved = ownState();
    const target = fixture.browser.runtime.getURL('/options.html#modules');
    let resolve: (tab: Browser.tabs.Tab) => void = () => undefined;
    fixture.browser.tabs.create.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    fixture.controls.expectedOptionsCreates = 1;
    try {
      await click(button);
      expect(fixture.browser.tabs.create).toHaveBeenCalledExactlyOnceWith({ url: target });
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-busy')).toBe('true');
      await language('fr');
      expect(button.textContent).toBe('Ouverture des options...');
      expect(button.disabled).toBe(true);
      expect(button.getAttribute('aria-busy')).toBe('true');
      expect(node(container, 'footer button')).toBe(button);
      expect(container.textContent).toContain('Ouverture des options...');
      expect(ownState()).toBe(saved);
      expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
    } finally {
      await act(async () => {
        resolve({
          id: 12, index: 1, windowId: 1, active: true, highlighted: true, selected: true,
          pinned: false, frozen: false, incognito: false, discarded: false, autoDiscardable: true, groupId: -1,
          title: 'Anonymous extension options fixture', url: target,
        });
        await flush(); await flush();
      });
    }
    expect(button.textContent).toBe('Ouvrir les options');
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(node(container, 'footer button')).toBe(button);
    expect(container.textContent).toContain('Options ouvertes.');
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('translates Guide region while preserving the real filter node, query and focus', async () => {
    const container = await mount(React.createElement(OptionsApp), 'guide');
    const list = node(container, '.nsp-guide-list');
    const search = node<HTMLInputElement>(container, '[data-testid="guide-feature-search"]');
    await text(search, 'color-theme'); search.focus();
    const saved = ownState();
    await language('fr');
    expect(list.getAttribute('aria-label')).toBe('Liste des guides de fonctionnalités');
    expect(node(container, '[data-testid="guide-feature-search"]')).toBe(search);
    expect(search.value).toBe('color-theme');
    expect(document.activeElement).toBe(search);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('translates dependency names/captions using actual registry dependencies and unchanged locks', async () => {
    const dependent = featureRegistry.find((feature) => feature.requiredFeatureIds?.length)!;
    const dependencyId = dependent.requiredFeatureIds![0];
    (fixture.state.featureToggles as Record<string, boolean>)[dependent.id] = true;
    (fixture.state.featureToggles as Record<string, boolean>)[dependencyId] = true;
    const container = await mount(React.createElement(OptionsApp));
    const row = node(container, `[data-testid="options-feature-${dependencyId}"]`);
    const toggle = node<HTMLButtonElement>(row, `[data-testid="options-feature-toggle-${dependencyId}"]`);
    const saved = ownState();
    expect(toggle.disabled).toBe(true);
    await language('fr');
    expect(node(row, '.nsp-dependency-lock .nsp-dependency-chip-list').getAttribute('aria-label'))
      .toBe('Modules activés qui nécessitent ce module');
    expect(container.querySelector('[aria-label="Modules requis pour cette fonctionnalité"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Modules inactifs qui nécessitent aussi ce module"]')).not.toBeNull();
    expect(node(row, '.nsp-dependency-lock').textContent).toContain('Actuellement requis par :');
    expect(toggle.disabled).toBe(true);
    expect(node(row, `[data-testid="options-feature-toggle-${dependencyId}"]`)).toBe(toggle);
    expect(ownState()).toBe(saved);
  });

  it('refreshes ThemeStudio captions/status/groups while retaining authored draft, token and option nodes', async () => {
    const container = await mount(React.createElement(OptionsApp));
    const row = await openFeature(container, 'color-theme');
    const studio = node(row, '[data-testid="color-theme-studio"]');
    const name = node<HTMLInputElement>(studio, '[data-testid="color-theme-studio-name"]');
    const token = node<HTMLInputElement>(studio, '[data-testid="color-theme-token-bg"]');
    const option = node<HTMLOptionElement>(studio, 'option[value="graphite"]');
    const group = option.parentElement!;
    await text(name, 'Authored Draft 091'); name.focus();
    const tokenValue = token.value;
    const saved = ownState();
    await language('fr');
    expect(node(studio, '.nsp-theme-preview').getAttribute('aria-label')).toBe('Aperçu du thème');
    expect(node(studio, '[data-testid="color-theme-studio-status"]').textContent).toBe('Studio de thèmes prêt.');
    expect(group.getAttribute('label')).toBe('Thèmes sombres');
    expect(node(studio, 'option[value="graphite"]')).toBe(option);
    expect(option.parentElement).toBe(group);
    expect(node(studio, '[data-testid="color-theme-studio-name"]')).toBe(name);
    expect(name.value).toBe('Authored Draft 091');
    expect(document.activeElement).toBe(name);
    expect(node(studio, '[data-testid="color-theme-token-bg"]')).toBe(token);
    expect(token.value).toBe(tokenValue);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  it('retains ThemeStudio real save busy/disabled state and translates its eventual authored-name status', async () => {
    const container = await mount(React.createElement(OptionsApp));
    const row = await openFeature(container, 'color-theme');
    const studio = node(row, '[data-testid="color-theme-studio"]');
    const name = node<HTMLInputElement>(studio, '[data-testid="color-theme-studio-name"]');
    await text(name, 'Authored Saved 091');
    let resolve: () => void = () => undefined;
    const gate = new Promise<void>((done) => { resolve = done; });
    fixture.controls.writeGate = () => gate;
    const save = Array.from(studio.querySelectorAll<HTMLButtonElement>('.nsp-theme-actions button'))[0];
    await click(save);
    expect(save.disabled).toBe(true);
    await language('fr');
    expect(save.disabled).toBe(true);
    expect(save.getAttribute('aria-busy')).toBe('true');
    expect(node(studio, '[data-testid="color-theme-studio-status"]').textContent).toBe('Enregistrement des modifications du thème...');
    expect(node(studio, '[data-testid="color-theme-studio-name"]')).toBe(name);
    await act(async () => { fixture.controls.writeGate = undefined; resolve(); await flush(); await flush(); await flush(); });
    expect(node(studio, '[data-testid="color-theme-studio-status"]').textContent).toBe('Authored Saved 091 enregistré.');
    expect(save.disabled).toBe(false);
    expect(name.value).toBe('Authored Saved 091');
  });

  for (const count of [0, 1, 2]) {
    it(`renders grouping ${count} counts with real config populations and no language-only writes`, async () => {
      const { studio } = await groupingStudio(count);
      const saved = ownState();
      await language('fr');
      const summaries = Array.from(studio.querySelectorAll('.nsp-grouping-summary span'), (element) => element.textContent);
      expect(summaries).toEqual([
        `${count} ${count === 1 ? 'groupe configuré' : 'groupes configurés'}`,
        `${count} ${count === 1 ? 'catégorie nommée' : 'catégories nommées'}`,
        `${count} ${count === 1 ? 'groupe favori' : 'groupes favoris'}`,
        `${count} ${count === 1 ? 'groupe de base détecté' : 'groupes de base détectés'}`,
      ]);
      expect(studio.querySelectorAll('.nsp-grouping-row')).toHaveLength(count);
      expect(ownState()).toBe(saved);
      expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
    });
  }

  it('preserves grouping search, exact-alias draft, authored labels and SVG order controls on locale changes', async () => {
    const { studio } = await groupingStudio(2);
    const search = node<HTMLInputElement>(studio, '.nsp-grouping-search input');
    const alias = node<HTMLInputElement>(studio, '.nsp-account-alias-add input:nth-of-type(2)');
    await text(alias, 'Authored Alias 091');
    await text(search, 'fixture-group-0'); search.focus();
    const saved = ownState();
    const up = node<HTMLButtonElement>(studio, '.nsp-grouping-row .nsp-grouping-order-buttons button');
    expect(up.disabled).toBe(true);
    await language('fr');
    expect(search.getAttribute('aria-label')).toBe('Filtrer les groupes');
    expect(alias.getAttribute('aria-label')).toBe('Alias exact du compte');
    expect(alias.value).toBe('Authored Alias 091');
    expect(node(studio, '.nsp-grouping-search input')).toBe(search);
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe('fixture-group-0');
    expect(node<HTMLInputElement>(studio, '.nsp-grouping-row input').value).toBe('Authored group 0');
    expect(up.getAttribute('aria-label')).toBe('Monter fixture-group-0');
    expect(up.disabled).toBe(true);
    expect(up.querySelector('svg')).not.toBeNull();
    expect(ownState()).toBe(saved);
  });

  it('preserves invalid grouping JSON and paused controls while its status translates', async () => {
    const { studio } = await groupingStudio(1);
    const draft = node<HTMLTextAreaElement>(studio, '.nsp-grouping-json textarea');
    await text(draft, '{"schemaVersion":'); draft.focus();
    const save = node<HTMLButtonElement>(studio, '.nsp-grouping-toolbar button');
    const saved = ownState();
    expect(save.disabled).toBe(true);
    await language('fr');
    expect(node(studio, '.nsp-row-status').textContent).toBe('JSON invalide. Les commandes guidées sont suspendues jusqu’à ce que le brouillon soit valide.');
    expect(node(studio, '.nsp-grouping-json textarea')).toBe(draft);
    expect(draft.value).toBe('{"schemaVersion":');
    expect(document.activeElement).toBe(draft);
    expect(save.disabled).toBe(true);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });

  for (const count of [0, 1, 2]) {
    it(`translates actual local captured-account import outcome for ${count} without altering native names/IDs`, async () => {
      fixture.state[ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY] = Array.from({ length: count }, (_, index) => ({
        accountId: `1000${index}`, capturedAt: 1, groupKey: `fixture-group-${index}`,
        groupLabel: `Authored group ${index}`, originalLabel: `Authored account ${index}`,
      }));
      const { studio } = await groupingStudio(0);
      // Own the observation clock, retaining the production 400ms autosave and its later outcome.
      vi.useFakeTimers();
      const button = Array.from(studio.querySelectorAll<HTMLButtonElement>('.nsp-grouping-toolbar button'))[2];
      await click(button);
      await language('fr');
      const status = node(studio, '.nsp-row-status').textContent;
      expect(status).toBe(count === 0
        ? 'Aucune capture récente de comptes disponible. Ouvrez une fois le sélecteur de rôles, puis réessayez.'
        : `${count} ${count === 1 ? 'compte importé' : 'comptes importés'} depuis la dernière capture du sélecteur de rôles.`);
      if (count) {
        expect(node(studio, '.nsp-account-catalog').getAttribute('aria-label')).toBe('Comptes capturés et alias');
        expect(studio.querySelectorAll('.nsp-account-catalog-row')).toHaveLength(count);
        expect(node(studio, '.nsp-account-source-cell strong').textContent).toBe('Authored account 0');
        expect(node(studio, '.nsp-account-catalog-row code').textContent).toBe('10000');
        await act(async () => { await vi.advanceTimersByTimeAsync(400); await flush(); });
        expect(node(studio, '.nsp-row-status').textContent).toBe('Enregistrement automatique terminé.');
      }
    });
  }

  it('translates Credits headers and actual registry module/launcher summaries without changing identities', async () => {
    const container = await mount(React.createElement(OptionsApp), 'contributors');
    const table = node<HTMLTableElement>(container, '[data-testid="options-contributors-table"]');
    const firstRow = node(table, 'tbody tr');
    const name = node(firstRow, 'th').textContent;
    const saved = ownState();
    await language('fr');
    expect(Array.from(table.querySelectorAll('thead th'), (element) => element.textContent))
      .toEqual(['Contributeur', 'Rôle', 'Couverture', 'Niveaux de risque', 'Liens']);
    for (const row of table.querySelectorAll('tbody tr')) {
      const ids = node(row, 'details code').textContent!.split(', ');
      const launchers = featureRegistry.filter((feature) => ids.includes(feature.id) && feature.surface === 'launcher').length;
      expect(node(row, 'details summary').textContent)
        .toBe(`${ids.length} ${ids.length === 1 ? 'module' : 'modules'} · ${launchers} ${launchers === 1 ? 'lanceur' : 'lanceurs'}`);
    }
    expect(node(table, 'tbody tr')).toBe(firstRow);
    expect(node(firstRow, 'th').textContent).toBe(name);
    expect(ownState()).toBe(saved);
    expect(fixture.browser.storage.local.set).not.toHaveBeenCalled();
  });
});
