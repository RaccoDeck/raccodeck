import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildRiskActivationConsentMessage,
  getPendingRiskActivations,
  requestRiskActivationConsent,
} from '../src/core/feature-activation-consent';
import { featureRegistry } from '../src/core/feature-registry';
import { featureActivationDefinitions } from '../src/core/feature-runtime-metadata';

function collectTypeScriptFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return collectTypeScriptFiles(path);
    return entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : [];
  });
}

describe('P0 activation boundaries', () => {
  const recordEditor = featureRegistry.find((feature) => feature.id === 'record-editor-power-mode')!;
  const commandPalette = featureRegistry.find((feature) => feature.id === 'command-palette')!;

  it('requires one acknowledgement only for a new high-risk off-to-on transition', () => {
    expect(getPendingRiskActivations(
      [recordEditor, commandPalette],
      {},
      { 'command-palette': true, 'record-editor-power-mode': true },
    )).toEqual([recordEditor]);

    const accept = vi.fn((_message: string) => true);
    expect(requestRiskActivationConsent(
      [recordEditor],
      {},
      { 'record-editor-power-mode': true },
      accept,
    )).toBe(true);
    expect(accept).toHaveBeenCalledOnce();
    expect(accept.mock.calls[0][0]).toContain('record-editor-power-mode (write)');

    const alreadyEnabled = vi.fn((_message: string) => false);
    expect(requestRiskActivationConsent(
      [recordEditor],
      { 'record-editor-power-mode': true },
      { 'record-editor-power-mode': true },
      alreadyEnabled,
    )).toBe(true);
    expect(alreadyEnabled).not.toHaveBeenCalled();
  });

  it('states that activation removes per-operation approval prompts', () => {
    expect(buildRiskActivationConsentMessage([recordEditor]))
      .toContain('without per-operation approval prompts');
  });

  it('routes Command Palette features through the central launch boundary without direct module imports', () => {
    const source = readFileSync(
      join('src', 'modules', 'command-palette', 'module.entry.ts'),
      'utf8',
    );

    expect(source).toContain("import { launchFeature } from '../../core/content-orchestrator';");
    expect(source).toContain('activateIfDisabled: true');
    expect(source).toContain('const hostWindow = panelContext.uiAdapter?.hostDocument.defaultView ?? window;');
    expect(source).toContain('confirmActivation: (message) => hostWindow.confirm(message)');
    expect(source).not.toContain('handleFeatureAction');
    expect(source).not.toContain('runFeatureAction');
    expect(source).not.toMatch(/import\(['"]\.\.\/[^'"]+\/module\.entry['"]\)/);
  });

  it('keeps entrypoints on runtime-specific orchestrators', () => {
    const backgroundSource = readFileSync(join('entrypoints', 'background.ts'), 'utf8');
    const contentSource = readFileSync(join('src', 'content-runtime.ts'), 'utf8');

    expect(backgroundSource).toContain("from '../src/core/background-orchestrator';");
    expect(contentSource).toContain("from '../src/core/content-orchestrator';");
    expect(backgroundSource).not.toContain("from '../src/core/orchestrator';");
    expect(contentSource).not.toContain("from '../src/core/orchestrator';");
  });

  it('keeps worker-safe activation metadata aligned with the full feature registry', () => {
    const expected = featureRegistry
      .map(({ id, defaultEnabled, browserSupport, optionalPermissions, requiredFeatureIds, riskLevel }) => ({
        id,
        defaultEnabled,
        browserSupport,
        optionalPermissions,
        requiredFeatureIds,
        riskLevel,
      }))
      .sort((left, right) => left.id.localeCompare(right.id));

    expect(featureActivationDefinitions).toEqual(expected);
  });

  it('keeps background loaders and storage schemas free of content entrypoints', () => {
    const backgroundRegistry = readFileSync(
      join('src', 'composition', 'module-background.generated.ts'),
      'utf8',
    );
    const collectionStorage = readFileSync(
      join('src', 'core', 'storage', 'collection-storage-background.ts'),
      'utf8',
    );

    expect(backgroundRegistry).toContain('suitescript-content-search/background.entry');
    expect(backgroundRegistry).not.toContain('suitescript-content-search/module.entry');
    expect(collectionStorage).not.toContain('/module.entry');
  });

  it('keeps the Command Center shortcut owned by the content entrypoint only', () => {
    const source = readFileSync(
      join('src', 'modules', 'command-palette', 'module.entry.ts'),
      'utf8',
    );

    expect(source).not.toContain("addEventListener('keydown'");
    expect(source).not.toContain('installShortcut');
  });

  it('limits the unguarded Workbench presenter to the central orchestrator', () => {
    const allowedPaths = new Set([
      join('src', 'core', 'content-orchestrator.ts'),
      join('src', 'core', 'ui-kit', 'workbench.tsx'),
    ]);
    const paths = [
      ...collectTypeScriptFiles('src'),
      ...collectTypeScriptFiles('entrypoints'),
    ];

    for (const path of paths) {
      const source = readFileSync(path, 'utf8');
      if (!source.includes('presentWorkbench')) continue;
      expect(allowedPaths.has(path), path).toBe(true);
    }
  });
  it('routes every extension-owned off-to-on surface through the central activation service', () => {
    const directServiceSources = [
      join('src', 'core', 'ui-kit', 'workbench.tsx'),
      join('src', 'modules', 'contextual-actions-toolbar', 'module.entry.ts'),
      join('src', 'modules', 'netsuite-preferences-tab', 'module.entry.ts'),
      join('src', 'ui', 'components', 'OptionsApp.tsx'),
      join('src', 'ui', 'components', 'PopupApp.tsx'),
    ];
    for (const path of directServiceSources) {
      const source = readFileSync(path, 'utf8');
      expect(
        source.includes('feature-activation-service') || source.includes('launchFeature'),
        path,
      ).toBe(true);
      expect(source, path).not.toContain('requestRiskActivationConsent');
    }

    const sessionBrowserPath = join('src', 'modules', 'session-browser-studio', 'module.entry.ts');
    const sessionBrowserSource = readFileSync(sessionBrowserPath, 'utf8');
    expect(sessionBrowserSource, sessionBrowserPath).toContain('importRaccoDeckSettingsTransfer');
    expect(sessionBrowserSource, sessionBrowserPath).not.toContain('requestRiskActivationConsent');

    const contextMenu = readFileSync(join('src', 'modules', 'browser-context-menu', 'module.entry.ts'), 'utf8');
    expect(contextMenu).toContain('activateIfDisabled: true');
  });

  it('does not consume the Command Center shortcut while its feature toggle is off', () => {
    const entrypointSource = readFileSync(join('src', 'content-runtime.ts'), 'utf8');
    expect(entrypointSource).toContain(
      'commandCenterToggleEnabled &&',
    );

    const shortcutSource = readFileSync(
      join('src', 'core', 'command-center-shortcut.ts'),
      'utf8',
    );
    const enabledGuard = shortcutSource.indexOf('!options.enabled');
    const preventDefault = shortcutSource.indexOf(
      'event.preventDefault();',
      enabledGuard,
    );

    expect(enabledGuard).toBeGreaterThan(-1);
    expect(preventDefault).toBeGreaterThan(enabledGuard);
  });

  it('keeps deprecated global privilege banners unreachable from production code', () => {
    const legacyDefinitions = new Set([
      join('src', 'core', 'ui-kit', 'power-mode-banner.ts'),
      join('src', 'core', 'ui-kit', 'power-mode-indicator.ts'),
    ]);
    const productionFiles = [
      ...collectTypeScriptFiles('src'),
      ...collectTypeScriptFiles('entrypoints'),
    ].filter((path) => !legacyDefinitions.has(path));

    for (const path of productionFiles) {
      expect(readFileSync(path, 'utf8'), path)
        .not.toMatch(/['"][^'"]*power-mode-(?:banner|indicator)['"]/);
    }
  });
});
