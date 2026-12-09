import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { moduleCatalog } from '../src/composition/module-catalog';
import type { ModuleDefinitionV1 } from '../src/platform/contracts/module-definition';
import { fingerprintPaths } from '../tools/qualification-fingerprint.mjs';
import { buildReviewCoverage, isReviewInputPath, renderReviewCoverage, validateReviewIndex } from '../tools/standardization-review';

const definitions = [
  { manifest: { id: 'alpha', groupKey: 'qol' }, status: 'experimental' },
  { manifest: { id: 'beta', groupKey: 'qol' }, status: 'experimental' },
  { manifest: { id: 'old', groupKey: 'qol' }, status: 'absorbed', absorbedBy: 'alpha' },
] as ModuleDefinitionV1[];
const fingerprint = 'a'.repeat(64);
const io = { exists: () => true, fingerprint: () => fingerprint };
const fixtureParent = resolve('.local/qualification/standardization-g1/test-fixtures');
const fixtureRoots: string[] = [];

function createFiles() {
  mkdirSync(fixtureParent, { recursive: true });
  const root = mkdtempSync(resolve(fixtureParent, 'receipt-'));
  fixtureRoots.push(root);
  for (const directory of ['src/modules/alpha', 'tests', 'docs']) mkdirSync(resolve(root, directory), { recursive: true });
  writeFileSync(resolve(root, 'src/modules/alpha/module.entry.ts'), 'export const value = 1;\n');
  writeFileSync(resolve(root, 'tests/alpha.test.ts'), 'fixture passed\n');
  writeFileSync(resolve(root, 'docs/checkpoint.md'), '# Reviewed source\n');
  writeFileSync(resolve(root, 'docs/proof.json'), '{"passed":true}\n');
  return root;
}

function fileIo(root: string) {
  return {
    exists: (path: string) => existsSync(resolve(root, path)),
    fingerprint: (paths: string[]) => fingerprintPaths(root, paths),
  };
}

function v2Source(root: string) {
  return {
    source: { kind: 'revision', revision: '515a4a53c711bab1a966f7f7b43b41e77a057510' },
    checkpoint: {
      path: 'docs/checkpoint.md', fingerprint: fingerprintPaths(root, ['docs/checkpoint.md']), recordedAt: '2026-09-12T12:00:00Z',
    },
  };
}

function v2Verification(root: string) {
  return {
    sourceInputs: ['src/modules/alpha', 'tests/alpha.test.ts'],
    sourceFingerprint: fingerprintPaths(root, ['src/modules/alpha', 'tests/alpha.test.ts']),
    evidence: ['docs/checkpoint.md', 'docs/proof.json'],
    evidenceFingerprint: fingerprintPaths(root, ['docs/checkpoint.md', 'docs/proof.json']),
    verifiedAt: '2026-09-13T12:00:00Z',
  };
}

function v2Stage(root: string, status = 'completed') {
  return { status, dimensions: ['behavior', 'lifecycle'], summary: 'The bounded source analysis was recorded.', provenance: v2Source(root) };
}

function v2Index(root: string): any {
  return { schemaVersion: 2, reviews: [{ featureId: 'alpha', stages: { analysis: v2Stage(root), implementation: {
    ...v2Stage(root, 'in-progress'), dimensions: ['behavior'],
    summary: 'The correction is in progress; this does not describe whether the historical feature exists.',
  } } }] };
}

