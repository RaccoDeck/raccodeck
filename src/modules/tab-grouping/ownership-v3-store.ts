import { sha256Hex } from '../../core/security/hash';
import type { BrowserSessionStorageArea } from '../../core/storage/browser-session-storage';
import {
  TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY,
  TAB_GROUPING_OWNERSHIP_STORAGE_KEY,
  TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY,
  type TabGroupingOwnershipState,
} from './ownership';
import { parseTabGroupingOwnershipState } from './ownership-state';
import { TAB_GROUPING_SESSION_EPOCH_PATTERN, type TabGroupingSessionEpochStore } from './session-epoch';
import { readTabGroupingDataRecord } from './storage-data';

export const TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY = 'nsp.tabGrouping.ownership.v3';

export interface TabGroupingOwnershipReceipt {
  sessionEpoch: string;
  revision: number;
  digest: string | null;
}

export interface TabGroupingOwnershipEnvelopeV3 {
  version: 3;
  sessionEpoch: string;
  revision: number;
  ownership: TabGroupingOwnershipState;
}

export type TabGroupingOwnershipV3InspectResult =
  | { status: 'absent'; receipt: TabGroupingOwnershipReceipt }
  | { status: 'current'; state: TabGroupingOwnershipState; receipt: TabGroupingOwnershipReceipt }
  | { status: 'legacy'; sources: string[] }
  | { status: 'unbound' | 'invalid' | 'unavailable' };

export interface TabGroupingOwnershipCommitResult {
  state: TabGroupingOwnershipState;
  receipt: TabGroupingOwnershipReceipt;
}

type EpochFailure = { status: 'unbound' | 'invalid' | 'unavailable' };
const DIGEST_PATTERN = /^[a-f0-9]{64}$/;

function parseEnvelope(value: unknown): TabGroupingOwnershipEnvelopeV3 | null {
  const record = readTabGroupingDataRecord(value, ['version', 'sessionEpoch', 'revision', 'ownership']);
  if (!record || record.version !== 3 || typeof record.sessionEpoch !== 'string'
    || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(record.sessionEpoch) || !Number.isSafeInteger(record.revision)
    || Number(record.revision) < 1) return null;
  const parsed = parseTabGroupingOwnershipState(record.ownership);
  if (parsed.status !== 'valid') return null;
  return { version: 3, sessionEpoch: record.sessionEpoch, revision: record.revision as number, ownership: parsed.state };
}

function parseReceipt(value: unknown): TabGroupingOwnershipReceipt | null {
  const record = readTabGroupingDataRecord(value, ['sessionEpoch', 'revision', 'digest']);
  if (!record || typeof record.sessionEpoch !== 'string' || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(record.sessionEpoch)
    || !Number.isSafeInteger(record.revision) || Number(record.revision) < 0
    || (record.revision === 0 ? record.digest !== null
      : typeof record.digest !== 'string' || !DIGEST_PATTERN.test(record.digest))) return null;
  return {
    sessionEpoch: record.sessionEpoch,
    revision: record.revision as number,
    digest: record.digest as string | null,
  };
}

function receiptFor(envelope: TabGroupingOwnershipEnvelopeV3): TabGroupingOwnershipReceipt {
  return {
    sessionEpoch: envelope.sessionEpoch,
    revision: envelope.revision,
    digest: sha256Hex(JSON.stringify(envelope.ownership)),
  };
}

function sameReceipt(left: TabGroupingOwnershipReceipt, right: TabGroupingOwnershipReceipt): boolean {
  return left.sessionEpoch === right.sessionEpoch && left.revision === right.revision && left.digest === right.digest;
}

/**
 * One background writer owns this store and serializes native operations too.
 * Receipts detect stale snapshots; they are not a cross-context storage lock or
 * proof that a native mutation happened. Legacy data and repair intent are never
 * removed. Diagnostic inspection cannot clear an uncertain-write latch.
 */
