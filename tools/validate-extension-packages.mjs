#!/usr/bin/env node

import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
} from 'node:fs';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import {
  BUILD_MATRIX,
  ESM_CONTENT_RUNTIME_FILE,
  PACKAGED_CONTENT_SCRIPT_FILE,
  verifyPanelManifestContract,
  verifyContentScripts,
  verifyWebAccessibleResources,
} from './verify-build-matrix.mjs';

const DEFAULT_PACKAGE_NAME = 'raccodeck';
const FORBIDDEN_PERMISSIONS = Object.freeze(['activeTab', 'tabs']);
const SECRET_EXTENSIONS = Object.freeze([
  '.crt',
  '.key',
  '.log',
  '.p12',
  '.pem',
  '.pfx',
]);
const PRIVATE_DIRECTORY_PREFIXES = Object.freeze([
  'docs/evidence/',
  'docs/local/',
  'docs/outreach-private/',
  'docs/private/',
  'docs/scratch/',
  'docs/similarity/',
]);

export class ExtensionPackageValidationError extends Error {
  constructor(issues) {
    super(
      `Extension package validation failed with ${issues.length} issue(s):\n${issues
        .map((issue) => `- ${issue}`)
        .join('\n')}`,
    );
    this.name = 'ExtensionPackageValidationError';
    this.issues = Object.freeze([...issues]);
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stableCompare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function safePackageToken(value, label) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(value)) {
    throw new Error(`Unsafe ${label}: ${String(value)}`);
  }
  return value;
}

export function getExtensionPackageFileName(
  spec,
  version,
  packageName = DEFAULT_PACKAGE_NAME,
) {
  const safeName = safePackageToken(packageName, 'package name');
  const safeVersion = safePackageToken(version, 'package version');
  return `${safeName}-${safeVersion}-${spec.browser}-${spec.profile}.zip`;
}

export function inspectArchiveEntryName(rawName) {
  const issues = [];
  if (typeof rawName !== 'string' || rawName.length === 0) {
    return { issues: ['entry name must be a non-empty string'], normalizedName: '' };
  }
  if (rawName.includes('\0')) issues.push('entry name contains a null byte');
  if (rawName.includes('\\')) issues.push('entry name contains a backslash');
  if (rawName.startsWith('/') || rawName.startsWith('\\')) {
    issues.push('entry name is absolute');
  }
  if (/^[A-Za-z]:/.test(rawName)) issues.push('entry name contains a drive prefix');
  if (rawName.includes(':')) issues.push('entry name contains a colon');

  const slashName = rawName.replaceAll('\\', '/');
  const directory = slashName.endsWith('/');
  const segments = slashName.split('/');
  if (directory) segments.pop();
  if (segments.some((segment) => segment.length === 0)) {
    issues.push('entry name contains an empty path segment');
  }
  if (segments.includes('.')) issues.push('entry name contains a dot path segment');
  if (segments.includes('..')) issues.push('entry name contains path traversal');

  return {
    issues: [...new Set(issues)],
    normalizedName: segments.join('/') + (directory ? '/' : ''),
  };
}

export function isPrivateOrSecretPackagePath(path) {
  const normalized = path.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase();
  const withoutDirectorySuffix = normalized.replace(/\/$/, '');
  const segments = withoutDirectorySuffix.split('/');
  const fileName = segments.at(-1) ?? '';

  if (segments.includes('.git') || segments.includes('node_modules')) return true;

  if (segments.some((segment) => segment === '.env' || segment.startsWith('.env.'))) {
    return true;
  }
  if (/\.(?:private|local)\.[^/]+$/i.test(fileName)) return true;
  if (fileName === 'pre_production_audit.md') return true;
  if (PRIVATE_DIRECTORY_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  if (SECRET_EXTENSIONS.some((extension) => fileName.endsWith(extension))) {
    return true;
  }
  if (/^(?:credentials?|secrets?|tokens?)(?:\.[a-z0-9._-]+)?$/i.test(fileName)) {
    return true;
  }
  return false;
}

function exactStringArray(value, expected, field, label, issues) {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    issues.push(`${label}: ${field} must be an array of strings`);
    return;
  }
  const duplicates = value.filter((entry, index) => value.indexOf(entry) !== index);
  if (duplicates.length > 0) {
    issues.push(`${label}: ${field} contains duplicate values`);
  }
  const actualSorted = [...value].sort(stableCompare);
  const expectedSorted = [...expected].sort(stableCompare);
  if (
    actualSorted.length !== expectedSorted.length
    || actualSorted.some((entry, index) => entry !== expectedSorted[index])
  ) {
    issues.push(
      `${label}: ${field} must be exactly [${expected.join(', ')}], received [${value.join(', ')}]`,
    );
  }
}

