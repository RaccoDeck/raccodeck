import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectNetSuiteDomainProfile,
  getNetSuiteMatchPatterns,
  getNetSuitePathMatchPatterns,
  isNetSuiteHostnameForProfile,
  NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS,
  NETSUITE_PRODUCTION_MATCH_PATTERNS,
  resolveNetSuiteBuildProfile,
} from '../src/core/netsuite/host-profiles';
import {
  matchesNetSuiteMatchPatterns,
  NETSUITE_BUILD_PROFILE,
  NETSUITE_MATCH_PATTERNS,
  resolveRuntimeNetSuiteBuildProfile,
} from '../src/core/netsuite/hosts';

describe('NetSuite host build profiles', () => {
  it('uses the explicit production test profile and requires an explicit internal-staging mode', () => {
    expect(resolveNetSuiteBuildProfile('production')).toBe('production');
    expect(resolveNetSuiteBuildProfile('development')).toBe('production');
    expect(resolveNetSuiteBuildProfile('internal-staging')).toBe('internal-staging');
    expect(() => resolveNetSuiteBuildProfile('staging')).toThrow(/Unsupported WXT mode/);
    expect(() => resolveNetSuiteBuildProfile('test')).toThrow(/Unsupported WXT mode/);
    expect(() => resolveNetSuiteBuildProfile('')).toThrow(/Unsupported WXT mode/);

    expect(NETSUITE_BUILD_PROFILE).toBe('production');
    expect(NETSUITE_MATCH_PATTERNS).toEqual(NETSUITE_PRODUCTION_MATCH_PATTERNS);
  });

  it('fails closed when the runtime build profile is absent or invalid', () => {
    expect(resolveRuntimeNetSuiteBuildProfile('production')).toBe('production');
    expect(resolveRuntimeNetSuiteBuildProfile('internal-staging'))
      .toBe('internal-staging');
    expect(() => resolveRuntimeNetSuiteBuildProfile(undefined))
      .toThrow(/Unsupported NetSuite build profile/);
    expect(() => resolveRuntimeNetSuiteBuildProfile('development'))
      .toThrow(/Unsupported NetSuite build profile/);

    const hostsSource = readFileSync(
      join(process.cwd(), 'src', 'core', 'netsuite', 'hosts.ts'),
      'utf8',
    );
    expect(hostsSource).not.toMatch(
      /typeof\s+__NSP_NETSUITE_BUILD_PROFILE__\s*===\s*['"]undefined['"]/,
    );
  });

  it('keeps production and internal staging minimal, immutable, and disjoint', () => {
    expect(getNetSuiteMatchPatterns('production')).toEqual([
      'https://*.netsuite.com/*',
    ]);
    expect(getNetSuiteMatchPatterns('internal-staging')).toEqual([
      'https://*.netsuite-staging.com/*',
    ]);
    expect(Object.isFrozen(NETSUITE_PRODUCTION_MATCH_PATTERNS)).toBe(true);
    expect(Object.isFrozen(NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS)).toBe(true);
    expect(
      getNetSuiteMatchPatterns('production').filter((pattern) =>
        getNetSuiteMatchPatterns('internal-staging').includes(pattern),
      ),
    ).toEqual([]);
  });

  it('derives feature path patterns from the selected domain profile', () => {
    const production = getNetSuitePathMatchPatterns(
      'production',
      '/app/common/search/search.nl*',
    );
    const internalStaging = getNetSuitePathMatchPatterns(
      'internal-staging',
      '/app/common/search/search.nl*',
    );

    expect(production).toEqual([
      'https://*.netsuite.com/app/common/search/search.nl*',
    ]);
    expect(internalStaging).toEqual([
      'https://*.netsuite-staging.com/app/common/search/search.nl*',
    ]);
    expect(Object.isFrozen(production)).toBe(true);
    expect(Object.isFrozen(internalStaging)).toBe(true);
    expect(() => getNetSuitePathMatchPatterns('production', 'https://example.com/*'))
      .toThrow(/Invalid NetSuite path match pattern/);
  });

  it('classifies the deployment domain independently from account environment names', () => {
    expect(detectNetSuiteDomainProfile('td3050000.app.netsuite.com'))
      .toBe('production');
    expect(detectNetSuiteDomainProfile('1234567-sb2.app.netsuite.com.'))
      .toBe('production');
    expect(detectNetSuiteDomainProfile('1234567.app.netsuite-staging.com'))
      .toBe('internal-staging');
    expect(detectNetSuiteDomainProfile('netsuite.com.evil.example')).toBeUndefined();

    expect(isNetSuiteHostnameForProfile('td3050000.app.netsuite.com', 'production'))
      .toBe(true);
    expect(isNetSuiteHostnameForProfile('td3050000.app.netsuite.com', 'internal-staging'))
      .toBe(false);
    expect(isNetSuiteHostnameForProfile('123.app.netsuite-staging.com', 'internal-staging'))
      .toBe(true);
    expect(isNetSuiteHostnameForProfile('123.app.netsuite-staging.com', 'production'))
      .toBe(false);
  });

  it('does not let the default production runtime accept internal staging URLs', () => {
    expect(matchesNetSuiteMatchPatterns(
      'https://td3050000.app.netsuite.com/app/center/card.nl',
    )).toBe(true);
    expect(matchesNetSuiteMatchPatterns(
      'https://123.app.netsuite-staging.com/app/center/card.nl',
    )).toBe(false);
  });
});
