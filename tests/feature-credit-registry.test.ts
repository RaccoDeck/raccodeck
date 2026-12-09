import { describe, expect, it } from 'vitest';
import type { ModuleManifest } from '../src/core/feature-contract';
import { SOURCE_CREDIT_PROFILES } from '../src/core/source-credit-profiles';
import { FEATURE_TOGGLE_OWNER_MIGRATIONS } from '../src/core/storage/feature-toggles';
import { moduleCatalog } from '../src/composition/module-catalog';
import {
  createFeatureCreditRegistry,
  GOVERNANCE_PROFILE_IDS,
  moduleCatalogToGovernanceInputs,
  resolveFeatureCreditLineage,
  resolveFeatureCredits,
  type GovernanceProfile,
} from '../src/platform/governance';

const TEST_PROFILES: readonly GovernanceProfile[] = [
  {
    id: 'alice-author',
    displayName: 'Alice Author',
    kind: 'person',
    verification: 'verified',
    github: 'alice-author',
  },
  {
    id: 'platform-team',
    displayName: 'Platform team',
    kind: 'team',
    verification: 'verified',
    github: 'example/platform-team',
  },
];

const TEST_SOURCE_PROFILES = [
  {
    id: 'alice-tool',
    name: 'Alice Tool',
    creatorName: 'Alice Author',
    sourceType: 'chrome-extension' as const,
    verification: 'verified' as const,
  },
];

function manifest(
  id: string,
  author = 'Alice Author',
): Pick<ModuleManifest, 'id' | 'author' | 'contributors' | 'inspirations'> {
  return { id, author, contributors: [], inspirations: [] };
}

