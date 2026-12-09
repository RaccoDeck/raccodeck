import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createModule,
  getGeneratedArtifactCommands,
  prepareModuleFiles,
  refreshGeneratedArtifacts,
} from '../tools/create-module.mjs';

const roots = [];
const options = { id: 'fixture-tool', nameEn: 'Fixture tool', nameFr: 'Outil de test', descriptionEn: 'Read a fixture.', descriptionFr: 'Lire une fixture.' };
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'nsp-scaffold-test-'));
  roots.push(root);
  for (const lang of ['en', 'fr']) {
    mkdirSync(join(root, 'public/_locales', lang), { recursive: true });
    writeFileSync(join(root, 'public/_locales', lang, 'messages.json'), '{"existing":{"message":"Keep me"}}');
  }
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('module scaffolder', () => {
  it('creates a discoverable, default-off contribution without editing central registries', () => {
    const root = fixture();
    const paths = createModule(root, options);
    expect(paths).toHaveLength(9);
    expect(paths.some((path) => path.includes('feature-registry'))).toBe(false);
    expect(readFileSync(join(root, 'src/modules/fixture-tool/module.definition.ts'), 'utf8')).toContain('defineModule');
    expect(readFileSync(join(root, 'src/modules/fixture-tool/module.entry.ts'), 'utf8')).toContain('defineLifecycle');
    expect(readFileSync(join(root, 'src/modules/fixture-tool/module.manifest.ts'), 'utf8')).toContain('defaultEnabled: false');
    expect(JSON.parse(readFileSync(join(root, 'public/_locales/fr/messages.json'), 'utf8'))).toEqual({
      existing: { message: 'Keep me' }, fixtureToolName: { message: options.nameFr }, fixtureToolDescription: { message: options.descriptionFr },
    });
  });
  it('refuses collisions and requires both languages before writing', () => {
    const root = fixture();
    expect(() => prepareModuleFiles(root, { ...options, nameFr: '' })).toThrow('Both languages');
    createModule(root, options);
    expect(() => createModule(root, options)).toThrow('already exists');
  });
  it.each(['../escape', 'UpperCase', 'module/escape', '', '__proto__'])('rejects unsafe id %s', (id) => {
    expect(() => prepareModuleFiles(fixture(), { ...options, id })).toThrow('kebab-case');
  });
  it('does not guess authors or claim tested compatibility', () => {
    const files = prepareModuleFiles(fixture(), options);
    expect(files.get('src/modules/fixture-tool/module.contributors.ts')).toContain('= []');
    expect(files.get('src/modules/fixture-tool/module.manifest.ts')).toContain("next: 'needs-uat'");
    expect(files.get('src/modules/fixture-tool/README.md')).toContain('evidence pending');
  });
  it('uses shell-free Node commands for every generated gate in dependency order', () => {
    const root = fixture();
    const calls = [];

    refreshGeneratedArtifacts(root, (executable, args, options) => {
      calls.push({ executable, args, options });
    });

    expect(calls.map((call) => call.executable)).toEqual([
      process.execPath,
      process.execPath,
      process.execPath,
    ]);
    expect(calls.map((call) => call.options)).toEqual([
      { cwd: resolve(root), stdio: 'inherit' },
      { cwd: resolve(root), stdio: 'inherit' },
      { cwd: resolve(root), stdio: 'inherit' },
    ]);
    expect(calls[0].args).toEqual([
      resolve(root, 'tools/generate-module-projections.mjs'),
    ]);
    expect(calls[1].args.slice(1)).toEqual([
      '--config',
      resolve(root, 'vitest.config.ts'),
      resolve(root, 'tools/check-platform.ts'),
      '--write',
    ]);
    expect(calls[1].args[0]).toMatch(/[\\/]vite-node[\\/]dist[\\/]cli\.mjs$/u);
    expect(calls[2].args).toEqual([
      resolve(root, 'tools/generate-anchor-catalog.mjs'),
    ]);
    expect(getGeneratedArtifactCommands(root).map((command) => command.label)).toEqual([
      'module projections',
      'platform inventory',
      'anchor catalog',
    ]);
  });
  it('refreshes all generated gates from the real CLI inside a temporary project', () => {
    const root = fixture();
    mkdirSync(join(root, 'tools'), { recursive: true });
    const markerScript = (label) =>
      `import { appendFileSync } from 'node:fs';\nappendFileSync('gate-order.txt', ${JSON.stringify(`${label}\n`)});\n`;
    writeFileSync(
      join(root, 'tools/generate-module-projections.mjs'),
      markerScript('projections'),
    );
    writeFileSync(join(root, 'tools/check-platform.ts'), markerScript('inventory'));
    writeFileSync(
      join(root, 'tools/generate-anchor-catalog.mjs'),
      markerScript('anchors'),
    );
    writeFileSync(join(root, 'vitest.config.ts'), 'export default {};\n');

    const output = execFileSync(
      process.execPath,
      [
        resolve('tools/create-module.mjs'),
        '--id', options.id,
        '--name-en', options.nameEn,
        '--name-fr', options.nameFr,
        '--description-en', options.descriptionEn,
        '--description-fr', options.descriptionFr,
      ],
      { cwd: root, encoding: 'utf8' },
    );

    expect(readFileSync(join(root, 'gate-order.txt'), 'utf8')).toBe(
      'projections\ninventory\nanchors\n',
    );
    expect(output).toContain('platform inventory and anchor catalog refreshed');
    expect(readFileSync(
      join(root, 'src/modules/fixture-tool/module.definition.ts'),
      'utf8',
    )).toContain('defineModule');
  });
});
