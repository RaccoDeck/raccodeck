import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { consoleModuleLoaderManifest } from '../src/modules/console-module-loader/module.manifest';
import { saveAndEditButtonManifest } from '../src/modules/save-and-edit-button/module.manifest';
import { scriptAutoNameManifest } from '../src/modules/script-auto-name/module.manifest';

describe('P0 feature risk classification', () => {
  it('gates Console as an explicit debug capability', () => {
    expect(consoleModuleLoaderManifest.riskLevel).toBe('debug');
    expect(consoleModuleLoaderManifest.netSuiteApis).toEqual(
      expect.arrayContaining(['page-context', 'N/currentRecord', 'N/record']),
    );
  });

  it('gates native Save & Edit and removes its operation-time alert', () => {
    expect(saveAndEditButtonManifest.riskLevel).toBe('write');
    const source = readFileSync(
      join('src', 'modules', 'save-and-edit-button', 'module.entry.ts'),
      'utf8',
    );
    expect(source).not.toMatch(/\balert\s*\(/);
  });

  it('gates automatic script name and script ID form mutation as write', () => {
    expect(scriptAutoNameManifest.riskLevel).toBe('write');
  });
});
