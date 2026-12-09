import { browser } from 'wxt/browser';
import { AUDIT_STORAGE_TIMESTAMP_MAX_FUTURE_MS } from '../messaging/audit-storage-mutations';
import { runAuditStorageMutation } from './audit-storage-client';
import {
  createHighRiskAuditEntryV2,
  isAllowedHighRiskAuditTransitionV2,
  isHighRiskAuditEntryV2,
  isHighRiskAuditFinalStatusV2,
  isHighRiskAuditNonterminalStatusV2,
  isHighRiskOperationKind,
  isLegacyHighRiskAuditStatus,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntry,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditRecord,
  type HighRiskAuditSafeguardsV2,
  type HighRiskAuditStatus,
  type HighRiskAuditStatusV2,
  type HighRiskAuditTextValue,
  type HighRiskOperationKind,
  type WriteAuditStatus,
  type WriteOperationKind,
} from './high-risk-audit';

export {
  HIGH_RISK_AUDIT_NOT_APPLICABLE,
  HIGH_RISK_AUDIT_SCHEMA_VERSION,
  HIGH_RISK_AUDIT_TIMESTAMP_MAX_FUTURE_MS,
  HIGH_RISK_AUDIT_TIMESTAMP_MAX_PAST_MS,
  HIGH_RISK_AUDIT_UNKNOWN,
  HIGH_RISK_AUDIT_URL_MAX_LENGTH,
  createHighRiskAuditEntryV2,
  isHighRiskAuditEntryV2,
  sanitizeHighRiskAuditText,
  sanitizeHighRiskAuditUrl,
} from './high-risk-audit';
export type {
  CreateHighRiskAuditEntryV2Input,
  HighRiskAuditEntry,
  HighRiskAuditEntryV2,
  HighRiskAuditFinalStatusV2,
  HighRiskAuditNonterminalStatusV2,
  HighRiskAuditRecord,
  HighRiskAuditExplicitValue,
  HighRiskAuditHash,
  HighRiskAuditRiskLevel,
  HighRiskAuditRecordStatus,
  HighRiskAuditSafeguardsV2,
  HighRiskAuditStatus,
  HighRiskAuditStatusV2,
  HighRiskAuditTextValue,
  HighRiskAuditUrlValue,
  HighRiskOperationKind,
  LegacyHighRiskAuditStatus,
  WriteAuditStatus,
  WriteOperationKind,
} from './high-risk-audit';
export type RaccoDeckHighRiskMode = 'off' | 'power-user' | 'god-user';

export interface WriteAuditEntry {
  account?: string;
  afterPreview?: string;
  beforePreview?: string;
  capabilityPath?: string;
  environment?: string;
  error?: string;
  fieldId: string;
  line?: number;
  operation: WriteOperationKind;
  recordId?: string;
  recordType?: string;
  status: WriteAuditStatus;
  sublistId?: string;
  timestamp: string;
}

export interface RecordValueTemplateField {
  afterValue: string;
  fieldId: string;
}

export interface RecordValueTemplate {
  createdAt: string;
  fields: RecordValueTemplateField[];
  id: string;
  marker?: string;
  name: string;
  recordType?: string;
}

const WRITE_POWER_MODE_KEY = 'writePowerModeEnabled';
const HIGH_RISK_MODE_KEY = 'powerToysHighRiskMode';
const WRITE_POWER_MODE_INDICATOR_VISIBLE_KEY = 'writePowerModeIndicatorVisible';
export const WRITE_AUDIT_LOG_STORAGE_KEY = 'writeAuditLog';
export const HIGH_RISK_AUDIT_LOG_STORAGE_KEY = 'highRiskAuditLog';
export const RECORD_VALUE_TEMPLATES_STORAGE_KEY = 'recordValueTemplates';
export const WRITE_AUDIT_LIMIT = 100;
export const HIGH_RISK_AUDIT_LIMIT = 250;
export const RECORD_VALUE_TEMPLATE_LIMIT = 50;
const WRITE_AUDIT_LOG_KEY = WRITE_AUDIT_LOG_STORAGE_KEY;
const HIGH_RISK_AUDIT_LOG_KEY = HIGH_RISK_AUDIT_LOG_STORAGE_KEY;
const RECORD_VALUE_TEMPLATES_KEY = RECORD_VALUE_TEMPLATES_STORAGE_KEY;
const AUDIT_VALUE_LIMIT = 64;
export const AUDIT_TTL_DAYS = 90;
const AUDIT_TTL_MS = AUDIT_TTL_DAYS * 24 * 60 * 60 * 1000;

