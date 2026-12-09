import { describe, expect, it } from 'vitest';
import metadata from '../src/core/chrome-web-store-metadata.json';
import { SOURCE_CREDIT_PROFILES } from '../src/core/source-credit-profiles';

describe('Chrome Web Store metadata', () => {
  it('covers every inspiration project with a Store listing', () => {
    const listedProfiles = SOURCE_CREDIT_PROFILES.filter((profile) => profile.chromeWebStoreUrl);
    expect(Object.keys(metadata).sort()).toEqual(listedProfiles.map((profile) => profile.id).sort());

    for (const profile of listedProfiles) {
      const entry = metadata[profile.id as keyof typeof metadata];
      expect(entry.status, profile.id).toBe('available');
      expect(entry.storeName, profile.id).toBeTruthy();
      expect(Number.isNaN(Date.parse(entry.checkedAt)), profile.id).toBe(false);
    }
  });

  it('keeps Store URLs unique across credited projects', () => {
    const urls = SOURCE_CREDIT_PROFILES.flatMap((profile) => profile.chromeWebStoreUrl ?? []);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('captures the current public signals for NetSuite Field Finder', () => {
    const fieldFinder = metadata['field-finder'];
    expect(fieldFinder).toMatchObject({
      developerEmail: 'netsuitefieldfilter@gmail.com',
      offeredBy: 'Eric Lackey',
      status: 'available',
      storeName: 'NetSuite Field Finder',
      userCount: 10_000,
      version: '0.35',
    });
    expect(fieldFinder.rating).toBeGreaterThanOrEqual(0);
    expect(fieldFinder.rating).toBeLessThanOrEqual(5);
    expect(fieldFinder.ratingCount).toBeGreaterThan(0);
  });

  it('keeps the current Script Analyzer listing without retaining its obsolete historical match', () => {
    expect(SOURCE_CREDIT_PROFILES.some((profile) => profile.id === 'record-json-viewer')).toBe(false);
    expect(metadata['script-analyzer'].storeName).toBe('NetSuite Script Analyzer');
  });
});
