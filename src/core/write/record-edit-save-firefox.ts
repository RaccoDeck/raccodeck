import { browser } from 'wxt/browser';
import type { RecordEditSaveNativeOperation } from '../page-bridge/record-edit-save-contract';
import { RECORD_EDIT_SAVE_CONTINUATION, isRecordEditSaveContinuationResponse } from '../messaging/record-edit-save-continuation';
import { getRecordEditSaveDocumentGeneration } from './record-edit-save-lifetime';
async function transport(operation: RecordEditSaveNativeOperation,
  phase: 'fallback-engage' | 'fallback-lost' | 'fallback-closed', doc: Document): Promise<boolean> {
  const runtimeId = getRecordEditSaveDocumentGeneration(doc), correlationId = crypto.randomUUID();
  if (!runtimeId) return false;
  const { contentUrl: _contentUrl, ...binding } = operation.binding;
  try {
    const response: unknown = await browser.runtime.sendMessage({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1,
      correlationId, operation: phase, pageUrl: operation.url, auditId: operation.auditId, binding, token: operation.token, runtimeId });
    return isRecordEditSaveContinuationResponse(response) && response.correlationId === correlationId && response.ok && response.claimed === true;
  } catch { return false; }
}
/** Trusted fallback hook, immediately around the real AsyncFunction transport. */
export function engageRecordEditSaveFirefox(operation: RecordEditSaveNativeOperation, doc: Document): Promise<boolean> {
  return transport(operation, 'fallback-engage', doc);
}
export function finishRecordEditSaveFirefox(operation: RecordEditSaveNativeOperation, outcome: 'lost' | 'closed', doc: Document): Promise<boolean> {
  return transport(operation, outcome === 'lost' ? 'fallback-lost' : 'fallback-closed', doc);
}
/** Invoked only after the shared runner validated the actual Firefox result. */
export async function acknowledgeRecordEditSaveFirefox(operation: RecordEditSaveNativeOperation, doc: Document = document): Promise<boolean> {
  const previous = new URL(operation.url), current = new URL(doc.defaultView!.location.href);
  const path = (url: URL) => url.pathname.replace(/\/edit\/?$/, '').replace(/\/$/, '');
  if (previous.origin !== current.origin || path(previous) !== path(current) || previous.hash !== current.hash
    || ['id', 'rectype', 'customtype'].some(key => previous.searchParams.get(key) !== current.searchParams.get(key))) return false;
  const { contentUrl: _contentUrl, ...binding } = operation.binding;
  const correlationId = crypto.randomUUID();
  const response: unknown = await browser.runtime.sendMessage({ type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1,
    correlationId, operation: 'edited', pageUrl: current.href, auditId: operation.auditId, binding, token: operation.token,
    runtimeId: getRecordEditSaveDocumentGeneration(doc) });
  return isRecordEditSaveContinuationResponse(response) && response.correlationId === correlationId && response.ok && response.claimed === true;
}
