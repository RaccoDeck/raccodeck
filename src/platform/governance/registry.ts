import type { ContributorProfile } from '../../core/feature-contract';
import type { SourceCreditProfile } from '../../core/source-credit-contract';
import {
  createGovernanceProfileRegistry,
  GOVERNANCE_PROFILES,
  type GovernanceProfileRegistry,
} from './profiles';
import type {
  AttributionStatus,
  DeclaredContributorCredit,
  DeclaredImplementationAuthorCredit,
  DeclaredInspirationCredit,
  DeclaredMaintainerCredit,
  FeatureAttributionIssue,
  FeatureContributorRelationship,
  FeatureCreditLineageRelationship,
  FeatureCreditRegistryOptions,
  FeatureCreditRelationships,
  FeatureCreditsDeclaration,
  FeatureImplementationAuthorRelationship,
  FeatureInspirationRelationship,
  FeatureMaintainerRelationship,
  FeatureOwnerMigration,
  GovernanceFeatureInput,
  GovernanceManifest,
  GovernanceModuleDefinitionInput,
  GovernanceProfile,
  ManifestCreditResolutionOptions,
  ModuleCatalogGovernanceInputs,
} from './types';

export interface FeatureCreditRegistry {
  readonly featureIds: readonly string[];
  readonly profiles: GovernanceProfileRegistry;
  getDirect(featureId: string): FeatureCreditRelationships | undefined;
  resolve(featureId: string): FeatureCreditRelationships;
  resolveLineage(featureId: string): readonly FeatureCreditLineageRelationship[];
}

interface RegistryContext {
  profiles: GovernanceProfileRegistry;
  sourceProfiles: ReadonlyMap<string, SourceCreditProfile>;
  featureIds: ReadonlySet<string>;
  migrationLineage: ReadonlyMap<string, readonly FeatureCreditLineageRelationship[]>;
}

export function createFeatureCreditRegistry(
  options: FeatureCreditRegistryOptions,
): FeatureCreditRegistry {
  const profiles = createGovernanceProfileRegistry(options.profiles ?? GOVERNANCE_PROFILES);
  const sourceProfiles = createSourceProfileMap(options.sourceProfiles ?? []);
  const featureIds = new Set<string>();

  for (const feature of options.features) {
    const featureId = feature.manifest.id.trim();
    if (!featureId) throw new Error('Governance feature input has no feature id.');
    if (featureIds.has(featureId)) throw new Error(`Duplicate governance feature id "${featureId}".`);
    featureIds.add(featureId);
  }

  const migrationLineage = buildMigrationLineage(options.ownerMigrations ?? []);
  const context: RegistryContext = {
    profiles,
    sourceProfiles,
    featureIds,
    migrationLineage,
  };
  const directById = new Map<string, FeatureCreditRelationships>();

  for (const feature of options.features) {
    directById.set(feature.manifest.id, deriveDirectRelationships(feature, context));
  }

  assertLineageIsAcyclic(directById);
  const resolvedById = new Map<string, FeatureCreditRelationships>();

  const registry: FeatureCreditRegistry = Object.freeze({
    featureIds: Object.freeze([...featureIds].sort((left, right) => left.localeCompare(right))),
    profiles,
    getDirect(featureId: string) {
      return directById.get(featureId);
    },
    resolve(featureId: string) {
      const cached = resolvedById.get(featureId);
      if (cached) return cached;
      if (!directById.has(featureId)) {
        throw new Error(`Unknown governance feature "${featureId}".`);
      }
      const resolved = resolveRelationships(featureId, directById, []);
      resolvedById.set(featureId, resolved);
      return resolved;
    },
    resolveLineage(featureId: string) {
      return registry.resolve(featureId).creditLineage;
    },
  });

  return registry;
}

export function resolveFeatureCredits(
  registry: FeatureCreditRegistry,
  featureId: string,
): FeatureCreditRelationships {
  return registry.resolve(featureId);
}

export function resolveFeatureCreditLineage(
  registry: FeatureCreditRegistry,
  featureId: string,
): readonly FeatureCreditLineageRelationship[] {
  return registry.resolveLineage(featureId);
}

