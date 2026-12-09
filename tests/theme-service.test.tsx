// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  type StorageListener = (
    changes: Record<string, { newValue?: unknown; oldValue?: unknown }>,
    areaName: string,
  ) => void;
  const listeners = new Set<StorageListener>();
  const state: {
    preference?: unknown;
    readError?: Error;
  } = {};

  const browser = {
    i18n: {
      getMessage: vi.fn(() => ''),
      getUILanguage: vi.fn(() => 'en'),
    },
    runtime: {
      id: 'nsp-theme-test',
      sendMessage: vi.fn(async (request: {
        correlationId: string;
        mutation?: { type?: string; value?: unknown };
        schemaVersion: number;
        source: string;
      }) => {
        if (request.mutation?.type === 'ui.theme-set') {
          const oldValue = state.preference;
          state.preference = request.mutation.value;
          for (const listener of listeners) {
            listener({
              uiThemePreference: {
                newValue: request.mutation.value,
                oldValue,
              },
            }, 'local');
          }
        }
        return {
          correlationId: request.correlationId,
          ok: true,
          schemaVersion: request.schemaVersion,
          source: request.source,
        };
      }),
    },
    storage: {
      local: {
        get: vi.fn(async () => {
          if (state.readError) throw state.readError;
          return state.preference === undefined
            ? {}
            : { uiThemePreference: state.preference };
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          if ('uiThemePreference' in items) {
            state.preference = items.uiThemePreference;
          }
        }),
      },
      onChanged: {
        addListener: vi.fn((listener: StorageListener) => listeners.add(listener)),
        removeListener: vi.fn((listener: StorageListener) => listeners.delete(listener)),
      },
    },
  };

  return { browser, listeners, state };
});

vi.mock('wxt/browser', () => ({
  browser: mocks.browser,
}));

import {
  applyThemeToDocument,
  disposeThemeRuntime,
  getThemeSnapshot,
  initializeTheme,
  resolveUiTheme,
  setThemePreference,
} from '../src/ui/theme';
import { Theme3WaySwitch } from '../src/ui/components/Theme3WaySwitch';
import { initializeLocale } from '../src/ui/i18n';
import {
  isUiThemePreference,
  UI_THEME_PREFERENCE_STORAGE_KEY,
} from '../src/core/storage/ui-theme-preference-schema';
import {
  readUiThemePreference,
  setUiThemePreference,
} from '../src/core/storage/ui-theme-preference';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';

