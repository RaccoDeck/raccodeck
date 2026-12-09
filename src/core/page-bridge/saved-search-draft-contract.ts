/** Narrow draft-only contract. No native Save, submission or generic events. */
import { sha256Hex } from '../security/hash';
export interface SavedSearchRemovalPlan { v: 1; profile: 'related-append-last'; attempt: string; domHash: string; candidateKey: string }
export interface SavedSearchRemovalReceipt {
  v: 1; profile: 'related-append-last'; attempt: string; auditId: string; markerId: string; snapshotHash: string;
  planHash: string; candidateHash: string; initialSdkHash: string; expectedSdkHash: string; terminalSdkHash: string;
  coverageHash: string; segments: { phase: string; records: unknown[] }[]; transcriptHash: string; outcome: 'applied'; count: 1;
}
export function isSavedSearchRemovalPlan(value: unknown): value is SavedSearchRemovalPlan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 5 && Object.keys(v).every(key => ['v', 'profile', 'attempt', 'domHash', 'candidateKey'].includes(key))
    && v.v === 1 && v.profile === 'related-append-last' && typeof v.attempt === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v.attempt)
    && typeof v.domHash === 'string' && /^[a-f0-9]{64}$/.test(v.domHash)
    && typeof v.candidateKey === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v.candidateKey);
}
export function isSavedSearchRemovalReceipt(operation: SavedSearchDraftOperation, value: unknown): value is SavedSearchRemovalReceipt {
  if (operation.kind !== 'savedSearchDraftApply' || !operation.transitionPlan || !value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as SavedSearchRemovalReceipt;
  const keys = ['v', 'profile', 'attempt', 'auditId', 'markerId', 'snapshotHash', 'planHash', 'candidateHash', 'initialSdkHash', 'expectedSdkHash', 'terminalSdkHash', 'coverageHash', 'segments', 'transcriptHash', 'outcome', 'count'];
  const digest = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  const token = (value: unknown) => typeof value === 'string' && /^(?:[IR]\d{1,5}(?:\/\d{1,5}){0,64}|A\d{1,2})$/.test(value);
  return Object.keys(v).length === keys.length && Object.keys(v).every(key => keys.includes(key))
    && v.v === 1 && v.profile === 'related-append-last' && v.attempt === operation.transitionPlan.attempt
    && v.auditId === operation.auditId && v.markerId === operation.cancelMarkerId && v.snapshotHash === operation.expectedHash
    && v.planHash === sha256Hex(JSON.stringify(operation.transitionPlan)) && v.candidateHash === sha256Hex(JSON.stringify(operation.expectedOccurrence))
    && v.coverageHash === operation.transitionPlan.domHash && [v.initialSdkHash, v.expectedSdkHash, v.terminalSdkHash, v.transcriptHash].every(digest)
    && v.expectedSdkHash === v.terminalSdkHash && v.outcome === 'applied' && v.count === 1
    && Array.isArray(v.segments) && v.segments.length === 5
    && v.segments.every((segment, index) => segment && Object.keys(segment).length === 2 && Object.keys(segment).every(key => ['phase', 'records'].includes(key))
      && segment.phase === ['pre', 'delete', 'gap', 'build', 'post'][index] && Array.isArray(segment.records)
      && (index === 1 || index === 3 || segment.records.length === 0)
      && segment.records.every(record => Array.isArray(record) && record.length === 6 && record[0] === 'C' && token(record[1])
        && (record[2] === null || token(record[2])) && (record[3] === null || token(record[3]))
        && [record[4], record[5]].every(nodes => Array.isArray(nodes) && nodes.length <= 500 && nodes.every(token))))
    && v.segments.reduce((count, segment) => count + segment.records.length, 0) <= 2000
    && new TextEncoder().encode(JSON.stringify(v)).length <= 1000000 && v.transcriptHash === sha256Hex(JSON.stringify(v.segments));
}
export type SavedSearchDraftAction = 'select' | 'selectMany' | 'add' | 'remove' | 'removeBelow';
export const SAVED_SEARCH_RECEIVER_DIAGNOSTICS = ['receiver-route', 'receiver-target', 'receiver-native-type', 'receiver-new-draft', 'receiver-native-api', 'receiver-native-state', 'receiver-catalogue', 'receiver-continuity', 'receiver-hash', 'receiver-mutation', 'receiver-unknown'] as const;
export type SavedSearchReceiverDiagnostic = typeof SAVED_SEARCH_RECEIVER_DIAGNOSTICS[number];
/** Bounded value certificate from the confirmed SDK insertion, never a DOM ID. */
export interface SavedSearchOccurrenceReceipt {
  fieldId: string;
  dropdownName: 'rffield' | 'dffield';
  line: number;
  revision: string;
  nativeRow?: { id: string; key: string; revision: string };
}
export function isSavedSearchOccurrenceReceipt(value: unknown): value is SavedSearchOccurrenceReceipt {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  const row = v.nativeRow as Record<string, unknown> | undefined;
  const validRow = !Object.hasOwn(v, 'nativeRow') || Boolean(row && typeof row === 'object' && !Array.isArray(row)
    && Object.keys(row).length === 3 && Object.keys(row).every(key => ['id', 'key', 'revision'].includes(key))
    && row.id === `${v.dropdownName === 'rffield' ? 'returnfields' : 'detailfields'}_row_${Number(v.line) + 1}`
    && typeof row.key === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.key)
    && typeof row.revision === 'string' && /^[a-f0-9]{64}$/.test(row.revision));
  return validRow && Object.keys(v).every(key => ['fieldId', 'dropdownName', 'line', 'revision', 'nativeRow'].includes(key))
    && typeof v.fieldId === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(v.fieldId)
    && (v.dropdownName === 'rffield' || v.dropdownName === 'dffield')
    && Number.isInteger(v.line) && Number(v.line) >= 0 && Number(v.line) < 500
    && typeof v.revision === 'string' && /^[a-f0-9]{64}$/.test(v.revision);
}
export function isSavedSearchReceiverDiagnostic(value: unknown): value is SavedSearchReceiverDiagnostic {
  return typeof value === 'string' && (SAVED_SEARCH_RECEIVER_DIAGNOSTICS as readonly string[]).includes(value);
}
export interface SavedSearchDraftRequest {
  action: SavedSearchDraftAction;
  dropdownName: 'dffield' | 'fffilter' | 'field' | 'filterfilter' | 'rffield' | 'sort1' | 'sort2' | 'sort3';
  inputId: string;
  fieldValues?: string[];
  joinId?: string;
  fieldLabel?: string;
  /** Zero-based Results row. Native controller line numbers are not exposed. */
  line?: number;
  expectedOccurrence?: SavedSearchOccurrenceReceipt;
  transitionPlan?: SavedSearchRemovalPlan;
}
export type SavedSearchDraftOperation = SavedSearchDraftRequest & (
  | { kind: 'savedSearchDraftSnapshot'; url?: string }
  | { kind: 'savedSearchDraftApply'; expectedHash: string; auditId: string; cancelMarkerId: string; url?: string }
);
export type SavedSearchDraftResult =
  | { kind: 'savedSearchDraftSnapshot'; action: SavedSearchDraftAction; hash: string }
  // ok:true in the transport means delivery, NOT an accepted snapshot. A
  // rejection has no hash and must never authorize intent or Apply.
  | { kind: 'savedSearchDraftSnapshot'; action: SavedSearchDraftAction; rejected: true; diagnostic: SavedSearchReceiverDiagnostic }
  | {
      kind: 'savedSearchDraftApply'; action: SavedSearchDraftAction;
      outcome: 'applied' | 'delegated' | 'partial' | 'blocked' | 'unknown';
      affectedCount: number;
      /** Zero-based inserted Results row. */
      line?: number;
      receipt?: SavedSearchOccurrenceReceipt;
      removalReceipt?: SavedSearchRemovalReceipt;
      diagnostic?: SavedSearchReceiverDiagnostic;
    };

