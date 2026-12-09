import type { GovernanceProfileRegistry } from '../governance/profiles';
import type { GovernanceProfile } from '../governance/types';

export type GovernanceProfileSource =
  | readonly GovernanceProfile[]
  | Pick<GovernanceProfileRegistry, 'get' | 'profiles'>;

export type AcceptedMaintainerProfileIds =
  | readonly string[]
  | ReadonlySet<string>;

export interface SecurityContactDefinition {
  schemaVersion: 1;
  reviewStatus: 'verified';
  acceptanceStatus: 'accepted';
  ownerProfileId: string;
  endpoint: string;
  evidence: string;
}

const CODE_OWNER_TOKEN_PATTERN = /^@([A-Za-z0-9](?:[A-Za-z0-9-]{0,98}[A-Za-z0-9])?)(?:\/([A-Za-z0-9](?:[A-Za-z0-9_-]{0,98}[A-Za-z0-9])?))?$/u;
const EMAIL_ADDRESS_PATTERN = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/u;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isProfileRegistry(
  source: GovernanceProfileSource,
): source is Pick<GovernanceProfileRegistry, 'get' | 'profiles'> {
  return !Array.isArray(source);
}

function getProfiles(source: GovernanceProfileSource): readonly GovernanceProfile[] {
  return isProfileRegistry(source) ? source.profiles : source;
}

function getProfile(
  source: GovernanceProfileSource,
  profileId: string,
): GovernanceProfile | undefined {
  return isProfileRegistry(source)
    ? source.get(profileId)
    : source.find((profile) => profile.id === profileId);
}

function isEligibleOwnerProfile(profile: GovernanceProfile): boolean {
  return profile.verification === 'verified'
    && (profile.kind === 'person' || profile.kind === 'team');
}

function githubPath(value: string): string | undefined {
  let candidate = value.trim();
  if (!candidate) return undefined;

  if (/^https?:\/\//iu.test(candidate)) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      return undefined;
    }
    if (
      url.protocol !== 'https:'
      || url.hostname.toLowerCase() !== 'github.com'
      || url.username
      || url.password
      || url.search
      || url.hash
    ) {
      return undefined;
    }
    candidate = url.pathname;
  } else {
    candidate = candidate.replace(/^github\.com\//iu, '');
  }

  candidate = candidate.replace(/^@/u, '').replace(/^\/+|\/+$/gu, '');
  const segments = candidate.split('/').filter(Boolean);
  if (
    segments.length === 4
    && segments[0]?.toLowerCase() === 'orgs'
    && segments[2]?.toLowerCase() === 'teams'
  ) {
    return `${segments[1]}/${segments[3]}`;
  }
  if (segments.length === 1 || segments.length === 2) return segments.join('/');
  return undefined;
}

function githubOwnerForProfile(profile: GovernanceProfile): string | undefined {
  if (!isEligibleOwnerProfile(profile) || typeof profile.github !== 'string') {
    return undefined;
  }
  const path = githubPath(profile.github);
  if (!path) return undefined;
  const owner = `@${path}`;
  const match = CODE_OWNER_TOKEN_PATTERN.exec(owner);
  if (!match) return undefined;
  if (profile.kind === 'person' && match[2]) return undefined;
  if (profile.kind === 'team' && !match[2]) return undefined;
  return owner.toLowerCase();
}

function profilesByGitHubOwner(
  source: GovernanceProfileSource,
  acceptedMaintainerProfileIds: AcceptedMaintainerProfileIds,
): ReadonlyMap<string, readonly GovernanceProfile[]> {
  const profilesByOwner = new Map<string, GovernanceProfile[]>();
  const acceptedProfileIds = new Set(acceptedMaintainerProfileIds);
  for (const profile of getProfiles(source)) {
    if (!acceptedProfileIds.has(profile.id)) continue;
    const owner = githubOwnerForProfile(profile);
    if (!owner) continue;
    const profiles = profilesByOwner.get(owner) ?? [];
    profiles.push(profile);
    profilesByOwner.set(owner, profiles);
  }
  return profilesByOwner;
}

