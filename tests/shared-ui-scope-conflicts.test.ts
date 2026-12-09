import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

function scanFixture(source: string) {
  const directory = mkdtempSync(join(tmpdir(), 'raccodeck-shared-scope-'));
  const preload = join(directory, 'filesystem.mjs');
  const counts = join(directory, 'counts.json');
  const sources = Object.fromEntries(['scope-a', 'scope-b'].flatMap((id) => [
    [`src/modules/${id}/module.manifest.ts`, `export default { id: '${id}', type: 'manual', runtime: 'content', uiIsolation: 'shadow' };`],
    [`src/modules/${id}/module.entry.tsx`, source],
  ]));
  try {
    writeFileSync(preload, `
      import fs from 'node:fs'; import path from 'node:path';
      const sources = ${JSON.stringify(sources)};
      const originalRead = fs.readFileSync.bind(fs);
      const originalList = fs.readdirSync.bind(fs);
      const counts = {};
      const relative = file => path.relative(process.cwd(), path.resolve(String(file))).split(path.sep).join('/');
      fs.readFileSync = function(file, ...args) {
        const key = relative(file);
        if (key in sources) { counts[key] = (counts[key] ?? 0) + 1; return sources[key]; }
        return originalRead(file, ...args);
      };
      fs.readdirSync = function(file, options) {
        const key = relative(file);
        const names = key === 'src/modules' ? ['scope-a', 'scope-b']
          : ['src/modules/scope-a', 'src/modules/scope-b'].includes(key) ? ['module.manifest.ts', 'module.entry.tsx'] : null;
        if (!names) return originalList(file, options);
        return names.map(name => ({ name, isDirectory: () => key === 'src/modules' }));
      };
      process.on('exit', () => fs.writeFileSync(${JSON.stringify(counts)}, JSON.stringify(counts)));
    `);
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, resolve('tools/scan-conflicts.mjs'), '--check'], {
      cwd: process.cwd(), encoding: 'utf8', timeout: 20_000,
    });
    return {
      status: result.status,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}${result.error?.message ?? ''}`,
      counts: existsSync(counts) ? JSON.parse(readFileSync(counts, 'utf8')) as Record<string, number> : {},
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('real conflict scanner shared UI scope classification', () => {
  it.each([
    "element.classList.contains('nsp-color-theme-active');",
    "const themed = element.classList.contains('nsp-color-theme-active');",
    "element.classList.contains('nsp-foreign-style');",
  ])('does not treat a literal DOM class membership read as ownership: %s', source => {
    const result = scanFixture(source);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain('DOM id/class token:');
    expect(result.output).not.toContain('style element id:');
  });

  it.each([
    "element.classList.contains('nsp-color-theme-active'); element.classList.add('nsp-color-theme-active');",
    "element.classList.contains('nsp-color-theme-active'); element.id = 'nsp-color-theme-active';",
    "element.classList.contains('nsp-color-theme-active'); const opaque = 'nsp-color-theme-active';",
    "element.classList.contains('nsp-color-theme-active'); document.getElementById('nsp-color-theme-active');",
    "element.classList.contains('nsp-color-theme-active', 'nsp-color-theme-active');",
    "opaque.contains('nsp-color-theme-active');",
    "element.classList.add('nsp-color-theme-active');",
    "element.classList.contains('nsp-color-theme-active'); const malformed = ;",
  ])('keeps every separate owner or ambiguous use blocking: %s', source => {
    const result = scanFixture(source);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('DOM id/class token: "nsp-color-theme-active"');
    expect(result.output).toContain('shared by scope-a, scope-b');
  });
  it.each([
    "element.className = 'nsp-rds-scope';",
    "element.classList.add('nsp-rds-scope');",
    "element.setAttribute('class', 'nsp-rds-scope');",
    'const element = <div className="nsp-rds-scope" />;',
    "const element = <div className={'nsp-rds-scope'} />;",
  ])('permits the exact shared class in a genuine class position: %s', (source) => {
    const result = scanFixture(source);
    expect(result.status, result.output).toBe(0);
    expect(result.output).not.toContain('DOM id/class token: "nsp-rds-scope"');
    expect(result.counts['src/modules/scope-a/module.entry.tsx']).toBe(2);
    expect(result.counts['src/modules/scope-b/module.entry.tsx']).toBe(2);
  });

  it.each([
    "element.id = 'nsp-rds-scope';",
    "element.setAttribute('id', 'nsp-rds-scope');",
    "document.getElementById('nsp-rds-scope');",
    "const unknown = 'nsp-rds-scope';",
    "style.id = 'nsp-rds-scope';",
    "element.style.color = 'nsp-rds-scope';",
    'const element = <div id="nsp-rds-scope" />;',
    "element.className = 'nsp-rds-scope'; const malformed = ;",
    "element.className = 'nsp-rds-other';",
    "element.className = 'nsp-rds-scope'; element.id = 'nsp-rds-scope';",
  ])('retains hard collisions outside the exact shared class position: %s', (source) => {
    const result = scanFixture(source);
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('DOM id/class token: "nsp-rds-');
    expect(result.output).toContain('shared by scope-a, scope-b');
  });

  it('still rejects unrelated duplicate hosts and extreme z-index', () => {
    const result = scanFixture("element.id = 'nsp-unrelated-host'; element.style.zIndex = 100000;");
    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('DOM id/class token: "nsp-unrelated-host"');
    expect(result.output).toContain('declares 100000; max is 99');
  });
});