export function resolveFeatureCreditsForManifest(
  manifest: GovernanceManifest,
  options: ManifestCreditResolutionOptions = {},
): FeatureCreditRelationships {
  return createFeatureCreditRegistry({
    features: [{ manifest, credits: options.credits }],
    profiles: options.profiles,
    sourceProfiles: options.sourceProfiles,
  }).resolve(manifest.id);
}

export function manifestsToGovernanceFeatures(
  manifests: readonly GovernanceManifest[],
  creditsByFeatureId: Readonly<Record<string, FeatureCreditsDeclaration>> = {},
): GovernanceFeatureInput[] {
  return manifests.map((manifest) => ({
    manifest,
    credits: creditsByFeatureId[manifest.id],
  }));
}

export function moduleCatalogToGovernanceInputs(
  definitions: readonly GovernanceModuleDefinitionInput[],
): ModuleCatalogGovernanceInputs {
  const legacyIdsByCanonicalId = new Map<string, string[]>();
  for (const definition of definitions) {
    if (definition.status !== 'absorbed' || !definition.absorbedBy) continue;
    const legacyIds = legacyIdsByCanonicalId.get(definition.absorbedBy) ?? [];
    legacyIds.push(definition.manifest.id);
    legacyIdsByCanonicalId.set(definition.absorbedBy, legacyIds);
  }

  return Object.freeze({
    features: Object.freeze(definitions.map(({ manifest, credits }) => ({ manifest, credits }))),
    ownerMigrations: Object.freeze(
      [...legacyIdsByCanonicalId.entries()]
        .map(([canonicalId, legacyIds]) => ({
          canonicalId,
          legacyIds: Object.freeze([...legacyIds].sort((left, right) => left.localeCompare(right))),
        }))
        .sort((left, right) => left.canonicalId.localeCompare(right.canonicalId)),
    ),
  });
}

function deriveDirectRelationships(
  input: GovernanceFeatureInput,
  context: RegistryContext,
): FeatureCreditRelationships {
  const { manifest, credits } = input;
  const implementationAuthors = credits?.implementationAuthors === undefined
    ? deriveManifestAuthors(manifest, context.profiles)
    : credits.implementationAuthors.map((credit) => resolveDeclaredImplementationAuthor(manifest.id, credit, context.profiles));
  const contributors = credits?.contributors === undefined
    ? deriveManifestContributors(manifest, context.profiles)
    : credits.contributors.map((credit) => resolveDeclaredContributor(manifest.id, credit, context.profiles));
  const maintainers = credits?.maintainers === undefined
    ? deriveManifestMaintainers(manifest, context.profiles)
    : credits.maintainers.map((credit) => resolveDeclaredMaintainer(manifest.id, credit, context.profiles));
  const inspirations = credits?.inspirations === undefined
    ? (manifest.inspirations ?? []).map((credit) => resolveInspiration(
      manifest.id,
      { sourceId: credit.sourceId },
      'manifest-inspiration',
      context.sourceProfiles,
    ))
    : credits.inspirations.map((credit) => resolveInspiration(
      manifest.id,
      credit,
      'declared-credit',
      context.sourceProfiles,
    ));
  const declaredLineage = (credits?.creditLineage ?? []).map((lineage) => ({
    sourceFeatureId: lineage.sourceFeatureId,
    relationship: lineage.relationship ?? 'absorbed' as const,
    attributionStatus: lineage.attributionStatus ?? 'verified' as const,
    source: 'declared-credit' as const,
    evidence: lineage.evidence,
  }));
  const migrationLineage = context.migrationLineage.get(manifest.id) ?? [];
  const creditLineage = uniqueLineage([...declaredLineage, ...migrationLineage]).map((lineage) => (
    context.featureIds.has(lineage.sourceFeatureId)
      ? lineage
      : { ...lineage, attributionStatus: 'incomplete' as const }
  ));

  return finalizeRelationships({
    featureId: manifest.id,
    implementationAuthors: uniqueRelationships(implementationAuthors, profileRelationshipKey),
    contributors: uniqueRelationships(contributors, profileRelationshipKey),
    maintainers: uniqueRelationships(maintainers, profileRelationshipKey),
    inspirations: uniqueRelationships(inspirations, inspirationKey),
    creditLineage,
  });
}

