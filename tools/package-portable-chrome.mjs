#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectBuildEntries, createDeterministicExtensionZip, assertPackagableSourceEntry } from './package-extension-builds.mjs';
import { inspectArchiveEntryName, isPrivateOrSecretPackagePath, validateExtensionPackageBytes } from './validate-extension-packages.mjs';
import { resolveQualifiedOutputRoot, resolveQualifiedBuildDirectory, resolveQualificationReportRoot } from './qualified-output-root.mjs';
import { sourceFingerprint } from './qualification-fingerprint.mjs';
import { verifyBuildIdentity } from './verify-qualified-builds.mjs';
import { BUILD_MATRIX, verifyBuild } from './verify-build-matrix.mjs';

const CHROME = BUILD_MATRIX.find((spec) => spec.browser === 'chrome' && spec.profile === 'production');
const BUILD_DIRECTORIES = new Set(['_locales', 'assets', 'chunks', 'content-scripts', 'guide', 'icon', 'icons', 'licenses']);
const BUILD_EXTENSIONS = new Set(['.css', '.gif', '.html', '.ico', '.jpeg', '.jpg', '.js', '.json', '.png', '.svg', '.txt', '.wasm', '.webp', '.woff', '.woff2', '.ttf']);
const ROOT_BUILD_FILES = new Set(['background.js', 'manifest.json', 'options.html', 'page-bridge.js', 'page-write-runner.js', 'popup.html', 'raccodeck-build.json', 'showcase.html', 'sidepanel.html']);
const PRIVATE_SEGMENTS = /^(?:src|node_modules|profiles?|screenshots?|logs?|downloads?|settings|preferences|cookies|local storage|session storage|indexeddb|user data|default)$/i;
// These checked-in public guide illustrations are sanitized vectors, not captured account screenshots.
const PUBLIC_GUIDE_ILLUSTRATIONS = new Set([
  'guide/screenshots/command-center-redacted.svg',
  'guide/screenshots/field-option-inspector-redacted.svg',
  'guide/screenshots/options-redwood-redacted.svg',
  'guide/screenshots/uat-checklist-redacted.svg',
]);
const DOCUMENTS = Object.freeze([
  ['USER-GUIDE.txt', 'docs/guides/CHROME_PORTABLE_GUIDE.md'],
  ['LICENSE.txt', 'LICENSE'],
  ['PRIVACY.txt', 'PRIVACY.md'],
]);

function sorted(entries) {
  return [...entries].sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0);
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function entryFingerprint(entries) {
  const hash = createHash('sha256');
  for (const entry of sorted(entries)) hash.update(entry.path).update('\0').update(entry.bytes).update('\0');
  return hash.digest('hex');
}

