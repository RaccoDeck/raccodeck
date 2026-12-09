import {
  getNetSuiteUrlContext,
  type NetSuiteEnvironment,
} from '../netsuite/detector';
import { isNetSuiteHostname } from '../netsuite/hosts';
import type { NetSuiteBuildProfile } from '../netsuite/host-profiles';

export const HIGH_RISK_AUDIT_SCHEMA_VERSION = 2 as const;
export const HIGH_RISK_AUDIT_UNKNOWN = 'unknown' as const;
export const HIGH_RISK_AUDIT_NOT_APPLICABLE = 'not-applicable' as const;
export const HIGH_RISK_AUDIT_TIMESTAMP_MAX_FUTURE_MS = 24 * 60 * 60 * 1_000;
export const HIGH_RISK_AUDIT_TIMESTAMP_MAX_PAST_MS = 90 * 24 * 60 * 60 * 1_000;
export const HIGH_RISK_AUDIT_URL_MAX_LENGTH = 32_768;

export type WriteOperationKind =
  | 'bodyField'
  | 'fsmConfigurationUpdateWithBackup'
  | 'fsmConfigurationCreateVersion'
  | 'fsmConfigurationActivate'
  | 'sublistField'
  | 'recordSublistBatchApply'
  | 'recordTemplateApply'
  | 'recordDelete'
  | 'fileCreate'
  | 'fileUpdate'
  | 'fileDelete'
  | 'fieldHelpSetValue'
  | 'fieldHelpSetMandatory'
  | 'fieldHelpSetDisabled'
  | 'formulaDraftInsert'
  | 'formulaDraftReplace';

export type HighRiskOperationKind =
  | WriteOperationKind
  | 'suiteqlExecute'
  | 'suitescript1Execute'
  | 'suitescript2Execute'
  | 'bulkRecordSubmitFields'
  | 'bulkRecordDelete'
  | 'schemaCrawl'
  | 'fileCabinetCrawl'
  | 'suiteletPreview'
  | 'suiteletClearDeployLogs'
  | 'savedSearchSavePreview'
  | 'advancedPdfSave'
  | 'advancedPdfEditorReplace'
  | 'recordSaveAndEdit'
  | 'recordEditAndSave'
  | 'consoleModulesExpose'
  | 'highRiskModeChange'
  | 'sessionAutomation'
  | 'sessionDiagnostics'
  | 'settingsImport'
  | 'settingsExport'
  | 'savedSearchSummaryApply'
  | 'savedSearchDraftEdit';

export type WriteAuditStatus = 'success' | 'error' | 'blocked';
export type LegacyHighRiskAuditStatus = WriteAuditStatus | 'cancelled' | 'timeout' | 'dryRun';
export type HighRiskAuditStatusV2 =
  | 'intent-recorded'
  | 'delegation-authorized'
  | WriteAuditStatus
  | 'cancelled'
  | 'timeout'
  | 'delegated-unobservable';
export type HighRiskAuditNonterminalStatusV2 = 'intent-recorded' | 'delegation-authorized';
export type HighRiskAuditFinalStatusV2 = Exclude<
  HighRiskAuditStatusV2,
  HighRiskAuditNonterminalStatusV2
>;
/** Backward-compatible alias used by legacy V1 producers. */
export type HighRiskAuditStatus = LegacyHighRiskAuditStatus;
export type HighRiskAuditRecordStatus = LegacyHighRiskAuditStatus | HighRiskAuditStatusV2;
export type HighRiskAuditRiskLevel = 'write' | 'destructive' | 'debug' | 'session';
export type HighRiskAuditExplicitValue =
  | typeof HIGH_RISK_AUDIT_UNKNOWN
  | typeof HIGH_RISK_AUDIT_NOT_APPLICABLE;
export type HighRiskAuditHash = `sha256:${string}` | HighRiskAuditExplicitValue;
export type HighRiskAuditTextValue = string | HighRiskAuditExplicitValue;
export type HighRiskAuditUrlValue = string | HighRiskAuditExplicitValue;

export interface HighRiskAuditSafeguardsV2 {
  backup: {
    hash: HighRiskAuditHash;
    state: 'created' | 'not-created' | HighRiskAuditExplicitValue;
  };
  dryRun: boolean | HighRiskAuditExplicitValue;
  payload: {
    hash: HighRiskAuditHash;
    marker: HighRiskAuditTextValue;
  };
}

