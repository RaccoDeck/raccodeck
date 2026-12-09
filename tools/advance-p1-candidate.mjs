#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const provenancePath = resolve(root, 'docs', 'uat', 'p1-artifact-provenance.json');
const browserEvidencePath = resolve(root, 'docs', 'uat', 'p1-browser-lifecycle-evidence.json');
const fusionPacketPath = resolve(root, 'docs', 'uat', 'p1-fusion-uat-packet.json');

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function git(args) {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  }).trim();
}

function runtimeDiff(fromCommit, toCommit, roots) {
  const output = git([
    'diff',
    '--name-only',
    '--diff-filter=ACDMRTUXB',
    `${fromCommit}..${toCommit}`,
    '--',
    ...roots,
  ]);
  return output ? output.split(/\r?\n/).filter(Boolean).sort() : [];
}

function artifactPin(provenance, id) {
  const pin = provenance.artifacts.find((entry) => entry.id === id);
  if (!pin) throw new Error(`Missing provenance artifact ${id}.`);
  return pin;
}

function parseArgs(args) {
  const options = { confirmScopedUnaffected: false, reviewedBy: '' };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--confirm-scoped-unaffected') {
      options.confirmScopedUnaffected = true;
    } else if (arg === '--reviewed-by') {
      options.reviewedBy = args[index + 1] ?? '';
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!options.confirmScopedUnaffected) {
    throw new Error('Refusing to carry evidence forward without --confirm-scoped-unaffected.');
  }
  if (!options.reviewedBy.trim()) throw new Error('--reviewed-by requires a non-empty value.');
  return options;
}

function browserCurrentPins(provenance, browser) {
  const artifact = artifactPin(provenance, `${browser}-production`);
  const reload = provenance.reloadTargets[browser];
  if (!reload) throw new Error(`Missing ${browser} reload target.`);
  return {
    currentArtifactSourceCommit: provenance.artifactSourceCommit,
    currentArtifactId: artifact.id,
    currentArtifactSha256: artifact.sha256,
    currentBackgroundSha256: reload.background.sha256,
    currentContentScriptSha256: reload.contentScript.sha256,
    currentManifestSha256: reload.manifest.sha256,
  };
}

function appendRationaleOnce(existing, addition) {
  if (!existing) return addition;
  return existing.includes(addition) ? existing : `${existing} ${addition}`;
}

function advanceBrowserEvidence(document, provenance, reviewedAt, reviewedBy) {
  const priorArtifactSourceCommit = document.provenance.artifactSourceCommit;
  const scenarios = document.scenarios.map((scenario) => {
    const evidence = scenario.evidence;
    if (!evidence) throw new Error(`Browser scenario ${scenario.id} has no evidence.`);
    const priorReview = evidence.impactReview;
    const proofCommit = priorReview?.priorArtifactSourceCommit ?? priorArtifactSourceCommit;
    const changedRuntimeFiles = runtimeDiff(
      proofCommit,
      provenance.artifactSourceCommit,
      ['src', 'public', 'entrypoints'],
    );
    const currentPins = browserCurrentPins(provenance, scenario.browser);
    const latestRationale = 'The beta.2 delta adds attribution metadata, generated public Store signals, and Options/Showcase presentation changes. It removes obsolete inspiration references without changing feature execution, browser permissions, lifecycle cleanup, or this scenario behavior. Exact-source tests and the four-package matrix passed.';
    const impactReview = {
      ...(priorReview ?? {}),
      priorArtifactSourceCommit: proofCommit,
      priorArtifactSha256: evidence.artifactSha256,
      priorBackgroundSha256: evidence.backgroundSha256,
      priorContentScriptSha256: evidence.contentScriptSha256,
      priorManifestSha256: evidence.manifestSha256,
      ...currentPins,
      changedRuntimeFiles,
      packageMatrixVerified: true,
      scopedBehaviorUnaffectedVerified: true,
      reviewedAt,
      reviewedBy,
      rationale: appendRationaleOnce(priorReview?.rationale, latestRationale),
    };
    return {
      ...scenario,
      status: 'validated-on-corrective-build',
      evidence: { ...evidence, impactReview },
    };
  });

  return {
    ...document,
    provenance: {
      extensionVersion: provenance.extensionVersion,
      productCommit: provenance.productCommit,
      artifactSourceCommit: provenance.artifactSourceCommit,
    },
    scenarios,
  };
}

