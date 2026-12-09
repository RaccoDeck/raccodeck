// @vitest-environment happy-dom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveColorTheme } from '../src/modules/color-theme/theme-registry';
import {
  exportColorThemes,
  getColorThemeLibrary,
  importColorThemes,
  saveCustomColorTheme,
} from '../src/modules/color-theme/theme-storage';
import { getColorThemeStyleText } from '../src/modules/color-theme/module.entry';
import { getEarlyColorThemeStyleText } from '../src/modules/color-theme/early-theme';
import { OptionsApp } from '../src/ui/components/OptionsApp';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { FEATURE_TOGGLE_MIGRATION_VERSION } from '../src/core/storage/feature-storage-keys';

const storageState = vi.hoisted(() => ({
  featureSettings: {} as Record<string, Record<string, unknown>>,
  featureToggles: {} as Record<string, boolean>,
  colorThemeLibrary: { customThemes: [] as unknown[] },
  featureSettingsVersions: {} as Record<string, number>,
  featureToggleMigrationVersion: 0,
}));

const browserMock = vi.hoisted(() => ({
  i18n: {
    getMessage: vi.fn((key: string) => {
      const messages: Record<string, string> = {
        settingColorThemePaletteLabel: 'Theme palette',
        settingColorThemePaletteGraphiteLabel: 'Graphite',
        settingColorThemePaletteGraphiteLightLabel: 'Graphite Light',
        settingColorThemePaletteRedwoodGraphiteLabel: 'Redwood Graphite',
        settingColorThemePaletteRedwoodGraphiteLightLabel: 'Redwood Graphite Light',
        settingColorThemePaletteSlateMistLabel: 'Slate Mist',
        settingColorThemePaletteSlateMistLightLabel: 'Slate Mist Light',
        settingColorThemePaletteAmberConsoleLabel: 'Amber Console',
        settingColorThemePaletteAmberConsoleLightLabel: 'Amber Console Light',
        settingColorThemePaletteWarmLabel: 'Warm',
        settingColorThemePaletteWarmLightLabel: 'Warm Light',
        settingColorThemePaletteHighContrastLabel: 'High contrast',
        settingColorThemePaletteHighContrastLightLabel: 'High contrast Light',
      };
      return messages[key] ?? '';
    }),
  },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
    openOptionsPage: vi.fn(async () => undefined),
  },
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        const values: Record<string, unknown> = { ...storageState };
        const requested = keys === undefined ? Object.keys(values) : typeof keys === 'string' ? [keys] : keys;
        return structuredClone(Object.fromEntries(requested.filter((key) => key in values).map((key) => [key, values[key]])));
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        if ('colorThemeLibrary' in value) {
          storageState.colorThemeLibrary = value.colorThemeLibrary as typeof storageState.colorThemeLibrary;
        }
        if ('featureSettings' in value) {
          storageState.featureSettings = value.featureSettings as typeof storageState.featureSettings;
        }
        if ('featureToggles' in value) {
          storageState.featureToggles = value.featureToggles as typeof storageState.featureToggles;
        }
        if ('featureSettingsVersions' in value) {
          storageState.featureSettingsVersions = value.featureSettingsVersions as typeof storageState.featureSettingsVersions;
        }
        if (typeof value.featureToggleMigrationVersion === 'number') {
          storageState.featureToggleMigrationVersion = value.featureToggleMigrationVersion;
        }
      }),
    },
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    create: vi.fn(async () => ({ id: 11 })),
    query: vi.fn(async () => []),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

const mountedRoots = new Set<Root>();
const initialActEnvironment = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
beforeAll(() => Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true, writable: true }));
afterAll(() => {
  if (initialActEnvironment) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', initialActEnvironment);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
});

async function render(element: React.ReactElement): Promise<{ container: HTMLDivElement; root: Root }> {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  mountedRoots.add(root);
  const unmount = root.unmount.bind(root);
  root.unmount = () => { try { unmount(); } finally { mountedRoots.delete(root); } };
  await act(async () => {
    root.render(element);
    await flush();
  });
  return { container, root };
}

function getByTestId(container: ParentNode, testId: string): HTMLElement {
  const element = container.querySelector(`[data-testid="${testId}"]`);
  if (!(element instanceof HTMLElement)) throw new Error(`Missing test id: ${testId}`);
  return element;
}

let uninstallCollectionStorageExecutor: (() => void) | undefined;
let uninstallFeatureStorageExecutor: (() => void) | undefined;

