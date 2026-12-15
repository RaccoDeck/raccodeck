// @vitest-environment happy-dom
import React, { act, Profiler } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { featureRegistry } from '../src/core/feature-registry';
import { isPreferenceSnapshotRead } from './helpers/preference-snapshot-read';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-toggles';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { setLocalePreference } from '../src/ui/i18n';

const native = vi.hoisted(() => ({ state: {} as Record<string, unknown>, session: {} as Record<string, unknown>, listeners: new Set<(changes: Record<string, unknown>, area: string) => void>(), heldRead: undefined as Promise<Record<string, unknown>> | undefined }));
const browserMock = vi.hoisted(() => ({
  i18n: { getMessage: vi.fn(() => ''), getUILanguage: () => 'en' },
  runtime: {
    getBrowserInfo: async () => ({ name: 'Chrome' }),
    getManifest: () => ({ optional_permissions: ['contextMenus', 'tabGroups'], permissions: ['storage', 'sidePanel', 'scripting', 'userScripts'] }),
    getURL: (path: string) => `chrome-extension://catalogue-test/${path}`,
    sendMessage: vi.fn(),
  },
  permissions: { contains: async () => true, request: async () => true, remove: async () => true },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => {
        if (isPreferenceSnapshotRead(keys) && native.heldRead) return native.heldRead;
        const requested = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(native.state);
        return Object.fromEntries(requested.filter(key => Object.hasOwn(native.state, key)).map(key => [key, structuredClone(native.state[key])]));
      }),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(native.state, structuredClone(values)); }),
    },
    session: {
      get: async () => ({ ...native.session }),
      set: async (values: Record<string, unknown>) => { Object.assign(native.session, values); },
      remove: async (keys: string | string[]) => { for (const key of typeof keys === 'string' ? [keys] : keys) delete native.session[key]; },
    },
    onChanged: {
      addListener: (listener: (changes: Record<string, unknown>, area: string) => void) => { native.listeners.add(listener); },
      removeListener: (listener: (changes: Record<string, unknown>, area: string) => void) => { native.listeners.delete(listener); },
    },
  },
  tabs: { query: async () => [], onActivated: { addListener: vi.fn(), removeListener: vi.fn() }, onUpdated: { addListener: vi.fn(), removeListener: vi.fn() } },
}));
vi.mock('wxt/browser', () => ({ browser: browserMock }));
const executor = new FeatureStorageMutationExecutor(browserMock.storage.local);
const uninstall = installLocalFeatureStorageMutationExecutor(mutation => executor.execute(mutation));
let root: Root | undefined;
let container: HTMLDivElement;
let phase = 'mount';
let commits: Array<{ phase: string; kind: string; durationMs: number }>;
const initialAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
beforeAll(() => { Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true }); });
afterAll(() => {
  uninstall();
  if (initialAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialAct);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});
