import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { ManagedOptionalPermission } from '../src/core/feature-contract';
import {
  createBrowserPermissionReservationCoordinator,
  type BrowserPermissionReservationStorageArea,
} from '../src/core/permissions/browser-permission-reservations';

interface ControlledStorage extends BrowserPermissionReservationStorageArea {
  releaseRemovalRead(): void;
  waitForRemovalRead(): Promise<void>;
}

function createControlledStorage(): ControlledStorage {
  const state: Record<string, unknown> = {};
  let removalReadStarted: (() => void) | undefined;
  let resumeRemovalRead: (() => void) | undefined;
  let shouldPauseRemovalRead = true;
  const removalReadStartedPromise = new Promise<void>((resolve) => {
    removalReadStarted = resolve;
  });
  const resumeRemovalReadPromise = new Promise<void>((resolve) => {
    resumeRemovalRead = resolve;
  });

  return {
    async get() {
      const hasRemovalIntent = Object.keys(state).some((key) =>
        key.startsWith('nsp.optional-permission-removal.v1.'));
      if (hasRemovalIntent && shouldPauseRemovalRead) {
        shouldPauseRemovalRead = false;
        removalReadStarted?.();
        await resumeRemovalReadPromise;
      }
      return { ...state };
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete state[key];
    },
    releaseRemovalRead() {
      resumeRemovalRead?.();
    },
    async set(items) {
      Object.assign(state, items);
    },
    waitForRemovalRead() {
      return removalReadStartedPromise;
    },
  };
}

function createMemoryStorage(initialState: Record<string, unknown> = {}): {
  state: Record<string, unknown>;
  storage: BrowserPermissionReservationStorageArea;
} {
  const state = { ...initialState };
  const storage: BrowserPermissionReservationStorageArea = {
    async get() {
      return { ...state };
    },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete state[key];
    },
    async set(items) {
      Object.assign(state, items);
    },
  };
  return { state, storage };
}

