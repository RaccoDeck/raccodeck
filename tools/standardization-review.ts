import type { ModuleDefinitionV1 } from '../src/platform/contracts/module-definition';
import type { CompatibilityEvidenceV1 } from '../src/platform/qualification/evidence';
import {isCompatibilityEvidenceV1} from '../src/platform/qualification/evidence';

export const REVIEW_DIMENSIONS = ['behavior', 'activation', 'lifecycle', 'ux', 'netsuite', 'evidence'] as const;
export type ReviewDimension = typeof REVIEW_DIMENSIONS[number];
export const REVIEW_STAGES = ['analysis', 'implementation', 'evidence', 'acceptance'] as const;
export type ReviewStage = typeof REVIEW_STAGES[number];
export type ReviewStageStatus = 'completed' | 'not-started' | 'in-progress' | 'partial' | 'delivered'
  | 'reported' | 'verified' | 'failed' | 'blocked' | 'open' | 'provisional' | 'accepted' | 'rejected';
export type ReviewCurrency = 'unknown' | 'reported' | 'current' | 'stale';
export interface ReviewProvenance {
  source: { kind: 'revision'; revision: string }
    | { kind: 'fingerprint'; inputs: string[]; fingerprint: string; observedAt: string }
    | { kind: 'reported-fingerprint'; fingerprint: string; inputs: string[] | 'unknown'; reportedAt: string }
    | { kind: 'unknown'; reason: string };
  checkpoint: { path: string; fingerprint: string; recordedAt: string };
}
export interface ReviewVerification {
  sourceInputs: string[];
  sourceFingerprint: string;
  evidence: string[];
  evidenceFingerprint: string;
  verifiedAt: string;
}
export interface ReviewStageRecord {
  status: ReviewStageStatus;
  dimensions: ReviewDimension[];
  summary: string;
  provenance: ReviewProvenance;
  verification?: ReviewVerification;
  revisitCondition?: string;
  compatibilityEvidence?: CompatibilityEvidenceV1;
}
export interface FeatureReview {
  featureId: string;
  paused?: boolean;
  stages: Partial<Record<ReviewStage, ReviewStageRecord>>;
}
export interface ReviewIndex { schemaVersion: 2; reviews: FeatureReview[] }
type Definition = Pick<ModuleDefinitionV1, 'manifest' | 'status' | 'absorbedBy'>;
const STAGE_STATUSES: Record<ReviewStage, readonly string[]> = {
  analysis: ['in-progress', 'partial', 'completed'],
  implementation: ['not-started', 'in-progress', 'partial', 'delivered'],
  evidence: ['reported', 'verified', 'failed', 'blocked'],
  acceptance: ['open', 'provisional', 'accepted', 'rejected'],
};

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}
/** Only explicit repository-relative public inputs, never broad roots/private artifacts. */
export function isReviewInputPath(value: unknown): value is string {
  return typeof value === 'string' && !value.includes('\\') && !value.includes(':')
    && !value.split('/').some((part) => !part || part === '.' || part === '..' || part.startsWith('.'))
    && (/^(?:src|tests|tools|docs|public|entrypoints|config)\/.+/.test(value)
      || ['package.json', 'package-lock.json', 'vitest.config.ts', 'wxt.config.ts'].includes(value));
}

function validHash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}
function validDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function validText(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 2000;
}
function validPaths(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 100
    && value.every(isReviewInputPath) && new Set(value).size === value.length;
}
function validateCompatibilityEvidence(value: unknown, featureId: string): value is CompatibilityEvidenceV1 {
  if (!record(value) || !exactKeys(value, ['schemaVersion', 'id', 'featureIds', 'browser', 'browserVersion', 'environment',
    'pageProfile', 'scenario', 'sourceFingerprint', 'bundleFingerprint', 'recordedAt', 'result', 'artifact'])) return false;
  return isCompatibilityEvidenceV1(value) && value.schemaVersion === 1 && validText(value.id) && Array.isArray(value.featureIds)
    && value.featureIds.every((id) => typeof id === 'string') && value.featureIds.includes(featureId)
    && ['chrome', 'firefox'].includes(String(value.browser)) && validText(value.browserVersion)
    && ['unit-fixture', 'browser-fixture', 'netsuite-uat'].includes(String(value.environment))
    && validText(value.pageProfile)
    && ['installation', 'startup', 'navigation', 'side-panel', 'permissions', 'page-operation', 'update', 'cleanup', 'coexistence'].includes(String(value.scenario))
    && validHash(value.sourceFingerprint) && validHash(value.bundleFingerprint) && validDate(value.recordedAt)
    && ['passed', 'failed', 'blocked'].includes(String(value.result)) && isReviewInputPath(value.artifact);
}

