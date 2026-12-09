import { sha256Hex } from '../../core/security/hash';
import type { BrowserSessionStorageArea } from '../../core/storage/browser-session-storage';
import type { TabGroupingGroupColor, TabGroupingOwnershipState } from './ownership';
import { parseTabGroupingOwnershipState } from './ownership-state';
import type {
  TabGroupingOwnershipCommitResult,
  TabGroupingOwnershipReceipt,
  TabGroupingOwnershipV3InspectResult,
} from './ownership-v3-store';
import { TAB_GROUPING_SESSION_EPOCH_PATTERN, type TabGroupingSessionEpochStore } from './session-epoch';
import { readTabGroupingDataRecord } from './storage-data';

/** V1 repair evidence is deliberately neither read as V2 nor removed here. */
export const TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY = 'nsp.tabGrouping.mutationJournal.v2';

const MAX_GROUPS = 1_000;
const MAX_TABS = 10_000;
const COLORS = new Set(['grey', 'blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange']);
const SCOPES = new Set(['automatic', 'repair', 'cleanup']);
const KINDS = new Set(['create', 'join', 'detach', 'rename', 'normalize']);
const CORRELATION_PREFIX = 'nsp_tab_mutation_';

export interface TabGroupingMutationConfirmedCounts {
  repairedTabs: number;
  normalizedGroups: number;
  outdatedGroups: number;
}

export interface TabGroupingMutationContext {
  correlationId: string;
  scope: 'automatic' | 'repair' | 'cleanup';
}

export interface TabGroupingMutationTarget {
  groupId: number | null;
  bucketKey: string;
  expectedTitle: string;
  expectedColor: TabGroupingGroupColor;
}

export interface TabGroupingMutationPendingInput {
  kind: 'create' | 'join' | 'detach' | 'rename' | 'normalize';
  windowId: number;
  tabIds: number[];
  /** -1 denotes an ungrouped native tab, never an owned group. */
  sourceGroupIds: number[];
  target: TabGroupingMutationTarget | null;
  beforeOwnership: TabGroupingOwnershipState;
  beforeReceipt: TabGroupingOwnershipReceipt;
}

export type TabGroupingMutationPending = TabGroupingMutationPendingInput & (
  | { phase: 'prepared' }
  | { phase: 'acknowledged'; afterOwnership: TabGroupingOwnershipState; createdGroupId?: number }
);

export interface TabGroupingMutationJournal extends TabGroupingMutationContext {
  version: 2;
  sessionEpoch: string;
  phase: 'running' | 'complete';
  confirmed: TabGroupingMutationConfirmedCounts;
  ownership: TabGroupingOwnershipState;
  ownershipReceipt: TabGroupingOwnershipReceipt;
  pending: TabGroupingMutationPending | null;
}

export type TabGroupingMutationJournalReadResult =
  | { status: 'absent' | 'invalid' | 'unavailable' }
  | { status: 'valid'; journal: TabGroupingMutationJournal };

/** No commit method: an ACK cannot itself grant ownership. */
export interface TabGroupingMutationOwnershipStore {
  readonly blocked: boolean;
  inspect(): Promise<TabGroupingOwnershipV3InspectResult>;
}

/** Opaque by identity: copying these fields does not copy the preparation. */
export interface TabGroupingMutationPreparation {
  readonly correlationId: string;
}

function isId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 0;
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 160;
}

function isCorrelationId(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(CORRELATION_PREFIX)
    && TAB_GROUPING_SESSION_EPOCH_PATTERN.test(value.slice(CORRELATION_PREFIX.length));
}

function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function parseOwnership(value: unknown): TabGroupingOwnershipState | null {
  const result = parseTabGroupingOwnershipState(value);
  return result.status === 'valid' ? result.state : null;
}

function parseReceipt(value: unknown, ownership: TabGroupingOwnershipState): TabGroupingOwnershipReceipt | null {
  const record = readTabGroupingDataRecord(value, ['sessionEpoch', 'revision', 'digest']);
  if (!record || typeof record.sessionEpoch !== 'string' || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(record.sessionEpoch)
    || !Number.isSafeInteger(record.revision) || Number(record.revision) < 1
    || typeof record.digest !== 'string' || !/^[a-f0-9]{64}$/.test(record.digest)
    || record.digest !== sha256Hex(JSON.stringify(ownership))) return null;
  return { sessionEpoch: record.sessionEpoch, revision: record.revision as number, digest: record.digest };
}

