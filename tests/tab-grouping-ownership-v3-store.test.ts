import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { BrowserSessionStorageArea } from '../src/core/storage/browser-session-storage';
import type { TabGroupingOwnershipState } from '../src/modules/tab-grouping/ownership';
import {
  TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY,
  TabGroupingOwnershipV3Store,
  type TabGroupingOwnershipReceipt,
} from '../src/modules/tab-grouping/ownership-v3-store';
import {
  TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY,
  TabGroupingSessionEpochStore,
} from '../src/modules/tab-grouping/session-epoch';

// Synthetic storage only: these tests do not establish native tab/group effects.
const KEY = 'nsp.tabGrouping.ownership.v3';
const V2 = 'nsp.tabGrouping.ownership.v2';
const V1 = 'nsp.tabGrouping.ownership.v1';
const OPT_OUTS = 'nsp.tabGrouping.optOuts.v1';
const JOURNAL = 'nsp.tabGrouping.repairJournal.v1';
const EPOCH = '11111111-2222-4333-8444-555555555555';
const NEXT_EPOCH = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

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

function empty(): TabGroupingOwnershipState { return { version: 1, groups: [], assignments: [] }; }

function owned(title = '123456 - PROD'): TabGroupingOwnershipState {
  return {
    version: 1,
    groups: [{ groupId: 50, windowId: 2, bucketKey: '123456:PROD', expectedTitle: title, expectedColor: 'grey' }],
    assignments: [{ groupId: 50, tabId: 7 }],
    manualOptOuts: [{ tabId: 8, windowId: 2 }, { tabId: 8, windowId: 3 }],
  };
}

function envelope(state = owned(), revision = 4, sessionEpoch = EPOCH) {
  return { version: 3, sessionEpoch, revision, ownership: state };
}

// Independent SHA implementation and explicitly ordered canonical fixture.
function receipt(state = owned(), revision = 4, sessionEpoch = EPOCH): TabGroupingOwnershipReceipt {
  return { sessionEpoch, revision, digest: createHash('sha256').update(JSON.stringify(state)).digest('hex') };
}