const actions = ['select', 'selectMany', 'add', 'remove', 'removeBelow'];
const names = ['dffield', 'fffilter', 'field', 'filterfilter', 'rffield', 'sort1', 'sort2', 'sort3'];
const field = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,256}$/.test(v);
export function validateSavedSearchDraftOperation(v: Record<string, unknown>): boolean {
  const apply = v.kind === 'savedSearchDraftApply';
  if (!apply && v.kind !== 'savedSearchDraftSnapshot') return false;
  const required = ['kind', 'action', 'dropdownName', 'inputId', 'url', ...(apply ? ['expectedHash', 'auditId', 'cancelMarkerId'] : [])];
  const optional = ['fieldValues', 'joinId', 'fieldLabel', 'line', 'expectedOccurrence', 'transitionPlan'];
  if (required.some((k) => !Object.hasOwn(v, k)) || Object.keys(v).some((k) => !required.includes(k) && !optional.includes(k))) return false;
  if (typeof v.action !== 'string' || typeof v.dropdownName !== 'string' || !actions.includes(v.action) || !names.includes(v.dropdownName) || !field(v.inputId)) return false;
  if (apply && (typeof v.expectedHash !== 'string' || !/^[a-f0-9]{64}$/.test(v.expectedHash))) return false;
  if (apply && (typeof v.auditId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v.auditId))) return false;
  if (apply && (typeof v.cancelMarkerId !== 'string' || !/^nsp-draft-[A-Za-z0-9-]{1,100}$/.test(v.cancelMarkerId))) return false;
  if (['add', 'remove', 'removeBelow'].includes(String(v.action)) && !['rffield', 'dffield'].includes(String(v.dropdownName))) return false;
  if (['select', 'selectMany', 'add'].includes(String(v.action))) {
    if (!Array.isArray(v.fieldValues) || v.fieldValues.length < 1 || v.fieldValues.length > (v.action === 'selectMany' ? 100 : 1)
      || !v.fieldValues.every(field) || new Set(v.fieldValues).size !== v.fieldValues.length || v.line !== undefined) return false;
  } else if (v.fieldValues !== undefined) return false;
  if (v.action === 'remove') {
    if (!Number.isInteger(v.line) || Number(v.line) < 0 || Number(v.line) > 499) return false;
  } else if (v.line !== undefined) return false;
  if (Object.hasOwn(v, 'expectedOccurrence') && (v.action !== 'remove' || !isSavedSearchOccurrenceReceipt(v.expectedOccurrence)
    || v.expectedOccurrence.dropdownName !== v.dropdownName || v.expectedOccurrence.line !== v.line)) return false;
  if (Object.hasOwn(v, 'transitionPlan') && (v.action !== 'remove' || v.dropdownName !== 'rffield' || !isSavedSearchRemovalPlan(v.transitionPlan)
    || !isSavedSearchOccurrenceReceipt(v.expectedOccurrence) || v.expectedOccurrence.nativeRow?.key !== v.transitionPlan.candidateKey)) return false;
  if (v.joinId !== undefined || v.fieldLabel !== undefined) {
    if (v.action !== 'add' || v.dropdownName !== 'rffield' || typeof v.joinId !== 'string' || !/^[A-Za-z0-9_]{1,80}$/.test(v.joinId)
      || typeof v.fieldLabel !== 'string' || !v.fieldLabel.trim() || v.fieldLabel.length > 300) return false;
  }
  return true; // The outer transport validates the exact NetSuite host and route.
}