export function makeAuditValuePreview(value: unknown): string {
  const text = String(value ?? '');
  if (text.length <= AUDIT_VALUE_LIMIT) return text;
  return `${text.slice(0, AUDIT_VALUE_LIMIT)}...`;
}

/** Legacy storage compatibility only: historic Power/God values never enable a capability. */
export async function getWritePowerModeEnabled(): Promise<boolean> {
  await getHighRiskMode();
  return false;
}

/** @deprecated Global modes are retired; retained only for callers migrating old storage. */
export async function setWritePowerModeEnabled(_enabled: boolean): Promise<void> {}

/** Reads old storage without rewriting it, but never exposes a global armed mode. */
export async function getHighRiskMode(): Promise<RaccoDeckHighRiskMode> {
  try {
    await browser.storage.local.get([HIGH_RISK_MODE_KEY, WRITE_POWER_MODE_KEY] as any);
  } catch {
    // Compatibility reads must not affect extension behavior.
  }
  return 'off';
}

/** @deprecated Global modes are retired. */
export async function setHighRiskMode(_mode: RaccoDeckHighRiskMode): Promise<void> {}

export function isHighRiskModeEnabled(_mode: RaccoDeckHighRiskMode): boolean {
  return false;
}

export function getHighRiskModeLabel(_mode: RaccoDeckHighRiskMode): string {
  return 'Legacy compatibility';
}

/** @deprecated The global mode indicator was removed. */
export async function getWritePowerModeIndicatorVisible(): Promise<boolean> {
  return false;
}

/** @deprecated The global mode indicator was removed. */
export async function setWritePowerModeIndicatorVisible(_enabled: boolean): Promise<void> {}

export async function getWriteAuditLog(): Promise<WriteAuditEntry[]> {
  try {
    const result = await browser.storage.local.get(WRITE_AUDIT_LOG_KEY as any);
    const entries = (result as any)?.[WRITE_AUDIT_LOG_KEY];
    if (Array.isArray(entries)) {
      return pruneAuditEntries(entries, isWriteAuditEntry, WRITE_AUDIT_LIMIT);
    }
  } catch {
    // Keep write UI usable even when audit storage cannot be read.
  }

  return [];
}

export async function pruneStaleAuditEntries(now = new Date()): Promise<void> {
  try {
    await runAuditStorageMutation({ now: now.toISOString(), type: 'audit.prune' });
  } catch {
    // Audit pruning must never block extension startup or high-risk workflows.
  }
}

export async function clearHighRiskAuditLog(): Promise<void> {
  await runAuditStorageMutation({ type: 'audit.clear-high-risk' });
}

export async function clearWriteAuditLog(): Promise<void> {
  await runAuditStorageMutation({ type: 'audit.clear-write' });
}

export async function getHighRiskAuditLog(): Promise<HighRiskAuditRecord[]> {
  const [storedEntries, writeEntries] = await Promise.all([
    getStoredHighRiskAuditLog(),
    getWriteAuditLog(),
  ]);
  const storedLegacyKeys = new Set(storedEntries.map((entry) => entry.legacyWriteAuditKey).filter(Boolean));
  const migratedWriteEntries = writeEntries
    .map(migrateWriteAuditEntry)
    .filter((entry) => !storedLegacyKeys.has(entry.legacyWriteAuditKey));
  return [...storedEntries, ...migratedWriteEntries]
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    .slice(0, HIGH_RISK_AUDIT_LIMIT);
}

