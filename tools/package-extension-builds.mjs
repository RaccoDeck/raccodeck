#!/usr/bin/env node

import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { BUILD_MATRIX, verifyBuildMatrix } from './verify-build-matrix.mjs';
import {
  getExtensionPackageFileName,
  validateExtensionPackageBytes,
} from './validate-extension-packages.mjs';

export const FIXED_ZIP_DATE_ISO = '2000-01-01T00:00:00.000Z';

function stableCompare(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function assertDirectoryInside(outputRoot, packageDirectory) {
  const absoluteRoot = resolve(outputRoot);
  const absolutePackages = resolve(packageDirectory);
  const nestedPath = relative(absoluteRoot, absolutePackages);
  if (
    nestedPath === ''
    || nestedPath === '..'
    || nestedPath.startsWith(`..${sep}`)
    || isAbsolute(nestedPath)
  ) {
    throw new Error('Package directory must be a dedicated child of the build output root.');
  }
}

export function assertPackagableSourceEntry(path, stats) {
  if (stats.isSymbolicLink()) {
    throw new Error(`Symbolic links are forbidden in extension builds: ${path}`);
  }
  if (!stats.isDirectory() && !stats.isFile()) {
    throw new Error(`Only regular files and directories can be packaged: ${path}`);
  }
}

export function collectBuildEntries(buildRoot) {
  const absoluteRoot = resolve(buildRoot);
  if (!existsSync(absoluteRoot)) throw new Error(`Build directory is missing: ${absoluteRoot}`);
  const rootStats = lstatSync(absoluteRoot);
  assertPackagableSourceEntry(absoluteRoot, rootStats);
  if (!rootStats.isDirectory()) throw new Error(`Build path is not a directory: ${absoluteRoot}`);

  const entries = [];
  const visit = (directory) => {
    const children = readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => stableCompare(left.name, right.name));
    for (const child of children) {
      const absolutePath = join(directory, child.name);
      const stats = lstatSync(absolutePath);
      const archivePath = relative(absoluteRoot, absolutePath).replaceAll('\\', '/');
      assertPackagableSourceEntry(archivePath, stats);
      if (stats.isDirectory()) {
        visit(absolutePath);
      } else {
        entries.push(Object.freeze({
          bytes: readFileSync(absolutePath),
          path: archivePath,
        }));
      }
    }
  };
  visit(absoluteRoot);
  return Object.freeze(entries.sort((left, right) => stableCompare(left.path, right.path)));
}

export async function createDeterministicExtensionZip(entries) {
  const zip = new JSZip();
  const sortedEntries = [...entries].sort((left, right) => stableCompare(left.path, right.path));
  const seen = new Set();
  for (const entry of sortedEntries) {
    if (seen.has(entry.path)) throw new Error(`Duplicate package entry: ${entry.path}`);
    seen.add(entry.path);
    zip.file(entry.path, entry.bytes, {
      binary: true,
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
      createFolders: false,
      date: new Date(FIXED_ZIP_DATE_ISO),
      unixPermissions: 0o100644,
    });
  }
  return zip.generateAsync({
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
    platform: 'UNIX',
    streamFiles: false,
    type: 'nodebuffer',
  });
}

function readPackageIdentity(packageJsonPath) {
  const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  if (typeof packageJson.name !== 'string' || typeof packageJson.version !== 'string') {
    throw new Error('package.json must contain string name and version fields.');
  }
  return { name: packageJson.name, version: packageJson.version };
}

function preparePackageDirectory(outputRoot, packageDirectory) {
  assertDirectoryInside(outputRoot, packageDirectory);
  if (existsSync(packageDirectory)) {
    const stats = lstatSync(packageDirectory);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw new Error(`Package destination must be a real directory: ${packageDirectory}`);
    }
  } else {
    mkdirSync(packageDirectory, { recursive: true });
  }
}

function removeStaleZipFiles(packageDirectory) {
  for (const entry of readdirSync(packageDirectory, { withFileTypes: true })) {
    if (!entry.name.toLowerCase().endsWith('.zip')) continue;
    const path = resolve(packageDirectory, entry.name);
    const stats = lstatSync(path);
    if (stats.isSymbolicLink() || !stats.isFile()) {
      throw new Error(`Refusing to replace non-regular package path: ${path}`);
    }
    rmSync(path);
  }
}

export async function packageExtensionBuilds({
  outputRoot = resolve('.output'),
  packageDirectory = resolve('.output', 'packages'),
  packageJsonPath = resolve('package.json'),
} = {}) {
  const absoluteOutputRoot = resolve(outputRoot);
  const absolutePackageDirectory = resolve(packageDirectory);
  const identity = readPackageIdentity(packageJsonPath);

  verifyBuildMatrix(absoluteOutputRoot);
  assertDirectoryInside(absoluteOutputRoot, absolutePackageDirectory);

  const packages = [];
  for (const spec of BUILD_MATRIX) {
    const entries = collectBuildEntries(resolve(absoluteOutputRoot, spec.directory));
    const bytes = await createDeterministicExtensionZip(entries);
    await validateExtensionPackageBytes(bytes, {
      expectedVersion: identity.version,
      spec,
    });
    packages.push(Object.freeze({
      bytes,
      fileName: getExtensionPackageFileName(spec, identity.version, identity.name),
      spec,
    }));
  }

  preparePackageDirectory(absoluteOutputRoot, absolutePackageDirectory);
  removeStaleZipFiles(absolutePackageDirectory);
  for (const packageEntry of packages) {
    writeFileSync(resolve(absolutePackageDirectory, packageEntry.fileName), packageEntry.bytes);
  }

  const writtenZipNames = readdirSync(absolutePackageDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => entry.name)
    .sort(stableCompare);
  const expectedNames = packages.map((entry) => entry.fileName).sort(stableCompare);
  if (
    writtenZipNames.length !== expectedNames.length
    || writtenZipNames.some((entry, index) => entry !== expectedNames[index])
  ) {
    throw new Error(
      `Packaging did not produce the exact four archives: ${writtenZipNames.join(', ')}`,
    );
  }

  return Object.freeze({
    packageDirectory: absolutePackageDirectory,
    packages: Object.freeze(packages.map((entry) => Object.freeze({
      bytes: entry.bytes.length,
      fileName: entry.fileName,
      spec: entry.spec,
    }))),
  });
}

export function parsePackagingCliArgs(args) {
  const parsed = {
    help: false,
    outputRoot: resolve('.output'),
    packageDirectory: resolve('.output', 'packages'),
    packageJsonPath: resolve('package.json'),
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--output-root') {
      if (!args[index + 1]) throw new Error('--output-root requires a directory path.');
      parsed.outputRoot = resolve(args[index + 1]);
      index += 1;
    } else if (arg === '--root') {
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

export async function runPackagingCli(args = process.argv.slice(2)) {
  const parsed = parsePackagingCliArgs(args);
  if (parsed.help) {
    console.log(
      'Usage: node tools/package-extension-builds.mjs [--output-root <build-directory>] [--root <package-directory>] [--package-json <path>]',
    );
    return 0;
  }
  const result = await packageExtensionBuilds(parsed);
  console.log(`Created ${result.packages.length} deterministic extension packages:`);
  for (const entry of result.packages) {
    console.log(`- ${entry.fileName} (${entry.bytes} bytes)`);
  }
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
    process.exitCode = await runPackagingCli();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