afterEach(() => {
  for (const root of fixtureRoots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('definition-derived standardization coverage', () => {
  it('keeps analysis, implementation, evidence and acceptance independent', () => {
    const value = {
      schemaVersion: 2,
      reviews: [{
        featureId: 'alpha',
        stages: {
          analysis: {
            status: 'completed', dimensions: ['behavior', 'lifecycle'],
            summary: 'A bounded source analysis was recorded.',
            provenance: { source: { kind: 'revision', revision: '515a4a53c711bab1a966f7f7b43b41e77a057510' }, checkpoint: {
              path: 'docs/checkpoint.md', fingerprint, recordedAt: '2026-09-12T12:00:00Z',
            } },
          },
          implementation: {
            status: 'in-progress', dimensions: ['behavior'],
            summary: 'The correction is in progress; this does not describe whether the historical feature exists.',
            provenance: { source: { kind: 'revision', revision: '515a4a53c711bab1a966f7f7b43b41e77a057510' }, checkpoint: {
              path: 'docs/checkpoint.md', fingerprint, recordedAt: '2026-09-12T12:00:00Z',
            } },
          },
        },
      }],
    } as any;
    const row = buildReviewCoverage(definitions, value, io)[0] as any;
    expect(row.stages.analysis).toMatchObject({ status: 'completed', currency: 'reported', dimensions: ['behavior', 'lifecycle'] });
    expect(row.stages.implementation).toMatchObject({ status: 'in-progress', currency: 'reported', dimensions: ['behavior'] });
    expect(row.stages.evidence).toEqual({ status: 'unknown', currency: 'unknown', dimensions: [] });
    expect(row.stages.acceptance).toEqual({ status: 'unknown', currency: 'unknown', dimensions: [] });
  });
  it('requires dated source-linked provenance and a revisit condition for provisional acceptance', () => {
    const root = createFiles();
    for (const status of ['in-progress', 'partial']) {
      const boundedAnalysis = v2Index(root);
      boundedAnalysis.reviews[0].stages.analysis.status = status;
      expect(() => validateReviewIndex(boundedAnalysis, definitions)).not.toThrow();
    }
    const missingProvenance = v2Index(root);
    delete missingProvenance.reviews[0].stages.analysis.provenance;
    expect(() => validateReviewIndex(missingProvenance, definitions)).toThrow('provenance');
    const missingIdentity = v2Index(root);
    delete missingIdentity.reviews[0].stages.analysis.provenance.source;
    expect(() => validateReviewIndex(missingIdentity, definitions)).toThrow('source identity');
    for (const recordedAt of [undefined, 'not-a-date']) {
      const invalidDate = v2Index(root);
      invalidDate.reviews[0].stages.analysis.provenance.checkpoint.recordedAt = recordedAt;
      expect(() => validateReviewIndex(invalidDate, definitions)).toThrow('checkpoint provenance');
    }

    const provisional = v2Index(root);
    provisional.reviews[0].stages.acceptance = { ...v2Stage(root, 'provisional'), dimensions: ['behavior'] };
    expect(() => validateReviewIndex(provisional, definitions)).toThrow('revisit');
    provisional.reviews[0].stages.acceptance.revisitCondition = 'Repeat installed-extension UAT after the destination artifact is rebuilt.';
    expect(() => validateReviewIndex(provisional, definitions)).not.toThrow();
  });
  it('marks a current claim stale when either a source input or checkpoint evidence changes or disappears', () => {
    const root = createFiles();
    const value = v2Index(root);
    value.reviews[0].stages.analysis.verification = v2Verification(root);
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('current');

    writeFileSync(resolve(root, 'src/modules/alpha/module.entry.ts'), 'export const value = 2;\n');
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
    writeFileSync(resolve(root, 'src/modules/alpha/module.entry.ts'), 'export const value = 1;\n');
    rmSync(resolve(root, 'tests/alpha.test.ts'));
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
    writeFileSync(resolve(root, 'tests/alpha.test.ts'), 'fixture passed\n');
    writeFileSync(resolve(root, 'docs/proof.json'), '{"passed":false}\n');
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
    writeFileSync(resolve(root, 'docs/proof.json'), '{"passed":true}\n');
    rmSync(resolve(root, 'docs/proof.json'));
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
    writeFileSync(resolve(root, 'docs/proof.json'), '{"passed":true}\n');
    writeFileSync(resolve(root, 'docs/checkpoint.md'), '# Success withdrawn\n');
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
    rmSync(resolve(root, 'docs/checkpoint.md'));
    expect(buildReviewCoverage(definitions, value, fileIo(root))[0].stages.analysis.currency).toBe('stale');
  });
  it('discovers additions and absorbed removals from canonical definitions and rejects unknown or duplicate IDs', () => {
    const root = createFiles();
    const empty = { schemaVersion: 2, reviews: [] } as any;
    const withGamma = [...definitions, { manifest: { id: 'gamma', groupKey: 'qol' }, status: 'experimental' }] as ModuleDefinitionV1[];
    expect(buildReviewCoverage(withGamma, empty, fileIo(root)).map((row) => row.id)).toEqual(['alpha', 'beta', 'gamma']);
    const betaAbsorbed = withGamma.map((definition) => definition.manifest.id === 'beta'
      ? { ...definition, status: 'absorbed' as const, absorbedBy: 'alpha' }
      : definition);
    expect(buildReviewCoverage(betaAbsorbed, empty, fileIo(root)).map((row) => row.id)).toEqual(['alpha', 'gamma']);

    const unknown = v2Index(root); unknown.reviews[0].featureId = 'missing';
    expect(() => validateReviewIndex(unknown, definitions)).toThrow('Unknown, duplicate, absorbed');
    const duplicate = v2Index(root); duplicate.reviews.push(duplicate.reviews[0]);
    expect(() => validateReviewIndex(duplicate, definitions)).toThrow('Unknown, duplicate, absorbed');
    const absorbed = v2Index(root); absorbed.reviews[0].featureId = 'old';
    expect(() => validateReviewIndex(absorbed, definitions)).toThrow('Unknown, duplicate, absorbed');
  });
  it('does not infer analysis, evidence or acceptance from README, tests or implementation files', () => {
    const root = createFiles();
    writeFileSync(resolve(root, 'src/modules/alpha/README.md'), '# Alpha\n');
    const value = v2Index(root);
    delete value.reviews[0].stages.analysis;
    value.reviews[0].stages.implementation.status = 'delivered';
    const row = buildReviewCoverage(definitions, value, fileIo(root))[0];
    expect(row.documented).toBe(true);
    expect(row.stages.analysis.status).toBe('unknown');
    expect(row.stages.evidence.status).toBe('unknown');
    expect(row.stages.acceptance.status).toBe('unknown');
  });
  it('keeps historical reported evidence distinct from a current rerun receipt', () => {
    const root = createFiles();
    const reported = v2Index(root);
    reported.reviews[0].stages.evidence = {
      ...v2Stage(root, 'reported'), dimensions: ['evidence'],
      summary: 'Tests were reported at the source checkpoint and were not rerun.',
    };
    expect(buildReviewCoverage(definitions, reported, fileIo(root))[0].stages.evidence.currency).toBe('reported');

    const current = v2Index(root);
    current.reviews[0].stages.evidence = {
      ...v2Stage(root, 'verified'), dimensions: ['evidence'], verification: v2Verification(root),
      summary: 'The scoped checks were rerun against these exact inputs.',
    };
    const currentRows = buildReviewCoverage(definitions, current, fileIo(root));
    expect(currentRows[0].stages.evidence.currency).toBe('current');
    const currentOutput = renderReviewCoverage(currentRows);
    expect(currentOutput).toContain('Historical provenance: source revision `515a4a53c711bab1a966f7f7b43b41e77a057510`');
    expect(currentOutput).toContain('checkpoint `docs/checkpoint.md` recorded 2026-09-12T12:00:00Z');
    expect(currentOutput).toContain(`Current verification: 2026-09-13T12:00:00Z; source \`${v2Verification(root).sourceFingerprint}\` over \`src/modules/alpha\`, \`tests/alpha.test.ts\``);
    expect(currentOutput).toContain(`evidence \`${v2Verification(root).evidenceFingerprint}\` over \`docs/checkpoint.md\`, \`docs/proof.json\``);
    expect(renderReviewCoverage(buildReviewCoverage(definitions, reported, fileIo(root)))).toContain('reported; not a current rerun');
  });
  it('dates current WIP snapshots separately and permits an honest historical fingerprint with unknown inputs', () => {
    const root = createFiles();
    const currentWip = v2Index(root);
    currentWip.reviews[0].stages.implementation.provenance.source = {
      kind: 'fingerprint', inputs: ['src/modules/alpha'], fingerprint: fingerprintPaths(root, ['src/modules/alpha']),
    };
    expect(() => validateReviewIndex(currentWip, definitions)).toThrow('source identity');
    currentWip.reviews[0].stages.implementation.provenance.source.observedAt = '2026-09-13';
    expect(() => validateReviewIndex(currentWip, definitions)).not.toThrow();

    const historical = v2Index(root);
    historical.reviews[0].stages.evidence = {
      ...v2Stage(root, 'reported'), dimensions: ['evidence'], summary: 'A frozen-source run was reported historically.',
      provenance: {
        ...v2Source(root),
        source: { kind: 'reported-fingerprint', fingerprint: 'c'.repeat(64), inputs: 'unknown', reportedAt: '2026-09-12' },
      },
    };
    expect(validateReviewIndex(historical, definitions)).toBeUndefined();
    expect(renderReviewCoverage(buildReviewCoverage(definitions, historical, fileIo(root))))
      .toContain(`reported source fingerprint \`${'c'.repeat(64)}\` (inputs unknown; reported 2026-09-12)`);
  });
  it('uses CompatibilityEvidenceV1 directly and does not promote a unit fixture to browser or account proof', () => {
    const root = createFiles();
    const value = v2Index(root);
    value.reviews[0].stages.evidence = {
      ...v2Stage(root, 'verified'), dimensions: ['evidence'], verification: v2Verification(root),
      summary: 'A local unit fixture passed.',
      compatibilityEvidence: {
        schemaVersion: 1, id: 'alpha-unit', featureIds: ['alpha'], browser: 'chrome', browserVersion: 'fixture',
        environment: 'unit-fixture', pageProfile: 'synthetic', scenario: 'coexistence',
        sourceFingerprint: 'a'.repeat(64), bundleFingerprint: 'b'.repeat(64), recordedAt: '2026-09-13T12:00:00Z',
        result: 'passed', artifact: 'docs/checkpoint.md',
      },
    };
    const output = renderReviewCoverage(buildReviewCoverage(definitions, value, fileIo(root)));
    expect(output).toContain('CompatibilityEvidenceV1: unit-fixture/chrome');
    expect(output).toContain('Unit fixtures do not establish browser or NetSuite account qualification.');

    value.reviews[0].stages.evidence.browserClaim = { passed: true };
    expect(() => validateReviewIndex(value, definitions)).toThrow('evidence stage');
  });
  it('validates paths and renders deterministic output regardless of catalog and review order', () => {
    const root = createFiles();
    for (const path of ['C:/private.txt', '/src/module', 'src/../private', '.local/report.json', 'src/.env', 'docs//report.md', 'src', 'src\\module']) {
      expect(isReviewInputPath(path), path).toBe(false);
    }
    expect(isReviewInputPath('src/modules/alpha')).toBe(true);

    const value = v2Index(root);
    value.reviews.push({ featureId: 'beta', paused: true, stages: { analysis: { ...v2Stage(root), dimensions: ['ux'] } } });
    const first = renderReviewCoverage(buildReviewCoverage(definitions, value, fileIo(root)));
    const second = renderReviewCoverage(buildReviewCoverage([...definitions].reverse(), { ...value, reviews: [...value.reviews].reverse() }, fileIo(root)));
    expect(second).toBe(first);
    expect(first).toContain('| beta | qol | yes |');
  });
  it('does not infer public qualification from unpublished internal reviews', () => {
    const projectRoot = process.cwd();
    const value = JSON.parse(readFileSync(resolve(projectRoot, 'config/standardization-reviews.json'), 'utf8'));
    expect(value).toEqual({ schemaVersion: 2, reviews: [] });
    const rows = buildReviewCoverage(moduleCatalog, value, {
      exists: (path) => existsSync(resolve(projectRoot, path)),
      fingerprint: () => { throw new Error('Unpublished review evidence must not be consulted.'); },
    });
    expect(rows).toHaveLength(moduleCatalog.filter((definition) => definition.status !== 'absorbed').length);
    expect(rows.every((row) => Object.values(row.stages).every((stage) =>
      stage.status === 'unknown' && stage.currency === 'unknown'))).toBe(true);
    expect(renderReviewCoverage(rows)).toContain('0 current stage receipts');
  });
});