/** Unified read model used by audit viewers. It is not a write contract. */
export interface HighRiskAuditRecord {
  account?: string;
  afterPreview?: string;
  beforePreview?: string;
  capabilityPath?: string;
  codeHash?: string;
  detectedApis?: string[];
  dryRun?: boolean;
  environment?: string;
  error?: string;
  fieldId?: string;
  fileId?: string;
  fileName?: string;
  id: string;
  legacyWriteAuditKey?: string;
  line?: number;
  operation: HighRiskOperationKind;
  pageUrl?: string;
  profile?: string;
  recordId?: string;
  recordType?: string;
  resultPreview?: string;
  riskLevel: HighRiskAuditRiskLevel;
  role?: string;
  status: HighRiskAuditRecordStatus;
  sublistId?: string;
  targetLabel?: string;
  timestamp: string;
}

/** Legacy V1 write contract. Entries without schemaVersion are treated as V1. */
export interface HighRiskAuditEntry extends HighRiskAuditRecord {
  status: LegacyHighRiskAuditStatus;
}

/** Strict V2 write contract. Only the keys declared here are accepted at runtime. */
export interface HighRiskAuditEntryV2 {
  account: HighRiskAuditTextValue;
  actionId: string;
  environment: NetSuiteEnvironment;
  featureId: string;
  id: string;
  legacyWriteAuditKey?: string;
  operation: HighRiskOperationKind;
  pageUrl: string;
  profile: NetSuiteBuildProfile | typeof HIGH_RISK_AUDIT_UNKNOWN;
  resultPreview: HighRiskAuditTextValue;
  riskLevel: HighRiskAuditRiskLevel;
  role: HighRiskAuditTextValue;
  safeguards: HighRiskAuditSafeguardsV2;
  schemaVersion: typeof HIGH_RISK_AUDIT_SCHEMA_VERSION;
  status: HighRiskAuditStatusV2;
  targetLabel: HighRiskAuditTextValue;
  targetUrl: HighRiskAuditUrlValue;
  timestamp: string;
}

export interface CreateHighRiskAuditEntryV2Input {
  actionId: string;
  featureId: string;
  id?: string;
  legacyWriteAuditKey?: string;
  operation: HighRiskOperationKind;
  pageUrl: string;
  result: HighRiskAuditTextValue;
  riskLevel: HighRiskAuditRiskLevel;
  role?: string;
  safeguards: HighRiskAuditSafeguardsV2;
  status: HighRiskAuditStatusV2;
  target: HighRiskAuditTextValue;
  targetUrl: HighRiskAuditUrlValue;
  timestamp?: string | Date;
}

const WRITE_OPERATIONS = new Set<WriteOperationKind>([
  'bodyField',
  'fsmConfigurationUpdateWithBackup',
  'fsmConfigurationCreateVersion',
  'fsmConfigurationActivate',
  'sublistField',
  'recordSublistBatchApply',
  'recordTemplateApply',
  'recordDelete',
  'fileCreate',
  'fileUpdate',
  'fileDelete',
  'fieldHelpSetValue',
  'fieldHelpSetMandatory',
  'fieldHelpSetDisabled',
  'formulaDraftInsert',
  'formulaDraftReplace',
]);

const HIGH_RISK_OPERATIONS = new Set<HighRiskOperationKind>([
  ...WRITE_OPERATIONS,
  'suiteqlExecute',
  'suitescript1Execute',
  'suitescript2Execute',
  'bulkRecordSubmitFields',
  'bulkRecordDelete',
  'schemaCrawl',
  'fileCabinetCrawl',
  'suiteletPreview',
  'suiteletClearDeployLogs',
  'savedSearchSavePreview',
  'advancedPdfSave',
  'advancedPdfEditorReplace',
  'recordSaveAndEdit',
  'recordEditAndSave',
  'consoleModulesExpose',
  'highRiskModeChange',
  'sessionAutomation',
  'sessionDiagnostics',
  'settingsImport',
  'settingsExport',
  'savedSearchSummaryApply',
  'savedSearchDraftEdit',
]);

