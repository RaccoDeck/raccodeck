import { browser } from 'wxt/browser';
import {
  AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
  AUDIT_STORAGE_MUTATION_SOURCE,
  isAuditStorageMutationRequest,
  type AuditStorageMutation,
  type AuditStorageMutationResponse,
} from '../messaging/audit-storage-mutations';
import { installLocalAuditStorageMutationExecutor } from './audit-storage-client';
import {
  isAllowedHighRiskAuditTransitionV2,
  isHighRiskAuditEntryV2,
  type HighRiskAuditEntryV2,
} from './high-risk-audit';
import {
  HIGH_RISK_AUDIT_LIMIT,
  HIGH_RISK_AUDIT_LOG_STORAGE_KEY,
  RECORD_VALUE_TEMPLATE_LIMIT,
  RECORD_VALUE_TEMPLATES_STORAGE_KEY,
  WRITE_AUDIT_LIMIT,
  WRITE_AUDIT_LOG_STORAGE_KEY,
  isHighRiskAuditEntry,
  isRecordValueTemplate,
  isWriteAuditEntry,
  pruneAuditEntries,
  shouldPersistPrunedAuditEntries,
  type HighRiskAuditRecord,
  type RecordValueTemplate,
  type WriteAuditEntry,
} from './write-power-mode';

interface AuditStorageArea {
  get(keys?: string | string[]): Promise<Record<string, unknown>>;
  set(values: Record<string, unknown>): Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function copyWriteEntries(value: unknown): WriteAuditEntry[] {
  return Array.isArray(value) ? value.filter(isWriteAuditEntry) : [];
}

function copyHighRiskEntries(value: unknown): HighRiskAuditRecord[] {
  return Array.isArray(value) ? value.filter(isHighRiskAuditEntry) : [];
}

function hasSameLegacyWriteAuditKey(
  candidate: HighRiskAuditRecord,
  entry: HighRiskAuditRecord,
): boolean {
  return Boolean(
    entry.legacyWriteAuditKey &&
    candidate.legacyWriteAuditKey === entry.legacyWriteAuditKey,
  );
}

function hasSameV2Identity(
  current: HighRiskAuditEntryV2,
  next: HighRiskAuditEntryV2,
): boolean {
  return current.account === next.account &&
    current.actionId === next.actionId &&
    current.environment === next.environment &&
    current.featureId === next.featureId &&
    current.id === next.id &&
    current.operation === next.operation &&
    current.pageUrl === next.pageUrl &&
    current.profile === next.profile &&
    current.riskLevel === next.riskLevel &&
    current.role === next.role &&
    current.schemaVersion === next.schemaVersion &&
    current.targetLabel === next.targetLabel &&
    current.targetUrl === next.targetUrl &&
    current.timestamp === next.timestamp;
}

function rejectV2IdentityConflicts(
  entries: readonly HighRiskAuditRecord[],
  entry: HighRiskAuditRecord,
): void {
  const conflicting = entries.find((candidate) =>
    isHighRiskAuditEntryV2(candidate) &&
    (candidate.id === entry.id || hasSameLegacyWriteAuditKey(candidate, entry)),
  );
  if (conflicting) {
    throw new Error('A V2 high-risk audit with this identity already exists.');
  }
}

function copyTemplates(value: unknown): RecordValueTemplate[] {
  return Array.isArray(value)
    ? value.filter(isRecordValueTemplate).slice(0, RECORD_VALUE_TEMPLATE_LIMIT)
    : [];
}

export class AuditStorageMutationExecutor {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: AuditStorageArea = browser.storage.local as AuditStorageArea) {}