describe('Color Theme Studio', () => {
  beforeEach(() => {
    storageState.featureSettings = {};
    storageState.featureToggles = {};
    storageState.colorThemeLibrary = { customThemes: [] };
    storageState.featureSettingsVersions = {};
    storageState.featureToggleMigrationVersion = 0;
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    const executor = new CollectionStorageMutationExecutor(browserMock.storage.local);
    uninstallCollectionStorageExecutor =
      installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
    const featureExecutor = new FeatureStorageMutationExecutor(browserMock.storage.local);
    uninstallFeatureStorageExecutor = installLocalFeatureStorageMutationExecutor((mutation) => featureExecutor.execute(mutation));
    window.history.replaceState(null, '', '/options.html#modules');
  });

  afterEach(async () => {
    try {
      await act(async () => { for (const root of [...mountedRoots]) root.unmount(); });
    } finally {
      uninstallCollectionStorageExecutor?.();
      uninstallCollectionStorageExecutor = undefined;
      uninstallFeatureStorageExecutor?.();
      uninstallFeatureStorageExecutor = undefined;
      document.body.innerHTML = '';
    }
  });

  it('resolves built-in and custom themes with graphite fallback', () => {
    const fallback = resolveColorTheme('missing', []);
    expect(fallback.id).toBe('graphite');
    expect(resolveColorTheme('graphiteLight', []).scheme).toBe('light');

    const custom = resolveColorTheme('custom-blue', [
      {
        baseThemeId: 'graphiteLight',
        createdAt: '2026-05-20T00:00:00.000Z',
        id: 'custom-blue',
        name: 'Custom Blue',
        tokens: { bg: '#010203', link: '#aabbcc' },
        updatedAt: '2026-05-20T00:00:00.000Z',
      },
    ]);

    expect(custom.builtIn).toBe(false);
    expect(custom.scheme).toBe('light');
    expect(custom.tokens.bg).toBe('#010203');
    expect(custom.tokens.link).toBe('#aabbcc');
    expect(custom.tokens.surface).toBe('#ffffff');
  });

  it('imports, saves, exports, and sanitizes custom theme tokens', async () => {
    await importColorThemes(
      JSON.stringify({
        customThemes: [
          {
            id: 'custom-imported',
            name: 'Imported',
            tokens: { bg: '#112233', text: '#ddeeff', invalid: 'red' },
          },
        ],
      }),
    );
    let library = await getColorThemeLibrary();
    expect(library.customThemes).toHaveLength(1);
    expect(library.customThemes[0].tokens).toEqual({ bg: '#112233', text: '#ddeeff' });

    await saveCustomColorTheme({
      baseThemeId: 'redwoodGraphite',
      createdAt: '2026-05-20T00:00:00.000Z',
      id: 'custom-saved',
      name: 'Saved',
      tokens: { surface: '#223344' },
      updatedAt: '2026-05-20T00:00:00.000Z',
    });
    library = await getColorThemeLibrary();
    expect(library.customThemes.map((theme) => theme.id)).toContain('custom-saved');
    expect(await exportColorThemes(['custom-saved'])).toContain('"custom-saved"');
  });

  it('propagates a post-mutation read failure without presenting an empty library', async () => {
    browserMock.storage.local.get
      .mockImplementationOnce(async () => ({
        colorThemeLibrary: storageState.colorThemeLibrary,
      }))
      .mockRejectedValueOnce(new Error('post-mutation read failed'));

    await expect(
      importColorThemes(JSON.stringify({
        customThemes: [{
          id: 'custom-stored-before-read-failure',
          name: 'Stored before read failure',
          tokens: { bg: '#112233' },
        }],
      })),
    ).rejects.toThrow('post-mutation read failed');

    expect(storageState.colorThemeLibrary.customThemes).toHaveLength(1);
    expect(storageState.colorThemeLibrary.customThemes[0]).toMatchObject({
      id: 'custom-stored-before-read-failure',
    });
  });

  it('generates early and full CSS from the same custom tokens without global filters', () => {
    const customThemes = [
      {
        baseThemeId: 'graphite',
        createdAt: '2026-05-20T00:00:00.000Z',
        id: 'custom-css',
        name: 'Custom CSS',
        tokens: { bg: '#010203', surface: '#111213' },
        updatedAt: '2026-05-20T00:00:00.000Z',
      },
    ];
    const resolved = resolveColorTheme('custom-css', customThemes);
    const full = getColorThemeStyleText(resolved);
    const early = getEarlyColorThemeStyleText(resolved);

    expect(full).toContain('--nsp-theme-bg: #010203');
    expect(full).toContain('html.nsp-color-theme-active[data-nsp-color-theme]');
    expect(full).toContain('--nsp-theme-panel-bg: var(--nsp-theme-surface)');
    expect(full).toContain('--nsp-theme-surface-2: #1d2228');
    expect(full).toContain('--nsp-theme-surface2: #1d2228');
    expect(early).toContain('--nsp-theme-bg: #010203');
    expect(early).toContain('html.nsp-color-theme-early[data-nsp-color-theme]');
    expect(early).toContain('--nsp-theme-surface-2: #1d2228');
    expect(early).toContain('html.nsp-color-theme-early .uir-button .pgBntG .bntBgB input[type="button"]');
    expect(early).toContain('html.nsp-color-theme-early .uir-print-button-icon');
    expect(early).toContain('html.nsp-color-theme-early .uir-machine-table-container .listtable tr:nth-child(even) > td.listtext');
    expect(full).not.toMatch(/html\s*\{[^}]*filter/i);
    expect(early).not.toMatch(/img\s*,|,\s*img|canvas\s*,|,\s*canvas|video\s*,|,\s*video|svg\s*,|,\s*svg/i);
  });

  it('does not retain duplicate background-color declarations after an identical background shorthand', () => {
    const full = getColorThemeStyleText('graphite');

    expect(full).not.toMatch(
      /background:\s*([^;]+) !important;\s*background-color:\s*\1 !important;/,
    );
  });

  it('keeps Classic record text, buttons, and list banding readable in dark palettes', () => {
    const full = getColorThemeStyleText('graphite');

    expect(full).toContain('html.nsp-color-theme-active #main_form span[id$="_val"]');
    expect(full).toContain('html.nsp-color-theme-active #main_form .text');
    expect(full).toContain('html.nsp-color-theme-active .fgroup_title');
    expect(full).toContain('html.nsp-color-theme-active .uir-summarybox-title');
    expect(full).toContain('html.nsp-color-theme-active #main_form .fgroup_title');
    expect(full).toContain('html.nsp-color-theme-active #main_form tr.uir-field-group-row > td');
    expect(full).toContain('html.nsp-color-theme-active .uir-summarybox-wrapper');
    expect(full).toContain('box-shadow: none !important');
    expect(full).toContain('html.nsp-color-theme-active input[value="Edit"]');
    expect(full).toContain('html.nsp-color-theme-active .uir-button .pgBntB .bntBgB input[value="Edit"]');
    expect(full).toContain('html.nsp-color-theme-active button.uir-button[data-button-type="primary"]');
    expect(full).toContain('font-weight: 750 !important');
    expect(full).toContain('html.nsp-color-theme-active .uir-form-header .page-title-menu');
    expect(full).toContain('html.nsp-color-theme-active .page-title-menu ul.ns-menu > li.ns-menuitem');
    expect(full).toContain('html.nsp-color-theme-active .bgsubtabbar');
    expect(full).toContain('html.nsp-color-theme-active .uir-select-input-container');
    expect(full).toContain('html.nsp-color-theme-active .listtexthl');
    expect(full).toContain('html.nsp-color-theme-active .uir-machine-table-container .listtable .uir-list-row-tr > td');
    expect(full).toContain('html.nsp-color-theme-active .uir-machine-table-container .listtable td.listtexthl');
    expect(full).toContain('html.nsp-color-theme-active .uir-button .pgBntG .bntBgB input[type="button"]');
    expect(full).toContain('background-image: none !important');
    expect(full).toContain('html.nsp-color-theme-active .uir-print-button-icon');
    expect(full).toContain('filter: brightness(0) invert(86%) !important');
    expect(full).toContain('border-bottom-color: var(--nsp-theme-border) !important');
    expect(full).toContain('html.nsp-color-theme-active .uir-machine-table-container .listtable tr:nth-child(even) > td.listtext');
    expect(full).toContain('html.nsp-color-theme-active .uir-machine-table-container .listtable tr:nth-child(even) > td.listtexthl');
  });

  it('renders Theme Studio and saves a duplicated custom theme from Options', async () => {
    const { container, root } = await render(React.createElement(OptionsApp));
    const row = getByTestId(container, 'options-feature-color-theme') as HTMLDetailsElement;
    row.open = true;

    expect(getByTestId(container, 'color-theme-studio').textContent).toContain('Theme Studio');
    expect(Array.from(container.querySelectorAll('optgroup')).map((group) => group.label)).toEqual(
      expect.arrayContaining(['Dark themes', 'Light themes']),
    );
    const duplicate = Array.from(container.querySelectorAll<HTMLButtonElement>('.nsp-theme-actions button')).find((button) =>
      button.textContent?.includes('Duplicate theme'),
    )!;

    await act(async () => {
      duplicate.click();
      await flush();
      await flush();
    });

    expect(storageState.colorThemeLibrary.customThemes).toHaveLength(1);
    expect(getByTestId(container, 'color-theme-studio-status').textContent).toContain('Created');
    expect(storageState.featureToggleMigrationVersion).toBe(FEATURE_TOGGLE_MIGRATION_VERSION);

    await act(async () => root.unmount());
  }, 30000);
});