/** @deprecated V1 producer compatibility only. New actions must use beginHighRiskAction/completeHighRiskAction. */
export async function appendHighRiskAuditEntry(entry: HighRiskAuditEntry): Promise<void> {
  if ('schemaVersion' in entry) {
    throw new Error('Versioned high-risk audits must use appendHighRiskAuditEntryV2.');
  }
  const sanitizedEntry: HighRiskAuditEntry = { ...entry };
  delete (sanitizedEntry as HighRiskAuditEntry & { confirmationPhrase?: unknown }).confirmationPhrase;
  await runAuditStorageMutation({ entry: sanitizedEntry, type: 'audit.append-high-risk' });
}

export async function appendHighRiskAuditEntryV2(entry: HighRiskAuditEntryV2): Promise<void> {
  if (!isHighRiskAuditEntryV2(entry)) {
    throw new Error('High-risk audit V2 entry is invalid or incomplete.');
  }
  await runAuditStorageMutation({ entry, type: 'audit.append-high-risk-v2' });
}

export async function recordHighRiskAction(
  input: CreateHighRiskAuditEntryV2Input,
): Promise<HighRiskAuditEntryV2> {
  const entry = createHighRiskAuditEntryV2(input);
  await appendHighRiskAuditEntryV2(entry);
  return entry;
}

export type BeginHighRiskActionInput = Omit<
  CreateHighRiskAuditEntryV2Input,
  'result' | 'status'
> & {
  result?: HighRiskAuditTextValue;
};

export interface CompleteHighRiskActionInput {
  legacyWriteAuditKey?: string;
  result: HighRiskAuditTextValue;
  safeguards?: HighRiskAuditSafeguardsV2;
  status: HighRiskAuditFinalStatusV2;
}

export interface AuthorizeHighRiskDelegationInput {
  legacyWriteAuditKey?: string;
  result?: HighRiskAuditTextValue;
  safeguards?: HighRiskAuditSafeguardsV2;
}

/**
 * Persists a durable intent before a high-risk side effect. If the caller is
 * interrupted before completion, the retained entry explicitly says that the
 * outcome is unknown rather than implying success.
 */
export async function beginHighRiskAction(
  input: BeginHighRiskActionInput,
): Promise<HighRiskAuditEntryV2> {
  return recordHighRiskAction({
    ...input,
    result: input.result ?? 'Intent recorded; execution outcome pending.',
    status: 'intent-recorded',
  });
}

async function transitionHighRiskAction(
  current: HighRiskAuditEntryV2,
  outcome: {
    legacyWriteAuditKey?: string;
    result: HighRiskAuditTextValue;
    safeguards?: HighRiskAuditSafeguardsV2;
    status: HighRiskAuditStatusV2;
  },
): Promise<HighRiskAuditEntryV2> {
  if (!isHighRiskAuditNonterminalStatusV2(current.status) ||
    !isAllowedHighRiskAuditTransitionV2(current.status, outcome.status)) {
    throw new Error(`High-risk audit status ${current.status} cannot transition to ${outcome.status}.`);
  }

  const entry = createHighRiskAuditEntryV2({
    actionId: current.actionId,
    featureId: current.featureId,
    id: current.id,
    legacyWriteAuditKey: outcome.legacyWriteAuditKey ?? current.legacyWriteAuditKey,
    operation: current.operation,
    pageUrl: current.pageUrl,
    result: outcome.result,
    riskLevel: current.riskLevel,
    role: current.role,
    safeguards: outcome.safeguards ?? current.safeguards,
    status: outcome.status,
    target: current.targetLabel,
    targetUrl: current.targetUrl,
    timestamp: current.timestamp,
  });
  await runAuditStorageMutation({
    entry,
    expectedStatus: current.status,
    type: 'audit.transition-high-risk-v2',
  });
  return entry;
}

/**
 * Records that a native/delegated action has been authorized, while leaving its
 * execution outcome explicitly pending until a terminal transition is observed.
 */
