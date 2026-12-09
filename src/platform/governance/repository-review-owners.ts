import { governanceProfileRegistry, type GovernanceProfileRegistry } from './profiles';
import type { GovernanceProfileId } from './types';

export interface RepositoryReviewOwner {
  readonly profileId: GovernanceProfileId;
  readonly scope: 'repository-review';
  readonly reviewStatus: 'verified';
  readonly acceptanceStatus: 'accepted';
  readonly evidence: string;
}

export interface RepositoryReviewOwnersDefinition {
  readonly schemaVersion: 1;
  readonly owners: readonly RepositoryReviewOwner[];
}

export interface RepositoryReviewOwnersValidation {
  readonly issues: readonly string[];
  readonly acceptedProfileIds: readonly GovernanceProfileId[];
}

/** Local repository review only: no module authorship, maintenance or hosted permissions. */
export const REPOSITORY_REVIEW_OWNERS: RepositoryReviewOwnersDefinition = Object.freeze({
  schemaVersion: 1,
  // A project-controlled reviewer must be verified before release promotion.
  // The collective attribution profile is not an accepted review assignment.
  owners: Object.freeze([]),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Pure validation. Any invalid or duplicate assignment invalidates the whole declaration. */
export function validateRepositoryReviewOwners(
  value: unknown,
  profiles: Pick<GovernanceProfileRegistry, 'get'> = governanceProfileRegistry,
): RepositoryReviewOwnersValidation {
  const issues: string[] = [];
  const profileIds = new Set<GovernanceProfileId>();
  if (!isRecord(value)) {
    issues.push('Repository review ownership must be an object.');
  } else {
    if (value.schemaVersion !== 1) {
      issues.push('Repository review ownership schemaVersion must be exactly 1.');
    }
    if (!Array.isArray(value.owners) || value.owners.length === 0) {
      issues.push('Repository review owners must be a non-empty array.');
    } else {
      for (const [index, owner] of value.owners.entries()) {
        const label = `Repository review owner ${index + 1}`;
        if (!isRecord(owner)) {
          issues.push(`${label} must be an object.`);
          continue;
        }
        if (owner.scope !== 'repository-review') {
          issues.push(`${label} scope must be "repository-review".`);
        }
        if (owner.reviewStatus !== 'verified') {
          issues.push(`${label} reviewStatus must be "verified".`);
        }
        if (owner.acceptanceStatus !== 'accepted') {
          issues.push(`${label} acceptanceStatus must be "accepted".`);
        }
        if (typeof owner.evidence !== 'string' || !owner.evidence.trim()) {
          issues.push(`${label} evidence must be a non-empty string.`);
        }
        const profileId = typeof owner.profileId === 'string' ? owner.profileId : '';
        const profile = profileId ? profiles.get(profileId) : undefined;
        if (!profile || profile.verification !== 'verified'
          || (profile.kind !== 'person' && profile.kind !== 'team')) {
          issues.push(`${label} profileId must resolve to a verified person or team governance profile.`);
        }
        if (profileId) {
          if (profileIds.has(profileId)) {
            issues.push(`${label} has duplicate profileId "${profileId}".`);
          }
          profileIds.add(profileId);
        }
      }
    }
  }
  return Object.freeze({
    issues: Object.freeze(issues),
    acceptedProfileIds: Object.freeze(issues.length ? [] : [...profileIds]),
  });
}
