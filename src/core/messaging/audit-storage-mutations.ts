import type {
  HighRiskAuditEntry,
  RecordValueTemplate,
  WriteAuditEntry,
} from '../storage/write-power-mode';
import {
  isAllowedHighRiskAuditTransitionV2,
  isHighRiskAuditEntryV2,
  isHighRiskAuditNonterminalStatusV2,
  isHighRiskOperationKind,
  isWriteOperationKind,
  type HighRiskAuditEntryV2,
  type HighRiskAuditNonterminalStatusV2,
} from '../storage/high-risk-audit';

export const AUDIT_STORAGE_MUTATION_SOURCE = 'netsuite-powertoys-audit-storage';
export const AUDIT_STORAGE_MUTATION_SCHEMA_VERSION = 1;
export const AUDIT_STORAGE_MUTATION_MAX_BYTES = 1_000_000;
export const AUDIT_STORAGE_TIMESTAMP_MAX_FUTURE_MS = 24 * 60 * 60 * 1_000;

export type AuditStorageMutation =
  | { entry: WriteAuditEntry; type: 'audit.append-write' }
  | { type: 'audit.clear-write' }
  | { entry: HighRiskAuditEntry; type: 'audit.append-high-risk' }
  | { entry: HighRiskAuditEntryV2; type: 'audit.append-high-risk-v2' }
  | {
      entry: HighRiskAuditEntryV2;
      expectedStatus: HighRiskAuditNonterminalStatusV2;
      type: 'audit.transition-high-risk-v2';
    }
  | { type: 'audit.clear-high-risk' }
  | { now: string; type: 'audit.prune' }
  | { template: RecordValueTemplate; type: 'record-template.upsert' };

export interface AuditStorageMutationRequest {
  correlationId: string;
  mutation: AuditStorageMutation;
  schemaVersion: typeof AUDIT_STORAGE_MUTATION_SCHEMA_VERSION;
  source: typeof AUDIT_STORAGE_MUTATION_SOURCE;
}

export type AuditStorageMutationResponse =
  | {
      correlationId: string;
      ok: true;
      schemaVersion: typeof AUDIT_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof AUDIT_STORAGE_MUTATION_SOURCE;
    }
  | {
      correlationId: string;
      error: string;
      ok: false;
      schemaVersion: typeof AUDIT_STORAGE_MUTATION_SCHEMA_VERSION;
      source: typeof AUDIT_STORAGE_MUTATION_SOURCE;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key));
}

function isBoundedString(value: unknown, maxLength = 32_768): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isOptionalBoundedString(value: unknown, maxLength = 32_768): boolean {
  return value === undefined || isBoundedString(value, maxLength);
}

function isOptionalFiniteNumber(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value));
}

function isReasonableTimestamp(value: unknown): value is string {
  if (!isBoundedString(value, 128)) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed <= Date.now() + AUDIT_STORAGE_TIMESTAMP_MAX_FUTURE_MS;
}

function isWriteAuditEntryValue(value: unknown): value is WriteAuditEntry {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'account',
    'afterPreview',
    'beforePreview',
    'capabilityPath',
    'environment',
    'error',
    'fieldId',
    'line',
    'operation',
    'recordId',
    'recordType',
    'status',
    'sublistId',
    'timestamp',
  ])) return false;

  return isReasonableTimestamp(value.timestamp) &&
    isWriteOperationKind(value.operation) &&
    isBoundedString(value.fieldId, 1_024) &&
    (value.status === 'success' || value.status === 'error' || value.status === 'blocked') &&
    isOptionalBoundedString(value.account, 1_024) &&
    isOptionalBoundedString(value.afterPreview) &&
    isOptionalBoundedString(value.beforePreview) &&
    isOptionalBoundedString(value.capabilityPath, 4_096) &&
    isOptionalBoundedString(value.environment, 1_024) &&
    isOptionalBoundedString(value.error) &&
    isOptionalFiniteNumber(value.line) &&
    isOptionalBoundedString(value.recordId, 1_024) &&
    isOptionalBoundedString(value.recordType, 1_024) &&
    isOptionalBoundedString(value.sublistId, 1_024);
}

