import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrowserSessionStorageArea } from '../src/core/storage/browser-session-storage';
import {
  TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY,
  TabGroupingOwnershipStore,
  type TabGroupingOwnershipState,
} from '../src/modules/tab-grouping/ownership';
import {
  parseTabGroupingRepairJournal,
  TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY,
  TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY,
  TabGroupingRepairJournalStore,
  type TabGroupingRepairJournal,
  type TabGroupingRepairJournalBeginInput,
  type TabGroupingRepairPendingInput,
} from '../src/modules/tab-grouping/repair-journal';

// Synthetic storage fixtures exercise persistence/acknowledgement boundaries;
// they do not establish native browser group or saved-library behavior.
const EPOCH = '11111111-2222-4333-8444-555555555555';
const NEXT_EPOCH = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const COUNTS = { repairedTabs: 1, normalizedGroups: 0, outdatedGroups: 0 };

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

function storageArea(initial: Record<string, unknown> = {}) {
  const data = clone(initial);
  const storage = {
    get: vi.fn(async (keys?: null | string | string[]): Promise<Record<string, unknown>> => {
      if (typeof keys === 'string') return { [keys]: clone(data[keys]) };
      if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, clone(data[key])]));
      return clone(data);
    }),
    set: vi.fn(async (items: Record<string, unknown>): Promise<void> => { Object.assign(data, clone(items)); }),
    remove: vi.fn(async (keys: string | string[]): Promise<void> => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
    }),
  } satisfies BrowserSessionStorageArea;
  return { data, storage };
}

function emptyOwnership(): TabGroupingOwnershipState {
  return { assignments: [], groups: [], version: 1 };
}

function owned(groupId = 50): TabGroupingOwnershipState {
  return {
    assignments: [{ tabId: 7, groupId }],
    groups: [{ groupId, windowId: 2, bucketKey: '123456:PROD', expectedColor: 'grey', expectedTitle: '123456 - PROD' }],
    version: 1,
  };
}

function beginInput(): TabGroupingRepairJournalBeginInput {
  return {
    correlationId: 'nsp_tab_repair_12345678_1234_4321_abcd_123456789abc',
    expectedDigest: 'a'.repeat(64),
    detachNonNetSuiteTabs: false,
    sessionEpoch: EPOCH,
    beforeOwnership: emptyOwnership(),
  };
}

function createInput(): TabGroupingRepairPendingInput {
  return {
    kind: 'create', windowId: 2, tabIds: [7], sourceGroupIds: [-1], beforeOwnership: emptyOwnership(),
    target: { groupId: null, bucketKey: '123456:PROD', expectedColor: 'grey', expectedTitle: '123456 - PROD' },
  };
}

function journal(): TabGroupingRepairJournal {
  const input = beginInput();
  return {
    version: 1, correlationId: input.correlationId, expectedDigest: input.expectedDigest,
    detachNonNetSuiteTabs: input.detachNonNetSuiteTabs, sessionEpoch: input.sessionEpoch,
    phase: 'running', confirmed: { repairedTabs: 0, normalizedGroups: 0, outdatedGroups: 0 },
    ownership: input.beforeOwnership, pending: null,
  };
}

async function activeStore() {
  const durable = storageArea();
  const session = storageArea({ [TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY]: EPOCH });
  const store = new TabGroupingRepairJournalStore(durable.storage, session.storage);
  await store.begin(beginInput());
  return { durable, session, store };
}

