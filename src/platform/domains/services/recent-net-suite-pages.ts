import type { NetSuiteUrlContext } from '../../../core/netsuite/detector';
import { isNetSuiteHostname } from '../../../core/netsuite/hosts';

export const RECENT_NETSUITE_PAGES_STORAGE_KEY = 'recentNetSuitePages';
export const RECENT_NETSUITE_PAGES_DEFAULT_LIMIT = 30;
export const RECENT_NETSUITE_PAGES_MAX_LIMIT = 100;
export const RECENT_NETSUITE_PAGE_ACCOUNT_ID_MAX_LENGTH = 128;
export const RECENT_NETSUITE_PAGE_HOSTNAME_MAX_LENGTH = 253;
export const RECENT_NETSUITE_PAGE_TITLE_MAX_LENGTH = 500;
export const RECENT_NETSUITE_PAGE_URL_MAX_LENGTH = 8_192;

export interface RecentNetSuitePageEntry {
  accountId?: string;
  environment: NetSuiteUrlContext['environment'];
  hostname: string;
  lastVisited: string;
  pageType: NetSuiteUrlContext['pageType'];
  title: string;
  uiMode: NetSuiteUrlContext['uiMode'];
  url: string;
  visits: number;
}

export interface NormalizeRecentNetSuitePageEntryOptions {
  strict?: boolean;
}

const ENTRY_KEYS = [
  'accountId',
  'environment',
  'hostname',
  'lastVisited',
  'pageType',
  'title',
  'uiMode',
  'url',
  'visits',
] as const;
const REQUIRED_ENTRY_KEYS = ENTRY_KEYS.filter((key) => key !== 'accountId');
const ENVIRONMENTS = new Set<RecentNetSuitePageEntry['environment']>([
  'production',
  'sandbox',
  'release-preview',
  'test-drive',
  'unknown',
]);
const PAGE_TYPES = new Set<RecentNetSuitePageEntry['pageType']>([
  'dataset',
  'home',
  'record',
  'record-catalog',
  'saved-search',
  'script',
  'suiteql',
  'workbook',
  'workflow',
]);
const UI_MODES = new Set<RecentNetSuitePageEntry['uiMode']>([
  'classic',
  'redwood',
  'next',
  'unknown',
]);

function isRecord(
  value: unknown,
  strict: boolean,
): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (!strict) return true;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasStrictEntryShape(value: Record<string, unknown>): boolean {
  const allowedKeys = new Set<string>(ENTRY_KEYS);
  return Object.keys(value).every((key) => allowedKeys.has(key)) &&
    REQUIRED_ENTRY_KEYS.every((key) =>
      Object.prototype.hasOwnProperty.call(value, key),
    );
}

function normalizeRequiredString(
  value: unknown,
  strictMaxLength?: number,
): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (
    !normalized ||
    (strictMaxLength !== undefined && normalized.length > strictMaxLength) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)
  ) {
    return undefined;
  }
  return normalized;
}