function isLegacyHighRiskAuditEntryValue(value: unknown): value is HighRiskAuditEntry {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'account',
    'afterPreview',
    'beforePreview',
    'capabilityPath',
    'codeHash',
    'detectedApis',
    'dryRun',
    'environment',
    'error',
    'fieldId',
    'fileId',
    'fileName',
    'id',
    'legacyWriteAuditKey',
    'line',
    'operation',
    'pageUrl',
    'profile',
    'recordId',
    'recordType',
    'resultPreview',
    'riskLevel',
    'role',
    'status',
    'sublistId',
    'targetLabel',
    'timestamp',
  ])) return false;

  const detectedApis = value.detectedApis;
  return isBoundedString(value.id, 1_024) &&
    isReasonableTimestamp(value.timestamp) &&
    isHighRiskOperationKind(value.operation) &&
    (value.riskLevel === 'write' ||
      value.riskLevel === 'destructive' ||
      value.riskLevel === 'debug' ||
      value.riskLevel === 'session') &&
    (value.status === 'success' ||
      value.status === 'error' ||
      value.status === 'blocked' ||
      value.status === 'cancelled' ||
      value.status === 'timeout' ||
      value.status === 'dryRun') &&
    isOptionalBoundedString(value.account, 1_024) &&
    isOptionalBoundedString(value.afterPreview) &&
    isOptionalBoundedString(value.beforePreview) &&
    isOptionalBoundedString(value.capabilityPath, 4_096) &&
    isOptionalBoundedString(value.codeHash, 1_024) &&
    (detectedApis === undefined ||
      (Array.isArray(detectedApis) &&
        detectedApis.length <= 200 &&
        detectedApis.every((api) => isBoundedString(api, 1_024)))) &&
    (value.dryRun === undefined || typeof value.dryRun === 'boolean') &&
    isOptionalBoundedString(value.environment, 1_024) &&
    isOptionalBoundedString(value.error) &&
    isOptionalBoundedString(value.fieldId, 1_024) &&
    isOptionalBoundedString(value.fileId, 1_024) &&
    isOptionalBoundedString(value.fileName, 4_096) &&
    isOptionalBoundedString(value.legacyWriteAuditKey, 4_096) &&
    isOptionalFiniteNumber(value.line) &&
    isOptionalBoundedString(value.pageUrl, 32_768) &&
    isOptionalBoundedString(value.profile, 1_024) &&
    isOptionalBoundedString(value.recordId, 1_024) &&
    isOptionalBoundedString(value.recordType, 1_024) &&
    isOptionalBoundedString(value.resultPreview) &&
    isOptionalBoundedString(value.role, 1_024) &&
    isOptionalBoundedString(value.sublistId, 1_024) &&
    isOptionalBoundedString(value.targetLabel, 4_096);
}

function isHighRiskAuditEntryV2Value(value: unknown): value is HighRiskAuditEntryV2 {
  return isHighRiskAuditEntryV2(value) && isReasonableTimestamp(value.timestamp);
}

function isRecordValueTemplateValue(value: unknown): value is RecordValueTemplate {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'createdAt',
    'fields',
    'id',
    'marker',
    'name',
    'recordType',
  ])) return false;

  return isReasonableTimestamp(value.createdAt) &&
    isBoundedString(value.id, 1_024) &&
    isBoundedString(value.name, 4_096) &&
    isOptionalBoundedString(value.marker, 4_096) &&
    isOptionalBoundedString(value.recordType, 1_024) &&
    Array.isArray(value.fields) &&
    value.fields.length <= 2_000 &&
    value.fields.every((field) =>
      isRecord(field) &&
      hasOnlyKeys(field, ['afterValue', 'fieldId']) &&
      isBoundedString(field.fieldId, 1_024) &&
      isBoundedString(field.afterValue, 100_000),
    );
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