/** Review stages are explicit. Filesystem presence never creates a stage or acceptance. */
export function validateReviewIndex(value: unknown, definitions: readonly Definition[]): asserts value is ReviewIndex {
  if (!record(value) || !exactKeys(value, ['schemaVersion', 'reviews']) || value.schemaVersion !== 2 || !Array.isArray(value.reviews)) {
    throw new Error('Invalid standardization review index.');
  }
  const active = new Set(definitions.filter((item) => item.status !== 'absorbed').map((item) => item.manifest.id));
  const seen = new Set<string>();
  for (const review of value.reviews) {
    if (!record(review) || !exactKeys(review, ['featureId', 'paused', 'stages'])
      || typeof review.featureId !== 'string' || !active.has(review.featureId) || seen.has(review.featureId)
      || ('paused' in review && typeof review.paused !== 'boolean') || !record(review.stages)
      || !Object.keys(review.stages).length || !exactKeys(review.stages, [...REVIEW_STAGES])) {
      throw new Error('Unknown, duplicate, absorbed or malformed feature review.');
    }
    seen.add(review.featureId);
    for (const stageName of REVIEW_STAGES) {
      const stage = review.stages[stageName];
      if (stage === undefined) continue;
      const allowedKeys = ['status', 'dimensions', 'summary', 'provenance', 'verification',
        ...(stageName === 'acceptance' ? ['revisitCondition'] : []),
        ...(stageName === 'evidence' ? ['compatibilityEvidence'] : [])];
      if (!record(stage) || !exactKeys(stage, allowedKeys) || !STAGE_STATUSES[stageName].includes(String(stage.status))
        || !Array.isArray(stage.dimensions) || !stage.dimensions.length || stage.dimensions.length > REVIEW_DIMENSIONS.length
        || !stage.dimensions.every((item) => REVIEW_DIMENSIONS.includes(item as ReviewDimension))
        || new Set(stage.dimensions).size !== stage.dimensions.length || !validText(stage.summary)) {
        throw new Error(`Invalid ${stageName} stage for ${review.featureId}.`);
      }
      if (!record(stage.provenance) || !exactKeys(stage.provenance, ['source', 'checkpoint'])) {
        throw new Error(`Invalid provenance for ${review.featureId}.`);
      }
      const provenance = stage.provenance;
      const source = provenance.source;
      let validSource = false;
      if (record(source) && source.kind === 'revision') {
        validSource = exactKeys(source, ['kind', 'revision']) && typeof source.revision === 'string' && /^[a-f0-9]{7,64}$/.test(source.revision);
      } else if (record(source) && source.kind === 'fingerprint') {
        validSource = exactKeys(source, ['kind', 'inputs', 'fingerprint', 'observedAt']) && validPaths(source.inputs)
          && source.inputs.includes(`src/modules/${review.featureId}`) && validHash(source.fingerprint) && validDate(source.observedAt);
      } else if (record(source) && source.kind === 'reported-fingerprint') {
        validSource = exactKeys(source, ['kind', 'fingerprint', 'inputs', 'reportedAt']) && validHash(source.fingerprint)
          && (source.inputs === 'unknown' || validPaths(source.inputs)) && validDate(source.reportedAt);
      } else if (record(source) && source.kind === 'unknown') {
        validSource = exactKeys(source, ['kind', 'reason']) && validText(source.reason);
      }
      if (!validSource) throw new Error(`Invalid source identity for ${review.featureId}.`);
      const checkpoint = provenance.checkpoint;
      if (!record(checkpoint) || !exactKeys(checkpoint, ['path', 'fingerprint', 'recordedAt'])
        || !isReviewInputPath(checkpoint.path) || !checkpoint.path.startsWith('docs/')
        || !validHash(checkpoint.fingerprint) || !validDate(checkpoint.recordedAt)) {
        throw new Error(`Invalid checkpoint provenance for ${review.featureId}.`);
      }
      if (stageName === 'acceptance' && stage.status === 'provisional' && !validText(stage.revisitCondition)) {
        throw new Error(`Provisional acceptance requires a revisit condition for ${review.featureId}.`);
      }
      const compatibilityEvidence = stageName === 'evidence' ? stage.compatibilityEvidence : undefined;
      if (compatibilityEvidence !== undefined && !validateCompatibilityEvidence(compatibilityEvidence, review.featureId)) {
        throw new Error(`Invalid evidence stage for ${review.featureId}.`);
      }
      const verification = stage.verification;
      if (stageName === 'evidence' && stage.status === 'verified' && verification === undefined) {
        throw new Error(`Verified evidence requires a current receipt for ${review.featureId}.`);
      }
      if (stageName === 'evidence' && stage.status === 'reported' && verification !== undefined) {
        throw new Error(`Reported evidence cannot carry a current receipt for ${review.featureId}.`);
      }
      if (verification !== undefined && (!record(verification)
        || !exactKeys(verification, ['sourceInputs', 'sourceFingerprint', 'evidence', 'evidenceFingerprint', 'verifiedAt'])
        || !validPaths(verification.sourceInputs) || !verification.sourceInputs.includes(`src/modules/${review.featureId}`)
        || !validHash(verification.sourceFingerprint) || !validPaths(verification.evidence)
        || !verification.evidence.includes(checkpoint.path) || !validHash(verification.evidenceFingerprint)
        || !validDate(verification.verifiedAt)
        || (compatibilityEvidence !== undefined && !verification.evidence.includes(compatibilityEvidence.artifact)))) {
        throw new Error(`Invalid current verification receipt for ${review.featureId}.`);
      }
    }
  }
}

