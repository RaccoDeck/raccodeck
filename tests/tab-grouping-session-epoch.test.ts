import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrowserSessionStorageArea } from '../src/core/storage/browser-session-storage';
import {
  TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY,
  TabGroupingSessionEpochStore,
} from '../src/modules/tab-grouping/session-epoch';

// Exercise the real provider with only the storage boundary simulated. These
// fixtures do not establish native browser/session restart behavior.
const KEY = TAB_GROUPING_SESSION_EPOCH_STORAGE_KEY;
const EPOCH = '11111111-2222-4333-8444-555555555555';
const NEXT_EPOCH = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const UNRELATED = { 'synthetic.other-feature': { value: 'preserve' } };

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value)) as T;
}

function storageArea(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = clone({ ...UNRELATED, ...initial });
  const storage = {
    get: vi.fn(async (keys?: null | string | string[]): Promise<Record<string, unknown>> => {
      if (keys == null) return clone(data);
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(requested
        .filter((key) => Object.hasOwn(data, key))
        .map((key) => [key, clone(data[key])]));
    }),
    set: vi.fn(async (items: Record<string, unknown>): Promise<void> => { Object.assign(data, clone(items)); }),
    remove: vi.fn(async (keys: string | string[]): Promise<void> => {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key];
    }),
  } satisfies BrowserSessionStorageArea;
  return { data, storage };
}

function expectIsolatedAccess(fixture: ReturnType<typeof storageArea>): void {
  expect(fixture.data['synthetic.other-feature']).toEqual(UNRELATED['synthetic.other-feature']);
  for (const [keys] of fixture.storage.get.mock.calls) {
    expect(typeof keys === 'string' ? [keys] : keys).toEqual([KEY]);
  }
  for (const [items] of fixture.storage.set.mock.calls) expect(Reflect.ownKeys(items)).toEqual([KEY]);
  expect(fixture.storage.remove).not.toHaveBeenCalled();
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('tab grouping session epoch diagnostic reads', () => {
  it('keeps the existing storage key and distinguishes absence without writing', async () => {
    expect(KEY).toBe('nsp.tabGrouping.repairEpoch.v1');
    const fixture = storageArea();
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'absent' });
    fixture.storage.get.mockResolvedValueOnce({ [KEY]: undefined });
    await expect(store.read()).resolves.toEqual({ status: 'absent' });
    expect(store.blocked).toBe(false);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(fixture.data).toEqual(UNRELATED);
    expectIsolatedAccess(fixture);
  });

  it('uses a fresh read for every diagnostic call and never establishes an epoch', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    fixture.data[KEY] = NEXT_EPOCH;
    await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: NEXT_EPOCH });
    delete fixture.data[KEY];
    await expect(store.read()).resolves.toEqual({ status: 'absent' });
    expect(fixture.storage.get).toHaveBeenCalledTimes(3);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(store.blocked).toBe(false);
    expectIsolatedAccess(fixture);
  });

  it('accepts a plain null-prototype response without promoting additional properties', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    fixture.storage.get.mockResolvedValueOnce(Object.assign(Object.create(null), { [KEY]: EPOCH }));
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    expect(store.blocked).toBe(false);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expectIsolatedAccess(fixture);
  });

  it.each([
    ['null', null], ['number', 42], ['boolean', false], ['empty string', ''],
    ['malformed UUID', 'not-a-session-epoch'], ['padded UUID', ` ${EPOCH} `],
    ['object value', { epoch: EPOCH }], ['array value', [EPOCH]],
  ])('rejects a %s epoch value and never repairs it implicitly', async (_label, value) => {
    const fixture = storageArea({ [KEY]: value });
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'invalid' });
    expect(store.blocked).toBe(true);
    await expect(store.establish()).rejects.toThrow();
    await expect(store.verify(EPOCH)).rejects.toThrow();
    expect(fixture.data[KEY]).toEqual(value);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expectIsolatedAccess(fixture);
  });

  it.each([
    { label: 'unexpected own key', create: () => ({ [KEY]: EPOCH, unrelated: true }) },
    { label: 'unexpected non-enumerable key', create: () => Object.defineProperty({ [KEY]: EPOCH }, 'hidden', { value: true }) },
    { label: 'unexpected symbol key', create: () => ({ [KEY]: EPOCH, [Symbol('synthetic')]: true }) },
    { label: 'inherited epoch', create: () => Object.create({ [KEY]: EPOCH }) },
    { label: 'custom prototype with an own epoch', create: () => Object.assign(Object.create({ synthetic: true }), { [KEY]: EPOCH }) },
    { label: 'array response', create: () => Object.assign([], { [KEY]: EPOCH }) },
    { label: 'null response', create: () => null },
  ])('fails closed for $label without overwriting the storage response', async ({ create }) => {
    const fixture = storageArea({ [KEY]: EPOCH });
    fixture.storage.get.mockResolvedValueOnce(create() as Record<string, unknown>);
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'invalid' });
    expect(store.blocked).toBe(true);
    // A subsequent well-formed response is diagnostic only, not recovery.
    await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    expect(store.blocked).toBe(true);
    await expect(store.establish()).rejects.toThrow();
    await expect(store.verify(EPOCH)).rejects.toThrow();
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(fixture.data[KEY]).toBe(EPOCH);
    expectIsolatedAccess(fixture);
  });

  it('rejects an accessor descriptor without evaluating its getter', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    const getter = vi.fn(() => EPOCH);
    const response = Object.defineProperty({}, KEY, { enumerable: true, get: getter });
    fixture.storage.get.mockResolvedValueOnce(response);
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'invalid' });
    expect(getter).not.toHaveBeenCalled();
    expect(store.blocked).toBe(true);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expectIsolatedAccess(fixture);
  });

  it('distinguishes unavailable reads from absence and keeps failures latched', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    fixture.storage.get.mockRejectedValueOnce(new Error('Synthetic storage read failure'));
    const store = new TabGroupingSessionEpochStore(fixture.storage);

    await expect(store.read()).resolves.toEqual({ status: 'unavailable' });
    expect(store.blocked).toBe(true);
    await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
    expect(store.blocked).toBe(true);
    await expect(store.establish()).rejects.toThrow();
    await expect(store.verify(EPOCH)).rejects.toThrow();
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expectIsolatedAccess(fixture);
  });

  it('fails closed when the session storage adapter is unavailable', async () => {
    const store = new TabGroupingSessionEpochStore();
    await expect(store.read()).resolves.toEqual({ status: 'unavailable' });
    expect(store.blocked).toBe(true);
    await expect(store.establish()).rejects.toThrow();
    await expect(store.verify(EPOCH)).rejects.toThrow();
  });
});

