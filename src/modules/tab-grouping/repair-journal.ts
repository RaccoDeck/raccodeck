import type { BrowserSessionStorageArea } from '../../core/storage/browser-session-storage';
import { isRecord } from '../../core/utils/types';
import type { TabGroupingGroupColor, TabGroupingOwnershipState } from './ownership';
import { parseTabGroupingOwnershipState } from './ownership-state';
import { TabGroupingSessionEpochStore, TAB_GROUPING_SESSION_EPOCH_PATTERN } from './session-epoch';
import { isTabGroupingGroupColor, readTabGroupingDataRecord } from './storage-data';
export { TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY as TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY } from './session-epoch';

/** Kept separate from ownership keys: reducing/clearing claims must not erase intent. */
export const TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY = 'nsp.tabGrouping.repairJournal.v1';

const MAX_GROUPS = 1_000;
const MAX_TABS = 10_000;

export interface TabGroupingRepairConfirmedCounts {
  repairedTabs: number;
  normalizedGroups: number;
  outdatedGroups: number;
}

export interface TabGroupingRepairTarget {
  groupId: number | null;
  bucketKey: string;
  expectedTitle: string;
  expectedColor: TabGroupingGroupColor;
}

export interface TabGroupingRepairPendingInput {
  kind: 'create' | 'join' | 'detach' | 'rename' | 'normalize';
  windowId: number;
  tabIds: number[];
  /** -1 is the browser's ungrouped sentinel, never an owned group id. */
  sourceGroupIds: number[];
  target: TabGroupingRepairTarget | null;
  beforeOwnership: TabGroupingOwnershipState;
}

export type TabGroupingRepairPending = TabGroupingRepairPendingInput & (
  | { phase: 'prepared' }
  | {
    phase: 'acknowledged';
    afterOwnership: TabGroupingOwnershipState;
    /** Only a returned native id; never reconstructed by title/account matching. */
    createdGroupId?: number;
  }
);

export interface TabGroupingRepairJournal {
  version: 1;
  correlationId: string;
  expectedDigest: string;
  detachNonNetSuiteTabs: boolean;
  sessionEpoch: string;
  phase: 'running' | 'complete';
  confirmed: TabGroupingRepairConfirmedCounts;
  /** Last durably acknowledged ownership checkpoint, not guessed native state. */
  ownership: TabGroupingOwnershipState;
  pending: TabGroupingRepairPending | null;
}

export interface TabGroupingRepairJournalBeginInput {
  correlationId: string;
  expectedDigest: string;
  detachNonNetSuiteTabs: boolean;
  sessionEpoch: string;
  beforeOwnership: TabGroupingOwnershipState;
}

export type TabGroupingRepairJournalReadResult =
  | { status: 'absent' }
  | { status: 'valid'; journal: TabGroupingRepairJournal }
  | { status: 'unavailable' }
  | { status: 'invalid' };

function hasOnlyKeys(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

function isId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160;
}

function isCount(value: unknown, maximum: number): value is number {
  return isId(value) && value <= maximum;
}

function parseCounts(value: unknown): TabGroupingRepairConfirmedCounts | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ['repairedTabs', 'normalizedGroups', 'outdatedGroups'])
    || !isCount(value.repairedTabs, MAX_TABS)
    || !isCount(value.normalizedGroups, MAX_GROUPS)
    || !isCount(value.outdatedGroups, MAX_GROUPS)) return null;
  return {
    repairedTabs: value.repairedTabs,
    normalizedGroups: value.normalizedGroups,
    outdatedGroups: value.outdatedGroups,
  };
}

/** Invalid snapshots remain recovery blockers, never valid empty ownership. */
function parseOwnership(value: unknown): TabGroupingOwnershipState | null {
  const parsed = parseTabGroupingOwnershipState(value);
  return parsed.status === 'valid' ? parsed.state : null;
}
function parseTarget(value: unknown): TabGroupingRepairTarget | null {
  if (!isRecord(value) || !hasOnlyKeys(value, ['groupId', 'bucketKey', 'expectedTitle', 'expectedColor'])
    || (value.groupId !== null && !isId(value.groupId)) || !isText(value.bucketKey)
    || !isText(value.expectedTitle) || !isTabGroupingGroupColor(value.expectedColor)) return null;
  return {
    groupId: value.groupId, bucketKey: value.bucketKey, expectedTitle: value.expectedTitle,
    expectedColor: value.expectedColor as TabGroupingGroupColor,
  };
}