function isMutation(value: unknown): value is AuditStorageMutation {
  if (!isRecord(value) || typeof value.type !== 'string') return false;

  switch (value.type) {
    case 'audit.append-write':
      return hasOnlyKeys(value, ['type', 'entry']) && isWriteAuditEntryValue(value.entry);
    case 'audit.clear-write':
    case 'audit.clear-high-risk':
      return hasOnlyKeys(value, ['type']);
    case 'audit.append-high-risk':
      return hasOnlyKeys(value, ['type', 'entry']) && isLegacyHighRiskAuditEntryValue(value.entry);
    case 'audit.append-high-risk-v2':
      return hasOnlyKeys(value, ['type', 'entry']) &&
        isHighRiskAuditEntryV2Value(value.entry) &&
        value.entry.status !== 'delegation-authorized';
    case 'audit.transition-high-risk-v2':
      return hasOnlyKeys(value, ['type', 'entry', 'expectedStatus']) &&
        isHighRiskAuditEntryV2Value(value.entry) &&
        isHighRiskAuditNonterminalStatusV2(value.expectedStatus) &&
        isAllowedHighRiskAuditTransitionV2(value.expectedStatus, value.entry.status);
    case 'audit.prune':
      return hasOnlyKeys(value, ['type', 'now']) && isReasonableTimestamp(value.now);
    case 'record-template.upsert':
      return hasOnlyKeys(value, ['type', 'template']) && isRecordValueTemplateValue(value.template);
    default:
      return false;
  }
}

function isWithinPayloadLimit(value: unknown): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <= AUDIT_STORAGE_MUTATION_MAX_BYTES;
  } catch {
    return false;
  }
}

export function isAuditStorageMutationEnvelope(value: unknown): value is Record<string, unknown> & {
  source: typeof AUDIT_STORAGE_MUTATION_SOURCE;
} {
  return isRecord(value) && value.source === AUDIT_STORAGE_MUTATION_SOURCE;
}

export function isAuditStorageMutationRequest(value: unknown): value is AuditStorageMutationRequest {
  return isAuditStorageMutationEnvelope(value) &&
    hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'mutation']) &&
    value.schemaVersion === AUDIT_STORAGE_MUTATION_SCHEMA_VERSION &&
    isCorrelationId(value.correlationId) &&
    isMutation(value.mutation) &&
    isWithinPayloadLimit(value);
}

export function isAuditStorageMutationResponse(value: unknown): value is AuditStorageMutationResponse {
  if (!isRecord(value) ||
    value.source !== AUDIT_STORAGE_MUTATION_SOURCE ||
    value.schemaVersion !== AUDIT_STORAGE_MUTATION_SCHEMA_VERSION ||
    !isCorrelationId(value.correlationId) ||
    typeof value.ok !== 'boolean' ||
    !isWithinPayloadLimit(value)) {
    return false;
  }

  if (!value.ok) {
    return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok', 'error']) &&
      isBoundedString(value.error, 500) &&
      value.error.length > 0;
  }

  return hasOnlyKeys(value, ['source', 'schemaVersion', 'correlationId', 'ok']);
}

let correlationSequence = 0;

export function createAuditStorageMutationRequest(
  mutation: AuditStorageMutation,
): AuditStorageMutationRequest {
  correlationSequence += 1;
  const request: AuditStorageMutationRequest = {
    correlationId: `asm-${Date.now().toString(36)}-${correlationSequence.toString(36)}`,
    mutation,
    schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
    source: AUDIT_STORAGE_MUTATION_SOURCE,
  };

  if (!isAuditStorageMutationRequest(request)) {
    throw new Error('Audit storage mutation payload is invalid or too large.');
  }
  return request;
}
