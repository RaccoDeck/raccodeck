import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface CheckerResult {
  readonly output: string;
  readonly status: number | null;
}

const CHECKER_PATH = resolve('tools/check-source-hygiene.mjs');

function runChecker(...targets: string[]): CheckerResult {
  const result = spawnSync(process.execPath, [CHECKER_PATH, ...targets], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 20_000,
  });
  return {
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
    status: result.status,
  };
}

function withFixtureDirectory(run: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'nsp-source-hygiene-'));
  try {
    run(directory);
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

describe('portable source hygiene checker', () => {
  it('reports every forbidden source construct with a portable path and rule', () => {
    withFixtureDirectory((directory) => {
      writeFileSync(join(directory, 'conflict.ts'), [
        'const current = true;',
        '<<<<<<< HEAD',
        'const selected = 1;',
        '=======',
        'const selected = 2;',
        '>>>>>>> feature/source',
      ].join('\n'));
      writeFileSync(
        join(directory, 'bom.ts'),
        Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('export {};\n')]),
      );
      writeFileSync(
        join(directory, 'nul.ts'),
        Buffer.from('const before = true;\0const after = true;\n'),
      );
      writeFileSync(join(directory, 'suppression.ts'), [
        '// @ts-ignore',
        'const ignored = missingGlobal;',
        '/* @ts-nocheck */',
      ].join('\n'));
      writeFileSync(join(directory, 'runtime.ts'), [
        'debugger;',
        'const evaluated = eval(source);',
        'const compiled = new Function("source", source);',
        'window.document.write(markup);',
        'const interpolated = `${eval(source)}`;',
      ].join('\n'));

      const result = runChecker(directory);

      expect(result.status, result.output).toBe(1);
      for (const rule of [
        'bom',
        'conflict-marker',
        'debugger',
        'document-write',
        'eval',
        'new-function',
        'nul',
        'ts-suppression',
      ]) {
        expect(result.output).toContain(`[${rule}]`);
      }
      expect(result.output).toMatch(/conflict\.ts:2:1 \[conflict-marker]/);
      expect(result.output).toContain('Source hygiene: FAILED');
    });
  });

  it('does not mistake strings, regexes, comments or trailing whitespace for violations', () => {
    withFixtureDirectory((directory) => {
      const nested = join(directory, 'nested');
      mkdirSync(nested);
      writeFileSync(join(nested, 'clean.ts'), [
        'const samples = ["eval(source)", "new Function()", "document.write(x)"];  ',
        'const directivesAsData = "@ts-ignore @ts-nocheck";',
        'const mergeText = `<<<<<<< HEAD\\n=======\\n>>>>>>> branch`;',
        'const words = /debugger|eval|document\\.write|new Function/;',
        '// Security documentation may mention eval() and document.write().',
        'const object = { debugger: true };',
        'const quotient = numerator / denominator;',
      ].join('\n'));

      const result = runChecker(directory);

      expect(result.status, result.output).toBe(0);
      expect(result.output).toContain('Source hygiene: OK (1 file(s) scanned).');
    });
  });

  it('skips dependency/build directories and fails invocation errors distinctly', () => {
    withFixtureDirectory((directory) => {
      for (const skipped of ['node_modules', 'dist', '.output', 'coverage']) {
        mkdirSync(join(directory, skipped), { recursive: true });
        writeFileSync(join(directory, skipped, 'ignored.ts'), 'debugger;\n');
      }
      writeFileSync(join(directory, 'clean.ts'), 'export const clean = true;\n');

      const clean = runChecker(directory);
      expect(clean.status, clean.output).toBe(0);
      expect(clean.output).toContain('1 file(s) scanned');

      const missing = runChecker(join(directory, 'missing'));
      expect(missing.status, missing.output).toBe(2);
      expect(missing.output).toContain('target does not exist');
    });
  });

  it('keeps the repository default source surface clean', () => {
    const result = runChecker();

    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(/Source hygiene: OK \(\d+ file\(s\) scanned\)\./);
  }, 25_000);
});