export async function authorizeHighRiskDelegation(
  intent: HighRiskAuditEntryV2,
  authorization: AuthorizeHighRiskDelegationInput = {},
): Promise<HighRiskAuditEntryV2> {
  if (intent.status !== 'intent-recorded') {
    throw new Error('Only an intent-recorded high-risk audit can authorize delegation.');
  }
  return transitionHighRiskAction(intent, {
    legacyWriteAuditKey: authorization.legacyWriteAuditKey,
    result: authorization.result ?? 'Delegation authorized; execution outcome pending.',
    safeguards: authorization.safeguards,
    status: 'delegation-authorized',
  });
}

/** Atomically replaces a persisted nonterminal state with its final outcome. */
export async function completeHighRiskAction(
  current: HighRiskAuditEntryV2,
  outcome: CompleteHighRiskActionInput,
): Promise<HighRiskAuditEntryV2> {
  if (!isHighRiskAuditNonterminalStatusV2(current.status)) {
    throw new Error('Only a nonterminal high-risk audit can be completed.');
  }
  if (!isHighRiskAuditFinalStatusV2(outcome.status)) {
    throw new Error('High-risk audit completion requires a terminal status.');
  }
  return transitionHighRiskAction(current, {
    legacyWriteAuditKey: outcome.legacyWriteAuditKey,
    result: outcome.result,
    safeguards: outcome.safeguards,
    status: outcome.status,
  });
}

export async function appendWriteAuditEntry(entry: WriteAuditEntry): Promise<void> {
  await runAuditStorageMutation({ entry, type: 'audit.append-write' });
}

export async function getRecordValueTemplates(): Promise<RecordValueTemplate[]> {
  try {
    const result = await browser.storage.local.get(RECORD_VALUE_TEMPLATES_KEY as any);
    const templates = (result as any)?.[RECORD_VALUE_TEMPLATES_KEY];
    if (Array.isArray(templates)) return templates.filter(isRecordValueTemplate).slice(0, RECORD_VALUE_TEMPLATE_LIMIT);
  } catch {
    // Keep write UI usable even when template storage cannot be read.
  }
  return [];
}

export async function saveRecordValueTemplate(template: RecordValueTemplate): Promise<RecordValueTemplate[]> {
  await runAuditStorageMutation({ template, type: 'record-template.upsert' });
  return getRecordValueTemplates();
}

export function isWriteAuditEntry(value: unknown): value is WriteAuditEntry {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<WriteAuditEntry>;
  return typeof candidate.timestamp === 'string' &&
    (
      candidate.operation === 'bodyField' ||
      candidate.operation === 'sublistField' ||
      candidate.operation === 'recordSublistBatchApply' ||
      candidate.operation === 'recordTemplateApply' ||
      candidate.operation === 'recordDelete' ||
      candidate.operation === 'fileCreate' ||
      candidate.operation === 'fileUpdate' ||
      candidate.operation === 'fileDelete' ||
      candidate.operation === 'fieldHelpSetValue' ||
      candidate.operation === 'fieldHelpSetMandatory' ||
      candidate.operation === 'fieldHelpSetDisabled' ||
      candidate.operation === 'formulaDraftInsert'
    ) &&
    typeof candidate.fieldId === 'string' &&
    (candidate.capabilityPath === undefined || typeof candidate.capabilityPath === 'string') &&
    (candidate.status === 'success' || candidate.status === 'error' || candidate.status === 'blocked');
}

export function getLegacyWriteAuditKey(entry: WriteAuditEntry): string {
  return [
    'write',
    entry.timestamp,
    entry.operation,
    entry.recordType ?? '',
    entry.recordId ?? '',
    entry.sublistId ?? '',
    entry.line ?? '',
    entry.fieldId,
  ].join(':');
}

