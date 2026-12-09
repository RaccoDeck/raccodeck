#!/usr/bin/env node

import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { homedir } from 'node:os';
import {
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';

export const CANONICAL_CHROME_BUILD = join('.output', 'chrome-mv3');
export const STALE_CHROME_BUILD = join('.output', 'chrome-production');

const INPUT_DIRECTORIES = Object.freeze(['entrypoints', 'public', 'src']);
const INPUT_FILES = Object.freeze([
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'wxt.config.ts',
]);
const REQUIRED_ARTIFACTS = Object.freeze([
  'manifest.json',
  'background.js',
  join('content-scripts', 'content.js'),
]);
const PRODUCTION_HOST = 'https://*.netsuite.com/*';

function displayPath(value) {
  return value.replaceAll('\\', '/');
}

function walkFiles(directory) {
  if (!existsSync(directory)) return [];
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

function newestFile(paths) {
  let result;
  for (const path of paths) {
    if (!existsSync(path)) continue;
    const modifiedAt = statSync(path).mtimeMs;
    if (!result || modifiedAt > result.modifiedAt) result = { modifiedAt, path };
  }
  return result;
}

function oldestFile(paths) {
  let result;
  for (const path of paths) {
    if (!existsSync(path)) continue;
    const modifiedAt = statSync(path).mtimeMs;
    if (!result || modifiedAt < result.modifiedAt) result = { modifiedAt, path };
  }
  return result;
}

function readManifest(path, issues) {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    issues.push(`Chrome manifest is invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

function hasProductionContentScript(manifest) {
  return Array.isArray(manifest?.content_scripts)
    && manifest.content_scripts.some((entry) => (
      entry?.all_frames === true
      && Array.isArray(entry.matches)
      && entry.matches.includes(PRODUCTION_HOST)
      && Array.isArray(entry.js)
      && entry.js.includes('content-scripts/content.js')
    ));
}

function quoteShell(value) {
  const text = String(value);
  return process.platform === 'win32'
    ? `'${text.replaceAll("'", "''")}'`
    : `'${text.replaceAll("'", "'\"'\"'")}'`;
}

function canonicalPath(value) {
  return existsSync(value) ? realpathSync(value) : resolve(value);
}

function isDedicatedUserDataDir(value) {
  if (!value?.trim()) return false;
  const home = homedir();
  const standardDir = process.platform === 'win32'
    ? join(process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'Google', 'Chrome', 'User Data')
    : process.platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Google', 'Chrome')
      : join(process.env.CHROME_CONFIG_HOME ?? process.env.XDG_CONFIG_HOME ?? join(home, '.config'), 'google-chrome');
  const location = relative(canonicalPath(standardDir), canonicalPath(value));
  return location === '..' || location.startsWith(`..${sep}`) || isAbsolute(location);
}

export class NextUatReadinessError extends Error {
  constructor(issues) {
    super(`Next UAT readiness failed with ${issues.length} issue(s):\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
    this.name = 'NextUatReadinessError';
    this.issues = Object.freeze([...issues]);
  }
}

export function buildChromeLaunchCommand(options) {
  if (!options?.url) return undefined;
  const userDataDir = options.userDataDir ?? options.profilePath;
  if (!isDedicatedUserDataDir(userDataDir)) return undefined;
  const chrome = options.chromePath
    ?? (process.platform === 'win32'
      ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
      : 'google-chrome');
  const command = [
    process.platform === 'win32' ? `& ${quoteShell(chrome)}` : quoteShell(chrome),
    `--user-data-dir=${quoteShell(userDataDir)}`,
  ];
  if (options.profileDirectory) {
    command.push(`--profile-directory=${quoteShell(options.profileDirectory)}`);
  }
  command.push(
    `--load-extension=${quoteShell(options.extensionPath)}`,
    quoteShell(options.url),
  );
  return command.join(' ');
}

export function verifyNextUatReadiness(projectRoot, options = {}) {
  const root = resolve(projectRoot);
  const buildRoot = resolve(root, CANONICAL_CHROME_BUILD);
  const artifactPaths = REQUIRED_ARTIFACTS.map((path) => join(buildRoot, path));
  const issues = [];

  for (const path of artifactPaths) {
    if (!existsSync(path)) issues.push(`Missing required Chrome artifact: ${displayPath(relative(root, path))}`);
  }

  const manifest = readManifest(join(buildRoot, 'manifest.json'), issues);
  if (manifest && manifest.manifest_version !== 3) {
    issues.push(`Chrome artifact must use Manifest V3; received ${String(manifest.manifest_version)}`);
  }
  if (manifest && !hasProductionContentScript(manifest)) {
    issues.push(`Chrome artifact must inject content-scripts/content.js into ${PRODUCTION_HOST} with all_frames enabled`);
  }

  const inputPaths = [
    ...INPUT_FILES.map((path) => join(root, path)),
    ...INPUT_DIRECTORIES.flatMap((path) => walkFiles(join(root, path))),
  ];
  const newestInput = newestFile(inputPaths);
  const oldestArtifact = oldestFile(artifactPaths);
  if (newestInput && oldestArtifact && oldestArtifact.modifiedAt < newestInput.modifiedAt) {
    issues.push(
      `Chrome artifact is stale: ${displayPath(relative(root, oldestArtifact.path))} is older than ${displayPath(relative(root, newestInput.path))}`,
    );
  }

  if (issues.length) throw new NextUatReadinessError(issues);

  const report = {
    buildRoot,
    launchCommand: buildChromeLaunchCommand({
      chromePath: options.chromePath,
      extensionPath: buildRoot,
      profileDirectory: options.profileDirectory,
      profilePath: options.profilePath,
      userDataDir: options.userDataDir,
      url: options.url,
    }),
    newestInput,
    oldestArtifact,
    staleBuildRoot: resolve(root, STALE_CHROME_BUILD),
  };
  return report;
}

function parseCliArguments(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (![
      '--chrome',
      '--profile',
      '--profile-directory',
      '--project-root',
      '--url',
      '--user-data-dir',
    ].includes(argument)) {
      throw new Error(`Unknown argument: ${argument}`);
    }
    const value = argv[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${argument} requires a value`);
    index += 1;
    if (argument === '--chrome') options.chromePath = value;
    if (argument === '--profile' || argument === '--user-data-dir') options.userDataDir = value;
    if (argument === '--profile-directory') options.profileDirectory = value;
    if (argument === '--project-root') options.projectRoot = value;
    if (argument === '--url') options.url = value;
  }
  return options;
}

function isMainModule() {
  const invoked = process.argv[1];
  return Boolean(invoked) && resolve(invoked) === fileURLToPath(import.meta.url);
}

if (isMainModule()) {
  try {
    const options = parseCliArguments(process.argv.slice(2));
    const projectRoot = options.projectRoot
      ? (isAbsolute(options.projectRoot) ? options.projectRoot : resolve(options.projectRoot))
      : process.cwd();
    const report = verifyNextUatReadiness(projectRoot, options);
    console.log('Next UAT readiness: READY');
    console.log(`Canonical Chrome artifact: ${displayPath(report.buildRoot)}`);
    console.log(`Do not load the stale legacy path: ${displayPath(report.staleBuildRoot)}`);
    if (report.launchCommand) {
      console.log('\nChrome launch command:\n');
      console.log(report.launchCommand);
    } else {
      console.log('\nPass --user-data-dir <dedicated Chrome UAT directory> and --url <NetSuite Next URL> to print a launch command.');
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
