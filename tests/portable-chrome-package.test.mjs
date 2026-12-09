import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILD_MATRIX } from '../tools/verify-build-matrix.mjs';
import { sourceFingerprint } from '../tools/qualification-fingerprint.mjs';
import { inspectPortableBuildPath, packagePortableChrome, parsePortableChromeArguments, preflightPortableBuild } from '../tools/package-portable-chrome.mjs';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, readFileSync: vi.fn(actual.readFileSync), readdirSync: vi.fn(actual.readdirSync) };
});

const roots = [];
const spec = BUILD_MATRIX.find((entry) => entry.browser === 'chrome' && entry.profile === 'production');

function write(root, path, contents) {
  const target = join(root, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents);
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'raccodeck-portable-test-'));
  roots.push(root);
  for (const path of ['src', 'entrypoints', 'modules', 'public']) mkdirSync(join(root, path));
  write(root, 'package.json', JSON.stringify({ name: 'raccodeck', version: '0.4.0' }));
  write(root, 'package-lock.json', '{}');
  write(root, 'wxt.config.ts', 'export default {};');
  write(root, 'tools/page-write-raw-plugin.mjs', 'export const fixture = "page-write";');
  write(root, 'tools/fsm-portable-plugin.mjs', 'export const fixture = "fsm";');
  write(root, 'LICENSE', 'MIT\nCopyright (c) Historical Attribution\n');
  write(root, 'PRIVACY.md', '# Privacy\nNo account data in this fixture.\n');
  write(root, 'docs/guides/CHROME_PORTABLE_GUIDE.md', '# RaccoDeck\nEnglish guide.\n');
  for (const name of ['inline-ui-qol', 'navigation-platform-role', 'record-fields', 'scripts-admin-files', 'search-export-suiteql']) {
    write(root, `docs/guides/${name}.md`, '# Public usage fixture\n');
  }
  const outputRoot = join(root, '.local', 'portable', 'builds');
  const buildDirectory = join(outputRoot, 'chrome-mv3');
  const manifest = {
    manifest_version: 3,
    name: '__MSG_appName__',
    description: '__MSG_appDescription__',
    version: '0.4.0',
    minimum_chrome_version: '135',
    default_locale: 'en',
    icons: { 16: 'icon/16.png' },
    background: { service_worker: 'background.js' },
    action: { default_popup: 'popup.html' },
    side_panel: { default_path: 'sidepanel.html' },
    options_ui: { open_in_tab: true, page: 'options.html' },
    permissions: [...spec.permissions],
    optional_permissions: [...spec.optionalPermissions],
    host_permissions: [spec.hostPattern],
    content_scripts: [
      {
        all_frames: true,
        js: ['content-scripts/content.js'],
        matches: [spec.hostPattern],
        exclude_matches: ['/help/helpcenter/*', '/suiteanswers/*'].map((path) => spec.hostPattern.replace(/\/\*$/, path)),
        run_at: 'document_start',
      },
      {
        all_frames: true,
        js: ['content-scripts/help.js'],
        matches: [
          ...['/help/helpcenter/*', '/suiteanswers/*'].map((path) => spec.hostPattern.replace(/\/\*$/, path)),
          'https://docs.oracle.com/en/cloud/saas/netsuite/*',
        ],
        run_at: 'document_idle',
      },
    ],
    web_accessible_resources: [{ matches: [spec.hostPattern], resources: ['content-scripts/esm/*'] }],
  };
  const identity = {
    schemaVersion: 1, browser: 'chrome', mode: 'production', version: '0.4.0',
    sourceFingerprint: sourceFingerprint(root), builtAt: '2026-09-11T12:00:00.000Z', featureDefaults: 'off',
  };
  const entries = {
    'manifest.json': JSON.stringify(manifest),
    'raccodeck-build.json': JSON.stringify(identity),
    'background.js': 'void 0;',
    'content-scripts/content.js': 'import("content-scripts/esm/content.js");',
    'content-scripts/help.js': 'void 0;',
    'content-scripts/esm/content.js': 'export {};',
    'content-scripts/esm/chunks/runtime.js': 'import("./feature.js");',
    'content-scripts/esm/chunks/feature.js': 'export {};',
    'popup.html': '<!doctype html>', 'options.html': '<!doctype html>', 'sidepanel.html': '<!doctype html>',
    'icon/16.png': 'synthetic-png',
    '_locales/en/messages.json': JSON.stringify({ appName: { message: 'RaccoDeck' }, appDescription: { message: 'NetSuite tools' } }),
  };
  for (const [path, bytes] of Object.entries(entries)) write(buildDirectory, path, bytes);
  const packageRoot = join(root, '.local', 'portable', 'delivery');
  return { root, outputRoot, packageRoot, buildDirectory, manifest, identity, entries };
}

