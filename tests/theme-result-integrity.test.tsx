// @vitest-environment happy-dom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const io = vi.hoisted(() => {
  const listeners = new Set<(changes: Record<string, { newValue: unknown }>, area: string) => void>();
  const values: Record<string, unknown> = {};
  return { values, listeners, get: vi.fn(async () => ({ ...values })), set: vi.fn(async (next: Record<string, unknown>) => {
    Object.assign(values, next);
    for (const listener of listeners) listener(Object.fromEntries(Object.entries(next).map(([key, newValue]) => [key, { newValue }])), 'local');
  }) };
});
vi.mock('wxt/browser', () => ({ browser: {
  i18n: { getMessage: () => '', getUILanguage: () => 'en' }, runtime: { id: 'theme-integrity-fixture' },
  storage: { local: { get: io.get, set: io.set }, onChanged: {
    addListener: (callback: any) => io.listeners.add(callback), removeListener: (callback: any) => io.listeners.delete(callback),
  } },
} }));
import { Theme3WaySwitch } from '../src/ui/components/Theme3WaySwitch';
import { disposeThemeRuntime, getThemeSnapshot, initializeTheme } from '../src/ui/theme';
import { initializeLocale } from '../src/ui/i18n';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
describe('theme UI and initial read integrity with the real mutation executor', () => {
  let container: HTMLElement, root: ReturnType<typeof createRoot>, removeExecutor: () => void;
  beforeEach(async () => {
    disposeThemeRuntime(); for (const key of Object.keys(io.values)) delete io.values[key];
    io.get.mockClear(); io.set.mockClear();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const executor = new FeatureStorageMutationExecutor({ get: io.get, set: io.set });
    removeExecutor = installLocalFeatureStorageMutationExecutor((mutation) => executor.execute(mutation));
    await initializeLocale(); container = document.createElement('section'); document.body.append(container); root = createRoot(container);
  });
  afterEach(() => { act(() => root.unmount()); container.remove(); disposeThemeRuntime(); removeExecutor(); vi.unstubAllGlobals(); });
  it.each(['compact', 'full'] as const)('shows a handled save failure in %s mode and retains selection', async (variant) => {
    await initializeTheme(); await act(async () => { root.render(<Theme3WaySwitch variant={variant} />); });
    io.set.mockRejectedValueOnce(new Error('Synthetic storage failure'));
    await act(async () => { container.querySelector<HTMLButtonElement>('[data-testid="theme-switch-dark"]')!.click(); });
    expect(container.querySelector('.nsp-theme-error')?.textContent).toBeTruthy();
    expect(getThemeSnapshot().preference).toBe('system');
    expect(container.querySelector('[role="radiogroup"]')?.getAttribute('aria-busy')).toBe('false');
  });
  it.each(['compact', 'full'] as const)('moves focus to the selected radio after a successful keyboard save in %s mode', async (variant) => {
    await initializeTheme(); await act(async () => { root.render(<Theme3WaySwitch variant={variant} />); });
    const system = container.querySelector<HTMLButtonElement>('[data-testid="theme-switch-system"]')!; system.focus();
    await act(async () => { system.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); });
    const light = container.querySelector<HTMLButtonElement>('[data-testid="theme-switch-light"]')!;
    expect(light.getAttribute('aria-checked')).toBe('true'); expect(document.activeElement).toBe(light);
  });
  it('does not overwrite a newer storage event with an older initial read', async () => {
    let release!: (value: Record<string, unknown>) => void;
    io.get.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = initializeTheme();
    for (const listener of io.listeners) listener({ uiThemePreference: { newValue: 'dark' } }, 'local');
    release({ uiThemePreference: 'light' }); await pending;
    expect(getThemeSnapshot().preference).toBe('dark');
  });
  it('does not publish an initial read from a disposed runtime', async () => {
    let release!: (value: Record<string, unknown>) => void;
    io.get.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const old = initializeTheme(); disposeThemeRuntime(); io.values.uiThemePreference = 'dark'; await initializeTheme();
    release({ uiThemePreference: 'light' }); await old;
    expect(getThemeSnapshot().preference).toBe('dark');
  });
});
