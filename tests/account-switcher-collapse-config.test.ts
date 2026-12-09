import { describe, expect, it } from 'vitest';

import {
  ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY,
  ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY,
  parseAccountSwitcherCollapsePolicyJson,
  resolveAccountSwitcherCollapsePolicy,
} from '../src/modules/account-switcher-collapse/config';

describe('account switcher collapse config', () => {
  it('uses current-context defaults when settings are missing', () => {
    const policy = resolveAccountSwitcherCollapsePolicy(undefined);

    expect(policy.defaultMode).toBe('current-context');
    expect(policy.popover).toEqual({
      currentRelatedAccounts: 'expanded',
      currentRoles: 'expanded',
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'collapsed',
      otherAccounts: 'collapsed',
    });
    expect(policy.myRoles).toEqual({
      currentBucket: 'expanded',
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'collapsed',
    });
  });

  it('resolves the four simple default modes', () => {
    expect(
      resolveAccountSwitcherCollapsePolicy({
        [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-collapsed',
      }).popover,
    ).toMatchObject({
      currentRelatedAccounts: 'collapsed',
      currentRoles: 'collapsed',
      otherAccounts: 'collapsed',
    });

    expect(
      resolveAccountSwitcherCollapsePolicy({
        [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'favorites-open',
      }).popover,
    ).toMatchObject({
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'collapsed',
      otherAccounts: 'expanded',
    });

    expect(
      resolveAccountSwitcherCollapsePolicy({
        [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-expanded',
      }).myRoles,
    ).toEqual({
      currentBucket: 'expanded',
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'expanded',
    });
  });

  it('parses valid section-level JSON and ignores unknown fields', () => {
    const parsed = parseAccountSwitcherCollapsePolicyJson(
      JSON.stringify({
        schemaVersion: 1,
        popover: {
          currentRoles: 'collapsed',
          ignored: 'collapsed',
          otherAccounts: 'expanded',
        },
        myRoles: {
          currentBucket: 'collapsed',
          ignored: 'expanded',
        },
      }),
    );

    expect(parsed).toEqual({
      schemaVersion: 1,
      popover: {
        currentRoles: 'collapsed',
        currentRelatedAccounts: undefined,
        favoriteGroups: undefined,
        nonFavoriteGroups: undefined,
        otherAccounts: 'expanded',
      },
      myRoles: {
        currentBucket: 'collapsed',
        favoriteGroups: undefined,
        nonFavoriteGroups: undefined,
      },
    });
  });

  it('ignores invalid JSON and falls back to the simple mode', () => {
    const policy = resolveAccountSwitcherCollapsePolicy({
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-expanded',
      [ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY]: '{',
    });

    expect(policy.defaultMode).toBe('all-expanded');
    expect(policy.popover.otherAccounts).toBe('expanded');
    expect(policy.myRoles.nonFavoriteGroups).toBe('expanded');
  });

  it('lets JSON override the selected simple mode section by section', () => {
    const policy = resolveAccountSwitcherCollapsePolicy({
      [ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]: 'all-collapsed',
      [ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY]: JSON.stringify({
        schemaVersion: 1,
        popover: {
          currentRoles: 'expanded',
          otherAccounts: 'expanded',
        },
        myRoles: {
          currentBucket: 'expanded',
        },
      }),
    });

    expect(policy.popover.currentRoles).toBe('expanded');
    expect(policy.popover.currentRelatedAccounts).toBe('collapsed');
    expect(policy.popover.otherAccounts).toBe('expanded');
    expect(policy.myRoles.currentBucket).toBe('expanded');
    expect(policy.myRoles.favoriteGroups).toBe('collapsed');
  });
});