export function validateSavedSearchDraftResult(operation: SavedSearchDraftOperation, v: Record<string, unknown>): boolean {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  if (v.kind !== operation.kind || v.action !== operation.action) return false;
  if (v.kind === 'savedSearchDraftSnapshot') {
    return v.rejected === true
      ? Object.keys(v).length === 4 && Object.keys(v).every((key) => ['kind', 'action', 'rejected', 'diagnostic'].includes(key)) && isSavedSearchReceiverDiagnostic(v.diagnostic)
      : Object.keys(v).length === 3 && Object.keys(v).every((key) => ['kind', 'action', 'hash'].includes(key)) && typeof v.hash === 'string' && /^[a-f0-9]{64}$/.test(v.hash);
  }
  return Object.keys(v).every((k) => ['kind', 'action', 'outcome', 'affectedCount', 'line', 'diagnostic', 'receipt', 'removalReceipt'].includes(k))
    && ['applied', 'delegated', 'partial', 'blocked', 'unknown'].includes(String(v.outcome))
    && Number.isInteger(v.affectedCount) && Number(v.affectedCount) >= 0 && Number(v.affectedCount) <= 500
    && (v.outcome !== 'blocked' || v.affectedCount === 0)
    && (!Object.hasOwn(v, 'removalReceipt') || (operation.action === 'remove' && v.outcome === 'applied' && v.affectedCount === 1 && isSavedSearchRemovalReceipt(operation, v.removalReceipt)))
    && (!operation.transitionPlan || v.outcome !== 'applied' || isSavedSearchRemovalReceipt(operation, v.removalReceipt))
    && (!Object.hasOwn(v, 'diagnostic') || (v.outcome !== 'applied' && isSavedSearchReceiverDiagnostic(v.diagnostic)))
    && (!Object.hasOwn(v, 'receipt') || (operation.action === 'add' && v.outcome === 'applied' && v.affectedCount === 1
      && isSavedSearchOccurrenceReceipt(v.receipt) && v.receipt.line === v.line
      && v.receipt.dropdownName === operation.dropdownName && v.receipt.fieldId === operation.fieldValues?.[0]))
    && (v.line === undefined || (operation.action === 'add' && Number.isInteger(v.line) && Number(v.line) >= 0 && Number(v.line) < 500));
}
