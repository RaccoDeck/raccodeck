import { existsSync, realpathSync } from 'node:fs';
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
} from 'node:path';
import { BUILD_MATRIX } from './verify-build-matrix.mjs';

export const DEFAULT_QUALIFIED_OUTPUT_ROOT = '.output';
export const DEFAULT_QUALIFICATION_REPORT_ROOT = '.local/qualification';

function extractDirectoryArgument(args, flag, defaultValue) {
  const remaining = [];
  let directoryValue = defaultValue;
  let hasDirectory = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument !== flag) {
      remaining.push(argument);
      continue;
    }

    if (hasDirectory) throw new Error(`${flag} may only be provided once.`);
    const value = args[index + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`${flag} requires a directory path.`);
    }
    directoryValue = value;
    hasDirectory = true;
    index += 1;
  }

  return {
    directoryValue,
    remaining,
  };
}

function canonicalizeAllowMissing(path) {
  const missingSegments = [];
  let cursor = resolve(path);
  while (!existsSync(cursor)) {
    const parent = dirname(cursor);
    if (parent === cursor) return cursor;
    missingSegments.unshift(basename(cursor));
    cursor = parent;
  }
  return resolve(realpathSync.native(cursor), ...missingSegments);
}

function pathRelation(parent, candidate) {
  const pathWithinParent = relative(parent, candidate);
  return {
    atRoot: pathWithinParent === '',
    inside: pathWithinParent !== ''
      && pathWithinParent !== '..'
      && !pathWithinParent.startsWith(`..${sep}`)
      && !isAbsolute(pathWithinParent),
  };
}

function samePath(left, right) {
  return relative(left, right) === '';
}

function resolveStrictLocalRoot(value, cwd, flag) {
  const workspaceRoot = resolve(cwd);
  const localRoot = resolve(workspaceRoot, '.local');
  const requestedRoot = resolve(workspaceRoot, value);
  if (!pathRelation(localRoot, requestedRoot).inside) {
    throw new Error(`${flag} must be a strict descendant of .local.`);
  }

  const canonicalWorkspace = canonicalizeAllowMissing(workspaceRoot);
  const canonicalLocal = canonicalizeAllowMissing(localRoot);
  const canonicalRequested = canonicalizeAllowMissing(requestedRoot);
  if (!pathRelation(canonicalWorkspace, canonicalLocal).inside) {
    throw new Error('.local resolves outside the workspace.');
  }
  if (!pathRelation(canonicalLocal, canonicalRequested).inside) {
    throw new Error(`${flag} resolves outside .local through a symbolic link or junction.`);
  }
  return requestedRoot;
}

export function resolveQualifiedOutputRoot(value, cwd = process.cwd()) {
  const workspaceRoot = resolve(cwd);
  const requestedRoot = resolve(workspaceRoot, value);
  const defaultOutputRoot = resolve(workspaceRoot, DEFAULT_QUALIFIED_OUTPUT_ROOT);
  if (!samePath(requestedRoot, defaultOutputRoot)) {
    return resolveStrictLocalRoot(value, workspaceRoot, '--output-root');
  }

  const canonicalWorkspace = canonicalizeAllowMissing(workspaceRoot);
  const canonicalOutput = canonicalizeAllowMissing(requestedRoot);
  const canonicalDefaultOutput = resolve(
    canonicalWorkspace,
    DEFAULT_QUALIFIED_OUTPUT_ROOT,
  );
  if (samePath(canonicalOutput, canonicalDefaultOutput)) return requestedRoot;

  const canonicalLocal = canonicalizeAllowMissing(resolve(workspaceRoot, '.local'));
  if (
    pathRelation(canonicalWorkspace, canonicalLocal).inside
    && pathRelation(canonicalLocal, canonicalOutput).inside
  ) {
    return requestedRoot;
  }
  throw new Error('.output resolves outside its safe workspace location.');
}

export function resolveQualificationReportRoot(value, cwd = process.cwd()) {
  return resolveStrictLocalRoot(value, cwd, '--report-root');
}

function extractOutputRootArgument(args, cwd) {
  const parsed = extractDirectoryArgument(
    args,
    '--output-root',
    DEFAULT_QUALIFIED_OUTPUT_ROOT,
  );
  return {
    outputRoot: resolveQualifiedOutputRoot(parsed.directoryValue, cwd),
    remaining: parsed.remaining,
  };
}

function findBuildTarget(browser, profile) {
  const target = BUILD_MATRIX.find(
    (entry) => entry.browser === browser && entry.profile === profile,
  );
  if (!target) {
    throw new Error('Use browser chrome|firefox and mode production|internal-staging.');
  }
  return target;
}

export function resolveQualifiedBuildDirectory(outputRoot, directory) {
  const absoluteOutputRoot = resolve(outputRoot);
  const buildDirectory = resolve(absoluteOutputRoot, directory);
  if (!pathRelation(absoluteOutputRoot, buildDirectory).inside) {
    throw new Error(`Qualified build directory must stay inside its output root: ${directory}`);
  }
  const canonicalOutputRoot = canonicalizeAllowMissing(absoluteOutputRoot);
  const canonicalBuildDirectory = canonicalizeAllowMissing(buildDirectory);
  if (!pathRelation(canonicalOutputRoot, canonicalBuildDirectory).inside) {
    throw new Error(
      `Qualified build directory resolves outside its output root through a symbolic link or junction: ${directory}`,
    );
  }
  return buildDirectory;
}

