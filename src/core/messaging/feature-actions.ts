import { browser } from 'wxt/browser';
import { isNetSuiteHostname, matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { isValidFeatureStorageId } from '../storage/feature-storage-validation';

export const FEATURE_ACTION_MESSAGE = 'nsp:feature-action';
export const FEATURE_ACTION_MESSAGE_VERSION = 2;
export const FEATURE_ACTION_TIMEOUT_MS = 15_000;
export const FEATURE_ACTION_MAX_TIMEOUT_MS = 60_000;

export type FeatureActionSource = 'context-menu' | 'popup' | 'sidepanel';

export interface FeatureActionRequest {
  activateIfDisabled?: boolean;
  expectedUrl: string;
  expiresAt: number;
  featureId: string;
  requestId: string;
  source: FeatureActionSource;
  type: typeof FEATURE_ACTION_MESSAGE;
  version: typeof FEATURE_ACTION_MESSAGE_VERSION;
}

export interface FeatureActionResponse {
  error?: string;
  ok: boolean;
  requestId: string;
}

export interface FeatureActionTarget {
  tabId: number;
  url: string;
}

export interface RunFeatureActionOptions {
  activateIfDisabled?: boolean;
  source?: FeatureActionSource;
  timeoutMs?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasOnlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isAllowedTargetUrl(urlLike: unknown): urlLike is string {
  if (typeof urlLike !== 'string') return false;
  try {
    const url = new URL(urlLike);
    return (
      url.protocol === 'https:' &&
      isNetSuiteHostname(url.hostname) &&
      matchesNetSuiteMatchPatterns(url.href) &&
      !url.username &&
      !url.password &&
      !url.port
    );
  } catch {
    return false;
  }
}

function isRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,96}$/.test(value);
}

function isExpiry(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    Number(value) > 0 &&
    Number(value) <= Date.now() + FEATURE_ACTION_MAX_TIMEOUT_MS
  );
}

function isSource(value: unknown): value is FeatureActionSource {
  return value === 'context-menu' || value === 'popup' || value === 'sidepanel';
}

function createRequestId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  const random = Math.random().toString(36).slice(2, 14);
  return `nsp-${Date.now().toString(36)}-${random}`;
}

export function isFeatureActionRequest(message: unknown): message is FeatureActionRequest {
  if (!isPlainObject(message)) return false;
  if (!hasOnlyKeys(message, [
    'activateIfDisabled',
    'expectedUrl',
    'expiresAt',
    'featureId',
    'requestId',
    'source',
    'type',
    'version',
  ])) return false;

  return (
    message.type === FEATURE_ACTION_MESSAGE &&
    message.version === FEATURE_ACTION_MESSAGE_VERSION &&
    isValidFeatureStorageId(message.featureId) &&
    isRequestId(message.requestId) &&
    isExpiry(message.expiresAt) &&
    isSource(message.source) &&
    isAllowedTargetUrl(message.expectedUrl) &&
    (message.activateIfDisabled === undefined || typeof message.activateIfDisabled === 'boolean')
  );
}

export function isFeatureActionResponse(
  response: unknown,
  requestId?: string,
): response is FeatureActionResponse {
  if (!isPlainObject(response)) return false;
  if (!hasOnlyKeys(response, ['error', 'ok', 'requestId'])) return false;
  if (
    typeof response.ok !== 'boolean' ||
    !isRequestId(response.requestId) ||
    (requestId !== undefined && response.requestId !== requestId)
  ) {
    return false;
  }
  if (response.ok) return response.error === undefined;
  return typeof response.error === 'string' && response.error.length > 0 && response.error.length <= 500;
}

export async function getActiveFeatureActionTarget(): Promise<FeatureActionTarget | undefined> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (tab?.id === undefined || !isAllowedTargetUrl(tab.url)) return undefined;
  return { tabId: tab.id, url: tab.url };
}

export async function runFeatureActionInTarget(
  target: FeatureActionTarget,
  featureId: string,
  options: RunFeatureActionOptions = {},
): Promise<FeatureActionResponse> {
  const requestId = createRequestId();
  if (!Number.isSafeInteger(target.tabId) || target.tabId < 0 || !isAllowedTargetUrl(target.url)) {
    return { ok: false, error: 'The captured NetSuite tab target is invalid.', requestId };
  }
  if (!isValidFeatureStorageId(featureId)) {
    return { ok: false, error: `Invalid feature ID: ${featureId}`, requestId };
  }

  const timeoutMs = Math.max(1_000, Math.min(FEATURE_ACTION_MAX_TIMEOUT_MS, options.timeoutMs ?? FEATURE_ACTION_TIMEOUT_MS));
  const request: FeatureActionRequest = {
    activateIfDisabled: options.activateIfDisabled,
    expectedUrl: target.url,
    expiresAt: Date.now() + timeoutMs,
    featureId,
    requestId,
    source: options.source ?? 'popup',
    type: FEATURE_ACTION_MESSAGE,
    version: FEATURE_ACTION_MESSAGE_VERSION,
  };
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      browser.tabs.sendMessage(target.tabId, request, { frameId: 0 }),
      new Promise<FeatureActionResponse>((resolve) => {
        timeoutId = setTimeout(() => {
          resolve({ ok: false, error: 'Feature launch timed out.', requestId });
        }, timeoutMs);
      }),
    ]);
    if (!isFeatureActionResponse(response, requestId)) {
      return { ok: false, error: 'Feature launch returned an invalid or stale response.', requestId };
    }
    return response;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to reach the captured NetSuite tab.',
      requestId,
    };
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}

export async function runFeatureActionInActiveTab(
  featureId: string,
  options: RunFeatureActionOptions = {},
): Promise<FeatureActionResponse> {
  const target = await getActiveFeatureActionTarget();
  if (!target) {
    const requestId = createRequestId();
    return { ok: false, error: 'No active HTTPS NetSuite tab found.', requestId };
  }
  return runFeatureActionInTarget(target, featureId, options);
}
