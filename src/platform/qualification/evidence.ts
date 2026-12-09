export type QualificationBrowser = 'chrome' | 'firefox';
export type EvidenceEnvironment = 'unit-fixture' | 'browser-fixture' | 'netsuite-uat';
export type QualificationScenario = 'installation' | 'startup' | 'navigation' | 'side-panel' | 'permissions' | 'page-operation' | 'update' | 'cleanup' | 'coexistence';

export interface CompatibilityEvidenceV1 {
  schemaVersion: 1;
  id: string;
  featureIds: readonly string[];
  browser: QualificationBrowser;
  browserVersion: string;
  environment: EvidenceEnvironment;
  pageProfile: string;
  scenario: QualificationScenario;
  sourceFingerprint: string;
  bundleFingerprint: string;
  recordedAt: string;
  result: 'passed' | 'failed' | 'blocked';
  artifact: string;
}

export interface QualificationRequirement {
  featureId: string;
  browser: QualificationBrowser;
  pageProfile: string;
  scenario: QualificationScenario;
  environment: Exclude<EvidenceEnvironment, 'unit-fixture'>;
}

export interface TestedBuild {
  sourceFingerprint: string;
  bundleFingerprints: Readonly<Partial<Record<QualificationBrowser, string>>>;
}

function record(value: unknown): value is Record<string,unknown> { return !!value && typeof value==='object' && !Array.isArray(value); }
function text(value: unknown): value is string { return typeof value==='string' && !!value.trim() && value.length<=2000; }
function fingerprint(value: unknown): value is string { return typeof value==='string' && /^[a-f0-9]{64}$/.test(value); }
function enumValue(value: unknown, choices: readonly string[]): boolean { return typeof value==='string' && choices.includes(value); }
function artifactPath(value: unknown): value is string {
  return text(value) && !value.includes('\\') && !value.includes(':') && !value.startsWith('/')
    && !value.split('/').some(part=>!part || part==='.' || part==='..');
}
export function isTestedBuild(value: unknown): value is TestedBuild {
  return record(value) && fingerprint(value.sourceFingerprint) && record(value.bundleFingerprints)
    && Object.entries(value.bundleFingerprints).every(([browser,hash])=>['chrome','firefox'].includes(browser)&&fingerprint(hash));
}
/** A malformed or future-dated receipt is not execution evidence. Artifact bytes are verified by the caller. */
export function isCompatibilityEvidenceV1(value: unknown): value is CompatibilityEvidenceV1 {
  return record(value) && value.schemaVersion===1 && text(value.id) && Array.isArray(value.featureIds)
    && value.featureIds.length>0 && value.featureIds.every(text) && new Set(value.featureIds).size===value.featureIds.length
    && enumValue(value.browser,['chrome','firefox']) && text(value.browserVersion)
    && enumValue(value.environment,['unit-fixture','browser-fixture','netsuite-uat']) && text(value.pageProfile)
    && enumValue(value.scenario,['installation','startup','navigation','side-panel','permissions','page-operation','update','cleanup','coexistence'])
    && fingerprint(value.sourceFingerprint) && fingerprint(value.bundleFingerprint) && typeof value.recordedAt==='string'
    && Number.isFinite(Date.parse(value.recordedAt)) && Date.parse(value.recordedAt)<=Date.now()
    && enumValue(value.result,['passed','failed','blocked']) && artifactPath(value.artifact);
}

/** Technical capability declarations never become proof by implication. */
export function resolveQualification(requirement: QualificationRequirement, build: TestedBuild, evidence: readonly CompatibilityEvidenceV1[]): {
  status: 'verified' | 'unverified' | 'failed' | 'blocked'; evidenceId?: string; reason: string;
} {
  if(!isTestedBuild(build))return {status:'unverified',reason:'Malformed or missing tested source and bundle fingerprints.'};
  const bundle = build.bundleFingerprints[requirement.browser];
  if (!bundle) return { status: 'unverified', reason: 'No tested bundle is identified for this browser.' };
  const candidates = evidence.filter(isCompatibilityEvidenceV1).filter((item) => item.schemaVersion === 1
    && item.featureIds.includes(requirement.featureId)
    && item.browser === requirement.browser
    && item.pageProfile === requirement.pageProfile
    && item.scenario === requirement.scenario
    && item.environment === requirement.environment
    && item.sourceFingerprint === build.sourceFingerprint
    && item.bundleFingerprint === bundle
    && Boolean(item.browserVersion.trim())
    && Number.isFinite(Date.parse(item.recordedAt))
    && Boolean(item.artifact.trim()))
    .sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)
      || ({failed:2,blocked:1,passed:0}[b.result]-{failed:2,blocked:1,passed:0}[a.result]));
  const latest = candidates[0];
  if (!latest) return { status: 'unverified', reason: 'No matching execution evidence for this build, browser and page profile.' };
  return { status: latest.result === 'passed' ? 'verified' : latest.result, evidenceId: latest.id,
    reason: latest.result === 'passed' ? 'Matching execution evidence.' : `The latest matching execution is ${latest.result}.` };
}

export function evaluateQualification(requirements: readonly QualificationRequirement[], build: TestedBuild, evidence: readonly CompatibilityEvidenceV1[]) {
  const checks = requirements.map((requirement) => ({ requirement, ...resolveQualification(requirement, build, evidence) }));
  return { qualified: checks.length > 0 && checks.every((check) => check.status === 'verified'), checks };
}
