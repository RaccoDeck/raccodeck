// @vitest-environment happy-dom
// Unit DOM contracts only: native viewport geometry and wheel/Tab access are Root's browser gates.
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { featureRegistry } from '../src/core/feature-registry';
import { isPreferenceSnapshotRead } from './helpers/preference-snapshot-read';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { disposeLocaleRuntime, initializeLocale, t } from '../src/ui/i18n';

const native = vi.hoisted(() => ({ state: {} as Record<string, unknown>, listeners: new Set<(changes: Record<string, unknown>, area: string) => void>(), failRead: false }));
const browserMock = vi.hoisted(() => ({
  i18n: { getMessage: () => '', getUILanguage: () => 'en' },
  runtime: {
    getBrowserInfo: async () => ({ name: 'Chrome' }),
    getManifest: () => ({ permissions: ['storage'], optional_permissions: ['contextMenus', 'tabGroups'] }),
    getURL: (path: string) => `chrome-extension://compact-test/${path}`,
    sendMessage: vi.fn(async () => { throw new Error('No account operation is expected.'); }),
  },
  permissions: { contains: async () => false },
  storage: {
    local: {
      get: vi.fn(async (keys?: unknown) => {
        if (native.failRead && isPreferenceSnapshotRead(keys)) throw new Error('Unavailable preferences');
        return structuredClone(native.state);
      }),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(native.state, structuredClone(values)); }),
    },
    onChanged: {
      addListener: (listener: (changes: Record<string, unknown>, area: string) => void) => native.listeners.add(listener),
      removeListener: (listener: (changes: Record<string, unknown>, area: string) => void) => native.listeners.delete(listener),
    },
  },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let disposeStorage: (() => void) | undefined;
let container: HTMLDivElement;
const flush = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));
async function mount(route = '#guide') {
  window.history.replaceState(null, '', '/options.html' + route);
  root = createRoot(container);
  await act(async () => { root!.render(<OptionsApp />); await flush(); });
}
function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = container.querySelector<T>(`[data-testid="${id}"]`);
  if (!node) throw new Error('Missing ' + id);
  return node;
}
async function click(node: HTMLElement) { await act(async () => { node.click(); await flush(); }); }
async function text(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();
  });
}
async function language(value: 'en' | 'fr') {
  await act(async () => {
    const oldValue = native.state.uiLanguagePreference;
    native.state.uiLanguagePreference = value;
    for (const listener of native.listeners) listener({ uiLanguagePreference: { newValue: value, oldValue } }, 'local');
    await flush();
  });
}
async function navigate(section: 'modules' | 'guide') {
  const label = t(section === 'modules' ? 'optionsNavModules' : 'optionsNavGuide');
  const button = Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-nav-button')).find(node => node.textContent === label);
  expect(button).toBeTruthy();
  await click(button!);
}
function selection(id: string) {
  const selected = container.querySelector<HTMLButtonElement>('.nsp-guide-choice[aria-current="true"]');
  expect(selected).not.toBeNull();
  expect(selected).toBe(byId('guide-feature-choice-' + id));
  expect(byId('guide-detail-heading').dataset.featureId).toBe(id);
  expect(byId('guide-detail-heading').textContent).toBe(t(featureRegistry.find(feature => feature.id === id)!.nameKey, id));
}
beforeEach(async () => {
  disposeLocaleRuntime(); native.listeners.clear(); native.failRead = false;
  native.state = { uiLanguagePreference: 'en', featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: Object.fromEntries(featureRegistry.map(feature => [feature.id, false])), featureSettings: {} };
  browserMock.storage.local.set.mockClear(); browserMock.runtime.sendMessage.mockClear();
  const executor = new FeatureStorageMutationExecutor(browserMock.storage.local);
  disposeStorage = installLocalFeatureStorageMutationExecutor(mutation => executor.execute(mutation));
  await initializeLocale();
  container = document.createElement('div'); document.body.append(container);
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined; container.remove(); disposeStorage?.(); disposeStorage = undefined; disposeLocaleRuntime();
  expect(native.listeners.size).toBe(0);
});

