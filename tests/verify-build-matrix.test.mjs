import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILD_MATRIX,
  BuildMatrixVerificationError,
  verifyBuild,
  verifyBuildMatrix,
  waitForBuildMatrixManifests,
} from '../tools/verify-build-matrix.mjs';

const temporaryRoots = [];

function writeText(path, contents = 'fixture') {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents, 'utf8');
}

function buildManifest(spec) {
  const common = {
    action: spec.browser === 'chrome'
      ? { default_popup: 'popup.html', default_title: '__MSG_appName__' }
      : undefined,
    background: spec.browser === 'chrome'
      ? { service_worker: 'background.js' }
      : { scripts: ['background.js'] },
    browser_action: spec.browser === 'firefox'
      ? { default_popup: 'popup.html', default_title: '__MSG_appName__' }
      : undefined,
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
    version: '0.1.0',
  };

  if (spec.browser === 'chrome') {
    common.host_permissions = [spec.hostPattern];
    common.side_panel = { default_path: 'sidepanel.html' };
  } else {
    common.browser_specific_settings = {
      gecko: {
        data_collection_permissions: {
          required: [...spec.requiredDataCollectionPermissions],
        },
        strict_min_version: spec.minimumFirefoxVersion,
      },
    };
    common.sidebar_action = {
      default_panel: 'sidepanel.html',
      open_at_install: false,
    };
  }
  return JSON.parse(JSON.stringify(common));
}