async function readJournal(store: TabGroupingRepairJournalStore): Promise<TabGroupingRepairJournal> {
  const result = await store.read();
  expect(result.status).toBe('valid');
  if (result.status !== 'valid') throw new Error('Expected persisted fixture journal.');
  return result.journal;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('bounded repair journal parsing', () => {
  it('distinguishes absent, valid, unavailable and invalid without overwriting bad storage', async () => {
    const durable = storageArea();
    const store = new TabGroupingRepairJournalStore(durable.storage);
    await expect(store.read()).resolves.toEqual({ status: 'absent' });
    durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY] = journal();
    await expect(store.read()).resolves.toEqual({ status: 'valid', journal: journal() });
    durable.storage.get.mockRejectedValueOnce(new Error('Storage unavailable'));
    await expect(store.read()).resolves.toEqual({ status: 'unavailable' });
    durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY] = { version: 999 };
    await expect(store.read()).resolves.toEqual({ status: 'invalid' });
    expect(store.blocked).toBe(true);
    expect(durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]).toEqual({ version: 999 });
    expect(durable.storage.set).not.toHaveBeenCalled();
    expect(durable.storage.remove).not.toHaveBeenCalled();
    await expect(new TabGroupingRepairJournalStore().read()).resolves.toEqual({ status: 'unavailable' });
  });

  it.each([
    ['unknown field', (value: any) => { value.nativeUrl = 'https://example.invalid'; }],
    ['invalid correlation', (value: any) => { value.correlationId = '123'; }],
    ['invalid digest', (value: any) => { value.expectedDigest = 'g'.repeat(64); }],
    ['invalid session epoch', (value: any) => { value.sessionEpoch = 'old-browser'; }],
    ['negative count', (value: any) => { value.confirmed.repairedTabs = -1; }],
    ['oversized tab count', (value: any) => { value.confirmed.repairedTabs = 10_001; }],
    ['oversized group count', (value: any) => { value.confirmed.normalizedGroups = 1_001; }],
    ['oversized outdated count', (value: any) => { value.confirmed.outdatedGroups = 1_001; }],
    ['fractional count', (value: any) => { value.confirmed.outdatedGroups = 0.5; }],
    ['malformed empty ownership', (value: any) => { value.ownership.version = 9; }],
    ['dangling assignment', (value: any) => { value.ownership.assignments = [{ tabId: 7, groupId: 50 }]; }],
    ['duplicate owned group', (value: any) => { value.ownership = owned(); value.ownership.groups.push(value.ownership.groups[0]); }],
    ['duplicate assigned tab', (value: any) => { value.ownership = owned(); value.ownership.assignments.push(value.ownership.assignments[0]); }],
    ['conflicting opt-out', (value: any) => { value.ownership = owned(); value.ownership.manualOptOuts = [{ tabId: 7, windowId: 2 }]; }],
    ['oversized owned groups', (value: any) => { value.ownership.groups = Array(1_001).fill(owned().groups[0]); }],
    ['oversized owned assignments', (value: any) => { value.ownership.assignments = Array(10_001).fill({ tabId: 7, groupId: 50 }); }],
    ['oversized opt-outs', (value: any) => { value.ownership.manualOptOuts = Array(10_001).fill({ tabId: 8, windowId: 2 }); }],
    ['unsafe native id', (value: any) => { value.ownership = owned(Number.MAX_SAFE_INTEGER + 1); }],
  ])('rejects %s as invalid, not an empty successful journal', (_label, mutate) => {
    const value = journal();
    mutate(value);
    expect(parseTabGroupingRepairJournal(value)).toBeNull();
  });

  it('validates precise pending actions, limits and acknowledgement discriminants', () => {
    const prepared = { ...journal(), pending: { ...createInput(), phase: 'prepared' as const } };
    expect(parseTabGroupingRepairJournal(prepared)?.pending?.phase).toBe('prepared');
    for (const pending of [
      { ...prepared.pending, tabIds: [7, 7] },
      { ...prepared.pending, tabIds: Array(10_001).fill(7) },
      { ...prepared.pending, tabIds: [] },
      { ...prepared.pending, sourceGroupIds: [-1, -1] },
      { ...prepared.pending, sourceGroupIds: [-2] },
      { ...prepared.pending, sourceGroupIds: Array(1_001).fill(-1) },
      { ...prepared.pending, windowId: -1 },
      { ...prepared.pending, target: { ...prepared.pending.target, expectedTitle: 'x'.repeat(161) } },
      { ...prepared.pending, target: { ...prepared.pending.target, expectedColor: 'black' } },
      { ...prepared.pending, target: { ...prepared.pending.target, groupId: 50 } },
      { ...prepared.pending, createdGroupId: 50 },
      { ...prepared.pending, afterOwnership: owned() },
      { ...prepared.pending, phase: 'acknowledged', afterOwnership: owned() },
      { ...prepared.pending, kind: 'join' },
      { ...prepared.pending, kind: 'detach', target: null },
    ]) expect(parseTabGroupingRepairJournal({ ...prepared, pending })).toBeNull();
    expect(parseTabGroupingRepairJournal({ ...prepared, phase: 'complete' })).toBeNull();
    expect(parseTabGroupingRepairJournal({
      ...prepared,
      pending: { ...prepared.pending, phase: 'acknowledged', afterOwnership: owned(), createdGroupId: 50 },
    })?.pending).toMatchObject({ phase: 'acknowledged', createdGroupId: 50 });
    expect(parseTabGroupingRepairJournal({
      ...prepared, detachNonNetSuiteTabs: true,
      pending: { ...prepared.pending, kind: 'detach', target: null },
    })?.pending?.kind).toBe('detach');
  });

  it('returns isolated snapshots and accepts the exact inclusive count bounds', () => {
    const value = journal();
    value.confirmed = { repairedTabs: 10_000, normalizedGroups: 1_000, outdatedGroups: 1_000 };
    value.ownership = owned();
    const parsed = parseTabGroupingRepairJournal(value)!;
    expect(parsed.confirmed).toEqual(value.confirmed);
    parsed.ownership.groups[0]!.expectedTitle = 'Caller changed copy';
    expect(value.ownership.groups[0]!.expectedTitle).toBe('123456 - PROD');
  });

  it('preserves per-window opt-outs through all ownership snapshots', () => {
    const ownership: TabGroupingOwnershipState = {
      ...owned(), manualOptOuts: [{ tabId: 8, windowId: 1 }, { tabId: 8, windowId: 2 }],
    };
    const value: TabGroupingRepairJournal = {
      ...journal(), ownership,
      pending: {
        ...createInput(), beforeOwnership: ownership, phase: 'acknowledged',
        afterOwnership: ownership, createdGroupId: 50,
      },
    };
    expect(parseTabGroupingRepairJournal(value)).toEqual(value);
    for (const invalidOwnership of [
      { ...ownership, manualOptOuts: [{ tabId: 8, windowId: 1 }, { tabId: 8, windowId: 1 }] },
      { ...ownership, manualOptOuts: [{ tabId: 7, windowId: 2 }] },
    ]) {
      expect(parseTabGroupingRepairJournal({ ...value, ownership: invalidOwnership })).toBeNull();
      expect(parseTabGroupingRepairJournal({
        ...value, pending: { ...value.pending, beforeOwnership: invalidOwnership },
      })).toBeNull();
      expect(parseTabGroupingRepairJournal({
        ...value, pending: { ...value.pending, afterOwnership: invalidOwnership },
      })).toBeNull();
    }
  });

  it('rejects malformed ownership descriptors without invoking getters', () => {
    const getter = vi.fn(() => []);
    const ownership = Object.defineProperty(emptyOwnership(), 'groups', { enumerable: true, get: getter });
    expect(parseTabGroupingRepairJournal({ ...journal(), ownership })).toBeNull();
    expect(getter).not.toHaveBeenCalled();
  });
});

