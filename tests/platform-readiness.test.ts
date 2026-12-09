import { describe, expect, it } from 'vitest';
import {createHash} from 'node:crypto';
import { defineModule } from '../src/platform/contracts/module-definition';
import type { ModuleManifest } from '../src/core/feature-contract';
import type { FeatureCreditRelationships, FeatureMaintainerRelationship } from '../src/platform/governance/types';
import { stableModuleReadiness } from '../src/platform/qualification/readiness';
import type { CompatibilityEvidenceV1 } from '../src/platform/qualification/evidence';

const manifest: ModuleManifest = {
  id: 'readiness-fixture', version: '1.0.0', author: 'Fixture', license: 'MIT', nameKey: 'appName',
  descriptionKey: 'appDescription', categoryKey: 'categoryUi', type: 'auto', runtime: 'content',
  defaultEnabled: false, riskLevel: 'read', netSuiteApis: ['dom'], cleanupRequired: true,
  browserSupport: { chromium: true, firefox: true, safari: false },
};
const definition = defineModule({ manifest, status: 'stable', catalogOrder: 1, loaders: { content: async () => ({}) },
  validation: { pageProfiles: ['next-native-record'], scenarios: ['page-operation', 'cleanup', 'coexistence'] } });
const relationship = { displayName: 'Fixture person', attributionStatus: 'verified' as const,
  originFeatureId: manifest.id, source: 'declared-credit' as const, evidence: 'Fixture acceptance record' };
const primary: FeatureMaintainerRelationship = { ...relationship, profileId: 'person-a', scope: 'primary' };
const backup: FeatureMaintainerRelationship = { ...relationship, profileId: 'person-b', scope: 'backup' };
const credits: FeatureCreditRelationships = { featureId: manifest.id, attributionStatus: 'verified',
  implementationAuthors: [{ ...relationship, profileId: 'person-a', contribution: 'original-implementation' }],
  contributors: [], maintainers: [primary, backup], inspirations: [], creditLineage: [], issues: [] };
const hash=(content:string)=>createHash('sha256').update(content).digest('hex');
const build = { sourceFingerprint: hash('synthetic readiness source'), bundleFingerprints: { chrome: hash('synthetic chrome bundle'), firefox: hash('synthetic firefox bundle') } };
const evidence: CompatibilityEvidenceV1[] = (['chrome', 'firefox'] as const).flatMap((browser) =>
  (['page-operation', 'cleanup', 'coexistence'] as const).map((scenario) => ({ schemaVersion: 1, id: `${browser}-${scenario}`,
    browser, browserVersion: 'fixture-version', featureIds: [manifest.id], scenario, environment: 'netsuite-uat',
    pageProfile: 'next-native-record', sourceFingerprint: build.sourceFingerprint, bundleFingerprint: build.bundleFingerprints[browser],
    recordedAt: '2026-09-09T00:00:00Z', result: 'passed', artifact: 'fixture-evidence.json' })));

describe('stable promotion is evidence based', () => {
  it('accepts reviewed roles, documentation and both exact browser proofs', () => {
    expect(stableModuleReadiness(definition, credits, { documented: true, build, evidence })).toEqual([]);
  });
  it('keeps author and maintainer roles distinct and rejects a self-backup', () => {
    const issues = stableModuleReadiness(definition, { ...credits, implementationAuthors: [], maintainers: [primary, { ...backup, profileId: primary.profileId }] }, { documented: true, build, evidence });
    expect(issues).toContain('A reviewed implementation author with evidence is required.');
    expect(issues).toContain('A distinct accepted backup maintainer is required.');
  });
  it('allows a reviewed domain backup without changing authorship', () => {
    expect(stableModuleReadiness(definition, { ...credits, maintainers: [primary] }, { documented: true, build, evidence, domainMaintainers: [backup] })).toEqual([]);
  });
  it('rejects unit substitutes, missing README and stale browser proofs', () => {
    const issues = stableModuleReadiness(definition, credits, { documented: false, build,
      evidence: evidence.map((item) => ({ ...item, environment: 'unit-fixture' })) });
    expect(issues).toHaveLength(7);
    expect(stableModuleReadiness(definition, credits, { documented: true, build: { ...build, sourceFingerprint: 'new-source' }, evidence })).toHaveLength(6);
  });
  it('requires a business page plus page operation, cleanup and coexistence for DOM modules', () => {
    expect(stableModuleReadiness({ ...definition, validation: undefined }, credits, { documented: true })).toContain('Explicit page profiles and validation scenarios are required.');
    expect(stableModuleReadiness({ ...definition, validation: { pageProfiles: ['next-native-record'], scenarios: ['startup'] } }, credits, { documented: true, build, evidence })).toContain('DOM features must qualify page-operation, cleanup, coexistence.');
    const extensionOnlyDefinition = {
      ...definition,
      validation: {
        pageProfiles: ['extension-surfaces'] as const,
        scenarios: ['page-operation', 'cleanup', 'coexistence'] as const,
      },
    };
    const extensionOnlyEvidence: CompatibilityEvidenceV1[] = (['chrome', 'firefox'] as const).flatMap((browser) =>
      extensionOnlyDefinition.validation.scenarios.map((scenario) => ({
        schemaVersion: 1,
        id: `${browser}-extension-surfaces-${scenario}`,
        browser,
        browserVersion: 'fixture-version',
        featureIds: [manifest.id],
        scenario,
        environment: 'browser-fixture',
        pageProfile: 'extension-surfaces',
        sourceFingerprint: build.sourceFingerprint,
        bundleFingerprint: build.bundleFingerprints[browser],
        recordedAt: '2026-09-09T00:00:00Z',
        result: 'passed',
        artifact: 'fixture-evidence.json',
      })));
    expect(stableModuleReadiness(extensionOnlyDefinition, credits, {
      documented: true,
      build,
      evidence: extensionOnlyEvidence,
    })).toEqual(['DOM features must declare at least one NetSuite business page profile.']);
  });
});