  execute(mutation: AuditStorageMutation): Promise<void> {
    const result = this.tail.then(
      () => this.executeNow(mutation),
      () => this.executeNow(mutation),
    );
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async readValue(key: string): Promise<unknown> {
    const result = await this.storage.get(key);
    return isRecord(result) ? result[key] : undefined;
  }

  private async executeNow(mutation: AuditStorageMutation): Promise<void> {
    switch (mutation.type) {
      case 'audit.append-write': {
        const stored = await this.readValue(WRITE_AUDIT_LOG_STORAGE_KEY);
        const entries = copyWriteEntries(stored);
        const next = pruneAuditEntries(
          [mutation.entry, ...entries],
          isWriteAuditEntry,
          WRITE_AUDIT_LIMIT,
        );
        await this.storage.set({ [WRITE_AUDIT_LOG_STORAGE_KEY]: next });
        return;
      }
      case 'audit.clear-write':
        await this.storage.set({ [WRITE_AUDIT_LOG_STORAGE_KEY]: [] });
        return;
      case 'audit.append-high-risk': {
        const stored = await this.readValue(HIGH_RISK_AUDIT_LOG_STORAGE_KEY);
        const entries = copyHighRiskEntries(stored);
        rejectV2IdentityConflicts(entries, mutation.entry);
        const next = pruneAuditEntries(
          [
            mutation.entry,
            ...entries.filter((candidate) =>
              candidate.id !== mutation.entry.id &&
              !hasSameLegacyWriteAuditKey(candidate, mutation.entry),
            ),
          ],
          isHighRiskAuditEntry,
          HIGH_RISK_AUDIT_LIMIT,
        );
        await this.storage.set({ [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: next });
        return;
      }
      case 'audit.append-high-risk-v2': {
        const stored = await this.readValue(HIGH_RISK_AUDIT_LOG_STORAGE_KEY);
        const entries = copyHighRiskEntries(stored);
        if (entries.some((candidate) => candidate.id === mutation.entry.id)) {
          throw new Error('A high-risk audit with this V2 id already exists.');
        }
        rejectV2IdentityConflicts(entries, mutation.entry);
        const next = pruneAuditEntries(
          [
            mutation.entry,
            ...entries.filter((candidate) =>
              isHighRiskAuditEntryV2(candidate) ||
              !hasSameLegacyWriteAuditKey(candidate, mutation.entry),
            ),
          ],
          isHighRiskAuditEntry,
          HIGH_RISK_AUDIT_LIMIT,
        );
        await this.storage.set({ [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: next });
        return;
      }
      case 'audit.transition-high-risk-v2': {
        const stored = await this.readValue(HIGH_RISK_AUDIT_LOG_STORAGE_KEY);
        const entries = copyHighRiskEntries(stored);
        const matchingEntries = entries.filter((candidate) => candidate.id === mutation.entry.id);
        if (matchingEntries.length !== 1 || !isHighRiskAuditEntryV2(matchingEntries[0])) {
          throw new Error('The V2 high-risk audit transition target is missing or ambiguous.');
        }

        const current = matchingEntries[0];
        if (current.status !== mutation.expectedStatus) {
          throw new Error(
            `Stale high-risk audit transition: expected ${mutation.expectedStatus}, found ${current.status}.`,
          );
        }
        if (!isAllowedHighRiskAuditTransitionV2(current.status, mutation.entry.status)) {
          throw new Error(`High-risk audit status ${current.status} is immutable or cannot transition as requested.`);
        }
        if (!hasSameV2Identity(current, mutation.entry)) {
          throw new Error('High-risk audit immutable identity cannot change during a transition.');
        }
        if (current.legacyWriteAuditKey &&
          mutation.entry.legacyWriteAuditKey !== current.legacyWriteAuditKey) {
          throw new Error('High-risk audit legacy correlation cannot be changed after it is set.');
        }
        const conflictingV2Key = entries.find((candidate) =>
          candidate.id !== current.id &&
          isHighRiskAuditEntryV2(candidate) &&
          hasSameLegacyWriteAuditKey(candidate, mutation.entry),
        );
        if (conflictingV2Key) {
          throw new Error('A V2 high-risk audit already owns this legacy correlation.');
        }

        const next = pruneAuditEntries(
          [
            mutation.entry,
            ...entries.filter((candidate) =>
              candidate.id !== current.id &&
              (isHighRiskAuditEntryV2(candidate) ||
                !hasSameLegacyWriteAuditKey(candidate, mutation.entry)),
            ),
          ],
          isHighRiskAuditEntry,
          HIGH_RISK_AUDIT_LIMIT,
        );
        await this.storage.set({ [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: next });
        return;
      }
      case 'audit.clear-high-risk':
        await this.storage.set({ [HIGH_RISK_AUDIT_LOG_STORAGE_KEY]: [] });
        return;
      case 'audit.prune': {
        const result = await this.storage.get([
          WRITE_AUDIT_LOG_STORAGE_KEY,
          HIGH_RISK_AUDIT_LOG_STORAGE_KEY,
        ]);
        const stored = isRecord(result) ? result : {};
        const updates: Record<string, unknown> = {};
        const now = new Date(mutation.now);
        const writeEntries = stored[WRITE_AUDIT_LOG_STORAGE_KEY];
        const highRiskEntries = stored[HIGH_RISK_AUDIT_LOG_STORAGE_KEY];

        if (Array.isArray(writeEntries)) {
          const next = pruneAuditEntries(writeEntries, isWriteAuditEntry, WRITE_AUDIT_LIMIT, now);
          if (shouldPersistPrunedAuditEntries(writeEntries, next)) {
            updates[WRITE_AUDIT_LOG_STORAGE_KEY] = next;
          }
        }
        if (Array.isArray(highRiskEntries)) {
          const next = pruneAuditEntries(
            highRiskEntries,
            isHighRiskAuditEntry,
            HIGH_RISK_AUDIT_LIMIT,
            now,
          );
          if (shouldPersistPrunedAuditEntries(highRiskEntries, next)) {
            updates[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] = next;
          }
        }

        if (Object.keys(updates).length > 0) {
          await this.storage.set(updates);
        }
        return;
      }
      case 'record-template.upsert': {
        const stored = await this.readValue(RECORD_VALUE_TEMPLATES_STORAGE_KEY);
        const templates = copyTemplates(stored);
        const next = [
          mutation.template,
          ...templates.filter((candidate) => candidate.id !== mutation.template.id),
        ].slice(0, RECORD_VALUE_TEMPLATE_LIMIT);
        await this.storage.set({ [RECORD_VALUE_TEMPLATES_STORAGE_KEY]: next });
        return;
      }
    }
  }
}

export const auditStorageMutationExecutor = new AuditStorageMutationExecutor();

function responseCorrelationId(message: unknown): string {
  if (message && typeof message === 'object') {
    const correlationId = (message as { correlationId?: unknown }).correlationId;
    if (typeof correlationId === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(correlationId)) {
      return correlationId;
    }
  }
  return 'invalid';
}

function errorResponse(message: unknown, error: string): AuditStorageMutationResponse {
  return {
    correlationId: responseCorrelationId(message),
    error: error.slice(0, 500) || 'Audit storage mutation failed.',
    ok: false,
    schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
    source: AUDIT_STORAGE_MUTATION_SOURCE,
  };
}

export async function runAuditStorageMutationInBackground(
  message: unknown,
  sender: { id?: string },
  executor: AuditStorageMutationExecutor = auditStorageMutationExecutor,
): Promise<AuditStorageMutationResponse> {
  if (!isAuditStorageMutationRequest(message)) {
    return errorResponse(message, 'Invalid audit storage mutation request.');
  }
  if (!sender.id || sender.id !== browser.runtime.id) {
    return errorResponse(message, 'Audit storage mutation sender is not authorized.');
  }

  try {
    await executor.execute(message.mutation);
    return {
      correlationId: message.correlationId,
      ok: true,
      schemaVersion: AUDIT_STORAGE_MUTATION_SCHEMA_VERSION,
      source: AUDIT_STORAGE_MUTATION_SOURCE,
    };
  } catch (error) {
    return errorResponse(
      message,
      error instanceof Error ? error.message : 'Audit storage mutation failed.',
    );
  }
}

export function installAuditStorageBackgroundExecutor(): () => void {
  return installLocalAuditStorageMutationExecutor((mutation) =>
    auditStorageMutationExecutor.execute(mutation),
  );
}