function parseSnapshot(value: unknown): TabGroupingOwnershipCommitResult | null {
  const record = readTabGroupingDataRecord(value, ['state', 'receipt']);
  const state = record ? parseOwnership(record.state) : null;
  const receipt = state && record ? parseReceipt(record.receipt, state) : null;
  return state && receipt ? { state, receipt } : null;
}

function parseContext(value: unknown): TabGroupingMutationContext | null {
  const record = readTabGroupingDataRecord(value, ['correlationId', 'scope']);
  if (!record || !isCorrelationId(record.correlationId) || typeof record.scope !== 'string' || !SCOPES.has(record.scope)) return null;
  return { correlationId: record.correlationId, scope: record.scope as TabGroupingMutationContext['scope'] };
}

function parseCounts(value: unknown): TabGroupingMutationConfirmedCounts | null {
  const record = readTabGroupingDataRecord(value, ['repairedTabs', 'normalizedGroups', 'outdatedGroups']);
  if (!record || !isId(record.repairedTabs) || record.repairedTabs > MAX_TABS
    || !isId(record.normalizedGroups) || record.normalizedGroups > MAX_GROUPS
    || !isId(record.outdatedGroups) || record.outdatedGroups > MAX_GROUPS) return null;
  return { repairedTabs: record.repairedTabs, normalizedGroups: record.normalizedGroups, outdatedGroups: record.outdatedGroups };
}

function parseIds(value: unknown, maximum: number, allowUngrouped = false): number[] | null {
  try {
    if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
    const length = Object.getOwnPropertyDescriptor(value, 'length')?.value;
    if (!isId(length) || length > maximum || Reflect.ownKeys(value).length !== length + 1) return null;
    const ids: number[] = [];
    for (let index = 0; index < length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !('value' in descriptor)
        || (!isId(descriptor.value) && !(allowUngrouped && descriptor.value === -1))) return null;
      ids.push(descriptor.value as number);
    }
    return new Set(ids).size === ids.length ? ids : null;
  } catch { return null; }
}

function parseTarget(value: unknown): TabGroupingMutationTarget | null {
  const record = readTabGroupingDataRecord(value, ['groupId', 'bucketKey', 'expectedTitle', 'expectedColor']);
  if (!record || (record.groupId !== null && !isId(record.groupId)) || !isText(record.bucketKey)
    || !isText(record.expectedTitle) || typeof record.expectedColor !== 'string' || !COLORS.has(record.expectedColor)) return null;
  return {
    groupId: record.groupId, bucketKey: record.bucketKey, expectedTitle: record.expectedTitle,
    expectedColor: record.expectedColor as TabGroupingGroupColor,
  };
}

function parsePending(value: unknown, inputOnly = false): TabGroupingMutationPending | TabGroupingMutationPendingInput | null {
  const record = readTabGroupingDataRecord(value, [
    'kind', 'windowId', 'tabIds', 'sourceGroupIds', 'target', 'beforeOwnership', 'beforeReceipt',
    ...(inputOnly ? [] : ['phase', 'afterOwnership', 'createdGroupId']),
  ]);
  if (!record || typeof record.kind !== 'string' || !KINDS.has(record.kind) || !isId(record.windowId)) return null;
  const tabIds = parseIds(record.tabIds, MAX_TABS);
  const sourceGroupIds = parseIds(record.sourceGroupIds, MAX_GROUPS, true);
  const beforeOwnership = parseOwnership(record.beforeOwnership);
  const beforeReceipt = beforeOwnership ? parseReceipt(record.beforeReceipt, beforeOwnership) : null;
  const target = record.target === null ? null : parseTarget(record.target);
  if (!tabIds || (!tabIds.length && record.kind !== 'rename') || !sourceGroupIds || !beforeOwnership || !beforeReceipt
    || (record.kind === 'detach' ? record.target !== null : !target)
    || (record.kind === 'create' ? target?.groupId !== null : record.kind !== 'detach' && !isId(target?.groupId))) return null;
  const input: TabGroupingMutationPendingInput = {
    kind: record.kind as TabGroupingMutationPendingInput['kind'], windowId: record.windowId,
    tabIds, sourceGroupIds, target, beforeOwnership, beforeReceipt,
  };
  if (inputOnly) return input;
  if (record.phase === 'prepared') {
    if ('afterOwnership' in record || 'createdGroupId' in record) return null;
    return { ...input, phase: 'prepared' };
  }
  const afterOwnership = parseOwnership(record.afterOwnership);
  if (record.phase !== 'acknowledged' || !afterOwnership
    || (record.kind === 'create' ? !isId(record.createdGroupId) : 'createdGroupId' in record)) return null;
  return {
    ...input, phase: 'acknowledged', afterOwnership,
    ...(record.kind === 'create' ? { createdGroupId: record.createdGroupId as number } : {}),
  };
}

