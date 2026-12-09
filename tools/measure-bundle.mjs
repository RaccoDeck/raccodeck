import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_OUTPUT_DIR = join('.output', 'chrome-mv3');
const WATCHED_FILES = [
  ['content script', join('content-scripts', 'content.js')],
  ['help content script', join('content-scripts', 'help.js')],
  ['background', 'background.js'],
];

function walkJsFiles(root) {
  const files = [];
  const visit = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.js')) {
        files.push(fullPath);
      }
    }
  };
  visit(root);
  return files;
}

function statEntry(root, label, path) {
  const fullPath = join(root, path);
  if (!existsSync(fullPath)) {
    return { label, path, bytes: 0, missing: true };
  }
  return { label, path, bytes: statSync(fullPath).size, missing: false };
}

function findChunk(root, pattern, label) {
  const chunksDir = join(root, 'chunks');
  const match = walkJsFiles(chunksDir)
    .filter((file) => pattern.test(relative(chunksDir, file).replace(/\\/g, '/')))
    .sort((a, b) => statSync(b).size - statSync(a).size)[0];
  if (!match) return { label, path: join('chunks', `${label} chunk not found`), bytes: 0, missing: true };
  return {
    label,
    path: relative(root, match).replace(/\\/g, '/'),
    bytes: statSync(match).size,
    missing: false,
  };
}

function largestSharedChunk(root) {
  // Rollup may rename or merge shared chunks as their consumers change. The
  // budget must follow the largest artifact, not a former source module name.
  // Classify the artifact name only: an isolated output directory may itself
  // start with "options-" or "module.entry-".
  const candidates = [
    ...walkJsFiles(join(root, 'chunks')),
    ...walkJsFiles(join(root, 'content-scripts', 'esm', 'chunks')),
  ].filter((file) => !/^(?:options-|module\.entry[-_])/.test(basename(file)));
  const largest = candidates.sort((a, b) => statSync(b).size - statSync(a).size)[0];
  return largest
    ? { label: 'shared chunk', path: relative(root, largest).replace(/\\/g, '/'), bytes: statSync(largest).size, missing: false }
    : { label: 'shared chunk', path: 'chunks/shared chunk not found', bytes: 0, missing: true };
}

export function collectBundleMeasurements(root = DEFAULT_OUTPUT_DIR) {
  const watched = WATCHED_FILES.map(([label, path]) => statEntry(root, label, path));
  const namedChunks = [
    largestSharedChunk(root),
    findChunk(root, /^options-.*\.js$/, 'options chunk'),
  ];
  const largestModuleChunks = walkJsFiles(join(root, 'chunks'))
    .filter((file) => /(^|\/)module\.entry[-_].*\.js$/.test(relative(join(root, 'chunks'), file).replace(/\\/g, '/')))
    .map((file) => ({
      label: 'module chunk',
      path: relative(root, file).replace(/\\/g, '/'),
      bytes: statSync(file).size,
      missing: false,
    }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 8);

  return {
    generatedAt: new Date().toISOString(),
    note: 'Informational only; qualified builds separately enforce config/platform-bundle-budgets.json.',
    root,
    entries: [...watched, ...namedChunks, ...largestModuleChunks],
  };
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KiB`;
}

function printReport(report) {
  console.log(`Bundle measurement (${report.root})`);
  console.log(report.note);
  for (const entry of report.entries) {
    const status = entry.missing ? 'missing' : formatBytes(entry.bytes);
    console.log(`${entry.label.padEnd(16)} ${status.padStart(12)}  ${entry.path}`);
  }
}

function parseArgs(argv) {
  const args = { json: false, root: DEFAULT_OUTPUT_DIR };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--json') args.json = true;
    if (arg === '--root') {
      args.root = argv[index + 1] ?? DEFAULT_OUTPUT_DIR;
      index += 1;
    }
  }
  return args;
}

const thisFile = fileURLToPath(import.meta.url);
if (process.argv[1] === thisFile) {
  const args = parseArgs(process.argv.slice(2));
  const report = collectBundleMeasurements(args.root);
  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    printReport(report);
  }
}
