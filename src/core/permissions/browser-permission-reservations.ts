import type { ManagedOptionalPermission } from '../feature-contract';
import {
  getBrowserSessionStorage,
  type BrowserSessionStorageArea,
} from '../storage/browser-session-storage';

const RESERVATION_KEY_NAMESPACE = 'nsp.optional-permission-reservation.';
const RESERVATION_KEY_PREFIX = `${RESERVATION_KEY_NAMESPACE}v1.`;
const REMOVAL_KEY_NAMESPACE = 'nsp.optional-permission-removal.';
const REMOVAL_KEY_PREFIX = `${REMOVAL_KEY_NAMESPACE}v1.`;
const REMOVAL_DRAIN_MAX_ATTEMPTS = 1_000;
const REMOVAL_DRAIN_INTERVAL_MS = 10;
// Browser permission prompts and user-driven activation flows can legitimately
// stay open for a long time. Keep the crash-recovery bound generous enough not
// to expire a live reservation while still guaranteeing eventual pruning.
const RESERVATION_MAX_AGE_MS = 24 * 60 * 60 * 1_000;

const MANAGED_OPTIONAL_PERMISSIONS = Object.freeze([
  'contextMenus',
  'tabGroups',
] satisfies ManagedOptionalPermission[]);

export type BrowserPermissionReservationStorageArea = BrowserSessionStorageArea;

export interface BrowserPermissionReservation {
  readonly id: string;
  readonly permissions: readonly ManagedOptionalPermission[];
  /** Resolves only after the cross-context hold is visible and older removals drained. */
  readonly ready: Promise<void>;
  release(): Promise<void>;
}

export interface BrowserPermissionReservationCoordinator {
  /**
   * Deliberately synchronous: the storage write starts before permissions.request().
   */
  reserve(
    permissions: readonly ManagedOptionalPermission[],
  ): BrowserPermissionReservation;
  removeUnreserved(
    permissions: readonly ManagedOptionalPermission[],
    remove: (permissions: readonly ManagedOptionalPermission[]) => Promise<boolean>,
  ): Promise<readonly ManagedOptionalPermission[]>;
}

export interface BrowserPermissionReservationCoordinatorOptions {
  createId?: () => string;
  now?: () => number;
  reservationMaxAgeMs?: number;
  waitForRemovalTurn?: () => Promise<void>;
  removalDrainMaxAttempts?: number;
}

interface PermissionReservationRecord {
  createdAt: number;
  permissions: readonly ManagedOptionalPermission[];
  schemaVersion: 1;
}

interface PermissionRemovalRecord {
  createdAt: number;
  permissions: readonly ManagedOptionalPermission[];
  schemaVersion: 1;
}

let reservationSequence = 0;

function normalizePermissions(
  permissions: readonly ManagedOptionalPermission[],
): readonly ManagedOptionalPermission[] {
  return Object.freeze([...new Set(permissions)]);
}

function defaultCreateId(): string {
  reservationSequence += 1;
  const randomId = globalThis.crypto?.randomUUID?.();
  return randomId ?? `${Date.now().toString(36)}-${reservationSequence.toString(36)}`;
}

function defaultWaitForRemovalTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, REMOVAL_DRAIN_INTERVAL_MS);
  });
}

function getDefaultStorageArea(): BrowserPermissionReservationStorageArea | undefined {
  return getBrowserSessionStorage();
}

function isManagedOptionalPermission(value: unknown): value is ManagedOptionalPermission {
  return MANAGED_OPTIONAL_PERMISSIONS.includes(value as ManagedOptionalPermission);
}

interface PermissionReservationInspection {
  readonly permissions: readonly ManagedOptionalPermission[];
  readonly prune: boolean;
}

function inspectReservationRecord(
  key: string,
  value: unknown,
  now: number,
  reservationMaxAgeMs: number,
): PermissionReservationInspection {
  if (!key.startsWith(RESERVATION_KEY_PREFIX)) {
    // A reservation written by an unknown schema/key migration must remain a
    // conservative hold until code that understands it can reconcile it.
    return Object.freeze({
      permissions: MANAGED_OPTIONAL_PERMISSIONS,
      prune: false,
    });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return Object.freeze({
      permissions: MANAGED_OPTIONAL_PERMISSIONS,
      prune: false,
    });
  }
  const record = value as Partial<PermissionReservationRecord>;
  if (
    record.schemaVersion !== 1
    || typeof record.createdAt !== 'number'
    || !Number.isSafeInteger(record.createdAt)
    || record.createdAt < 0
    || record.createdAt > now
    || !Array.isArray(record.permissions)
    || record.permissions.length === 0
    || !record.permissions.every(isManagedOptionalPermission)
  ) {
    // Corrupt coordination state must block removal, never broaden it.
    return Object.freeze({
      permissions: MANAGED_OPTIONAL_PERMISSIONS,
      prune: false,
    });
  }
  if (now - record.createdAt > reservationMaxAgeMs) {
    return Object.freeze({ permissions: Object.freeze([]), prune: true });
  }
  return Object.freeze({
    permissions: normalizePermissions(record.permissions),
    prune: false,
  });
}

function createRejectedReservation(
  permissions: readonly ManagedOptionalPermission[],
  error: unknown,
): BrowserPermissionReservation {
  const ready = Promise.reject(error);
  // The caller observes ready; avoid an unhandled rejection if it releases first.
  void ready.catch(() => undefined);
  return Object.freeze({
    id: 'unavailable',
    permissions,
    ready,
    release: async () => undefined,
  });
}

