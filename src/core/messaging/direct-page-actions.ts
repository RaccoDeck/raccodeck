import { browser } from 'wxt/browser';
import { isNetSuiteHostname, matchesNetSuiteMatchPatterns } from '../netsuite/hosts';

export const DIRECT_PAGE_ACTION_MESSAGE = 'nsp:direct-page-action';
export const DIRECT_PAGE_ACTION_MESSAGE_VERSION = 1;
export type DirectPageActionKind = 'copy-menu-path' | 'copy-record-id';

export interface DirectPageActionRequest {
  action: DirectPageActionKind;
  expectedUrl: string;
  expiresAt: number;
  requestId: string;
  source: 'context-menu';
  topFrame: true;
  type: typeof DIRECT_PAGE_ACTION_MESSAGE;
  version: typeof DIRECT_PAGE_ACTION_MESSAGE_VERSION;
}

function plain(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
function allowedUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { const url = new URL(value); return url.protocol === 'https:' && isNetSuiteHostname(url.hostname) && matchesNetSuiteMatchPatterns(url.href) && !url.username && !url.password && !url.port; } catch { return false; }
}
export function isDirectPageActionRequest(value: unknown): value is DirectPageActionRequest {
  if (!plain(value) || Object.keys(value).some((key) => !['action', 'expectedUrl', 'expiresAt', 'requestId', 'source', 'topFrame', 'type', 'version'].includes(key))) return false;
  const expiresAt = value.expiresAt;
  return value.type === DIRECT_PAGE_ACTION_MESSAGE && value.version === DIRECT_PAGE_ACTION_MESSAGE_VERSION && (value.action === 'copy-menu-path' || value.action === 'copy-record-id') && allowedUrl(value.expectedUrl) && typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) && expiresAt > Date.now() && expiresAt <= Date.now() + 60_000 && typeof value.requestId === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(value.requestId) && value.source === 'context-menu' && value.topFrame === true;
}
export async function runDirectPageActionInTarget(tabId: number, expectedUrl: string, action: DirectPageActionKind): Promise<boolean> {
  if (!Number.isSafeInteger(tabId) || tabId < 0 || !allowedUrl(expectedUrl)) return false;
  const requestId = globalThis.crypto?.randomUUID?.() ?? `nsp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  const response = await browser.tabs.sendMessage(tabId, { action, expectedUrl, expiresAt: Date.now() + 15_000, requestId, source: 'context-menu', topFrame: true, type: DIRECT_PAGE_ACTION_MESSAGE, version: DIRECT_PAGE_ACTION_MESSAGE_VERSION }, { frameId: 0 });
  return plain(response) && response.ok === true && response.requestId === requestId;
}
