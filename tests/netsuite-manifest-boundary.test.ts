import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NETSUITE_MATCH_PATTERNS } from '../src/core/netsuite/hosts';
import {
  NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS,
  NETSUITE_PRODUCTION_MATCH_PATTERNS,
} from '../src/core/netsuite/host-profiles';

function moduleManifestSources(): Array<{ file: string; source: string }> {
  return readdirSync(join('src', 'modules'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      const file = join('src', 'modules', entry.name, 'module.manifest.ts');
      try {
        return [{ file, source: readFileSync(file, 'utf8') }];
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
        throw error;
      }
    });
}

describe('NetSuite manifest execution boundary', () => {
  it('uses HTTPS-only, minimal, disjoint NetSuite match profiles', () => {
    expect(NETSUITE_MATCH_PATTERNS).toEqual(NETSUITE_PRODUCTION_MATCH_PATTERNS);
    expect(NETSUITE_PRODUCTION_MATCH_PATTERNS).toEqual([
      'https://*.netsuite.com/*',
    ]);
    expect(NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS).toEqual([
      'https://*.netsuite-staging.com/*',
    ]);

    for (const pattern of [
      ...NETSUITE_PRODUCTION_MATCH_PATTERNS,
      ...NETSUITE_INTERNAL_STAGING_MATCH_PATTERNS,
    ]) {
      expect(pattern).toMatch(/^https:\/\/\*\.netsuite(?:-staging)?\.com\//);
    }
  });

  it('forbids module manifests from hardcoding deployment domains', () => {
    const manifests = moduleManifestSources();
    expect(manifests.length).toBeGreaterThan(0);
    for (const { file, source } of manifests) {
      expect(source, file).not.toMatch(/https:\/\/\*\.netsuite(?:-staging)?\.com/i);
      expect(source, file).not.toMatch(/https:\/\/\*\.(?:app|system)\.netsuite(?:-staging)?\.com/i);
    }
  });

  it('forbids HTTP and wildcard-scheme literals in every module manifest', () => {
    const manifests = moduleManifestSources();
    expect(manifests.length).toBeGreaterThan(0);
    for (const { file, source } of manifests) {
      expect(source, file).not.toMatch(/['"`](?:\*|http):\/\//i);
    }
  });
});
