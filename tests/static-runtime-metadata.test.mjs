import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readStaticManifestProjection } from '../tools/static-module-metadata.mjs';

function fixture(source, constants = '') {
  const root = mkdtempSync(join(tmpdir(), 'rd-static-metadata-'));
  mkdirSync(join(root, 'src'));
  writeFileSync(join(root, 'src', 'manifest.ts'), source);
  writeFileSync(join(root, 'src', 'constants.ts'), constants);
  return root;
}
describe('static metadata never evaluates module code', () => {
  it('resolves local/imported literal consts, aliases and type wrappers while preserving false and complete values', () => {
    const root = fixture(`import { ID as MODULE_ID } from './constants'; const KEY = 'mode';
      export const manifest = { id: MODULE_ID, defaultEnabled: false,
        settings: [{key:KEY,control:'number',defaultValue:-2,min:-5,max:0}] as const };`, `export const ID = 'static-module';`);
    expect(readStaticManifestProjection(root, 'src/manifest.ts', 'manifest', ['id', 'defaultEnabled', 'settings']))
      .toEqual({ id: 'static-module', defaultEnabled: false, settings: [{ key: 'mode', control: 'number', defaultValue: -2, min: -5, max: 0 }] });
  });
  it.each([
    `settings: (() => { throw new Error('executed'); })()`, `settings: [{ defaultValue: 1e400 }]`,
    `settings: [...[]]`, `settings: { ['key']: 'value' }`, `settings: { get key() { return 'value'; } }`,
  ])('refuses executable/dynamic metadata: %s', expression => {
    const root = fixture(`export const manifest = { id: 'static-module', ${expression} };`);
    expect(() => readStaticManifestProjection(root, 'src/manifest.ts', 'manifest', ['id', 'settings'])).toThrow();
  });
  it('refuses reference cycles and references outside src', () => {
    const cyclic = fixture(`const A = B; const B = A; export const manifest = { id: A };`);
    expect(() => readStaticManifestProjection(cyclic, 'src/manifest.ts', 'manifest', ['id'])).toThrow('cycle');
    const outside = fixture(`import { ID } from '../outside'; export const manifest = { id: ID };`);
    writeFileSync(join(outside, 'outside.ts'), `export const ID = 'outside';`);
    expect(() => readStaticManifestProjection(outside, 'src/manifest.ts', 'manifest', ['id'])).toThrow('outside src');
  });
  it('refuses mutable manifest bindings', () => {
    const root = fixture(`export let manifest = { id: 'mutable' };`);
    expect(() => readStaticManifestProjection(root, 'src/manifest.ts', 'manifest', ['id'])).toThrow('static object');
  });
});
