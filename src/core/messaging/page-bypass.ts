import { browser } from 'wxt/browser';
import {
  isNetSuiteHostname,
  matchesNetSuiteMatchPatterns,
} from '../netsuite/hosts';

export const TEMPORARY_PAGE_BYPASS_MESSAGE = 'nsp:temporary-page-bypass';
export const TEMPORARY_PAGE_BYPASS_SOURCE = 'netsuite-powertoys-page-bypass';
export const TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION = 1;
export const TEMPORARY_PAGE_BYPASS_TIMEOUT_MS = 5_000;
export const TEMPORARY_PAGE_BYPASS_MAX_TIMEOUT_MS = 15_000;
export const TEMPORARY_PAGE_BYPASS_FRAME_SCOPE = 'top-frame';

export type TemporaryPageBypassOperation = 'pause' | 'resume';

export interface TemporaryPageBypassRequest {
  correlationId: string;
  expectedUrl: string;
  expiresAt: number;
  frameScope: typeof TEMPORARY_PAGE_BYPASS_FRAME_SCOPE;
  operation: TemporaryPageBypassOperation;
  schemaVersion: typeof TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION;
  source: typeof TEMPORARY_PAGE_BYPASS_SOURCE;
  type: typeof TEMPORARY_PAGE_BYPASS_MESSAGE;
}

export type TemporaryPageBypassResponse =
  | {
      correlationId: string;
      disabledCount: number;
      frameScope: typeof TEMPORARY_PAGE_BYPASS_FRAME_SCOPE;
      ok: true;
      operation: TemporaryPageBypassOperation;
      schemaVersion: typeof TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION;
      source: typeof TEMPORARY_PAGE_BYPASS_SOURCE;
    }
  | {
      correlationId: string;
      error: string;
      frameScope: typeof TEMPORARY_PAGE_BYPASS_FRAME_SCOPE;
      ok: false;
      operation: TemporaryPageBypassOperation;
      schemaVersion: typeof TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION;
      source: typeof TEMPORARY_PAGE_BYPASS_SOURCE;
    };

export interface TemporaryPageBypassExecutionContext {
  disable(url: string): Promise<number>;
  getCurrentUrl(): string;
  isTopFrame: boolean;
  resume(url: string): Promise<void>;
  setBypassEnabled(enabled: boolean): void;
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

function isAllowedNetSuiteUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 16_384) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      isNetSuiteHostname(url.hostname) &&
      matchesNetSuiteMatchPatterns(url.href) &&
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
    Number(value) <= now + TEMPORARY_PAGE_BYPASS_MAX_TIMEOUT_MS;
}

function isOperation(value: unknown): value is TemporaryPageBypassOperation {
  return value === 'pause' || value === 'resume';
}

