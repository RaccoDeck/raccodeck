import { sha256AuditHash } from '../security/hash';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { parseFsmVersionMetadata } from './fsm-configuration-contract';

export const FSM_MUTATION_SOURCE_LIMIT = 1_000_000;
export const FSM_MUTATION_ACTIVE_LIMIT = 100;
export interface FsmExpectedConfiguration {
  id: string; name: string; externalId: string; isInactive: boolean; sourceHash: string;
}
export interface FsmMutationContext { accountId: string; roleId: string; }
export interface FsmMutationAudit { intentId: string; payloadHash: string; }
export interface FsmNativeLifetime { phase: 'capture' | 'execute' | 'release'; leaseId: string; issuedAt: number; expiresAt: number; ownerHostId?: 'nsp-command-center'; }
export interface FsmNativeLifetimeResult { kind: 'fsmNativeLifetime'; operationId: string; leaseId: string; phase: 'capture' | 'release'; }
export function validateFsmNativeLifetime(value: unknown): value is FsmNativeLifetime {
  return object(value) && keys(value, ['phase', 'leaseId', 'issuedAt', 'expiresAt'], ['ownerHostId'])
    && (!Object.hasOwn(value, 'ownerHostId') || value.ownerHostId === 'nsp-command-center')
    && ['capture', 'execute', 'release'].includes(String(value.phase))
    && typeof value.leaseId === 'string' && /^nsp_fsm_[a-f0-9]{32}$/.test(value.leaseId)
    && Number.isSafeInteger(value.issuedAt) && Number.isSafeInteger(value.expiresAt)
    && Number(value.expiresAt) > Number(value.issuedAt) && Number(value.expiresAt) - Number(value.issuedAt) <= 30_000;
}
export function fsmNativeLifetimeCurrent(value: FsmNativeLifetime): boolean { return Date.now() >= value.issuedAt && Date.now() < value.expiresAt; }
interface FsmMutationBase {
  operationId: string; context: FsmMutationContext; url: string;
  expected: FsmExpectedConfiguration; audit: FsmMutationAudit; recoverOnly?: boolean; native?: FsmNativeLifetime;
}
export type FsmMutationOperation =
  | (FsmMutationBase & { kind: 'fsmConfigurationUpdateWithBackup'; beforeSource: string; source: string; backup: { name: string; externalId: string } })
  | (FsmMutationBase & { kind: 'fsmConfigurationCreateVersion'; source: string; version: { name: string; externalId: string } })
  | (FsmMutationBase & { kind: 'fsmConfigurationActivate'; expectedActive: FsmExpectedConfiguration[] });
