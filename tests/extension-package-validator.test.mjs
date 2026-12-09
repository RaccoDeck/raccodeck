import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILD_MATRIX } from '../tools/verify-build-matrix.mjs';
import {
  assertPackagableSourceEntry,
  createDeterministicExtensionZip,
  FIXED_ZIP_DATE_ISO,
  packageExtensionBuilds,
} from '../tools/package-extension-builds.mjs';
import {
  ExtensionPackageValidationError,
  getExtensionPackageFileName,
  inspectArchiveEntryName,
  isPrivateOrSecretPackagePath,
  validateExtensionPackageBytes,
  validateExtensionPackageMatrix,
} from '../tools/validate-extension-packages.mjs';

const PACKAGE_NAME = 'raccodeck';
const PACKAGE_VERSION = '9.8.7';
const temporaryRoots = [];

function stableCompare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function writeText(path, contents = 'fixture') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, 'utf8');
}

function validManifest(spec, version = PACKAGE_VERSION) {
  const manifest = {
    background: spec.browser === 'chrome'
      ? { service_worker: 'background.js' }
      : { scripts: ['background.js'] },
    content_scripts: [{
      all_frames: true,
      js: ['content-scripts/content.js'],
      matches: [spec.hostPattern],
      exclude_matches: ['/help/helpcenter/*', '/suiteanswers/*'].map(path => spec.hostPattern.replace(/\/\*$/, path)),
      run_at: 'document_start',
    }, {
      all_frames: true,
      js: ['content-scripts/help.js'],
      matches: [...['/help/helpcenter/*', '/suiteanswers/*'].map(path => spec.hostPattern.replace(/\/\*$/, path)), 'https://docs.oracle.com/en/cloud/saas/netsuite/*'],
      run_at: 'document_idle',
    }],
    web_accessible_resources: spec.browser === 'chrome'
      ? [{ matches: [spec.hostPattern], resources: ['content-scripts/esm/*'] }]
      : ['content-scripts/esm/*'],
    default_locale: 'en',
    description: '__MSG_appDescription__',
    icons: {
      16: 'icon/16.png',
      128: 'icon/128.png',
    },
    manifest_version: spec.manifestVersion,
    minimum_chrome_version: spec.minimumChromeVersion,
    name: '__MSG_appName__',
    optional_permissions: [...spec.optionalPermissions],
    options_ui: { open_in_tab: true, page: 'options.html' },
    permissions: [...spec.permissions],
    version,
  };

  if (spec.browser === 'chrome') {
    manifest.action = {
      default_popup: 'popup.html',
      default_title: '__MSG_appName__',
    };
    manifest.host_permissions = [spec.hostPattern];
    manifest.side_panel = { default_path: 'sidepanel.html' };
  } else {
    manifest.browser_specific_settings = {
      gecko: {
        data_collection_permissions: {
          required: [...spec.requiredDataCollectionPermissions],
        },
        strict_min_version: spec.minimumFirefoxVersion,
      },
    };
    manifest.browser_action = {
      default_popup: 'popup.html',
      default_title: '__MSG_appName__',
    };
    manifest.sidebar_action = {
      default_panel: 'sidepanel.html',
      open_at_install: false,
    };
  }
  return manifest;
}

function validBuildEntries(spec, mutateManifest = (manifest) => manifest) {
  const manifest = mutateManifest(validManifest(spec));
  return [
    { path: '_locales/en/messages.json', bytes: Buffer.from(JSON.stringify({
      appDescription: { message: 'NetSuite tools' },
      appName: { message: 'NetSuite PowerToys' },
    })) },
    { path: 'background.js', bytes: Buffer.from('void 0;') },
    { path: 'content-scripts/content.js', bytes: Buffer.from('import("content-scripts/esm/content.js");') },
    { path: 'content-scripts/help.js', bytes: Buffer.from('void 0;') },
    { path: 'content-scripts/esm/content.js', bytes: Buffer.from('export { runContentRuntime } from "./chunks/runtime.js";') },
    { path: 'content-scripts/esm/chunks/runtime.js', bytes: Buffer.from('import("./module.entry.js");') },
    { path: 'icon/128.png', bytes: Buffer.from('png-128') },
    { path: 'icon/16.png', bytes: Buffer.from('png-16') },
    { path: 'manifest.json', bytes: Buffer.from(JSON.stringify(manifest)) },
    { path: 'options.html', bytes: Buffer.from('<!doctype html>') },
    { path: 'popup.html', bytes: Buffer.from('<!doctype html>') },
    { path: 'sidepanel.html', bytes: Buffer.from('<!doctype html>') },
  ];
}

