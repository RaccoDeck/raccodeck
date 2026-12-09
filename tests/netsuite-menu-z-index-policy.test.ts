import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  NETSUITE_MENU_SAFE_Z_INDEX_MAX,
  Z_INDEX,
} from '../src/core/ui-kit/z-index';

interface ScannerResult {
  readonly status: number | null;
  readonly errorCode: string | undefined;
  readonly signal: NodeJS.Signals | null;
  readonly output: string;
  readonly readCounts: Readonly<Record<string, number>>;
}

const SCANNER_PATH = resolve('tools/scan-conflicts.mjs');

function runScannerFixture(source: string): ScannerResult {
  const directory = mkdtempSync(join(tmpdir(), 'nsp-z-index-policy-'));
  const fixturePath = join(directory, 'fixture.ts');
  const preloadPath = join(directory, 'count-source-reads.mjs');
  const readCountsPath = join(directory, 'source-read-counts.json');
  try {
    writeFileSync(fixturePath, source, 'utf8');
    writeFileSync(preloadPath, `
      import fs from 'node:fs';
      import path from 'node:path';

      const originalReadFileSync = fs.readFileSync.bind(fs);
      const counts = new Map();
      fs.readFileSync = function countedReadFileSync(file, ...args) {
        const absolute = path.resolve(String(file));
        const projectPath = path.relative(process.cwd(), absolute).split(path.sep).join('/');
        if (projectPath.startsWith('src/') && /\\.(?:css|ts|tsx)$/.test(projectPath)) {
          counts.set(projectPath, (counts.get(projectPath) ?? 0) + 1);
        }
        return originalReadFileSync(file, ...args);
      };
      process.on('exit', () => {
        fs.writeFileSync(
          process.env.NSP_SCAN_READ_COUNTS,
          JSON.stringify(Object.fromEntries([...counts].sort(([left], [right]) => left.localeCompare(right)))),
        );
      });
    `, 'utf8');
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        pathToFileURL(preloadPath).href,
        SCANNER_PATH,
        '--check',
        '--z-index-policy-fixture',
        fixturePath,
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: { ...process.env, NSP_SCAN_READ_COUNTS: readCountsPath },
        timeout: 20_000,
      },
    );
    const spawnError = result.error as NodeJS.ErrnoException | undefined;
    const diagnostic = [
      spawnError ? `spawn error: ${spawnError.code ?? 'unknown'}: ${spawnError.message}` : '',
      result.signal ? `spawn signal: ${result.signal}` : '',
    ].filter(Boolean).join('\n');
    return {
      status: result.status,
      errorCode: spawnError?.code,
      signal: result.signal,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}${diagnostic ? `\n${diagnostic}\n` : ''}`,
      readCounts: existsSync(readCountsPath)
        ? JSON.parse(readFileSync(readCountsPath, 'utf8'))
        : {},
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe('NetSuite menu-safe z-index policy', () => {
  it('keeps every central RaccoDeck layer below the NetSuite menu band', () => {
    expect(Math.max(...Object.values(Z_INDEX))).toBeLessThanOrEqual(
      NETSUITE_MENU_SAFE_Z_INDEX_MAX,
    );
  });

  it('exposes no above-menu exception API in the overlay manager', () => {
    const source = readFileSync(
      'src/core/ui-kit/overlay-layer-manager.ts',
      'utf8',
    );

    expect(source).not.toContain('defineNetSuiteMenuOverlayException');
    expect(source).not.toContain('NetSuiteMenuOverlayException');
    expect(source).not.toContain('menuException');
  });

  it('rejects every obvious bypass and inventories Shadow DOM in one bounded run', () => {
    const result = runScannerFixture(`
      element.style.zIndex = 100;
      element.style.zIndex = String(101);
      const style = { zIndex: String(102) };
      element.style.setProperty('z-index', '103');
      element.style.setProperty('z-index', String(104));
      element.style.setProperty('z-index', 105);
      const elevated = Z_INDEX.panel + 100;
      const forged = defineNetSuiteMenuOverlayException({ zIndex: 106 });
      const quoted = { 'z-index': 107 };
      fixtureElement.attachShadow({ mode: 'open' });
      // z-index: 108 must remain masked.
    `);

    expect(result.status, result.output).toBe(1);
    expect(result.output.match(/z-index policy:/g)).toHaveLength(9);
    expect(result.output).toContain(
      '[numeric-literal] "zIndex = 100" declares 100; max is 99',
    );
    expect(result.output).toContain(
      '[String-literal] "zIndex = String(101)" declares 101; max is 99',
    );
    expect(result.output).toContain(
      '[String-literal] "zIndex: String(102)" declares 102; max is 99',
    );
    expect(result.output).toContain(
      '[setProperty-literal] "setProperty(\'z-index\', \'103\')" declares 103; max is 99',
    );
    expect(result.output).toContain(
      '[setProperty-String] "setProperty(\'z-index\', String(104))" declares 104; max is 99',
    );
    expect(result.output).toContain(
      '[setProperty-numeric] "setProperty(\'z-index\', 105)" declares 105; max is 99',
    );
    expect(result.output).toContain(
      `[Z_INDEX-offset] "Z_INDEX.panel + 100" declares ${Z_INDEX.panel + 100}; max is 99`,
    );
    expect(result.output).toContain(
      '[numeric-literal] "zIndex: 106" declares 106; max is 99',
    );
    expect(result.output).toContain(
      '[numeric-literal] "z-index\': 107" declares 107; max is 99',
    );

    expect(result.output).toContain('strict (no exceptions)');
    const ownerCount = result.output.match(
      /Shadow-DOM isolation owners across src: (\d+) file\(s\)/,
    );
    expect(ownerCount).not.toBeNull();
    expect(Number(ownerCount?.[1])).toBeGreaterThan(0);
    expect(result.output).toContain(
      'src/core/ui-kit/shadow-panel.ts',
    );
    expect(result.output).toContain(
      'src/core/ui-kit/workbench.tsx',
    );
    const shadowInventory = result.output.match(
      /Shadow-DOM isolation owners across src:[\s\S]*?Module-local Shadow-DOM users:/,
    )?.[0] ?? '';
    expect(shadowInventory).not.toContain('fixture.ts');
    const sourceReadCounts = Object.values(result.readCounts);
    expect(sourceReadCounts.length).toBeGreaterThan(0);
    expect(result.readCounts['src/modules/file-cabinet-explorer/module.entry.ts']).toBeGreaterThan(0);
    expect(Math.max(...sourceReadCounts)).toBeLessThanOrEqual(2);
  }, 25_000);

  it('keeps the preserved legacy CSS surfaces on coherent menu-safe layers', () => {
    const pdfCss = readFileSync(
      'src/modules/advanced-pdf-editor-enhancements/module.css',
      'utf8',
    );
    const workflowCss = readFileSync(
      'src/modules/workflow-searcher/style.css',
      'utf8',
    );

    expect(pdfCss).toContain('z-index: 10; /* Z_INDEX.panel');
    expect(workflowCss).toContain('z-index: 30; /* Z_INDEX.modal */');
    expect(workflowCss).toContain('z-index: 31; /* Z_INDEX.modal + 1 */');
  });
});
