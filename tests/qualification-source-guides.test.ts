// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { sourceFingerprint } from '../tools/qualification-fingerprint.mjs';

const fixtures: string[] = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'raccodeck-guide-identity-'));
  fixtures.push(root);
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  for (const folder of ['src', 'entrypoints', 'modules', 'public']) {
    mkdirSync(join(root, folder));
  }
  for (const file of ['wxt.config.ts', 'package.json', 'package-lock.json',
    'tools/page-write-raw-plugin.mjs', 'tools/fsm-portable-plugin.mjs']) write(file, '{}');
  for (const name of ['inline-ui-qol', 'navigation-platform-role', 'record-fields',
    'scripts-admin-files', 'search-export-suiteql']) write(`docs/guides/${name}.md`, '# Usage');
  return { root, write };
}

afterEach(() => {
  for (const root of fixtures.splice(0)) {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('raccodeck-guide-identity-')) {
      throw new Error('Unsafe temporary fixture path.');
    }
    rmSync(root, { recursive: true, force: true });
  }
});

describe('qualification identity for bundled guides', () => {
  it('changes when a bundled usage guide changes without a TypeScript edit', () => {
    const { root, write } = fixture();
    const original = sourceFingerprint(root);
    write('docs/guides/record-fields.md', '# Updated public usage');
    expect(sourceFingerprint(root)).not.toBe(original);
  });

  it('does not include local internal documentation in a build identity', () => {
    const { root, write } = fixture();
    const original = sourceFingerprint(root);
    write('docs/agent-memory/current-work.md', 'Local fixture note');
    expect(sourceFingerprint(root)).toBe(original);
  });
});