describe('compact catalogue and Guide contracts', { timeout: 15_000 }, () => {
  it('opens plain Options directly in Modules while retaining the explicit Overview route', async () => {
    await mount('');
    expect(byId('options-module-search')).toBeTruthy();
    expect(container.querySelectorAll('.nsp-feature-row')).toHaveLength(featureRegistry.length);
    expect(container.querySelector('.nsp-nav-button.is-active')?.textContent).toBe(t('optionsNavModules'));
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    await act(async () => root!.unmount()); root = undefined;
    await mount('#overview');
    expect(container.querySelector('.nsp-nav-button.is-active')?.textContent).toBe(t('optionsNavOverview'));
    expect(container.querySelector('[data-testid="options-module-search"]')).toBeNull();
  });

  it('starts the native global bulk disclosure closed and leaves choices intact through disclosure and searching', async () => {
    await mount('#modules');
    const disclosure = byId<HTMLDetailsElement>('options-global-bulk-disclosure');
    const summary = disclosure.querySelector('summary')!;
    expect(disclosure.tagName).toBe('DETAILS'); expect(disclosure.open).toBe(false);
    expect(summary.textContent).toContain(t('optionsBulkTitle'));
    const toggle = byId<HTMLButtonElement>('options-global-safe-toggle');
    expect(toggle.closest('details')).toBe(disclosure);
    expect(toggle.getAttribute('aria-checked')).toBe('false'); expect(toggle.disabled).toBe(false);
    const before = structuredClone(native.state);
    await act(async () => { disclosure.open = true; disclosure.dispatchEvent(new Event('toggle')); await flush(); });
    await text(byId<HTMLInputElement>('options-module-search'), 'command-palette');
    expect(container.querySelectorAll('.nsp-feature-row')).toHaveLength(1);
    expect(byId('options-global-safe-toggle')).toBe(toggle);
    await act(async () => { disclosure.open = false; disclosure.dispatchEvent(new Event('toggle')); await flush(); });
    expect(native.state).toEqual(before); expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('keeps retry and unknown bulk choices visible and locked after an initial preference failure', async () => {
    native.failRead = true;
    await mount('#modules');
    const disclosure = byId<HTMLDetailsElement>('options-global-bulk-disclosure');
    expect(disclosure.open).toBe(false);
    expect(byId<HTMLButtonElement>('options-global-safe-toggle').disabled).toBe(true);
    expect(byId('preferences-state').textContent).toContain(t('cataloguePreferencesUnavailable'));
    expect(byId('preferences-retry')).toBeTruthy();
    native.failRead = false; await click(byId('preferences-retry'));
    expect(container.querySelector('[data-testid="preferences-state"]')).toBeNull();
    expect(byId<HTMLButtonElement>('options-global-safe-toggle').disabled).toBe(false);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('places search before the optional closed persona disclosure whose summary names the current filter', async () => {
    await mount();
    const search = byId('guide-feature-search');
    const disclosure = byId<HTMLDetailsElement>('guide-persona-disclosure');
    expect(disclosure.open).toBe(false);
    expect(search.compareDocumentPosition(disclosure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(disclosure.querySelector('summary')?.textContent).toContain(t('guidePersonaAll'));
    disclosure.open = true;
    await click(byId('guide-persona-finance'));
    expect(disclosure.querySelector('summary')?.textContent).toContain(t('guidePersonaFinance'));
    expect(byId('guide-persona-finance').getAttribute('aria-pressed')).toBe('true');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('has one real aria-current choice matching detail and explicit access focuses the actual selected heading', async () => {
    await mount(); selection('command-palette');
    await click(byId('guide-feature-choice-field-id-overlay')); selection('field-id-overlay');
    const heading = byId('guide-detail-heading');
    const scroll = vi.spyOn(heading, 'scrollIntoView');
    const access = byId<HTMLButtonElement>('guide-open-selected');
    expect(access.getAttribute('aria-controls')).toBe(heading.id);
    expect(access.textContent).toContain(t('featureFieldIdOverlayName'));
    await click(access);
    expect(document.activeElement).toBe(heading); expect(scroll).toHaveBeenCalledWith({ block: 'start', behavior: 'auto' });
    selection('field-id-overlay');
    expect(browserMock.storage.local.set).not.toHaveBeenCalled(); expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it('preserves the actual Guide search node, query, caret, selection and positive checked property across EN FR and resize', async () => {
    await mount(); await click(byId('guide-feature-choice-field-id-overlay'));
    const checkbox = container.querySelector<HTMLInputElement>('.nsp-guide-panel input[type="checkbox"]')!;
    expect(checkbox).not.toBeNull(); expect(checkbox.checked).toBe(false); await click(checkbox); expect(checkbox.checked).toBe(true);
    const search = byId<HTMLInputElement>('guide-feature-search');
    search.focus(); await text(search, 'field-id-overlay'); search.setSelectionRange(2, 8);
    await language('fr');
    await act(async () => { window.dispatchEvent(new Event('resize')); await flush(); });
    selection('field-id-overlay');
    expect(byId('guide-feature-search')).toBe(search); expect(document.activeElement).toBe(search);
    expect(search.value).toBe('field-id-overlay'); expect([search.selectionStart, search.selectionEnd]).toEqual([2, 8]);
    expect(container.querySelector('.nsp-guide-panel input[type="checkbox"]')).toBe(checkbox); expect(checkbox.checked).toBe(true);
    await language('en'); selection('field-id-overlay'); expect(checkbox.checked).toBe(true);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('retains query persona UI style and positive checklist state on Guide return without restoring old input focus or writing preferences', async () => {
    await mount();
    const personas = byId<HTMLDetailsElement>('guide-persona-disclosure'); personas.open = true;
    await click(byId('guide-persona-admin'));
    await click(byId('guide-ui-style-classic'));
    const checkbox = container.querySelector<HTMLInputElement>('.nsp-guide-panel input[type="checkbox"]')!;
    expect(checkbox).not.toBeNull(); await click(checkbox); expect(checkbox.checked).toBe(true);
    const search = byId<HTMLInputElement>('guide-feature-search'); search.focus(); await text(search, 'command-palette');
    const before = structuredClone(native.state);
    await navigate('modules'); expect(container.querySelector('[data-testid="guide-feature-search"]')).toBeNull();
    await navigate('guide');
    const returned = byId<HTMLInputElement>('guide-feature-search');
    expect(returned.value).toBe('command-palette'); expect(document.activeElement).not.toBe(returned);
    expect(byId('guide-persona-admin').getAttribute('aria-pressed')).toBe('true');
    expect(byId('guide-persona-disclosure').querySelector('summary')?.textContent).toContain(t('guidePersonaAdmin'));
    expect(byId('guide-ui-style-classic').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector<HTMLInputElement>('.nsp-guide-panel input[type="checkbox"]')!.checked).toBe(true);
    expect(byId('guide-detail-heading').dataset.featureId).toBe('command-palette');
    expect(native.state).toEqual(before); expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    await act(async () => root!.unmount()); root = undefined; await mount();
    expect(byId<HTMLInputElement>('guide-feature-search').value).toBe('');
    expect(byId('guide-persona-all').getAttribute('aria-pressed')).toBe('true');
    expect(byId('guide-ui-style-all').getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector<HTMLInputElement>('.nsp-guide-panel input[type="checkbox"]')!.checked).toBe(false);
  });
});