function deriveManifestAuthors(
  manifest: GovernanceManifest,
  profiles: GovernanceProfileRegistry,
): FeatureImplementationAuthorRelationship[] {
  const contributorAuthors = (manifest.contributors ?? [])
    .filter((contributor) => isAuthorRole(contributor.role))
    .map((contributor) => resolveLegacyProfileRelationship(
      manifest.id,
      contributor,
      'manifest-contributor',
      profiles,
    ))
    .map((relationship) => ({ ...relationship, contribution: 'original-implementation' as const }));
  const authorProfile = profiles.matchContributor({ name: manifest.author });
  const manifestAuthor = resolveLegacyProfileRelationship(
    manifest.id,
    { name: manifest.author },
    'manifest-author',
    profiles,
  );
  const authorRelationship: FeatureImplementationAuthorRelationship = {
    ...manifestAuthor,
    profile: authorProfile ?? manifestAuthor.profile,
    profileId: authorProfile?.id ?? manifestAuthor.profileId,
    displayName: authorProfile?.displayName ?? manifestAuthor.displayName,
    attributionStatus: authorProfile?.kind === 'person' && authorProfile.verification === 'verified'
      ? 'verified'
      : 'incomplete',
    contribution: 'original-implementation',
  };

  return uniqueRelationships([...contributorAuthors, authorRelationship], profileRelationshipKey);
}

function deriveManifestContributors(
  manifest: GovernanceManifest,
  profiles: GovernanceProfileRegistry,
): FeatureContributorRelationship[] {
  return (manifest.contributors ?? [])
    .filter((contributor) => !isAuthorRole(contributor.role) && !isMaintainerRole(contributor.role))
    .map((contributor) => ({
      ...resolveLegacyProfileRelationship(manifest.id, contributor, 'manifest-contributor', profiles),
      contribution: inferContributorContribution(contributor.role),
    }));
}

function deriveManifestMaintainers(
  manifest: GovernanceManifest,
  profiles: GovernanceProfileRegistry,
): FeatureMaintainerRelationship[] {
  return (manifest.contributors ?? [])
    .filter((contributor) => isMaintainerRole(contributor.role))
    .map((contributor) => {
      const relationship = resolveLegacyProfileRelationship(
        manifest.id,
        contributor,
        'manifest-contributor',
        profiles,
      );
      return {
        ...relationship,
        attributionStatus: relationship.profile?.kind === 'organization'
          ? 'incomplete' as const
          : relationship.attributionStatus,
        scope: relationship.profile?.kind === 'person' ? 'primary' as const : 'team' as const,
      };
    });
}

function resolveLegacyProfileRelationship(
  featureId: string,
  contributor: ContributorProfile,
  source: 'manifest-author' | 'manifest-contributor',
  profiles = createGovernanceProfileRegistry(),
) {
  const profile = profiles.matchContributor(contributor);
  return {
    profileId: profile?.id,
    profile,
    displayName: profile?.displayName ?? (contributor.name.trim() || 'Attribution pending'),
    attributionStatus: profile?.verification === 'verified' ? 'verified' as const : 'incomplete' as const,
    originFeatureId: featureId,
    source,
    declaredRole: contributor.role,
  };
}

function resolveDeclaredImplementationAuthor(
  featureId: string,
  credit: DeclaredImplementationAuthorCredit,
  profiles: GovernanceProfileRegistry,
): FeatureImplementationAuthorRelationship {
  return {
    ...resolveDeclaredProfileRelationship(featureId, credit, profiles),
    contribution: credit.contribution ?? 'original-implementation',
  };
}

function resolveDeclaredContributor(
  featureId: string,
  credit: DeclaredContributorCredit,
  profiles: GovernanceProfileRegistry,
): FeatureContributorRelationship {
  return {
    ...resolveDeclaredProfileRelationship(featureId, credit, profiles),
    contribution: credit.contribution ?? 'code',
  };
}