describe('feature credit registry', () => {
  it('deduplicates historical and current maintainer ids in the same declared scope', () => {
    const registry = createFeatureCreditRegistry({
      features: [{
        manifest: manifest('renamed-project'),
        credits: {
          implementationAuthors: [],
          maintainers: [
            { profileId: 'netsuite-powertoys-maintainers', scope: 'team' },
            { profileId: 'raccodeck-maintainers', scope: 'team' },
            { profileId: 'unresolved-maintainer', scope: 'backup' },
          ],
        },
      }],
    });
    const credits = registry.resolve('renamed-project');

    expect(credits.maintainers).toHaveLength(2);
    expect(credits.maintainers[0]).toMatchObject({
      profileId: 'raccodeck-maintainers',
      profile: { id: 'raccodeck-maintainers' },
      displayName: 'RaccoDeck maintainers',
      scope: 'team',
      attributionStatus: 'incomplete',
    });
    expect(credits.maintainers[1]).toMatchObject({
      profileId: 'unresolved-maintainer',
      displayName: 'unresolved-maintainer',
      scope: 'backup',
      attributionStatus: 'incomplete',
    });
  });

  it('keeps implementation, contribution, maintenance, and inspiration as separate relationships', () => {
    const registry = createFeatureCreditRegistry({
      features: [{
        manifest: manifest('feature'),
        credits: {
          implementationAuthors: [{ profileId: 'alice-author' }],
          contributors: [{ profileId: 'alice-author', contribution: 'tests' }],
          maintainers: [{ profileId: 'platform-team', scope: 'primary' }],
          inspirations: [{ sourceId: 'alice-tool' }],
        },
      }],
      profiles: TEST_PROFILES,
      sourceProfiles: TEST_SOURCE_PROFILES,
    });
    const credits = resolveFeatureCredits(registry, 'feature');

    expect(credits.attributionStatus).toBe('verified');
    expect(credits.implementationAuthors).toMatchObject([
      { profileId: 'alice-author', contribution: 'original-implementation' },
    ]);
    expect(credits.contributors).toMatchObject([
      { profileId: 'alice-author', contribution: 'tests' },
    ]);
    expect(credits.maintainers).toMatchObject([
      { profileId: 'platform-team', scope: 'primary' },
    ]);
    expect(credits.inspirations).toMatchObject([
      { sourceId: 'alice-tool', creatorName: 'Alice Author' },
    ]);
  });

  it('preserves absorbed implementation credits and inspirations without inheriting stale maintainers', () => {
    const registry = createFeatureCreditRegistry({
      features: [
        {
          manifest: manifest('legacy-feature'),
          credits: {
            implementationAuthors: [{ profileId: 'alice-author' }],
            contributors: [{ profileId: 'alice-author', contribution: 'code' }],
            maintainers: [{ profileId: 'alice-author' }],
            inspirations: [{ sourceId: 'alice-tool' }],
          },
        },
        {
          manifest: manifest('canonical-feature'),
          credits: {
            implementationAuthors: [{ profileId: 'alice-author', contribution: 'major-rewrite' }],
            maintainers: [{ profileId: 'platform-team' }],
          },
        },
      ],
      ownerMigrations: [{ canonicalId: 'canonical-feature', legacyIds: ['legacy-feature'] }],
      profiles: TEST_PROFILES,
      sourceProfiles: TEST_SOURCE_PROFILES,
    });
    const credits = registry.resolve('canonical-feature');

    expect(credits.implementationAuthors.map(({ contribution, originFeatureId }) => ({
      contribution,
      originFeatureId,
    }))).toEqual([
      { contribution: 'major-rewrite', originFeatureId: 'canonical-feature' },
      { contribution: 'original-implementation', originFeatureId: 'legacy-feature' },
    ]);
    expect(credits.contributors).toMatchObject([
      { profileId: 'alice-author', originFeatureId: 'legacy-feature', source: 'inherited-lineage' },
    ]);
    expect(credits.inspirations).toMatchObject([
      { sourceId: 'alice-tool', originFeatureId: 'legacy-feature', source: 'inherited-lineage' },
    ]);
    expect(credits.maintainers).toMatchObject([
      { profileId: 'platform-team', originFeatureId: 'canonical-feature' },
    ]);
    expect(resolveFeatureCreditLineage(registry, 'canonical-feature')).toMatchObject([
      { sourceFeatureId: 'legacy-feature', relationship: 'absorbed', source: 'owner-migration' },
    ]);
  });

  it('reports collective and unresolved attribution instead of inventing people', () => {
    const registry = createFeatureCreditRegistry({
      features: [{
        manifest: {
          id: 'legacy-attribution',
          author: 'RaccoDeck maintainers',
          contributors: [{ name: 'RaccoDeck maintainers', role: 'Maintainers' }],
          inspirations: [{ sourceId: 'missing-source' }],
        },
      }],
    });
    const credits = registry.resolve('legacy-attribution');

    expect(credits.attributionStatus).toBe('incomplete');
    expect(credits.implementationAuthors).toMatchObject([
      {
        profileId: GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers,
        attributionStatus: 'incomplete',
      },
    ]);
    expect(credits.issues.map((candidate) => candidate.code)).toEqual(expect.arrayContaining([
      'collective-implementation-author',
      'collective-maintainer-only',
      'unknown-inspiration-source',
    ]));
    expect(credits.implementationAuthors.some(({ displayName }) => /Alice|George/u.test(displayName))).toBe(false);
  });

  it('derives honest current relationships from manifests and the injected owner migration map', () => {
    const catalogueInputs = moduleCatalogToGovernanceInputs(moduleCatalog);
    const registry = createFeatureCreditRegistry({
      ...catalogueInputs,
      sourceProfiles: SOURCE_CREDIT_PROFILES,
    });

    expect(registry.featureIds).toHaveLength(moduleCatalog.length);
    for (const migration of FEATURE_TOGGLE_OWNER_MIGRATIONS) {
      const lineage = registry.resolveLineage(migration.canonicalId);
      expect(
        lineage.map((relationship) => relationship.sourceFeatureId),
        migration.canonicalId,
      ).toEqual(expect.arrayContaining([...migration.legacyIds]));
    }
    for (const featureId of registry.featureIds) {
      const credits = registry.resolve(featureId);
      expect(credits.attributionStatus, featureId).toBe('incomplete');
      expect(
        [...credits.implementationAuthors, ...credits.contributors, ...credits.maintainers]
          .some((relationship) => relationship.profileId === GOVERNANCE_PROFILE_IDS.georgeHarrington),
        `${featureId} must not invent an assignment for an unreferenced profile`,
      ).toBe(false);
    }
  });

  it('rejects lineage cycles before credits can be resolved', () => {
    expect(() => createFeatureCreditRegistry({
      features: [
        { manifest: manifest('alpha') },
        { manifest: manifest('beta') },
      ],
      ownerMigrations: [
        { canonicalId: 'alpha', legacyIds: ['beta'] },
        { canonicalId: 'beta', legacyIds: ['alpha'] },
      ],
      profiles: TEST_PROFILES,
    })).toThrow(/lineage cycle/u);
  });
});
