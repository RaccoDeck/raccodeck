import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFingerprint } from './qualification-fingerprint.mjs';
import { parseBuildQualifiedArguments } from './qualified-output-root.mjs';

export function createQualifiedWxtConfig({ browser, mode, outputRoot, root, featureDefaults = 'manifest' }) {
  if (!['manifest', 'off'].includes(featureDefaults)) throw new Error('Unknown feature defaults policy.');
  return {
    browser, mode, outDir: outputRoot, root,
    hooks: {
      'vite:build:extendConfig': (_entrypoints, config) => {
        // Mutate the shared config so the secondary ESM content build retains
        // exactly the same policy as background, popup and Options.
        config.define ??= {};
        config.define.__RACCODECK_FEATURE_DEFAULTS__ = JSON.stringify(featureDefaults);
      },
    },
  };
}

async function buildWithWxt(options) {
  const { build } = await import('wxt');
  await build(createQualifiedWxtConfig(options));
}

const defaultDependencies = {
  buildExtension: buildWithWxt,
  checkBudgets: (buildDirectory, root) => execFileSync(
    process.execPath,
    ['tools/check-bundle-budgets.mjs', buildDirectory],
    { cwd: root, stdio: 'inherit' },
  ),
  checkProjections: (root) => execFileSync(
    process.execPath,
    ['tools/generate-module-projections.mjs', '--check'],
    { cwd: root, stdio: 'inherit' },
  ),
  fingerprint: sourceFingerprint,
  now: () => new Date(),
  readManifest: (path) => JSON.parse(readFileSync(path, 'utf8')),
  writeIdentity: (path, value) => writeFileSync(path, value),
  log: console.log,
};

export async function runQualifiedBuild(
  args = process.argv.slice(2),
  dependencies = defaultDependencies,
  root = process.cwd(),
) {
  const parsed = parseBuildQualifiedArguments(args, root);
  const deps = { ...defaultDependencies, ...dependencies };
  deps.checkProjections(root);
  const before = deps.fingerprint(root);
  await deps.buildExtension({
    browser: parsed.browser,
    mode: parsed.profile,
    outputRoot: parsed.outputRoot,
    root,
    featureDefaults: parsed.featureDefaults,
  });
  const after = deps.fingerprint(root);
  if (before !== after) {
    throw new Error(
      'Sources changed during the build. Rebuild before recording compatibility evidence.',
    );
  }
  deps.checkBudgets(parsed.buildDirectory, root);
  const manifest = deps.readManifest(resolve(parsed.buildDirectory, 'manifest.json'));
  const identity = {
    schemaVersion: 1,
    browser: parsed.browser,
    mode: parsed.profile,
    featureDefaults: parsed.featureDefaults,
    version: manifest.version,
    sourceFingerprint: after,
    builtAt: deps.now().toISOString(),
  };
  deps.writeIdentity(
    resolve(parsed.buildDirectory, 'raccodeck-build.json'),
    `${JSON.stringify(identity, null, 2)}\n`,
  );
  deps.log(
    `Qualified build identity: ${parsed.browser}/${parsed.profile} defaults=${parsed.featureDefaults} ${after.slice(0, 12)}`,
  );
  return { ...parsed, identity };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(currentFile)) {
  await runQualifiedBuild();
}