const SENSITIVE_ASSIGNMENT_PATTERN = /(["']?\b(?:password|passwd|pwd|pass|token|access[_-]?token|refresh[_-]?token|auth[_-]?token|id[_-]?token|token[_-]?id|token[_-]?secret|api[_-]?key|client[_-]?secret|consumer[_-]?key|consumer[_-]?secret|secret|authorization|cookie|csrf|ns-at|signature|session[_-]?id|session|mfa|otp|totp)\b["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}]+)/gi;
const BEARER_TOKEN_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const BASIC_AUTH_TOKEN_PATTERN = /\bBasic\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT_TOKEN_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/gi;
const AUTHORIZATION_HEADER_PATTERN = /\bAuthorization\s*[:=]\s*[^\r\n]*/gi;
const COOKIE_HEADER_PATTERN = /\b(?:Set-Cookie|Cookie)\s*[:=]\s*[^\r\n]*/gi;
const PRIVATE_KEY_PATTERN = /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----[\s\S]*?(?:-----END(?: [A-Z0-9]+)* PRIVATE KEY-----|$)/gi;
const IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const SHA256_PATTERN = /^sha256:[a-f0-9]{64}$/;
const SAFE_MARKER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:@/+-]{0,255}$/;
const ENVIRONMENTS = new Set<NetSuiteEnvironment>([
  'production',
  'sandbox',
  'release-preview',
  'test-drive',
  'unknown',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every((key) => allowedKeys.has(key));
}

function isExplicitValue(value: unknown): value is HighRiskAuditExplicitValue {
  return value === HIGH_RISK_AUDIT_UNKNOWN || value === HIGH_RISK_AUDIT_NOT_APPLICABLE;
}

function normalizeWhitespace(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sanitizeHighRiskAuditText(value: unknown, maxLength = 1_000): string {
  const redacted = String(value ?? '')
    .replace(PRIVATE_KEY_PATTERN, '[REDACTED PRIVATE KEY]')
    .replace(BEARER_TOKEN_PATTERN, 'Bearer [REDACTED]')
    .replace(BASIC_AUTH_TOKEN_PATTERN, 'Basic [REDACTED]')
    .replace(JWT_TOKEN_PATTERN, '[REDACTED JWT]')
    .replace(AUTHORIZATION_HEADER_PATTERN, '[REDACTED AUTHORIZATION]')
    .replace(COOKIE_HEADER_PATTERN, '[REDACTED COOKIE]')
    .replace(
      SENSITIVE_ASSIGNMENT_PATTERN,
      (_match, prefix: string) => `${prefix}[REDACTED]`,
    );
  return normalizeWhitespace(redacted).slice(0, maxLength);
}

function sanitizeTextValue(
  value: HighRiskAuditTextValue,
  maxLength: number,
): HighRiskAuditTextValue {
  if (isExplicitValue(value)) return value;
  const sanitized = sanitizeHighRiskAuditText(value, maxLength);
  return sanitized || HIGH_RISK_AUDIT_UNKNOWN;
}

function isSafeText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    sanitizeHighRiskAuditText(value, maxLength) === value;
}

function isTextValue(value: unknown, maxLength: number): value is HighRiskAuditTextValue {
  return isExplicitValue(value) || isSafeText(value, maxLength);
}

function sanitizeAuditHash(value: HighRiskAuditHash): HighRiskAuditHash {
  if (isExplicitValue(value)) return value;
  const normalized = value.toLowerCase();
  if (!SHA256_PATTERN.test(normalized)) {
    throw new Error('High-risk audit hashes must use sha256:<64 lowercase hex characters>.');
  }
  return normalized as HighRiskAuditHash;
}

function sanitizePayloadMarker(value: HighRiskAuditTextValue): HighRiskAuditTextValue {
  if (isExplicitValue(value)) return value;
  const sanitized = sanitizeHighRiskAuditText(value, 256);
  if (!SAFE_MARKER_PATTERN.test(sanitized)) {
    throw new Error('High-risk audit payload markers must be bounded opaque identifiers.');
  }
  return sanitized;
}

function sanitizeSafeguards(value: HighRiskAuditSafeguardsV2): HighRiskAuditSafeguardsV2 {
  const sanitized: HighRiskAuditSafeguardsV2 = {
    backup: {
      hash: sanitizeAuditHash(value.backup.hash),
      state: value.backup.state,
    },
    dryRun: value.dryRun,
    payload: {
      hash: sanitizeAuditHash(value.payload.hash),
      marker: sanitizePayloadMarker(value.payload.marker),
    },
  };
  if (!isHighRiskAuditSafeguardsV2(sanitized)) {
    throw new Error('High-risk audit safeguards are inconsistent or incomplete.');
  }
  return sanitized;
}

export function sanitizeHighRiskAuditUrl(urlLike: string): string {
  if (typeof urlLike !== 'string' || urlLike.length === 0 || urlLike.length > HIGH_RISK_AUDIT_URL_MAX_LENGTH) {
    throw new Error('High-risk audit URL is empty or too long.');
  }
  const parsed = new URL(urlLike);
  if (parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) {
    throw new Error('High-risk audit URLs must be NetSuite HTTPS pages.');
  }

  parsed.username = '';
  parsed.password = '';
  // Audit identity never needs a query string. A denylist cannot cover arbitrary
  // NetSuite form fields or custom parameters that may contain PII, so URLs are
  // reduced to origin + path at this trust boundary.
  parsed.search = '';
  parsed.hash = '';
  const sanitized = parsed.href;
  if (sanitized.length > HIGH_RISK_AUDIT_URL_MAX_LENGTH) {
    throw new Error('High-risk audit URL is too long.');
  }
  return sanitized;
}

function sanitizeUrlValue(value: HighRiskAuditUrlValue): HighRiskAuditUrlValue {
  return isExplicitValue(value) ? value : sanitizeHighRiskAuditUrl(value);
}

function timestampToIso(value: string | Date | undefined): string {
  const timestamp = value instanceof Date ? value : new Date(value ?? Date.now());
  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error('High-risk audit timestamp is invalid.');
  }
  const now = Date.now();
  if (timestamp.getTime() > now + HIGH_RISK_AUDIT_TIMESTAMP_MAX_FUTURE_MS) {
    throw new Error('High-risk audit timestamp is too far in the future.');
  }
  if (timestamp.getTime() < now - HIGH_RISK_AUDIT_TIMESTAMP_MAX_PAST_MS) {
    throw new Error('High-risk audit timestamp is older than the retention window.');
  }
  return timestamp.toISOString();
}

