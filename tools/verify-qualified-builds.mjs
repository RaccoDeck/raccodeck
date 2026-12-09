import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILD_MATRIX } from './verify-build-matrix.mjs';
import { sourceFingerprint } from './qualification-fingerprint.mjs';
import {
  parseVerifyQualifiedArguments,
  resolveQualifiedBuildDirectory,
} from './qualified-output-root.mjs';

export function verifyBuildIdentity(identity, target, expectedSource, expectedVersion, expectedFeatureDefaults = 'manifest') {
  const issues = [];
  if (!identity || identity.schemaVersion !== 1) {
    return [`${target.directory}: missing build identity.`];
  }
  if (identity.browser !== target.browser || identity.mode !== target.profile) {
    issues.push(`${target.directory}: wrong browser or host profile.`);
  }
  if (identity.sourceFingerprint !== expectedSource) issues.push(`${target.directory}: stale source fingerprint.`);
  if (identity.version !== expectedVersion) issues.push(`${target.directory}: version mismatch.`);
  // Pre-policy identities refer to normal manifest defaults. An all-off package
  // must have an explicit policy; it cannot borrow a normal build's evidence.
  if (!['manifest', 'off'].includes(expectedFeatureDefaults)
    || (identity.featureDefaults === undefined ? 'manifest' : identity.featureDefaults) !== expectedFeatureDefaults) {
    issues.push(`${target.directory}: feature defaults policy mismatch.`);
  }
  if (!Number.isFinite(Date.parse(identity.builtAt))) issues.push(`${target.directory}: invalid build timestamp.`);
  return issues;
}

export function verifyBuildIdentities(identities, expectedSource, expectedVersion) {
  return BUILD_MATRIX.flatMap((target) => verifyBuildIdentity(
    identities[target.directory],
    target,
    expectedSource,
    expectedVersion,
  ));
}

export function runQualifiedBuildVerification(
  args = process.argv.slice(2),
  root = process.cwd(),
) {
  const parsed = parseVerifyQualifiedArguments(args, root);
  if (parsed.help) {
    console.log(
      'Usage: node tools/verify-qualified-builds.mjs [--output-root <directory>]',
    );
    return 0;
  }
  const identities = Object.fromEntries(BUILD_MATRIX.map((target) => {
    const buildDirectory = resolveQualifiedBuildDirectory(
      parsed.outputRoot,
      target.directory,
    );
    try { return [target.directory, JSON.parse(readFileSync(resolve(buildDirectory, 'raccodeck-build.json'), 'utf8'))]; }
    catch { return [target.directory, undefined]; }
  }));
  const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
  const issues = verifyBuildIdentities(identities, sourceFingerprint(root), version);
  if (issues.length) {
    console.error(issues.join('\n'));
    return 1;
  }
  console.log('All four build identities match this source tree and package version.');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runQualifiedBuildVerification();
}