function migrateWriteAuditEntry(entry: WriteAuditEntry): HighRiskAuditEntry {
  const legacyWriteAuditKey = getLegacyWriteAuditKey(entry);
  return {
    account: entry.account,
    afterPreview: entry.afterPreview,
    beforePreview: entry.beforePreview,
    capabilityPath: entry.capabilityPath,
    environment: entry.environment,
    error: entry.error,
    fieldId: entry.fieldId,
    id: `legacy-${legacyWriteAuditKey}`,
    legacyWriteAuditKey,
    line: entry.line,
    operation: entry.operation,
    recordId: entry.recordId,
    recordType: entry.recordType,
    riskLevel: entry.operation === 'recordDelete' || entry.operation === 'fileDelete' ? 'destructive' : 'write',
    status: entry.status,
    sublistId: entry.sublistId,
    targetLabel: entry.sublistId ? `${entry.sublistId}[${(entry.line ?? 0) + 1}].${entry.fieldId}` : entry.fieldId,
    timestamp: entry.timestamp,
  };
}

async function getStoredHighRiskAuditLog(): Promise<HighRiskAuditRecord[]> {
  try {
    const result = await browser.storage.local.get(HIGH_RISK_AUDIT_LOG_KEY as any);
    const entries = (result as any)?.[HIGH_RISK_AUDIT_LOG_KEY];
    if (Array.isArray(entries)) {
      return pruneAuditEntries(entries, isHighRiskAuditEntry, HIGH_RISK_AUDIT_LIMIT);
    }
  } catch {
    // Keep high-risk UIs usable even when audit storage cannot be read.
  }

  return [];
}

function isFreshAuditTimestamp(timestamp: string, now = new Date()): boolean {
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) &&
    parsed >= now.getTime() - AUDIT_TTL_MS &&
    parsed <= now.getTime() + AUDIT_STORAGE_TIMESTAMP_MAX_FUTURE_MS;
}

export function pruneAuditEntries<T extends { timestamp: string }>(
  entries: readonly unknown[],
  guard: (value: unknown) => value is T,
  limit: number,
  now = new Date(),
): T[] {
  return entries
    .filter(guard)
    .filter((entry) => isFreshAuditTimestamp(entry.timestamp, now))
    .slice(0, limit);
}

export function shouldPersistPrunedAuditEntries(original: readonly unknown[], pruned: readonly unknown[]): boolean {
  if (original.length !== pruned.length) return true;
  try {
    return JSON.stringify(original) !== JSON.stringify(pruned);
  } catch {
    return true;
  }
}

function isRaccoDeckHighRiskMode(value: unknown): value is RaccoDeckHighRiskMode {
  return value === 'off' || value === 'power-user' || value === 'god-user';
}

export function isHighRiskAuditEntry(value: unknown): value is HighRiskAuditRecord {
  if (!value || typeof value !== 'object') return false;
  const schemaVersion = (value as { schemaVersion?: unknown }).schemaVersion;
  if (schemaVersion === 2) return isHighRiskAuditEntryV2(value);
  if (schemaVersion !== undefined) return false;
  const candidate = value as Partial<HighRiskAuditEntry>;
  return typeof candidate.id === 'string' &&
    typeof candidate.timestamp === 'string' &&
    isHighRiskOperationKind(candidate.operation) &&
    (candidate.riskLevel === 'write' ||
      candidate.riskLevel === 'destructive' ||
      candidate.riskLevel === 'debug' ||
      candidate.riskLevel === 'session') &&
    isLegacyHighRiskAuditStatus(candidate.status);
}

export function isRecordValueTemplate(value: unknown): value is RecordValueTemplate {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<RecordValueTemplate>;
  return typeof candidate.id === 'string' &&
    typeof candidate.name === 'string' &&
    typeof candidate.createdAt === 'string' &&
    Array.isArray(candidate.fields) &&
    candidate.fields.every((field) =>
      field &&
      typeof field === 'object' &&
      typeof (field as Partial<RecordValueTemplateField>).fieldId === 'string' &&
      typeof (field as Partial<RecordValueTemplateField>).afterValue === 'string',
    );
}
