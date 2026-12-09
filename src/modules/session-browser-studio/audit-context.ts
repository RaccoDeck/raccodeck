import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';

const SENSITIVE_QUERY_PARAMETER_PATTERNS = [
  /^ns-at$/i,
  /^_?csrf$/i,
  /token/i,
  /password|pwd|pass/i,
  /^auth$/i,
  /^h$/i,
  /signature/i,
  /session/i,
];

export interface SessionHighRiskAuditContext {
  account?: string;
  environment?: string;
  hostname: string;
  pageUrl: string;
  profile?: string;
  role?: string;
}

export function normalizeSessionAuditRole(value: string | undefined): string | undefined {
  const normalized = (value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return normalized || undefined;
}

export function sanitizeSessionAuditUrl(urlLike: string): string {
  const parsed = new URL(urlLike);
  if (parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname)) {
    throw new Error('Session audit context requires a NetSuite HTTPS page.');
  }

  parsed.username = '';
  parsed.password = '';
  for (const key of [...parsed.searchParams.keys()]) {
    if (SENSITIVE_QUERY_PARAMETER_PATTERNS.some((pattern) => pattern.test(key))) {
      parsed.searchParams.delete(key);
    }
  }
  return parsed.href;
}

export function buildSessionHighRiskAuditContext(
  pageUrl: string,
  role?: string,
): SessionHighRiskAuditContext {
  const sanitizedPageUrl = sanitizeSessionAuditUrl(pageUrl);
  const urlContext = getNetSuiteUrlContext(sanitizedPageUrl);
  return {
    account: urlContext.accountId,
    environment: urlContext.environment === 'unknown' ? undefined : urlContext.environment,
    hostname: urlContext.hostname.toLowerCase(),
    pageUrl: sanitizedPageUrl,
    profile: urlContext.domainProfile === 'unknown' ? undefined : urlContext.domainProfile,
    role: normalizeSessionAuditRole(role),
  };
}
