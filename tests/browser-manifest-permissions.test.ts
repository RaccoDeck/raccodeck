import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import { browserContextMenuManifest } from '../src/modules/browser-context-menu/module.manifest';
import { tabGroupingManifest } from '../src/modules/tab-grouping/module.manifest';
import {
  applyBrowserPanelManifestContract,
  getBrowserManifestPermissions,
  getBrowserSpecificManifestSettings,
} from '../wxt.config';

const forbiddenBroadPermissions = ['activeTab', 'tabs'] as const;

describe('browser manifest permission matrix', () => {
  it('keeps the Chrome install-time surface minimal and feature permissions optional', () => {
    expect(getBrowserManifestPermissions('chrome')).toEqual({
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: ['storage', 'alarms', 'sidePanel', 'scripting', 'userScripts'],
    });
  });

  it('keeps Firefox free of Chromium-only and broad tab permissions', () => {
    expect(getBrowserManifestPermissions('firefox')).toEqual({
      optional_permissions: [],
      permissions: ['storage', 'alarms', 'contextMenus'],
    });
  });

  it('fails closed for an unsupported browser target', () => {
    expect(() => getBrowserManifestPermissions('safari')).toThrow(
      'Unsupported browser manifest target: safari',
    );
  });

  it('emits Firefox release metadata without leaking it into Chrome', () => {
    expect(getBrowserSpecificManifestSettings('chrome')).toEqual({});
    expect(getBrowserSpecificManifestSettings('firefox')).toEqual({
      browser_specific_settings: {
        gecko: {
          data_collection_permissions: {
            required: ['none'],
          },
          strict_min_version: '115.0',
        },
      },
    });
    expect(() => getBrowserSpecificManifestSettings('safari')).toThrow(
      'Unsupported browser manifest target: safari',
    );
  });

  it('normalizes the exact browser-specific panel manifest contract', () => {
    const chromeManifest = {
      sidebar_action: { default_panel: 'wrong.html' },
      side_panel: { default_path: 'wrong.html' },
    };
    applyBrowserPanelManifestContract('chrome', chromeManifest);
    expect(chromeManifest).toEqual({
      side_panel: { default_path: 'sidepanel.html' },
    });

    const firefoxManifest = {
      side_panel: { default_path: 'wrong.html' },
      sidebar_action: { default_title: 'NetSuite PowerToys Side Panel' },
    };
    applyBrowserPanelManifestContract('firefox', firefoxManifest);
    expect(firefoxManifest).toEqual({
      sidebar_action: {
        default_panel: 'sidepanel.html',
        default_title: 'NetSuite PowerToys Side Panel',
        open_at_install: false,
      },
    });

    expect(() => applyBrowserPanelManifestContract('safari', {})).toThrow(
      'Unsupported browser manifest target: safari',
    );
  });

  it('never declares activeTab or tabs in the required or optional matrices', () => {
    for (const browser of ['chrome', 'firefox']) {
      const manifest = getBrowserManifestPermissions(browser);
      const declaredPermissions = [
        ...manifest.permissions,
        ...manifest.optional_permissions,
      ];

      for (const permission of forbiddenBroadPermissions) {
        expect(declaredPermissions, `${browser}:${permission}`).not.toContain(permission);
      }
    }
  });

  it('declares feature-scoped browser capabilities as optional module permissions', () => {
    expect(browserContextMenuManifest.requiredPermissions).toBeUndefined();
    expect(browserContextMenuManifest.optionalPermissions).toEqual(['contextMenus']);

    expect(tabGroupingManifest.requiredPermissions).toBeUndefined();
    expect(tabGroupingManifest.optionalPermissions).toEqual(['tabGroups']);
    expect(tabGroupingManifest.browserSupport).toMatchObject({
      chromium: true,
      firefox: false,
    });
    expect(browserContextMenuManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(tabGroupingManifest.uiSupport).toEqual(browserContextMenuManifest.uiSupport);
    expect(browserContextMenuManifest.requiredUiCapabilities).toEqual([]);
    expect(tabGroupingManifest.requiredUiCapabilities).toEqual([]);
  });

  it('keeps every registered module permission covered by each supported browser matrix', () => {
    const chrome = getBrowserManifestPermissions('chrome');
    const firefox = getBrowserManifestPermissions('firefox');
    const chromeRequired = new Set(chrome.permissions);
    const chromeOptional = new Set(chrome.optional_permissions);
    const firefoxRequired = new Set(firefox.permissions);
    const firefoxOptional = new Set(firefox.optional_permissions);

    for (const feature of featureRegistry) {
      for (const permission of feature.requiredPermissions ?? []) {
        if (feature.browserSupport.chromium) {
          expect(chromeRequired.has(permission), `${feature.id}:chrome:${permission}`).toBe(true);
        }
        if (feature.browserSupport.firefox) {
          expect(firefoxRequired.has(permission), `${feature.id}:firefox:${permission}`).toBe(true);
        }
      }

      for (const permission of feature.optionalPermissions ?? []) {
        if (feature.browserSupport.chromium) {
          expect(chromeOptional.has(permission), `${feature.id}:chrome:${permission}`).toBe(true);
        }
        if (feature.browserSupport.firefox) {
          expect(
            firefoxOptional.has(permission) || firefoxRequired.has(permission),
            feature.id + ':firefox:' + permission,
          ).toBe(true);
        }
      }
    }
  });
});
