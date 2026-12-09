import { normalizeAccountAliasKey } from './account-switcher-grouping';
import {
  getAccountEnvironmentSortPriority,
  parseAccountEnvironment,
  type ParsedAccountEnvironment,
} from './account-switcher-domain';

export const ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY =
  'nsp.roleAccountSwitcher.accountCatalog.v1';
export const ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_LIMIT = 2_000;

export type RoleAccountSwitcherAccountCatalogEntry = {
  accountId: string;
  capturedAt: number;
  environmentLabel: string;
  groupKey: string;
  groupLabel: string;
  originalLabel: string;
  sortPriority: number;
};

export interface RoleAccountSwitcherCatalogSnapshot {
  capturedAt: number;
  entries: readonly {
    accountId: string | null;
    environment: ParsedAccountEnvironment;
    groupKey: string;
    groupLabel: string;
    kind: string;
    label: string;
  }[];
}

function cleanLabel(value: unknown): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500).trim()
    : '';
}

export function normalizeRoleAccountSwitcherAccountCatalogEntry(
  value: unknown,
): RoleAccountSwitcherAccountCatalogEntry | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<RoleAccountSwitcherAccountCatalogEntry>;
  const accountId = normalizeAccountAliasKey(candidate.accountId);
  const groupKey = cleanLabel(candidate.groupKey).slice(0, 256);
  const groupLabel = cleanLabel(candidate.groupLabel);
  const originalLabel = cleanLabel(candidate.originalLabel);
  const capturedAt = Number(candidate.capturedAt);
  if (!accountId || !groupKey || !groupLabel || !originalLabel || !Number.isFinite(capturedAt) || capturedAt < 0) {
    return null;
  }
  const environment = parseAccountEnvironment(accountId);
  return {
    accountId,
    capturedAt,
    environmentLabel: environment.label,
    groupKey,
    groupLabel,
    originalLabel,
    sortPriority: getAccountEnvironmentSortPriority(environment),
  };
}

export function normalizeRoleAccountSwitcherAccountCatalog(
  value: unknown,
): RoleAccountSwitcherAccountCatalogEntry[] {
  if (!Array.isArray(value)) return [];
  const byAccountId = new Map<string, RoleAccountSwitcherAccountCatalogEntry>();
  for (const rawEntry of value.slice(0, ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_LIMIT)) {
    const entry = normalizeRoleAccountSwitcherAccountCatalogEntry(rawEntry);
    if (entry) byAccountId.set(entry.accountId, entry);
  }
  return Array.from(byAccountId.values());
}

export function isCanonicalRoleAccountSwitcherAccountCatalogEntry(
  value: unknown,
): value is RoleAccountSwitcherAccountCatalogEntry {
  const normalized = normalizeRoleAccountSwitcherAccountCatalogEntry(value);
  return Boolean(normalized) && JSON.stringify(normalized) === JSON.stringify(value);
}

export function createRoleAccountSwitcherAccountCatalog(
  snapshot: RoleAccountSwitcherCatalogSnapshot,
): RoleAccountSwitcherAccountCatalogEntry[] {
  return normalizeRoleAccountSwitcherAccountCatalog(snapshot.entries.flatMap((entry) =>
    entry.kind === 'account' && entry.accountId
      ? [{
          accountId: entry.accountId,
          capturedAt: snapshot.capturedAt,
          environmentLabel: entry.environment.label,
          groupKey: entry.groupKey,
          groupLabel: entry.groupLabel,
          originalLabel: entry.label,
          sortPriority: getAccountEnvironmentSortPriority(entry.environment),
        }]
      : [],
  ));
}