function writeBuild(outputRoot, spec) {
  for (const entry of validBuildEntries(spec)) {
    const path = join(outputRoot, spec.directory, ...entry.path.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, entry.bytes);
  }
}

function createProjectFixture() {
  const root = mkdtempSync(join(tmpdir(), 'nsp-extension-packages-'));
  temporaryRoots.push(root);
  const outputRoot = join(root, '.output');
  const packageDirectory = join(outputRoot, 'packages');
  const packageJsonPath = join(root, 'package.json');
  writeText(packageJsonPath, `${JSON.stringify({
    name: PACKAGE_NAME,
    version: PACKAGE_VERSION,
  })}\n`);
  for (const spec of BUILD_MATRIX) writeBuild(outputRoot, spec);
  return { outputRoot, packageDirectory, packageJsonPath, root };
}

async function createValidPackage(spec, mutateManifest = (manifest) => manifest) {
  return createDeterministicExtensionZip(validBuildEntries(spec, mutateManifest));
}

async function expectValidationIssues(promise, expectedEvidence) {
  try {
    await promise;
    throw new Error('Expected package validation to fail.');
  } catch (error) {
    expect(error).toBeInstanceOf(ExtensionPackageValidationError);
    const evidence = error.issues.join('\n');
    for (const expected of expectedEvidence) expect(evidence).toContain(expected);
  }
}

afterEach(() => {
  while (temporaryRoots.length > 0) {
    rmSync(temporaryRoots.pop(), { force: true, recursive: true });
  }
});

describe('deterministic extension package builder', () => {
  it('creates exactly four stable sorted archives with a fixed entry date', async () => {
    const fixture = createProjectFixture();
    writeText(join(fixture.packageDirectory, 'stale.zip'), 'stale');

    const first = await packageExtensionBuilds(fixture);
    const firstBytes = new Map(
      first.packages.map((entry) => [
        entry.fileName,
        readFileSync(join(fixture.packageDirectory, entry.fileName)),
      ]),
    );
    const second = await packageExtensionBuilds(fixture);
    const zipNames = readdirSync(fixture.packageDirectory)
      .filter((name) => name.endsWith('.zip'))
      .sort(stableCompare);
    const expectedNames = BUILD_MATRIX.map((spec) =>
      getExtensionPackageFileName(spec, PACKAGE_VERSION, PACKAGE_NAME))
      .sort(stableCompare);

    expect(first.packages).toHaveLength(4);
    expect(second.packages).toHaveLength(4);
    expect(zipNames).toEqual(expectedNames);
    expect(zipNames).not.toContain('stale.zip');

    for (const fileName of zipNames) {
      const bytes = readFileSync(join(fixture.packageDirectory, fileName));
      expect(bytes.equals(firstBytes.get(fileName))).toBe(true);
      const archive = await JSZip.loadAsync(bytes);
      const names = Object.keys(archive.files);
      expect(names).toEqual([...names].sort(stableCompare));
      expect(names).toHaveLength(12);
      for (const entry of Object.values(archive.files)) {
        expect(entry.dir).toBe(false);
        expect(entry.date.toISOString()).toBe(FIXED_ZIP_DATE_ISO);
      }
    }

    const report = await validateExtensionPackageMatrix(fixture);
    expect(report.packages).toEqual(expectedNames);
    expect(report.reports).toHaveLength(4);
  });

  it('rejects symbolic links and non-regular source entries', () => {
    expect(() => assertPackagableSourceEntry('linked.js', {
      isDirectory: () => false,
      isFile: () => true,
      isSymbolicLink: () => true,
    })).toThrow('Symbolic links are forbidden');
    expect(() => assertPackagableSourceEntry('socket', {
      isDirectory: () => false,
      isFile: () => false,
      isSymbolicLink: () => false,
    })).toThrow('Only regular files and directories');
  });
});