function addStringReference(references, field, value) {
  if (typeof value === 'string' && value.length > 0) references.push({ field, value });
}

function addStringListReferences(references, field, value) {
  if (!Array.isArray(value)) return;
  value.forEach((entry, index) => addStringReference(references, `${field}[${index}]`, entry));
}

function addIconReferences(references, field, value) {
  if (typeof value === 'string') {
    addStringReference(references, field, value);
    return;
  }
  if (!isRecord(value)) return;
  for (const [size, path] of Object.entries(value)) {
    addStringReference(references, `${field}.${size}`, path);
  }
}

function manifestLocalReferences(manifest) {
  const references = [];
  addIconReferences(references, 'icons', manifest.icons);
  addIconReferences(references, 'action.default_icon', manifest.action?.default_icon);
  addIconReferences(references, 'browser_action.default_icon', manifest.browser_action?.default_icon);
  addStringReference(references, 'action.default_popup', manifest.action?.default_popup);
  addStringReference(references, 'browser_action.default_popup', manifest.browser_action?.default_popup);
  addStringReference(references, 'background.service_worker', manifest.background?.service_worker);
  addStringListReferences(references, 'background.scripts', manifest.background?.scripts);
  addStringReference(references, 'options_ui.page', manifest.options_ui?.page);
  addStringReference(references, 'options_page', manifest.options_page);
  addStringReference(references, 'side_panel.default_path', manifest.side_panel?.default_path);
  addStringReference(references, 'sidebar_action.default_panel', manifest.sidebar_action?.default_panel);

  if (Array.isArray(manifest.content_scripts)) {
    manifest.content_scripts.forEach((contentScript, index) => {
      addStringListReferences(references, `content_scripts[${index}].js`, contentScript?.js);
      addStringListReferences(references, `content_scripts[${index}].css`, contentScript?.css);
    });
  }
  return references;
}

function verifyLocalReference(reference, entryNames, label, issues) {
  const inspected = inspectArchiveEntryName(reference.value);
  if (inspected.issues.length > 0 || inspected.normalizedName !== reference.value) {
    issues.push(`${label}: ${reference.field} has unsafe local path ${reference.value}`);
    return;
  }
  if (!entryNames.has(reference.value)) {
    issues.push(`${label}: ${reference.field} references missing package file ${reference.value}`);
  }
}

function verifyBrowserRuntimeShape(manifest, spec, entryNames, label, issues) {
  if (!isRecord(manifest.background)) {
    issues.push(`${label}: background must be declared`);
  }

  if (spec.browser === 'chrome') {
    if (typeof manifest.background?.service_worker !== 'string') {
      issues.push(`${label}: Chrome MV3 requires background.service_worker`);
    }
    if (Object.hasOwn(manifest.background ?? {}, 'scripts')) {
      issues.push(`${label}: Chrome MV3 must not declare background.scripts`);
    }
    if (!isRecord(manifest.action) || typeof manifest.action.default_popup !== 'string') {
      issues.push(`${label}: Chrome MV3 requires action.default_popup`);
    }
    if (Object.hasOwn(manifest, 'browser_action')) {
      issues.push(`${label}: Chrome MV3 must not declare browser_action`);
    }
  } else {
    if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
      issues.push(`${label}: Firefox MV2 requires background.scripts`);
    }
    if (Object.hasOwn(manifest.background ?? {}, 'service_worker')) {
      issues.push(`${label}: Firefox MV2 must not declare background.service_worker`);
    }
    if (!isRecord(manifest.browser_action) || typeof manifest.browser_action.default_popup !== 'string') {
      issues.push(`${label}: Firefox MV2 requires browser_action.default_popup`);
    }
    if (Object.hasOwn(manifest, 'action')) {
      issues.push(`${label}: Firefox MV2 must not declare action`);
    }
  }

  verifyPanelManifestContract(manifest, spec, label, issues);

  if (!isRecord(manifest.icons) || Object.keys(manifest.icons).length === 0) {
    issues.push(`${label}: icons must reference packaged files`);
  }
  for (const reference of manifestLocalReferences(manifest)) {
    verifyLocalReference(reference, entryNames, label, issues);
  }
}

