// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  type StorageListener = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>, area: string) => void;
  const listeners = new Set<StorageListener>();
  const state: Record<string, unknown> = {};
  return {
    state,
    listeners,
    browser: {
      i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
      runtime: {
        getBrowserInfo: async () => ({ name: 'Chrome' }),
        getManifest: () => ({ optional_permissions: ['contextMenus', 'tabGroups'], permissions: ['storage'] }),
        getURL: (path: string) => `chrome-extension://options-catalog-test/${path.replace(/^\//, '')}`,
        sendMessage: vi.fn(async () => { throw new Error('Unexpected runtime operation in catalogue test.'); }),
      },
      permissions: { contains: async () => false },
      storage: {
        local: {
          get: async () => structuredClone(state),
          set: vi.fn(async (items: Record<string, unknown>) => { Object.assign(state, structuredClone(items)); }),
        },
        onChanged: {
          addListener: (listener: StorageListener) => listeners.add(listener),
          removeListener: (listener: StorageListener) => listeners.delete(listener),
        },
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: mocks.browser }));

import { featureRegistry } from '../src/core/feature-registry';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { disposeLocaleRuntime, getLocaleSnapshot, initializeLocale, t } from '../src/ui/i18n';
import type { UiLanguage } from '../src/core/storage/ui-language-preference-schema';
import englishMessages from '../public/_locales/en/messages.json';
import frenchMessages from '../public/_locales/fr/messages.json';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let mountedRoot: Root | undefined;
let disposeStorage: (() => void) | undefined;

async function flush(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}

async function mount(section: 'modules' | 'guide' | 'experimental'): Promise<HTMLDivElement> {
  window.history.replaceState(null, '', `/options.html#${section}`);
  const container = document.createElement('div');
  document.body.append(container);
  mountedRoot = createRoot(container);
  await act(async () => {
    mountedRoot!.render(<OptionsApp />);
    await flush();
  });
  return container;
}

async function receiveLanguage(language: UiLanguage): Promise<void> {
  await act(async () => {
    const oldValue = mocks.state.uiLanguagePreference;
    mocks.state.uiLanguagePreference = language;
    for (const listener of mocks.listeners) {
      listener({ uiLanguagePreference: { newValue: language, oldValue } }, 'local');
    }
    await flush();
  });
  expect(getLocaleSnapshot().language).toBe(language);
}

function byTestId<T extends HTMLElement = HTMLElement>(container: ParentNode, id: string): T {
  const element = container.querySelector<T>(`[data-testid="${id}"]`);
  if (!element) throw new Error(`Missing element ${id}`);
  return element;
}

async function enterText(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  });
}

function expectAlphabetical(labels: string[], language: UiLanguage): void {
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  for (let index = 1; index < labels.length; index += 1) {
    expect(collator.compare(labels[index - 1], labels[index]), `${labels[index - 1]} before ${labels[index]}`)
      .toBeLessThanOrEqual(0);
  }
}

function assertModuleCatalogue(container: ParentNode, language: UiLanguage): string[] {
  const groups = Array.from(container.querySelectorAll('[data-feature-group]'));
  expect(groups[0].getAttribute('data-feature-group')).toBe('core-surfaces');
  expectAlphabetical(groups.slice(1).map((group) => group.querySelector('h2')!.textContent!), language);
  const identities: string[] = [];
  for (const group of groups) {
    const rows = Array.from(group.querySelectorAll<HTMLDetailsElement>('.nsp-feature-row'));
    expect(rows.length).toBeGreaterThan(0);
    expectAlphabetical(rows.map((row) => row.querySelector('.nsp-feature-name strong')!.textContent!), language);
    for (const row of rows) {
      const id = row.dataset.testid!.slice('options-feature-'.length);
      identities.push(id);
      expect(featureRegistry.find((feature) => feature.id === id)?.groupKey).toBe(group.getAttribute('data-feature-group'));
    }
  }
  expect(new Set(identities).size).toBe(featureRegistry.length);
  expect(identities).toHaveLength(featureRegistry.length);
  return identities;
}

