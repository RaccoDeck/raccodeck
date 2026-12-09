import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../tools/build-exhaustive-uat-matrix.mjs', import.meta.url));
const roots = [];
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'raccodeck-uat-truth-')); roots.push(root);
  mkdirSync(join(root, 'docs'));
  for (const id of ['example', 'absorbed']) {
    const folder = join(root, 'src/modules', id); mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'module.definition.ts'), `import { defineModule } from '../../platform/contracts'; import { manifest } from './module.manifest'; export default defineModule({ manifest, status: '${id === 'absorbed' ? 'absorbed' : 'active'}', catalogOrder: 1, absorbedBy: 'example', loaders: { content: () => import('./module.entry') } });`);
    writeFileSync(join(folder, 'module.manifest.ts'), `export const manifest = { id: '${id}', riskLevel: 'read', type: 'manual', surface: 'inline', groupKey: 'qol', uiSupport: { classic: 'supported', redwood: 'supported', next: 'supported' } };`);
    writeFileSync(join(folder, 'module.entry.ts'), '// classicIframe and SuiteQL are static hints, not executions.');
    writeFileSync(join(folder, 'README.md'), `# ${id}`);
  }
  return root;
}
function run(root, args = []) { return spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', timeout: 10000 }); }
afterEach(() => {
  for (const root of roots.splice(0)) {
    if (dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('raccodeck-uat-truth-')) throw new Error('Unexpected fixture cleanup target');
    rmSync(root, { recursive: true, force: true });
  }
});
describe('generated inventory never fabricates UAT execution evidence', () => {
  it('preserves an explicitly undefined optional surface as unknown', () => {
    const root = fixture(), manifest = join(root, 'src/modules/example/module.manifest.ts');
    writeFileSync(manifest, readFileSync(manifest, 'utf8').replace("surface: 'inline'", 'surface: undefined'));
    expect(run(root).status).toBe(0);
    const rows = JSON.parse(readFileSync(join(root, 'docs/uat-exhaustive-3-modes.json'), 'utf8'));
    expect(rows.find(row => row.id === 'example').surface).toBe('unknown');
  });
  it('uses the canonical static reader for imported manifest constants', () => {
    const root = fixture(), folder = join(root, 'src/modules/example');
    writeFileSync(join(folder, 'constants.ts'), "export const EXAMPLE_ID = 'example';");
    const manifest = join(folder, 'module.manifest.ts');
    writeFileSync(manifest, "import { EXAMPLE_ID } from './constants';\n" + readFileSync(manifest, 'utf8').replace("id: 'example'", 'id: EXAMPLE_ID'));
    expect(run(root).status).toBe(0);
    const rows = JSON.parse(readFileSync(join(root, 'docs/uat-exhaustive-3-modes.json'), 'utf8'));
    expect(rows.find(row => row.folder === 'example').id).toBe('example');
  });
  it('keeps declarations and static hints separate from all unexecuted mode verdicts', () => {
    const root = fixture(); expect(run(root).status).toBe(0);
    const rows = JSON.parse(readFileSync(join(root, 'docs/uat-exhaustive-3-modes.json'), 'utf8'));
    expect(rows).toHaveLength(2);
    expect(rows[0].declaredUiSupport.classic).toBe('supported');
    for (const row of rows) expect(row.verdict).toEqual({ classic: 'not-run', redwood: 'not-run', next: 'not-run' });
    const md = readFileSync(join(root, 'docs/UAT_EXHAUSTIVE_3_MODES.md'), 'utf8');
    expect(md).not.toMatch(/Pass|100%|\*\*148\*\*/);
    expect(md).toContain('2');
  });
  it('checks drift without overwriting evidence or inventing a receipt', () => {
    const root = fixture(); expect(run(root).status).toBe(0);
    expect(run(root, ['--check']).status).toBe(0);
    const path = join(root, 'docs/uat-exhaustive-3-modes.json');
    const changed = '[{"id":"unreviewed","verdict":"Pass"}]'; writeFileSync(path, changed);
    expect(run(root, ['--check']).status).not.toBe(0);
    expect(readFileSync(path, 'utf8')).toBe(changed);
  });
  it('rejects a missing manifest rather than supplying supported defaults', () => {
    const root = fixture();
    // Explicit fixture mutation, within the verified temporary root.
    rmSync(join(root, 'src/modules/example/module.manifest.ts'));
    expect(run(root).status).not.toBe(0);
  });
});