describe('repair journal write-ahead transitions', () => {
  it('persists intent before a caller may dispatch, records returned creation id, then checkpoints counts', async () => {
    const { store, durable } = await activeStore();
    let releaseWrite!: () => void;
    durable.storage.set.mockImplementationOnce(async (items) => {
      await new Promise<void>((resolve) => { releaseWrite = resolve; });
      Object.assign(durable.data, clone(items));
    });
    const nativeMutation = vi.fn(async () => 50);
    const dispatch = async () => { await store.prepare(createInput()); return nativeMutation(); };
    const operation = dispatch();
    await vi.waitFor(() => { expect(releaseWrite).toBeTypeOf('function'); });
    expect(nativeMutation).not.toHaveBeenCalled();
    releaseWrite();
    await expect(operation).resolves.toBe(50);
    expect((await readJournal(store)).pending?.phase).toBe('prepared');
    await store.acknowledge(owned(), 50);
    const acknowledged = await readJournal(store);
    expect(acknowledged.pending).toMatchObject({ phase: 'acknowledged', createdGroupId: 50, afterOwnership: owned() });
    expect(acknowledged.confirmed.repairedTabs).toBe(0);
    const ownershipStore = new TabGroupingOwnershipStore(undefined, durable.storage);
    await ownershipStore.write(owned(), { requirePersistence: true });
    await store.checkpoint(COUNTS);
    expect(await readJournal(store)).toMatchObject({ pending: null, ownership: owned(), confirmed: COUNTS });
    await store.finish();
    expect((await readJournal(store)).phase).toBe('complete');
    await expect(store.begin(beginInput())).rejects.toThrow('recovery');
    expect(nativeMutation).toHaveBeenCalledTimes(1);
  });

  it('refuses a second pending operation, early checkpoint, missing creation id and finishing an unknown mutation', async () => {
    const { store } = await activeStore();
    await store.prepare(createInput());
    await expect(store.prepare(createInput())).rejects.toThrow('already pending');
    await expect(store.checkpoint(COUNTS)).rejects.toThrow('acknowledgement');
    await expect(store.acknowledge(owned())).rejects.toThrow('Invalid');
    await expect(store.finish()).rejects.toThrow('unresolved');
    expect((await readJournal(store)).pending).toMatchObject({ phase: 'prepared', target: { groupId: null } });
  });

  it('rejects concurrent transition attempts while the first durable write is unresolved', async () => {
    const { store, durable } = await activeStore();
    let releaseWrite!: () => void;
    durable.storage.set.mockImplementationOnce(async (items) => {
      await new Promise<void>((resolve) => { releaseWrite = resolve; });
      Object.assign(durable.data, clone(items));
    });
    const first = store.prepare(createInput());
    await expect(store.prepare(createInput())).rejects.toThrow('transition is already pending');
    await vi.waitFor(() => { expect(releaseWrite).toBeTypeOf('function'); });
    releaseWrite();
    await first;
    expect((await readJournal(store)).pending?.kind).toBe('create');
  });

  it('requires cumulative, monotone, bounded counts after each acknowledged operation', async () => {
    const { store } = await activeStore();
    await store.prepare(createInput());
    await store.acknowledge(owned(), 50);
    await expect(store.checkpoint({ ...COUNTS, outdatedGroups: 1_001 })).rejects.toThrow('counts');
    await store.checkpoint({ ...COUNTS, outdatedGroups: 1 });
    await store.prepare({ ...createInput(), kind: 'normalize', sourceGroupIds: [50], target: { ...createInput().target!, groupId: 50 }, beforeOwnership: owned() });
    await store.acknowledge(owned());
    await expect(store.checkpoint({ repairedTabs: 0, normalizedGroups: 1, outdatedGroups: 1 })).rejects.toThrow('counts');
    await expect(store.checkpoint({ repairedTabs: 1, normalizedGroups: 1, outdatedGroups: 0 })).rejects.toThrow('counts');
    await store.checkpoint({ repairedTabs: 1, normalizedGroups: 1, outdatedGroups: 1 });
  });

  it.each([false, true])('stops on intent write rejection, including applied-before-rejection=%s', async (applies) => {
    const { store, durable, session } = await activeStore();
    durable.storage.set.mockImplementationOnce(async (items) => {
      if (applies) Object.assign(durable.data, clone(items));
      throw new Error('Acknowledgement lost');
    });
    const nativeMutation = vi.fn();
    await expect((async () => { await store.prepare(createInput()); nativeMutation(); })()).rejects.toThrow('persist');
    expect(nativeMutation).not.toHaveBeenCalled();
    expect(store.blocked).toBe(true);
    await expect(store.prepare(createInput())).rejects.toThrow('uncertain');
    await expect(store.finish()).rejects.toThrow('uncertain');
    expect((await readJournal(store)).pending?.phase ?? null).toBe(applies ? 'prepared' : null);
    const restarted = new TabGroupingRepairJournalStore(durable.storage, session.storage);
    await expect(restarted.prepare(createInput())).rejects.toThrow('read-only');
    expect(nativeMutation).not.toHaveBeenCalled();
  });

  it('treats a resolved storage write without applied data as unconfirmed and latches conservatively', async () => {
    const { store, durable } = await activeStore();
    durable.storage.set.mockResolvedValueOnce(undefined);
    await expect(store.prepare(createInput())).rejects.toThrow('persist');
    expect(store.blocked).toBe(true);
    expect((await readJournal(store)).pending).toBeNull();
    await expect(store.prepare(createInput())).rejects.toThrow('uncertain');
  });

  it.each(['acknowledge', 'checkpoint', 'finish'] as const)('keeps %s applied-before-rejection evidence without allowing another native operation', async (phase) => {
    const { store, durable, session } = await activeStore();
    await store.prepare(createInput());
    if (phase !== 'acknowledge') await store.acknowledge(owned(), 50);
    if (phase === 'finish') await store.checkpoint(COUNTS);
    durable.storage.set.mockImplementationOnce(async (items) => {
      Object.assign(durable.data, clone(items));
      throw new Error('Storage acknowledged too late');
    });
    const transition = phase === 'acknowledge' ? () => store.acknowledge(owned(), 50)
      : phase === 'checkpoint' ? () => store.checkpoint(COUNTS) : () => store.finish();
    await expect(transition()).rejects.toThrow('persist');
    expect(store.blocked).toBe(true);
    await expect(store.prepare(createInput())).rejects.toThrow('uncertain');
    const restarted = new TabGroupingRepairJournalStore(durable.storage, session.storage);
    const persisted = await readJournal(restarted);
    if (phase === 'acknowledge') expect(persisted.pending).toMatchObject({ phase: 'acknowledged', createdGroupId: 50 });
    else expect(persisted.confirmed).toEqual(COUNTS);
    if (phase === 'finish') expect(persisted.phase).toBe('complete');
    await expect(restarted.prepare(createInput())).rejects.toThrow('read-only');
  });

  it('keeps a read failure latched even when a subsequent fresh read succeeds', async () => {
    const { store, durable } = await activeStore();
    durable.storage.get.mockRejectedValueOnce(new Error('Temporarily unavailable'));
    await expect(store.read()).resolves.toEqual({ status: 'unavailable' });
    expect((await readJournal(store)).phase).toBe('running');
    await expect(store.prepare(createInput())).rejects.toThrow('uncertain');
  });
});