function parsePending(value: unknown): TabGroupingRepairPending | null {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'kind', 'windowId', 'tabIds', 'sourceGroupIds', 'target', 'beforeOwnership',
    'phase', 'afterOwnership', 'createdGroupId',
  ]) || !['create', 'join', 'detach', 'rename', 'normalize'].includes(String(value.kind))
    || !isId(value.windowId) || !Array.isArray(value.tabIds) || value.tabIds.length > MAX_TABS
    || (value.tabIds.length === 0 && value.kind !== 'rename')
    || !value.tabIds.every(isId) || new Set(value.tabIds).size !== value.tabIds.length
    || !Array.isArray(value.sourceGroupIds) || value.sourceGroupIds.length > MAX_GROUPS
    || !value.sourceGroupIds.every((id) => id === -1 || isId(id))
    || new Set(value.sourceGroupIds).size !== value.sourceGroupIds.length) return null;
  const beforeOwnership = parseOwnership(value.beforeOwnership);
  const target = value.target === null ? null : parseTarget(value.target);
  if (!beforeOwnership || (value.target !== null && !target)
    || (value.kind === 'detach' ? target !== null : !target)
    || (value.kind === 'create' ? target?.groupId !== null
      : value.kind !== 'detach' && !isId(target?.groupId))) return null;
  const input: TabGroupingRepairPendingInput = {
    kind: value.kind as TabGroupingRepairPendingInput['kind'], windowId: value.windowId,
    tabIds: [...value.tabIds], sourceGroupIds: [...value.sourceGroupIds], target, beforeOwnership,
  };
  if (value.phase === 'prepared') {
    if ('afterOwnership' in value || 'createdGroupId' in value) return null;
    return { ...input, phase: 'prepared' };
  }
  const afterOwnership = parseOwnership(value.afterOwnership);
  if (value.phase !== 'acknowledged' || !afterOwnership
    || (value.kind === 'create' ? !isId(value.createdGroupId) : 'createdGroupId' in value)) return null;
  return {
    ...input, phase: 'acknowledged', afterOwnership,
    ...(value.kind === 'create' ? { createdGroupId: value.createdGroupId as number } : {}),
  };
}

/** Strict and bounded; an invalid record remains a recovery blocker. */
export function parseTabGroupingRepairJournal(value: unknown): TabGroupingRepairJournal | null {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'version', 'correlationId', 'expectedDigest', 'detachNonNetSuiteTabs', 'sessionEpoch',
    'phase', 'confirmed', 'ownership', 'pending',
  ]) || value.version !== 1 || typeof value.correlationId !== 'string'
    || !/^nsp_tab_repair_[a-z0-9_-]{8,96}$/i.test(value.correlationId)
    || typeof value.expectedDigest !== 'string' || !/^[a-f0-9]{64}$/i.test(value.expectedDigest)
    || typeof value.detachNonNetSuiteTabs !== 'boolean' || typeof value.sessionEpoch !== 'string'
    || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(value.sessionEpoch) || !['running', 'complete'].includes(String(value.phase))) return null;
  const confirmed = parseCounts(value.confirmed);
  const ownership = parseOwnership(value.ownership);
  const pending = value.pending === null ? null : parsePending(value.pending);
  if (!confirmed || !ownership || (value.pending !== null && !pending)
    || (value.phase === 'complete' && pending)
    || (pending?.kind === 'detach' && !value.detachNonNetSuiteTabs)) return null;
  return {
    version: 1, correlationId: value.correlationId, expectedDigest: value.expectedDigest,
    detachNonNetSuiteTabs: value.detachNonNetSuiteTabs, sessionEpoch: value.sessionEpoch,
    phase: value.phase as TabGroupingRepairJournal['phase'], confirmed, ownership, pending,
  };
}

/**
 * One worker is the writer; the runtime must serialize browser operations too.
 * This helper never invokes native group/tab APIs and never resumes an old plan.
 * Prepared means "may have been dispatched", not "safe to retry". A successful
 * native call must be acknowledged here, then ownership persisted by the caller,
 * then checkpointed. No storage failure is converted into memory-only success.
 */
