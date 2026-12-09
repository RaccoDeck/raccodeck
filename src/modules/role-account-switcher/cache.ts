import { browser } from 'wxt/browser';
import { isRoleAccountSwitcherSnapshot, type RoleAccountSwitcherSnapshotV3 } from './model';

// The suffix is deliberately presentation-aware: older captures were produced
// while the legacy/native switcher could still contaminate the captured DOM.
export const ROLE_ACCOUNT_SWITCHER_CACHE_KEY = 'nsp.roleAccountSwitcher.snapshots.v3.logout-top-layer-2';
const LEGACY_ROLE_ACCOUNT_SWITCHER_CACHE_KEYS = [
  'nsp.roleAccountSwitcher.snapshots.v3.logout-top-layer-1',
  'nsp.roleAccountSwitcher.snapshots.v2.redwood-context-list-1',
] as const;
export const ROLE_ACCOUNT_SWITCHER_CACHE_MAX_AGE_MS = 15 * 60 * 1_000;
const CACHE_ENTRY_LIMIT = 8;

type SnapshotCache = Record<string, RoleAccountSwitcherSnapshotV3>;
const memoryCache: SnapshotCache = {};

function cacheIdentity(principalFingerprint: string, accountKey: string): string {
  return `${principalFingerprint}:${accountKey.toLowerCase()}`;
}

function sanitizeCache(value: unknown): SnapshotCache {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, snapshot]) => isRoleAccountSwitcherSnapshot(snapshot))
      .slice(-CACHE_ENTRY_LIMIT),
  );
}

async function readCache(): Promise<SnapshotCache> {
  try {
    const result = await browser.storage.session.get(ROLE_ACCOUNT_SWITCHER_CACHE_KEY as any);
    void browser.storage.session.remove([...LEGACY_ROLE_ACCOUNT_SWITCHER_CACHE_KEYS] as any).catch(() => undefined);
    const cache = sanitizeCache((result as Record<string, unknown>)[ROLE_ACCOUNT_SWITCHER_CACHE_KEY]);
    Object.assign(memoryCache, cache);
    return cache;
  } catch {
    return { ...memoryCache };
  }
}

export async function getCachedRoleAccountSnapshot(options: {
  accountKey: string | null;
  now?: number;
  principalFingerprint: string | null;
}): Promise<RoleAccountSwitcherSnapshotV3 | null> {
  if (!options.accountKey || !options.principalFingerprint) return null;
  const cache = await readCache();
  const snapshot = cache[cacheIdentity(options.principalFingerprint, options.accountKey)];
  if (!snapshot || !isRoleAccountSwitcherSnapshot(snapshot)) return null;
  if ((options.now ?? Date.now()) - snapshot.capturedAt > ROLE_ACCOUNT_SWITCHER_CACHE_MAX_AGE_MS) return null;
  return snapshot;
}

export async function getCachedRoleAccountSnapshots(
  now: number = Date.now(),
): Promise<RoleAccountSwitcherSnapshotV3[]> {
  const cache = await readCache();
  return Object.values(cache)
    .filter((snapshot) => now - snapshot.capturedAt <= ROLE_ACCOUNT_SWITCHER_CACHE_MAX_AGE_MS)
    .sort((a, b) => a.capturedAt - b.capturedAt);
}

export async function setCachedRoleAccountSnapshot(
  snapshot: RoleAccountSwitcherSnapshotV3,
  accountKey: string | null,
): Promise<boolean> {
  if (!accountKey || !snapshot.principalFingerprint || !isRoleAccountSwitcherSnapshot(snapshot)) return false;
  const cache = await readCache();
  cache[cacheIdentity(snapshot.principalFingerprint, accountKey)] = snapshot;
  const bounded = Object.fromEntries(
    Object.entries(cache)
      .sort(([, a], [, b]) => a.capturedAt - b.capturedAt)
      .slice(-CACHE_ENTRY_LIMIT),
  );
  Object.keys(memoryCache).forEach((key) => delete memoryCache[key]);
  Object.assign(memoryCache, bounded);
  try {
    await browser.storage.session.set({ [ROLE_ACCOUNT_SWITCHER_CACHE_KEY]: bounded } as any);
  } catch {
    // The in-memory cache remains valid for this content-script lifetime.
  }
  return true;
}

export async function clearRoleAccountSnapshotCache(): Promise<void> {
  Object.keys(memoryCache).forEach((key) => delete memoryCache[key]);
  try {
    await browser.storage.session.remove([
      ROLE_ACCOUNT_SWITCHER_CACHE_KEY,
      ...LEGACY_ROLE_ACCOUNT_SWITCHER_CACHE_KEYS,
    ] as any);
  } catch {
    // Memory cleanup is authoritative for the current runtime.
  }
}