/** Descriptor-safe and bounded. Malformed/unknown evidence is never an empty journal. */
export function parseTabGroupingMutationJournal(value: unknown): TabGroupingMutationJournal | null {
  try {
    const record = readTabGroupingDataRecord(value, [
      'version', 'correlationId', 'scope', 'sessionEpoch', 'phase', 'confirmed', 'ownership', 'ownershipReceipt', 'pending',
    ]);
    if (!record || record.version !== 2 || !isCorrelationId(record.correlationId)
      || typeof record.scope !== 'string' || !SCOPES.has(record.scope)
      || typeof record.sessionEpoch !== 'string' || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(record.sessionEpoch)
      || (record.phase !== 'running' && record.phase !== 'complete')) return null;
    const ownership = parseOwnership(record.ownership);
    const ownershipReceipt = ownership ? parseReceipt(record.ownershipReceipt, ownership) : null;
    const confirmed = parseCounts(record.confirmed);
    const pending = record.pending === null ? null : parsePending(record.pending) as TabGroupingMutationPending | null;
    if (!ownership || !ownershipReceipt || ownershipReceipt.sessionEpoch !== record.sessionEpoch || !confirmed
      || (record.pending !== null && !pending) || (record.phase === 'complete' && pending)
      || (pending && (!same(pending.beforeOwnership, ownership) || !same(pending.beforeReceipt, ownershipReceipt)))) return null;
    return {
      version: 2, correlationId: record.correlationId, scope: record.scope as TabGroupingMutationContext['scope'],
      sessionEpoch: record.sessionEpoch, phase: record.phase, confirmed, ownership, ownershipReceipt, pending,
    };
  } catch { return null; }
}

/**
 * A single runtime writer must serialize native mutations too. Storage has no CAS:
 * the rereads/receipts detect stale evidence, not an atomic multi-worker lock.
 * Prepared means a native call MAY have happened; never replay it automatically.
 * This store cannot dispatch native APIs, commit ownership, or erase V1 evidence.
 */
export class TabGroupingMutationJournalStore {
  private failureLatched = false;
  private activeCorrelationId: string | undefined;
  private queue: Promise<void> = Promise.resolve();
  private preparation: {
    token: TabGroupingMutationPreparation;
    pending: TabGroupingMutationPendingInput;
    dispatched: boolean;
    cancelling: boolean;
  } | undefined;

  constructor(
    private readonly durableStore: BrowserSessionStorageArea | undefined,
    private readonly epochStore: TabGroupingSessionEpochStore,
    private readonly ownershipStore: TabGroupingMutationOwnershipStore,
  ) {}

  get blocked(): boolean { return this.failureLatched || this.epochStore.blocked; }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async readFresh(): Promise<TabGroupingMutationJournalReadResult> {
    if (!this.durableStore) { this.failureLatched = true; return { status: 'unavailable' }; }
    try {
      const stored = readTabGroupingDataRecord(
        await this.durableStore.get(TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY), [TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY],
      );
      if (stored && stored[TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY] === undefined) return { status: 'absent' };
      const journal = stored ? parseTabGroupingMutationJournal(stored[TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY]) : null;
      if (journal) return { status: 'valid', journal };
      this.failureLatched = true;
      return { status: 'invalid' };
    } catch { this.failureLatched = true; return { status: 'unavailable' }; }
  }