export class TabGroupingRepairJournalStore {
  private failureLatched = false;
  private transitioning = false;
  private activeCorrelationId: string | undefined;
  private readonly epochStore: TabGroupingSessionEpochStore;

  constructor(
    private readonly durableStore?: BrowserSessionStorageArea,
    sessionStore?: BrowserSessionStorageArea,
    epochStore?: TabGroupingSessionEpochStore,
  ) { this.epochStore = epochStore ?? new TabGroupingSessionEpochStore(sessionStore); }

  get blocked(): boolean { return this.failureLatched || this.epochStore.blocked; }

  async read(): Promise<TabGroupingRepairJournalReadResult> {
    if (!this.durableStore) {
      this.failureLatched = true;
      return { status: 'unavailable' };
    }
    try {
      const stored = readTabGroupingDataRecord(
        await this.durableStore.get(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY),
        [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY],
      );
      if (!stored) {
        this.failureLatched = true;
        return { status: 'invalid' };
      }
      const raw = stored[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY];
      if (raw === undefined) return { status: 'absent' };
      const journal = parseTabGroupingRepairJournal(raw);
      if (!journal) {
        this.failureLatched = true;
        return { status: 'invalid' };
      }
      return { status: 'valid', journal };
    } catch {
      this.failureLatched = true;
      return { status: 'unavailable' };
    }
  }

  /** Establish only without existing intent; recovery verifies and never recreates an epoch. */
  async getSessionEpoch(): Promise<string> {
    try {
      const current = await this.read();
      if (current.status === 'valid') {
        await this.epochStore.verify(current.journal.sessionEpoch);
        return current.journal.sessionEpoch;
      }
      if (current.status !== 'absent' || this.blocked) throw new Error('Existing repair session is uncertain.');
      return await this.epochStore.establish();
    } catch {
      this.failureLatched = true;
      throw new Error('Unable to establish the tab-grouping repair session.');
    }
  }

  private async transition(action: () => Promise<void>, recovery = false): Promise<void> {
    if (this.transitioning) throw new Error('A repair journal transition is already pending.');
    if (this.blocked && !recovery) throw new Error('Tab-grouping repair persistence is uncertain.');
    this.transitioning = true;
    try { await action(); } finally { this.transitioning = false; }
  }

