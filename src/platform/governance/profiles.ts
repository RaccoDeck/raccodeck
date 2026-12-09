import {
  GEORGE_HARRINGTON_PROFILE,
  RACCODECK_MAINTAINER_PROFILE,
} from '../../core/contributors';
import type { ContributorProfile } from '../../core/feature-contract';
import type {
  GovernanceProfile,
  GovernanceProfileId,
  GovernanceProfileKind,
} from './types';

const PROFILE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

export const GOVERNANCE_PROFILE_IDS = Object.freeze({
  georgeHarrington: 'george-harrington',
  raccoDeckMaintainers: 'raccodeck-maintainers',
  /** @deprecated Use raccoDeckMaintainers. The persisted legacy id remains a lookup alias. */
  powerToysMaintainers: 'raccodeck-maintainers',
} as const);

const LEGACY_MAINTAINER_PROFILE_ID = 'netsuite-powertoys-maintainers';

function fromContributorProfile(
  id: GovernanceProfileId,
  kind: GovernanceProfileKind,
  profile: ContributorProfile,
): GovernanceProfile {
  return Object.freeze({
    id,
    displayName: profile.name,
    kind,
    verification: 'verified' as const,
    email: profile.email,
    website: profile.website,
    git: profile.git,
    github: profile.github,
    links: profile.links,
    funding: profile.funding,
  });
}

export const GOVERNANCE_PROFILES: readonly GovernanceProfile[] = Object.freeze([
  Object.freeze({
    ...fromContributorProfile(
      GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers,
      'organization',
      RACCODECK_MAINTAINER_PROFILE,
    ),
    aliases: Object.freeze(['NetSuite PowerToys maintainers', 'NetSuite PowerToys maintainer']),
  }),
  fromContributorProfile(
    GOVERNANCE_PROFILE_IDS.georgeHarrington,
    'person',
    GEORGE_HARRINGTON_PROFILE,
  ),
]);

export interface GovernanceProfileRegistry {
  readonly profiles: readonly GovernanceProfile[];
  get(profileId: GovernanceProfileId): GovernanceProfile | undefined;
  matchContributor(contributor: ContributorProfile): GovernanceProfile | undefined;
}

export function createGovernanceProfileRegistry(
  profiles: readonly GovernanceProfile[] = GOVERNANCE_PROFILES,
): GovernanceProfileRegistry {
  const byId = new Map<GovernanceProfileId, GovernanceProfile>();
  const byIdentity = new Map<string, GovernanceProfileId>();
  const frozenProfiles = profiles.map((profile) => Object.freeze({ ...profile }));

  for (const profile of frozenProfiles) {
    if (!PROFILE_ID_PATTERN.test(profile.id)) {
      throw new Error(`Invalid governance profile id "${profile.id}".`);
    }
    if (!profile.displayName.trim()) {
      throw new Error(`Governance profile "${profile.id}" has no display name.`);
    }
    if (byId.has(profile.id)) {
      throw new Error(`Duplicate governance profile id "${profile.id}".`);
    }
    byId.set(profile.id, profile);

    for (const identity of getProfileIdentityKeys(profile)) {
      const existing = byIdentity.get(identity);
      if (existing && existing !== profile.id) {
        throw new Error(
          `Governance identity "${identity}" belongs to both "${existing}" and "${profile.id}".`,
        );
      }
      byIdentity.set(identity, profile.id);
    }
  }

  if (byId.has(GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers) && byId.has(LEGACY_MAINTAINER_PROFILE_ID)) {
    throw new Error('The legacy maintainer profile id is reserved as a RaccoDeck compatibility alias.');
  }

  return Object.freeze({
    profiles: Object.freeze(frozenProfiles),
    get(profileId: GovernanceProfileId) {
      return byId.get(profileId === LEGACY_MAINTAINER_PROFILE_ID && byId.has(GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers)
        ? GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers
        : profileId);
    },
    matchContributor(contributor: ContributorProfile) {
      const matches = new Set(
        getContributorIdentityKeys(contributor)
          .map((identity) => byIdentity.get(identity))
          .filter((profileId): profileId is GovernanceProfileId => Boolean(profileId)),
      );
      if (matches.size > 1) {
        throw new Error(`Contributor "${contributor.name}" matches multiple governance profiles.`);
      }
      const [profileId] = matches;
      return profileId ? byId.get(profileId) : undefined;
    },
  });
}

export function getGovernanceProfile(
  profileId: GovernanceProfileId,
  registry: GovernanceProfileRegistry = governanceProfileRegistry,
): GovernanceProfile | undefined {
  return registry.get(profileId);
}

export const governanceProfileRegistry = createGovernanceProfileRegistry();

function getProfileIdentityKeys(profile: GovernanceProfile): string[] {
  return uniqueStrings([
    identityKey('name', profile.displayName),
    identityKey('email', profile.email),
    identityKey('github', normalizeGitHubIdentity(profile.github)),
    ...(profile.aliases ?? []).map((alias) => identityKey('alias', alias)),
  ]);
}

function getContributorIdentityKeys(profile: ContributorProfile): string[] {
  const github = normalizeGitHubIdentity(profile.github);
  return uniqueStrings([
    identityKey('name', profile.name),
    identityKey('email', profile.email),
    identityKey('github', github),
    // Historical public profiles must resolve to the same current organization.
    github?.toLowerCase() === 'netsuite-powertoys' ? identityKey('github', 'RaccoDeck') : '',
    identityKey('alias', profile.name),
  ]);
}

function identityKey(type: string, value: string | undefined): string {
  const normalized = value?.trim().replace(/\s+/gu, ' ').toLowerCase();
  return normalized ? `${type}:${normalized}` : '';
}

function normalizeGitHubIdentity(value: string | undefined): string | undefined {
  const normalized = value
    ?.trim()
    .replace(/^https:\/\/github\.com\//iu, '')
    .replace(/^github\.com\//iu, '')
    .replace(/^@/u, '')
    .replace(/\/$/u, '');
  return normalized || undefined;
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values.filter(Boolean))];
}