function resolveDeclaredMaintainer(
  featureId: string,
  credit: DeclaredMaintainerCredit,
  profiles: GovernanceProfileRegistry,
): FeatureMaintainerRelationship {
  const relationship = resolveDeclaredProfileRelationship(featureId, credit, profiles);
  return {
    ...relationship,
    attributionStatus: relationship.profile?.kind === 'organization'
      ? 'incomplete'
      : relationship.attributionStatus,
    scope: credit.scope ?? (relationship.profile?.kind === 'person' ? 'primary' : 'team'),
  };
}

function resolveDeclaredProfileRelationship(
  featureId: string,
  credit: { profileId: string; attributionStatus?: AttributionStatus; evidence?: string },
  profiles: GovernanceProfileRegistry,
) {
  const profile = profiles.get(credit.profileId);
  const requestedStatus = credit.attributionStatus ?? 'verified';
  const attributionStatus: AttributionStatus = profile?.verification === 'verified' && requestedStatus === 'verified'
    ? 'verified'
    : 'incomplete';
  return {
    profileId: profile?.id ?? credit.profileId,
    profile,
    displayName: profile?.displayName ?? credit.profileId,
    attributionStatus,
    originFeatureId: featureId,
    source: 'declared-credit' as const,
    evidence: credit.evidence,
  };
}

function resolveInspiration(
  featureId: string,
  credit: DeclaredInspirationCredit,
  source: 'declared-credit' | 'manifest-inspiration',
  sourceProfiles: ReadonlyMap<string, SourceCreditProfile>,
): FeatureInspirationRelationship {
  const sourceProfile = sourceProfiles.get(credit.sourceId);
  const requestedStatus = credit.attributionStatus ?? 'verified';
  const sourceVerification = sourceProfile?.verification ?? 'unknown';
  const attributionStatus: AttributionStatus = sourceVerification === 'verified' && requestedStatus === 'verified'
    ? 'verified'
    : 'incomplete';
  return {
    sourceId: credit.sourceId,
    sourceProfile,
    sourceName: sourceProfile?.name,
    creatorName: sourceProfile?.creatorName,
    sourceVerification,
    attributionStatus,
    originFeatureId: featureId,
    source,
    evidence: credit.evidence ?? sourceProfile?.evidenceUrl,
  };
}

function finalizeRelationships(
  relationships: Omit<FeatureCreditRelationships, 'attributionStatus' | 'issues'>,
): FeatureCreditRelationships {
  const issues = buildIssues(relationships);
  const relationshipStatuses = [
    ...relationships.implementationAuthors,
    ...relationships.contributors,
    ...relationships.maintainers,
    ...relationships.inspirations,
    ...relationships.creditLineage,
  ].map((relationship) => relationship.attributionStatus);
  const attributionStatus: AttributionStatus = issues.length > 0 || relationshipStatuses.includes('incomplete')
    ? 'incomplete'
    : 'verified';

  return Object.freeze({
    ...relationships,
    attributionStatus,
    implementationAuthors: Object.freeze([...relationships.implementationAuthors]),
    contributors: Object.freeze([...relationships.contributors]),
    maintainers: Object.freeze([...relationships.maintainers]),
    inspirations: Object.freeze([...relationships.inspirations]),
    creditLineage: Object.freeze([...relationships.creditLineage]),
    issues: Object.freeze(issues),
  });
}