beforeEach(async () => {
  native.state = { featureToggleMigrationVersion: FEATURE_TOGGLE_MIGRATION_VERSION, featureToggles: Object.fromEntries(featureRegistry.map(feature => [feature.id, feature.id === 'command-palette'])), featureSettings: {} };
  native.session = {}; native.heldRead = undefined;
  browserMock.storage.local.set.mockClear(); browserMock.storage.local.get.mockClear();
  Object.defineProperty(window, 'confirm', { configurable: true, value: vi.fn(() => true) });
  window.history.replaceState(null, '', '/options.html#modules');
  await setLocalePreference('en');
  container = document.createElement('div'); document.body.append(container);
  commits = []; phase = 'mount';
});
afterEach(async () => {
  if (root) await act(async () => { root?.unmount(); root = undefined; });
  container.remove(); native.heldRead = undefined;
});
const flush = () => new Promise<void>(resolve => window.setTimeout(resolve, 0));
async function renderCatalogue() {
  root = createRoot(container);
  await act(async () => {
    root?.render(<Profiler id="catalogue" onRender={(_id, kind, durationMs) => commits.push({ phase, kind, durationMs })}><OptionsApp /></Profiler>);
    await flush();
  });
  expect(container.querySelectorAll('.nsp-feature-row')).toHaveLength(featureRegistry.length);
}
function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = container.querySelector<T>(`[data-testid="${id}"]`);
  if (!element) throw new Error(`Missing ${id}`);
  return element;
}
async function refresh(changes: Record<string, unknown>) {
  await act(async () => { for (const listener of native.listeners) listener(changes, 'local'); await flush(); });
}
describe('real catalogue rendering contracts', { timeout: 15_000 }, () => {
  it('refreshes locale text while retaining search and settings nodes and the search caret', async () => {
    await renderCatalogue();
    const search = byId<HTMLInputElement>('options-module-search');
    const setting = byId<HTMLSelectElement>('options-setting-field-id-overlay-visibility');
    const before = byId('options-feature-command-palette').querySelector('small')?.textContent;
    await act(async () => {
      search.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(search, ' ');
      search.dispatchEvent(new Event('input', { bubbles: true }));
      search.setSelectionRange(0, 1);
    });
    native.state.featureSettings = { 'advanced-pdf-template-documenter': { previewWidthPercent: 48 } };
    await refresh({ featureSettings: { newValue: native.state.featureSettings } });
    await act(async () => { await setLocalePreference('fr'); });
    expect(byId('options-module-search')).toBe(search);
    expect(byId('options-setting-field-id-overlay-visibility')).toBe(setting);
    expect(document.activeElement).toBe(search);
    expect(search.value).toBe(' ');
    expect([search.selectionStart, search.selectionEnd]).toEqual([0, 1]);
    expect(byId('options-feature-command-palette').querySelector('small')?.textContent).not.toBe(before);
    expect(container.querySelectorAll('.nsp-feature-row')).toHaveLength(featureRegistry.length);
  });
  it('uses refreshed complete preferences for dependency locks and activation while preserving unrelated choices', async () => {
    await renderCatalogue();
    const toggles = native.state.featureToggles as Record<string, boolean>;
    toggles['field-id-overlay'] = true;
    await refresh({ featureToggles: { newValue: structuredClone(toggles) } });
    expect(byId<HTMLButtonElement>('options-feature-toggle-command-palette').disabled).toBe(true);
    expect(byId('options-feature-dependency-lock-command-palette').textContent).toContain('Field');
    toggles['field-id-overlay'] = false; toggles['command-palette'] = false; toggles['tab-grouping'] = true;
    await refresh({ featureToggles: { newValue: structuredClone(toggles) } });
    await act(async () => { byId('options-feature-toggle-advanced-pdf-template-documenter').click(); await flush(); });
    const stored = native.state.featureToggles as Record<string, boolean>;
    expect(stored['advanced-pdf-template-documenter']).toBe(true);
    expect(stored['command-palette']).toBe(true);
    expect(stored['tab-grouping']).toBe(true);
    expect(stored['field-id-overlay']).toBe(false);
    expect(browserMock.storage.local.get.mock.calls.some(([keys]) => isPreferenceSnapshotRead(keys))).toBe(true);
  });
  it('updates related settings and holds callbacks during a new snapshot read, retaining the current input', async () => {
    await renderCatalogue();
    const setting = byId<HTMLSelectElement>('options-setting-field-id-overlay-visibility');
    native.state.featureSettings = { 'field-id-overlay': { visibility: 'hide' } };
    await refresh({ featureSettings: { newValue: native.state.featureSettings } });
    expect(byId('options-setting-field-id-overlay-visibility')).toBe(setting); expect(setting.value).toBe('hide');
    let release!: (value: Record<string, unknown>) => void;
    native.heldRead = new Promise(resolve => { release = resolve; });
    await refresh({ featureToggles: {} });
    const writes = browserMock.storage.local.set.mock.calls.length;
    expect(byId<HTMLButtonElement>('options-feature-toggle-command-palette').disabled).toBe(true);
    await act(async () => { byId('options-feature-toggle-command-palette').click(); await flush(); });
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(writes);
    await act(async () => { native.heldRead = undefined; release(structuredClone(native.state)); await flush(); });
    expect(byId('options-setting-field-id-overlay-visibility')).toBe(setting);
    expect(byId<HTMLButtonElement>('options-feature-toggle-command-palette').disabled).toBe(false);
  });
});