function makeAuditId(featureId: string, actionId: string, timestamp: string): string {
  const compactTimestamp = timestamp.replace(/[^0-9A-Za-z]/g, '');
  const featureSegment = featureId.slice(0, 24);
  const actionSegment = actionId.slice(0, 24);
  const cryptoApi = globalThis.crypto;
  let entropy: string;
  if (typeof cryptoApi?.randomUUID === 'function') {
    entropy = cryptoApi.randomUUID().replace(/-/g, '');
  } else if (typeof cryptoApi?.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    cryptoApi.getRandomValues(bytes);
    entropy = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } else {
    throw new Error('A secure random generator is required for high-risk audit IDs.');
  }
  return `hra2:${featureSegment}:${actionSegment}:${compactTimestamp}:${entropy}`;
}

function requireIdentifier(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !IDENTIFIER_PATTERN.test(value)) {
    throw new Error(`${fieldName} must be a bounded opaque identifier.`);
  }
  return value;
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) &&
    parsed <= Date.now() + HIGH_RISK_AUDIT_TIMESTAMP_MAX_FUTURE_MS &&
    parsed >= Date.now() - HIGH_RISK_AUDIT_TIMESTAMP_MAX_PAST_MS &&
    new Date(parsed).toISOString() === value;
}

export function isWriteOperationKind(value: unknown): value is WriteOperationKind {
  return typeof value === 'string' && WRITE_OPERATIONS.has(value as WriteOperationKind);
}

export function isHighRiskOperationKind(value: unknown): value is HighRiskOperationKind {
  return typeof value === 'string' && HIGH_RISK_OPERATIONS.has(value as HighRiskOperationKind);
}

export function isHighRiskAuditRiskLevel(value: unknown): value is HighRiskAuditRiskLevel {
  return value === 'write' || value === 'destructive' || value === 'debug' || value === 'session';
}