function createCorrelationId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  return `nsp-bypass-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

function responseBase(
  request: Pick<TemporaryPageBypassRequest, 'correlationId' | 'operation'>,
) {
  return {
    correlationId: request.correlationId,
    frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
    operation: request.operation,
    schemaVersion: TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
    source: TEMPORARY_PAGE_BYPASS_SOURCE,
  } as const;
}

function failure(
  request: Pick<TemporaryPageBypassRequest, 'correlationId' | 'operation'>,
  error: string,
): TemporaryPageBypassResponse {
  return {
    ...responseBase(request),
    error: error.slice(0, 500) || 'Temporary page bypass failed.',
    ok: false,
  };
}

export function createTemporaryPageBypassRequest(
  expectedUrl: string,
  operation: TemporaryPageBypassOperation,
  timeoutMs = TEMPORARY_PAGE_BYPASS_TIMEOUT_MS,
): TemporaryPageBypassRequest {
  const boundedTimeout = Math.max(
    1_000,
    Math.min(TEMPORARY_PAGE_BYPASS_MAX_TIMEOUT_MS, timeoutMs),
  );
  const request: TemporaryPageBypassRequest = {
    correlationId: createCorrelationId(),
    expectedUrl,
    expiresAt: Date.now() + boundedTimeout,
    frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
    operation,
    schemaVersion: TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
    source: TEMPORARY_PAGE_BYPASS_SOURCE,
    type: TEMPORARY_PAGE_BYPASS_MESSAGE,
  };
  if (!isTemporaryPageBypassRequest(request)) {
    throw new Error('Temporary page bypass target is invalid.');
  }
  return request;
}

export function isTemporaryPageBypassRequest(
  message: unknown,
  now = Date.now(),
): message is TemporaryPageBypassRequest {
  return isPlainObject(message) &&
    hasExactKeys(message, [
      'correlationId',
      'expectedUrl',
      'expiresAt',
      'frameScope',
      'operation',
      'schemaVersion',
      'source',
      'type',
    ]) &&
    message.type === TEMPORARY_PAGE_BYPASS_MESSAGE &&
    message.source === TEMPORARY_PAGE_BYPASS_SOURCE &&
    message.schemaVersion === TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION &&
    message.frameScope === TEMPORARY_PAGE_BYPASS_FRAME_SCOPE &&
    isCorrelationId(message.correlationId) &&
    isAllowedNetSuiteUrl(message.expectedUrl) &&
    isExpiry(message.expiresAt, now) &&
    isOperation(message.operation);
}

export function isTemporaryPageBypassResponse(
  response: unknown,
  request: Pick<TemporaryPageBypassRequest, 'correlationId' | 'operation'>,
): response is TemporaryPageBypassResponse {
  if (!isPlainObject(response) ||
    response.source !== TEMPORARY_PAGE_BYPASS_SOURCE ||
    response.schemaVersion !== TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION ||
    response.frameScope !== TEMPORARY_PAGE_BYPASS_FRAME_SCOPE ||
    response.correlationId !== request.correlationId ||
    response.operation !== request.operation ||
    typeof response.ok !== 'boolean') {
    return false;
  }

  if (response.ok) {
    return hasExactKeys(response, [
      'correlationId',
      'disabledCount',
      'frameScope',
      'ok',
      'operation',
      'schemaVersion',
      'source',
    ]) &&
      Number.isSafeInteger(response.disabledCount) &&
      Number(response.disabledCount) >= 0;
  }

  return hasExactKeys(response, [
    'correlationId',
    'error',
    'frameScope',
    'ok',
    'operation',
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

export async function executeTemporaryPageBypassRequest(
  request: TemporaryPageBypassRequest,
  context: TemporaryPageBypassExecutionContext,
): Promise<TemporaryPageBypassResponse> {
  if (!context.isTopFrame || request.frameScope !== TEMPORARY_PAGE_BYPASS_FRAME_SCOPE) {
    return failure(request, 'Temporary page bypass is restricted to the top frame.');
  }
  if (Date.now() >= request.expiresAt) {
    return failure(request, 'Temporary page bypass request expired before execution.');
  }
  if (!isSameUrl(context.getCurrentUrl(), request.expectedUrl)) {
    return failure(request, 'The captured NetSuite page changed before the bypass could run.');
  }

  const enabled = request.operation === 'pause';
  context.setBypassEnabled(enabled);
  let disabledCount = 0;
  try {
    if (enabled) {
      disabledCount = await context.disable(request.expectedUrl);
    } else {
      await context.resume(request.expectedUrl);
    }
  } catch (error) {
    if (!enabled) {
      context.setBypassEnabled(true);
      await context.disable(context.getCurrentUrl()).catch(() => undefined);
    }
    return failure(
      request,
      error instanceof Error ? error.message : 'Temporary page bypass failed.',
    );
  }

  if (Date.now() >= request.expiresAt ||
    !isSameUrl(context.getCurrentUrl(), request.expectedUrl)) {
    if (!enabled) {
      context.setBypassEnabled(true);
      await context.disable(context.getCurrentUrl()).catch(() => undefined);
    }
    return failure(
      request,
      'The NetSuite page changed or the request expired during bypass reconciliation.',
    );
  }

  return {
    ...responseBase(request),
    disabledCount,
    ok: true,
  };
}

export async function setTemporaryPageBypassInActiveTab(
  enabled = true,
  timeoutMs = TEMPORARY_PAGE_BYPASS_TIMEOUT_MS,
): Promise<TemporaryPageBypassResponse> {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  const tabId = tab?.id;
  const tabUrl = tab?.url;
  const operation: TemporaryPageBypassOperation = enabled ? 'pause' : 'resume';
  const fallbackRequest = {
    correlationId: createCorrelationId(),
    operation,
  };

  if (typeof tabId !== 'number' ||
    !Number.isInteger(tabId) ||
    tabId < 0 ||
    !isAllowedNetSuiteUrl(tabUrl)) {
    return failure(fallbackRequest, 'No active HTTPS NetSuite tab found.');
  }

  const boundedTimeout = Math.max(
    1_000,
    Math.min(TEMPORARY_PAGE_BYPASS_MAX_TIMEOUT_MS, timeoutMs),
  );
  const request = createTemporaryPageBypassRequest(tabUrl, operation, boundedTimeout);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      browser.tabs.sendMessage(tabId, request, { frameId: 0 }),
      new Promise<TemporaryPageBypassResponse>((resolve) => {
        timeoutId = setTimeout(() => {
          resolve(failure(request, 'Temporary page bypass timed out.'));
        }, boundedTimeout);
      }),
    ]);
    if (!isTemporaryPageBypassResponse(response, request)) {
      return failure(request, 'Temporary page bypass returned an invalid or stale response.');
    }
    return response;
  } catch (error) {
    return failure(
      request,
      error instanceof Error ? error.message : 'Unable to reach the active NetSuite tab.',
    );
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
}
