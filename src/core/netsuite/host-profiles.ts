export type NetSuiteBuildProfile = 'production' | 'internal-staging';

export const NETSUITE_PRODUCTION_MATCH_PATTERNS = Object.freeze([
  'https://*.netsuite.com/*',
] as const);

export const NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS = Object.freeze([
  'https://*.netsuite-staging.com/*',
] as const);

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, '');
}

export function assertNetSuiteBuildProfile(value: unknown): NetSuiteBuildProfile {
  if (value === 'production' || value === 'internal-staging') return value;
  throw new Error(`Unsupported NetSuite build profile "${String(value)}".`);
}

export function resolveNetSuiteBuildProfile(mode: string): NetSuiteBuildProfile {
  if (mode === 'production' || mode === 'development') return 'production';
  if (mode === 'internal-staging') return 'internal-staging';
  throw new Error(`Unsupported WXT mode "${mode}" for the NetSuite host boundary.`);
}

export function getNetSuiteMatchPatterns(
  profile: NetSuiteBuildProfile,
): readonly string[] {
  switch (assertNetSuiteBuildProfile(profile)) {
    case 'production':
      return NETSUITE_PRODUCTION_MATCH_PATTERNS;
    case 'internal-staging':
      return NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS;
  }
}

export function getNetSuitePathMatchPatterns(
  profile: NetSuiteBuildProfile,
  pathPattern: string,
): readonly string[] {
  if (!pathPattern.startsWith('/') || pathPattern.includes('://')) {
    throw new Error(`Invalid NetSuite path match pattern "${pathPattern}".`);
  }

  return Object.freeze(
    getNetSuiteMatchPatterns(profile).map((pattern) =>
      `${pattern.slice(0, -2)}${pathPattern}`,
    ),
  );
}

export function detectNetSuiteDomainProfile(
  hostname: string,
): NetSuiteBuildProfile | undefined {
  const normalizedHost = normalizeHostname(hostname);
  if (
    normalizedHost === 'netsuite.com'
    || normalizedHost.endsWith('.netsuite.com')
  ) {
    return 'production';
  }
  if (
    normalizedHost === 'netsuite-staging.com'
    || normalizedHost.endsWith('.netsuite-staging.com')
  ) {
    return 'internal-staging';
  }
  return undefined;
}

export function isNetSuiteHostnameForProfile(
  hostname: string,
  profile: NetSuiteBuildProfile,
): boolean {
  return detectNetSuiteDomainProfile(hostname) === assertNetSuiteBuildProfile(profile);
}
