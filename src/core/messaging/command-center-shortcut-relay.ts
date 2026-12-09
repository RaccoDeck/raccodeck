import { isNextEmbeddedClassicWrapperUrl } from '../browser/content-script-reinjection';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';

export const COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE =
  'netsuite-powertoys-command-center-shortcut-relay';
export const COMMAND_CENTER_SHORTCUT_RELAY_SOURCE =
  'netsuite-powertoys-classic-iframe';
export const COMMAND_CENTER_SHORTCUT_RELAY_VERSION = 1;
export const COMMAND_CENTER_SHORTCUT_RELAY_TIMEOUT_MS = 5_000;

export interface CommandCenterShortcutRelayRequest {
  childUrl: string;
  correlationId: string;
  expectedTopUrl: string;
  expiresAt: number;
  source: typeof COMMAND_CENTER_SHORTCUT_RELAY_SOURCE;
  type: typeof COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE;
  version: typeof COMMAND_CENTER_SHORTCUT_RELAY_VERSION;
}

export interface CommandCenterShortcutRelayWindowContext {
  currentTopUrl: string;
  eventOrigin: string;
  frameUrl: string;
  sourceMatchesFrame: boolean;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
): boolean {
  const expected = new Set(keys);
  return Object.keys(value).length === expected.size
    && Object.keys(value).every((key) => expected.has(key));
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,96}$/.test(value);
}

function isExpiry(value: unknown, now = Date.now()): value is number {
  return Number.isSafeInteger(value)
    && Number(value) > now
    && Number(value) <= now + COMMAND_CENTER_SHORTCUT_RELAY_TIMEOUT_MS;
}

function createCorrelationId(): string {
  const randomUuid = globalThis.crypto?.randomUUID?.();
  if (randomUuid) return randomUuid;
  return `nsp-shortcut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
}

export function isNextEmbeddedClassicChildUrl(
  childUrlLike: string,
  expectedTopUrlLike: string,
): boolean {
  if (!isNextEmbeddedClassicWrapperUrl(expectedTopUrlLike)) return false;
  try {
    const childUrl = new URL(childUrlLike);
    const expectedTopUrl = new URL(expectedTopUrlLike);
    return childUrl.protocol === 'https:'
      && childUrl.origin === expectedTopUrl.origin
      && matchesNetSuiteMatchPatterns(childUrl.href)
      && /^\/app\//i.test(childUrl.pathname)
      && /\.nl$/i.test(childUrl.pathname)
      && childUrl.searchParams.get('classicIframe')?.toUpperCase() === 'T'
      && childUrl.searchParams.get('noNextRedirect')?.toUpperCase() === 'T'
      && !childUrl.username
      && !childUrl.password
      && !childUrl.port;
  } catch {
    return false;
  }
}

export function createCommandCenterShortcutRelayRequest(
  childUrl: string,
  expectedTopUrl: string,
): CommandCenterShortcutRelayRequest {
  const request: CommandCenterShortcutRelayRequest = {
    childUrl,
    correlationId: createCorrelationId(),
    expectedTopUrl,
    expiresAt: Date.now() + COMMAND_CENTER_SHORTCUT_RELAY_TIMEOUT_MS,
    source: COMMAND_CENTER_SHORTCUT_RELAY_SOURCE,
    type: COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE,
    version: COMMAND_CENTER_SHORTCUT_RELAY_VERSION,
  };
  if (!isCommandCenterShortcutRelayRequest(request)) {
    throw new Error('The focused frame is not a supported Next Classic iframe.');
  }
  return request;
}

export function isCommandCenterShortcutRelayRequest(
  value: unknown,
  now = Date.now(),
): value is CommandCenterShortcutRelayRequest {
  return isPlainObject(value)
    && hasExactKeys(value, [
      'childUrl',
      'correlationId',
      'expectedTopUrl',
      'expiresAt',
      'source',
      'type',
      'version',
    ])
    && value.type === COMMAND_CENTER_SHORTCUT_RELAY_MESSAGE
    && value.source === COMMAND_CENTER_SHORTCUT_RELAY_SOURCE
    && value.version === COMMAND_CENTER_SHORTCUT_RELAY_VERSION
    && isCorrelationId(value.correlationId)
    && isExpiry(value.expiresAt, now)
    && typeof value.childUrl === 'string'
    && typeof value.expectedTopUrl === 'string'
    && isNextEmbeddedClassicChildUrl(value.childUrl, value.expectedTopUrl);
}

export function isCommandCenterShortcutRelayWindowTarget(
  request: CommandCenterShortcutRelayRequest,
  context: CommandCenterShortcutRelayWindowContext,
): boolean {
  if (
    !context.sourceMatchesFrame
    || context.currentTopUrl !== request.expectedTopUrl
    || context.frameUrl !== request.childUrl
  ) return false;
  try {
    const topUrl = new URL(context.currentTopUrl);
    return context.eventOrigin === topUrl.origin
      && isNextEmbeddedClassicChildUrl(context.frameUrl, context.currentTopUrl);
  } catch {
    return false;
  }
}
