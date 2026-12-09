import {
  assertNetSuiteBuildProfile,
  detectNetSuiteDomainProfile,
  getNetSuiteMatchPatterns,
  getNetSuitePathMatchPatterns,
  isNetSuiteHostnameForProfile,
  type NetSuiteBuildProfile,
} from './host-profiles';

export {
  assertNetSuiteBuildProfile,
  detectNetSuiteDomainProfile,
  getNetSuiteMatchPatterns,
  getNetSuitePathMatchPatterns,
  isNetSuiteHostnameForProfile,
  type NetSuiteBuildProfile,
} from './host-profiles';

export function resolveRuntimeNetSuiteBuildProfile(
  value: unknown,
): NetSuiteBuildProfile {
  return assertNetSuiteBuildProfile(value);
}

export const NETSUITE_BUILD_PROFILE = resolveRuntimeNetSuiteBuildProfile(
  __NSP_NETSUITE_BUILD_PROFILE__,
);
export const NETSUITE_MATCH_PATTERNS = getNetSuiteMatchPatterns(
  NETSUITE_BUILD_PROFILE,
);
export const NETSUITE_ADVANCED_PDF_TEMPLATE_MATCH_PATTERNS =
  getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/custom/advancedprint/pdftemplate.nl*',
  );
export const NETSUITE_SAVED_SEARCH_EDITOR_MATCH_PATTERNS =
  getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/search/search.nl*',
  );
export const NETSUITE_USER_PREFERENCES_MATCH_PATTERNS =
  getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/center/userprefs.nl*',
  );
export const NETSUITE_WORKFLOW_EDITOR_MATCH_PATTERNS =
  getNetSuitePathMatchPatterns(
    NETSUITE_BUILD_PROFILE,
    '/app/common/workflow/setup/workflow.nl*',
  );

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wildcardMatches(pattern: string, value: string): boolean {
  const source = pattern.split('*').map(escapeRegExp).join('.*');
  return new RegExp(`^${source}$`, 'i').test(value);
}

function hostMatchesPattern(patternHost: string, hostname: string): boolean {
  const normalizedPattern = normalizeHostname(patternHost);
  const normalizedHost = normalizeHostname(hostname);

  if (normalizedPattern === '*') return true;

  if (normalizedPattern.startsWith('*.')) {
    const suffix = normalizedPattern.slice(2);
    return normalizedHost === suffix || normalizedHost.endsWith(`.${suffix}`);
  }

  return wildcardMatches(normalizedPattern, normalizedHost);
}

export function isNetSuiteHostname(hostname: string): boolean {
  return isNetSuiteHostnameForProfile(hostname, NETSUITE_BUILD_PROFILE);
}

/** Safely determines whether a URL resolves to a configured NetSuite hostname. */
export function isNetSuitePageUrl(urlLike: string, baseUrl = location.href): boolean {
  try {
    return isNetSuiteHostname(new URL(urlLike, baseUrl).hostname);
  } catch {
    return false;
  }
}

export function resolveSameOriginNetSuiteHttpsUrl(
  urlLike: string | null | undefined,
  baseUrl: string,
): URL | undefined {
  if (!urlLike) return undefined;
  try {
    const base = new URL(baseUrl);
    const target = new URL(urlLike, base);
    if (
      base.protocol !== 'https:' ||
      target.protocol !== 'https:' ||
      !isNetSuiteHostname(base.hostname) ||
      !isNetSuiteHostname(target.hostname) ||
      target.origin !== base.origin ||
      Boolean(base.username) ||
      Boolean(base.password) ||
      Boolean(base.port) ||
      Boolean(target.username) ||
      Boolean(target.password) ||
      Boolean(target.port)
    ) {
      return undefined;
    }
    return target;
  } catch {
    return undefined;
  }
}

export function matchesWebExtensionMatchPattern(pattern: string, urlLike: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  if (typeof pattern?.match !== 'function') {
    console.error('INVALID PATTERN', pattern, typeof pattern);
    return false;
  }
  const match = pattern.match(/^(\*|https?):\/\/([^/]+)(\/.*)$/i);
  if (!match) return false;

  const [, scheme, hostPattern, pathPattern] = match;
  if (scheme !== '*' && parsed.protocol !== `${scheme.toLowerCase()}:`) {
    return false;
  }

  if (!hostMatchesPattern(hostPattern, parsed.hostname)) {
    return false;
  }

  return wildcardMatches(pathPattern, `${parsed.pathname}${parsed.search}${parsed.hash}`);
}

export function matchesNetSuiteMatchPatterns(urlLike: string): boolean {
  return NETSUITE_MATCH_PATTERNS.some((pattern) => matchesWebExtensionMatchPattern(pattern, urlLike));
}
