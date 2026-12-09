import { isKnownRecordEditRoute } from '../netsuite/record-action-route';
import { isRecordActionIdentity, type RecordActionIdentity } from './record-action-identity';
export interface RecordEditSaveNativeOperation {
  kind: 'recordEditSaveNative'; mode?: 'api'; phase?: 'prepare' | 'execute' | 'release'; step: 'edit' | 'save'; auditId: string; token: string;
  binding: RecordActionIdentity; leaseId: string; controlHash: string; expiresAt: number; url: string;
}
export interface RecordEditSaveNativeResult {
  kind: 'recordEditSaveNative'; step: 'edit' | 'save'; leaseId: string; outcome: 'delegated-unobservable' | 'prepared' | 'released' | 'saved'; phase?: 'prepare' | 'execute' | 'release'; recordId?: string;
}
export function isRecordEditSaveNative(value: { kind?: unknown }): value is RecordEditSaveNativeOperation { return value.kind === 'recordEditSaveNative'; }
export function validateRecordEditSaveNative(value: unknown): value is RecordEditSaveNativeOperation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).sort().join(',') === (v.mode === 'api' ? 'auditId,binding,controlHash,expiresAt,kind,leaseId,mode,phase,step,token,url' : 'auditId,binding,controlHash,expiresAt,kind,leaseId,step,token,url')
    && (v.mode === undefined || (v.mode === 'api' && ['prepare', 'execute', 'release'].includes(String(v.phase)) && v.step === 'save' && isRecordActionIdentity(v.binding) && !isKnownRecordEditRoute(v.binding.contentUrl)))
    && isRecordEditSaveNative(v) && ['edit', 'save'].includes(String(v.step)) && isRecordActionIdentity(v.binding)
    && typeof v.auditId === 'string' && /^[a-z\d._:-]{1,128}$/i.test(v.auditId)
    && typeof v.leaseId === 'string' && /^[a-f\d-]{36}$/i.test(v.leaseId)
    && typeof v.token === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v.token)
    && typeof v.controlHash === 'string' && /^[a-f\d]{64}$/i.test(v.controlHash)
    && typeof v.url === 'string' && v.url.length <= 32768 && Number.isSafeInteger(v.expiresAt);
}
export function validateRecordEditSaveNativeResult(operation: RecordEditSaveNativeOperation, value: Record<string, unknown>): boolean {
  if (operation.mode === 'api') {
    const saved = operation.phase === 'execute';
    return Object.keys(value).sort().join(',') === (saved ? 'kind,leaseId,outcome,phase,recordId,step' : 'kind,leaseId,outcome,phase,step')
      && value.kind === operation.kind && value.step === 'save' && value.leaseId === operation.leaseId && value.phase === operation.phase
      && value.outcome === (saved ? 'saved' : operation.phase === 'prepare' ? 'prepared' : 'released')
      && (!saved || value.recordId === operation.binding.recordId);
  }
  return Object.keys(value).sort().join(',') === 'kind,leaseId,outcome,step' && value.kind === operation.kind
    && value.leaseId === operation.leaseId && value.step === operation.step && value.outcome === 'delegated-unobservable';
}