export class TabGroupingOwnershipV3Store {
  private failureLatched = false;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly durableStore: BrowserSessionStorageArea | undefined,
    private readonly sessionStore: BrowserSessionStorageArea | undefined,
    private readonly epochStore: TabGroupingSessionEpochStore,
  ) {}

  get blocked(): boolean { return this.failureLatched || this.epochStore.blocked; }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async readEpoch(expected?: string): Promise<{ status: 'valid'; epoch: string } | EpochFailure> {
    try {
      const result = await this.epochStore.read();
      if (result.status === 'valid') {
        if (expected === undefined || result.epoch === expected) return result;
        this.failureLatched = true;
        return { status: 'unbound' };
      }
      if (result.status === 'absent') {
        if (expected !== undefined) this.failureLatched = true;
        return { status: 'unbound' };
      }
      this.failureLatched = true;
      return result;
    } catch {
      this.failureLatched = true;
      return { status: 'unavailable' };
    }
  }

  inspect(): Promise<TabGroupingOwnershipV3InspectResult> {
    return this.enqueue(() => this.inspectFresh());
  }

  private async inspectFresh(): Promise<TabGroupingOwnershipV3InspectResult> {
    if (!this.durableStore || !this.sessionStore) {
      this.failureLatched = true;
      return { status: 'unavailable' };
    }
    const epoch = await this.readEpoch();
    if (epoch.status !== 'valid') return epoch;
    try {
      const stored = readTabGroupingDataRecord(
        await this.durableStore.get(TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY),
        [TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY],
      );
      // Capture/parse the returned snapshot before another asynchronous read.
      const present = stored?.[TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY] !== undefined;
      const envelope = present ? parseEnvelope(stored![TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY]) : null;
      const afterRead = await this.readEpoch(epoch.epoch);
      if (afterRead.status !== 'valid') return afterRead;
      if (!stored || (present && !envelope)) {
        this.failureLatched = true;
        return { status: 'invalid' };
      }
      if (envelope) {
        if (envelope.sessionEpoch !== epoch.epoch) {
          this.failureLatched = true;
          return { status: 'unbound' };
        }
        await this.epochStore.verify(epoch.epoch);
        return { status: 'current', state: envelope.ownership, receipt: receiptFor(envelope) };
      }

      const durableLegacy = readTabGroupingDataRecord(
        await this.durableStore.get(TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY),
        [TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY],
      );
      const sources = durableLegacy?.[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY] !== undefined
        ? [TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY] : [];
      const afterDurableLegacy = await this.readEpoch(epoch.epoch);
      if (afterDurableLegacy.status !== 'valid') return afterDurableLegacy;
      if (!durableLegacy) {
        this.failureLatched = true;
        return { status: 'invalid' };
      }
      const sessionKeys = [TAB_GROUPING_OWNERSHIP_STORAGE_KEY, TAB_GROUPING_SESSION_OPT_OUT_STORAGE_KEY];
      const sessionLegacy = readTabGroupingDataRecord(await this.sessionStore.get(sessionKeys), sessionKeys);
      const sessionSources = sessionKeys.filter((key) => sessionLegacy?.[key] !== undefined);
      const afterSessionLegacy = await this.readEpoch(epoch.epoch);
      if (afterSessionLegacy.status !== 'valid') return afterSessionLegacy;
      if (!sessionLegacy) {
        this.failureLatched = true;
        return { status: 'invalid' };
      }
      sources.push(...sessionSources);
      if (sources.length) return { status: 'legacy', sources };
      await this.epochStore.verify(epoch.epoch);
      return { status: 'absent', receipt: { sessionEpoch: epoch.epoch, revision: 0, digest: null } };
    } catch {
      this.failureLatched = true;
      return { status: 'unavailable' };
    }
  }

  commit(next: unknown, expected: unknown): Promise<TabGroupingOwnershipCommitResult> {
    // Defensive capture happens at API entry, not after earlier queued I/O.
    const parsed = parseTabGroupingOwnershipState(next);
    const receipt = parseReceipt(expected);
    if (parsed.status !== 'valid' || !receipt) return Promise.reject(new Error('Invalid ownership commit input.'));
    return this.enqueue(() => this.commitCaptured(parsed.state, receipt));
  }

  private async commitCaptured(
    ownership: TabGroupingOwnershipState,
    expected: TabGroupingOwnershipReceipt,
  ): Promise<TabGroupingOwnershipCommitResult> {
    if (this.blocked) throw new Error('Ownership persistence is uncertain.');
    const current = await this.inspectFresh();
    if (this.blocked || (current.status !== 'absent' && current.status !== 'current')) {
      throw new Error('No current ownership snapshot is available.');
    }
    if (!sameReceipt(current.receipt, expected)) throw new Error('The ownership receipt is stale.');
    if (current.status === 'absent' && (ownership.groups.length || ownership.assignments.length
      || ownership.manualOptOuts?.length || ownership.pendingCleanup === true)) {
      throw new Error('Initial ownership must be an empty snapshot.');
    }
    if (expected.revision === Number.MAX_SAFE_INTEGER) throw new Error('Ownership revision limit reached.');
    const envelope: TabGroupingOwnershipEnvelopeV3 = {
      version: 3, sessionEpoch: expected.sessionEpoch, revision: expected.revision + 1, ownership,
    };
    const serialized = JSON.stringify(envelope);
    try {
      await this.epochStore.verify(expected.sessionEpoch);
      if (this.blocked) throw new Error('Ownership session is unavailable.');
      await this.durableStore!.set({ [TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY]: envelope });
      await this.epochStore.verify(expected.sessionEpoch);
      const stored = readTabGroupingDataRecord(
        await this.durableStore!.get(TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY),
        [TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY],
      );
      const confirmed = stored ? parseEnvelope(stored[TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY]) : null;
      await this.epochStore.verify(expected.sessionEpoch);
      if (!confirmed || JSON.stringify(confirmed) !== serialized) throw new Error('Ownership write was not confirmed.');
      return { state: confirmed.ownership, receipt: receiptFor(confirmed) };
    } catch {
      this.failureLatched = true;
      throw new Error('Unable to confirm ownership persistence.');
    }
  }
}
