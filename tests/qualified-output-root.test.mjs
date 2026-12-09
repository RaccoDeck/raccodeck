import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQualifiedWxtConfig, runQualifiedBuild } from '../tools/build-qualified.mjs';
import {
  parseBrowserSmokeArguments,
  parseBuildQualifiedArguments,
  parseVerifyQualifiedArguments,
} from '../tools/qualified-output-root.mjs';

const temporaryRoots = [];

afterEach(() => {
  while (temporaryRoots.length > 0) {
    rmSync(temporaryRoots.pop(), { force: true, recursive: true });
  }
});

describe('qualified build output root', () => {
  it('keeps the existing .output defaults for build, identity verification, and smoke', () => {
    const root = resolve('fixture-repository');

    expect(parseBuildQualifiedArguments(['chrome', 'production'], root)).toMatchObject({
      outputRoot: resolve(root, '.output'),
      buildDirectory: resolve(root, '.output', 'chrome-mv3'),
    });
    expect(parseVerifyQualifiedArguments([], root)).toEqual({
      help: false,
      outputRoot: resolve(root, '.output'),
    });
    expect(parseBrowserSmokeArguments(['firefox', '--require-current'], root)).toMatchObject({
      buildDirectory: resolve(root, '.output', 'firefox-mv2'),
      outputRoot: resolve(root, '.output'),
      reportDirectory: resolve(root, '.local', 'qualification', 'firefox'),
      reportRoot: resolve(root, '.local', 'qualification'),
      requireCurrent: true,
    });
  });

  it('resolves the same isolated root for all three commands', () => {
    const root = resolve('fixture-repository');
    const isolated = resolve(root, '.local', 'field help builds');
    const reports = resolve(root, '.local', 'qualification', 'field help builds');

    expect(parseBuildQualifiedArguments([
      'firefox',
      'internal-staging',
      '--output-root',
      isolated,
    ], root)).toMatchObject({
      outputRoot: isolated,
      buildDirectory: resolve(isolated, 'firefox-mv2-internal-staging'),
    });
    expect(parseVerifyQualifiedArguments(['--output-root', isolated], root)).toEqual({
      help: false,
      outputRoot: isolated,
    });
    expect(parseBrowserSmokeArguments([
      'firefox',
      '--output-root',
      isolated,
      '--profile',
      'internal-staging',
      '--report-root',
      reports,
      '--require-current',
    ], root)).toMatchObject({
      outputRoot: isolated,
      buildDirectory: resolve(isolated, 'firefox-mv2-internal-staging'),
      reportDirectory: resolve(reports, 'firefox-internal-staging'),
      reportRoot: reports,
      requireCurrent: true,
    });
  });

  it('passes the isolated base to WXT and binds budgets and identity to its target directory', async () => {
    const root = resolve('fixture-repository');
    const isolated = resolve(root, '.local', 'field-help-builds');
    const buildExtension = vi.fn(async () => undefined);
    const checkBudgets = vi.fn();
    const checkProjections = vi.fn();
    const writeIdentity = vi.fn();

    const result = await runQualifiedBuild([
      'chrome',
      'internal-staging',
      '--output-root',
      isolated,
    ], {
      buildExtension,
      checkBudgets,
      checkProjections,
      fingerprint: vi.fn(() => 'current-source-fingerprint'),
      log: vi.fn(),
      now: () => new Date('2026-09-10T12:00:00Z'),
      readManifest: vi.fn(() => ({ version: '0.4.0' })),
      writeIdentity,
    }, root);

    const buildDirectory = resolve(isolated, 'chrome-mv3-internal-staging');
    expect(buildExtension).toHaveBeenCalledWith({
      browser: 'chrome',
      mode: 'internal-staging',
      outputRoot: isolated,
      root,
      featureDefaults: 'manifest',
    });
    expect(checkBudgets).toHaveBeenCalledWith(buildDirectory, root);
    expect(writeIdentity).toHaveBeenCalledWith(
      resolve(buildDirectory, 'raccodeck-build.json'),
      expect.stringContaining('"sourceFingerprint": "current-source-fingerprint"'),
    );
    expect(result.buildDirectory).toBe(buildDirectory);
  });

  it('rejects missing, duplicate, and unknown output-root arguments before any work starts', () => {
    expect(() => parseBuildQualifiedArguments([
      'chrome',
      'production',
      '--output-root',
    ])).toThrow('--output-root requires a directory path.');
    expect(() => parseVerifyQualifiedArguments([
      '--output-root',
      'first',
      '--output-root',
      'second',
    ])).toThrow('--output-root may only be provided once.');
    expect(() => parseBrowserSmokeArguments(['chrome', '--unexpected'])).toThrow(
      'Unknown argument: --unexpected',
    );
  });

  it('isolates all-off builds and rejects ambiguous or unknown policies', () => {
    const root = resolve('fixture-repository');
    expect(() => parseBuildQualifiedArguments(['chrome', 'production', '--feature-defaults', 'off'], root))
      .toThrow('All-off builds require an isolated');
    expect(parseBuildQualifiedArguments(['chrome', 'production', '--feature-defaults', 'off',
      '--output-root', '.local/portable-builds'], root)).toMatchObject({ featureDefaults: 'off' });
    expect(parseBrowserSmokeArguments(['chrome', '--feature-defaults', 'off'], root))
      .toMatchObject({ featureDefaults: 'off' });
    for (const invalid of [[], ['on'], ['off', '--feature-defaults', 'manifest']]) {
      expect(() => parseBuildQualifiedArguments(['chrome', 'production', '--feature-defaults', ...invalid], root))
        .toThrow('--feature-defaults');
    }
  });

  it.each(['manifest', 'off'])('injects %s into all real build configurations without replacing other defines', (featureDefaults) => {
    const options = { browser: 'chrome', mode: 'production', outputRoot: '.local/builds', root: '.', featureDefaults };
    const wxt = createQualifiedWxtConfig(options);
    for (const name of ['background', 'content', 'options', 'popup']) {
      const config = { define: { __NSP_NETSUITE_BUILD_PROFILE__: '"production"' } };
      const capturedBySecondaryEsmBuild = config;
      wxt.hooks['vite:build:extendConfig']([{ name }], config);
      expect(capturedBySecondaryEsmBuild.define.__RACCODECK_FEATURE_DEFAULTS__).toBe(JSON.stringify(featureDefaults));
      expect(config.define.__NSP_NETSUITE_BUILD_PROFILE__).toBe('"production"');
    }
    expect(wxt).toMatchObject({ browser: 'chrome', mode: 'production', outDir: '.local/builds', root: '.' });
  });

  it('does not overwrite the working build through its permitted local junction target', () => {
    const root = mkdtempSync(resolve(tmpdir(), 'raccodeck-portable-root-'));
    temporaryRoots.push(root);
    const workingOutput = resolve(root, '.local', 'working-output');
    mkdirSync(workingOutput, { recursive: true });
    symlinkSync(workingOutput, resolve(root, '.output'), process.platform === 'win32' ? 'junction' : 'dir');
    expect(() => parseBuildQualifiedArguments(['chrome', 'production', '--feature-defaults', 'off',
      '--output-root', workingOutput], root)).toThrow('All-off builds require an isolated');
  });

  it('records the all-off policy only after its isolated build and budgets succeed', async () => {
    const root = resolve('fixture-repository');
    const buildExtension = vi.fn(async () => undefined);
    const writeIdentity = vi.fn();
    const result = await runQualifiedBuild(['chrome', 'production', '--feature-defaults', 'off',
      '--output-root', '.local/portable-builds'], {
      buildExtension, writeIdentity, checkProjections: vi.fn(), checkBudgets: vi.fn(),
      fingerprint: () => 'source', readManifest: () => ({ version: '0.4.0' }), log: vi.fn(),
    }, root);
    expect(buildExtension).toHaveBeenCalledWith(expect.objectContaining({ featureDefaults: 'off' }));
    expect(result.identity.featureDefaults).toBe('off');
    expect(writeIdentity).toHaveBeenCalledWith(expect.any(String), expect.stringContaining('"featureDefaults": "off"'));
  });

  it('rejects broad, source, repository-metadata, and external output roots', () => {
    const root = resolve('fixture-repository');
    for (const unsafeRoot of ['.', 'src', '.git', '..', resolve(root, '..', 'outside')]) {
      expect(() => parseBuildQualifiedArguments([
        'chrome',
        'production',
        '--output-root',
        unsafeRoot,
      ], root), unsafeRoot).toThrow('--output-root must be a strict descendant of .local.');
    }
    expect(() => parseBrowserSmokeArguments([
      'chrome',
      '--report-root',
      '.local',
    ], root)).toThrow('--report-root must be a strict descendant of .local.');
  });

  it('rejects output and report paths that escape through a junction or symbolic link', () => {
    const root = mkdtempSync(resolve(tmpdir(), 'nsp-qualified-root-'));
    const outside = mkdtempSync(resolve(tmpdir(), 'nsp-qualified-outside-'));
    temporaryRoots.push(root, outside);
    mkdirSync(resolve(root, '.local'), { recursive: true });
    symlinkSync(
      outside,
      resolve(root, '.local', 'escape'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    expect(() => parseBuildQualifiedArguments([
      'firefox',
      'production',
      '--output-root',
      '.local/escape/builds',
    ], root)).toThrow('resolves outside .local through a symbolic link or junction.');
    expect(() => parseBrowserSmokeArguments([
      'firefox',
      '--report-root',
      '.local/escape/reports',
    ], root)).toThrow('resolves outside .local through a symbolic link or junction.');

    const outputRoot = resolve(root, '.local', 'builds');
    const reportRoot = resolve(root, '.local', 'reports');
    mkdirSync(outputRoot, { recursive: true });
    mkdirSync(reportRoot, { recursive: true });
    symlinkSync(
      outside,
      resolve(outputRoot, 'chrome-mv3'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    symlinkSync(
      outside,
      resolve(reportRoot, 'chrome'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    expect(() => parseBuildQualifiedArguments([
      'chrome',
      'production',
      '--output-root',
      outputRoot,
    ], root)).toThrow('Qualified build directory resolves outside its output root');
    expect(() => parseBrowserSmokeArguments([
      'chrome',
      '--report-root',
      reportRoot,
    ], root)).toThrow('Qualification report directory resolves outside its report root');
  });
});
