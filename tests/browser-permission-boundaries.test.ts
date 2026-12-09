import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { featureRegistry } from '../src/core/feature-registry';
import { createFeatureActivationPolicy } from '../src/core/feature-activation-policy';

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

describe('optional browser permission boundaries', () => {
  it('keeps request, contains, and removal calls behind the central broker', () => {
    const brokerPath = join('src', 'core', 'permissions', 'browser-permission-broker.ts');
    const directCallPattern = /\bpermissions(?:\?\.|\.)(?:contains|remove|request)\s*\(/;

    for (const file of sourceFiles('src')) {
      if (file === brokerPath) continue;
      const sourceWithoutComments = readFileSync(file, 'utf8')
        .replace(/[/][*][\s\S]*?[*][/]/g, '')
        .replace(/[/][/].*$/gm, '');
      expect(sourceWithoutComments, file).not.toMatch(directCallPattern);
    }
  });

  it('keeps exact managed permissions on opt-in background owners with their actual risks', () => {
    const optionalOwners = featureRegistry.filter(
      (feature) => (feature.optionalPermissions?.length ?? 0) > 0,
    );

    expect(optionalOwners.map(({ id, optionalPermissions, riskLevel, runtime, defaultEnabled }) => ({
      id, optionalPermissions, riskLevel, runtime, defaultEnabled,
    })).sort((left, right) => left.id.localeCompare(right.id))).toEqual([
      {
        id: 'browser-context-menu',
        optionalPermissions: ['contextMenus'],
        riskLevel: 'read',
        runtime: 'background',
        defaultEnabled: false,
      },
      {
        id: 'tab-grouping',
        optionalPermissions: ['tabGroups'],
        riskLevel: 'session',
        runtime: 'background',
        defaultEnabled: false,
      },
    ]);
  });

  it('plans optional grants independently from risk consent for actual owner transitions', () => {
    const policy = createFeatureActivationPolicy(featureRegistry);
    const contextMenu = policy.plan({}, {
      mode: 'merge', enableFeatureIds: ['browser-context-menu'],
    });
    expect(contextMenu.enableFeatureIds).toEqual(['browser-context-menu']);
    expect(contextMenu.enableOptionalPermissions).toEqual(['contextMenus']);
    expect(contextMenu.pendingConsentFeatureIds).toEqual([]);

    const tabGrouping = policy.plan({}, {
      mode: 'merge', enableFeatureIds: ['tab-grouping'],
    });
    expect(tabGrouping.enableFeatureIds).toEqual(['tab-grouping']);
    expect(tabGrouping.enableOptionalPermissions).toEqual(['tabGroups']);
    expect(tabGrouping.pendingConsentFeatureIds).toEqual(['tab-grouping']);

    const enabledOwners = { 'browser-context-menu': true, 'tab-grouping': true };
    const unchanged = policy.plan(enabledOwners, {
      mode: 'merge', enableFeatureIds: Object.keys(enabledOwners),
    });
    expect(unchanged.enableFeatureIds).toEqual([]);
    expect(unchanged.enableOptionalPermissions).toEqual([]);
    expect(unchanged.pendingConsentFeatureIds).toEqual([]);
    // Saved activation avoids a new prompt but still requires both capabilities.
    expect([...unchanged.enabledOptionalPermissions].sort()).toEqual(['contextMenus', 'tabGroups']);

    const disabled = policy.plan(enabledOwners, {
      mode: 'merge', disableFeatureIds: ['tab-grouping'],
    });
    expect(disabled.disableFeatureIds).toEqual(['tab-grouping']);
    expect(disabled.enabledFeatureIds).toEqual(['browser-context-menu']);
    expect(disabled.pendingConsentFeatureIds).toEqual([]);
    expect(disabled.enableOptionalPermissions).toEqual([]);
    expect(disabled.enabledOptionalPermissions).toEqual(['contextMenus']);
  });

  it('uses gesture-preserving activation only on extension-owned UI surfaces', () => {
    const optionsSource = readFileSync(
      join('src', 'ui', 'components', 'OptionsApp.tsx'),
      'utf8',
    );
    const popupSource = readFileSync(
      join('src', 'ui', 'components', 'PopupApp.tsx'),
      'utf8',
    );
    const preferencesSource = readFileSync(
      join('src', 'modules', 'netsuite-preferences-tab', 'module.entry.ts'),
      'utf8',
    );

    expect(optionsSource).toContain('applyFeatureToggleUpdatesFromUserGesture');
    expect(optionsSource).toContain('setFeatureEnabledFromUserGesture');
    expect(popupSource).toContain('setFeatureEnabledFromUserGesture');
    expect(preferencesSource).toContain('Open full Options to grant it.');
    expect(preferencesSource).not.toContain('FromUserGesture');
  });

  it('keeps scripting.executeScript behind the packaged content reinjection helper', () => {
    const reinjectionPath = join(
      'src',
      'core',
      'browser',
      'content-script-reinjection.ts',
    );
    const scriptingExecutePattern = /\bscripting(?:Api)?(?:\?\.|\.)executeScript\b/;

    for (const file of sourceFiles('src')) {
      const sourceWithoutComments = readFileSync(file, 'utf8')
        .replace(/[/][*][\s\S]*?[*][/]/g, '')
        .replace(/[/][/].*$/gm, '');
      if (
        file === reinjectionPath
        || file === join('src', 'core', 'page-bridge', 'page-read-background.ts')
        || file === join('src', 'core', 'page-bridge', 'page-write-background.ts')
      ) {
        expect(sourceWithoutComments, file).toMatch(scriptingExecutePattern);
      } else {
        expect(sourceWithoutComments, file).not.toMatch(scriptingExecutePattern);
      }
    }
  });

  it('runs content reinjection only from the install/update event boundary', () => {
    const source = readFileSync(join('entrypoints', 'background.ts'), 'utf8');
    const installedStart = source.indexOf('browser.runtime.onInstalled.addListener');
    const installedEnd = source.indexOf('browser.runtime.onMessage.addListener');
    const reinjectionCall = source.indexOf(
      'reinjectContentScriptIntoOpenNetSuiteTabs()',
    );

    expect(installedStart).toBeGreaterThan(-1);
    expect(installedEnd).toBeGreaterThan(installedStart);
    expect(reinjectionCall).toBeGreaterThan(installedStart);
    expect(reinjectionCall).toBeLessThan(installedEnd);
    expect(source.match(/reinjectContentScriptIntoOpenNetSuiteTabs\s*\(\s*\)/g))
      .toHaveLength(1);
    expect(source.slice(installedStart, installedEnd)).toMatch(
      /details\.reason === 'install'\s*\|\| details\.reason === 'update'/,
    );
  });

  it('reconciles removals without auto-reactivating on permission additions', () => {
    const source = readFileSync(join('entrypoints', 'background.ts'), 'utf8');

    expect(source).toContain('onRemoved?.addListener');
    expect(source).toContain('handleBackgroundPermissionsRemoved');
    expect(source).not.toContain('onAdded');
  });
});
