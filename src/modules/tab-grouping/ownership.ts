import type { BrowserSessionStorageArea } from '../../core/storage/browser-session-storage';
import { isRecord } from '../../core/utils/types';
import { isTabGroupingGroupColor } from './storage-data';

export const TAB_GROUPING_OWNERSHIP_STORAGE_KEY = 'nsp.tabGrouping.ownership.v1';
export const TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY = 'nsp.tabGrouping.ownership.v2';
export const TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY = 'nsp.tabGrouping.optOuts.v1';

export type TabGroupingGroupColor =
  | 'grey'
  | 'blue'
  | 'red'
  | 'yellow'
  | 'green'
  | 'pink'
  | 'purple'
  | 'cyan'
  | 'orange';

export interface OwnedTabGroup {
  bucketKey: string;
  expectedColor: TabGroupingGroupColor;
  expectedTitle: string;
  groupId: number;
  windowId: number;
}

export interface OwnedTabAssignment {
  groupId: number;
  tabId: number;
}

/**
 * A tab the user explicitly removed from a RaccoDeck-owned group. The browser
 * session owns tab ids, so this opt-out naturally expires with the session and
 * does not affect a newly opened tab.
 */
export interface TabGroupingManualOptOut {
  tabId: number;
  windowId: number;
}

export interface TabGroupingOwnershipState {
  assignments: OwnedTabAssignment[];
  groups: OwnedTabGroup[];
  /**
   * Session-scoped tombstones for tabs explicitly removed from a RaccoDeck
   * group. Optional for backwards compatibility with version-1 ledgers.
   */
  manualOptOuts?: TabGroupingManualOptOut[];
  /**
   * Cleanup was requested but has not completed. Keep the exact ownership
   * claims until a later grant can validate and clean them without adopting
   * groups by title.
   */
  pendingCleanup?: true;
  version: 1;
}


const MAX_OWNED_GROUPS = 1_000;
const MAX_OWNED_ASSIGNMENTS = 10_000;
const MAX_MANUAL_OPT_OUTS = 10_000;

function emptyState(): TabGroupingOwnershipState {
  return { assignments: [], groups: [], version: 1 };
}

function isNonNegativeInteger(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0;
}

function isBoundedString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160;
}