export function createBrowserPermissionReservationCoordinator(
  storage: BrowserPermissionReservationStorageArea | undefined = getDefaultStorageArea(),
  options: BrowserPermissionReservationCoordinatorOptions = {},
): BrowserPermissionReservationCoordinator {
  const createId = options.createId ?? defaultCreateId;
  const now = options.now ?? Date.now;
  const reservationMaxAgeMs = options.reservationMaxAgeMs ?? RESERVATION_MAX_AGE_MS;
  const waitForRemovalTurn = options.waitForRemovalTurn ?? defaultWaitForRemovalTurn;
  const removalDrainMaxAttempts =
    options.removalDrainMaxAttempts ?? REMOVAL_DRAIN_MAX_ATTEMPTS;
  let removalQueue: Promise<void> = Promise.resolve();

  const assertStorage = (): BrowserPermissionReservationStorageArea => {
    if (!storage) {
      throw new Error('Session permission reservation storage is unavailable.');
    }
    return storage;
  };

  const readAll = async (): Promise<Record<string, unknown>> => {
    const result = await assertStorage().get(null);
    return result && typeof result === 'object' && !Array.isArray(result) ? result : {};
  };

  const waitForOlderRemovals = async (): Promise<void> => {
    for (let attempt = 0; attempt < removalDrainMaxAttempts; attempt += 1) {
      const state = await readAll();
      if (!Object.keys(state).some((key) => key.startsWith(REMOVAL_KEY_NAMESPACE))) return;
      await waitForRemovalTurn();
    }
    throw new Error('An optional browser permission removal did not finish safely.');
  };

  const reserve = (
    permissions: readonly ManagedOptionalPermission[],
  ): BrowserPermissionReservation => {
    const normalized = normalizePermissions(permissions);
    if (normalized.length === 0) {
      return Object.freeze({
        id: 'not-required',
        permissions: normalized,
        ready: Promise.resolve(),
        release: async () => undefined,
      });
    }

    let area: BrowserPermissionReservationStorageArea;
    let id: string;
    try {
      area = assertStorage();
      id = createId();
    } catch (error) {
      return createRejectedReservation(normalized, error);
    }

    const key = `${RESERVATION_KEY_PREFIX}${id}`;
    const record: PermissionReservationRecord = Object.freeze({
      createdAt: now(),
      permissions: normalized,
      schemaVersion: 1,
    });

    let storageWrite: Promise<void>;
    try {
      // Start the cross-context write in the same stack, before the caller
      // invokes the user-gesture-bound permissions.request().
      storageWrite = Promise.resolve(area.set({ [key]: record }));
    } catch (error) {
      storageWrite = Promise.reject(error);
    }
    const ready = storageWrite.then(waitForOlderRemovals);
    void ready.catch(() => undefined);

    let releasePromise: Promise<void> | undefined;
    const release = (): Promise<void> => {
      if (releasePromise) return releasePromise;
      releasePromise = storageWrite
        .catch(() => undefined)
        .then(() => area.remove(key));
      return releasePromise;
    };

    return Object.freeze({ id, permissions: normalized, ready, release });
  };

  const removeUnreservedNow = async (
    permissions: readonly ManagedOptionalPermission[],
    remove: (permissions: readonly ManagedOptionalPermission[]) => Promise<boolean>,
  ): Promise<readonly ManagedOptionalPermission[]> => {
    const normalized = normalizePermissions(permissions);
    if (normalized.length === 0) return Object.freeze([]);

    const area = assertStorage();
    const removalId = createId();
    const removalKey = `${REMOVAL_KEY_PREFIX}${removalId}`;
    const removalRecord: PermissionRemovalRecord = Object.freeze({
      createdAt: now(),
      permissions: normalized,
      schemaVersion: 1,
    });

    await area.set({ [removalKey]: removalRecord });
    let operationError: unknown;
    try {
      const state = await readAll();
      const reserved = new Set<ManagedOptionalPermission>();
      const staleReservationKeys: string[] = [];
      const inspectedAt = now();
      for (const [key, value] of Object.entries(state)) {
        if (!key.startsWith(RESERVATION_KEY_NAMESPACE)) continue;
        const inspection = inspectReservationRecord(
          key,
          value,
          inspectedAt,
          reservationMaxAgeMs,
        );
        if (inspection.prune) {
          staleReservationKeys.push(key);
          continue;
        }
        for (const permission of inspection.permissions) {
          reserved.add(permission);
        }
      }

      // Pruning is part of the safety decision. If it cannot be persisted,
      // fail closed before asking the browser to remove any capability.
      if (staleReservationKeys.length > 0) {
        await area.remove(staleReservationKeys);
      }

      const removable = normalized.filter((permission) => !reserved.has(permission));
      if (removable.length === 0) return Object.freeze([]);

      const removed = await remove(removable);
      if (removed !== true) {
        throw new Error(
          `Optional browser permission removal was not confirmed: ${removable.join(', ')}.`,
        );
      }
      return Object.freeze([...removable]);
    } catch (error) {
      operationError = error;
      throw error;
    } finally {
      try {
        await area.remove(removalKey);
      } catch (cleanupError) {
        if (operationError === undefined) throw cleanupError;
      }
    }
  };

  const removeUnreserved = (
    permissions: readonly ManagedOptionalPermission[],
    remove: (permissions: readonly ManagedOptionalPermission[]) => Promise<boolean>,
  ): Promise<readonly ManagedOptionalPermission[]> => {
    const result = removalQueue.then(
      () => removeUnreservedNow(permissions, remove),
      () => removeUnreservedNow(permissions, remove),
    );
    removalQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  };

  return Object.freeze({ reserve, removeUnreserved });
}

export const browserPermissionReservationCoordinator =
  createBrowserPermissionReservationCoordinator();
