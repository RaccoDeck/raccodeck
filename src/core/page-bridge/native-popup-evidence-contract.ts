/** Appearance evidence only. This contract never authorizes a native operation. */
export const NATIVE_POPUP_EVIDENCE_SOURCE = 'native-registry-data-descriptors' as const;
export const NATIVE_POPUP_DOCUMENT_ATTRIBUTE = 'data-nsp-native-popup-document';
export const NATIVE_POPUP_ATTRIBUTE = 'data-nsp-native-popup-evidence';
export const NATIVE_POPUP_MAX_CANDIDATES = 64;
export const NATIVE_POPUP_MAX_PATH_DEPTH = 128;
export const NATIVE_POPUP_MAX_CHILD_INDEX = 10_000;

export type NativePopupTarget = 'host' | 'classicIframe';
export type NativePopupEvidenceStatus = 'complete' | 'incomplete' | 'unavailable';
interface NativePopupPayloadBase {
  target: NativePopupTarget;
  contentUrl: string;
  documentToken: string;
}
export type NativePopupEvidencePayload = NativePopupPayloadBase & (
  | { phase: 'locate' }
  | { phase: 'confirm'; candidates: Array<{ token: string }> }
);
interface NativePopupResultBase extends NativePopupPayloadBase {
  status: NativePopupEvidenceStatus;
  capturedAt: number;
  source: typeof NATIVE_POPUP_EVIDENCE_SOURCE;
  message?: string;
}
export type NativePopupEvidenceResult = NativePopupResultBase & (
  | { phase: 'locate'; items: Array<{ path: number[] }> }
  | { phase: 'confirm'; items: Array<{ token: string }> }
);

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, required: string[], optional: string[] = []): boolean {
  return required.every(key => Object.prototype.hasOwnProperty.call(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function token(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value);
}
export function isNativePopupContentUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.length || value.length > 4096) return false;
  if (value === 'about:blank') return true;
  try {
    const url = new URL(value);
    return url.href === value && url.protocol === 'https:' && !url.username && !url.password && !url.port
      && /(^|\.)netsuite(?:-staging)?\.com$/i.test(url.hostname);
  } catch { return false; }
}
function base(value: Record<string, unknown>): boolean {
  return (value.target === 'host' || value.target === 'classicIframe')
    && isNativePopupContentUrl(value.contentUrl) && token(value.documentToken);
}
export function isNativePopupEvidencePayload(value: unknown): value is NativePopupEvidencePayload {
  if (!record(value) || !base(value)) return false;
  if (value.phase === 'locate') return keys(value, ['phase', 'target', 'contentUrl', 'documentToken']);
  return value.phase === 'confirm'
    && keys(value, ['phase', 'target', 'contentUrl', 'documentToken', 'candidates'])
    && Array.isArray(value.candidates) && value.candidates.length <= NATIVE_POPUP_MAX_CANDIDATES
    && value.candidates.every(item => record(item) && keys(item, ['token']) && token(item.token))
    && new Set(value.candidates.map(item => item.token)).size === value.candidates.length;
}
export function isNativePopupEvidenceResult(
  value: unknown, payload?: NativePopupEvidencePayload,
): value is NativePopupEvidenceResult {
  if (!record(value) || !base(value)
    || !keys(value, ['status', 'phase', 'target', 'contentUrl', 'documentToken', 'capturedAt', 'source', 'items'], ['message'])
    || typeof value.status !== 'string' || !['complete', 'incomplete', 'unavailable'].includes(value.status)
    || !Number.isSafeInteger(value.capturedAt) || (value.capturedAt as number) < 0
    || value.source !== NATIVE_POPUP_EVIDENCE_SOURCE
    || (value.message !== undefined && (typeof value.message !== 'string' || value.message.length > 256))
    || !Array.isArray(value.items) || value.items.length > NATIVE_POPUP_MAX_CANDIDATES
    || (value.status === 'unavailable' && value.items.length !== 0)) return false;
  if (payload && (value.phase !== payload.phase || value.target !== payload.target
    || value.contentUrl !== payload.contentUrl || value.documentToken !== payload.documentToken)) return false;
  if (value.phase === 'locate') {
    if (!value.items.every(item => record(item) && keys(item, ['path']) && Array.isArray(item.path)
      && item.path.length <= NATIVE_POPUP_MAX_PATH_DEPTH
      && item.path.every(index => Number.isSafeInteger(index) && index >= 0 && index <= NATIVE_POPUP_MAX_CHILD_INDEX))) return false;
    return new Set(value.items.map(item => JSON.stringify(item.path))).size === value.items.length;
  }
  if (value.phase !== 'confirm' || !value.items.every(item => record(item) && keys(item, ['token']) && token(item.token))) return false;
  const tokens = value.items.map(item => item.token);
  return new Set(tokens).size === tokens.length && (!payload || (payload.phase === 'confirm'
    && tokens.every(item => payload.candidates.some(candidate => candidate.token === item))));
}
