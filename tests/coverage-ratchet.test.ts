import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const script = join(process.cwd(), 'tools', 'check-coverage-ratchet.mjs');

function fixture(threshold = 80, actual = 85) {
  const root = mkdtempSync(join(tmpdir(), 'nsp-coverage-'));
  const summaryPath = join(root, 'coverage-summary.json');
  const baselinePath = join(root, 'coverage-baseline.json');
  const scopePath = join(root, 'coverage-scope.json');
  const metrics = ['lines', 'branches', 'functions', 'statements'];
  writeFileSync(summaryPath, JSON.stringify({
    total: Object.fromEntries(metrics.map((metric) => [metric, { pct: actual }])),
  }));
  writeFileSync(baselinePath, JSON.stringify({
    version: 1,
    scope: ['fixture/a.ts', 'fixture/b.ts'],
    thresholds: Object.fromEntries(metrics.map((metric) => [metric, threshold])),
  }));
  writeFileSync(scopePath, JSON.stringify({
    version: 1,
    include: ['fixture/a.ts', 'fixture/b.ts'],
  }));
  return { baselinePath, scopePath, summaryPath };
}

describe('coverage ratchet', () => {
  it('passes when every current percentage meets the baseline', () => {
    const paths = fixture(80, 85);
    const result = spawnSync(process.execPath, [
      script,
      paths.summaryPath,
      paths.baselinePath,
      paths.scopePath,
    ], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Coverage ratchet passed');
  });

  it('fails and names metrics below the baseline', () => {
    const paths = fixture(90, 85);
    const result = spawnSync(process.execPath, [
      script,
      paths.summaryPath,
      paths.baselinePath,
      paths.scopePath,
    ], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('lines: 85% < 90%');
  });

  it('fails when the committed baseline scope drifts from the shared scope', () => {
    const paths = fixture();
    const baseline = JSON.parse(readFileSync(paths.baselinePath, 'utf8'));
    baseline.scope = ['fixture/a.ts'];
    writeFileSync(paths.baselinePath, JSON.stringify(baseline));

    const result = spawnSync(process.execPath, [
      script,
      paths.summaryPath,
      paths.baselinePath,
      paths.scopePath,
    ], { encoding: 'utf8' });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Coverage scope drift detected');
    expect(result.stderr).toContain('fixture/b.ts');
  });

  it('updates thresholds and replaces stale scope from the shared scope only through the explicit flag', () => {
    const paths = fixture(80, 87.129);
    const staleBaseline = JSON.parse(readFileSync(paths.baselinePath, 'utf8'));
    staleBaseline.scope = ['legacy.ts'];
    writeFileSync(paths.baselinePath, JSON.stringify(staleBaseline));
    const result = spawnSync(
      process.execPath,
      [script, paths.summaryPath, paths.baselinePath, paths.scopePath, '--update'],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    const baseline = JSON.parse(readFileSync(paths.baselinePath, 'utf8'));
    expect(baseline.scope).toEqual(['fixture/a.ts', 'fixture/b.ts']);
    expect(baseline.thresholds.lines).toBe(87.12);
  });
});