  /** Diagnostics never establish a session or clear an uncertainty latch. */
  read(): Promise<TabGroupingMutationJournalReadResult> {
    return this.enqueue(async () => {
      const result = await this.readFresh();
      if (this.activeCorrelationId && (result.status !== 'valid' || result.journal.correlationId !== this.activeCorrelationId)) {
        this.failureLatched = true;
      }
      return result;
    });
  }

  private assertMutable(): void {
    if (this.blocked) throw new Error('Mutation journal persistence is uncertain.');
  }

  private async requireRunning(): Promise<TabGroupingMutationJournal> {
    this.assertMutable();
    const result = await this.readFresh();
    if (result.status !== 'valid' || !this.activeCorrelationId || result.journal.correlationId !== this.activeCorrelationId
      || result.journal.phase !== 'running') throw new Error('No matching active mutation journal.');
    await this.epochStore.verify(result.journal.sessionEpoch);
    this.assertMutable();
    return result.journal;
  }

  private async requireOwnership(expected: TabGroupingOwnershipCommitResult): Promise<void> {
    const current = await this.ownershipStore.inspect();
    if (this.ownershipStore.blocked || current.status !== 'current'
      || !same(parseSnapshot({ state: current.state, receipt: current.receipt }), expected)) {
      throw new Error('The confirmed ownership snapshot is unavailable or stale.');
    }
  }

  private async requireUnchanged(expected: TabGroupingMutationJournal | null): Promise<void> {
    const current = await this.readFresh();
    if (expected === null ? current.status !== 'absent' : current.status !== 'valid' || !same(current.journal, expected)) {
      throw new Error('Mutation journal evidence changed.');
    }
  }

  private async persist(
    next: TabGroupingMutationJournal,
    expected: TabGroupingMutationJournal | null,
    ownership?: TabGroupingOwnershipCommitResult,
  ): Promise<void> {
    const captured = parseTabGroupingMutationJournal(next);
    if (!captured) throw new Error('Invalid mutation journal transition.');
    const serialized = JSON.stringify(captured);
    try {
      this.assertMutable();
      await this.epochStore.verify(captured.sessionEpoch);
      await this.requireUnchanged(expected);
      if (ownership) await this.requireOwnership(ownership);
      await this.epochStore.verify(captured.sessionEpoch);
      this.assertMutable();
      await this.durableStore!.set({ [TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY]: captured });
      await this.epochStore.verify(captured.sessionEpoch);
      const confirmed = await this.readFresh();
      await this.epochStore.verify(captured.sessionEpoch);
      if (confirmed.status !== 'valid' || JSON.stringify(confirmed.journal) !== serialized) {
        throw new Error('Mutation journal write was not confirmed.');
      }
      if (ownership) await this.requireOwnership(ownership);
      await this.epochStore.verify(captured.sessionEpoch);
    } catch (error) { this.failureLatched = true; throw error; }
  }

  /** Requires an already confirmed V3 snapshot; revision-zero absence is not ownership. */
  begin(snapshot: unknown, context: unknown): Promise<void> {
    const capturedSnapshot = parseSnapshot(snapshot);
    const capturedContext = parseContext(context);
    if (!capturedSnapshot || !capturedContext) return Promise.reject(new Error('Invalid mutation journal begin input.'));
    return this.enqueue(async () => {
      this.assertMutable();
      await this.requireUnchanged(null);
      await this.requireOwnership(capturedSnapshot);
      await this.persist({
        version: 2, ...capturedContext, sessionEpoch: capturedSnapshot.receipt.sessionEpoch, phase: 'running',
        confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
        ownership: capturedSnapshot.state, ownershipReceipt: capturedSnapshot.receipt, pending: null,
      }, null, capturedSnapshot);
      this.activeCorrelationId = capturedContext.correlationId;
    });
  }