describe('extension ZIP validator', () => {
  it('requires Chrome scripting and the exact packaged reinjection file', async () => {
    const spec = BUILD_MATRIX[0];
    const bytes = await createValidPackage(spec, (manifest) => ({
      ...manifest,
      content_scripts: [{
        ...manifest.content_scripts[0],
        js: ['background.js'],
      }, manifest.content_scripts[1]],
      permissions: manifest.permissions.filter((permission) => permission !== 'scripting'),
    }));

    await expectValidationIssues(
      validateExtensionPackageBytes(bytes, {
        expectedVersion: PACKAGE_VERSION,
        spec,
      }),
      [
        'permissions must be exactly [storage, alarms, sidePanel, scripting, userScripts]',
        'content_scripts[0].js must be exactly [content-scripts/content.js]',
      ],
    );
  });

  it('rejects declarative matching into about:blank descendant frames', async () => {
    const spec = BUILD_MATRIX[0];
    const bytes = await createValidPackage(spec, (manifest) => ({
      ...manifest,
      content_scripts: [{
        ...manifest.content_scripts[0],
        match_about_blank: true,
        match_origin_as_fallback: true,
      }, manifest.content_scripts[1]],
    }));

    await expectValidationIssues(
      validateExtensionPackageBytes(bytes, {
        expectedVersion: PACKAGE_VERSION,
        spec,
      }),
      [
        'content_scripts[0].match_about_blank must be absent',
        'content_scripts[0].match_origin_as_fallback must be absent',
      ],
    );
  });

  it('uses unsafeOriginalName and rejects traversal, absolute, drive, secret, and case-colliding entries', async () => {
    const spec = BUILD_MATRIX[0];
    const zip = new JSZip();
    for (const entry of validBuildEntries(spec)) {
      zip.file(entry.path, entry.bytes, { createFolders: false });
    }
    zip.file('../escape.txt', 'escape', { createFolders: false });
    zip.file('/absolute.txt', 'absolute', { createFolders: false });
    zip.file('C:/drive.txt', 'drive', { createFolders: false });
    zip.file('.env.uat.local', 'secret', { createFolders: false });
    zip.file('docs/private/note.txt', 'private', { createFolders: false });
    zip.file('PRE_PRODUCTION_AUDIT.md', 'private', { createFolders: false });
    zip.file('ICON/16.PNG', 'collision', { createFolders: false });
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });

    await expectValidationIssues(
      validateExtensionPackageBytes(bytes, {
        expectedVersion: PACKAGE_VERSION,
        spec,
      }),
      [
        'unsafe raw ZIP entry "../escape.txt": entry name contains path traversal',
        'entry name is absolute',
        'entry name contains a drive prefix',
        'private or secret file is forbidden',
        'case-insensitive duplicate ZIP entries',
      ],
    );
  });

  it('requires exactly one root manifest and the package.json version', async () => {
    const spec = BUILD_MATRIX[0];
    const zip = new JSZip();
    for (const entry of validBuildEntries(spec, (manifest) => ({
      ...manifest,
      version: '0.0.0',
    }))) {
      zip.file(entry.path, entry.bytes, { createFolders: false });
    }
    zip.file('nested/manifest.json', '{}', { createFolders: false });
    const bytes = await zip.generateAsync({ type: 'nodebuffer' });

    await expectValidationIssues(
      validateExtensionPackageBytes(bytes, {
        expectedVersion: PACKAGE_VERSION,
        spec,
      }),
      [
        'archive must contain exactly one root manifest.json',
        'manifest version must match package version',
      ],
    );
  });

  it('enforces manifest version, hosts, permissions, content, runtime action/background, and scoped WAR', async () => {
    const spec = BUILD_MATRIX[2];
    const bytes = await createValidPackage(spec, (manifest) => ({
      ...manifest,
      action: { default_popup: 'popup.html' },
      background: { service_worker: 'background.js' },
      browser_action: undefined,
      content_scripts: [{
        ...manifest.content_scripts[0],
        matches: ['https://*.netsuite-staging.com/*'],
      }, manifest.content_scripts[1]],
      host_permissions: [spec.hostPattern],
      manifest_version: 3,
      optional_permissions: ['contextMenus', 'tabGroups'],
      permissions: [...manifest.permissions, 'activeTab'],
      web_accessible_resources: [],
    }));

    await expectValidationIssues(
      validateExtensionPackageBytes(bytes, {
        expectedVersion: PACKAGE_VERSION,
        spec,
      }),
      [
        'manifest_version must be 2',
        'permissions must be exactly',
        'forbidden broad permission activeTab',
        'Firefox must never declare tabGroups',
        'Firefox MV2 must carry its host in permissions',
        'content_scripts[0].matches must be exactly',
        'Firefox MV2 requires background.scripts',
        'Firefox MV2 must not declare background.service_worker',
        'Firefox MV2 requires browser_action.default_popup',
        'Firefox MV2 must not declare action',
        'web_accessible_resources must be exactly [content-scripts/esm/*]',
      ],
    );
  });

  it('enforces Chrome 135 exactly and rejects Chrome-only metadata from Firefox packages', async () => {
    const chromeSpec = BUILD_MATRIX[0];
    const chromeBytes = await createValidPackage(chromeSpec, (manifest) => ({
      ...manifest,
      minimum_chrome_version: '134',
    }));
    await expectValidationIssues(
      validateExtensionPackageBytes(chromeBytes, {
        expectedVersion: PACKAGE_VERSION,
        spec: chromeSpec,
      }),
      ['minimum_chrome_version must be exactly 135, received 134'],
    );

    const firefoxSpec = BUILD_MATRIX[2];
    const firefoxBytes = await createValidPackage(firefoxSpec, (manifest) => ({
      ...manifest,
      minimum_chrome_version: '135',
    }));
    await expectValidationIssues(
      validateExtensionPackageBytes(firefoxBytes, {
        expectedVersion: PACKAGE_VERSION,
        spec: firefoxSpec,
      }),
      ['firefox/production: minimum_chrome_version must be absent'],
    );
  });

  it('enforces exact Firefox release metadata and keeps it out of Chrome packages', async () => {
    const chromeSpec = BUILD_MATRIX[0];
    const chromeBytes = await createValidPackage(chromeSpec, (manifest) => ({
      ...manifest,
      browser_specific_settings: {
        gecko: {
          data_collection_permissions: { required: ['none'] },
          strict_min_version: '115.0',
        },
      },
    }));
    await expectValidationIssues(
      validateExtensionPackageBytes(chromeBytes, {
        expectedVersion: PACKAGE_VERSION,
        spec: chromeSpec,
      }),
      ['Chrome must not declare browser_specific_settings'],
    );

    const firefoxSpec = BUILD_MATRIX[2];
    const firefoxBytes = await createValidPackage(firefoxSpec, (manifest) => ({
      ...manifest,
      browser_specific_settings: {
        gecko: {
          data_collection_permissions: {
            optional: [],
            required: ['technicalAndInteraction'],
          },
          id: 'unapproved@example.invalid',
          strict_min_version: '114.0',
        },
      },
    }));
    await expectValidationIssues(
      validateExtensionPackageBytes(firefoxBytes, {
        expectedVersion: PACKAGE_VERSION,
        spec: firefoxSpec,
      }),
      [
        'browser_specific_settings.gecko.strict_min_version must be exactly 115.0',
        'browser_specific_settings.gecko.data_collection_permissions.required must be exactly [none]',
        'browser_specific_settings.gecko.data_collection_permissions.optional must be absent',
        'browser_specific_settings.gecko.id must remain absent',
      ],
    );

    const missingFirefoxBytes = await createValidPackage(firefoxSpec, (manifest) => {
      const { browser_specific_settings: _removed, ...withoutSettings } = manifest;
      return withoutSettings;
    });
    await expectValidationIssues(
      validateExtensionPackageBytes(missingFirefoxBytes, {
        expectedVersion: PACKAGE_VERSION,
        spec: firefoxSpec,
      }),
      ['browser_specific_settings must contain Firefox release metadata'],
    );
  });

  it('rejects missing, crossed, or mutated packaged side-panel contracts', async () => {
    const chromeSpec = BUILD_MATRIX[0];
    const firefoxSpec = BUILD_MATRIX[2];
    const mutations = [
      {
        expected: 'Chrome side_panel.default_path must be exactly sidepanel.html',
        spec: chromeSpec,
        mutate: (manifest) => {
          const { side_panel: _removed, ...withoutSidePanel } = manifest;
          return withoutSidePanel;
        },
      },
      {
        expected: 'Chrome side_panel.default_path must be exactly sidepanel.html',
        spec: chromeSpec,
        mutate: (manifest) => ({
          ...manifest,
          side_panel: { default_path: 'popup.html' },
        }),
      },
      {
        expected: 'Chrome MV3 must not declare sidebar_action',
        spec: chromeSpec,
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { default_panel: 'sidepanel.html', open_at_install: false },
        }),
      },
      {
        expected: 'Firefox sidebar_action.default_panel must be exactly sidepanel.html',
        spec: firefoxSpec,
        mutate: (manifest) => {
          const { sidebar_action: _removed, ...withoutSidebarAction } = manifest;
          return withoutSidebarAction;
        },
      },
      {
        expected: 'Firefox sidebar_action.default_panel must be exactly sidepanel.html',
        spec: firefoxSpec,
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { ...manifest.sidebar_action, default_panel: 'popup.html' },
        }),
      },
      {
        expected: 'Firefox sidebar_action.open_at_install must be false',
        spec: firefoxSpec,
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { default_panel: manifest.sidebar_action.default_panel },
        }),
      },
      {
        expected: 'Firefox sidebar_action.open_at_install must be false',
        spec: firefoxSpec,
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { ...manifest.sidebar_action, open_at_install: true },
        }),
      },
      {
        expected: 'Firefox MV2 must not declare side_panel',
        spec: firefoxSpec,
        mutate: (manifest) => ({
          ...manifest,
          side_panel: { default_path: 'sidepanel.html' },
        }),
      },
    ];

    for (const mutation of mutations) {
      const bytes = await createValidPackage(mutation.spec, mutation.mutate);
      await expectValidationIssues(
        validateExtensionPackageBytes(bytes, {
          expectedVersion: PACKAGE_VERSION,
          spec: mutation.spec,
        }),
        [mutation.expected],
      );
    }
  });

  it('exposes pure path classifiers for build/package policy checks', () => {
    expect(inspectArchiveEntryName('content-scripts/content.js')).toEqual({
      issues: [],
      normalizedName: 'content-scripts/content.js',
    });
    expect(inspectArchiveEntryName('../secret').issues).toContain(
      'entry name contains path traversal',
    );
    expect(isPrivateOrSecretPackagePath('docs/private/note.md')).toBe(true);
    expect(isPrivateOrSecretPackagePath('assets/credentials.json')).toBe(true);
    expect(isPrivateOrSecretPackagePath('.git/config')).toBe(true);
    expect(isPrivateOrSecretPackagePath('node_modules/jszip/index.js')).toBe(true);
    expect(isPrivateOrSecretPackagePath('notes.private.md')).toBe(true);
    expect(isPrivateOrSecretPackagePath('settings.local.json')).toBe(true);
    expect(isPrivateOrSecretPackagePath('content-scripts/content.js')).toBe(false);
  });
});
