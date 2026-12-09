import { normalizeText } from '../utils/text';

const SENSITIVE_URL_PARAMS = [
  '_csrf',
  'csrf',
  'token',
  'password',
  'pwd',
  'pass',
  'auth',
  'h',
  'signature',
  'oauth_token',
  'session',
];

const SENSITIVE_URL_PARAM_PATTERNS = [
  /^_?csrf$/,
  /token/,
  /password|pwd|pass/,
  /^auth$/,
  /^h$/,
  /signature/,
  /session/,
];

function safeParseUrl(urlLike: string): URL {
  try {
    return new URL(urlLike);
  } catch {
    return new URL('https://example.app.netsuite.com/');
  }
}

export function sanitizeNetSuiteUrl(urlLike: string): string {
  const parsed = safeParseUrl(urlLike);
  for (const param of SENSITIVE_URL_PARAMS) parsed.searchParams.delete(param);
  for (const key of Array.from(parsed.searchParams.keys())) {
    const normalized = key.toLowerCase();
    if (SENSITIVE_URL_PARAM_PATTERNS.some((pattern) => pattern.test(normalized))) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.hash = '';
  return parsed.toString();
}

/** Sanitizes URL fragments embedded in prose while preserving adjacent punctuation. */
export function sanitizeUrlsInText(value: string): string {
  return value.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const trailing = candidate.match(/[),.;:!?]+$/)?.[0] ?? '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${sanitizeNetSuiteUrl(url)}${trailing}`;
  });
}

export interface SanitizeVisibleTextOptions {
  limit?: number;
  normalize?: boolean;
}

/** Sanitizes visible prose with explicit normalization and length policies. */
export function sanitizeVisibleText(
  value: string | null | undefined,
  options: SanitizeVisibleTextOptions = {},
): string {
  const text = options.normalize === false ? String(value ?? '') : normalizeText(value);
  const sanitized = sanitizeUrlsInText(text);
  return options.limit === undefined ? sanitized : sanitized.slice(0, options.limit);
}

/** Binds a named feature policy while keeping sanitization behaviour in one core implementation. */
export function createVisibleTextSanitizer(
  options: Readonly<SanitizeVisibleTextOptions> = {},
): (value: string | null | undefined) => string {
  return (value) => sanitizeVisibleText(value, options);
}