describe('cancelling a prepared operation before native dispatch', () => {
  it('persists pending:null without changing acknowledged ownership, counts or independent storage', async () => {
    const { store, durable } = await activeStore();
    await store.prepare(createInput());
    await store.acknowledge(owned(), 50);
    await store.checkpoint(COUNTS);
    durable.data[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY] = owned();
    durable.data.unrelated = { preserved: true };
    await store.prepare({ ...createInput(), tabIds: [8], beforeOwnership: owned() });
    const prepared = await readJournal(store);
    const before = clone(durable.data);
    const writesBefore = durable.storage.set.mock.calls.length;
    const readsBefore = durable.storage.get.mock.calls.length;

    await store.cancelPrepared();

    expect(durable.storage.set.mock.calls.length - writesBefore).toBe(1);
    // One active-journal read and one durable readback, not optimistic success.
    expect(durable.storage.get.mock.calls.length - readsBefore).toBe(2);
    expect(durable.data).toEqual({ ...before, [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]: { ...prepared, pending: null } });
    expect(durable.storage.set).toHaveBeenLastCalledWith({ [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]: { ...prepared, pending: null } });
    expect(store.blocked).toBe(false);
    expect(durable.storage.remove).not.toHaveBeenCalled();
    await store.finish();
    expect(await readJournal(store)).toMatchObject({ phase: 'complete', ownership: owned(), confirmed: COUNTS, pending: null });
  });

  it.each(['absent', 'no-pending', 'acknowledged', 'complete', 'restored', 'correlation', 'epoch'] as const)(
    'refuses %s journals without persisting cancellation', async (condition) => {
      const { store, durable, session } = await activeStore();
      let candidate = store;
      if (condition === 'complete') await store.finish();
      else if (condition !== 'no-pending') await store.prepare(createInput());
      if (condition === 'acknowledged') await store.acknowledge(owned(), 50);
      if (condition === 'restored') candidate = new TabGroupingRepairJournalStore(durable.storage, session.storage);
      if (condition === 'absent') delete durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY];
      if (condition === 'correlation' || condition === 'epoch') {
        const current = await readJournal(store);
        durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY] = condition === 'correlation'
          ? { ...current, correlationId: 'nsp_tab_repair_another_worker' }
          : { ...current, sessionEpoch: NEXT_EPOCH };
      }
      const before = clone(durable.data);
      const writesBefore = durable.storage.set.mock.calls.length;
      await expect(candidate.cancelPrepared()).rejects.toThrow();
      expect(durable.data).toEqual(before);
      expect(durable.storage.set.mock.calls.length).toBe(writesBefore);
      expect(durable.storage.remove).not.toHaveBeenCalled();
      if (condition === 'epoch') expect(store.blocked).toBe(true);
    },
  );

  it('refuses cancellation while prepare is in flight, and serializes a cancellation write', async () => {
    const { store, durable } = await activeStore();
    let releaseWrite!: () => void;
    const pauseWrite = async (items: Record<string, unknown>) => {
      await new Promise<void>((resolve) => { releaseWrite = resolve; });
      Object.assign(durable.data, clone(items));
    };
    durable.storage.set.mockImplementationOnce(pauseWrite);
    const prepare = store.prepare(createInput());
    await expect(store.cancelPrepared()).rejects.toThrow('transition is already pending');
    await vi.waitFor(() => expect(releaseWrite).toBeTypeOf('function'));
    releaseWrite();
    await prepare;

    durable.storage.set.mockImplementationOnce(pauseWrite);
    let cancelled = false;
    const cancellation = store.cancelPrepared().then(() => { cancelled = true; });
    await expect(store.cancelPrepared()).rejects.toThrow('transition is already pending');
    await expect(store.acknowledge(owned(), 50)).rejects.toThrow('transition is already pending');
    await expect(store.finish()).rejects.toThrow('transition is already pending');
    await vi.waitFor(() => expect(durable.storage.set.mock.calls.at(-1)?.[0]).toMatchObject({
      [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]: { pending: null },
    }));
    expect(cancelled).toBe(false);
    expect((await readJournal(store)).pending?.phase).toBe('prepared');
    releaseWrite();
    await cancellation;
    expect((await readJournal(store)).pending).toBeNull();
  });

  it.each([false, true])('does not claim cancellation after a rejected write, including applied=%s', async (applies) => {
    const { store, durable } = await activeStore();
    await store.prepare(createInput());
    const prepared = await readJournal(store);
    durable.storage.set.mockImplementationOnce(async (items) => {
      if (applies) Object.assign(durable.data, clone(items));
      throw new Error('Cancellation acknowledgement lost');
    });
    await expect(store.cancelPrepared()).rejects.toThrow('persist');
    expect(store.blocked).toBe(true);
    expect(await readJournal(store)).toEqual(applies ? { ...prepared, pending: null } : prepared);
    const writesAfterFailure = durable.storage.set.mock.calls.length;
    await expect(store.cancelPrepared()).rejects.toThrow('uncertain');
    await expect(store.finish()).rejects.toThrow('uncertain');
    expect(durable.storage.set.mock.calls.length).toBe(writesAfterFailure);
  });

  it('rejects a no-op storage write and retains prepared evidence behind the failure latch', async () => {
    const { store, durable } = await activeStore();
    await store.prepare(createInput());
    const before = clone(durable.data);
    durable.storage.set.mockResolvedValueOnce(undefined);
    await expect(store.cancelPrepared()).rejects.toThrow('persist');
    expect(durable.data).toEqual(before);
    expect(store.blocked).toBe(true);
    await expect(store.cancelPrepared()).rejects.toThrow('uncertain');
  });

  it('requires successful readback even if the cancellation write was applied', async () => {
    const { store, durable } = await activeStore();
    await store.prepare(createInput());
    const prepared = await readJournal(store);
    durable.storage.get
      .mockResolvedValueOnce({ [TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]: prepared })
      .mockRejectedValueOnce(new Error('Readback unavailable'));
    await expect(store.cancelPrepared()).rejects.toThrow('persist');
    expect(store.blocked).toBe(true);
    expect(await readJournal(store)).toEqual({ ...prepared, pending: null });
    await expect(store.cancelPrepared()).rejects.toThrow('uncertain');
  });
});

