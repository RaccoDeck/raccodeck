import { browser } from 'wxt/browser';
import { refreshVisibleDashboardPortlets } from '../netsuite/dashboard-portlet-refresh';
import {
  isNetSuiteHostname,
  matchesNetSuiteMatchPatterns,
} from '../netsuite/hosts';

export const DASHBOARD_REFRESH_MESSAGE = 'nsp:dashboard-refresh-now';
export const DASHBOARD_REFRESH_SOURCE = 'netsuite-powertoys-dashboard-refresh';
export const DASHBOARD_REFRESH_SCHEMA_VERSION = 1;
export const DASHBOARD_REFRESH_TIMEOUT_MS = 5_000;
export const DASHBOARD_REFRESH_MAX_TIMEOUT_MS = 15_000;
export const DASHBOARD_REFRESH_FRAME_SCOPE = 'top-frame';

export interface DashboardRefreshRequest {
  correlationId: string;
  expectedUrl: string;
  expiresAt: number;
  frameScope: typeof DASHBOARD_REFRESH_FRAME_SCOPE;
  schemaVersion: typeof DASHBOARD_REFRESH_SCHEMA_VERSION;
  source: typeof DASHBOARD_REFRESH_SOURCE;
  type: typeof DASHBOARD_REFRESH_MESSAGE;
}

export type DashboardRefreshResponse =
  | {
      correlationId: string;
      frameScope: typeof DASHBOARD_REFRESH_FRAME_SCOPE;
      ok: true;
      refreshed: number;
      schemaVersion: typeof DASHBOARD_REFRESH_SCHEMA_VERSION;
      source: typeof DASHBOARD_REFRESH_SOURCE;
    }
  | {
      correlationId: string;
      error: string;
      frameScope: typeof DASHBOARD_REFRESH_FRAME_SCOPE;
      ok: false;
      schemaVersion: typeof DASHBOARD_REFRESH_SCHEMA_VERSION;
      source: typeof DASHBOARD_REFRESH_SOURCE;
    };

export interface DashboardRefreshTarget {
  tabId: number;
  url: string;
}

export interface DashboardRefreshExecutionContext {
  getCurrentUrl(): string;
  isTopFrame: boolean;
  root?: ParentNode;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const expected = new Set(keys);
  return Object.keys(value).length === expected.size &&
    Object.keys(value).every((key) => expected.has(key));
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(value);
}

function isAllowedDashboardUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 16_384) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      isNetSuiteHostname(url.hostname) &&
      matchesNetSuiteMatchPatterns(url.href) &&
      url.pathname.toLowerCase() === '/app/center/card.nl' &&
      !url.username &&
      !url.password &&
      !url.port;
  } catch {
    return false;
  }
}

function isExpiry(value: unknown, now = Date.now()): value is number {
  return Number.isSafeInteger(value) &&
    Number(value) > now &&
    Number(value) <= now + DASHBOARD_REFRESH_MAX_TIMEOUT_MS;
}