  private async persist(value: TabGroupingRepairJournal): Promise<void> {
    const journal = parseTabGroupingRepairJournal(value);
    if (!journal) throw new Error('Invalid tab-grouping repair journal transition.');
    try {
      if (!this.durableStore) throw new Error('Durable storage unavailable.');
      await this.epochStore.verify(journal.sessionEpoch);
      await this.durableStore.set({ [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]: journal });
      // Read back through the storage adapter, never an optimistic memory cache.
      const stored = readTabGroupingDataRecord(
        await this.durableStore.get(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY),
        [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY],
      );
      const confirmed = parseTabGroupingRepairJournal(stored?.[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
      if (!confirmed || JSON.stringify(confirmed) !== JSON.stringify(journal)) throw new Error('Unconfirmed journal write.');
      await this.epochStore.verify(journal.sessionEpoch);
    } catch {
      this.failureLatched = true;
      throw new Error('Unable to persist the tab-grouping repair journal.');
    }
  }

  private async active(): Promise<TabGroupingRepairJournal> {
    const state = await this.read();
    if (this.failureLatched || state.status !== 'valid' || state.journal.phase !== 'running'
      || state.journal.correlationId !== this.activeCorrelationId) {
      throw new Error('No active tab-grouping repair in this worker; recovery is read-only.');
    }
    await this.epochStore.verify(state.journal.sessionEpoch);
    return state.journal;
  }

  async begin(input: TabGroupingRepairJournalBeginInput): Promise<void> {
    await this.transition(async () => {
      const current = await this.read();
      if (this.failureLatched || current.status !== 'absent') throw new Error('Existing repair requires read-only recovery.');
      await this.epochStore.verify(input.sessionEpoch);
      await this.persist({
        version: 1, correlationId: input.correlationId, expectedDigest: input.expectedDigest,
        detachNonNetSuiteTabs: input.detachNonNetSuiteTabs, sessionEpoch: input.sessionEpoch,
        phase: 'running', confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
        ownership: input.beforeOwnership, pending: null,
      });
      this.activeCorrelationId = input.correlationId;
    });
  }

  /** Await this before dispatching exactly one native mutation. */
  async prepare(input: TabGroupingRepairPendingInput): Promise<void> {
    await this.transition(async () => {
      const journal = await this.active();
      if (journal.pending) throw new Error('A native repair operation is already pending.');
      await this.persist({ ...journal, pending: { ...input, phase: 'prepared' } });
    });
  }

  /**
   * Current worker only, when the caller knows it has NOT dispatched the native
   * operation. A restored prepared journal is still uncertain and cannot use
   * this transition. Keep the last acknowledged ownership and counts untouched.
   */
  async cancelPrepared(): Promise<void> {
    await this.transition(async () => {
      const journal = await this.active();
      if (journal.pending?.phase !== 'prepared') throw new Error('No prepared native repair operation to cancel.');
      await this.persist({ ...journal, pending: null });
    });
  }

  /** Await this after native acknowledgement and before writing the ownership ledger. */
  async acknowledge(afterOwnership: TabGroupingOwnershipState, createdGroupId?: number): Promise<void> {
    await this.transition(async () => {
      const journal = await this.active();
      if (journal.pending?.phase !== 'prepared') throw new Error('No prepared native repair operation.');
      await this.persist({
        ...journal,
        pending: {
          ...journal.pending, phase: 'acknowledged', afterOwnership,
          ...(createdGroupId !== undefined ? { createdGroupId } : {}),
        },
      });
    });
  }

  /** Cumulative counts; caller must first durably persist pending.afterOwnership. */
  async checkpoint(confirmed: TabGroupingRepairConfirmedCounts): Promise<void> {
    await this.transition(async () => {
      const journal = await this.active();
      if (journal.pending?.phase !== 'acknowledged') throw new Error('Native repair acknowledgement is missing.');
      const counts = parseCounts(confirmed);
      if (!counts || Object.keys(counts).some((key) =>
        counts[key as keyof typeof counts] < journal.confirmed[key as keyof typeof counts])) {
        throw new Error('Invalid confirmed repair counts.');
      }
      await this.persist({ ...journal, confirmed: counts, ownership: journal.pending.afterOwnership, pending: null });
    });
  }

  /** Retain a completed receipt until explicit recovery/receipt handling clears it. */
  async finish(): Promise<void> {
    await this.transition(async () => {
      const journal = await this.active();
      if (journal.pending) throw new Error('An unresolved native repair operation cannot finish.');
      await this.persist({ ...journal, phase: 'complete' });
      this.activeCorrelationId = undefined;
    });
  }

  /**
   * Explicit caller-only recovery after a fresh read-only reconciliation. This
   * removes this journal alone, never groups, tabs, saved groups or ownership.
   * A prepared operation may be cleared only after the caller durably relinquishes
   * its uncertain claims and records exact per-tab opt-outs. An unknown create's
   * group id must never be inferred or adopted. A different/invalid session must
   * remain blocked; a new browser session can reuse the old numeric native ids.
   */
  async clearAfterRecovery(expectedSessionEpoch: string): Promise<void> {
    await this.transition(async () => {
      try {
        if (!this.durableStore) throw new Error('Durable storage unavailable.');
        await this.epochStore.verify(expectedSessionEpoch);
        const current = await this.read();
        if (current.status !== 'absent'
          && (current.status !== 'valid' || current.journal.sessionEpoch !== expectedSessionEpoch)) {
          throw new Error('Recovery session does not match the current journal.');
        }
        await this.epochStore.verify(expectedSessionEpoch);
        await this.durableStore.remove(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY);
        const stored = readTabGroupingDataRecord(
          await this.durableStore.get(TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY),
          [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY],
        );
        if (!stored || stored[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY] !== undefined) {
          throw new Error('Unconfirmed repair journal removal.');
        }
        await this.epochStore.verify(expectedSessionEpoch);
        this.activeCorrelationId = undefined;
        this.failureLatched = false;
      } catch {
        this.failureLatched = true;
        throw new Error('Unable to clear the tab-grouping repair journal.');
      }
    }, true);
  }
}