describe('tab grouping session epoch establishment and verification', () => {
  it('generates once on initial absence, reads back its exact write, and binds new workers to the same epoch', async () => {
    const fixture = storageArea();
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    const epoch = await store.establish();

    expect(epoch).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(fixture.storage.set).toHaveBeenCalledExactlyOnceWith({ [KEY]: epoch });
    expect(fixture.storage.get).toHaveBeenCalledTimes(2);
    expect(fixture.storage.get.mock.invocationCallOrder[0]).toBeLessThan(fixture.storage.set.mock.invocationCallOrder[0]!);
    expect(fixture.storage.set.mock.invocationCallOrder[0]).toBeLessThan(fixture.storage.get.mock.invocationCallOrder[1]!);
    await expect(store.establish()).resolves.toBe(epoch);
    await expect(store.verify(epoch)).resolves.toBeUndefined();
    const freshWorker = new TabGroupingSessionEpochStore(fixture.storage);
    await expect(freshWorker.establish()).resolves.toBe(epoch);
    expect(store.blocked).toBe(false);
    expect(freshWorker.blocked).toBe(false);
    expect(fixture.storage.set).toHaveBeenCalledTimes(1);
    expectIsolatedAccess(fixture);
  });

  it('serializes concurrent establishments and diagnostic reads behind an in-flight storage read', async () => {
    const fixture = storageArea();
    const entered = deferred<void>();
    const release = deferred<void>();
    fixture.storage.get.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return {};
    });
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    const first = store.establish();
    await entered.promise;
    const second = store.establish();
    const diagnostic = store.read();
    await Promise.resolve();
    expect(fixture.storage.get).toHaveBeenCalledTimes(1);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    release.resolve();

    const [firstEpoch, secondEpoch, result] = await Promise.all([first, second, diagnostic]);
    expect(secondEpoch).toBe(firstEpoch);
    expect(result).toEqual({ status: 'valid', epoch: firstEpoch });
    expect(fixture.storage.set).toHaveBeenCalledExactlyOnceWith({ [KEY]: firstEpoch });
    expect(store.blocked).toBe(false);
    expectIsolatedAccess(fixture);
  });

  it('verifies an existing epoch without writing, including on a fresh worker', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    await expect(store.verify(EPOCH)).resolves.toBeUndefined();
    await expect(store.verify(EPOCH)).resolves.toBeUndefined();
    expect(fixture.storage.get).toHaveBeenCalledTimes(2);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(store.blocked).toBe(false);
    expectIsolatedAccess(fixture);
  });

  it('serializes verification with following establishment and diagnostic reads', async () => {
    const fixture = storageArea({ [KEY]: EPOCH });
    const entered = deferred<void>();
    const release = deferred<void>();
    fixture.storage.get.mockImplementationOnce(async () => {
      entered.resolve();
      await release.promise;
      return { [KEY]: EPOCH };
    });
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    const verifying = store.verify(EPOCH);
    await entered.promise;
    const establishing = store.establish();
    const diagnostic = store.read();
    await Promise.resolve();
    expect(fixture.storage.get).toHaveBeenCalledTimes(1);
    release.resolve();

    await expect(Promise.all([verifying, establishing, diagnostic])).resolves.toEqual([
      undefined, EPOCH, { status: 'valid', epoch: EPOCH },
    ]);
    expect(fixture.storage.get).toHaveBeenCalledTimes(3);
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(store.blocked).toBe(false);
    expectIsolatedAccess(fixture);
  });

  it('never creates an epoch when verification starts from absence', async () => {
    const fixture = storageArea();
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    await expect(store.verify(EPOCH)).rejects.toThrow();
    expect(store.blocked).toBe(true);
    await expect(store.establish()).rejects.toThrow();
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(fixture.data).toEqual(UNRELATED);
    expectIsolatedAccess(fixture);
  });

  it.each(['establish', 'verify'] as const)(
    'latches a disappeared epoch bound by %s and never regenerates it', async (bind) => {
      const fixture = storageArea({ [KEY]: EPOCH });
      const store = new TabGroupingSessionEpochStore(fixture.storage);
      if (bind === 'establish') await store.establish();
      else await store.verify(EPOCH);
      delete fixture.data[KEY];

      await expect(store.read()).resolves.toEqual({ status: 'absent' });
      expect(store.blocked).toBe(true);
      await expect(store.establish()).rejects.toThrow();
      await expect(store.verify(EPOCH)).rejects.toThrow();
      fixture.data[KEY] = EPOCH;
      await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: EPOCH });
      expect(store.blocked).toBe(true);
      await expect(store.establish()).rejects.toThrow();
      expect(fixture.storage.set).not.toHaveBeenCalled();
      expectIsolatedAccess(fixture);
    },
  );

  it.each(['establish', 'verify'] as const)(
    'refuses a changed epoch after %s without rebinding to the replacement', async (bind) => {
      const fixture = storageArea({ [KEY]: EPOCH });
      const store = new TabGroupingSessionEpochStore(fixture.storage);
      if (bind === 'establish') await store.establish();
      else await store.verify(EPOCH);
      fixture.data[KEY] = NEXT_EPOCH;

      await expect(store.establish()).rejects.toThrow();
      expect(store.blocked).toBe(true);
      await expect(store.read()).resolves.toEqual({ status: 'valid', epoch: NEXT_EPOCH });
      await expect(store.verify(NEXT_EPOCH)).rejects.toThrow();
      expect(fixture.storage.set).not.toHaveBeenCalled();
      expect(fixture.data[KEY]).toBe(NEXT_EPOCH);
      expectIsolatedAccess(fixture);
    },
  );

  it('latches a verification mismatch even before a worker has bound an epoch', async () => {
    const fixture = storageArea({ [KEY]: NEXT_EPOCH });
    const store = new TabGroupingSessionEpochStore(fixture.storage);
    await expect(store.verify(EPOCH)).rejects.toThrow();
    expect(store.blocked).toBe(true);
    await expect(store.verify(NEXT_EPOCH)).rejects.toThrow();
    await expect(store.establish()).rejects.toThrow();
    expect(fixture.storage.set).not.toHaveBeenCalled();
    expect(fixture.data[KEY]).toBe(NEXT_EPOCH);
    expectIsolatedAccess(fixture);
  });

  it.each(['no effect', 'rejected before effect', 'applied then rejected', 'readback rejected', 'readback changed'] as const)(
    'does not retry or erase an uncertain epoch write: %s', async (failure) => {
      const fixture = storageArea();
      const get = fixture.storage.get.getMockImplementation()!;
      const set = fixture.storage.set.getMockImplementation()!;
      let writeReached = false;
      let readbackRejected = false;
      fixture.storage.set.mockImplementationOnce(async (items: Record<string, unknown>) => {
        writeReached = true;
        if (failure === 'no effect') return;
        if (failure === 'rejected before effect') throw new Error('Synthetic set failure before effect');
        await set(items);
        if (failure === 'applied then rejected') throw new Error('Synthetic lost set acknowledgement');
        if (failure === 'readback changed') fixture.data[KEY] = NEXT_EPOCH;
      });
      fixture.storage.get.mockImplementation(async (keys) => {
        if (failure === 'readback rejected' && writeReached && !readbackRejected) {
          readbackRejected = true;
          throw new Error('Synthetic readback failure');
        }
        return get(keys);
      });
      const store = new TabGroupingSessionEpochStore(fixture.storage);

      await expect(store.establish()).rejects.toThrow();
      expect(writeReached).toBe(true);
      if (failure === 'readback rejected') expect(readbackRejected).toBe(true);
      expect(store.blocked).toBe(true);
      expect(fixture.storage.set).toHaveBeenCalledTimes(1);
      const attemptedEpoch = fixture.storage.set.mock.calls[0]![0][KEY];
      expect(typeof attemptedEpoch).toBe('string');
      const expectedEpoch = failure === 'no effect' || failure === 'rejected before effect'
        ? undefined : failure === 'readback changed' ? NEXT_EPOCH : attemptedEpoch;
      expect(fixture.data[KEY]).toBe(expectedEpoch);
      await expect(store.establish()).rejects.toThrow();
      await expect(store.verify(String(expectedEpoch ?? EPOCH))).rejects.toThrow();
      await expect(store.read()).resolves.toEqual(expectedEpoch === undefined
        ? { status: 'absent' } : { status: 'valid', epoch: expectedEpoch });
      expect(store.blocked).toBe(true);
      expect(fixture.storage.set).toHaveBeenCalledTimes(1);
      expect(fixture.data[KEY]).toBe(expectedEpoch);
      expectIsolatedAccess(fixture);
    },
  );
});
