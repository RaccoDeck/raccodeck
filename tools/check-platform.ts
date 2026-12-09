import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moduleCatalog } from '../src/composition/module-catalog';
import { moduleCreditRegistry } from '../src/composition/module-credits';
import { governanceProfileRegistry } from '../src/platform/governance/profiles';
import { REPOSITORY_REVIEW_OWNERS, validateRepositoryReviewOwners } from '../src/platform/governance/repository-review-owners';
import { stableModuleReadiness } from '../src/platform/qualification/readiness';
import { validateCodeOwners, validateSecurityContact } from '../src/platform/qualification/release-governance';
import type { CompatibilityEvidenceV1, TestedBuild } from '../src/platform/qualification/evidence';
import {isCompatibilityEvidenceV1,isTestedBuild} from '../src/platform/qualification/evidence';
import { fingerprintPaths, sourceFingerprint } from './qualification-fingerprint.mjs';
import { verifyBuildIdentity } from './verify-qualified-builds.mjs';

const reportPath = 'docs/PLATFORM_INVENTORY.md';
const release = process.argv.includes('--release');
const proofIndex = process.argv.indexOf('--evidence');
const supplied: {build:TestedBuild;evidence:CompatibilityEvidenceV1[]}|undefined = proofIndex < 0 ? undefined : (()=>{
  const path=process.argv[proofIndex+1];if(!path||path.startsWith('--'))throw new Error('--evidence requires a JSON file path.');
  const value:unknown=JSON.parse(readFileSync(path,'utf8'));
  if(!value||typeof value!=='object'||!('build' in value)||!('evidence' in value)||!isTestedBuild(value.build)
    ||!Array.isArray(value.evidence)||!value.evidence.every(isCompatibilityEvidenceV1))throw new Error('Invalid execution evidence: expected exact SHA256 build identities and valid dated receipts.');
  return {build:value.build,evidence:value.evidence};
})();
const definitions = import.meta.glob('../src/modules/*/module.definition.ts');
const folders = new Map(Object.keys(definitions).map((path) => [path.split('/').at(-2)!.toLowerCase(), path.split('/').at(-2)!]));
const issues: string[] = [];
const repositoryReviewOwners = validateRepositoryReviewOwners(REPOSITORY_REVIEW_OWNERS, governanceProfileRegistry);
const reviewAssignmentPending = REPOSITORY_REVIEW_OWNERS?.schemaVersion === 1
  && Array.isArray(REPOSITORY_REVIEW_OWNERS.owners)
  && REPOSITORY_REVIEW_OWNERS.owners.length === 0;
if (release || !reviewAssignmentPending) issues.push(...repositoryReviewOwners.issues);
const acceptedMaintainerProfileIds = new Set<string>();
const currentSourceFingerprint = sourceFingerprint(process.cwd());
const packageVersion = (JSON.parse(readFileSync('package.json', 'utf8')) as { version?: unknown }).version;
if (typeof packageVersion !== 'string' || !packageVersion.trim()) throw new Error('package.json version must be a non-empty string.');
if (supplied) {
  if (supplied.build?.sourceFingerprint !== currentSourceFingerprint) issues.push('Evidence does not identify the current source tree.');
  for (const [browser, folder] of [['chrome', 'chrome-mv3'], ['firefox', 'firefox-mv2']] as const) {
    const bundle = supplied.build?.bundleFingerprints?.[browser];
    const directory = `.output/${folder}`;
    if (!existsSync(directory)) {
      if (bundle) issues.push(`${browser}: evidence does not identify the current production bundle.`);
      continue;
    }
    let identity: unknown;
    try {
      identity = JSON.parse(readFileSync(join(directory, 'raccodeck-build.json'), 'utf8'));
    } catch {
      identity = undefined;
    }
    issues.push(...verifyBuildIdentity(identity, {
      browser,
      directory: folder,
      profile: 'production',
    }, currentSourceFingerprint, packageVersion));
    if (bundle && bundle !== fingerprintPaths(join(process.cwd(), directory), ['.'])) {
      issues.push(`${browser}: evidence does not identify the current production bundle.`);
    }
  }
}
const rows = moduleCatalog.map((definition) => {
  const id = definition.manifest.id;
  const credits = moduleCreditRegistry.resolve(id);
  if (definition.status !== 'absorbed') {
    for (const maintainer of credits.maintainers) {
      if (maintainer.profileId && maintainer.attributionStatus === 'verified' && maintainer.evidence?.trim()) {
        acceptedMaintainerProfileIds.add(maintainer.profileId);
      }
    }
  }
  const folder = folders.get(id.toLowerCase()) ?? id;
  const documented = existsSync(join('src/modules', folder, 'README.md'));
  const reasons = stableModuleReadiness(definition, credits, { documented, build: supplied?.build, evidence: supplied?.evidence });
  if (definition.status === 'stable') issues.push(...reasons.map((reason) => `${id}: ${reason}`));
  const primary = credits.maintainers.filter((person) => person.scope === 'primary').map((person) => person.displayName).join(', ') || 'Unassigned';
  const backup = credits.maintainers.filter((person) => person.scope === 'backup').map((person) => person.displayName).join(', ') || 'Unassigned';
  return { id, status: definition.status, attribution: credits.attributionStatus, primary, backup, documented,
    successor: definition.absorbedBy ?? '—', blockerCount: reasons.length };
});
if (release) {
  if (!rows.some((row) => row.status === 'stable')) issues.push('No module has met stable promotion requirements.');
  issues.push(...validateCodeOwners(
    readFileSync('CODEOWNERS', 'utf8'),
    governanceProfileRegistry,
    new Set([...acceptedMaintainerProfileIds, ...repositoryReviewOwners.acceptedProfileIds]),
  ));
  if (!existsSync('config/security-contact.json')) issues.push('A reviewed private security-reporting contact is not configured.');
  else {
    const contact = JSON.parse(readFileSync('config/security-contact.json', 'utf8'));
    issues.push(...validateSecurityContact(contact, governanceProfileRegistry));
  }
}
const report = `# Platform inventory\n\nGenerated by \`npm run platform:inventory\`. Do not edit by hand. This is source inventory, not execution evidence.\n\n${rows.length} definitions; ${rows.filter((row) => row.status !== 'absorbed').length} active; ${rows.filter((row) => row.status === 'absorbed').length} absorbed; ${rows.filter((row) => row.status === 'stable').length} stable.\n\n| Feature | Lifecycle | Attribution | Primary | Backup | README | Successor |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows.map((row) => `| ${row.id} | ${row.status} | ${row.attribution} | ${row.primary} | ${row.backup} | ${row.documented ? 'present' : 'missing'} | ${row.successor} |`).join('\n')}\n`;
if (process.argv.includes('--write')) writeFileSync(reportPath, report);
if (process.argv.includes('--check-inventory') && (!existsSync(reportPath) || readFileSync(reportPath, 'utf8').replaceAll('\r\n', '\n') !== report)) issues.push('Platform inventory is stale.');
console.log(`${rows.length} definitions; ${rows.filter((row) => row.attribution === 'incomplete').length} incomplete attribution records; ${rows.filter((row) => !row.documented && row.status !== 'absorbed').length} active READMEs missing.`);
if (issues.length) { console.error(issues.join('\n')); process.exitCode = 1; }
else console.log('Platform structural checks passed. This does not certify a public release.');
