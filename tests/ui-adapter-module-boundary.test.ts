import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

function listTypeScriptFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(path);
    return entry.isFile() && entry.name.endsWith('.ts') ? [path] : [];
  });
}

const moduleRoot = join('src', 'modules');
const moduleSources = listTypeScriptFiles(moduleRoot);

describe('NetSuite UI adapter module boundary', () => {
  it('prevents feature modules from bypassing shared UI adapters', () => {
    const violations = moduleSources.filter((file) => {
      const source = readFileSync(file, 'utf8');
      const importsCollectorsDirectly = /import\s*\{[^}]*\b(?:collectNetSuiteFields|collectNetSuiteSublistMetadata|collectNetSuiteSublists)\b[^}]*\}\s*from\s*['"][^'"]*\/netsuite\/dom-fields['"]/s.test(source);
      const importsUiDiscoveryDirectly = /import\s*\{[^}]*\b(?:detectNetSuiteUiMode|getTargetDocument)\b[^}]*\}\s*from\s*['"][^'"]*\/netsuite\/ui-mode['"]/s.test(source);
      return importsCollectorsDirectly || importsUiDiscoveryDirectly;
    });

    expect(violations).toEqual([]);
  });

  it('requires migrated adapter modules to declare support and capabilities', () => {
    const migratedModuleDirectories = new Set(
      moduleSources
        .filter((file) => readFileSync(file, 'utf8').includes('/netsuite/ui-adapter'))
        .map((file) => join(moduleRoot, relative(moduleRoot, file).split(sep)[0])),
    );
    const violations: string[] = [];

    for (const directory of migratedModuleDirectories) {
      const manifestPath = join(directory, 'module.manifest.ts');
      const manifestSource = readFileSync(manifestPath, 'utf8');
      if (!manifestSource.includes('uiSupport:') || !manifestSource.includes('requiredUiCapabilities:')) {
        violations.push(manifestPath);
      }
    }

    expect(violations).toEqual([]);
  });
});
