import type { BrowserSessionStorageArea } from '../../core/storage/browser-session-storage';
import { readTabGroupingDataRecord } from './storage-data';

// Preserve the existing repair key; ownership and repair share one identity.
export const TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY = 'nsp.tabGrouping.repairEpoch.v1';
export const TAB_GROUPING_SESSION_EPOCH_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export type TabGroupingSessionEpochReadResult =
  | { status: 'valid'; epoch: string }
  | { status: 'absent' }
  | { status: 'invalid' }
  | { status: 'unavailable' };

/**
 * One background writer shares this instance with ownership and repair stores.
 * Serialization is local, not a storage CAS or an inter-worker lock. Reads are
 * always authoritative: suspension retains session storage, a new browser does
 * not. Establish is an explicit prerequisite, never a recovery fallback.
 */
export class TabGroupingSessionEpochStore {
  private queue: Promise<unknown> = Promise.resolve();
  private failureLatched = false;
  private boundEpoch: string | undefined;

  constructor(private readonly sessionStore?: BrowserSessionStorageArea) {}

  get blocked(): boolean { return this.failureLatched; }

  private enqueue<T>(action: () => Promise<T>): Promise<T> {
    const result = this.queue.then(action);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async inspect(): Promise<TabGroupingSessionEpochReadResult> {
    let result: TabGroupingSessionEpochReadResult;
    try {
      if (!this.sessionStore) {
        result = { status: 'unavailable' };
      } else {
        const record = readTabGroupingDataRecord(
          await this.sessionStore.get(TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY),
          [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY],
        );
        const raw = record?.[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY];
        result = !record ? { status: 'invalid' }
          : raw === undefined ? { status: 'absent' }
          : typeof raw === 'string' && TAB_GROUPING_SESSION_EPOCH_PATTERN.test(raw)
            ? { status: 'valid', epoch: raw } : { status: 'invalid' };
      }
    } catch {
      result = { status: 'unavailable' };
    }
    if (result.status === 'invalid' || result.status === 'unavailable'
      || (this.boundEpoch !== undefined && (result.status !== 'valid' || result.epoch !== this.boundEpoch))) {
      this.failureLatched = true;
    }
    return result;
  }

  /** Diagnostic reads never create a key or clear a prior uncertainty latch. */
  read(): Promise<TabGroupingSessionEpochReadResult> { return this.enqueue(() => this.inspect()); }

  establish(): Promise<string> {
    return this.enqueue(async () => {
      if (this.blocked) throw new Error('Tab-grouping session continuity is uncertain.');
      try {
        const current = await this.inspect();
        if (this.blocked) throw new Error('Tab-grouping session continuity is uncertain.');
        if (current.status === 'valid') {
          this.boundEpoch = current.epoch;
          return current.epoch;
        }
        if (current.status !== 'absent' || !this.sessionStore) throw new Error('Session storage unavailable.');
        const epoch = globalThis.crypto.randomUUID();
        if (!TAB_GROUPING_SESSION_EPOCH_PATTERN.test(epoch)) throw new Error('Invalid generated session identity.');
        await this.sessionStore.set({ [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: epoch });
        const confirmed = await this.inspect();
        if (this.blocked || confirmed.status !== 'valid' || confirmed.epoch !== epoch) {
          throw new Error('Unconfirmed session identity.');
        }
        this.boundEpoch = epoch;
        return epoch;
      } catch {
        this.failureLatched = true;
        throw new Error('Unable to establish the tab-grouping session.');
      }
    });
  }

  /** Verify a known identity without ever creating or rotating it. */
  verify(expected: string): Promise<void> {
    return this.enqueue(async () => {
      if (this.blocked) throw new Error('Tab-grouping session continuity is uncertain.');
      const current = await this.inspect();
      if (this.blocked || typeof expected !== 'string' || !TAB_GROUPING_SESSION_EPOCH_PATTERN.test(expected)
        || current.status !== 'valid' || current.epoch !== expected) {
        this.failureLatched = true;
        throw new Error('Tab-grouping session identity is missing, changed or unavailable.');
      }
      this.boundEpoch = expected;
    });
  }
}
