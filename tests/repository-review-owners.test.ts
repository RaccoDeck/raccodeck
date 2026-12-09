import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as governance from '../src/platform/governance';

const profiles = governance.createGovernanceProfileRegistry([
  { id: 'reviewer', displayName: 'Reviewer', kind: 'person', verification: 'verified', github: 'reviewer' },
  { id: 'review-team', displayName: 'Review team', kind: 'team', verification: 'verified', github: 'example/review-team' },
  { id: 'pending-reviewer', displayName: 'Pending reviewer', kind: 'person', verification: 'incomplete', github: 'pending' },
  { id: 'review-organization', displayName: 'Review organization', kind: 'organization', verification: 'verified', github: 'example' },
]);

// Authored declaration fixtures exercise the real pure validator; they do not
// establish hosted permissions, module maintainership or qualification receipts.
function owner(profileId = 'reviewer') {
  return {
    profileId,
    scope: 'repository-review',
    reviewStatus: 'verified',
    acceptanceStatus: 'accepted',
    evidence: 'Reviewed repository-only assignment fixture.',
  };
}

function declaration(owners: unknown = [owner()]) {
  return { schemaVersion: 1, owners };
}

function reject(value: unknown, message: RegExp) {
  const result = governance.validateRepositoryReviewOwners(value, profiles);
  expect(result.issues.join('\n')).toMatch(message);
  expect(result.acceptedProfileIds).toEqual([]);
}

describe('repository review ownership', () => {
  it('blocks release ownership while a project-controlled reviewer is pending', () => {
    const current = governance.REPOSITORY_REVIEW_OWNERS;
    expect(current).toEqual({
      schemaVersion: 1,
      owners: [],
    });
    expect(readFileSync('docs/MAINTAINERS.md', 'utf8')).toContain('Release readiness therefore fails closed');
    expect(governance.validateRepositoryReviewOwners(current)).toEqual({
      issues: ['Repository review owners must be a non-empty array.'], acceptedProfileIds: [],
    });
  });

  it('accepts reviewed person and team scopes through the actual profile registry', () => {
    expect(governance.validateRepositoryReviewOwners(declaration([owner(), owner('review-team')]), profiles))
      .toEqual({ issues: [], acceptedProfileIds: ['reviewer', 'review-team'] });
  });

  it.each([null, [], false, 1, 'repository-review'])('rejects malformed declaration %j', (value) => {
    reject(value, /must be an object/u);
  });

  it.each([undefined, 2, '1'])('rejects unsupported schema %j', (schemaVersion) => {
    reject({ ...declaration(), schemaVersion }, /schemaVersion/u);
  });

  it.each([undefined, null, [], 'reviewer', {}])('rejects malformed or empty owners %j', (owners) => {
    reject({ schemaVersion: 1, owners }, /owners.*non-empty array/u);
  });

  it.each([null, [], 'reviewer', 1])('rejects malformed owner records %j', (value) => {
    reject(declaration([value]), /owner.*must be an object/u);
  });

  it.each(['module-maintainer', 'primary', 'backup', 'repository-release', 'Repository-review', undefined])(
    'rejects scope %j', (scope) => {
      reject(declaration([{ ...owner(), scope }]), /scope.*repository-review/u);
    },
  );

  it.each(['pending', 'reviewed', 'accepted', undefined])('rejects review status %j', (reviewStatus) => {
    reject(declaration([{ ...owner(), reviewStatus }]), /reviewStatus.*verified/u);
  });

  it.each(['pending', 'requested', 'verified', undefined])('rejects acceptance status %j', (acceptanceStatus) => {
    reject(declaration([{ ...owner(), acceptanceStatus }]), /acceptanceStatus.*accepted/u);
  });

  it.each([undefined, '', '   ', 1, {}])('rejects absent or malformed evidence %j', (evidence) => {
    reject(declaration([{ ...owner(), evidence }]), /evidence.*non-empty string/u);
  });

  it.each(['unknown', 'pending-reviewer', 'review-organization', '', ' reviewer ', undefined, 1])(
    'rejects unresolved, incomplete or ineligible profile %j', (profileId) => {
      reject(declaration([{ ...owner(), profileId }]), /profileId.*verified person or team/u);
    },
  );

  it('rejects duplicate assignments without retaining either identity', () => {
    reject(declaration([owner(), owner('review-team'), owner()]), /duplicate.*reviewer/iu);
  });

  it('fails closed for the whole declaration when an otherwise valid owner accompanies an invalid owner', () => {
    reject(declaration([owner(), { ...owner('review-team'), evidence: '' }]), /evidence/u);
  });

  it('rejects sparse owner arrays without retaining an earlier valid identity', () => {
    const owners: unknown[] = [owner()];
    owners.length = 2;
    reject(declaration(owners), /owner 2.*must be an object/u);
  });

  it('does not mutate input and returns immutable issues and accepted identities', () => {
    const input = declaration([Object.freeze(owner())]);
    const before = JSON.stringify(input);
    const result = governance.validateRepositoryReviewOwners(Object.freeze(input), profiles);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.issues)).toBe(true);
    expect(Object.isFrozen(result.acceptedProfileIds)).toBe(true);
  });
});
