import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as governance from '../src/platform/governance';
import { createGovernanceProfileRegistry } from '../src/platform/governance/profiles';
import type { GovernanceProfile } from '../src/platform/governance/types';
import {
  validateCodeOwners,
  validateSecurityContact,
} from '../src/platform/qualification/release-governance';

const REVIEWED_PROFILES: readonly GovernanceProfile[] = Object.freeze([
  Object.freeze({
    id: 'alice-owner',
    displayName: 'Alice Owner',
    kind: 'person',
    verification: 'verified',
    github: 'https://github.com/Alice-Owner/',
  }),
  Object.freeze({
    id: 'security-team',
    displayName: 'Security Team',
    kind: 'team',
    verification: 'verified',
    github: 'example-org/security-team',
  }),
  Object.freeze({
    id: 'organization-owner',
    displayName: 'Organization Owner',
    kind: 'organization',
    verification: 'verified',
    github: 'organization-owner',
  }),
  Object.freeze({
    id: 'pending-owner',
    displayName: 'Pending Owner',
    kind: 'person',
    verification: 'incomplete',
    github: 'pending-owner',
  }),
  Object.freeze({
    id: 'no-github-owner',
    displayName: 'No GitHub Owner',
    kind: 'person',
    verification: 'verified',
  }),
]);

const PROFILE_REGISTRY = createGovernanceProfileRegistry(REVIEWED_PROFILES);
const ACCEPTED_MAINTAINERS = Object.freeze(['alice-owner', 'security-team']);

function securityContact(endpoint: string, ownerProfileId = 'alice-owner') {
  return {
    schemaVersion: 1,
    reviewStatus: 'verified',
    acceptanceStatus: 'accepted',
    ownerProfileId,
    endpoint,
    evidence: 'Maintainer approval recorded in the private review system.',
  };
}