export type FsmMutationProposal = FsmMutationOperation extends infer T ? T extends FsmMutationOperation ? Omit<T, 'audit' | 'native'> : never : never;
export const FSM_FAILURE_STAGES=['prepare','check-original','copy','verify-copy','verify-original','check-version','update','verify-update','activation','recovery'] as const;
export const FSM_FAILURE_REASONS=['source-mismatch','metadata-mismatch','active-set-changed','timeout','context-changed','read-unavailable','version-not-indexed','operation-failed'] as const;
export interface FsmMutationDiagnostic {stage:typeof FSM_FAILURE_STAGES[number];reason:typeof FSM_FAILURE_REASONS[number];recordId?:string;}
export interface FsmMutationResult {
  kind: FsmMutationOperation['kind']; operationId: string; recordId: string;
  status: 'success' | 'recovered' | 'blocked' | 'collision' | 'unknown' | 'partial';
  outcome: 'updated' | 'version-created' | 'activated' | 'unchanged' | 'compensated' | 'unknown';
  observed: FsmExpectedConfiguration[]; message: string;
  backupId?: string; versionId?: string; diagnostic?: FsmMutationDiagnostic;
}
const kinds = ['fsmConfigurationUpdateWithBackup', 'fsmConfigurationCreateVersion', 'fsmConfigurationActivate'];
export function isFsmMutationOperation(value: { kind?: unknown }): value is FsmMutationOperation { return kinds.includes(String(value.kind)); }
function object(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
function keys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean { return required.every((key) => Object.hasOwn(value, key)) && Object.keys(value).every((key) => required.includes(key) || optional.includes(key)); }
function text(value: unknown, limit: number, empty = false): value is string { return typeof value === 'string' && value.length <= limit && (empty || !!value.trim()) && !/[\u0000-\u001f\u007f]/.test(value); }
function recordId(value: unknown): value is string { return typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value); }
function hash(value: unknown): value is string { return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value); }
function uuid(value: unknown): value is string { return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value); }
function source(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > FSM_MUTATION_SOURCE_LIMIT) return false;
  try {
    if (!object(JSON.parse(value))) return false;
    // JSON.parse establishes grammar; this bounded token pass additionally
    // rejects duplicate decoded keys at every object depth.
    const tokens = /"(?:\\.|[^"\\])*"|[{}\[\]:,]|[^\s{}\[\]:,]+/g;
    const stack: Array<{ keys: Set<string> | null; key: boolean }> = [];
    let match: RegExpExecArray | null;
    while ((match = tokens.exec(value))) {
      const token = match[0]; const frame = stack.at(-1);
      if (token === '{' || token === '[') { stack.push({ keys: token === '{' ? new Set() : null, key: true }); if (stack.length > 200) return false; }
      else if (token === '}' || token === ']') stack.pop();
      else if (token === ',') { if (frame) frame.key = true; }
      else if (token.startsWith('"') && frame?.keys && frame.key) {
        const key = JSON.parse(token) as string; if (frame.keys.has(key)) return false; frame.keys.add(key); frame.key = false;
      }
    }
    return true;
  } catch { return false; }
}
export function validateFsmExpectedConfiguration(value: unknown): value is FsmExpectedConfiguration {
  return object(value) && keys(value, ['id', 'name', 'externalId', 'isInactive', 'sourceHash'])
    && recordId(value.id) && text(value.name, 300, true) && text(value.externalId, 255, true)
    && typeof value.isInactive === 'boolean' && hash(value.sourceHash);
}
export function expectedFromSnapshot(snapshot: { id: string; name: string; externalId: string; isInactive: boolean; source: string }): FsmExpectedConfiguration {
  return { id: snapshot.id, name: snapshot.name, externalId: snapshot.externalId, isInactive: snapshot.isInactive, sourceHash: sha256AuditHash(snapshot.source) };
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!object(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
}
/** The exact proposal is reviewed before its audit ID exists. Recovery retains
 * this hash: it reads the original operation's outcome and never mutates again. */
export function fsmMutationPayloadHash(operation: FsmMutationProposal | FsmMutationOperation): string {
  const { audit: _audit, recoverOnly: _recover, native: _native, ...proposal } = operation as FsmMutationOperation;
  return sha256AuditHash(JSON.stringify(canonical(proposal)));
}
function newIdentity(value: unknown, expected: FsmExpectedConfiguration, kind: 'backup' | 'version'): boolean {
  if (!object(value) || !keys(value, ['name', 'externalId']) || !text(value.name, 300) || !text(value.externalId, 255)) return false;
  const family = parseFsmVersionMetadata(expected.externalId)?.familyId ?? expected.id;
  const metadata = parseFsmVersionMetadata(value.externalId);
  return !!metadata && metadata.familyId === family && metadata.kind === kind && metadata.sourceId === expected.id
    && (metadata.kind === 'backup' ? uuid(metadata.nonce) : metadata.version >= 2);
}
export function validateFsmMutationOperation(value: unknown): value is FsmMutationOperation {
  if (!object(value) || !isFsmMutationOperation(value)) return false;
  const base = ['kind', 'operationId', 'context', 'url', 'expected', 'audit'];
  const extras = value.kind === 'fsmConfigurationUpdateWithBackup' ? ['beforeSource', 'source', 'backup'] : value.kind === 'fsmConfigurationCreateVersion' ? ['source', 'version'] : ['expectedActive'];
  if (!keys(value, [...base, ...extras], ['recoverOnly', 'native']) || !uuid(value.operationId)
    || (value.native !== undefined && !validateFsmNativeLifetime(value.native))
    || (value.recoverOnly !== undefined && typeof value.recoverOnly !== 'boolean')
    || !object(value.context) || !keys(value.context, ['accountId', 'roleId'])
    || typeof value.context.accountId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(value.context.accountId) || !recordId(value.context.roleId)
    || !validateFsmExpectedConfiguration(value.expected)
    || !object(value.audit) || !keys(value.audit, ['intentId', 'payloadHash']) || !text(value.audit.intentId, 160) || !hash(value.audit.payloadHash)) return false;
  try { const url = new URL(value.url); if (!matchesNetSuiteMatchPatterns(url.href) || url.username || url.password || url.port) return false; } catch { return false; }
  if (value.kind === 'fsmConfigurationUpdateWithBackup') return typeof value.beforeSource === 'string' && value.beforeSource.length <= FSM_MUTATION_SOURCE_LIMIT && source(value.source)
    && sha256AuditHash(value.beforeSource) === value.expected.sourceHash && value.beforeSource !== value.source && newIdentity(value.backup, value.expected, 'backup');
  if (value.kind === 'fsmConfigurationCreateVersion') return source(value.source) && newIdentity(value.version, value.expected, 'version');
  return value.expected.isInactive && Array.isArray(value.expectedActive) && value.expectedActive.length <= FSM_MUTATION_ACTIVE_LIMIT
    && value.expectedActive.every((entry) => validateFsmExpectedConfiguration(entry) && !entry.isInactive && entry.id !== value.expected.id)
    && new Set(value.expectedActive.map((entry) => entry.id)).size === value.expectedActive.length;
}
export function validateFsmMutationResult(operation: FsmMutationOperation, value: unknown): value is FsmMutationResult {
  if (!object(value) || !keys(value, ['kind', 'operationId', 'recordId', 'status', 'outcome', 'observed', 'message'], ['backupId', 'versionId', 'diagnostic'])
    || value.kind !== operation.kind || value.operationId !== operation.operationId || value.recordId !== operation.expected.id
    || !['success', 'recovered', 'blocked', 'collision', 'unknown', 'partial'].includes(String(value.status))
    || !['updated', 'version-created', 'activated', 'unchanged', 'compensated', 'unknown'].includes(String(value.outcome))
    || !text(value.message, 1000) || !Array.isArray(value.observed) || value.observed.length > FSM_MUTATION_ACTIVE_LIMIT + 2
    || !value.observed.every(validateFsmExpectedConfiguration) || new Set(value.observed.map((entry) => entry.id)).size !== value.observed.length
    || (value.backupId !== undefined && (!recordId(value.backupId) || value.backupId === operation.expected.id)) || (value.versionId !== undefined && (!recordId(value.versionId) || value.versionId === operation.expected.id))) return false;
  if(value.diagnostic!==undefined&&(!['blocked','partial','unknown'].includes(String(value.status))||!object(value.diagnostic)||!keys(value.diagnostic,['stage','reason'],['recordId'])
    ||!(FSM_FAILURE_STAGES as readonly unknown[]).includes(value.diagnostic.stage)||!(FSM_FAILURE_REASONS as readonly unknown[]).includes(value.diagnostic.reason)
    ||(value.diagnostic.recordId!==undefined&&!recordId(value.diagnostic.recordId))))return false;
  const verifiedCollision = value.status === 'collision' && value.outcome === 'version-created';
  if (verifiedCollision && operation.kind !== 'fsmConfigurationCreateVersion') return false;
  if (value.status !== 'success' && value.status !== 'recovered' && !verifiedCollision) return true;
  const observed = value.observed as FsmExpectedConfiguration[];
  const same = (a: FsmExpectedConfiguration | undefined, b: FsmExpectedConfiguration) => !!a && ['id', 'name', 'externalId', 'isInactive', 'sourceHash'].every((key) => a[key as keyof FsmExpectedConfiguration] === b[key as keyof FsmExpectedConfiguration]);
  if (value.outcome === 'unchanged' || value.outcome === 'compensated') return value.status === 'recovered' && same(observed.find((entry) => entry.id === operation.expected.id), operation.expected)
    && (operation.kind !== 'fsmConfigurationActivate' || operation.expectedActive.every((entry) => same(observed.find((current) => current.id === entry.id), entry)));
  if (operation.kind === 'fsmConfigurationUpdateWithBackup') return value.outcome === 'updated' && !!value.backupId
    && same(observed.find((entry) => entry.id === operation.expected.id), { ...operation.expected, sourceHash: sha256AuditHash(operation.source) })
    && same(observed.find((entry) => entry.id === value.backupId), { ...operation.expected, id: String(value.backupId), name: operation.backup.name, externalId: operation.backup.externalId, isInactive: true });
  if (operation.kind === 'fsmConfigurationCreateVersion') return value.outcome === 'version-created' && !!value.versionId
    && same(observed.find((entry) => entry.id === operation.expected.id), operation.expected)
    && same(observed.find((entry) => entry.id === value.versionId), { ...operation.expected, id: String(value.versionId), name: operation.version.name, externalId: operation.version.externalId, sourceHash: sha256AuditHash(operation.source), isInactive: true });
  return value.outcome === 'activated' && same(observed.find((entry) => entry.id === operation.expected.id), { ...operation.expected, isInactive: false })
    && operation.expectedActive.every((entry) => same(observed.find((current) => current.id === entry.id), { ...entry, isInactive: true }));
}
