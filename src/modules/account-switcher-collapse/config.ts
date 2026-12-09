import type { FeatureSettingValue } from '../../core/storage/feature-toggles';
import { isRecord as isPlainObject } from '../../core/utils/types';

export const ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY = 'defaultCollapseMode';
export const ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY = 'collapsePolicyJson';
export const ACCOUNT_SWITCHER_COLLAPSE_POLICY_SCHEMA = 1;

export type AccountSwitcherCollapseDefaultMode =
  | 'current-context'
  | 'all-collapsed'
  | 'favorites-open'
  | 'all-expanded';

export type AccountSwitcherCollapseSectionState = 'collapsed' | 'expanded';

export type AccountSwitcherCollapsePolicyConfigV1 = {
  myRoles?: Partial<{
    currentBucket: AccountSwitcherCollapseSectionState;
    favoriteGroups: AccountSwitcherCollapseSectionState;
    nonFavoriteGroups: AccountSwitcherCollapseSectionState;
  }>;
  popover?: Partial<{
    currentRelatedAccounts: AccountSwitcherCollapseSectionState;
    currentRoles: AccountSwitcherCollapseSectionState;
    favoriteGroups: AccountSwitcherCollapseSectionState;
    nonFavoriteGroups: AccountSwitcherCollapseSectionState;
    otherAccounts: AccountSwitcherCollapseSectionState;
  }>;
  schemaVersion: typeof ACCOUNT_SWITCHER_COLLAPSE_POLICY_SCHEMA;
};

export type ResolvedAccountSwitcherCollapsePolicy = {
  defaultMode: AccountSwitcherCollapseDefaultMode;
  myRoles: {
    currentBucket: AccountSwitcherCollapseSectionState;
    favoriteGroups: AccountSwitcherCollapseSectionState;
    nonFavoriteGroups: AccountSwitcherCollapseSectionState;
  };
  overrides: {
    myRoles: NonNullable<AccountSwitcherCollapsePolicyConfigV1['myRoles']>;
    popover: NonNullable<AccountSwitcherCollapsePolicyConfigV1['popover']>;
  };
  popover: {
    currentRelatedAccounts: AccountSwitcherCollapseSectionState;
    currentRoles: AccountSwitcherCollapseSectionState;
    favoriteGroups: AccountSwitcherCollapseSectionState;
    nonFavoriteGroups: AccountSwitcherCollapseSectionState;
    otherAccounts: AccountSwitcherCollapseSectionState;
  };
};

const DEFAULT_COLLAPSE_MODE: AccountSwitcherCollapseDefaultMode = 'current-context';

function normalizeDefaultMode(value: unknown): AccountSwitcherCollapseDefaultMode {
  return value === 'all-collapsed' ||
    value === 'favorites-open' ||
    value === 'all-expanded' ||
    value === 'current-context'
    ? value
    : DEFAULT_COLLAPSE_MODE;
}

function normalizeSectionState(value: unknown): AccountSwitcherCollapseSectionState | undefined {
  return value === 'collapsed' || value === 'expanded' ? value : undefined;
}

function normalizePopoverPolicy(value: unknown): NonNullable<AccountSwitcherCollapsePolicyConfigV1['popover']> {
  if (!isPlainObject(value)) return {};

  return {
    currentRelatedAccounts: normalizeSectionState(value.currentRelatedAccounts),
    currentRoles: normalizeSectionState(value.currentRoles),
    favoriteGroups: normalizeSectionState(value.favoriteGroups),
    nonFavoriteGroups: normalizeSectionState(value.nonFavoriteGroups),
    otherAccounts: normalizeSectionState(value.otherAccounts),
  };
}

function normalizeMyRolesPolicy(value: unknown): NonNullable<AccountSwitcherCollapsePolicyConfigV1['myRoles']> {
  if (!isPlainObject(value)) return {};

  return {
    currentBucket: normalizeSectionState(value.currentBucket),
    favoriteGroups: normalizeSectionState(value.favoriteGroups),
    nonFavoriteGroups: normalizeSectionState(value.nonFavoriteGroups),
  };
}

export function normalizeAccountSwitcherCollapsePolicyJson(value: unknown): AccountSwitcherCollapsePolicyConfigV1 | null {
  if (!isPlainObject(value)) return null;

  const schemaVersion =
    value.schemaVersion === undefined
      ? ACCOUNT_SWITCHER_COLLAPSE_POLICY_SCHEMA
      : Number(value.schemaVersion);
  if (schemaVersion !== ACCOUNT_SWITCHER_COLLAPSE_POLICY_SCHEMA) return null;

  return {
    myRoles: normalizeMyRolesPolicy(value.myRoles),
    popover: normalizePopoverPolicy(value.popover),
    schemaVersion: ACCOUNT_SWITCHER_COLLAPSE_POLICY_SCHEMA,
  };
}

