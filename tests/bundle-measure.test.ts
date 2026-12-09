import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('bundle measurement script', () => {
  it.each(['nsp-bundle-', 'options-catalog-', 'module.entry-isolated-', 'module.entry_isolated-'])('reports artifacts independently of the output directory name (%s)', (prefix) => {
    const root = mkdtempSync(join(tmpdir(), prefix));
    mkdirSync(join(root, 'content-scripts'), { recursive: true });
    mkdirSync(join(root, 'chunks'), { recursive: true });
    writeFileSync(join(root, 'content-scripts', 'content.js'), 'content');
    writeFileSync(join(root, 'content-scripts', 'help.js'), 'help');
    writeFileSync(join(root, 'background.js'), 'background');
    writeFileSync(join(root, 'chunks', 'renamed-shared-test.js'), 'shared');
    mkdirSync(join(root, 'content-scripts', 'esm', 'chunks'), { recursive: true });
    writeFileSync(join(root, 'content-scripts', 'esm', 'chunks', 'runtime-test.js'), 'larger-runtime');
    writeFileSync(join(root, 'chunks', 'options-test.js'), 'options'.repeat(10));
    writeFileSync(join(root, 'chunks', 'module.entry-large.js'), 'module-large'.repeat(10));
    writeFileSync(join(root, 'content-scripts', 'esm', 'chunks', 'module.entry_larger.js'), 'module'.repeat(30));

    const output = execFileSync(process.execPath, ['tools/measure-bundle.mjs', '--root', root, '--json'], {
      encoding: 'utf8',
    });
    const report = JSON.parse(output);

    expect(report.note).toContain('Informational only');
    expect(report.entries.map((entry: { label: string }) => entry.label)).toEqual(expect.arrayContaining([
      'content script',
      'background',
      'shared chunk',
      'options chunk',
      'module chunk',
    ]));
    expect(report.entries.find((entry: { label: string }) => entry.label === 'content script').bytes).toBe(7);
    expect(report.entries.find((entry: { label: string }) => entry.label === 'help content script').bytes).toBe(4);
    expect(report.entries.find((entry: { label: string }) => entry.label === 'shared chunk')).toMatchObject({
      bytes: 14, path: 'content-scripts/esm/chunks/runtime-test.js', missing: false,
    });
    expect(report.entries.find((entry: { label: string }) => entry.label === 'options chunk')).toMatchObject({
      bytes: 70, path: 'chunks/options-test.js', missing: false,
    });
    expect(report.entries.find((entry: { label: string }) => entry.label === 'module chunk')).toMatchObject({
      bytes: 120, path: 'chunks/module.entry-large.js', missing: false,
    });
  });

  it('still reports a missing shared artifact when only excluded chunks exist', () => {
    const root = mkdtempSync(join(tmpdir(), 'options-catalog-'));
    mkdirSync(join(root, 'chunks'), { recursive: true });
    writeFileSync(join(root, 'chunks', 'options-test.js'), 'options');
    writeFileSync(join(root, 'chunks', 'module.entry-test.js'), 'module');
    const report = JSON.parse(execFileSync(process.execPath, ['tools/measure-bundle.mjs', '--root', root, '--json'], {
      encoding: 'utf8',
    }));
    expect(report.entries.find((entry: { label: string }) => entry.label === 'shared chunk')).toMatchObject({
      bytes: 0, missing: true,
    });
  });
});