describe('repair recovery and browser-session separation', () => {
  it.each(['absent', 'changed'] as const)('does not authorize native dispatch using a cached %s epoch', async (condition) => {
    const { store, durable, session } = await activeStore();
    const before = clone(durable.data);
    const writes = durable.storage.set.mock.calls.length;
    if (condition === 'absent') delete session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY];
    else session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
    const nativeMutation = vi.fn();
    await expect((async () => { await store.prepare(createInput()); nativeMutation(); })()).rejects.toThrow();
    expect(nativeMutation).not.toHaveBeenCalled();
    expect(durable.storage.set).toHaveBeenCalledTimes(writes);
    expect(durable.data).toEqual(before);
    expect(session.storage.set).not.toHaveBeenCalled();
    expect(store.blocked).toBe(true);
  });

  it('retains intent but refuses dispatch if the epoch changes during its persistence', async () => {
    const { store, durable, session } = await activeStore();
    durable.storage.set.mockImplementationOnce(async (items) => {
      Object.assign(durable.data, clone(items));
      session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
    });
    const nativeMutation = vi.fn();
    await expect((async () => { await store.prepare(createInput()); nativeMutation(); })()).rejects.toThrow();
    expect(nativeMutation).not.toHaveBeenCalled();
    expect((await readJournal(store)).pending?.phase).toBe('prepared');
    expect(durable.storage.remove).not.toHaveBeenCalled();
    expect(store.blocked).toBe(true);
  });

  it.each(['absent', 'changed'] as const)('does not erase recovery evidence after an %s epoch', async (condition) => {
    const { store, durable, session } = await activeStore();
    await store.finish();
    if (condition === 'absent') delete session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY];
    else session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
    const before = clone(durable.data);
    await expect(store.clearAfterRecovery(EPOCH)).rejects.toThrow();
    expect(durable.storage.remove).not.toHaveBeenCalled();
    expect(durable.data).toEqual(before);
    expect(session.storage.set).not.toHaveBeenCalled();
    expect(store.blocked).toBe(true);
  });

  it('does not establish a new epoch to rebind an existing journal after browser restart', async () => {
    const { store, durable } = await activeStore();
    await store.prepare(createInput());
    const freshSession = storageArea();
    const restarted = new TabGroupingRepairJournalStore(durable.storage, freshSession.storage);
    await expect(restarted.getSessionEpoch()).rejects.toThrow();
    expect(freshSession.storage.set).not.toHaveBeenCalled();
    expect((await readJournal(restarted)).sessionEpoch).toBe(EPOCH);
    expect(restarted.blocked).toBe(true);
  });

  it('retains prepared unknown creation across worker interruption and never resumes by reading', async () => {
    const { store, durable, session } = await activeStore();
    await store.prepare(createInput());
    const storageBeforeRead = clone(durable.data);
    const restarted = new TabGroupingRepairJournalStore(durable.storage, session.storage);
    expect(await restarted.getSessionEpoch()).toBe(EPOCH);
    expect((await readJournal(restarted)).pending).toMatchObject({ phase: 'prepared', target: { groupId: null } });
    await expect(restarted.begin(beginInput())).rejects.toThrow('recovery');
    await expect(restarted.acknowledge(owned(), 50)).rejects.toThrow('read-only');
    expect(durable.data).toEqual(storageBeforeRead);
  });

  it('generates one session epoch, retains it through worker restart and changes it with a new browser session', async () => {
    const durable = storageArea();
    const session = storageArea();
    const uuid = vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValueOnce(EPOCH).mockReturnValueOnce(NEXT_EPOCH);
    const first = new TabGroupingRepairJournalStore(durable.storage, session.storage);
    await expect(Promise.all([first.getSessionEpoch(), first.getSessionEpoch()])).resolves.toEqual([EPOCH, EPOCH]);
    await first.begin(beginInput());
    await expect(new TabGroupingRepairJournalStore(durable.storage, session.storage).getSessionEpoch()).resolves.toBe(EPOCH);
    const nextSession = storageArea();
    const freshJournal = storageArea();
    expect(await new TabGroupingRepairJournalStore(freshJournal.storage, nextSession.storage).getSessionEpoch()).toBe(NEXT_EPOCH);
    const restartedBrowser = new TabGroupingRepairJournalStore(durable.storage, nextSession.storage);
    expect((await readJournal(restartedBrowser)).sessionEpoch).toBe(EPOCH);
    await expect(restartedBrowser.getSessionEpoch()).rejects.toThrow('session');
    await expect(restartedBrowser.begin(beginInput())).rejects.toThrow('uncertain');
    expect(uuid).toHaveBeenCalledTimes(2);
  });

  it('requires readable, valid and confirmed session storage before creating a journal', async () => {
    const durable = storageArea();
    const missing = new TabGroupingRepairJournalStore(durable.storage);
    await expect(missing.begin(beginInput())).rejects.toThrow('session');
    expect(missing.blocked).toBe(true);
    const invalidSession = storageArea({ [TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY]: 'stale' });
    await expect(new TabGroupingRepairJournalStore(durable.storage, invalidSession.storage).begin(beginInput())).rejects.toThrow('session');
    const rejectedSession = storageArea();
    rejectedSession.storage.set.mockImplementationOnce(async (items) => {
      Object.assign(rejectedSession.data, clone(items));
      throw new Error('Epoch acknowledgement lost');
    });
    const rejected = new TabGroupingRepairJournalStore(durable.storage, rejectedSession.storage);
    await expect(rejected.getSessionEpoch()).rejects.toThrow('session');
    await expect(rejected.begin(beginInput())).rejects.toThrow('uncertain');
    expect(rejected.blocked).toBe(true);
    expect(durable.storage.set).not.toHaveBeenCalled();
  });

  it('cannot lose pending repair evidence when the independent ownership ledger is cleared', async () => {
    const { store, durable, session } = await activeStore();
    await store.prepare(createInput());
    const pending = clone(durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]);
    const ownershipStore = new TabGroupingOwnershipStore(session.storage, durable.storage);
    await ownershipStore.write(owned(), { requirePersistence: true });
    await ownershipStore.clear();
    expect(durable.data[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toBeUndefined();
    expect(durable.data[TAB_GROUPING_REPAIR_JOURNAL_STORAGE_KEY]).toEqual(pending);
    expect(session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY]).toBe(EPOCH);
  });

  it('clears only its own key after explicit recovery and preserves native-library/ownership data', async () => {
    const { store, durable, session } = await activeStore();
    await store.finish();
    durable.data.unrelatedSavedGroupFixture = { title: 'Personal research', saved: true };
    durable.data[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY] = { ...owned(), version: 2 };
    const ownershipBefore = clone(durable.data[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]);
    const restarted = new TabGroupingRepairJournalStore(durable.storage, session.storage);
    await restarted.clearAfterRecovery(EPOCH);
    await expect(restarted.read()).resolves.toEqual({ status: 'absent' });
    expect(durable.storage.remove).toHaveBeenLastCalledWith('nsp.tabGrouping.repairJournal.v1');
    expect(durable.data[TAB_GROUPING_DURABLE_OWNERSHIP_STORAGE_KEY]).toEqual(ownershipBefore);
    expect(durable.data.unrelatedSavedGroupFixture).toEqual({ title: 'Personal research', saved: true });
    expect(session.data[TAB_GROUPING_REPAIR_SESSION_EPOCH_STORAGE_KEY]).toBe(EPOCH);
    expect(restarted.blocked).toBe(false);
  });

  it.each([false, true])('does not clear the in-memory safety latch on uncertain journal removal (applied=%s)', async (applies) => {
    const { store, durable } = await activeStore();
    await store.finish();
    durable.storage.remove.mockImplementationOnce(async (key) => {
      if (applies && typeof key === 'string') delete durable.data[key];
      throw new Error('Removal acknowledgement lost');
    });
    await expect(store.clearAfterRecovery(EPOCH)).rejects.toThrow('clear');
    expect(store.blocked).toBe(true);
    expect((await store.read()).status).toBe(applies ? 'absent' : 'valid');
    await expect(store.begin(beginInput())).rejects.toThrow('uncertain');
    await store.clearAfterRecovery(EPOCH);
    expect(store.blocked).toBe(false);
    await store.begin(beginInput());
  });
});