  prepare(input: unknown): Promise<TabGroupingMutationPreparation> {
    const captured = parsePending(input, true) as TabGroupingMutationPendingInput | null;
    if (!captured) return Promise.reject(new Error('Invalid mutation preparation.'));
    return this.enqueue(async () => {
      const current = await this.requireRunning();
      if (current.pending || !same(captured.beforeOwnership, current.ownership) || !same(captured.beforeReceipt, current.ownershipReceipt)) {
        throw new Error('Mutation preparation does not match the ownership checkpoint.');
      }
      await this.requireOwnership({ state: captured.beforeOwnership, receipt: captured.beforeReceipt });
      await this.persist({ ...current, pending: { ...captured, phase: 'prepared' } }, current,
        { state: captured.beforeOwnership, receipt: captured.beforeReceipt });
      const token = Object.freeze({ correlationId: current.correlationId });
      this.preparation = { token, pending: captured, dispatched: false, cancelling: false };
      return token;
    });
  }

  /** Call synchronously, after the runtime's final guards and immediately before the native API. */
  markDispatched(token: TabGroupingMutationPreparation): void {
    this.assertMutable();
    if (!this.preparation || this.preparation.token !== token || this.preparation.dispatched
      || this.preparation.cancelling || token.correlationId !== this.activeCorrelationId) {
      throw new Error('No undispatched preparation belongs to this instance.');
    }
    this.preparation.dispatched = true;
  }

  /** Only the preparing caller can attest that it never reached its native dispatch. */
  cancelPrepared(token: TabGroupingMutationPreparation, proof: unknown): Promise<void> {
    const capturedProof = readTabGroupingDataRecord(proof, ['nativeDispatch']);
    const preparation = this.preparation;
    if (!capturedProof || capturedProof.nativeDispatch !== 'not-started' || !preparation
      || preparation.token !== token || preparation.dispatched || preparation.cancelling) {
      return Promise.reject(new Error('Cancellation needs this instance\'s undispatched preparation.'));
    }
    // Reserve immediately: a queued cancellation must not race a synchronous dispatch.
    preparation.cancelling = true;
    return this.enqueue(async () => {
      const current = await this.requireRunning();
      if (this.preparation !== preparation || current.pending?.phase !== 'prepared'
        || !same(current.pending, { ...preparation.pending, phase: 'prepared' })) {
        throw new Error('The prepared mutation changed before cancellation.');
      }
      const snapshot = { state: current.ownership, receipt: current.ownershipReceipt };
      await this.requireOwnership(snapshot);
      await this.persist({ ...current, pending: null }, current, snapshot);
      this.preparation = undefined;
    });
  }

  /** Records only the native ACK. Ownership is a separate, caller-confirmed commit. */
  acknowledge(token: TabGroupingMutationPreparation, afterOwnership: unknown, createdGroupId?: number): Promise<void> {
    const captured = parseOwnership(afterOwnership);
    if (!captured || (createdGroupId !== undefined && !isId(createdGroupId))) {
      return Promise.reject(new Error('Invalid mutation acknowledgement.'));
    }
    return this.enqueue(async () => {
      const current = await this.requireRunning();
      if (!this.preparation || this.preparation.token !== token || !this.preparation.dispatched
        || current.pending?.phase !== 'prepared'
        || !same(current.pending, { ...this.preparation.pending, phase: 'prepared' })
        || (current.pending.kind === 'create' ? createdGroupId === undefined : createdGroupId !== undefined)) {
        throw new Error('No matching prepared mutation.');
      }
      await this.persist({
        ...current,
        pending: { ...current.pending, phase: 'acknowledged', afterOwnership: captured,
          ...(createdGroupId !== undefined ? { createdGroupId } : {}) },
      }, current);
      this.preparation = undefined;
    });
  }