export function buildReviewCoverage(
  definitions: readonly Definition[], index: ReviewIndex,
  io: { exists(path: string): boolean; fingerprint(paths: string[]): string },
) {
  validateReviewIndex(index, definitions);
  const reviews = new Map(index.reviews.map((review) => [review.featureId, review]));
  return definitions.filter((item) => item.status !== 'absorbed').map((definition) => {
    const id = definition.manifest.id;
    const review = reviews.get(id);
    const stages = Object.fromEntries(REVIEW_STAGES.map((stageName) => {
      const stage = review?.stages[stageName];
      if (!stage) return [stageName, { status: 'unknown' as const, currency: 'unknown' as const, dimensions: [] as ReviewDimension[] }];
      const checkpoint = stage.provenance.checkpoint;
      let currency: ReviewCurrency = 'reported';
      if (!io.exists(checkpoint.path) || io.fingerprint([checkpoint.path]) !== checkpoint.fingerprint) currency = 'stale';
      else if (stage.verification) {
        const receipt = stage.verification;
        const allInputsExist = receipt.sourceInputs.every(io.exists);
        const allEvidenceExists = receipt.evidence.every(io.exists);
        currency = allInputsExist && allEvidenceExists
          && io.fingerprint(receipt.sourceInputs) === receipt.sourceFingerprint
          && io.fingerprint(receipt.evidence) === receipt.evidenceFingerprint ? 'current' : 'stale';
      }
      return [stageName, { ...stage, currency }];
    })) as Record<ReviewStage, (ReviewStageRecord & { currency: ReviewCurrency })
      | { status: 'unknown'; currency: 'unknown'; dimensions: ReviewDimension[] }>;
    return {
      id, group: definition.manifest.groupKey ?? 'qol', lifecycle: definition.status,
      paused: review?.paused === true, documented: io.exists(`src/modules/${id}/README.md`),
      stages,
    };
  }).sort((left, right) => left.group.localeCompare(right.group, 'en') || left.id.localeCompare(right.id, 'en'));
}