/** Validates repository CODEOWNERS text without reading the filesystem. */
export function validateCodeOwners(
  source: string,
  reviewedProfiles: GovernanceProfileSource,
  acceptedMaintainerProfileIds: AcceptedMaintainerProfileIds,
): readonly string[] {
  const issues: string[] = [];
  const profilesByOwner = profilesByGitHubOwner(
    reviewedProfiles,
    acceptedMaintainerProfileIds,
  );
  let hasCatchAll = false;

  const lines = source.replace(/^\uFEFF/u, '').split(/\r?\n/u);
  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    const [pattern, ...owners] = line.split(/\s+/u);
    const lineNumber = index + 1;
    if (!pattern || owners.length === 0) {
      issues.push(
        `CODEOWNERS line ${lineNumber} must contain a pattern followed by at least one owner; ownerless cancellation rules are forbidden.`,
      );
      return;
    }
    if (pattern === '*') hasCatchAll = true;

    for (const owner of owners) {
      if (!CODE_OWNER_TOKEN_PATTERN.test(owner)) {
        issues.push(`CODEOWNERS line ${lineNumber} has invalid GitHub owner token "${owner}".`);
        continue;
      }
      const matchingProfiles = profilesByOwner.get(owner.toLowerCase()) ?? [];
      if (matchingProfiles.length !== 1) {
        issues.push(
          `CODEOWNERS line ${lineNumber} owner "${owner}" must resolve to exactly one accepted maintainer backed by a verified person or team governance profile with a GitHub identity.`,
        );
      }
    }
  });

  if (!hasCatchAll) issues.push('CODEOWNERS must define an owner-backed catch-all "*" rule.');
  return Object.freeze(issues);
}

function isValidHttpsEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:'
      && Boolean(url.hostname)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}

function isValidMailtoEndpoint(endpoint: string): boolean {
  if (!endpoint.toLowerCase().startsWith('mailto:')) return false;
  const address = endpoint.slice('mailto:'.length);
  return !address.includes('?')
    && !address.includes('#')
    && EMAIL_ADDRESS_PATTERN.test(address);
}

/** Validates a parsed private security-contact record without loading configuration. */
export function validateSecurityContact(
  value: unknown,
  profiles: GovernanceProfileSource,
): readonly string[] {
  if (!isRecord(value)) {
    return Object.freeze(['Security contact must be an object.']);
  }

  const issues: string[] = [];
  if (value.schemaVersion !== 1) {
    issues.push('Security contact schemaVersion must be exactly 1.');
  }
  if (value.reviewStatus !== 'verified') {
    issues.push('Security contact reviewStatus must be "verified".');
  }
  if (value.acceptanceStatus !== 'accepted') {
    issues.push('Security contact acceptanceStatus must be "accepted".');
  }
  if (typeof value.evidence !== 'string' || !value.evidence.trim()) {
    issues.push('Security contact evidence must be a non-empty string.');
  }

  const endpoint = typeof value.endpoint === 'string' ? value.endpoint.trim() : '';
  if (!endpoint || (!isValidHttpsEndpoint(endpoint) && !isValidMailtoEndpoint(endpoint))) {
    issues.push(
      'Security contact endpoint must be a valid credential-free HTTPS URL or a valid mailto email address.',
    );
  }

  const ownerProfileId = typeof value.ownerProfileId === 'string'
    ? value.ownerProfileId.trim()
    : '';
  const owner = ownerProfileId ? getProfile(profiles, ownerProfileId) : undefined;
  if (!owner || !isEligibleOwnerProfile(owner)) {
    issues.push(
      'Security contact ownerProfileId must resolve to a verified person or team governance profile.',
    );
  }

  return Object.freeze(issues);
}