function isInside(parent, candidate) {
  const path = relative(parent, candidate);
  return path !== '' && path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function assertNoLinkedAncestors(root, path) {
  if (path !== root && !isInside(root, path)) throw new Error('Path must stay within the project.');
  let cursor = path;
  while (true) {
    // lstat also detects dangling links, which existsSync intentionally follows.
    let stats;
    try { stats = lstatSync(cursor); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (stats?.isSymbolicLink()) throw new Error(`Symbolic links or junctions are forbidden: ${cursor}`);
    if (cursor === root) break;
    cursor = dirname(cursor);
  }
}

export function inspectPortableBuildPath(path, directory = false) {
  const inspected = inspectArchiveEntryName(path);
  if (inspected.issues.length || inspected.normalizedName !== path) throw new Error(`Unsafe build path: ${path}`);
  const segments = path.split('/');
  if (segments.some((segment) => segment.startsWith('.') || /[. ]$|[<>"|?*\x00-\x1f]/.test(segment)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment))) {
    throw new Error(`Unsafe Windows build path: ${path}`);
  }
  const approvedGuideIllustration = directory ? path === 'guide/screenshots' : PUBLIC_GUIDE_ILLUSTRATIONS.has(path);
  if (isPrivateOrSecretPackagePath(path)
    || (!approvedGuideIllustration && segments.some((segment) => PRIVATE_SEGMENTS.test(segment)))) {
    throw new Error(`Private or secret build path is forbidden: ${path}`);
  }
  if (!directory && segments.length === 1 && !ROOT_BUILD_FILES.has(path)) {
    throw new Error(`Unexpected build root file: ${path}`);
  }
  if ((segments.length > 1 || directory) && !BUILD_DIRECTORIES.has(segments[0])) {
    throw new Error(`Unexpected build directory: ${path}`);
  }
  if (!directory && !BUILD_EXTENSIONS.has(extname(path).toLowerCase())) {
    throw new Error(`Unexpected build file type: ${path}`);
  }
}

// Inspect the complete tree using names and lstat only, BEFORE any content reader.
export function preflightPortableBuild(buildRoot) {
  const buildPath = resolve(buildRoot);
  const rootStats = lstatSync(buildPath);
  assertPackagableSourceEntry(buildPath, rootStats);
  if (!rootStats.isDirectory()) throw new Error('Build root must be a real directory.');
  const files = [];
  const seen = new Map();
  const visit = (directory) => {
    for (const name of readdirSync(directory).sort()) {
      const absolute = resolve(directory, name);
      const path = relative(buildPath, absolute).replaceAll('\\', '/');
      const stats = lstatSync(absolute);
      assertPackagableSourceEntry(path, stats);
      inspectPortableBuildPath(path, stats.isDirectory());
      const key = path.toLowerCase();
      if (seen.has(key)) throw new Error(`Case-insensitive build path collision: ${seen.get(key)} and ${path}`);
      seen.set(key, path);
      if (stats.isDirectory()) visit(absolute);
      else files.push(path);
    }
  };
  visit(buildPath);
  return Object.freeze(files.sort());
}

function resolvePaths(root, outputRoot, packageRoot) {
  if (!outputRoot || !packageRoot) throw new Error('Both --output-root and --package-root are required.');
  const projectRoot = resolve(root);
  // The standard resolver also permits .output; portable delivery deliberately does not.
  const isolatedOutput = resolveQualifiedOutputRoot(outputRoot, projectRoot);
  resolveQualificationReportRoot(relative(projectRoot, isolatedOutput), projectRoot);
  const destination = resolveQualificationReportRoot(packageRoot, projectRoot);
  if (destination === isolatedOutput || isInside(isolatedOutput, destination) || isInside(destination, isolatedOutput)) {
    throw new Error('Build and package roots must be separate, non-overlapping directories.');
  }
  const buildDirectory = resolveQualifiedBuildDirectory(isolatedOutput, CHROME.directory);
  for (const path of [buildDirectory, destination]) assertNoLinkedAncestors(projectRoot, path);
  if (existsSync(destination)) throw new Error('Package destination already exists; choose a new --package-root.');
  return { projectRoot, outputRoot: isolatedOutput, packageRoot: destination, buildDirectory };
}

function readApprovedDocument(root, path) {
  const absolute = resolve(root, path);
  assertNoLinkedAncestors(root, absolute);
  if (!lstatSync(absolute).isFile()) throw new Error(`Approved document must be a regular file: ${path}`);
  return readFileSync(absolute);
}

function startHere(version) {
  return Buffer.from(`RaccoDeck ${version} - Chrome portable beta\n\n`
    + '1. Extract the WHOLE ZIP to a stable local folder. Do not run it inside the ZIP.\n'
    + '2. Open chrome://extensions in Chrome 135 or later and turn on Developer mode.\n'
    + '3. Click Load unpacked and select the chrome-extension folder (it contains manifest.json).\n'
    + '4. Open RaccoDeck Options to choose your features. All features start OFF on a fresh installation.\n\n'
    + 'Keep the extracted folder in place. This is an unpacked beta, not a Chrome Web Store installation.\n'
    + 'Existing or imported preferences are preserved; this package does not reset an existing installation.\n'
    + 'Read USER-GUIDE.txt for setup, permissions, updates, troubleshooting and safe feedback.\n', 'utf8');
}

export async function packagePortableChrome({ root = process.cwd(), outputRoot, packageRoot } = {}) {
  const paths = resolvePaths(root, outputRoot, packageRoot);
  preflightPortableBuild(paths.buildDirectory);
  const packageJson = JSON.parse(readApprovedDocument(paths.projectRoot, 'package.json').toString('utf8'));
  if (packageJson.name !== 'raccodeck' || !/^\d+\.\d+\.\d+(?:\.\d+)?$/.test(packageJson.version)) {
    throw new Error('Expected the current raccodeck package and a safe Chrome version.');
  }
  const buildEntries = collectBuildEntries(paths.buildDirectory);
  const identityEntry = buildEntries.find((entry) => entry.path === 'raccodeck-build.json');
  if (!identityEntry) throw new Error('Missing raccodeck-build.json.');
  const identity = JSON.parse(identityEntry.bytes.toString('utf8'));
  const expectedSource = sourceFingerprint(paths.projectRoot);
  const identityIssues = verifyBuildIdentity(identity, CHROME, expectedSource, packageJson.version, 'off');
  // Require explicit policy evidence even while older identity helpers support schema 1.
  if (identity.featureDefaults !== 'off') identityIssues.push('Portable packages require explicit featureDefaults: off.');
  if (identityIssues.length) throw new Error(identityIssues.join('\n'));

  const extensionZip = await createDeterministicExtensionZip(buildEntries);
  // In-memory validation comes before verifyBuild's disk reference reads.
  await validateExtensionPackageBytes(extensionZip, { spec: CHROME, expectedVersion: packageJson.version });
  const buildIssues = verifyBuild(CHROME, paths.outputRoot);
  if (buildIssues.length) throw new Error(buildIssues.join('\n'));

  const packageInfo = {
    schemaVersion: 1,
    product: 'raccodeck',
    version: packageJson.version,
    browser: 'chrome',
    hostProfile: 'production',
    featureDefaults: 'off',
    freshInstallationOnly: true,
    sourceFingerprint: expectedSource,
    buildFingerprint: entryFingerprint(buildEntries),
    builtAt: identity.builtAt,
    qualification: 'Packaging checks only; not full feature or authenticated NetSuite qualification.',
  };
  const wrapperEntries = [
    ...buildEntries.map((entry) => ({ path: `chrome-extension/${entry.path}`, bytes: entry.bytes })),
    ...DOCUMENTS.map(([path, source]) => ({ path, bytes: readApprovedDocument(paths.projectRoot, source) })),
    { path: 'START-HERE.txt', bytes: startHere(packageJson.version) },
    { path: 'PACKAGE-INFO.json', bytes: Buffer.from(`${JSON.stringify(packageInfo, null, 2)}\n`) },
  ];
  wrapperEntries.push({ path: 'SHA256SUMS.txt', bytes: Buffer.from(sorted(wrapperEntries)
    .map((entry) => `${sha256(entry.bytes)}  ${entry.path}\n`).join('')) });
  const archive = await createDeterministicExtensionZip(wrapperEntries);
  // Async compression must not allow stale/mixed build bytes to be delivered.
  preflightPortableBuild(paths.buildDirectory);
  if (sourceFingerprint(paths.projectRoot) !== expectedSource
    || entryFingerprint(collectBuildEntries(paths.buildDirectory)) !== packageInfo.buildFingerprint) {
    throw new Error('Source or build changed during packaging; rebuild and retry in a new destination.');
  }

  resolvePaths(paths.projectRoot, paths.outputRoot, paths.packageRoot);
  mkdirSync(dirname(paths.packageRoot), { recursive: true });
  mkdirSync(paths.packageRoot); // exclusive reservation; never replace any existing delivery.
  const fileName = `raccodeck-${packageJson.version}-chrome-portable.zip`;
  const archivePath = resolve(paths.packageRoot, fileName);
  writeFileSync(archivePath, archive, { flag: 'wx' });
  writeFileSync(`${archivePath}.sha256`, `${sha256(archive)}  ${fileName}\n`, { flag: 'wx' });
  // The expanded delivery is the same snapshot as the ZIP, ready for disposable browser checks.
  for (const entry of wrapperEntries) {
    const destination = resolve(paths.packageRoot, ...entry.path.split('/'));
    assertNoLinkedAncestors(paths.packageRoot, destination);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, entry.bytes, { flag: 'wx' });
  }
  return Object.freeze({
    archivePath,
    archiveSha256: sha256(archive),
    bytes: archive.length,
    packageRoot: paths.packageRoot,
    extensionDirectory: resolve(paths.packageRoot, 'chrome-extension'),
    packageInfo: Object.freeze(packageInfo),
  });
}

export function parsePortableChromeArguments(args, root = process.cwd()) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) return { help: true };
  const values = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    if (!['--output-root', '--package-root'].includes(flag)) throw new Error(`Unknown argument: ${flag}`);
    if (Object.hasOwn(values, flag)) throw new Error(`${flag} may only be provided once.`);
    if (!args[index + 1] || args[index + 1].startsWith('--')) throw new Error(`${flag} requires a directory path.`);
    values[flag] = args[index + 1];
  }
  const paths = resolvePaths(root, values['--output-root'], values['--package-root']);
  return { root: paths.projectRoot, outputRoot: paths.outputRoot, packageRoot: paths.packageRoot };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parsePortableChromeArguments(process.argv.slice(2));
    if (args.help) console.log('Usage: node tools/package-portable-chrome.mjs --output-root <isolated .local build root> --package-root <new .local delivery root>');
    else console.log(JSON.stringify(await packagePortableChrome(args), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
