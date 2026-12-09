import { isNetSuiteHostname } from '../netsuite/hosts';

// Compatibility wire IDs are independent of the public RaccoDeck name. Keep
// the existing exact source/schema checks for old tabs and new backgrounds.
export const SESSION_BROWSER_ACTION_MESSAGE = 'nsp:session-browser-action';
export const SESSION_BROWSER_ACTION_RESPONSE = 'nsp:session-browser-action-response';
export const SESSION_BROWSER_ACTION_SOURCE = 'netsuite-powertoys-session-studio';
export const SESSION_BROWSER_ACTION_SCHEMA_VERSION = 3;
export const SESSION_BROWSER_ACTION_TIMEOUT_MS = 15_000;
export const SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE = 'nsp:session-browser-source-challenge';
export const SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE = 'nsp:session-browser-source-challenge-response';
export const SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION = 1;

export type SessionBrowserActionKind = 'recover-login-redirects' | 'refresh-dashboard-tabs';

export interface SessionBrowserActionRequest {
  correlationId: string;
  documentNonce: string;
  hostname: string;
  kind: SessionBrowserActionKind;
  pageUrl: string;
  role?: string;
  schemaVersion: typeof SESSION_BROWSER_ACTION_SCHEMA_VERSION;
  source: typeof SESSION_BROWSER_ACTION_SOURCE;
  type: typeof SESSION_BROWSER_ACTION_MESSAGE;
}

export interface SessionBrowserSourceChallengeRequest {
  correlationId: string;
  documentNonce: string;
  expectedPageUrl: string;
  expectedRole?: string;
  schemaVersion: typeof SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION;
  source: typeof SESSION_BROWSER_ACTION_SOURCE;
  type: typeof SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE;
}

export interface SessionBrowserSourceChallengeResponse {
  correlationId: string;
  documentNonce: string;
  ok: boolean;
  pageUrl: string;
  role?: string;
  schemaVersion: typeof SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION;
  source: typeof SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE;
}

let documentNonce: string | undefined;

export function getSessionBrowserDocumentNonce(): string {
  if (documentNonce) return documentNonce;
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  documentNonce = `nsp_document_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
  return documentNonce;
}

function isDocumentNonce(value: unknown): value is string {
  return typeof value === 'string' && /^nsp_document_[a-f0-9]{64}$/.test(value);
}

export interface SessionBrowserActionResponse {
  correlationId: string;
  error?: string;
  ok: boolean;
  resultPreview?: string;
  source: typeof SESSION_BROWSER_ACTION_RESPONSE;
}

export function isSessionBrowserActionRequest(message: unknown): message is SessionBrowserActionRequest {
  if (!message || typeof message !== 'object') return false;
  const candidate = message as Partial<SessionBrowserActionRequest>;
  const keys = Object.keys(candidate);
  const requiredKeys = ['correlationId', 'documentNonce', 'hostname', 'kind', 'pageUrl', 'schemaVersion', 'source', 'type'];
  const allowedKeys = new Set([...requiredKeys, 'role']);
  if (
    requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(candidate, key)) ||
    keys.some((key) => !allowedKeys.has(key))
  ) return false;

  let pageUrl: URL;
  try {
    pageUrl = new URL(typeof candidate.pageUrl === 'string' ? candidate.pageUrl : '');
  } catch {
    return false;
  }

  return (
    candidate.type === SESSION_BROWSER_ACTION_MESSAGE &&
    candidate.source === SESSION_BROWSER_ACTION_SOURCE &&
    candidate.schemaVersion === SESSION_BROWSER_ACTION_SCHEMA_VERSION &&
    (candidate.kind === 'recover-login-redirects' || candidate.kind === 'refresh-dashboard-tabs') &&
    typeof candidate.hostname === 'string' &&
    isNetSuiteHostname(candidate.hostname) &&
    typeof candidate.correlationId === 'string' &&
    /^nsp_session_[a-z0-9_-]{8,96}$/i.test(candidate.correlationId) &&
    isDocumentNonce(candidate.documentNonce) &&
    (
      candidate.role === undefined ||
      (typeof candidate.role === 'string' &&
        candidate.role.length <= 120 &&
        !/[\u0000-\u001f\u007f]/.test(candidate.role))
    ) &&
    pageUrl.protocol === 'https:' &&
    pageUrl.username === '' &&
    pageUrl.password === '' &&
    pageUrl.port === '' &&
    isNetSuiteHostname(pageUrl.hostname) &&
    pageUrl.hostname.toLowerCase() === candidate.hostname.trim().toLowerCase()
  );
}

export function isSessionBrowserSourceChallengeRequest(
  message: unknown,
): message is SessionBrowserSourceChallengeRequest {
  if (!message || typeof message !== 'object') return false;
  const candidate = message as Partial<SessionBrowserSourceChallengeRequest>;
  const requiredKeys = [
    'correlationId',
    'documentNonce',
    'expectedPageUrl',
    'schemaVersion',
    'source',
    'type',
  ];
  const allowedKeys = new Set([...requiredKeys, 'expectedRole']);
  if (
    requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(candidate, key)) ||
    Object.keys(candidate).some((key) => !allowedKeys.has(key))
  ) return false;
  let pageUrl: URL;
  try {
    pageUrl = new URL(typeof candidate.expectedPageUrl === 'string' ? candidate.expectedPageUrl : '');
  } catch {
    return false;
  }
  return candidate.type === SESSION_BROWSER_SOURCE_CHALLENGE_MESSAGE &&
    candidate.source === SESSION_BROWSER_ACTION_SOURCE &&
    candidate.schemaVersion === SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION &&
    typeof candidate.correlationId === 'string' &&
    /^nsp_session_[a-z0-9_-]{8,96}$/i.test(candidate.correlationId) &&
    isDocumentNonce(candidate.documentNonce) &&
    (candidate.expectedRole === undefined || (
      typeof candidate.expectedRole === 'string' &&
      candidate.expectedRole.length <= 120 &&
      !/[\u0000-\u001f\u007f]/.test(candidate.expectedRole)
    )) &&
    pageUrl.protocol === 'https:' &&
    pageUrl.username === '' &&
    pageUrl.password === '' &&
    pageUrl.port === '' &&
    isNetSuiteHostname(pageUrl.hostname);
}

export function isSessionBrowserSourceChallengeResponse(
  message: unknown,
): message is SessionBrowserSourceChallengeResponse {
  if (!message || typeof message !== 'object') return false;
  const candidate = message as Partial<SessionBrowserSourceChallengeResponse>;
  const requiredKeys = [
    'correlationId',
    'documentNonce',
    'ok',
    'pageUrl',
    'schemaVersion',
    'source',
  ];
  const allowedKeys = new Set([...requiredKeys, 'role']);
  if (
    requiredKeys.some((key) => !Object.prototype.hasOwnProperty.call(candidate, key)) ||
    Object.keys(candidate).some((key) => !allowedKeys.has(key))
  ) return false;
  return candidate.source === SESSION_BROWSER_SOURCE_CHALLENGE_RESPONSE &&
    candidate.schemaVersion === SESSION_BROWSER_SOURCE_CHALLENGE_SCHEMA_VERSION &&
    typeof candidate.correlationId === 'string' &&
    isDocumentNonce(candidate.documentNonce) &&
    typeof candidate.ok === 'boolean' &&
    typeof candidate.pageUrl === 'string' &&
    (candidate.role === undefined || typeof candidate.role === 'string');
}