  checkpoint(snapshot: unknown, counts: unknown): Promise<void> {
    const capturedSnapshot = parseSnapshot(snapshot);
    const capturedCounts = parseCounts(counts);
    if (!capturedSnapshot || !capturedCounts) return Promise.reject(new Error('Invalid mutation checkpoint.'));
    return this.enqueue(async () => {
      const current = await this.requireRunning();
      if (current.pending?.phase !== 'acknowledged'
        || current.pending.beforeReceipt.revision === Number.MAX_SAFE_INTEGER
        || capturedSnapshot.receipt.revision !== current.pending.beforeReceipt.revision + 1
        || capturedSnapshot.receipt.sessionEpoch !== current.sessionEpoch
        || !same(capturedSnapshot.state, current.pending.afterOwnership)
        || capturedCounts.repairedTabs < current.confirmed.repairedTabs
        || capturedCounts.normalizedGroups < current.confirmed.normalizedGroups
        || capturedCounts.outdatedGroups < current.confirmed.outdatedGroups) {
        throw new Error('Mutation checkpoint lacks the next acknowledged ownership revision.');
      }
      await this.requireOwnership(capturedSnapshot);
      await this.persist({
        ...current, ownership: capturedSnapshot.state, ownershipReceipt: capturedSnapshot.receipt,
        confirmed: capturedCounts, pending: null,
      }, current, capturedSnapshot);
    });
  }

  finish(): Promise<void> {
    return this.enqueue(async () => {
      const current = await this.requireRunning();
      if (current.pending) throw new Error('A pending mutation cannot be completed.');
      await this.requireOwnership({ state: current.ownership, receipt: current.ownershipReceipt });
      const snapshot = { state: current.ownership, receipt: current.ownershipReceipt };
      const complete = { ...current, phase: 'complete' as const };
      await this.persist(complete, current, snapshot);
      await this.removeConfirmed(complete, snapshot);
    });
  }

  /** Explicit recovery only: the caller reconciles native state before committing V3. */
  clearAfterRecovery(expectedJournal: unknown, beforeSnapshot: unknown, afterSnapshot: unknown): Promise<void> {
    const capturedJournal = parseTabGroupingMutationJournal(expectedJournal);
    const before = parseSnapshot(beforeSnapshot);
    const after = parseSnapshot(afterSnapshot);
    if (!capturedJournal || !before || !after) return Promise.reject(new Error('Invalid recovery confirmation.'));
    return this.enqueue(async () => {
      try {
        const checkpoint = { state: capturedJournal.ownership, receipt: capturedJournal.ownershipReceipt };
        const pending = capturedJournal.pending;
        const isCheckpoint = same(before, checkpoint);
        const isAcknowledgedCommit = pending?.phase === 'acknowledged'
          && checkpoint.receipt.revision < Number.MAX_SAFE_INTEGER
          && before.receipt.revision === checkpoint.receipt.revision + 1
          && before.receipt.sessionEpoch === capturedJournal.sessionEpoch && same(before.state, pending.afterOwnership);
        if ((!isCheckpoint && !isAcknowledgedCommit) || after.receipt.sessionEpoch !== capturedJournal.sessionEpoch
          || (pending
            ? before.receipt.revision === Number.MAX_SAFE_INTEGER || after.receipt.revision !== before.receipt.revision + 1
            : capturedJournal.phase !== 'complete' || !same(after, before))) {
          throw new Error('Recovery confirmation does not match a known journal transition.');
        }
        await this.removeConfirmed(capturedJournal, after);
      } catch (error) { this.failureLatched = true; throw error; }
    });
  }

  private async removeConfirmed(expected: TabGroupingMutationJournal, snapshot: TabGroupingOwnershipCommitResult): Promise<void> {
    try {
      // Explicit confirmed recovery may resolve only this store's write latch.
      await this.epochStore.verify(expected.sessionEpoch);
      await this.requireUnchanged(expected);
      await this.requireOwnership(snapshot);
      await this.requireUnchanged(expected);
      await this.epochStore.verify(expected.sessionEpoch);
      await this.durableStore!.remove(TAB_GROUPING_MUTATION_JOURNAL_STORAGE_KEY);
      await this.epochStore.verify(expected.sessionEpoch);
      const confirmed = await this.readFresh();
      await this.epochStore.verify(expected.sessionEpoch);
      if (confirmed.status !== 'absent') throw new Error('Mutation journal removal was not confirmed.');
      await this.requireOwnership(snapshot);
      await this.epochStore.verify(expected.sessionEpoch);
      this.activeCorrelationId = undefined;
      this.preparation = undefined;
      this.failureLatched = false;
    } catch (error) { this.failureLatched = true; throw error; }
  }
}