export function sanitizeTabGroupingOwnershipState(
  value: unknown,
): TabGroupingOwnershipState {
  if (!isRecord(value) || value.version !== 1) return emptyState();
  if (value.pendingCleanup !== undefined && value.pendingCleanup !== true) {
    return emptyState();
  }
  if (!Array.isArray(value.groups) || value.groups.length > MAX_OWNED_GROUPS) {
    return emptyState();
  }
  if (
    !Array.isArray(value.assignments)
    || value.assignments.length > MAX_OWNED_ASSIGNMENTS
  ) {
    return emptyState();
  }
  if (
    value.manualOptOuts !== undefined
    && (
      !Array.isArray(value.manualOptOuts)
      || value.manualOptOuts.length > MAX_MANUAL_OPT_OUTS
    )
  ) {
    return emptyState();
  }

  const groups: OwnedTabGroup[] = [];
  const groupIds = new Set<number>();
  for (const candidate of value.groups) {
    if (
      !isRecord(candidate)
      || !isNonNegativeInteger(candidate.groupId)
      || !isNonNegativeInteger(candidate.windowId)
      || !isBoundedString(candidate.bucketKey)
      || !isBoundedString(candidate.expectedTitle)
      || !isTabGroupingGroupColor(candidate.expectedColor)
      || groupIds.has(candidate.groupId)
    ) {
      return emptyState();
    }
    groupIds.add(candidate.groupId);
    groups.push({
      bucketKey: candidate.bucketKey,
      expectedColor: candidate.expectedColor as TabGroupingGroupColor,
      expectedTitle: candidate.expectedTitle,
      groupId: candidate.groupId,
      windowId: candidate.windowId,
    });
  }

  const assignments: OwnedTabAssignment[] = [];
  const tabIds = new Set<number>();
  for (const candidate of value.assignments) {
    if (
      !isRecord(candidate)
      || !isNonNegativeInteger(candidate.groupId)
      || !isNonNegativeInteger(candidate.tabId)
      || !groupIds.has(candidate.groupId)
      || tabIds.has(candidate.tabId)
    ) {
      return emptyState();
    }
    tabIds.add(candidate.tabId);
    assignments.push({ groupId: candidate.groupId, tabId: candidate.tabId });
  }

  const manualOptOuts: TabGroupingManualOptOut[] = [];
  const optedOutTabs = new Set<string>();
  for (const candidate of value.manualOptOuts ?? []) {
    const optOutKey = isRecord(candidate)
      ? `${String(candidate.windowId)}:${String(candidate.tabId)}`
      : '';
    const conflictsWithAssignment = isRecord(candidate)
      && assignments.some((assignment) => {
        if (assignment.tabId !== candidate.tabId) return false;
        return groups.find((group) => group.groupId === assignment.groupId)?.windowId
          === candidate.windowId;
      });
    if (
      !isRecord(candidate)
      || !isNonNegativeInteger(candidate.tabId)
      || !isNonNegativeInteger(candidate.windowId)
      || conflictsWithAssignment
      || optedOutTabs.has(optOutKey)
    ) {
      return emptyState();
    }
    optedOutTabs.add(optOutKey);
    manualOptOuts.push({ tabId: candidate.tabId, windowId: candidate.windowId });
  }

  return {
    assignments,
    groups,
    ...(manualOptOuts.length > 0 ? { manualOptOuts } : {}),
    ...(value.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    version: 1,
  };
}

function cloneState(state: TabGroupingOwnershipState): TabGroupingOwnershipState {
  return {
    assignments: state.assignments.map((assignment) => ({ ...assignment })),
    groups: state.groups.map((group) => ({ ...group })),
    ...(state.manualOptOuts?.length
      ? { manualOptOuts: state.manualOptOuts.map((optOut) => ({ ...optOut })) }
      : {}),
    ...(state.pendingCleanup === true ? { pendingCleanup: true as const } : {}),
    version: 1,
  };
}

/**
 * Persists native ownership claims locally across browser restarts while
 * keeping explicit per-tab opt-outs scoped to the current browser session.
 * When durable storage is unavailable, the legacy session ledger remains the
 * fail-safe fallback and groups are never adopted by title alone.
 */
export class TabGroupingOwnershipStore {
  private loaded = false;
  private state = emptyState();

  constructor(
    private readonly sessionStore?: BrowserSessionStorageArea,
    private readonly durableStore?: BrowserSessionStorageArea,
  ) {}

  async read(): Promise<TabGroupingOwnershipState> {
    if (!this.loaded) {
      this.loaded = true;
      if (this.durableStore) {
        try {
          const [durable, rawSession] = await Promise.all([
            this.durableStore.get(TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY),
            this.sessionStore?.get([
              TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
              TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY,
            ]) ?? Promise.resolve({}),
          ]);
          const session = rawSession as Record<string, unknown>;
          const persisted = durable[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY];
          if (isRecord(persisted) && persisted.version === 2) {
            this.state = sanitizeTabGroupingOwnershipState({
              assignments: persisted.assignments,
              groups: persisted.groups,
              manualOptOuts: session[TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY],
              pendingCleanup: persisted.pendingCleanup,
              version: 1,
            });
          } else {
            this.state = sanitizeTabGroupingOwnershipState(
              session[TAB_GROUPING_OWNERSHIP_STORAGE_KEY],
            );
          }
        } catch {
          this.state = emptyState();
        }
      } else if (this.sessionStore) {
        try {
          const stored = await this.sessionStore.get(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
          this.state = sanitizeTabGroupingOwnershipState(stored[TAB_GROUPING_OWNERSHIP_STORAGE_KEY]);
        } catch {
          this.state = emptyState();
        }
      }
    }
    return cloneState(this.state);
  }

  async write(
    value: TabGroupingOwnershipState,
    options: { requirePersistence?: boolean } = {},
  ): Promise<void> {
    this.loaded = true;
    const nextState = sanitizeTabGroupingOwnershipState(value);
    this.state = nextState;
    if (this.durableStore) {
      try {
        await Promise.all([
          this.durableStore.set({
            [TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]: {
              assignments: nextState.assignments,
              groups: nextState.groups,
              ...(nextState.pendingCleanup === true ? { pendingCleanup: true } : {}),
              version: 2,
            },
          }),
          nextState.manualOptOuts?.length
            ? this.sessionStore?.set({
              [TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY]: nextState.manualOptOuts,
            })
            : this.sessionStore?.remove(TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY),
          this.sessionStore?.remove(TAB_GROUPING_OWNERSHIP_STORAGE_KEY),
        ]);
        return;
      } catch {
        if (options.requirePersistence) {
          await this.clear();
          throw new Error('Unable to persist the tab-grouping ownership reduction.');
        }
        return;
      }
    }
    if (!this.sessionStore) return;
    try {
      await this.sessionStore.set({
        [TAB_GROUPING_OWNERSHIP_STORAGE_KEY]: cloneState(nextState),
      });
    } catch {
      if (options.requirePersistence) {
        // A stale on-disk ownership claim is more dangerous than losing all
        // ownership. Tombstone the complete ledger and abort the operation so
        // callers cannot rebuild from their now-stale local snapshot.
        await this.clear();
        throw new Error('Unable to persist the tab-grouping ownership reduction.');
      }
      // Additions may safely fall back to memory for this worker.
    }
  }

  async clear(): Promise<void> {
    this.loaded = true;
    this.state = emptyState();
    if (this.durableStore) {
      try {
        await Promise.all([
          this.durableStore.remove(TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY),
          this.sessionStore?.remove([
            TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
            TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY,
          ]),
        ]);
        return;
      } catch {
        try {
          await this.durableStore.set({
            [TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]: {
              assignments: [], groups: [], version: 2,
            },
          });
          return;
        } catch {
          throw new Error('Unable to clear the tab-grouping durable ownership ledger.');
        }
      }
    }
    if (!this.sessionStore) return;
    try {
      await this.sessionStore.remove(TAB_GROUPING_OWNERSHIP_STORAGE_KEY);
      return;
    } catch {
      // Fall through to a tombstone write before relying on memory only.
    }
    try {
      await this.sessionStore.set({
        [TAB_GROUPING_OWNERSHIP_STORAGE_KEY]: emptyState(),
      });
    } catch {
      throw new Error('Unable to clear the tab-grouping session ownership ledger.');
    }
  }
}
