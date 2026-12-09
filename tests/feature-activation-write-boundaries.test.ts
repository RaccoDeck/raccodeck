import { readFileSync, readdirSync } from 'node:fs';
import { join, normalize } from 'node:path';
import { describe, expect, it } from 'vitest';

function collectTypeScriptFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const path = join(root, entry.name);
    if (entry.isDirectory()) return collectTypeScriptFiles(path);
    return entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) ? [normalize(path)] : [];
  });
}

const productionFiles = [
  ...collectTypeScriptFiles('src'),
  ...collectTypeScriptFiles('entrypoints'),
];

describe('feature activation write boundaries', () => {
  it('keeps retired direct toggle mutations out of production code', () => {
    for (const path of productionFiles) {
      const source = readFileSync(path, 'utf8');
      expect(source, path).not.toMatch(/\bsetFeatureToggles?\b/);
      expect(source, path).not.toContain('feature.toggle-set');
      expect(source, path).not.toContain('feature.toggles-merge');
      expect(source, path).not.toContain('feature.state-replace');
    }
  });

  it('limits activation mutation construction to the service and broker contract', () => {
    const allowedPaths = new Set([
      normalize(join('src', 'core', 'feature-activation-service.ts')),
      normalize(join('src', 'core', 'messaging', 'feature-storage-mutations.ts')),
      normalize(join('src', 'core', 'storage', 'feature-storage-background.ts')),
    ]);

    for (const path of productionFiles) {
      const source = readFileSync(path, 'utf8');
      if (
        !source.includes('feature.activation-merge')
        && !source.includes('feature.activation-state-replace')
      ) {
        continue;
      }
      expect(allowedPaths.has(path), path).toBe(true);
    }
  });

  it('routes every interactive activation surface through the central service', () => {
    const activationSurfaces = [
      join('src', 'content-runtime.ts'),
      join('src', 'core', 'storage', 'settings-transfer.ts'),
      join('src', 'core', 'ui-kit', 'workbench.tsx'),
      join('src', 'modules', 'color-theme', 'module.entry.ts'),
      join('src', 'modules', 'contextual-actions-toolbar', 'module.entry.ts'),
      join('src', 'modules', 'netsuite-preferences-tab', 'module.entry.ts'),
      join('src', 'ui', 'components', 'OptionsApp.tsx'),
      join('src', 'ui', 'components', 'PopupApp.tsx'),
    ];

    const sessionBrowser = readFileSync(
      join('src', 'modules', 'session-browser-studio', 'module.entry.ts'),
      'utf8',
    );
    expect(sessionBrowser).toContain('importRaccoDeckSettingsTransfer');
    for (const path of activationSurfaces) {
      const source = readFileSync(path, 'utf8');
      expect(
        source.includes('feature-activation-service') || source.includes('launchFeature'),
        path,
      ).toBe(true);
    }
  });
});