export function renderReviewCoverage(rows: ReturnType<typeof buildReviewCoverage>): string {
  const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const stageCell = (row: typeof rows[number], stageName: ReviewStage) => {
    const stage = row.stages[stageName];
    if (stage.status === 'unknown') return 'unknown';
    return `${stage.status} (${stage.currency}; ${stage.dimensions.join(', ')})`;
  };
  const reviewed = rows.filter((row) => Object.values(row.stages).some((stage) => stage.status !== 'unknown')).length;
  const current = rows.reduce((count, row) => count
    + Object.values(row.stages).filter((stage) => stage.currency === 'current').length, 0);
  const groups = [...new Set(rows.map((row) => row.group))];
  return [
    '# Standardization coverage', '',
    'Generated by `npm run standardization:report`. Do not edit by hand.', '',
    `${rows.length} active features; ${reviewed} with one or more recorded stages; ${current} current stage receipts.`, '',
    '**No overall completion or release qualification is inferred.** Missing stages remain unknown. Dimensions describe evaluation scope; they are not completion states. README, implementation and test presence do not create analysis, evidence or acceptance. Reported evidence is historical and is not a current rerun.', '',
    'Current receipts bind both named source inputs and the full content of every referenced checkpoint/evidence path. Missing or changed content yields `stale`. Browser claims use `CompatibilityEvidenceV1`; unit fixtures do not establish browser or NetSuite account qualification.', '',
    '## Family coverage', '',
    '| Canonical group | Active | No recorded stage | Paused |', '| --- | ---: | ---: | ---: |',
    ...groups.map((group) => {
      const family = rows.filter((row) => row.group === group);
      return `| ${group} | ${family.length} | ${family.filter((row) => Object.values(row.stages).every((stage) => stage.status === 'unknown')).length} | ${family.filter((row) => row.paused).length} |`;
    }), '',
    '## Every active feature', '',
    '| Feature | Group | Paused | Analysis | Implementation correction | Evidence | Acceptance | README |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => `| ${row.id} | ${row.group} | ${row.paused ? 'yes' : 'no'} | ${REVIEW_STAGES.map((stageName) => stageCell(row, stageName)).join(' | ')} | ${row.documented ? 'present' : 'missing'} |`), '',
    '## Recorded stages and provenance', '',
    ...rows.flatMap((row) => REVIEW_STAGES.flatMap((stageName) => {
      const stage = row.stages[stageName];
      if (stage.status === 'unknown') return [];
      const source = stage.provenance.source;
      const sourceIdentity = source.kind === 'revision'
        ? `source revision \`${source.revision}\``
        : source.kind === 'fingerprint'
          ? `source snapshot \`${source.fingerprint}\` over ${source.inputs.map((path) => `\`${path}\``).join(', ')} observed ${source.observedAt}`
          : source.kind === 'reported-fingerprint'
            ? `reported source fingerprint \`${source.fingerprint}\` (inputs ${source.inputs === 'unknown' ? 'unknown' : source.inputs.map((path) => `\`${path}\``).join(', ')}; reported ${source.reportedAt})`
            : `source identity unknown: ${cell(source.reason)}`;
      const verification = stage.verification
        ? ` Current verification: ${stage.verification.verifiedAt}; source \`${stage.verification.sourceFingerprint}\` over ${stage.verification.sourceInputs.map((path) => `\`${path}\``).join(', ')}; `
          + `evidence \`${stage.verification.evidenceFingerprint}\` over ${stage.verification.evidence.map((path) => `\`${path}\``).join(', ')}.`
        : '';
      const compatibility = stageName === 'evidence' && stage.compatibilityEvidence
        ? ` CompatibilityEvidenceV1: ${stage.compatibilityEvidence.environment}/${stage.compatibilityEvidence.browser}, ${stage.compatibilityEvidence.result}, \`${stage.compatibilityEvidence.id}\`.`
        : '';
      const revisit = stageName === 'acceptance' && stage.status === 'provisional'
        ? ` Revisit: ${cell(stage.revisitCondition ?? '')}` : '';
      return [`- ${row.id} / ${stageName}: **${stage.status}; ${stage.currency}**; scope ${stage.dimensions.join(', ')}. ${cell(stage.summary)} `
        + `Historical provenance: ${sourceIdentity}; checkpoint \`${stage.provenance.checkpoint.path}\` recorded ${stage.provenance.checkpoint.recordedAt} `
        + `([document](${stage.provenance.checkpoint.path.replace(/^docs\//, '')})).${verification}${compatibility}${revisit}`];
    })), '',
    'Historical evidence marked `reported` is preserved as reported; not a current rerun. Unit fixtures do not establish browser or NetSuite account qualification.', '',
    'Absorbed features remain in PLATFORM_INVENTORY.md with their successors and are not counted twice. A changed or missing current receipt input yields `stale`, never a carried-forward pass.', '',
  ].join('\n');
}