describe('optional browser permission reservation protocol', () => {
  it('drains an in-flight removal before activation can check and commit', async () => {
    const storage = createControlledStorage();
    let sequence = 0;
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => `race-${++sequence}`,
      removalDrainMaxAttempts: 20,
      waitForRemovalTurn: async () => Promise.resolve(),
    });
    const remove = vi.fn(async () => true);
    const events: string[] = [];

    // Reconciliation has already read toggles=off and publishes its removal intent.
    const staleRemoval = coordinator.removeUnreserved(['contextMenus'], remove);
    await storage.waitForRemovalRead();
    events.push('removal-intent');

    // The hold starts synchronously before the native request. Its storage set
    // is therefore visible when the stale reconciliation resumes.
    const reservation = coordinator.reserve(['contextMenus']);
    events.push('reservation-start');
    const permissionRequest = Promise.resolve().then(() => {
      events.push('permission-request');
      return true;
    });

    let commitReached = false;
    const activation = Promise.all([reservation.ready, permissionRequest]).then(async () => {
      commitReached = true;
      events.push('commit');
      await reservation.release();
    });

    await Promise.resolve();
    expect(commitReached).toBe(false);
    storage.releaseRemovalRead();

    await expect(staleRemoval).resolves.toEqual([]);
    await activation;
    expect(remove).not.toHaveBeenCalled();
    expect(events).toEqual([
      'removal-intent',
      'reservation-start',
      'permission-request',
      'commit',
    ]);

    // Once commit has completed and finally released the hold, cleanup works.
    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .resolves.toEqual(['contextMenus']);
    expect(remove).toHaveBeenCalledOnce();
  });

  it('deduplicates permissions and refuses removal when coordination storage is absent', async () => {
    const coordinator = createBrowserPermissionReservationCoordinator(undefined);
    const remove = vi.fn(async (_permissions: readonly ManagedOptionalPermission[]) => true);

    const reservation = coordinator.reserve(['contextMenus', 'contextMenus']);
    expect(reservation.permissions).toEqual(['contextMenus']);
    await expect(reservation.ready).rejects.toThrow('reservation storage is unavailable');
    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .rejects.toThrow('reservation storage is unavailable');
    expect(remove).not.toHaveBeenCalled();
  });

  it('prunes an expired valid reservation before removing its abandoned grant', async () => {
    const now = 1_000_000;
    const staleKey = 'nsp.optional-permission-reservation.v1.crashed';
    const { state, storage } = createMemoryStorage({
      [staleKey]: {
        createdAt: now - 1_001,
        permissions: ['contextMenus'],
        schemaVersion: 1,
      },
    });
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'stale-cleanup',
      now: () => now,
      reservationMaxAgeMs: 1_000,
    });
    const remove = vi.fn(async () => true);

    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .resolves.toEqual(['contextMenus']);

    expect(remove).toHaveBeenCalledWith(['contextMenus']);
    expect(state).not.toHaveProperty(staleKey);
  });

  it('keeps a reservation at the age boundary and blocks removal', async () => {
    const now = 1_000_000;
    const reservationKey = 'nsp.optional-permission-reservation.v1.active';
    const { state, storage } = createMemoryStorage({
      [reservationKey]: {
        createdAt: now - 1_000,
        permissions: ['contextMenus'],
        schemaVersion: 1,
      },
    });
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'active-cleanup',
      now: () => now,
      reservationMaxAgeMs: 1_000,
    });
    const remove = vi.fn(async () => true);

    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .resolves.toEqual([]);

    expect(remove).not.toHaveBeenCalled();
    expect(state).toHaveProperty(reservationKey);
  });

  it('fails closed after a bounded drain when a v1 removal intent was abandoned', async () => {
    const removalKey = 'nsp.optional-permission-removal.v1.crashed';
    const { state, storage } = createMemoryStorage({
      [removalKey]: {
        createdAt: 1,
        permissions: ['contextMenus'],
        schemaVersion: 1,
      },
    });
    const waitForRemovalTurn = vi.fn(async () => Promise.resolve());
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'blocked-by-abandoned-removal',
      removalDrainMaxAttempts: 2,
      waitForRemovalTurn,
    });

    const reservation = coordinator.reserve(['contextMenus']);

    await expect(reservation.ready)
      .rejects.toThrow('An optional browser permission removal did not finish safely.');
    expect(waitForRemovalTurn).toHaveBeenCalledTimes(2);
    expect(state).toHaveProperty(removalKey);

    await reservation.release();
    expect(state).toEqual(expect.objectContaining({ [removalKey]: expect.any(Object) }));
    expect(state).not.toHaveProperty(
      'nsp.optional-permission-reservation.v1.blocked-by-abandoned-removal',
    );
  });

  it('fails closed when the storage API rejects an invalid top-level response contract', async () => {
    const invalidContractError = new TypeError(
      'storage.session.get() returned a malformed top-level envelope.',
    );
    const storage: BrowserPermissionReservationStorageArea = {
      async get() {
        throw invalidContractError;
      },
      async remove() {},
      async set() {},
    };
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'invalid-storage-contract',
    });
    const remove = vi.fn(async () => true);

    const reservation = coordinator.reserve(['contextMenus']);
    await expect(reservation.ready).rejects.toBe(invalidContractError);
    await reservation.release();

    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .rejects.toBe(invalidContractError);
    expect(remove).not.toHaveBeenCalled();
  });

  it('declares malformed top-level storage responses outside the API contract', () => {
    type SessionGetResult = Awaited<
      ReturnType<BrowserPermissionReservationStorageArea['get']>
    >;

    expectTypeOf<SessionGetResult>().toEqualTypeOf<Record<string, unknown>>();
    expectTypeOf<unknown[]>().not.toMatchTypeOf<SessionGetResult>();
    expectTypeOf<null>().not.toMatchTypeOf<SessionGetResult>();
  });

  it.each([
    {
      key: 'nsp.optional-permission-reservation.v1.future-schema',
      record: {
        createdAt: 1,
        permissions: ['contextMenus'],
        schemaVersion: 2,
      },
      scenario: 'an unknown record schema',
    },
    {
      key: 'nsp.optional-permission-reservation.v0.legacy-migration',
      record: {
        createdAt: 1,
        permissions: ['contextMenus'],
        schemaVersion: 0,
      },
      scenario: 'an unknown key migration version',
    },
    {
      key: 'nsp.optional-permission-reservation.v1.future-clock',
      record: {
        createdAt: 1_000_001,
        permissions: ['contextMenus'],
        schemaVersion: 1,
      },
      scenario: 'a future timestamp',
    },
    {
      key: 'nsp.optional-permission-reservation.v1.malformed',
      record: {
        createdAt: 'old',
        permissions: [],
        schemaVersion: 1,
      },
      scenario: 'a malformed current record',
    },
  ])('fails closed without pruning $scenario', async ({ key, record }) => {
    const { state, storage } = createMemoryStorage({ [key]: record });
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'fail-closed-cleanup',
      now: () => 1_000_000,
      reservationMaxAgeMs: 1_000,
    });
    const remove = vi.fn(async () => true);

    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .resolves.toEqual([]);

    expect(remove).not.toHaveBeenCalled();
    expect(state).toHaveProperty(key);
  });

  it('fails closed before browser removal when stale-record pruning cannot persist', async () => {
    const now = 1_000_000;
    const staleKey = 'nsp.optional-permission-reservation.v1.crashed';
    const { storage } = createMemoryStorage({
      [staleKey]: {
        createdAt: now - 1_001,
        permissions: ['contextMenus'],
        schemaVersion: 1,
      },
    });
    const removeStorage = storage.remove.bind(storage);
    storage.remove = vi.fn(async (keys) => {
      if ((Array.isArray(keys) ? keys : [keys]).includes(staleKey)) {
        throw new Error('Session storage pruning failed.');
      }
      await removeStorage(keys);
    });
    const coordinator = createBrowserPermissionReservationCoordinator(storage, {
      createId: () => 'pruning-failure',
      now: () => now,
      reservationMaxAgeMs: 1_000,
    });
    const remove = vi.fn(async () => true);

    await expect(coordinator.removeUnreserved(['contextMenus'], remove))
      .rejects.toThrow('Session storage pruning failed.');

    expect(remove).not.toHaveBeenCalled();
  });
});