export function resolveQualificationReportDirectory(reportRoot, directory) {
  const absoluteReportRoot = resolve(reportRoot);
  const reportDirectory = resolve(absoluteReportRoot, directory);
  if (!pathRelation(absoluteReportRoot, reportDirectory).inside) {
    throw new Error(`Qualification report directory must stay inside its report root: ${directory}`);
  }
  const canonicalReportRoot = canonicalizeAllowMissing(absoluteReportRoot);
  const canonicalReportDirectory = canonicalizeAllowMissing(reportDirectory);
  if (!pathRelation(canonicalReportRoot, canonicalReportDirectory).inside) {
    throw new Error(
      `Qualification report directory resolves outside its report root through a symbolic link or junction: ${directory}`,
    );
  }
  return reportDirectory;
}

function extractFeatureDefaultsArgument(args) {
  const remaining = [];
  let featureDefaults = 'manifest';
  let supplied = false;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== '--feature-defaults') {
      remaining.push(args[index]);
      continue;
    }
    if (supplied) throw new Error('--feature-defaults may only be provided once.');
    supplied = true;
    featureDefaults = args[++index];
    if (!['manifest', 'off'].includes(featureDefaults)) {
      throw new Error('--feature-defaults requires manifest|off.');
    }
  }
  return { remaining, featureDefaults };
}

export function parseBuildQualifiedArguments(args, cwd = process.cwd()) {
  const defaults = extractFeatureDefaultsArgument(args);
  const parsed = extractOutputRootArgument(defaults.remaining, cwd);
  if (parsed.remaining.length !== 2) {
    throw new Error(
      'Usage: node tools/build-qualified.mjs chrome|firefox production|internal-staging [--output-root <directory>] [--feature-defaults manifest|off]',
    );
  }
  if (defaults.featureDefaults === 'off' && samePath(
    canonicalizeAllowMissing(parsed.outputRoot), canonicalizeAllowMissing(resolve(cwd, '.output')),
  )) {
    throw new Error('All-off builds require an isolated --output-root under .local; preserve the working builds.');
  }
  const [browser, profile] = parsed.remaining;
  const target = findBuildTarget(browser, profile);
  return {
    browser,
    profile,
    featureDefaults: defaults.featureDefaults,
    target,
    outputRoot: parsed.outputRoot,
    buildDirectory: resolveQualifiedBuildDirectory(parsed.outputRoot, target.directory),
  };
}

export function parseVerifyQualifiedArguments(args, cwd = process.cwd()) {
  const parsed = extractOutputRootArgument(args, cwd);
  const help = parsed.remaining.length === 1
    && (parsed.remaining[0] === '--help' || parsed.remaining[0] === '-h');
  if (!help && parsed.remaining.length > 0) {
    throw new Error(`Unknown argument: ${parsed.remaining[0]}`);
  }
  return { help, outputRoot: parsed.outputRoot };
}

export function parseBrowserSmokeArguments(args, cwd = process.cwd()) {
  const defaults = extractFeatureDefaultsArgument(args);
  const output = extractOutputRootArgument(defaults.remaining, cwd);
  const reports = extractDirectoryArgument(
    output.remaining,
    '--report-root',
    DEFAULT_QUALIFICATION_REPORT_ROOT,
  );
  const reportRoot = resolveQualificationReportRoot(reports.directoryValue, cwd);
  const browser = reports.remaining[0];
  if (!['chrome', 'firefox'].includes(browser)) {
    throw new Error(
      'Usage: node tools/browser-smoke.mjs chrome|firefox [--profile production|internal-staging] [--output-root <directory>] [--report-root <directory>] [--require-current] [--feature-defaults manifest|off]',
    );
  }

  let profile = 'production';
  let hasProfile = false;
  let requireCurrent = false;
  for (let index = 1; index < reports.remaining.length; index += 1) {
    const argument = reports.remaining[index];
    if (argument === '--require-current') {
      if (requireCurrent) throw new Error('--require-current may only be provided once.');
      requireCurrent = true;
      continue;
    }
    if (argument === '--profile') {
      if (hasProfile) throw new Error('--profile may only be provided once.');
      const value = reports.remaining[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--profile requires a value.');
      profile = value;
      hasProfile = true;
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument: ${argument}`);
  }

  const target = findBuildTarget(browser, profile);
  const reportDirectoryName = profile === 'production'
    ? browser
    : `${browser}-internal-staging`;
  return {
    browser,
    profile,
    requireCurrent,
    featureDefaults: defaults.featureDefaults,
    reportDirectory: resolveQualificationReportDirectory(
      reportRoot,
      reportDirectoryName,
    ),
    reportRoot,
    target,
    outputRoot: output.outputRoot,
    buildDirectory: resolveQualifiedBuildDirectory(output.outputRoot, target.directory),
  };
}