function writeBuild(root, spec, mutate = (manifest) => manifest) {
  const buildRoot = join(root, spec.directory);
  const manifest = mutate(buildManifest(spec));
  writeText(join(buildRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  for (const path of [
    'background.js',
    'content-scripts/content.js',
    'content-scripts/help.js',
    'content-scripts/esm/content.js',
    'content-scripts/esm/chunks/runtime.js',
    'icon/16.png',
    'icon/128.png',
    'options.html',
    'popup.html',
    'sidepanel.html',
  ]) {
    const contents = path === 'content-scripts/content.js'
      ? 'import("content-scripts/esm/content.js");'
      : path === 'content-scripts/esm/chunks/runtime.js'
        ? 'import("./module.entry.js");'
        : undefined;
    writeText(join(buildRoot, path), contents);
  }
  writeText(
    join(buildRoot, '_locales/en/messages.json'),
    `${JSON.stringify({
      appDescription: { message: 'NetSuite tools' },
      appName: { message: 'NetSuite PowerToys' },
    })}\n`,
  );
}

function createMatrix() {
  const root = mkdtempSync(join(tmpdir(), 'nsp-build-matrix-'));
  temporaryRoots.push(root);
  for (const spec of BUILD_MATRIX) writeBuild(root, spec);
  return root;
}

function rewriteBuild(root, directory, mutate) {
  const spec = BUILD_MATRIX.find((entry) => entry.directory === directory);
  if (!spec) throw new Error(`Unknown fixture build: ${directory}`);
  writeBuild(root, spec, mutate);
}

afterEach(() => {
  while (temporaryRoots.length > 0) {
    rmSync(temporaryRoots.pop(), { force: true, recursive: true });
  }
});

describe('browser build matrix verifier', () => {
  it('waits for WXT manifests that settle after the build command returns', async () => {
    let polls = 0;
    const manifests = await waitForBuildMatrixManifests('late-build-output', {
      exists: () => {
        polls += 1;
        return polls > BUILD_MATRIX.length;
      },
      sleep: async () => undefined,
      timeoutMs: 1_000,
    });

    expect(manifests).toHaveLength(BUILD_MATRIX.length);
    expect(polls).toBeGreaterThan(BUILD_MATRIX.length);
  });


  it('accepts the exact production and internal-staging Chrome/Firefox matrix', () => {
    const root = createMatrix();
    const result = verifyBuildMatrix(root);

    expect(result.builds).toEqual(BUILD_MATRIX.map((spec) => spec.directory));
    expect(result.outputRoot).toBe(resolve(root));
  });

  it('requires the install-time scripting permission in every Chrome build', () => {
    const root = createMatrix();
    const spec = BUILD_MATRIX.find((entry) => entry.directory === 'chrome-mv3');
    expect(spec).toBeDefined();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      permissions: manifest.permissions.filter((permission) => permission !== 'scripting'),
    }));

    expect(verifyBuild(spec, root)).toContainEqual(expect.stringContaining(
      'permissions must be exactly [storage, alarms, sidePanel, scripting, userScripts]',
    ));
  });

  it('pins the declarative content script to the packaged reinjection path', () => {
    const root = createMatrix();
    const spec = BUILD_MATRIX.find((entry) => entry.directory === 'chrome-mv3');
    expect(spec).toBeDefined();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      content_scripts: [{
        ...manifest.content_scripts[0],
        js: ['background.js'],
      }, manifest.content_scripts[1]],
    }));

    const issues = verifyBuild(spec, root);
    expect(issues).toContainEqual(expect.stringContaining(
      'content_scripts[0].js must be exactly [content-scripts/content.js]',
    ));
    expect(issues.join('\n')).not.toContain('references missing file background.js');
  });

  it('requires a small bootstrap and retained dynamic feature chunks', () => {
    const root = createMatrix();
    const spec = BUILD_MATRIX.find((entry) => entry.directory === 'chrome-mv3');
    expect(spec).toBeDefined();
    const buildRoot = join(root, spec.directory);
    writeText(join(buildRoot, 'content-scripts/content.js'), 'x'.repeat(64 * 1024 + 1));
    writeText(join(buildRoot, 'content-scripts/esm/chunks/runtime.js'), 'void 0;');

    const evidence = verifyBuild(spec, root).join('\n');
    expect(evidence).toContain('content bootstrap exceeds 65536 bytes and is no longer lazy');
    expect(evidence).toContain('content bootstrap must dynamically import the ESM content runtime');
    expect(evidence).toContain('ESM content runtime must retain dynamic feature imports');
  });

  it('keeps declarative all-frame matching away from about:blank descendants', () => {
    const root = createMatrix();
    const spec = BUILD_MATRIX.find((entry) => entry.directory === 'chrome-mv3');
    expect(spec).toBeDefined();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      content_scripts: [{
        ...manifest.content_scripts[0],
        match_about_blank: true,
        match_origin_as_fallback: true,
      }, manifest.content_scripts[1]],
    }));

    const issues = verifyBuild(spec, root);
    expect(issues).toContainEqual(expect.stringContaining(
      'content_scripts[0].match_about_blank must be absent',
    ));
    expect(issues).toContainEqual(expect.stringContaining(
      'content_scripts[0].match_origin_as_fallback must be absent',
    ));
  });

  it('rejects missing, crossed, or mutated side-panel manifest contracts', () => {
    const mutations = [
      {
        directory: 'chrome-mv3',
        expected: 'Chrome side_panel.default_path must be exactly sidepanel.html',
        mutate: (manifest) => {
          const { side_panel: _removed, ...withoutSidePanel } = manifest;
          return withoutSidePanel;
        },
      },
      {
        directory: 'chrome-mv3-internal-staging',
        expected: 'Chrome side_panel.default_path must be exactly sidepanel.html',
        mutate: (manifest) => ({
          ...manifest,
          side_panel: { default_path: 'popup.html' },
        }),
      },
      {
        directory: 'chrome-mv3',
        expected: 'Chrome MV3 must not declare sidebar_action',
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { default_panel: 'sidepanel.html', open_at_install: false },
        }),
      },
      {
        directory: 'firefox-mv2',
        expected: 'Firefox sidebar_action.default_panel must be exactly sidepanel.html',
        mutate: (manifest) => {
          const { sidebar_action: _removed, ...withoutSidebarAction } = manifest;
          return withoutSidebarAction;
        },
      },
      {
        directory: 'firefox-mv2-internal-staging',
        expected: 'Firefox sidebar_action.default_panel must be exactly sidepanel.html',
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { ...manifest.sidebar_action, default_panel: 'popup.html' },
        }),
      },
      {
        directory: 'firefox-mv2',
        expected: 'Firefox sidebar_action.open_at_install must be false',
        mutate: (manifest) => ({
          ...manifest,
          sidebar_action: { ...manifest.sidebar_action, open_at_install: true },
        }),
      },
      {
        directory: 'firefox-mv2-internal-staging',
        expected: 'Firefox MV2 must not declare side_panel',
        mutate: (manifest) => ({
          ...manifest,
          side_panel: { default_path: 'sidepanel.html' },
        }),
      },
    ];

    for (const mutation of mutations) {
      const root = mkdtempSync(join(tmpdir(), 'nsp-build-panel-contract-'));
      temporaryRoots.push(root);
      const spec = BUILD_MATRIX.find((entry) => entry.directory === mutation.directory);
      expect(spec).toBeDefined();
      writeBuild(root, spec, mutation.mutate);
      expect(verifyBuild(spec, root)).toContainEqual(expect.stringContaining(mutation.expected));
    }
  });

  it('rejects host-profile leaks and inexact content-script matches', () => {
    const root = createMatrix();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      host_permissions: [
        'https://*.netsuite.com/*',
        'https://*.netsuite-staging.com/*',
      ],
      content_scripts: [{
        ...manifest.content_scripts[0],
        matches: ['https://*.netsuite-staging.com/*'],
      }, manifest.content_scripts[1]],
    }));

    expect(() => verifyBuildMatrix(root)).toThrow(BuildMatrixVerificationError);
    try {
      verifyBuildMatrix(root);
    } catch (error) {
      expect(error.issues.join('\n')).toContain('host_permissions must be exactly');
      expect(error.issues.join('\n')).toContain('content_scripts[0].matches must be exactly');
    }
  });

  it('enforces Chrome 135 exactly and rejects Chrome-only metadata from Firefox', () => {
    const root = createMatrix();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      minimum_chrome_version: '134',
    }));
    rewriteBuild(root, 'firefox-mv2', (manifest) => ({
      ...manifest,
      minimum_chrome_version: '135',
    }));

    expect(() => verifyBuildMatrix(root)).toThrow(BuildMatrixVerificationError);
    try {
      verifyBuildMatrix(root);
    } catch (error) {
      const evidence = error.issues.join('\\n');
      expect(evidence).toContain('minimum_chrome_version must be exactly 135, received 134');
      expect(evidence).toContain('firefox/production: minimum_chrome_version must be absent');
    }
  });

  it('enforces exact Firefox release metadata and keeps it out of Chrome', () => {
    const root = createMatrix();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      browser_specific_settings: {
        gecko: {
          data_collection_permissions: { required: ['none'] },
          strict_min_version: '115.0',
        },
      },
    }));
    rewriteBuild(root, 'firefox-mv2', (manifest) => ({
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
    rewriteBuild(root, 'firefox-mv2-internal-staging', (manifest) => {
      const { browser_specific_settings: _removed, ...withoutSettings } = manifest;
      return withoutSettings;
    });

    expect(() => verifyBuildMatrix(root)).toThrow(BuildMatrixVerificationError);
    try {
      verifyBuildMatrix(root);
    } catch (error) {
      const evidence = error.issues.join('\n');
      expect(evidence).toContain('Chrome must not declare browser_specific_settings');
      expect(evidence).toContain(
        'browser_specific_settings.gecko.strict_min_version must be exactly 115.0',
      );
      expect(evidence).toContain(
        'browser_specific_settings.gecko.data_collection_permissions.required must be exactly [none]',
      );
      expect(evidence).toContain(
        'browser_specific_settings.gecko.data_collection_permissions.optional must be absent',
      );
      expect(evidence).toContain(
        'browser_specific_settings.gecko.id must remain absent',
      );
      expect(evidence).toContain(
        'browser_specific_settings must contain Firefox release metadata',
      );
    }
  });

  it('rejects broad permissions, Firefox tabGroups, and unscoped web-accessible resources', () => {
    const root = createMatrix();
    rewriteBuild(root, 'chrome-mv3', (manifest) => ({
      ...manifest,
      permissions: [...manifest.permissions, 'activeTab'],
      web_accessible_resources: [],
    }));
    rewriteBuild(root, 'firefox-mv2', (manifest) => ({
      ...manifest,
      optional_permissions: ['contextMenus', 'tabGroups', 'tabs'],
    }));

    expect(() => verifyBuildMatrix(root)).toThrow(BuildMatrixVerificationError);
    try {
      verifyBuildMatrix(root);
    } catch (error) {
      const evidence = error.issues.join('\n');
      expect(evidence).toContain('forbidden broad permission activeTab');
      expect(evidence).toContain('forbidden broad permission tabs');
      expect(evidence).toContain('Firefox must never declare tabGroups');
      expect(evidence).toContain('web_accessible_resources must contain exactly one scoped ESM runtime entry');
    }
  });

  it('rejects missing and escaping manifest-local files and locale messages', () => {
    const root = createMatrix();
    rewriteBuild(root, 'chrome-mv3-internal-staging', (manifest) => ({
      ...manifest,
      action: {
        ...manifest.action,
        default_popup: '../outside.html',
      },
      content_scripts: [{
        ...manifest.content_scripts[0],
        js: ['content-scripts/missing.js'],
      }, manifest.content_scripts[1]],
      name: '__MSG_missingName__',
    }));

    expect(() => verifyBuildMatrix(root)).toThrow(BuildMatrixVerificationError);
    try {
      verifyBuildMatrix(root);
    } catch (error) {
      const evidence = error.issues.join('\n');
      expect(evidence).toContain('manifest reference escapes the build directory');
      expect(evidence).toContain('references missing file content-scripts/missing.js');
      expect(evidence).toContain('is missing manifest message missingName');
    }
  });

  it('runs portably through Node with a matrix root containing spaces', () => {
    const parent = mkdtempSync(join(tmpdir(), 'nsp-build-cli-'));
    temporaryRoots.push(parent);
    const root = join(parent, 'matrix with spaces');
    mkdirSync(root, { recursive: true });
    for (const spec of BUILD_MATRIX) writeBuild(root, spec);

    const toolPath = resolve('tools/verify-build-matrix.mjs');
    const result = spawnSync(process.execPath, [toolPath, '--root', root], {
      encoding: 'utf8',
    });

    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Verified 4 browser/profile builds');
  });
});
