import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sourceFingerprint } from '../tools/qualification-fingerprint.mjs';

describe('qualified source identity includes receiver build tooling', () => {
  it('changes when either exact receiver build plugin changes', () => {
    const root = mkdtempSync(join(tmpdir(), 'raccodeck-plugin-fingerprint-'));
    try {
      for (const dir of ['src', 'entrypoints', 'modules', 'public', 'tools']) mkdirSync(join(root, dir));
      for (const file of ['wxt.config.ts', 'package.json', 'package-lock.json', 'tools/page-write-raw-plugin.mjs', 'tools/fsm-portable-plugin.mjs']) writeFileSync(join(root, file), 'fixture baseline');
      mkdirSync(join(root, 'docs', 'guides'), { recursive: true });
      for (const name of ['inline-ui-qol', 'navigation-platform-role', 'record-fields', 'scripts-admin-files', 'search-export-suiteql']) {
        writeFileSync(join(root, 'docs', 'guides', `${name}.md`), '# Public usage fixture\n');
      }
      const baseline = sourceFingerprint(root);
      for (const plugin of ['page-write-raw-plugin.mjs', 'fsm-portable-plugin.mjs']) {
        writeFileSync(join(root, 'tools', plugin), 'changed build behavior');
        expect(sourceFingerprint(root)).not.toBe(baseline);
        writeFileSync(join(root, 'tools', plugin), 'fixture baseline');
        expect(sourceFingerprint(root)).toBe(baseline);
      }
    } finally {
      if (!relative(tmpdir(), root).startsWith('raccodeck-plugin-fingerprint-')) throw Error('Unsafe fixture cleanup');
      rmSync(root, { recursive: true, force: true });
    }
  });
});