export function isLegacyHighRiskAuditStatus(value: unknown): value is LegacyHighRiskAuditStatus {
  return value === 'success' ||
    value === 'error' ||
    value === 'blocked' ||
    value === 'cancelled' ||
    value === 'timeout' ||
    value === 'dryRun';
}

export function isHighRiskAuditStatusV2(value: unknown): value is HighRiskAuditStatusV2 {
  return value === 'intent-recorded' ||
    value === 'delegation-authorized' ||
    value === 'success' ||
    value === 'error' ||
    value === 'blocked' ||
    value === 'cancelled' ||
    value === 'timeout' ||
    value === 'delegated-unobservable';
}

export function isHighRiskAuditNonterminalStatusV2(
  value: unknown,
): value is HighRiskAuditNonterminalStatusV2 {
  return value === 'intent-recorded' || value === 'delegation-authorized';
}

export function isHighRiskAuditFinalStatusV2(
  value: unknown,
): value is HighRiskAuditFinalStatusV2 {
  return isHighRiskAuditStatusV2(value) && !isHighRiskAuditNonterminalStatusV2(value);
}

export function isAllowedHighRiskAuditTransitionV2(
  from: HighRiskAuditStatusV2,
  to: HighRiskAuditStatusV2,
): boolean {
  if (from === 'intent-recorded') {
    return to === 'delegation-authorized' || isHighRiskAuditFinalStatusV2(to);
  }
  if (from === 'delegation-authorized') return isHighRiskAuditFinalStatusV2(to);
  return false;
}

export function isHighRiskAuditSafeguardsV2(value: unknown): value is HighRiskAuditSafeguardsV2 {
  if (!isRecord(value) || !hasOnlyKeys(value, ['backup', 'dryRun', 'payload'])) return false;
  if (!isRecord(value.backup) || !hasOnlyKeys(value.backup, ['hash', 'state'])) return false;
  if (!isRecord(value.payload) || !hasOnlyKeys(value.payload, ['hash', 'marker'])) return false;

  const backupState = value.backup.state;
  const backupHash = value.backup.hash;
  const validBackup =
    (backupState === 'created' &&
      (backupHash === HIGH_RISK_AUDIT_UNKNOWN ||
        (typeof backupHash === 'string' && SHA256_PATTERN.test(backupHash)))) ||
    (backupState === 'not-created' && backupHash === HIGH_RISK_AUDIT_NOT_APPLICABLE) ||
    (backupState === HIGH_RISK_AUDIT_UNKNOWN && backupHash === HIGH_RISK_AUDIT_UNKNOWN) ||
    (backupState === HIGH_RISK_AUDIT_NOT_APPLICABLE && backupHash === HIGH_RISK_AUDIT_NOT_APPLICABLE);
  if (!validBackup) return false;

  const dryRun = value.dryRun;
  if (typeof dryRun !== 'boolean' && !isExplicitValue(dryRun)) return false;

  const payloadHash = value.payload.hash;
  if (!isExplicitValue(payloadHash) &&
    (typeof payloadHash !== 'string' || !SHA256_PATTERN.test(payloadHash))) return false;
  const marker = value.payload.marker;
  return isExplicitValue(marker) || (typeof marker === 'string' && SAFE_MARKER_PATTERN.test(marker));
}

