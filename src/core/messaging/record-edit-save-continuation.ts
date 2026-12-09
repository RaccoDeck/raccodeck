import type { RecordEditSaveIdentity, RecordEditSaveStatus } from '../write/record-edit-save-continuation';

export const RECORD_EDIT_SAVE_CONTINUATION = 'nsp:record-edit-save-continuation';
export const RECORD_EDIT_SAVE_OWNER = 'save-and-edit-button';
export interface RecordEditSaveContinuationRequest {
  type: typeof RECORD_EDIT_SAVE_CONTINUATION;
  schemaVersion: 1;
  correlationId: string;
  operation: 'prepare' | 'verify' | 'ready' | 'edited' | 'claim' | 'cancel' | 'status' | 'fallback-engage' | 'fallback-lost' | 'fallback-closed';
  pageUrl: string;
  auditId: string;
  binding: RecordEditSaveIdentity;
  token?: string;
  runtimeId?: string;
}
export type RecordEditSaveContinuationResponse = {
  type: typeof RECORD_EDIT_SAVE_CONTINUATION; schemaVersion: 1; correlationId: string;
} & ({ ok: false; error: string } | { ok: true; token?: string; expiresAt?: number; claimed?: boolean; status?: RecordEditSaveStatus });
export interface RecordEditSaveRuntimeRegistration {
  type: typeof RECORD_EDIT_SAVE_CONTINUATION; schemaVersion: 1; correlationId: string;
  operation: 'register'; pageUrl: string; runtimeId: string;
}

const object = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const exact = (v: Record<string, unknown>, required: string[], optional: string[] = []) => required.every(k => Object.hasOwn(v, k))
  && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-z\d._:-]{1,128}$/i.test(v);
const token = (v: unknown): v is string => typeof v === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
export function isRecordEditSaveContinuationEnvelope(v: unknown): boolean {
  return object(v) && v.type === RECORD_EDIT_SAVE_CONTINUATION;
}
export function isRecordEditSaveContinuationRequest(v: unknown): v is RecordEditSaveContinuationRequest {
  if (!object(v) || !exact(v, ['type', 'schemaVersion', 'correlationId', 'operation', 'pageUrl', 'auditId', 'binding'], ['token', 'runtimeId'])
    || v.type !== RECORD_EDIT_SAVE_CONTINUATION || v.schemaVersion !== 1 || !id(v.correlationId) || !id(v.auditId)
    || typeof v.pageUrl !== 'string' || v.pageUrl.length > 32_768 || !['prepare', 'verify', 'ready', 'edited', 'claim', 'cancel', 'status', 'fallback-engage', 'fallback-lost', 'fallback-closed'].includes(String(v.operation))
    || !object(v.binding) || !exact(v.binding, ['accountId', 'roleId', 'recordType', 'recordId'])) return false;
  const b = v.binding;
  return (v.runtimeId === undefined || token(v.runtimeId)) && typeof b.accountId === 'string' && /^[a-z\d_-]{1,80}$/i.test(b.accountId)
    && typeof b.roleId === 'string' && /^[1-9]\d{0,19}$/.test(b.roleId)
    && typeof b.recordType === 'string' && /^[a-z][a-z\d_]{0,99}$/i.test(b.recordType)
    && typeof b.recordId === 'string' && /^[1-9]\d{0,19}$/.test(b.recordId)
    && (v.operation === 'prepare' ? v.token === undefined : token(v.token));
}
export function isRecordEditSaveContinuationResponse(v: unknown): v is RecordEditSaveContinuationResponse {
  if (!object(v) || v.type !== RECORD_EDIT_SAVE_CONTINUATION || v.schemaVersion !== 1 || !id(v.correlationId)) return false;
  if (v.ok === false) return exact(v, ['type', 'schemaVersion', 'correlationId', 'ok', 'error'])
    && typeof v.error === 'string' && v.error.length > 0 && v.error.length <= 500;
  if (v.ok !== true || !exact(v, ['type', 'schemaVersion', 'correlationId', 'ok'], ['token', 'expiresAt', 'claimed', 'status'])) return false;
  if (v.status !== undefined && !['edit-not-engaged', 'awaiting-edit-result', 'edit-acknowledged', 'edit-transport-unobservable', 'recovery-eligible', 'save-claimed', 'save-claimed-transition', 'closed'].includes(String(v.status))) return false;
  return v.token !== undefined ? token(v.token) && Number.isSafeInteger(v.expiresAt) && v.claimed === undefined
    : typeof v.claimed === 'boolean' && v.expiresAt === undefined;
}
export function isRecordEditSaveRuntimeRegistration(v: unknown): v is RecordEditSaveRuntimeRegistration {
  return object(v) && exact(v, ['type', 'schemaVersion', 'correlationId', 'operation', 'pageUrl', 'runtimeId'])
    && v.type === RECORD_EDIT_SAVE_CONTINUATION && v.schemaVersion === 1 && id(v.correlationId)
    && v.operation === 'register' && typeof v.pageUrl === 'string' && v.pageUrl.length <= 32768 && token(v.runtimeId);
}
