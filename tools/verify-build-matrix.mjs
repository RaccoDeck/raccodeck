#!/usr/bin/env node

import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import {
  isAbsolute,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';

const PRODUCTION_HOST = 'https://*.netsuite.com/*';
const INTERNAL_STAGING_HOST = 'https://*.netsuite-staging.com/*';
export const PACKAGED_CONTENT_SCRIPT_FILE = 'content-scripts/content.js';
export const PACKAGED_HELP_SCRIPT_FILE = 'content-scripts/help.js';
export const ORACLE_HELP_PATTERN = 'https://docs.oracle.com/en/cloud/saas/netsuite/*';
export const ESM_CONTENT_RUNTIME_FILE = 'content-scripts/esm/content.js';
export const ESM_CONTENT_RUNTIME_RESOURCE = 'content-scripts/esm/*';
export const MAX_CONTENT_BOOTSTRAP_BYTES = 64 * 1024;

export const BUILD_MATRIX = Object.freeze([
  Object.freeze({
    browser: 'chrome',
    directory: 'chrome-mv3',
    hostPattern: PRODUCTION_HOST,
    manifestVersion: 3,
    minimumChromeVersion: '135',
    optionalPermissions: Object.freeze(['contextMenus', 'tabGroups']),
    permissions: Object.freeze(['storage', 'alarms', 'sidePanel', 'scripting', 'userScripts']),
    profile: 'production',
  }),
  Object.freeze({
    browser: 'chrome',
    directory: 'chrome-mv3-internal-staging',
    hostPattern: INTERNAL_STAGING_HOST,
    manifestVersion: 3,
    minimumChromeVersion: '135',
    optionalPermissions: Object.freeze(['contextMenus', 'tabGroups']),
    permissions: Object.freeze(['storage', 'alarms', 'sidePanel', 'scripting', 'userScripts']),
    profile: 'internal-staging',
  }),
  Object.freeze({
    browser: 'firefox',
    directory: 'firefox-mv2',
    hostPattern: PRODUCTION_HOST,
    manifestVersion: 2,
    minimumFirefoxVersion: '115.0',
    optionalPermissions: Object.freeze([]),
    permissions: Object.freeze(['storage', 'alarms', 'contextMenus', PRODUCTION_HOST]),
    profile: 'production',
    requiredDataCollectionPermissions: Object.freeze(['none']),
  }),
  Object.freeze({
    browser: 'firefox',
    directory: 'firefox-mv2-internal-staging',
    hostPattern: INTERNAL_STAGING_HOST,
    manifestVersion: 2,
    minimumFirefoxVersion: '115.0',
    optionalPermissions: Object.freeze([]),
    permissions: Object.freeze(['storage', 'alarms', 'contextMenus', INTERNAL_STAGING_HOST]),
    profile: 'internal-staging',
    requiredDataCollectionPermissions: Object.freeze(['none']),
  }),
]);

const FORBIDDEN_PERMISSIONS = Object.freeze(['activeTab', 'tabs']);

export class BuildMatrixVerificationError extends Error {
  constructor(issues) {
    super(
      `Build matrix verification failed with ${issues.length} issue(s):\n${issues
        .map((issue) => `- ${issue}`)
        .join('\n')}`,
    );
    this.name = 'BuildMatrixVerificationError';
    this.issues = Object.freeze([...issues]);
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function displayPath(path) {
  return path.replaceAll('\\', '/');
}

function readJson(path, label, issues) {
  if (!existsSync(path)) {
    issues.push(`${label}: missing ${displayPath(path)}`);
    return undefined;
  }

  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    issues.push(
      `${label}: invalid JSON in ${displayPath(path)} (${error instanceof Error ? error.message : String(error)})`,
    );
    return undefined;
  }
}

function normalizedStringArray(value, field, label, issues) {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    issues.push(`${label}: ${field} must be an array of strings`);
    return [];
  }

  const duplicates = value.filter((entry, index) => value.indexOf(entry) !== index);
  if (duplicates.length > 0) {
    issues.push(`${label}: ${field} contains duplicate value(s): ${[...new Set(duplicates)].join(', ')}`);
  }
  return [...value].sort();
}

function verifyExactArray(actualValue, expectedValue, field, label, issues) {
  const actual = normalizedStringArray(actualValue, field, label, issues);
  const expected = [...expectedValue].sort();
  if (
    actual.length !== expected.length
    || actual.some((entry, index) => entry !== expected[index])
  ) {
    issues.push(
      `${label}: ${field} must be exactly [${expectedValue.join(', ')}], received [${actual.join(', ')}]`,
    );
  }
}

function manifestStrings(value, strings = []) {
  if (typeof value === 'string') {
    strings.push(value);
    return strings;
  }
  if (Array.isArray(value)) {
    for (const entry of value) manifestStrings(entry, strings);
    return strings;
  }
  if (isRecord(value)) {
    for (const entry of Object.values(value)) manifestStrings(entry, strings);
  }
  return strings;
}

function referencedLocaleKeys(manifest) {
  const keys = new Set();
  for (const value of manifestStrings(manifest)) {
    const matches = value.matchAll(/__MSG_([A-Za-z0-9_@-]+)__/g);
    for (const match of matches) keys.add(match[1]);
  }
  return [...keys].sort();
}

function localReferenceValues(manifest) {
  const references = [];
  const add = (field, value) => {
    if (typeof value === 'string' && value.length > 0) references.push({ field, value });
  };
  const addList = (field, value) => {
    if (!Array.isArray(value)) return;
    value.forEach((entry, index) => add(`${field}[${index}]`, entry));
  };
  const addIconMap = (field, value) => {
    if (typeof value === 'string') {
      add(field, value);
      return;
    }
    if (!isRecord(value)) return;
    for (const [size, path] of Object.entries(value)) add(`${field}.${size}`, path);
  };

  addIconMap('icons', manifest.icons);
  addIconMap('action.default_icon', manifest.action?.default_icon);
  addIconMap('browser_action.default_icon', manifest.browser_action?.default_icon);
  add('action.default_popup', manifest.action?.default_popup);
  add('browser_action.default_popup', manifest.browser_action?.default_popup);
  add('background.service_worker', manifest.background?.service_worker);
  addList('background.scripts', manifest.background?.scripts);
  add('options_ui.page', manifest.options_ui?.page);
  add('options_page', manifest.options_page);
  add('side_panel.default_path', manifest.side_panel?.default_path);
  add('sidebar_action.default_panel', manifest.sidebar_action?.default_panel);

  if (Array.isArray(manifest.content_scripts)) {
    manifest.content_scripts.forEach((entry, index) => {
      addList(`content_scripts[${index}].js`, entry?.js);
      addList(`content_scripts[${index}].css`, entry?.css);
    });
  }

  if (isRecord(manifest.chrome_url_overrides)) {
    for (const [name, path] of Object.entries(manifest.chrome_url_overrides)) {
      add(`chrome_url_overrides.${name}`, path);
    }
  }

  return references;
}

function resolveLocalReference(buildRoot, reference, label, issues) {
  if (
    isAbsolute(reference)
    || reference.startsWith('/')
    || reference.startsWith('\\')
    || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(reference)
  ) {
    issues.push(`${label}: manifest reference must be extension-local: ${reference}`);
    return undefined;
  }

  const absoluteRoot = resolve(buildRoot);
  const absoluteReference = resolve(absoluteRoot, reference.replaceAll('/', sep));
  const pathWithinRoot = relative(absoluteRoot, absoluteReference);
  if (pathWithinRoot === '..' || pathWithinRoot.startsWith(`..${sep}`) || isAbsolute(pathWithinRoot)) {
    issues.push(`${label}: manifest reference escapes the build directory: ${reference}`);
    return undefined;
  }
  return absoluteReference;
}

function verifyLocalReferences(manifest, buildRoot, label, issues) {
  for (const { field, value } of localReferenceValues(manifest)) {
    const resolved = resolveLocalReference(buildRoot, value, `${label}: ${field}`, issues);
    if (!resolved) continue;
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      issues.push(`${label}: ${field} references missing file ${value}`);
    }
  }

  if (typeof manifest.default_locale !== 'string' || manifest.default_locale.length === 0) {
    issues.push(`${label}: default_locale must name a packaged locale`);
    return;
  }

  const localeReference = `_locales/${manifest.default_locale}/messages.json`;
  const localePath = resolveLocalReference(
    buildRoot,
    localeReference,
    `${label}: default_locale`,
    issues,
  );
  if (!localePath) return;
  const messages = readJson(localePath, `${label}: default_locale`, issues);
  if (!isRecord(messages)) return;

  for (const key of referencedLocaleKeys(manifest)) {
    const message = messages[key];
    if (!isRecord(message) || typeof message.message !== 'string') {
      issues.push(`${label}: locale ${manifest.default_locale} is missing manifest message ${key}`);
    }
  }
}