function createCorrelationId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  return `nsp-dashboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function responseBase(request: DashboardRefreshRequest) {
  return {
    correlationId: request.correlationId,
    frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
    schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
    source: DASHBOARD_REFRESH_SOURCE,
  } as const;
}

function failure(
  request: Pick<DashboardRefreshRequest, 'correlationId'>,
  error: string,
): DashboardRefreshResponse {
  return {
    correlationId: request.correlationId,
    error: error.slice(0, 500) || 'Dashboard refresh failed.',
    frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
    ok: false,
    schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
    source: DASHBOARD_REFRESH_SOURCE,
  };
}

export function createDashboardRefreshRequest(
  expectedUrl: string,
  timeoutMs = DASHBOARD_REFRESH_TIMEOUT_MS,
): DashboardRefreshRequest {
  const boundedTimeout = Math.max(
    1_000,
    Math.min(DASHBOARD_REFRESH_MAX_TIMEOUT_MS, timeoutMs),
  );
  const request: DashboardRefreshRequest = {
    correlationId: createCorrelationId(),
    expectedUrl,
    expiresAt: Date.now() + boundedTimeout,
    frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
    schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
    source: DASHBOARD_REFRESH_SOURCE,
    type: DASHBOARD_REFRESH_MESSAGE,
  };
  if (!isDashboardRefreshRequest(request)) {
    throw new Error('Dashboard refresh target is invalid.');
  }
  return request;
}

export function isDashboardRefreshRequest(
  message: unknown,
  now = Date.now(),
): message is DashboardRefreshRequest {
  return isPlainObject(message) &&
    hasExactKeys(message, [
      'correlationId',
      'expectedUrl',
      'expiresAt',
      'frameScope',
      'schemaVersion',
      'source',
      'type',
    ]) &&
    message.type === DASHBOARD_REFRESH_MESSAGE &&
    message.source === DASHBOARD_REFRESH_SOURCE &&
    message.schemaVersion === DASHBOARD_REFRESH_SCHEMA_VERSION &&
    message.frameScope === DASHBOARD_REFRESH_FRAME_SCOPE &&
    isCorrelationId(message.correlationId) &&
    isAllowedDashboardUrl(message.expectedUrl) &&
    isExpiry(message.expiresAt, now);
}

export function isDashboardRefreshResponse(
  response: unknown,
  correlationId: string,
): response is DashboardRefreshResponse {
  if (!isPlainObject(response) ||
    response.source !== DASHBOARD_REFRESH_SOURCE ||
    response.schemaVersion !== DASHBOARD_REFRESH_SCHEMA_VERSION ||
    response.frameScope !== DASHBOARD_REFRESH_FRAME_SCOPE ||
    response.correlationId !== correlationId ||
    typeof response.ok !== 'boolean') {
    return false;
  }

  if (response.ok) {
    return hasExactKeys(response, [
      'correlationId',
      'frameScope',
      'ok',
      'refreshed',
      'schemaVersion',
      'source',
    ]) &&
      Number.isSafeInteger(response.refreshed) &&
      Number(response.refreshed) >= 0;
  }

  return hasExactKeys(response, [
    'correlationId',
    'error',
    'frameScope',
    'ok',
    'schemaVersion',
    'source',
  ]) &&
    typeof response.error === 'string' &&
    response.error.length > 0 &&
    response.error.length <= 500;
}

function isSameUrl(left: string, right: string): boolean {
  try {
    return new URL(left).href === new URL(right).href;
  } catch {
    return false;
  }
}

export function executeDashboardRefreshRequest(
  request: DashboardRefreshRequest,
  context: DashboardRefreshExecutionContext,
): DashboardRefreshResponse {
  if (!context.isTopFrame || request.frameScope !== DASHBOARD_REFRESH_FRAME_SCOPE) {
    return failure(request, 'Dashboard refresh is restricted to the top frame.');
  }
  if (Date.now() >= request.expiresAt) {
    return failure(request, 'Dashboard refresh request expired before execution.');
  }
  if (!isAllowedDashboardUrl(context.getCurrentUrl()) ||
    !isSameUrl(context.getCurrentUrl(), request.expectedUrl)) {
    return failure(request, 'The captured NetSuite dashboard changed before refresh.');
  }

  const refreshed = refreshVisibleDashboardPortlets(context.root ?? document);
  if (Date.now() >= request.expiresAt ||
    !isSameUrl(context.getCurrentUrl(), request.expectedUrl)) {
    return failure(request, 'The dashboard changed or the request expired during refresh.');
  }
  return {
    ...responseBase(request),
    ok: true,
    refreshed,
  };
}

export async function runDashboardRefreshInTarget(
  target: DashboardRefreshTarget,
  timeoutMs = DASHBOARD_REFRESH_TIMEOUT_MS,
): Promise<DashboardRefreshResponse> {
  const fallback = { correlationId: createCorrelationId() };
  if (!Number.isInteger(target.tabId) ||
    target.tabId < 0 ||
    !isAllowedDashboardUrl(target.url)) {
    return failure(fallback, 'The captured NetSuite dashboard target is invalid.');
  }

  const boundedTimeout = Math.max(
    1_000,
    Math.min(DASHBOARD_REFRESH_MAX_TIMEOUT_MS, timeoutMs),
  );
  const request = createDashboardRefreshRequest(target.url, boundedTimeout);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      browser.tabs.sendMessage(target.tabId, request, { frameId: 0 }),
      new Promise<DashboardRefreshResponse>((resolve) => {
        timeoutId = setTimeout(() => {
          resolve(failure(request, 'Dashboard refresh timed out.'));
        }, boundedTimeout);
      }),
    ]);
    if (!isDashboardRefreshResponse(response, request.correlationId)) {
      return failure(request, 'Dashboard refresh returned an invalid or stale response.');
    }
    return response;
  } catch (error) {
    return failure(
      request,
      error instanceof Error ? error.message : 'Unable to reach the captured dashboard tab.',
    );
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