function buildIssues(
  relationships: Omit<FeatureCreditRelationships, 'attributionStatus' | 'issues'>,
): FeatureAttributionIssue[] {
  const issues: FeatureAttributionIssue[] = [];
  if (relationships.implementationAuthors.length === 0) {
    issues.push(issue(
      'missing-implementation-author',
      relationships.featureId,
      'No original RaccoDeck implementation author is recorded.',
    ));
  }
  if (relationships.maintainers.length === 0) {
    issues.push(issue(
      'missing-maintainer',
      relationships.featureId,
      'No current feature maintainer is recorded.',
    ));
  }

  for (const author of relationships.implementationAuthors) {
    if (!author.profile) {
      issues.push(issue(
        'unknown-profile',
        relationships.featureId,
        `Implementation author "${author.displayName}" has no central governance profile.`,
        author.profileId ?? author.displayName,
      ));
    } else if (author.profile.kind !== 'person') {
      issues.push(issue(
        'collective-implementation-author',
        relationships.featureId,
        `Collective profile "${author.displayName}" does not identify the original implementer.`,
        author.profile.id,
      ));
    }
  }

  for (const relationship of [...relationships.contributors, ...relationships.maintainers]) {
    if (!relationship.profile) {
      issues.push(issue(
        'unknown-profile',
        relationships.featureId,
        `Contributor "${relationship.displayName}" has no central governance profile.`,
        relationship.profileId ?? relationship.displayName,
      ));
    }
  }
  for (const maintainer of relationships.maintainers) {
    if (maintainer.profile?.kind === 'organization') {
      issues.push(issue(
        'collective-maintainer-only',
        relationships.featureId,
        `Organization profile "${maintainer.displayName}" is not an accountable maintainer assignment.`,
        maintainer.profile.id,
      ));
    }
  }

  for (const inspiration of relationships.inspirations) {
    if (!inspiration.sourceProfile) {
      issues.push(issue(
        'unknown-inspiration-source',
        relationships.featureId,
        `Inspiration source "${inspiration.sourceId}" has no central source profile.`,
        inspiration.sourceId,
      ));
    } else if (inspiration.sourceVerification !== 'verified') {
      issues.push(issue(
        'unverified-inspiration-source',
        relationships.featureId,
        `Inspiration source "${inspiration.sourceId}" is not fully verified.`,
        inspiration.sourceId,
      ));
    }
  }

  for (const lineage of relationships.creditLineage) {
    if (lineage.attributionStatus === 'incomplete') {
      issues.push(issue(
        'missing-lineage-feature',
        relationships.featureId,
        `Absorbed feature "${lineage.sourceFeatureId}" is not available for credit resolution.`,
        lineage.sourceFeatureId,
      ));
    }
  }

  return uniqueRelationships(issues, (candidate) => (
    `${candidate.code}:${candidate.featureId}:${candidate.subjectId ?? ''}`
  ));
}

function issue(
  code: FeatureAttributionIssue['code'],
  featureId: string,
  message: string,
  subjectId?: string,
): FeatureAttributionIssue {
  return { code, featureId, message, subjectId };
}

function buildMigrationLineage(
  migrations: readonly FeatureOwnerMigration[],
): ReadonlyMap<string, readonly FeatureCreditLineageRelationship[]> {
  const byCanonicalId = new Map<string, FeatureCreditLineageRelationship[]>();
  for (const migration of migrations) {
    const current = byCanonicalId.get(migration.canonicalId) ?? [];
    for (const legacyId of migration.legacyIds) {
      current.push({
        sourceFeatureId: legacyId,
        relationship: 'absorbed',
        attributionStatus: 'verified',
        source: 'owner-migration',
      });
    }
    byCanonicalId.set(migration.canonicalId, uniqueLineage(current));
  }
  return byCanonicalId;
}

function resolveRelationships(
  featureId: string,
  directById: ReadonlyMap<string, FeatureCreditRelationships>,
  path: readonly string[],
): FeatureCreditRelationships {
  if (path.includes(featureId)) {
    throw new Error(`Feature credit lineage cycle detected: ${[...path, featureId].join(' -> ')}.`);
  }
  const direct = directById.get(featureId);
  if (!direct) throw new Error(`Unknown governance feature "${featureId}".`);

  const implementationAuthors = [...direct.implementationAuthors];
  const contributors = [...direct.contributors];
  const inspirations = [...direct.inspirations];
  const creditLineage = [...direct.creditLineage];

  for (const lineage of direct.creditLineage) {
    const sourceRelationships = directById.get(lineage.sourceFeatureId);
    if (!sourceRelationships) continue;
    const inherited = resolveRelationships(
      lineage.sourceFeatureId,
      directById,
      [...path, featureId],
    );
    implementationAuthors.push(...inherited.implementationAuthors.map(markInherited));
    contributors.push(...inherited.contributors.map(markInherited));
    inspirations.push(...inherited.inspirations.map(markInheritedInspiration));
    creditLineage.push(...inherited.creditLineage.map((relationship) => ({
      ...relationship,
      source: 'inherited-lineage' as const,
    })));
  }

  return finalizeRelationships({
    featureId,
    implementationAuthors: uniqueRelationships(implementationAuthors, profileRelationshipKey),
    contributors: uniqueRelationships(contributors, profileRelationshipKey),
    maintainers: direct.maintainers,
    inspirations: uniqueRelationships(inspirations, inspirationKey),
    creditLineage: uniqueLineage(creditLineage),
  });
}

