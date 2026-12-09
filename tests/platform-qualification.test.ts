import { describe, expect, it } from 'vitest';
import {createHash} from 'node:crypto';
import { evaluateQualification, resolveQualification, type CompatibilityEvidenceV1, type QualificationRequirement } from '../src/platform/qualification/evidence';

const requirement: QualificationRequirement = { featureId: 'pilot', browser: 'firefox', pageProfile: 'next-native-record', scenario: 'cleanup', environment: 'netsuite-uat' };
const sourceHash=createHash('sha256').update('synthetic source-A').digest('hex'),bundleHash=createHash('sha256').update('synthetic bundle-A').digest('hex');
const build = { sourceFingerprint: sourceHash, bundleFingerprints: { firefox: bundleHash } };
const proof: CompatibilityEvidenceV1 = { schemaVersion: 1, id: 'proof-A', featureIds: ['pilot'], browser: 'firefox', browserVersion: 'stable-under-test', environment: 'netsuite-uat', pageProfile: 'next-native-record', scenario: 'cleanup', sourceFingerprint: sourceHash, bundleFingerprint: bundleHash, recordedAt: '2026-09-09T00:00:00Z', result: 'passed', artifact: 'sanitized-evidence.json' };

describe('build-bound compatibility evidence', () => {
  it('rejects malformed, empty-identity and unsafe evidence without turning input failure into qualification', () => {
    for (const patch of [{id:''},{featureIds:[]},{artifact:'../private/proof.json'},{sourceFingerprint:''},{recordedAt:new Date(Date.now()+86400000).toISOString()}]) {
      expect(resolveQualification(requirement, {...build,...('sourceFingerprint' in patch?{sourceFingerprint:''}:{})}, [{...proof,...patch}]).status).toBe('unverified');
    }
    for (const item of [null,{}, {schemaVersion:1,featureIds:null}, {...proof,browserVersion:42}, {...proof,result:['passed']}]) {
      const untrusted=JSON.parse(JSON.stringify(item));
      expect(()=>resolveQualification(requirement,build,[untrusted])).not.toThrow();
      expect(resolveQualification(requirement,build,[untrusted]).status).toBe('unverified');
    }
  });
  it('never selects success ahead of a conflicting receipt at the same timestamp', () => {
    const failed={...proof,id:'same-time-failure',result:'failed' as const};
    for(const list of [[proof,failed],[failed,proof]])expect(resolveQualification(requirement,build,list).status).toBe('failed');
  });
  it('accepts only a matching real execution', () => {
    expect(resolveQualification(requirement, build, [proof]).status).toBe('verified');
    for (const patch of [{ browser: 'chrome' }, { sourceFingerprint: 'older-source' }, { bundleFingerprint: 'older-bundle' }, { environment: 'unit-fixture' }, { environment: 'browser-fixture' }, { pageProfile: 'classic-record' }, { featureIds: ['other'] }, { recordedAt: 'invalid' }, { artifact: '' }]) {
      expect(resolveQualification(requirement, build, [{ ...proof, ...patch } as CompatibilityEvidenceV1]).status).toBe('unverified');
    }
  });
  it('never hides a later failure behind an earlier success', () => {
    expect(resolveQualification(requirement, build, [proof, { ...proof, id: 'later', result: 'failed', recordedAt: '2026-09-10T00:00:00Z' }]).status).toBe('failed');
  });
  it('does not infer Firefox from Chrome, nor qualification from an empty matrix', () => {
    expect(evaluateQualification([], build, [proof]).qualified).toBe(false);
    expect(evaluateQualification([requirement, { ...requirement, browser: 'chrome' }], build, [proof]).qualified).toBe(false);
    expect(resolveQualification(requirement, build, []).status).toBe('unverified');
  });
});
