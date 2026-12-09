import { describe, expect, it } from 'vitest';
import { BUILD_MATRIX } from '../tools/verify-build-matrix.mjs';
import { verifyBuildIdentities, verifyBuildIdentity } from '../tools/verify-qualified-builds.mjs';

const identities = () => Object.fromEntries(BUILD_MATRIX.map((target) => [target.directory, {
  schemaVersion: 1, browser: target.browser, mode: target.profile, version: '1.0.0', sourceFingerprint: 'source', builtAt: '2026-09-09T12:00:00Z',
}]));
describe('packaging does not rebuild or silently use stale evidence', () => {
  it('requires all four exact build identities', () => { expect(verifyBuildIdentities(identities(), 'source', '1.0.0')).toEqual([]); });
  it('rejects missing, stale and wrong-profile outputs', () => {
    const state = identities();
    delete state['chrome-mv3-internal-staging'];
    state['firefox-mv2'].sourceFingerprint = 'old-source';
    state['chrome-mv3'].mode = 'internal-staging';
    expect(verifyBuildIdentities(state, 'source', '1.0.0')).toHaveLength(3);
    expect(verifyBuildIdentities(identities(), 'source', '2.0.0')).toHaveLength(4);
  });
  it('binds one production output to its exact source, version, browser and profile', () => {
    const target = BUILD_MATRIX[0];
    const identity = identities()[target.directory];
    expect(verifyBuildIdentity(identity, target, 'source', '1.0.0')).toEqual([]);
    expect(verifyBuildIdentity({ ...identity, browser: 'firefox' }, target, 'source', '1.0.0'))
      .toContain(`${target.directory}: wrong browser or host profile.`);
    expect(verifyBuildIdentity({ ...identity, mode: 'internal-staging' }, target, 'source', '1.0.0'))
      .toContain(`${target.directory}: wrong browser or host profile.`);
    expect(verifyBuildIdentity({ ...identity, sourceFingerprint: 'old' }, target, 'source', '1.0.0'))
      .toContain(`${target.directory}: stale source fingerprint.`);
    expect(verifyBuildIdentity({ ...identity, version: '0.9.0' }, target, 'source', '1.0.0'))
      .toContain(`${target.directory}: version mismatch.`);
  });
  it('does not confuse all-off portable and normal builds with identical source fingerprints', () => {
    const target = BUILD_MATRIX[0];
    const normal = identities()[target.directory];
    const portable = { ...normal, featureDefaults: 'off' };
    expect(verifyBuildIdentity(portable, target, 'source', '1.0.0', 'off')).toEqual([]);
    expect(verifyBuildIdentity(normal, target, 'source', '1.0.0', 'off')).toContain('chrome-mv3: feature defaults policy mismatch.');
    expect(verifyBuildIdentity(portable, target, 'source', '1.0.0')).toContain('chrome-mv3: feature defaults policy mismatch.');
    expect(verifyBuildIdentity({ ...normal, featureDefaults: 'unknown' }, target, 'source', '1.0.0')).toHaveLength(1);
    expect(verifyBuildIdentity({ ...normal, featureDefaults: null }, target, 'source', '1.0.0')).toHaveLength(1);
  });
});
