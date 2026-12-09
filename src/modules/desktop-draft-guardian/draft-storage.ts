export interface DraftRecord {
  key: string;
  fieldId: string;
  value: string;
  timestamp: number;
  url: string;
  recordType?: string;
  recordId?: string;
  identity?: DraftIdentity;
  stale?: boolean;
  /** Internal local-write identity; existing unversioned records are not migrated. */
  revision?: string;
}

export interface DraftIdentity {
  origin: string;
  account: string;
  role: string;
  recordType: string;
  recordId: string;
  fieldId: string;
  instance?: string;
}

const STORAGE_PREFIX = 'nsp_draft_';
const readReceipts = new WeakMap<DraftRecord, string>();
export type DraftDiscardResult = 'removed' | 'revision-changed' | 'failed';

export function computeScopedDraftKey(identity: DraftIdentity): string {
  return `${STORAGE_PREFIX}v2_${encodeURIComponent(JSON.stringify([
    identity.origin, identity.account, identity.role, identity.recordType,
    identity.recordId, identity.fieldId, identity.instance ?? '',
  ]))}`;
}

export function computeDraftKey(url: string, fieldId: string, recordType = 'generic', recordId = 'new'): string {
  try {
    const urlObj = new URL(url);
    const path = urlObj.pathname.toLowerCase().replace(/[^a-z0-9]/g, '_');
    return `${STORAGE_PREFIX}${recordType}_${recordId}_${path}_${fieldId}`;
  } catch {
    return `${STORAGE_PREFIX}${recordType}_${recordId}_generic_${fieldId}`;
  }
}

export function saveDraftToStorage(storage: Storage, draft: DraftRecord): boolean {
  try {
    storage.setItem(draft.key, JSON.stringify({ ...draft, revision: crypto.randomUUID() }));
    return true;
  } catch {
    return false;
  }
}

export function getDraftFromStorage(storage: Storage, key: string, maxAgeMs = 86400000): DraftRecord | null {
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const value = parsed as Record<string, unknown>;
    if (value.key !== key || typeof value.fieldId !== 'string' || typeof value.value !== 'string'
      || typeof value.url !== 'string' || typeof value.timestamp !== 'number'
      || !Number.isFinite(value.timestamp) || value.timestamp < 0) return null;
    if (value.revision !== undefined && (typeof value.revision !== 'string' || !value.revision)) return null;
    if (key.startsWith(`${STORAGE_PREFIX}v2_`)) {
      const candidate = value.identity;
      if (!candidate || typeof candidate !== 'object') return null;
      const identity = candidate as Record<string, unknown>;
      if (['origin', 'account', 'role', 'recordType', 'recordId', 'fieldId'].some((name) => typeof identity[name] !== 'string')
        || (identity.instance !== undefined && (typeof identity.instance !== 'string' || !identity.instance))) return null;
      const typed = identity as unknown as DraftIdentity;
      const url = new URL(value.url);
      const record = getNetSuiteRecordActionContext(url.href);
      if (computeScopedDraftKey(typed) !== key || typed.fieldId !== value.fieldId || typed.origin !== url.origin
        || typed.account !== (getNetSuiteUrlContext(url.href).accountId ?? '')
        || typed.recordType !== (record.recordType ?? '') || typed.recordId !== (record.recordId ?? '')
        || (value.recordType !== undefined && value.recordType !== typed.recordType)
        || (value.recordId !== undefined && value.recordId !== typed.recordId)
        || (!typed.instance && (!typed.account || !typed.role || !typed.recordType || !typed.recordId))) return null;
    }
    // Age is a review signal, never permission to discard user text.
    const draft = { ...value, stale: Date.now() - value.timestamp > maxAgeMs } as DraftRecord;
    readReceipts.set(draft, raw);
    return draft;
  } catch {
    return null;
  }
}

/** Explicitly remove only the exact bytes covered by a validated read receipt. */
export function discardDraftIfCurrent(
  storage: Storage, draft: DraftRecord, validate: () => boolean = () => true,
): DraftDiscardResult {
  try {
    const receipt = readReceipts.get(draft);
    if (receipt === undefined || !validate()) return 'failed';
    const current = storage.getItem(draft.key);
    if (!validate()) return 'failed';
    if (current !== receipt) return 'revision-changed';
    storage.removeItem(draft.key);
    return 'removed';
  } catch { return 'failed'; }
}

export function removeDraftFromStorage(storage: Storage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Ignore error
  }
}

export function purgeDraftsMatchingPrefix(storage: Storage, prefix: string): number {
  let count = 0;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      storage.removeItem(k);
      count++;
    });
  } catch {
    // Ignore error
  }
  return count;
}
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