export function parseAccountSwitcherCollapsePolicyJson(value: FeatureSettingValue | unknown): AccountSwitcherCollapsePolicyConfigV1 | null {
  if (!value) return null;
  if (isPlainObject(value)) return normalizeAccountSwitcherCollapsePolicyJson(value);
  if (typeof value !== 'string' || !value.trim()) return null;

  try {
    return normalizeAccountSwitcherCollapsePolicyJson(JSON.parse(value));
  } catch {
    return null;
  }
}

function createPolicyForMode(defaultMode: AccountSwitcherCollapseDefaultMode): ResolvedAccountSwitcherCollapsePolicy {
  if (defaultMode === 'all-collapsed') {
    return {
      defaultMode,
      myRoles: {
        currentBucket: 'collapsed',
        favoriteGroups: 'collapsed',
        nonFavoriteGroups: 'collapsed',
      },
      overrides: { myRoles: {}, popover: {} },
      popover: {
        currentRelatedAccounts: 'collapsed',
        currentRoles: 'collapsed',
        favoriteGroups: 'collapsed',
        nonFavoriteGroups: 'collapsed',
        otherAccounts: 'collapsed',
      },
    };
  }

  if (defaultMode === 'favorites-open') {
    return {
      defaultMode,
      myRoles: {
        currentBucket: 'expanded',
        favoriteGroups: 'expanded',
        nonFavoriteGroups: 'collapsed',
      },
      overrides: { myRoles: {}, popover: {} },
      popover: {
        currentRelatedAccounts: 'expanded',
        currentRoles: 'expanded',
        favoriteGroups: 'expanded',
        nonFavoriteGroups: 'collapsed',
        otherAccounts: 'expanded',
      },
    };
  }

  if (defaultMode === 'all-expanded') {
    return {
      defaultMode,
      myRoles: {
        currentBucket: 'expanded',
        favoriteGroups: 'expanded',
        nonFavoriteGroups: 'expanded',
      },
      overrides: { myRoles: {}, popover: {} },
      popover: {
        currentRelatedAccounts: 'expanded',
        currentRoles: 'expanded',
        favoriteGroups: 'expanded',
        nonFavoriteGroups: 'expanded',
        otherAccounts: 'expanded',
      },
    };
  }

  return {
    defaultMode,
    myRoles: {
      currentBucket: 'expanded',
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'collapsed',
    },
    overrides: { myRoles: {}, popover: {} },
    popover: {
      currentRelatedAccounts: 'expanded',
      currentRoles: 'expanded',
      favoriteGroups: 'expanded',
      nonFavoriteGroups: 'collapsed',
      otherAccounts: 'collapsed',
    },
  };
}

export function resolveAccountSwitcherCollapsePolicy(
  settings: Record<string, FeatureSettingValue> | undefined,
): ResolvedAccountSwitcherCollapsePolicy {
  const defaultMode = normalizeDefaultMode(settings?.[ACCOUNT_SWITCHER_COLLAPSE_DEFAULT_MODE_SETTING_KEY]);
  const policy = createPolicyForMode(defaultMode);
  const advanced = parseAccountSwitcherCollapsePolicyJson(settings?.[ACCOUNT_SWITCHER_COLLAPSE_POLICY_JSON_SETTING_KEY]);
  if (!advanced) return policy;

  const popover = advanced.popover ?? {};
  const myRoles = advanced.myRoles ?? {};

  return {
    defaultMode,
    myRoles: {
      currentBucket: myRoles.currentBucket ?? policy.myRoles.currentBucket,
      favoriteGroups: myRoles.favoriteGroups ?? policy.myRoles.favoriteGroups,
      nonFavoriteGroups: myRoles.nonFavoriteGroups ?? policy.myRoles.nonFavoriteGroups,
    },
    overrides: { myRoles, popover },
    popover: {
      currentRelatedAccounts: popover.currentRelatedAccounts ?? policy.popover.currentRelatedAccounts,
      currentRoles: popover.currentRoles ?? policy.popover.currentRoles,
      favoriteGroups: popover.favoriteGroups ?? policy.popover.favoriteGroups,
      nonFavoriteGroups: popover.nonFavoriteGroups ?? policy.popover.nonFavoriteGroups,
      otherAccounts: popover.otherAccounts ?? policy.popover.otherAccounts,
    },
  };
}