export function isHighRiskAuditEntryV2(value: unknown): value is HighRiskAuditEntryV2 {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'account',
    'actionId',
    'environment',
    'featureId',
    'id',
    'legacyWriteAuditKey',
    'operation',
    'pageUrl',
    'profile',
    'resultPreview',
    'riskLevel',
    'role',
    'safeguards',
    'schemaVersion',
    'status',
    'targetLabel',
    'targetUrl',
    'timestamp',
  ])) return false;

  const pageUrlIsSanitized = typeof value.pageUrl === 'string' && (() => {
    try {
      return sanitizeHighRiskAuditUrl(value.pageUrl) === value.pageUrl;
    } catch {
      return false;
    }
  })();
  const targetUrlIsSanitizedAndMatchesSource = isExplicitValue(value.targetUrl) ||
    (typeof value.targetUrl === 'string' && typeof value.pageUrl === 'string' && (() => {
      try {
        return sanitizeHighRiskAuditUrl(value.targetUrl) === value.targetUrl &&
          new URL(value.targetUrl).origin === new URL(value.pageUrl).origin;
      } catch {
        return false;
      }
    })());

  return value.schemaVersion === HIGH_RISK_AUDIT_SCHEMA_VERSION &&
    typeof value.id === 'string' && IDENTIFIER_PATTERN.test(value.id) &&
    typeof value.featureId === 'string' && IDENTIFIER_PATTERN.test(value.featureId) &&
    typeof value.actionId === 'string' && IDENTIFIER_PATTERN.test(value.actionId) &&
    (value.profile === 'production' ||
      value.profile === 'internal-staging' ||
      value.profile === HIGH_RISK_AUDIT_UNKNOWN) &&
    typeof value.environment === 'string' && ENVIRONMENTS.has(value.environment as NetSuiteEnvironment) &&
    isTextValue(value.account, 128) &&
    isTextValue(value.role, 120) &&
    pageUrlIsSanitized &&
    targetUrlIsSanitizedAndMatchesSource &&
    isHighRiskOperationKind(value.operation) &&
    isTextValue(value.targetLabel, 512) &&
    isIsoTimestamp(value.timestamp) &&
    isHighRiskAuditStatusV2(value.status) &&
    isTextValue(value.resultPreview, 1_000) &&
    isHighRiskAuditRiskLevel(value.riskLevel) &&
    isHighRiskAuditSafeguardsV2(value.safeguards) &&
    (value.legacyWriteAuditKey === undefined || isSafeText(value.legacyWriteAuditKey, 1_024));
}

export function createHighRiskAuditEntryV2(
  input: CreateHighRiskAuditEntryV2Input,
): HighRiskAuditEntryV2 {
  const featureId = requireIdentifier(input.featureId, 'featureId');
  const actionId = requireIdentifier(input.actionId, 'actionId');
  if (!isHighRiskOperationKind(input.operation)) {
    throw new Error('High-risk audit operation is not supported.');
  }
  if (!isHighRiskAuditRiskLevel(input.riskLevel)) {
    throw new Error('High-risk audit risk level is not supported.');
  }
  if (!isHighRiskAuditStatusV2(input.status)) {
    throw new Error('High-risk audit V2 status is not supported.');
  }

  const pageUrl = sanitizeHighRiskAuditUrl(input.pageUrl);
  const pageContext = getNetSuiteUrlContext(pageUrl);
  const timestamp = timestampToIso(input.timestamp);
  const targetUrl = sanitizeUrlValue(input.targetUrl);
  if (!isExplicitValue(targetUrl) && new URL(targetUrl).origin !== new URL(pageUrl).origin) {
    throw new Error('High-risk audit targetUrl must use the source page NetSuite origin.');
  }
  const legacyWriteAuditKey = input.legacyWriteAuditKey === undefined
    ? undefined
    : sanitizeHighRiskAuditText(input.legacyWriteAuditKey, 1_024);
  const entry: HighRiskAuditEntryV2 = {
    account: sanitizeTextValue(pageContext.accountId ?? HIGH_RISK_AUDIT_UNKNOWN, 128),
    actionId,
    environment: pageContext.environment,
    featureId,
    id: input.id === undefined
      ? makeAuditId(featureId, actionId, timestamp)
      : requireIdentifier(input.id, 'id'),
    operation: input.operation,
    pageUrl,
    profile: pageContext.domainProfile,
    resultPreview: sanitizeTextValue(input.result, 1_000),
    riskLevel: input.riskLevel,
    role: sanitizeTextValue(input.role ?? HIGH_RISK_AUDIT_UNKNOWN, 120),
    safeguards: sanitizeSafeguards(input.safeguards),
    schemaVersion: HIGH_RISK_AUDIT_SCHEMA_VERSION,
    status: input.status,
    targetLabel: sanitizeTextValue(input.target, 512),
    targetUrl,
    timestamp,
    ...(legacyWriteAuditKey ? { legacyWriteAuditKey } : {}),
  };

  if (!isHighRiskAuditEntryV2(entry)) {
    throw new Error('High-risk audit V2 entry is invalid or incomplete.');
  }
  return entry;
}
