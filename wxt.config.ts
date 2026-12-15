import { defineConfig } from 'wxt';
import { resolve } from 'node:path';
import { applyHtmlLocaleCatalogueChunks, createHelpLocaleCataloguePlugin } from './modules/esm-content-runtime';
import { createFsmPortablePlugin } from './tools/fsm-portable-plugin.mjs';
import { createPageReaderFunctionRawPlugins, createPageReadRawPlugin, createPageWriteRawPlugin } from './tools/page-write-raw-plugin.mjs';
import {
  getNetSuiteMatchPatterns,
  resolveNetSuiteBuildProfile,
} from './src/core/netsuite/host-profiles';

export interface BrowserManifestPermissions {
  optional_permissions: string[];
  permissions: string[];
}

export interface BrowserSpecificManifestSettings {
  browser_specific_settings?: {
    gecko: {
      data_collection_permissions: {
        required: ['none'];
      };
      strict_min_version: '115.0';
    };
  };
}

export interface BrowserPanelManifest {
  side_panel?: Record<string, unknown>;
  sidebar_action?: Record<string, unknown>;
}

const SIDE_PANEL_PATH = 'sidepanel.html';

export function applyBrowserPanelManifestContract(
  browser: string,
  manifest: BrowserPanelManifest,
): void {
  if (browser === 'chrome') {
    manifest.side_panel = {
      ...(manifest.side_panel ?? {}),
      default_path: SIDE_PANEL_PATH,
    };
    delete manifest.sidebar_action;
    return;
  }
  if (browser === 'firefox') {
    manifest.sidebar_action = {
      ...(manifest.sidebar_action ?? {}),
      default_panel: SIDE_PANEL_PATH,
      open_at_install: false,
    };
    delete manifest.side_panel;
    return;
  }

  throw new Error('Unsupported browser manifest target: ' + browser);
}

export function getBrowserSpecificManifestSettings(
  browser: string,
): BrowserSpecificManifestSettings {
  if (browser === 'chrome') return {};
  if (browser === 'firefox') {
    return {
      browser_specific_settings: {
        gecko: {
          data_collection_permissions: {
            required: ['none'],
          },
          strict_min_version: '115.0',
        },
      },
    };
  }

  throw new Error(`Unsupported browser manifest target: ${browser}`);
}

export function getBrowserManifestPermissions(
  browser: string,
): BrowserManifestPermissions {
  if (browser === 'chrome') {
    return {
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'alarms', 'sidePanel', 'scripting', 'userScripts'],
    };
  }
  if (browser === 'firefox') {
    return {
      optional_permissions: [],
      // Firefox classifies contextMenus as install-time-only. The feature
      // remains disabled by default and is still controlled by its toggle.
      permissions: ['storage', 'alarms', 'contextMenus'],
    };
  }

  throw new Error(`Unsupported browser manifest target: ${browser}`);
}

export default defineConfig({
  // WXT discovers the local modules directory; listing its TypeScript entry as
  // an npm module bypasses that loader and breaks Node's module resolution.
  modules: ['@wxt-dev/module-react'],
  hooks: {
    ready: (wxt) => {
      // WXT library builds otherwise use the host-profile mode as NODE_ENV.
      // Normalize after WXT's merge, including the config captured by our ESM
      // runtime. Host matching and all serve-mode behavior stay intact.
      wxt.hooks.hook('vite:build:extendConfig', (entrypoints, config) => {
        if (wxt.config.command !== 'build') return;
        config.define ??= {};
        config.define['process.env.NODE_ENV'] = JSON.stringify('production');
        // Vite also derives jsxDev from the custom mode. Production React does
        // not export jsxDEV, so the transform and runtime must agree.
        if (config.esbuild !== false) config.esbuild = { ...config.esbuild, jsxDev: false };
        // Production JSON consumers use default imports. Vite 7 otherwise emits
        // a named export for every locale key plus the default object's entries.
        // Keep its automatic large-JSON representation and apply this after WXT's
        // merge so the captured secondary ESM runtime receives the same contract.
        config.json = { ...config.json, namedExports: false, stringify: 'auto' };
        if (entrypoints.length === 1 && entrypoints[0].name === 'help') {
          // The standalone help reader does not need the business UI catalogues.
          config.plugins ??= [];
          config.plugins.push(createHelpLocaleCataloguePlugin(resolve(wxt.config.entrypointsDir, '..')));
        }
        if (entrypoints.length && entrypoints.every(entry => entry.inputPath.toLowerCase().endsWith('.html'))) {
          applyHtmlLocaleCatalogueChunks(config, resolve(wxt.config.entrypointsDir, '..'));
        }
      });
    },
    'build:manifestGenerated': (wxt, manifest) => {
      applyBrowserPanelManifestContract(
        wxt.config.browser,
        manifest as unknown as BrowserPanelManifest,
      );
    },
  },
  vite: ({ mode }) => ({
    plugins: [createFsmPortablePlugin(), createPageWriteRawPlugin(), createPageReadRawPlugin(), ...createPageReaderFunctionRawPlugins()],
    build: {
      modulePreload: false,
    },
    define: {
      __NSP_NETSUITE_BUILD_PROFILE__: JSON.stringify(
        resolveNetSuiteBuildProfile(mode),
      ),
    },
  }),
  manifest: ({ browser, mode }) => {
    const matchPatterns = getNetSuiteMatchPatterns(
      resolveNetSuiteBuildProfile(mode),
    );
    const browserPermissions = getBrowserManifestPermissions(browser);
    const browserSpecificSettings = getBrowserSpecificManifestSettings(browser);

    return {
      name: '__MSG_appName__',
      short_name: 'RaccoDeck',
      description: '__MSG_appDescription__',
      default_locale: 'en',
      minimum_chrome_version: browser === 'chrome' ? '135' : undefined,
      ...browserPermissions,
      ...browserSpecificSettings,
      host_permissions: [...matchPatterns],
      action: {
        default_title: '__MSG_appName__',
        default_popup: 'entrypoints/popup/index.html',
      },
    };
  },
});