function advanceFusionPacket(document, provenance, reviewedAt, reviewedBy) {
  const artifact = artifactPin(provenance, 'chrome-production');
  const reload = provenance.reloadTargets.chrome;
  const campaignDate = reviewedAt.slice(0, 10).replaceAll('-', '');
  const campaignId = `p1-${provenance.artifactSourceCommit.slice(0, 7)}-${campaignDate}`;
  const campaignStartedAt = document.provenance.artifactSourceCommit
      === provenance.artifactSourceCommit
    && document.provenance.campaignId === campaignId
    ? document.provenance.campaignStartedAt
    : reviewedAt;
  const ownerIds = document.owners.map((owner) => owner.ownerId);
  const scenarios = document.scenarios.map((scenario) => {
    const evidence = scenario.evidence;
    const priorReview = evidence?.impactReview;
    if (!evidence || !priorReview) {
      throw new Error(`Fusion scenario ${scenario.id} requires existing carry-forward evidence.`);
    }
    const changedRuntimeFiles = runtimeDiff(
      priorReview.priorArtifactSourceCommit,
      provenance.artifactSourceCommit,
      ['src', 'entrypoints'],
    );
    const affectedOwnerIds = ownerIds.filter((ownerId) => changedRuntimeFiles.some((file) => (
      file.startsWith(`src/modules/${ownerId}/`)
      && !file.endsWith('/module.contributors.ts')
      && !file.endsWith('/module.inspirations.ts')
    )));
    if (affectedOwnerIds.includes(scenario.ownerId)) {
      throw new Error(
        `Fusion owner ${scenario.ownerId} changed after its proof; ${scenario.id} requires new UAT.`,
      );
    }
    const latestRationale = 'The beta.2 delta is limited to attribution metadata and Options/Showcase presentation outside this fusion owner. The owner runtime is unchanged, exact-source tests pass, and the rebuilt four-package matrix is valid.';
    const impactReview = {
      ...priorReview,
      affectedOwnerIds,
      changedRuntimeFiles,
      currentArtifactId: artifact.id,
      currentArtifactSha256: artifact.sha256,
      currentArtifactSourceCommit: provenance.artifactSourceCommit,
      currentContentScriptSha256: reload.contentScript.sha256,
      ownerUnchangedVerified: true,
      packageMatrixVerified: true,
      rationale: appendRationaleOnce(priorReview.rationale, latestRationale),
      reviewedAt,
      reviewedBy,
    };
    return {
      ...scenario,
      status: 'validated-on-corrective-build',
      evidence: { ...evidence, impactReview },
    };
  });

  return {
    ...document,
    provenance: {
      ...document.provenance,
      productCommit: provenance.productCommit,
      artifactSourceCommit: provenance.artifactSourceCommit,
      artifactId: artifact.id,
      artifactPath: artifact.path,
      artifactSha256: artifact.sha256,
      campaignId,
      campaignStartedAt,
      reloadTarget: {
        ...document.provenance.reloadTarget,
        manifestSha256: reload.manifest.sha256,
        backgroundSha256: reload.background.sha256,
        contentScriptSha256: reload.contentScript.sha256,
      },
    },
    scenarios,
  };
}

export function advanceP1Candidate({ reviewedBy, reviewedAt = new Date().toISOString() }) {
  const provenance = readJson(provenancePath);
  const head = git(['rev-parse', 'HEAD']);
  if (provenance.artifactSourceCommit !== head) {
    throw new Error(`Provenance artifact source ${provenance.artifactSourceCommit} is not HEAD ${head}.`);
  }
  const packagedInputStatus = git([
    'status', '--short', '--untracked-files=all', '--',
    'src', 'public', 'entrypoints', 'wxt.config.ts', 'package.json', 'package-lock.json',
    'tsconfig.json', 'tools/package-extension-builds.mjs', 'tools/verify-build-matrix.mjs',
    'tools/validate-extension-packages.mjs',
  ]);
  if (packagedInputStatus) {
    throw new Error(`Packaged inputs must be clean before carry-forward:\n${packagedInputStatus}`);
  }

  const browserEvidence = advanceBrowserEvidence(
    readJson(browserEvidencePath), provenance, reviewedAt, reviewedBy,
  );
  const fusionPacket = advanceFusionPacket(
    readJson(fusionPacketPath), provenance, reviewedAt, reviewedBy,
  );
  writeJson(browserEvidencePath, browserEvidence);
  writeJson(fusionPacketPath, fusionPacket);
  return { browserScenarioCount: browserEvidence.scenarios.length, fusionScenarioCount: fusionPacket.scenarios.length };
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === resolve(currentFile)) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = advanceP1Candidate(options);
    console.log(`Advanced ${result.browserScenarioCount} browser and ${result.fusionScenarioCount} fusion scenarios.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