function setup(
  durableData: Record<string, unknown> = { [KEY]: envelope() },
  sessionData: Record<string, unknown> = { [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: EPOCH },
) {
  const durable = storageArea(durableData);
  const session = storageArea(sessionData);
  const epoch = new TabGroupingSessionEpochStore(session.storage);
  const store = new TabGroupingOwnershipV3Store(durable.storage, session.storage, epoch);
  return { durable, session, epoch, store };
}

function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

describe('strict ownership v3 inspection', () => {
  it('uses the exact v3 key and distinguishes confirmed absence from valid empty ownership', async () => {
    expect(TAB_GROUPING_OWNERSHIP_V3_STORAGE_KEY).toBe(KEY);
    const fixture = setup({});
    await expect(fixture.store.inspect()).resolves.toEqual({
      status: 'absent', receipt: { sessionEpoch: EPOCH, revision: 0, digest: null },
    });
    fixture.durable.data[KEY] = envelope(empty(), 1);
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'current', state: empty(), receipt: receipt(empty(), 1) });
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
    expect(fixture.session.storage.remove).not.toHaveBeenCalled();
  });

  it('returns a defensive current snapshot and an independently expected canonical digest', async () => {
    const reordered = {
      assignments: [{ tabId: 7, groupId: 50 }],
      manualOptOuts: [{ windowId: 2, tabId: 8 }, { windowId: 3, tabId: 8 }],
      groups: [{ expectedColor: 'grey', expectedTitle: '123456 - PROD', bucketKey: '123456:PROD', windowId: 2, groupId: 50 }],
      version: 1,
    };
    const fixture = setup({ [KEY]: { revision: 4, ownership: reordered, sessionEpoch: EPOCH, version: 3 } });
    const result = await fixture.store.inspect();
    expect(result).toEqual({ status: 'current', state: owned(), receipt: receipt() });
    if (result.status !== 'current') throw new Error('Expected a current snapshot.');
    result.state.groups[0].expectedTitle = 'Changed result';
    result.state.manualOptOuts![0].windowId = 99;
    result.receipt.revision = 99;
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'current', state: owned(), receipt: receipt() });
    expect(fixture.durable.data[KEY]).toEqual({ revision: 4, ownership: reordered, sessionEpoch: EPOCH, version: 3 });
  });

  it.each([
    [V2, 'durable', null], [V2, 'durable', { version: 999 }],
    [V1, 'session', { version: 1 }], [OPT_OUTS, 'session', []], [OPT_OUTS, 'session', false],
  ] as const)('keeps present legacy evidence %s (%s) separate from absence', async (key, area, value) => {
    const fixture = setup({});
    (area === 'durable' ? fixture.durable.data : fixture.session.data)[key] = value;
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'legacy', sources: [key] });
    await expect(fixture.store.commit(empty(), { sessionEpoch: EPOCH, revision: 0, digest: null })).rejects.toThrow();
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it('reports all legacy keys without merging claims or rewriting their values', async () => {
    const fixture = setup({ [V2]: { version: 2, groups: [] } }, {
      [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: EPOCH, [V1]: owned(), [OPT_OUTS]: [{ tabId: 8, windowId: 3 }],
    });
    const before = clone({ local: fixture.durable.data, session: fixture.session.data });
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'legacy', sources: [V2, V1, OPT_OUTS] });
    expect({ local: fixture.durable.data, session: fixture.session.data }).toEqual(before);
  });

  it('treats a valid current v3 as authoritative even with retained malformed legacy data', async () => {
    const fixture = setup({ [KEY]: envelope(), [V2]: null }, {
      [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: EPOCH, [V1]: false, [OPT_OUTS]: { invalid: true },
    });
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'current', state: owned(), receipt: receipt() });
    expect(fixture.durable.storage.get).toHaveBeenCalledTimes(1);
    expect(fixture.durable.storage.get).toHaveBeenCalledWith(KEY);
    expect(fixture.session.storage.get.mock.calls.every(([keys]) => keys === TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY)).toBe(true);
  });

  it.each([
    null, false, {}, { ...envelope(), version: 4 }, { ...envelope(), revision: 0 },
    { ...envelope(), revision: Number.MAX_SAFE_INTEGER + 1 }, { ...envelope(), revision: 1.5 },
    { ...envelope(), sessionEpoch: 'old-session' }, { ...envelope(), extra: true },
    { ...envelope(), ownership: { ...owned(), groups: [] } },
  ])('refuses invalid present v3 data without falling back to legacy: %j', async (value) => {
    const fixture = setup({ [KEY]: value, [V2]: { version: 2 } }, {
      [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: EPOCH, [V1]: owned(),
    });
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'invalid' });
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.durable.storage.get).toHaveBeenCalledTimes(1);
    expect(fixture.durable.data[KEY]).toEqual(value);
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
  });

  it.each(['response', 'envelope', 'snapshot'] as const)('does not invoke a getter on the %s', async (location) => {
    const fixture = setup();
    const value = envelope();
    const response = { [KEY]: value };
    const getter = vi.fn(() => { throw new Error('Getter must not execute.'); });
    if (location === 'response') Object.defineProperty(response, KEY, { get: getter });
    else if (location === 'envelope') Object.defineProperty(value, 'ownership', { get: getter });
    else Object.defineProperty(value.ownership, 'groups', { get: getter });
    fixture.durable.storage.get.mockResolvedValueOnce(response);
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'invalid' });
    expect(getter).not.toHaveBeenCalled();
  });

  it('rejects non-plain and unreadable storage responses', async () => {
    const fixture = setup();
    fixture.durable.storage.get.mockResolvedValueOnce(Object.create({ [KEY]: envelope() }));
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'invalid' });
    const unreadable = new Proxy({ [KEY]: envelope() }, {
      // Promise assimilation can read `then`; only schema inspection must fail.
      getPrototypeOf() { throw new Error('Prototype unavailable.'); },
    });
    fixture.durable.storage.get.mockResolvedValueOnce(unreadable);
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'invalid' });
  });

  it('preserves stored evidence when a revoked proxy prevents transport delivery', async () => {
    const fixture = setup();
    const proxy = Proxy.revocable({ [KEY]: envelope() }, {});
    proxy.revoke();
    fixture.durable.storage.get.mockResolvedValueOnce(proxy.proxy);
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unavailable' });
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.durable.data[KEY]).toEqual(envelope());
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
  });

  it('reports missing stores and rejected I/O as unavailable without creating storage', async () => {
    const fixture = setup();
    await expect(new TabGroupingOwnershipV3Store(undefined, fixture.session.storage, fixture.epoch).inspect())
      .resolves.toEqual({ status: 'unavailable' });
    await expect(new TabGroupingOwnershipV3Store(fixture.durable.storage, undefined, fixture.epoch).inspect())
      .resolves.toEqual({ status: 'unavailable' });
    fixture.durable.storage.get.mockRejectedValueOnce(new Error('Read rejected.'));
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unavailable' });
    expect(fixture.store.blocked).toBe(true);
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'current', state: owned(), receipt: receipt() });
    expect(fixture.store.blocked).toBe(true);
    await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow();
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it.each(['durable', 'session'] as const)('never mistakes a failed %s legacy lookup for absence', async (area) => {
    const fixture = setup({});
    if (area === 'durable') {
      const read = fixture.durable.storage.get.getMockImplementation()!;
      fixture.durable.storage.get.mockImplementation(async (keys) => {
        if (keys === V2) throw new Error('Legacy read failed.');
        return read(keys);
      });
    } else {
      const read = fixture.session.storage.get.getMockImplementation()!;
      fixture.session.storage.get.mockImplementation(async (keys) => {
        if (Array.isArray(keys)) throw new Error('Session legacy read failed.');
        return read(keys);
      });
    }
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unavailable' });
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'unbound'], [NEXT_EPOCH, 'unbound'], ['invalid', 'invalid'],
  ] as const)('does not bind stored claims to epoch %s', async (epoch, status) => {
    const fixture = setup({ [KEY]: envelope() }, { [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: epoch });
    await expect(fixture.store.inspect()).resolves.toEqual({ status });
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it('allows only explicit epoch establishment to make fresh absence initializable', async () => {
    const fixture = setup({}, {});
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unbound' });
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
    const epoch = await fixture.epoch.establish();
    const current = await fixture.store.inspect();
    expect(current).toEqual({ status: 'absent', receipt: { sessionEpoch: epoch, revision: 0, digest: null } });
    if (current.status !== 'absent') throw new Error('Expected fresh absence.');
    await expect(fixture.store.commit(empty(), current.receipt)).resolves.toEqual({ state: empty(), receipt: receipt(empty(), 1, epoch) });
  });

  it('keeps an existing unbound ledger blocked even if its raw key later disappears', async () => {
    const fixture = setup({ [KEY]: envelope(owned(), 4, NEXT_EPOCH) });
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unbound' });
    expect(fixture.store.blocked).toBe(true);
    delete fixture.durable.data[KEY];
    const diagnostic = await fixture.store.inspect();
    expect(diagnostic).toEqual({ status: 'absent', receipt: { sessionEpoch: EPOCH, revision: 0, digest: null } });
    expect(fixture.store.blocked).toBe(true);
    if (diagnostic.status !== 'absent') throw new Error('Expected diagnostic absence.');
    await expect(fixture.store.commit(empty(), diagnostic.receipt)).rejects.toThrow('uncertain');
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
  });

  it.each(['absent', 'current'] as const)('rejects epoch deletion during a %s snapshot read', async (kind) => {
    const fixture = setup(kind === 'absent' ? {} : undefined);
    const read = fixture.durable.storage.get.getMockImplementation()!;
    fixture.durable.storage.get.mockImplementationOnce(async (keys) => {
      const response = await read(keys);
      delete fixture.session.data[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY];
      return response;
    });
    await expect(fixture.store.inspect()).resolves.toEqual({ status: 'unbound' });
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it('serializes concurrent first reads without publishing an empty optimistic cache', async () => {
    const fixture = setup();
    const entered = gate(); const release = gate();
    const read = fixture.durable.storage.get.getMockImplementation()!;
    fixture.durable.storage.get.mockImplementationOnce(async (keys) => {
      entered.release(); await release.promise; return read(keys);
    });
    const first = fixture.store.inspect();
    await entered.promise;
    let secondSettled = false;
    const second = fixture.store.inspect().then((result) => { secondSettled = true; return result; });
    await Promise.resolve();
    expect(secondSettled).toBe(false);
    expect(fixture.durable.storage.get).toHaveBeenCalledTimes(1);
    release.release();
    expect(await first).toEqual({ status: 'current', state: owned(), receipt: receipt() });
    expect(await second).toEqual({ status: 'current', state: owned(), receipt: receipt() });
  });
});

describe('serialized ownership v3 commits', () => {
  it('confirms a complete single-envelope write before returning its new receipt', async () => {
    const fixture = setup();
    const next = { ...owned('Changed'), pendingCleanup: true as const };
    await expect(fixture.store.commit(next, receipt())).resolves.toEqual({ state: next, receipt: receipt(next, 5) });
    expect(fixture.durable.storage.set).toHaveBeenCalledTimes(1);
    expect(fixture.durable.storage.set).toHaveBeenCalledWith({ [KEY]: envelope(next, 5) });
    expect(fixture.durable.storage.get.mock.calls.map(([key]) => key)).toEqual([KEY, KEY]);
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it('initializes only a truly empty snapshot, and commits empty reductions without removing the key', async () => {
    const fixture = setup({});
    const absent = { sessionEpoch: EPOCH, revision: 0, digest: null };
    for (const next of [owned(), { ...empty(), manualOptOuts: [{ tabId: 8, windowId: 2 }] }, { ...empty(), pendingCleanup: true }]) {
      await expect(fixture.store.commit(next, absent)).rejects.toThrow('empty');
    }
    expect(fixture.store.blocked).toBe(false);
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    const initial = await fixture.store.commit({ ...empty(), manualOptOuts: [] }, absent);
    expect(initial).toEqual({ state: empty(), receipt: receipt(empty(), 1) });
    const added = await fixture.store.commit(owned(), initial.receipt);
    const removed = await fixture.store.commit(empty(), added.receipt);
    expect(removed.receipt).toEqual(receipt(empty(), 3));
    expect(fixture.durable.data[KEY]).toEqual(envelope(empty(), 3));
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
  });

  it.each([
    undefined, null, {}, { ...receipt(), revision: -1 }, { ...receipt(), revision: Number.MAX_SAFE_INTEGER + 1 },
    { ...receipt(), revision: 0 }, { ...receipt(), digest: null }, { ...receipt(), digest: 'g'.repeat(64) },
    { ...receipt(), sessionEpoch: 'invalid' }, { ...receipt(), extra: true },
  ])('rejects malformed receipts before any I/O: %j', async (expected) => {
    const fixture = setup();
    await expect(fixture.store.commit(owned(), expected)).rejects.toThrow('input');
    expect(fixture.durable.storage.get).not.toHaveBeenCalled();
    expect(fixture.session.storage.get).not.toHaveBeenCalled();
    expect(fixture.store.blocked).toBe(false);
  });

  it('rejects malformed next state and receipt getters before I/O without invoking accessors', async () => {
    const fixture = setup();
    await expect(fixture.store.commit({ ...owned(), groups: [] }, receipt())).rejects.toThrow('input');
    const expected = receipt();
    const getter = vi.fn(() => { throw new Error('Must not read.'); });
    Object.defineProperty(expected, 'digest', { get: getter });
    await expect(fixture.store.commit(owned(), expected)).rejects.toThrow('input');
    expect(getter).not.toHaveBeenCalled();
    expect(fixture.durable.storage.get).not.toHaveBeenCalled();
    expect(fixture.store.blocked).toBe(false);
  });

  it.each([
    { ...receipt(), revision: 3 }, { ...receipt(), digest: '0'.repeat(64) }, { ...receipt(), sessionEpoch: NEXT_EPOCH },
  ])('refuses a known stale receipt without poisoning the store', async (expected) => {
    const fixture = setup();
    await expect(fixture.store.commit(owned('Changed'), expected)).rejects.toThrow('stale');
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.store.blocked).toBe(false);
    await expect(fixture.store.commit(owned('Changed'), receipt())).resolves.toEqual({
      state: owned('Changed'), receipt: receipt(owned('Changed'), 5),
    });
  });

  it('detects a payload changed at the same revision instead of overwriting it', async () => {
    const fixture = setup();
    const previous = receipt();
    fixture.durable.data[KEY] = envelope(owned('External change'));
    await expect(fixture.store.commit(owned('Our change'), previous)).rejects.toThrow('stale');
    expect(fixture.durable.data[KEY]).toEqual(envelope(owned('External change')));
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.store.blocked).toBe(false);
  });

  it('rejects revision exhaustion without an unsafe increment or mutation', async () => {
    const fixture = setup({ [KEY]: envelope(owned(), Number.MAX_SAFE_INTEGER) });
    await expect(fixture.store.commit(owned(), receipt(owned(), Number.MAX_SAFE_INTEGER))).rejects.toThrow('limit');
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.store.blocked).toBe(false);
  });

  it('serializes two commits from one receipt and rejects only the stale second one', async () => {
    const fixture = setup();
    const results = await Promise.allSettled([
      fixture.store.commit(owned('First'), receipt()), fixture.store.commit(owned('Second'), receipt()),
    ]);
    expect(results[0]).toEqual({ status: 'fulfilled', value: { state: owned('First'), receipt: receipt(owned('First'), 5) } });
    expect(results[1].status).toBe('rejected');
    expect(fixture.durable.storage.set).toHaveBeenCalledTimes(1);
    expect(fixture.durable.data[KEY]).toEqual(envelope(owned('First'), 5));
    expect(fixture.store.blocked).toBe(false);
  });

  it('captures caller-owned state and receipt before waiting behind earlier I/O', async () => {
    const fixture = setup();
    const entered = gate(); const release = gate();
    const read = fixture.durable.storage.get.getMockImplementation()!;
    fixture.durable.storage.get.mockImplementationOnce(async (keys) => {
      entered.release(); await release.promise; return read(keys);
    });
    const inspection = fixture.store.inspect(); await entered.promise;
    const next = owned('Captured'); const expected = receipt();
    const commit = fixture.store.commit(next, expected);
    next.groups[0].expectedTitle = 'Mutated caller';
    next.assignments[0].tabId = 999;
    next.manualOptOuts![0].windowId = 999;
    expected.revision = 999;
    release.release(); await inspection;
    await expect(commit).resolves.toEqual({ state: owned('Captured'), receipt: receipt(owned('Captured'), 5) });
    expect(fixture.durable.data[KEY]).toEqual(envelope(owned('Captured'), 5));
  });

  it('keeps inspections behind a pending write instead of publishing optimistic state', async () => {
    const fixture = setup();
    const entered = gate(); const release = gate();
    const set = fixture.durable.storage.set.getMockImplementation()!;
    fixture.durable.storage.set.mockImplementationOnce(async (items) => {
      entered.release(); await release.promise; await set(items);
    });
    const commit = fixture.store.commit(owned('Changed'), receipt()); await entered.promise;
    let inspected = false;
    const inspection = fixture.store.inspect().then((result) => { inspected = true; return result; });
    await Promise.resolve();
    expect(inspected).toBe(false);
    expect(fixture.durable.data[KEY]).toEqual(envelope());
    release.release(); await commit;
    await expect(inspection).resolves.toEqual({ status: 'current', state: owned('Changed'), receipt: receipt(owned('Changed'), 5) });
  });

  it.each(['rejected', 'applied-then-rejected', 'no-effect', 'readback-rejected', 'readback-invalid'] as const)
    ('latches %s writes without clearing, retrying or trusting a later diagnostic read', async (failure) => {
      const fixture = setup();
      const set = fixture.durable.storage.set.getMockImplementation()!;
      fixture.durable.storage.set.mockImplementationOnce(async (items) => {
        if (failure === 'rejected') throw new Error('Set failed.');
        if (failure === 'no-effect') return;
        await set(items);
        if (failure === 'applied-then-rejected') throw new Error('ACK lost.');
        if (failure === 'readback-rejected') fixture.durable.storage.get.mockRejectedValueOnce(new Error('Readback failed.'));
        if (failure === 'readback-invalid') fixture.durable.storage.get.mockResolvedValueOnce({ [KEY]: { version: 999 } });
      });
      await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow('confirm');
      expect(fixture.store.blocked).toBe(true);
      const diagnostic = await fixture.store.inspect();
      expect(diagnostic.status).toBe('current');
      expect(fixture.store.blocked).toBe(true);
      if (diagnostic.status !== 'current') throw new Error('Expected diagnostic current data.');
      await expect(fixture.store.commit(owned('Retry'), diagnostic.receipt)).rejects.toThrow('uncertain');
      expect(fixture.durable.storage.set).toHaveBeenCalledTimes(1);
      expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
      expect(fixture.session.storage.set).not.toHaveBeenCalled();
      expect(fixture.session.storage.remove).not.toHaveBeenCalled();
    });

  it('does not accept a storage adapter mutating the submitted write payload', async () => {
    const fixture = setup();
    const set = fixture.durable.storage.set.getMockImplementation()!;
    fixture.durable.storage.set.mockImplementationOnce(async (items) => {
      (items[KEY] as ReturnType<typeof envelope>).ownership.groups[0].expectedTitle = 'Adapter changed';
      await set(items);
    });
    await expect(fixture.store.commit(owned('Intended'), receipt())).rejects.toThrow('confirm');
    expect(fixture.store.blocked).toBe(true);
  });

  it.each(['disappear', 'change'] as const)('refuses a commit when the epoch %s during its authoritative read', async (change) => {
    const fixture = setup();
    const read = fixture.durable.storage.get.getMockImplementation()!;
    fixture.durable.storage.get.mockImplementationOnce(async (keys) => {
      const result = await read(keys);
      if (change === 'disappear') delete fixture.session.data[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY];
      else fixture.session.data[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
      return result;
    });
    await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow();
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(fixture.durable.data[KEY]).toEqual(envelope());
  });

  it.each(['after-set', 'during-readback'] as const)('never confirms a commit after epoch loss %s', async (phase) => {
    const fixture = setup();
    const set = fixture.durable.storage.set.getMockImplementation()!;
    const read = fixture.durable.storage.get.getMockImplementation()!;
    fixture.durable.storage.set.mockImplementationOnce(async (items) => {
      await set(items);
      if (phase === 'after-set') delete fixture.session.data[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY];
      else fixture.durable.storage.get.mockImplementationOnce(async (keys) => {
        const result = await read(keys);
        fixture.session.data[TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY] = NEXT_EPOCH;
        return result;
      });
    });
    await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow('confirm');
    expect(fixture.store.blocked).toBe(true);
    expect(fixture.durable.data[KEY]).toEqual(envelope(owned('Changed'), 5));
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });

  it('does not reinterpret a previously latched shared epoch as recovered after a valid read', async () => {
    const fixture = setup();
    fixture.session.storage.get.mockRejectedValueOnce(new Error('Session read failed.'));
    await expect(fixture.epoch.read()).resolves.toEqual({ status: 'unavailable' });
    await expect(fixture.epoch.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    expect(fixture.store.blocked).toBe(true);
    await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow('uncertain');
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
  });

  it('propagates shared provider verification failures to every store without recovery from diagnostic reads', async () => {
    const fixture = setup();
    const peerDurable = storageArea({ [KEY]: envelope() });
    const peer = new TabGroupingOwnershipV3Store(peerDurable.storage, fixture.session.storage, fixture.epoch);
    await expect(fixture.epoch.verify(NEXT_EPOCH)).rejects.toThrow();
    await expect(fixture.epoch.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    expect(fixture.store.blocked).toBe(true);
    expect(peer.blocked).toBe(true);
    await expect(fixture.store.commit(owned('Changed'), receipt())).rejects.toThrow('uncertain');
    await expect(peer.commit(owned('Peer change'), receipt())).rejects.toThrow('uncertain');
    expect(fixture.durable.storage.set).not.toHaveBeenCalled();
    expect(peerDurable.storage.set).not.toHaveBeenCalled();
  });

  it('reopens exact claims only in the same session, never from identical cross-session IDs', async () => {
    const fixture = setup();
    await fixture.store.commit(owned('Changed'), receipt());
    const sameEpoch = new TabGroupingSessionEpochStore(fixture.session.storage);
    const resumed = new TabGroupingOwnershipV3Store(fixture.durable.storage, fixture.session.storage, sameEpoch);
    await expect(resumed.inspect()).resolves.toEqual({ status: 'current', state: owned('Changed'), receipt: receipt(owned('Changed'), 5) });
    const newSession = storageArea({ [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: NEXT_EPOCH });
    const changedEpoch = new TabGroupingSessionEpochStore(newSession.storage);
    const restarted = new TabGroupingOwnershipV3Store(fixture.durable.storage, newSession.storage, changedEpoch);
    await expect(restarted.inspect()).resolves.toEqual({ status: 'unbound' });
    await expect(restarted.commit(owned('Changed'), receipt(owned('Changed'), 5))).rejects.toThrow();
    expect(fixture.durable.storage.set).toHaveBeenCalledTimes(1);
    expect(fixture.durable.data[KEY]).toEqual(envelope(owned('Changed'), 5));
  });

  it('never removes or rewrites legacy, journal or unrelated keys across commits and failures', async () => {
    const legacyLocal = { [V2]: { version: 2, groups: [{ retained: true }] }, [JOURNAL]: { pending: 'unknown' }, unrelated: 'local' };
    const legacySession = { [V1]: { retained: true }, [OPT_OUTS]: [{ tabId: 8, windowId: 4 }], unrelated: 'session' };
    const fixture = setup({ ...legacyLocal, [KEY]: envelope() }, {
      ...legacySession, [TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY]: EPOCH,
    });
    const committed = await fixture.store.commit(empty(), receipt());
    fixture.durable.storage.set.mockRejectedValueOnce(new Error('Set failed.'));
    await expect(fixture.store.commit(owned(), committed.receipt)).rejects.toThrow();
    await fixture.store.inspect();
    for (const [key, value] of Object.entries(legacyLocal)) expect(fixture.durable.data[key]).toEqual(value);
    for (const [key, value] of Object.entries(legacySession)) expect(fixture.session.data[key]).toEqual(value);
    expect(fixture.durable.storage.set.mock.calls.every(([items]) => Object.keys(items).join(',') === KEY)).toBe(true);
    expect(fixture.durable.storage.remove).not.toHaveBeenCalled();
    expect(fixture.session.storage.remove).not.toHaveBeenCalled();
    expect(fixture.session.storage.set).not.toHaveBeenCalled();
  });
});