export function verifyContentScripts(manifest, spec, label, issues) {
  if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length !== 2) {
    issues.push(`${label}: content_scripts must contain exactly two isolated entries`);
    return;
  }
  const contentScript = manifest.content_scripts.find(entry => !entry?.js?.includes(PACKAGED_HELP_SCRIPT_FILE));
  if (!isRecord(contentScript)) {
    issues.push(`${label}: content_scripts[0] must be an object`);
    return;
  }
  verifyExactArray(
    contentScript.matches,
    [spec.hostPattern],
    'content_scripts[0].matches',
    label,
    issues,
  );
  verifyExactArray(
    contentScript.js,
    [PACKAGED_CONTENT_SCRIPT_FILE],
    'content_scripts[0].js',
    label,
    issues,
  );
  const helpPatterns = ['/help/helpcenter/*', '/suiteanswers/*'].map(path => spec.hostPattern.replace(/\/\*$/, path));
  verifyExactArray(contentScript.exclude_matches, helpPatterns, 'business content excludes help', label, issues);
  if (contentScript.all_frames !== true) {
    issues.push(`${label}: content_scripts[0].all_frames must be true`);
  }
  if (contentScript.run_at !== 'document_start') {
    issues.push(`${label}: content_scripts[0].run_at must be document_start`);
  }
  if (Object.hasOwn(contentScript, 'match_about_blank')) {
    issues.push(`${label}: content_scripts[0].match_about_blank must be absent`);
  }
  if (Object.hasOwn(contentScript, 'match_origin_as_fallback')) {
    issues.push(`${label}: content_scripts[0].match_origin_as_fallback must be absent`);
  }
  const help = manifest.content_scripts.find(entry => entry?.js?.includes(PACKAGED_HELP_SCRIPT_FILE));
  if (!isRecord(help)) { issues.push(`${label}: isolated Help content script is missing`); return; }
  verifyExactArray(help.js, [PACKAGED_HELP_SCRIPT_FILE], 'Help content js', label, issues);
  verifyExactArray(help.matches, [...helpPatterns, ORACLE_HELP_PATTERN], 'Help content matches', label, issues);
  if (help.all_frames !== true || help.run_at !== 'document_idle') issues.push(`${label}: Help content must run at document_idle in matching frames`);
  for (const entry of [contentScript, help]) {
    for (const key of ['match_about_blank', 'match_origin_as_fallback', 'include_globs', 'exclude_globs', 'css']) {
      if (Object.hasOwn(entry, key)) issues.push(`${label}: content script ${key} must be absent`);
    }
    if (entry.world && entry.world !== 'ISOLATED') issues.push(`${label}: content scripts must use the isolated world`);
  }
  if (Object.hasOwn(help, 'exclude_matches')) issues.push(`${label}: Help content exclude_matches must be absent`);
}