describe('UI Theme Service & 3-way Switch', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot> | undefined;

  beforeEach(async () => {
    disposeThemeRuntime();
    mocks.state.preference = undefined;
    mocks.state.readError = undefined;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await initializeLocale();
  });

  afterEach(() => {
    if (root) {
      act(() => {
        root?.unmount();
      });
      root = undefined;
    }
    container.remove();
    disposeThemeRuntime();
  });

  describe('Theme schema and resolver', () => {
    it('validates theme preferences correctly', () => {
      expect(isUiThemePreference('system')).toBe(true);
      expect(isUiThemePreference('light')).toBe(true);
      expect(isUiThemePreference('dark')).toBe(true);
      expect(isUiThemePreference('auto')).toBe(false);
      expect(isUiThemePreference('')).toBe(false);
      expect(isUiThemePreference(null)).toBe(false);
    });

    it('resolves explicit preferences regardless of system setting', () => {
      expect(resolveUiTheme('dark', false)).toBe('dark');
      expect(resolveUiTheme('dark', true)).toBe('dark');
      expect(resolveUiTheme('light', false)).toBe('light');
      expect(resolveUiTheme('light', true)).toBe('light');
    });

    it('resolves system preference according to system dark mode flag', () => {
      expect(resolveUiTheme('system', false)).toBe('light');
      expect(resolveUiTheme('system', true)).toBe('dark');
    });
  });

  describe('Storage adapter', () => {
    it('defaults to system preference when storage is uninitialized', async () => {
      const result = await readUiThemePreference();
      expect(result.preference).toBe('system');
      expect(result.error).toBeUndefined();
    });

    it('reads stored preference from storage', async () => {
      mocks.state.preference = 'dark';
      const result = await readUiThemePreference();
      expect(result.preference).toBe('dark');
    });

    it('recovers gracefully from invalid stored value', async () => {
      mocks.state.preference = 'invalid_theme';
      const result = await readUiThemePreference();
      expect(result.preference).toBe('system');
      expect(result.error).toContain('invalid');
    });

    it('rejects invalid preference in setUiThemePreference', async () => {
      await expect(setUiThemePreference('invalid' as never)).rejects.toThrow(TypeError);
    });
  });

  describe('Background mutation execution', () => {
    it('handles ui.theme-set mutation cleanly', async () => {
      const executor = new FeatureStorageMutationExecutor(mocks.browser.storage.local as never);
      const outcome = await executor.execute({
        type: 'ui.theme-set',
        value: 'dark',
      });
      expect(outcome).toBeDefined();
      expect(mocks.state.preference).toBe('dark');
    });

    it('rejects invalid value in mutation', async () => {
      const executor = new FeatureStorageMutationExecutor(mocks.browser.storage.local as never);
      await expect(
        executor.execute({
          type: 'ui.theme-set',
          value: 'bogus' as never,
        }),
      ).rejects.toThrow('Theme preference is invalid.');
    });
  });

  describe('Document theme synchronization', () => {
    it('applies theme attributes to document element', () => {
      const doc = document.implementation.createHTMLDocument('test');
      applyThemeToDocument(doc, 'dark', 'dark');

      expect(doc.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(doc.documentElement.getAttribute('data-nsp-theme-preference')).toBe('dark');
    });

    it('updates document attributes on initializeTheme', async () => {
      mocks.state.preference = 'light';
      document.documentElement.setAttribute('data-nsp-extension-surface', 'options');

      await initializeTheme({ document, surface: 'options' });

      expect(document.documentElement.getAttribute('data-theme')).toBe('light');
      expect(document.documentElement.getAttribute('data-nsp-theme-preference')).toBe('light');
    });

    it('updates document when preference changes via storage', async () => {
      document.documentElement.setAttribute('data-nsp-extension-surface', 'popup');
      await initializeTheme({ document, surface: 'popup' });

      expect(document.documentElement.getAttribute('data-theme')).toBe('light');

      await act(async () => {
        await setThemePreference('dark');
      });

      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.getAttribute('data-nsp-theme-preference')).toBe('dark');
      expect(getThemeSnapshot().preference).toBe('dark');
    });
  });

  describe('Theme3WaySwitch Component', () => {
    it('renders 3 options in compact mode with correct active state', async () => {
      await initializeTheme();

      await act(async () => {
        root?.render(<Theme3WaySwitch variant="compact" />);
      });

      const switchGroup = container.querySelector('[data-testid="theme-switch"]');
      expect(switchGroup).not.toBeNull();

      const systemBtn = container.querySelector('[data-testid="theme-switch-system"]');
      const lightBtn = container.querySelector('[data-testid="theme-switch-light"]');
      const darkBtn = container.querySelector('[data-testid="theme-switch-dark"]');

      expect(systemBtn).not.toBeNull();
      expect(lightBtn).not.toBeNull();
      expect(darkBtn).not.toBeNull();

      // System should be default active
      expect(systemBtn?.getAttribute('aria-checked')).toBe('true');
      expect(systemBtn?.classList.contains('is-active')).toBe(true);
      expect(lightBtn?.getAttribute('aria-checked')).toBe('false');
      expect(darkBtn?.getAttribute('aria-checked')).toBe('false');
    });

    it('renders labels in full mode', async () => {
      await initializeTheme();

      await act(async () => {
        root?.render(<Theme3WaySwitch variant="full" />);
      });

      const fullContainer = container.querySelector('.nsp-theme-switch-container.is-full');
      expect(fullContainer).not.toBeNull();

      const systemBtn = container.querySelector('[data-testid="theme-switch-system"]');
      expect(systemBtn?.textContent).toContain('System');
    });

    it('switches preference on button click', async () => {
      await initializeTheme();

      await act(async () => {
        root?.render(<Theme3WaySwitch variant="compact" />);
      });

      const darkBtn = container.querySelector('[data-testid="theme-switch-dark"]') as HTMLButtonElement;

      await act(async () => {
        darkBtn.click();
      });

      expect(darkBtn.getAttribute('aria-checked')).toBe('true');
      expect(darkBtn.classList.contains('is-active')).toBe(true);
      expect(getThemeSnapshot().preference).toBe('dark');
    });

    it('supports arrow key keyboard navigation', async () => {
      await initializeTheme();

      await act(async () => {
        root?.render(<Theme3WaySwitch variant="compact" />);
      });

      const switchGroup = container.querySelector('[data-testid="theme-switch"]') as HTMLDivElement;

      // Start at 'system' (index 0). Press ArrowRight -> moves to 'light' (index 1)
      await act(async () => {
        switchGroup.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });

      expect(getThemeSnapshot().preference).toBe('light');

      // Press ArrowRight again -> moves to 'dark' (index 2)
      await act(async () => {
        switchGroup.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      });

      expect(getThemeSnapshot().preference).toBe('dark');

      // Press ArrowLeft -> moves back to 'light' (index 1)
      await act(async () => {
        switchGroup.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      });

      expect(getThemeSnapshot().preference).toBe('light');
    });
  });
});