describe('release governance validation', () => {
  describe('CODEOWNERS', () => {
    it('does not manufacture a review owner while the project account is pending', () => {
      const result = governance.validateRepositoryReviewOwners(governance.REPOSITORY_REVIEW_OWNERS);
      expect(result.issues).toEqual(['Repository review owners must be a non-empty array.']);
      expect(result.acceptedProfileIds).toEqual([]);
      expect(validateCodeOwners(readFileSync('CODEOWNERS', 'utf8'), governance.governanceProfileRegistry,
        result.acceptedProfileIds)).toEqual(['CODEOWNERS must define an owner-backed catch-all "*" rule.']);
      expect(validateCodeOwners('* @RaccoDeck', governance.governanceProfileRegistry, [])).not.toEqual([]);
    });

    it.each([
      { scope: 'module-maintainer' },
      { reviewStatus: 'pending' },
      { acceptanceStatus: 'requested' },
      { evidence: '' },
    ])('never accepts a pending or invalid repository assignment for CODEOWNERS: %j', (invalid) => {
      const result = governance.validateRepositoryReviewOwners({
        schemaVersion: 1,
        owners: [{
          profileId: 'alice-owner', scope: 'repository-review', reviewStatus: 'verified',
          acceptanceStatus: 'accepted', evidence: 'Repository scope only.', ...invalid,
        }],
      }, PROFILE_REGISTRY);
      expect(result.issues.length).toBeGreaterThan(0);
      expect(result.acceptedProfileIds).toEqual([]);
      expect(validateCodeOwners('* @Alice-Owner', PROFILE_REGISTRY, result.acceptedProfileIds))
        .toEqual([expect.stringContaining('must resolve to exactly one accepted maintainer')]);
    });

    it('accepts owner-backed rules and an exact catch-all from arrays or registries', () => {
      const source = [
        '# Repository ownership',
        '* @Alice-Owner',
        '/src/platform/ @example-org/security-team @alice-owner',
        '',
      ].join('\n');

      expect(validateCodeOwners(source, REVIEWED_PROFILES, ACCEPTED_MAINTAINERS)).toEqual([]);
      expect(validateCodeOwners(
        source,
        PROFILE_REGISTRY,
        new Set(ACCEPTED_MAINTAINERS),
      )).toEqual([]);
    });

    it('requires an exact catch-all and rejects ownerless cancellation rules', () => {
      const issues = validateCodeOwners([
        '** @alice-owner',
        '/docs/',
        '*',
      ].join('\n'), REVIEWED_PROFILES, ACCEPTED_MAINTAINERS);

      expect(issues).toContain('CODEOWNERS must define an owner-backed catch-all "*" rule.');
      expect(issues.filter((issue) => issue.includes('ownerless cancellation rules'))).toHaveLength(2);
    });

    it('rejects malformed, unresolved, unreviewed, and ineligible owners', () => {
      const issues = validateCodeOwners([
        '* alice-owner',
        '/unknown/ @unknown-owner',
        '/organization/ @organization-owner',
        '/pending/ @pending-owner',
        '/missing-github/ @no-github-owner',
      ].join('\n'), PROFILE_REGISTRY, [
        ...ACCEPTED_MAINTAINERS,
        'organization-owner',
        'pending-owner',
        'no-github-owner',
      ]);

      expect(issues).toContain('CODEOWNERS line 1 has invalid GitHub owner token "alice-owner".');
      expect(issues.filter((issue) => issue.includes('must resolve to exactly one accepted maintainer')))
        .toHaveLength(4);
    });

    it('rejects a verified GitHub profile that has no accepted maintainer role', () => {
      expect(validateCodeOwners(
        '* @alice-owner',
        PROFILE_REGISTRY,
        ['security-team'],
      )).toEqual([
        'CODEOWNERS line 1 owner "@alice-owner" must resolve to exactly one accepted maintainer backed by a verified person or team governance profile with a GitHub identity.',
      ]);
    });
  });

  describe('security contact', () => {
    it('accepts credential-free HTTPS and plain mailto endpoints', () => {
      expect(validateSecurityContact(
        securityContact('https://security.example.com/report'),
        REVIEWED_PROFILES,
      )).toEqual([]);
      expect(validateSecurityContact(
        securityContact('mailto:security@example.com', 'security-team'),
        PROFILE_REGISTRY,
      )).toEqual([]);
      expect(validateSecurityContact(
        securityContact('mailto:security@example.com', 'no-github-owner'),
        REVIEWED_PROFILES,
      )).toEqual([]);
    });

    it('requires the reviewed schema, acceptance, evidence, and eligible owner', () => {
      const issues = validateSecurityContact({
        schemaVersion: 2,
        reviewStatus: 'pending',
        acceptanceStatus: 'requested',
        ownerProfileId: 'organization-owner',
        endpoint: 'https://security.example.com',
        evidence: '   ',
      }, PROFILE_REGISTRY);

      expect(issues).toEqual([
        'Security contact schemaVersion must be exactly 1.',
        'Security contact reviewStatus must be "verified".',
        'Security contact acceptanceStatus must be "accepted".',
        'Security contact evidence must be a non-empty string.',
        'Security contact ownerProfileId must resolve to a verified person or team governance profile.',
      ]);
    });

    it.each([
      'http://security.example.com/report',
      'https://user:password@security.example.com/report',
      'mailto:not-an-address',
      'mailto:security@example.com?subject=report',
      'not a URL',
    ])('rejects unsafe or malformed endpoint %s', (endpoint) => {
      expect(validateSecurityContact(securityContact(endpoint), REVIEWED_PROFILES))
        .toContain(
          'Security contact endpoint must be a valid credential-free HTTPS URL or a valid mailto email address.',
        );
    });

    it.each(['missing-owner', 'pending-owner', 'organization-owner'])(
      'rejects unresolved or ineligible owner profile %s',
      (ownerProfileId) => {
        expect(validateSecurityContact(
          securityContact('mailto:security@example.com', ownerProfileId),
          REVIEWED_PROFILES,
        )).toContain(
          'Security contact ownerProfileId must resolve to a verified person or team governance profile.',
        );
      },
    );
  });
});