export function verifyWebAccessibleResources(manifest, spec, label, issues) {
  const value = manifest.web_accessible_resources;
  if (spec.browser === 'firefox') {
    verifyExactArray(
      value,
      [ESM_CONTENT_RUNTIME_RESOURCE],
      'web_accessible_resources',
      label,
      issues,
    );
    return;
  }

  if (!Array.isArray(value) || value.length !== 1 || !isRecord(value[0])) {
    issues.push(`${label}: web_accessible_resources must contain exactly one scoped ESM runtime entry`);
    return;
  }
  verifyExactArray(
    value[0].matches,
    [spec.hostPattern],
    'web_accessible_resources[0].matches',
    label,
    issues,
  );
  verifyExactArray(
    value[0].resources,
    [ESM_CONTENT_RUNTIME_RESOURCE],
    'web_accessible_resources[0].resources',
    label,
    issues,
  );
}

function verifyLazyContentRuntime(buildRoot, label, issues) {
  const bootstrapPath = resolve(buildRoot, PACKAGED_CONTENT_SCRIPT_FILE);
  const runtimePath = resolve(buildRoot, ESM_CONTENT_RUNTIME_FILE);
  if (!existsSync(bootstrapPath) || !statSync(bootstrapPath).isFile()) return;
  if (statSync(bootstrapPath).size > MAX_CONTENT_BOOTSTRAP_BYTES) {
    issues.push(`${label}: content bootstrap exceeds ${MAX_CONTENT_BOOTSTRAP_BYTES} bytes and is no longer lazy`);
  }
  const bootstrap = readFileSync(bootstrapPath, 'utf8');
  if (!bootstrap.includes('import(') || !bootstrap.includes(ESM_CONTENT_RUNTIME_FILE)) {
    issues.push(`${label}: content bootstrap must dynamically import the ESM content runtime`);
  }
  if (!existsSync(runtimePath) || !statSync(runtimePath).isFile()) {
    issues.push(`${label}: missing ESM content runtime ${ESM_CONTENT_RUNTIME_FILE}`);
    return;
  }
  const chunksPath = resolve(buildRoot, 'content-scripts', 'esm', 'chunks');
  if (!existsSync(chunksPath) || !statSync(chunksPath).isDirectory()) {
    issues.push(`${label}: missing ESM content runtime chunks directory`);
    return;
  }
  const hasDynamicFeatureChunk = readdirSync(chunksPath, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
    .some((entry) => readFileSync(resolve(chunksPath, entry.name), 'utf8').includes('import('));
  if (!hasDynamicFeatureChunk) {
    issues.push(`${label}: ESM content runtime must retain dynamic feature imports`);
  }
}

function verifyPermissions(manifest, spec, label, issues) {
  verifyExactArray(manifest.permissions, spec.permissions, 'permissions', label, issues);
  verifyExactArray(
    manifest.optional_permissions,
    spec.optionalPermissions,
    'optional_permissions',
    label,
    issues,
  );

  const allPermissions = [
    ...(Array.isArray(manifest.permissions) ? manifest.permissions : []),
    ...(Array.isArray(manifest.optional_permissions) ? manifest.optional_permissions : []),
  ];
  for (const permission of FORBIDDEN_PERMISSIONS) {
    if (allPermissions.includes(permission)) {
      issues.push(`${label}: forbidden broad permission ${permission}`);
    }
  }
  if (spec.browser === 'firefox' && allPermissions.includes('tabGroups')) {
    issues.push(`${label}: Firefox must never declare tabGroups`);
  }

  if (spec.browser === 'chrome') {
    verifyExactArray(
      manifest.host_permissions,
      [spec.hostPattern],
      'host_permissions',
      label,
      issues,
    );
  } else if (Object.hasOwn(manifest, 'host_permissions')) {
    issues.push(`${label}: Firefox MV2 must carry its host in permissions, not host_permissions`);
  }
}

export function verifyPanelManifestContract(manifest, spec, label, issues) {
  if (spec.browser === 'chrome') {
    if (!isRecord(manifest.side_panel) || manifest.side_panel.default_path !== 'sidepanel.html') {
      issues.push(label + ': Chrome side_panel.default_path must be exactly sidepanel.html');
    }
    if (Object.hasOwn(manifest, 'sidebar_action')) {
      issues.push(label + ': Chrome MV3 must not declare sidebar_action');
    }
    return;
  }

  if (!isRecord(manifest.sidebar_action) || manifest.sidebar_action.default_panel !== 'sidepanel.html') {
    issues.push(label + ': Firefox sidebar_action.default_panel must be exactly sidepanel.html');
  }
  if (!isRecord(manifest.sidebar_action) || manifest.sidebar_action.open_at_install !== false) {
    issues.push(label + ': Firefox sidebar_action.open_at_install must be false');
  }
  if (Object.hasOwn(manifest, 'side_panel')) {
    issues.push(label + ': Firefox MV2 must not declare side_panel');
  }
}

function verifyBrowserSpecificSettings(manifest, spec, label, issues) {
  if (spec.browser === 'chrome') {
    if (Object.hasOwn(manifest, 'browser_specific_settings')) {
      issues.push(`${label}: Chrome must not declare browser_specific_settings`);
    }
    return;
  }

  const settings = manifest.browser_specific_settings;
  if (!isRecord(settings)) {
    issues.push(`${label}: browser_specific_settings must contain Firefox release metadata`);
    return;
  }
  const gecko = settings.gecko;
  if (!isRecord(gecko)) {
    issues.push(`${label}: browser_specific_settings.gecko must be an object`);
    return;
  }
  if (gecko.strict_min_version !== spec.minimumFirefoxVersion) {
    issues.push(
      `${label}: browser_specific_settings.gecko.strict_min_version must be exactly ${spec.minimumFirefoxVersion}, received ${String(gecko.strict_min_version)}`,
    );
  }
  if (Object.hasOwn(gecko, 'id')) {
    issues.push(
      `${label}: browser_specific_settings.gecko.id must remain absent until a stable Firefox add-on ID is explicitly approved`,
    );
  }

  const dataCollection = gecko.data_collection_permissions;
  if (!isRecord(dataCollection)) {
    issues.push(
      `${label}: browser_specific_settings.gecko.data_collection_permissions must be an object`,
    );
    return;
  }
  verifyExactArray(
    dataCollection.required,
    spec.requiredDataCollectionPermissions,
    'browser_specific_settings.gecko.data_collection_permissions.required',
    label,
    issues,
  );
  if (Object.hasOwn(dataCollection, 'optional')) {
    issues.push(
      `${label}: browser_specific_settings.gecko.data_collection_permissions.optional must be absent when no data is collected`,
    );
  }
}

export function verifyBuild(spec, outputRoot) {
  const issues = [];
  const label = `${spec.browser}/${spec.profile}`;
  const buildRoot = resolve(outputRoot, spec.directory);
  const manifestPath = resolve(buildRoot, 'manifest.json');
  const manifest = readJson(manifestPath, label, issues);
  if (!isRecord(manifest)) return issues;

  if (manifest.manifest_version !== spec.manifestVersion) {
    issues.push(
      `${label}: manifest_version must be ${spec.manifestVersion}, received ${String(manifest.manifest_version)}`,
    );
  }
  if (spec.browser === 'chrome') {
    if (manifest.minimum_chrome_version !== spec.minimumChromeVersion) {
      issues.push(
        `${label}: minimum_chrome_version must be exactly ${spec.minimumChromeVersion}, received ${String(manifest.minimum_chrome_version)}`,
      );
    }
  } else if (Object.hasOwn(manifest, 'minimum_chrome_version')) {
    issues.push(`${label}: minimum_chrome_version must be absent`);
  }
  verifyBrowserSpecificSettings(manifest, spec, label, issues);
  verifyWebAccessibleResources(manifest, spec, label, issues);

  verifyPermissions(manifest, spec, label, issues);
  verifyContentScripts(manifest, spec, label, issues);
  verifyPanelManifestContract(manifest, spec, label, issues);
  verifyLocalReferences(manifest, buildRoot, label, issues);
  verifyLazyContentRuntime(buildRoot, label, issues);
  return issues;
}

export function verifyBuildMatrix(outputRoot = resolve('.output')) {
  const absoluteOutputRoot = resolve(outputRoot);
  const issues = BUILD_MATRIX.flatMap((spec) => verifyBuild(spec, absoluteOutputRoot));
  if (issues.length > 0) throw new BuildMatrixVerificationError(issues);
  return Object.freeze({
    builds: Object.freeze(BUILD_MATRIX.map((spec) => spec.directory)),
    outputRoot: absoluteOutputRoot,
  });
}

export async function waitForBuildMatrixManifests(
  outputRoot = resolve('.output'),
  {
    exists = existsSync,
    intervalMs = 100,
    sleep = (delay) => new Promise((resolveSleep) => setTimeout(resolveSleep, delay)),
    timeoutMs = 30_000,
  } = {},
) {
  const absoluteOutputRoot = resolve(outputRoot);
  const manifestPaths = BUILD_MATRIX.map((spec) => resolve(
    absoluteOutputRoot,
    spec.directory,
    'manifest.json',
  ));
  const deadline = Date.now() + timeoutMs;

  while (true) {
    const missing = manifestPaths.filter((manifestPath) => !exists(manifestPath));
    if (missing.length === 0) return Object.freeze([...manifestPaths]);
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out waiting for build manifests:\n${missing
          .map((manifestPath) => `- ${displayPath(manifestPath)}`)
          .join('\n')}`,
      );
    }
    await sleep(intervalMs);
  }
}

export function parseCliArgs(args) {
  let outputRoot = resolve('.output');
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--root') {
      const value = args[index + 1];
      if (!value) throw new Error('--root requires a directory path.');
      outputRoot = resolve(value);
      index += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      return { help: true, outputRoot };
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  return { help: false, outputRoot };
}

export async function runCli(args = process.argv.slice(2)) {
  const parsed = parseCliArgs(args);
  if (parsed.help) {
    console.log('Usage: node tools/verify-build-matrix.mjs [--root <output-directory>]');
    return 0;
  }

  await waitForBuildMatrixManifests(parsed.outputRoot);
  const result = verifyBuildMatrix(parsed.outputRoot);
  console.log(
    `Verified ${result.builds.length} browser/profile builds in ${displayPath(result.outputRoot)}.`,
  );
  return 0;
}

function sameExecutablePath(left, right) {
  const normalizedLeft = resolve(left);
  const normalizedRight = resolve(right);
  return process.platform === 'win32'
    ? normalizedLeft.toLowerCase() === normalizedRight.toLowerCase()
    : normalizedLeft === normalizedRight;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && sameExecutablePath(process.argv[1], currentFile)) {
  try {
    process.exitCode = await runCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