afterEach(() => {
  vi.clearAllMocks();
  while (roots.length) {
    const root = roots.pop();
    // Only independently allocated fixture directories are removed, never project outputs.
    if (!relative(tmpdir(), root).startsWith('raccodeck-portable-test-')) throw new Error('Unsafe fixture cleanup.');
    rmSync(root, { recursive: true, force: true });
  }
});

describe('portable Chrome delivery', () => {
  it('wraps exactly the validated build bytes, English guide, original license/privacy and checksums', async () => {
    const input = fixture();
    write(input.root, '.output/chrome-mv3/keep.txt', 'owner build');
    write(input.root, '.output/packages/keep.zip', 'owner package');
    write(input.root, 'src/private-note.txt', 'source must not be copied');
    input.identity.sourceFingerprint = sourceFingerprint(input.root);
    write(input.buildDirectory, 'raccodeck-build.json', JSON.stringify(input.identity));
    input.entries['raccodeck-build.json'] = JSON.stringify(input.identity);
    const result = await packagePortableChrome(input);
    const bytes = readFileSync(result.archivePath);
    const zip = await JSZip.loadAsync(bytes);
    const expected = Object.keys(input.entries).map((path) => `chrome-extension/${path}`)
      .concat(['START-HERE.txt', 'USER-GUIDE.txt', 'LICENSE.txt', 'PRIVACY.txt', 'PACKAGE-INFO.json', 'SHA256SUMS.txt']).sort();
    expect(Object.keys(zip.files)).toEqual(expected);
    expect(result.archivePath.endsWith('raccodeck-0.4.0-chrome-portable.zip')).toBe(true);
    for (const [path, value] of Object.entries(input.entries)) {
      expect(await zip.file(`chrome-extension/${path}`).async('nodebuffer')).toEqual(Buffer.from(value));
      expect(readFileSync(join(result.extensionDirectory, path))).toEqual(Buffer.from(value));
    }
    expect(await zip.file('USER-GUIDE.txt').async('nodebuffer')).toEqual(readFileSync(join(input.root, 'docs/guides/CHROME_PORTABLE_GUIDE.md')));
    expect(await zip.file('LICENSE.txt').async('nodebuffer')).toEqual(readFileSync(join(input.root, 'LICENSE')));
    expect(await zip.file('PRIVACY.txt').async('nodebuffer')).toEqual(readFileSync(join(input.root, 'PRIVACY.md')));
    const start = await zip.file('START-HERE.txt').async('string');
    expect(start).toContain('Load unpacked');
    expect(start).toContain('All features start OFF on a fresh installation');
    expect(start).toContain('Existing or imported preferences are preserved');
    expect(JSON.parse(await zip.file('PACKAGE-INFO.json').async('string'))).toMatchObject({
      version: '0.4.0', browser: 'chrome', hostProfile: 'production', featureDefaults: 'off',
      sourceFingerprint: input.identity.sourceFingerprint, freshInstallationOnly: true,
    });
    expect(await zip.file('SHA256SUMS.txt').async('string')).toContain('  chrome-extension/manifest.json\n');
    expect(readFileSync(`${result.archivePath}.sha256`, 'utf8')).toBe(`${result.archiveSha256}  raccodeck-0.4.0-chrome-portable.zip\n`);
    expect(readFileSync(join(input.root, '.output/chrome-mv3/keep.txt'), 'utf8')).toBe('owner build');
    expect(readFileSync(join(input.root, '.output/packages/keep.zip'), 'utf8')).toBe('owner package');
  });

  it('creates deterministic archives in separate fresh destinations without paths or generation timestamps', async () => {
    const input = fixture();
    const first = await packagePortableChrome(input);
    const second = await packagePortableChrome({ ...input, packageRoot: `${input.packageRoot}-second` });
    expect(readFileSync(first.archivePath)).toEqual(readFileSync(second.archivePath));
    expect(first.archiveSha256).toBe(second.archiveSha256);
    const info = readFileSync(join(first.packageRoot, 'PACKAGE-INFO.json'), 'utf8');
    expect(info).not.toContain(input.root);
    expect(info).not.toContain('generatedAt');
  });

  it.each([
    ['missing policy', { featureDefaults: undefined }, /feature|policy/i],
    ['legacy manifest defaults', { featureDefaults: 'manifest' }, /feature|policy/i],
    ['default-on policy', { featureDefaults: 'on' }, /feature|policy/i],
    ['stale source', { sourceFingerprint: '0'.repeat(64) }, /stale source/],
    ['wrong browser', { browser: 'firefox' }, /wrong browser/],
    ['wrong profile', { mode: 'internal-staging' }, /host profile/],
    ['wrong version', { version: '0.3.0' }, /version mismatch/],
    ['bad schema', { schemaVersion: 2 }, /missing build identity/],
    ['bad timestamp', { builtAt: 'yesterday' }, /invalid build timestamp/],
  ])('rejects %s without creating a delivery', async (_name, changes, expected) => {
    const input = fixture();
    write(input.buildDirectory, 'raccodeck-build.json', JSON.stringify({ ...input.identity, ...changes }));
    await expect(packagePortableChrome(input)).rejects.toThrow(expected);
    expect(() => readdirSync(input.packageRoot)).toThrow();
  });

  it.each([
    ['wrong host', { host_permissions: ['https://*.netsuite-staging.com/*'] }, /host_permissions must be exactly/],
    ['wrong manifest version', { version: '0.3.0' }, /manifest version must match package version/],
    ['wrong browser manifest', { manifest_version: 2 }, /manifest_version must be 3/],
    ['broad permission', { permissions: [...spec.permissions, 'tabs'] }, /forbidden broad permission/],
  ])('validates embedded manifest: %s', async (_name, changes, expected) => {
    const input = fixture();
    write(input.buildDirectory, 'manifest.json', JSON.stringify({ ...input.manifest, ...changes }));
    await expect(packagePortableChrome(input)).rejects.toThrow(expected);
  });

  it.each(['.env.test', 'assets/credentials.json', 'assets/session.log', 'src/entry.js', 'profiles/cookies.json', 'screenshots/page.png', 'settings.json', 'node_modules/index.js', 'guide/screenshots/raw.png', 'guide/screenshots/capture.svg', 'guide/screenshots/nested/options-redwood-redacted.svg', 'guide/screenshots/options-redwood-redacted.png'])('rejects %s BEFORE reading any file contents', async (path) => {
    const input = fixture();
    write(input.buildDirectory, path, 'synthetic excluded value, not a credential');
    vi.mocked(readFileSync).mockClear();
    await expect(packagePortableChrome(input)).rejects.toThrow(/forbidden|Unexpected|Unsafe/i);
    expect(readFileSync).not.toHaveBeenCalled();
  });

  it('includes only the four exact approved public guide vector illustrations', async () => {
    const input = fixture();
    const illustrations = [
      'guide/screenshots/command-center-redacted.svg',
      'guide/screenshots/field-option-inspector-redacted.svg',
      'guide/screenshots/options-redwood-redacted.svg',
      'guide/screenshots/uat-checklist-redacted.svg',
    ];
    const vector = '<svg xmlns="http://www.w3.org/2000/svg"><title>Synthetic public guide illustration</title></svg>';
    for (const path of illustrations) write(input.buildDirectory, path, vector);
    const result = await packagePortableChrome(input);
    const zip = await JSZip.loadAsync(readFileSync(result.archivePath));
    for (const path of illustrations) {
      expect(await zip.file(`chrome-extension/${path}`).async('string')).toBe(vector);
    }
    expect(Object.keys(zip.files).filter((path) => path.includes('/screenshots/'))).toEqual(illustrations.map((path) => `chrome-extension/${path}`));
  });

  it('rejects directory junctions before reading their target', async () => {
    const input = fixture();
    const outside = join(input.root, 'linked-fixture');
    mkdirSync(outside);
    write(outside, 'index.js', 'synthetic outside');
    symlinkSync(outside, join(input.buildDirectory, 'assets'), 'junction');
    vi.mocked(readFileSync).mockClear();
    await expect(packagePortableChrome(input)).rejects.toThrow(/Symbolic links/);
    expect(readFileSync).not.toHaveBeenCalled();
  });

  it('detects case collisions during name-only preflight', () => {
    const input = fixture();
    // Duplicate enumeration models the case-folding collision on case-insensitive Windows.
    vi.mocked(readdirSync).mockReturnValueOnce(['background.js', 'background.js']);
    vi.mocked(readFileSync).mockClear();
    expect(() => preflightPortableBuild(input.buildDirectory)).toThrow(/Case-insensitive build path collision/);
    expect(readFileSync).not.toHaveBeenCalled();
  });

  it.each(['../escape.js', 'C:/escape.js', '/escape.js', 'assets/CON.js', 'assets/file.js ', 'assets/file..', 'assets\\escape.js', 'assets/private.pem'])('rejects unsafe portable path %s', (path) => {
    expect(() => inspectPortableBuildPath(path)).toThrow();
  });

  it('refuses existing destinations and preserves their bytes', async () => {
    const input = fixture();
    write(input.packageRoot, 'keep.txt', 'keep exactly');
    await expect(packagePortableChrome(input)).rejects.toThrow(/already exists/);
    expect(readFileSync(join(input.packageRoot, 'keep.txt'), 'utf8')).toBe('keep exactly');
    expect(readdirSync(input.packageRoot)).toEqual(['keep.txt']);
  });

  it('requires explicit disjoint isolated paths and rejects unknown or duplicated arguments', () => {
    const input = fixture();
    const args = ['--output-root', input.outputRoot, '--package-root', input.packageRoot];
    expect(parsePortableChromeArguments(args, input.root)).toEqual({ root: input.root, outputRoot: input.outputRoot, packageRoot: input.packageRoot });
    expect(() => parsePortableChromeArguments([], input.root)).toThrow(/Both/);
    expect(() => parsePortableChromeArguments([...args, '--output-root', input.outputRoot], input.root)).toThrow(/only be provided once/);
    expect(() => parsePortableChromeArguments(['--browser', 'firefox'], input.root)).toThrow(/Unknown/);
    expect(() => parsePortableChromeArguments(['--output-root', '.output', '--package-root', input.packageRoot], input.root)).toThrow(/strict descendant/);
    expect(() => parsePortableChromeArguments(['--output-root', input.outputRoot, '--package-root', '.output/packages'], input.root)).toThrow(/strict descendant/);
    expect(() => parsePortableChromeArguments(['--output-root', input.outputRoot, '--package-root', join(input.outputRoot, 'packages')], input.root)).toThrow(/non-overlapping/);
    expect(() => parsePortableChromeArguments(['--output-root', input.outputRoot, '--package-root', dirname(input.outputRoot)], input.root)).toThrow(/non-overlapping/);
    expect(() => parsePortableChromeArguments(['--output-root', input.outputRoot, '--package-root'], input.root)).toThrow(/requires a directory/);
    expect(parsePortableChromeArguments(['--help'], input.root)).toEqual({ help: true });
  });
});