// Like the other Options fixtures, this mounts and reorders all 204 module rows.
describe('Options catalogue with the actual application locale service', { timeout: 15_000 }, () => {
  beforeEach(async () => {
    disposeLocaleRuntime();
    mocks.listeners.clear();
    for (const key of Object.keys(mocks.state)) delete mocks.state[key];
    mocks.state.uiLanguagePreference = 'en';
    mocks.state.featureToggleMigrationVersion = FEATURE_TOGGLE_MIGRATION_VERSION;
    mocks.state.featureToggles = Object.fromEntries(featureRegistry.map((feature) => [feature.id, false]));
    mocks.state.featureSettings = {};
    mocks.browser.storage.local.set.mockClear();
    mocks.browser.runtime.sendMessage.mockClear();
    const executor = new FeatureStorageMutationExecutor(mocks.browser.storage.local);
    disposeStorage = installLocalFeatureStorageMutationExecutor((mutation) => executor.execute(mutation));
    await initializeLocale();
  });

  afterEach(async () => {
    if (mountedRoot) await act(async () => mountedRoot!.unmount());
    mountedRoot = undefined;
    disposeStorage?.();
    disposeLocaleRuntime();
    expect(mocks.listeners.size).toBe(0);
    document.body.replaceChildren();
  });

  it('reorders every group and row without closing settings, losing a draft or moving focus', async () => {
    const canonicalOrder = featureRegistry.map((feature) => feature.id);
    const container = await mount('modules');
    const englishOrder = assertModuleCatalogue(container, 'en');
    const row = byTestId<HTMLDetailsElement>(container, 'options-feature-fixed-sublist-headers');
    await act(async () => {
      row.open = true;
      row.dispatchEvent(new Event('toggle'));
      await flush();
    });
    const draft = byTestId<HTMLInputElement>(row, 'options-setting-fixed-sublist-headers-navigationPixelHeight');
    draft.focus();
    await enterText(draft, '28');
    mocks.browser.storage.local.set.mockClear();

    await receiveLanguage('fr');

    const frenchOrder = assertModuleCatalogue(container, 'fr');
    expect(frenchOrder).not.toEqual(englishOrder);
    expect(byTestId(container, 'options-feature-fixed-sublist-headers')).toBe(row);
    expect(row.open).toBe(true);
    expect(byTestId(row, 'options-setting-fixed-sublist-headers-navigationPixelHeight')).toBe(draft);
    expect(draft.value).toBe('28');
    expect(document.activeElement).toBe(draft);
    expect(mocks.browser.storage.local.set).not.toHaveBeenCalled();
    expect(mocks.browser.runtime.sendMessage).not.toHaveBeenCalled();
    expect(featureRegistry.map((feature) => feature.id)).toEqual(canonicalOrder);
  });

  it('recomputes a translated-name filter on external language changes while preserving the query and focus', async () => {
    const container = await mount('modules');
    const search = container.querySelector<HTMLInputElement>('.nsp-tools input[type="search"]')!;
    const frenchName = frenchMessages.featureFixedSublistHeadersName.message;
    expect(frenchName).not.toBe(englishMessages.featureFixedSublistHeadersName.message);
    search.focus();
    await enterText(search, frenchName);
    expect(container.querySelector('.nsp-feature-row')).toBeNull();

    await receiveLanguage('fr');

    expect(search.value).toBe(frenchName);
    expect(document.activeElement).toBe(search);
    expect(container.querySelector('.nsp-tools input[type="search"]')).toBe(search);
    expect(byTestId(container, 'options-feature-fixed-sublist-headers').querySelector('.nsp-feature-name strong')?.textContent)
      .toBe(frenchName);
    expect(container.querySelectorAll('.nsp-feature-row')).toHaveLength(1);
    expect(search.getAttribute('aria-label')).toBe(frenchMessages.optionsModuleSearchAria.message);

    await receiveLanguage('en');
    expect(search.value).toBe(frenchName);
    expect(container.querySelector('.nsp-feature-row')).toBeNull();
    expect(document.activeElement).toBe(search);
  });

  it('uses localized ordering in Guide without replacing the selected feature or filter input', async () => {
    const container = await mount('guide');
    const readChoices = () => Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-guide-choice'));
    const englishOrder = readChoices().map((choice) => choice.dataset.testid);
    expect(readChoices()).toHaveLength(featureRegistry.length);
    expectAlphabetical(readChoices().map((choice) => choice.querySelector('strong')!.textContent!), 'en');
    const selected = container.querySelector('.nsp-guide-choice[aria-current="true"]');
    expect(selected).not.toBeNull();
    expect(selected).toBe(byTestId(container, 'guide-feature-choice-command-palette'));
    const search = byTestId<HTMLInputElement>(container, 'guide-feature-search');
    search.focus();

    await receiveLanguage('fr');

    expectAlphabetical(readChoices().map((choice) => choice.querySelector('strong')!.textContent!), 'fr');
    expect(readChoices().map((choice) => choice.dataset.testid)).not.toEqual(englishOrder);
    expect(container.querySelector('.nsp-guide-choice[aria-current="true"]')).toBe(selected);
    expect(byTestId(container, 'guide-feature-search')).toBe(search);
    expect(document.activeElement).toBe(search);
    await enterText(search, 'color-theme');
    await receiveLanguage('en');
    expect(search.value).toBe('color-theme');
    expect(readChoices()).toHaveLength(1);
    expect(readChoices()[0].textContent).toContain(t('featureColorThemeName'));
  });

  it('uses translated alphabetical order in Experimental without mutating catalogue membership', async () => {
    const container = await mount('experimental');
    const readNames = () => Array.from(container.querySelectorAll('.nsp-experimental-row strong'), (node) => node.textContent!);
    const expected = featureRegistry.filter((feature) => feature.experimental);
    const englishOrder = readNames();
    expect(englishOrder).toHaveLength(expected.length);
    expectAlphabetical(englishOrder, 'en');
    await receiveLanguage('fr');
    const frenchOrder = readNames();
    expect(frenchOrder).toHaveLength(expected.length);
    expectAlphabetical(frenchOrder, 'fr');
    expect(new Set(frenchOrder)).toEqual(new Set(expected.map((feature) => t(feature.nameKey, feature.id))));
  });
});
