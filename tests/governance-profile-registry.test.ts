import { describe, expect, it } from 'vitest';
import {
  GEORGE_HARRINGTON_PROFILE,
  RACCODECK_MAINTAINER_PROFILE,
} from '../src/core/contributors';
import {
  createGovernanceProfileRegistry,
  getGovernanceProfile,
  GOVERNANCE_PROFILE_IDS,
  governanceProfileRegistry,
} from '../src/platform/governance';

describe('governance profile registry', () => {
  it('keeps collective project attribution separate from a personal review assignment', () => {
    const profile = getGovernanceProfile(GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers);
    expect(profile?.kind).toBe('organization');
    expect(profile?.displayName).toBe('RaccoDeck maintainers');
    expect(profile?.email).toBeUndefined();
    expect(governanceProfileRegistry.profiles).toHaveLength(2);
  });

  it('maps existing public contributor profiles to stable identities', () => {
    expect(governanceProfileRegistry.matchContributor(RACCODECK_MAINTAINER_PROFILE)?.id).toBe(
      GOVERNANCE_PROFILE_IDS.raccoDeckMaintainers,
    );
    expect(governanceProfileRegistry.matchContributor(GEORGE_HARRINGTON_PROFILE)?.id).toBe(
      GOVERNANCE_PROFILE_IDS.georgeHarrington,
    );
    expect(getGovernanceProfile(GOVERNANCE_PROFILE_IDS.georgeHarrington)?.displayName).toBe(
      GEORGE_HARRINGTON_PROFILE.name,
    );
  });

  it('matches GitHub profile variants without assigning governance roles', () => {
    expect(governanceProfileRegistry.matchContributor({
      name: 'Public contributor',
      github: 'https://github.com/Georgeharr1996/',
    })?.id).toBe(GOVERNANCE_PROFILE_IDS.georgeHarrington);
  });

  it('resolves historical maintainer ids, names and GitHub handles to the RaccoDeck profile', () => {
    const current = getGovernanceProfile('raccodeck-maintainers');
    expect(current?.displayName).toBe('RaccoDeck maintainers');
    expect(current?.github).toBe('RaccoDeck');
    expect(getGovernanceProfile('netsuite-powertoys-maintainers')).toBe(current);
    expect(governanceProfileRegistry.profiles.filter((profile) => profile.id === 'raccodeck-maintainers')).toHaveLength(1);

    for (const contributor of [
      { name: 'NetSuite PowerToys maintainers' },
      { name: 'NetSuite PowerToys maintainer' },
      { name: 'Historical project profile', github: 'https://github.com/NetSuite-PowerToys/' },
      { name: 'Historical project profile', github: '@NetSuite-PowerToys' },
      { name: 'Current project profile', github: 'RaccoDeck' },
    ]) {
      expect(governanceProfileRegistry.matchContributor(contributor)).toBe(current);
    }
  });

  it('does not allow a second profile to claim the legacy maintainer id', () => {
    expect(() => createGovernanceProfileRegistry([
      ...governanceProfileRegistry.profiles,
      {
        id: 'netsuite-powertoys-maintainers',
        displayName: 'Unrelated organization',
        kind: 'organization',
        verification: 'incomplete',
      },
    ])).toThrow(/reserved as a RaccoDeck compatibility alias/u);
  });

  it('rejects duplicate stable identities', () => {
    expect(() => createGovernanceProfileRegistry([
      {
        id: 'first-profile',
        displayName: 'First profile',
        kind: 'person',
        verification: 'verified',
        github: 'same-handle',
      },
      {
        id: 'second-profile',
        displayName: 'Second profile',
        kind: 'person',
        verification: 'verified',
        github: 'https://github.com/same-handle',
      },
    ])).toThrow(/belongs to both/u);
  });
});