function markInherited<Relationship extends FeatureImplementationAuthorRelationship | FeatureContributorRelationship>(
  relationship: Relationship,
): Relationship {
  return { ...relationship, source: 'inherited-lineage' };
}

function markInheritedInspiration(
  relationship: FeatureInspirationRelationship,
): FeatureInspirationRelationship {
  return { ...relationship, source: 'inherited-lineage' };
}

function assertLineageIsAcyclic(
  relationships: ReadonlyMap<string, FeatureCreditRelationships>,
): void {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (featureId: string, path: readonly string[]) => {
    if (visiting.has(featureId)) {
      throw new Error(`Feature credit lineage cycle detected: ${[...path, featureId].join(' -> ')}.`);
    }
    if (visited.has(featureId)) return;
    visiting.add(featureId);
    const feature = relationships.get(featureId);
    for (const lineage of feature?.creditLineage ?? []) {
      if (relationships.has(lineage.sourceFeatureId)) {
        visit(lineage.sourceFeatureId, [...path, featureId]);
      }
    }
    visiting.delete(featureId);
    visited.add(featureId);
  };
  for (const featureId of relationships.keys()) visit(featureId, []);
}

function createSourceProfileMap(
  profiles: readonly SourceCreditProfile[],
): ReadonlyMap<string, SourceCreditProfile> {
  const byId = new Map<string, SourceCreditProfile>();
  for (const profile of profiles) {
    if (byId.has(profile.id)) throw new Error(`Duplicate source credit profile id "${profile.id}".`);
    byId.set(profile.id, profile);
  }
  return byId;
}

function isAuthorRole(role: string | undefined): boolean {
  return /\bauthor\b/iu.test(role ?? '');
}

function isMaintainerRole(role: string | undefined): boolean {
  return /\bmaintainers?\b/iu.test(role ?? '');
}

function inferContributorContribution(role: string | undefined): FeatureContributorRelationship['contribution'] {
  if (/\btests?\b/iu.test(role ?? '')) return 'tests';
  if (/\bdocs?|documentation\b/iu.test(role ?? '')) return 'documentation';
  if (/\bdesign\b/iu.test(role ?? '')) return 'design';
  if (/\bresearch\b/iu.test(role ?? '')) return 'research';
  if (/\bdeveloper|engineer|code|contributor\b/iu.test(role ?? '')) return 'code';
  return 'other';
}

function profileRelationshipKey(
  relationship: FeatureImplementationAuthorRelationship | FeatureContributorRelationship | FeatureMaintainerRelationship,
): string {
  const detail = 'contribution' in relationship ? relationship.contribution : relationship.scope;
  return [
    relationship.profileId ?? relationship.displayName.toLowerCase(),
    relationship.originFeatureId,
    detail,
  ].join(':');
}

function inspirationKey(relationship: FeatureInspirationRelationship): string {
  return `${relationship.sourceId}:${relationship.originFeatureId}`;
}

function uniqueLineage(
  relationships: readonly FeatureCreditLineageRelationship[],
): FeatureCreditLineageRelationship[] {
  return uniqueRelationships(
    relationships,
    (relationship) => `${relationship.sourceFeatureId}:${relationship.relationship}`,
  );
}

function uniqueRelationships<Relationship>(
  relationships: readonly Relationship[],
  key: (relationship: Relationship) => string,
): Relationship[] {
  const byKey = new Map<string, Relationship>();
  for (const relationship of relationships) {
    const relationshipKey = key(relationship);
    if (!byKey.has(relationshipKey)) byKey.set(relationshipKey, relationship);
  }
  return [...byKey.values()];
}