function verifyContentScriptShape(manifest, spec, label, issues) {
  verifyContentScripts(manifest, spec, label, issues);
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
  exactStringArray(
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

export function validateManifestForBuild(
  manifest,
  spec,
  expectedVersion,
  entryNames,
) {
  const issues = [];
  const label = `${spec.browser}/${spec.profile}`;
  if (!isRecord(manifest)) return [`${label}: manifest.json must contain an object`];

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
  if (manifest.version !== expectedVersion) {
    issues.push(
      `${label}: manifest version must match package version ${expectedVersion}, received ${String(manifest.version)}`,
    );
  }
  verifyWebAccessibleResources(manifest, spec, label, issues);

  exactStringArray(manifest.permissions, spec.permissions, 'permissions', label, issues);
  exactStringArray(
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
    exactStringArray(
      manifest.host_permissions,
      [spec.hostPattern],
      'host_permissions',
      label,
      issues,
    );
  } else if (Object.hasOwn(manifest, 'host_permissions')) {
    issues.push(`${label}: Firefox MV2 must carry its host in permissions`);
  }

  verifyContentScriptShape(manifest, spec, label, issues);
  verifyBrowserRuntimeShape(manifest, spec, entryNames, label, issues);
  if (!entryNames.has(ESM_CONTENT_RUNTIME_FILE)) {
    issues.push(`${label}: missing packaged ESM content runtime ${ESM_CONTENT_RUNTIME_FILE}`);
  }

  if (typeof manifest.default_locale !== 'string' || manifest.default_locale.length === 0) {
    issues.push(`${label}: default_locale must identify a packaged locale`);
  } else {
    verifyLocalReference(
      {
        field: 'default_locale',
        value: `_locales/${manifest.default_locale}/messages.json`,
      },
      entryNames,
      label,
      issues,
    );
  }
  return issues;
}

function isZipSymlink(entry) {
  if (typeof entry.unixPermissions !== 'number') return false;
  return (entry.unixPermissions & 0o170000) === 0o120000;
}

export async function validateExtensionPackageBytes(
  bytes,
  { expectedVersion, spec },
) {
  const issues = [];
  const label = `${spec.browser}/${spec.profile}`;
  let archive;
  try {
    archive = await JSZip.loadAsync(bytes, { createFolders: false });
  } catch (error) {
    throw new ExtensionPackageValidationError([
      `${label}: invalid ZIP (${error instanceof Error ? error.message : String(error)})`,
    ]);
  }

  const entries = Object.values(archive.files);
  const seenCaseInsensitive = new Map();
  const fileNames = new Set();
  const manifestCandidates = [];

  for (const entry of entries) {
    const rawName = typeof entry.unsafeOriginalName === 'string'
      ? entry.unsafeOriginalName
      : entry.name;
    const rawInspection = inspectArchiveEntryName(rawName);
    const storedInspection = inspectArchiveEntryName(entry.name);
    for (const issue of rawInspection.issues) {
      issues.push(`${label}: unsafe raw ZIP entry ${JSON.stringify(rawName)}: ${issue}`);
    }
    for (const issue of storedInspection.issues) {
      issues.push(`${label}: unsafe stored ZIP entry ${JSON.stringify(entry.name)}: ${issue}`);
    }
    if (
      typeof entry.unsafeOriginalName === 'string'
      && entry.unsafeOriginalName !== entry.name
      && rawInspection.issues.length === 0
    ) {
      issues.push(
        `${label}: raw ZIP entry name differs from JSZip's stored name: ${JSON.stringify(entry.unsafeOriginalName)}`,
      );
    }

    const normalizedName = storedInspection.normalizedName || entry.name;
    const collisionKey = normalizedName.replace(/\/$/, '').toLowerCase();
    const previousName = seenCaseInsensitive.get(collisionKey);
    if (previousName !== undefined) {
      issues.push(
        `${label}: case-insensitive duplicate ZIP entries ${JSON.stringify(previousName)} and ${JSON.stringify(entry.name)}`,
      );
    } else {
      seenCaseInsensitive.set(collisionKey, entry.name);
    }

    if (isPrivateOrSecretPackagePath(rawName) || isPrivateOrSecretPackagePath(entry.name)) {
      issues.push(`${label}: private or secret file is forbidden: ${JSON.stringify(rawName)}`);
    }
    if (isZipSymlink(entry)) {
      issues.push(`${label}: symbolic link entry is forbidden: ${JSON.stringify(rawName)}`);
    }

    if (!entry.dir) {
      fileNames.add(entry.name);
      if (basename(entry.name).toLowerCase() === 'manifest.json') {
        manifestCandidates.push(entry.name);
      }
    }
  }

  if (
    manifestCandidates.length !== 1
    || manifestCandidates[0] !== 'manifest.json'
  ) {
    issues.push(
      `${label}: archive must contain exactly one root manifest.json; found [${manifestCandidates.join(', ')}]`,
    );
  }

  let manifest;
  const manifestEntry = archive.file('manifest.json');
  if (manifestEntry) {
    try {
      manifest = JSON.parse(await manifestEntry.async('string'));
    } catch (error) {
      issues.push(
        `${label}: invalid manifest.json (${error instanceof Error ? error.message : String(error)})`,
      );
    }
  }
  if (manifest !== undefined) {
    issues.push(...validateManifestForBuild(manifest, spec, expectedVersion, fileNames));
  }

  if (issues.length > 0) throw new ExtensionPackageValidationError(issues);
  return Object.freeze({
    entries: Object.freeze([...fileNames].sort(stableCompare)),
    manifest: Object.freeze(manifest),
    spec,
  });
}

function readPackageIdentity(packageJsonPath) {
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  return {
    name: safePackageToken(packageJson.name, 'package name'),
    version: safePackageToken(packageJson.version, 'package version'),
  };
}

export async function validateExtensionPackageMatrix({
  packageDirectory = resolve('.output', 'packages'),
  packageJsonPath = resolve('package.json'),
} = {}) {
  const identity = readPackageIdentity(packageJsonPath);
  const expectedNames = BUILD_MATRIX.map((spec) =>
    getExtensionPackageFileName(spec, identity.version, identity.name));
  const issues = [];

  if (!existsSync(packageDirectory) || !lstatSync(packageDirectory).isDirectory()) {
    throw new ExtensionPackageValidationError([
      `Package directory is missing: ${packageDirectory}`,
    ]);
  }
  if (lstatSync(packageDirectory).isSymbolicLink()) {
    throw new ExtensionPackageValidationError([
      `Package directory must not be a symbolic link: ${packageDirectory}`,
    ]);
  }

  const zipFiles = readdirSync(packageDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => entry.name)
    .sort(stableCompare);
  const expectedSorted = [...expectedNames].sort(stableCompare);
  if (
    zipFiles.length !== expectedSorted.length
    || zipFiles.some((entry, index) => entry !== expectedSorted[index])
  ) {
    issues.push(
      `Package directory must contain exactly [${expectedSorted.join(', ')}], received [${zipFiles.join(', ')}]`,
    );
  }

  const reports = [];
  for (const spec of BUILD_MATRIX) {
    const fileName = getExtensionPackageFileName(spec, identity.version, identity.name);
    const packagePath = resolve(packageDirectory, fileName);
    if (!existsSync(packagePath)) continue;
    const stats = lstatSync(packagePath);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      issues.push(`Package must be a regular file: ${packagePath}`);
      continue;
    }
    try {
      reports.push(await validateExtensionPackageBytes(readFileSync(packagePath), {
        expectedVersion: identity.version,
        spec,
      }));
    } catch (error) {
      if (error instanceof ExtensionPackageValidationError) {
        issues.push(...error.issues);
      } else {
        issues.push(error instanceof Error ? error.message : String(error));
      }
    }
  }

  if (issues.length > 0) throw new ExtensionPackageValidationError(issues);
  return Object.freeze({
    packageDirectory: resolve(packageDirectory),
    packages: Object.freeze(expectedSorted),
    reports: Object.freeze(reports),
  });
}

export function parseValidationCliArgs(args) {
  const parsed = {
    help: false,
    packageDirectory: resolve('.output', 'packages'),
    packageJsonPath: resolve('package.json'),
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--root') {
      if (!args[index + 1]) throw new Error('--root requires a directory path.');
      parsed.packageDirectory = resolve(args[index + 1]);
      index += 1;
    } else if (arg === '--package-json') {
      if (!args[index + 1]) throw new Error('--package-json requires a file path.');
      parsed.packageJsonPath = resolve(args[index + 1]);
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      parsed.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return parsed;
}

export async function runValidationCli(args = process.argv.slice(2)) {
  const parsed = parseValidationCliArgs(args);
  if (parsed.help) {
    console.log(
      'Usage: node tools/validate-extension-packages.mjs [--root <package-directory>] [--package-json <path>]',
    );
    return 0;
  }
  const result = await validateExtensionPackageMatrix(parsed);
  console.log(`Validated ${result.packages.length} extension packages in ${result.packageDirectory}.`);
  return 0;
}

function sameExecutablePath(left, right) {
  const leftPath = resolve(left);
  const rightPath = resolve(right);
  return process.platform === 'win32'
    ? leftPath.toLowerCase() === rightPath.toLowerCase()
    : leftPath === rightPath;
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && sameExecutablePath(process.argv[1], currentFile)) {
  try {
    process.exitCode = await runValidationCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