function normalizeCanonicalIsoDate(
  value: unknown,
  strict: boolean,
): string | undefined {
  const normalized = normalizeRequiredString(value, strict ? 128 : undefined);
  if (!normalized) return undefined;
  try {
    return new Date(normalized).toISOString() === normalized
      ? normalized
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizeNetSuiteUrl(
  value: unknown,
  expectedHostname: string,
  strict: boolean,
): string | undefined {
  const normalized = normalizeRequiredString(
    value,
    strict ? RECENT_NETSUITE_PAGE_URL_MAX_LENGTH : undefined,
  );
  if (!normalized) return undefined;

  try {
    const parsed = new URL(normalized);
    if (
      parsed.protocol !== 'https:' ||
      Boolean(parsed.username) ||
      Boolean(parsed.password) ||
      Boolean(parsed.port) ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.hostname.toLowerCase() !== expectedHostname.toLowerCase()
    ) {
      return undefined;
    }
    return parsed.href;
  } catch {
    return undefined;
  }
}

/**
 * Compatibility mode preserves valid legacy metadata exactly apart from the
 * historical whitespace trim. Strict mode additionally enforces IPC shape and
 * size bounds for new writes.
 */
export function normalizeRecentNetSuitePageEntry(
  value: unknown,
  options: NormalizeRecentNetSuitePageEntryOptions = {},
): RecentNetSuitePageEntry | undefined {
  const strict = options.strict === true;
  if (!isRecord(value, strict) || (strict && !hasStrictEntryShape(value))) {
    return undefined;
  }

  const accountId = value.accountId === undefined
    ? undefined
    : normalizeRequiredString(
        value.accountId,
        strict ? RECENT_NETSUITE_PAGE_ACCOUNT_ID_MAX_LENGTH : undefined,
      );
  const hostname = normalizeRequiredString(
    value.hostname,
    strict ? RECENT_NETSUITE_PAGE_HOSTNAME_MAX_LENGTH : undefined,
  )?.toLowerCase();
  const lastVisited = normalizeCanonicalIsoDate(value.lastVisited, strict);
  const title = normalizeRequiredString(
    value.title,
    strict ? RECENT_NETSUITE_PAGE_TITLE_MAX_LENGTH : undefined,
  );
  const url = hostname
    ? normalizeNetSuiteUrl(value.url, hostname, strict)
    : undefined;
  const visits = typeof value.visits === 'number'
    ? Math.trunc(value.visits)
    : Number.NaN;

  if (
    (value.accountId !== undefined && !accountId) ||
    !hostname ||
    !lastVisited ||
    !title ||
    !url ||
    !ENVIRONMENTS.has(value.environment as RecentNetSuitePageEntry['environment']) ||
    !PAGE_TYPES.has(value.pageType as RecentNetSuitePageEntry['pageType']) ||
    !UI_MODES.has(value.uiMode as RecentNetSuitePageEntry['uiMode']) ||
    !Number.isSafeInteger(visits) ||
    visits < 1
  ) {
    return undefined;
  }

  return {
    accountId,
    environment: value.environment as RecentNetSuitePageEntry['environment'],
    hostname,
    lastVisited,
    pageType: value.pageType as RecentNetSuitePageEntry['pageType'],
    title,
    uiMode: value.uiMode as RecentNetSuitePageEntry['uiMode'],
    url,
    visits,
  };
}

export function normalizeStoredRecentNetSuitePages(
  value: unknown,
  limit = RECENT_NETSUITE_PAGES_MAX_LIMIT,
): RecentNetSuitePageEntry[] {
  if (!Array.isArray(value)) return [];

  const boundedLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(RECENT_NETSUITE_PAGES_MAX_LIMIT, Math.trunc(limit)))
    : RECENT_NETSUITE_PAGES_MAX_LIMIT;
  const byUrl = new Map<string, RecentNetSuitePageEntry>();
  for (const candidate of value) {
    const entry = normalizeRecentNetSuitePageEntry(candidate);
    if (entry) byUrl.set(entry.url, entry);
  }

  return [...byUrl.values()]
    .sort((a, b) => b.lastVisited.localeCompare(a.lastVisited))
    .slice(0, boundedLimit);
}

/**
 * Historical merge API: the latest visit replaces page metadata and increments
 * the existing counter exactly once.
 */
export function normalizeRecentNetSuitePages(
  existing: readonly RecentNetSuitePageEntry[],
  nextEntry: RecentNetSuitePageEntry,
  limit = RECENT_NETSUITE_PAGES_DEFAULT_LIMIT,
): RecentNetSuitePageEntry[] {
  const boundedLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(RECENT_NETSUITE_PAGES_MAX_LIMIT, Math.trunc(limit)))
    : RECENT_NETSUITE_PAGES_DEFAULT_LIMIT;
  const current = normalizeStoredRecentNetSuitePages(
    existing,
    RECENT_NETSUITE_PAGES_MAX_LIMIT,
  );
  const normalizedNext = normalizeRecentNetSuitePageEntry(nextEntry);
  if (!normalizedNext) return current.slice(0, boundedLimit);

  const byUrl = new Map(current.map((entry) => [entry.url, entry]));
  const previous = byUrl.get(normalizedNext.url);
  byUrl.set(normalizedNext.url, {
    ...normalizedNext,
    visits: previous ? previous.visits + 1 : normalizedNext.visits,
  });

  return [...byUrl.values()]
    .sort((a, b) => b.lastVisited.localeCompare(a.lastVisited))
    .slice(0, boundedLimit);
}

