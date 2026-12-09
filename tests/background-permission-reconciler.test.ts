import { describe, expect, it, vi } from 'vitest';
import type { BrowserSupport, ManagedOptionalPermission } from '../src/core/feature-contract';
import {
  disableFeaturesMissingBrowserPermissions,
  removeUnusedBrowserPermissions,
  type PermissionFeatureDefinition,
} from '../src/core/permissions/background-permission-reconciler';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';
import {
  createBrowserPermissionReservationCoordinator,
} from '../src/core/permissions/browser-permission-reservations';

const CHROMIUM: BrowserSupport = {
  chromium: true,
  firefox: false,
  safari: false,
};

const FIREFOX: BrowserSupport = {
  chromium: false,
  firefox: true,
  safari: false,
};

function feature(
  id: string,
  optionalPermissions: readonly ManagedOptionalPermission[] = [],
  browserSupport = { chromium: true, firefox: true, safari: false },
): PermissionFeatureDefinition {
  return { browserSupport, id, optionalPermissions };
}

function createTestPermissionReservations() {
  const state: Record<string, unknown> = {};
  let sequence = 0;
  return createBrowserPermissionReservationCoordinator({
    async get() { return { ...state }; },
    async remove(keys) {
      for (const key of Array.isArray(keys) ? keys : [keys]) delete state[key];
    },
    async set(items) { Object.assign(state, items); },
  }, {
    createId: () => `test-${++sequence}`,
    waitForRemovalTurn: async () => Promise.resolve(),
  });
}

describe('background optional permission reconciliation', () => {
  const definitions = [
    feature('context-menu', ['contextMenus']),
    feature(
      'tab-grouping',
      ['tabGroups'],
      { chromium: true, firefox: false, safari: false },
    ),
    feature('plain-feature'),
  ] as const;

  it('preserves unsupported saved intent and unknown keys without permission reads or writes', async () => {
    const toggles = { 'tab-grouping': true, 'another-unsupported': false, 'imported-unknown': true };
    const containsPermissions = vi.fn(async () => false);
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => ({ toggles: { ...toggles, ...updates } }));
    const result = await disableFeaturesMissingBrowserPermissions(toggles, FIREFOX, {
      definitions: [definitions[1], feature('another-unsupported', ['tabGroups'], { chromium: true, firefox: false, safari: false })],
      containsPermissions, disableFeatures, knownRevokedPermissions: ['tabGroups'],
    });
    expect(result).toEqual(toggles); expect(result).not.toBe(toggles);
    expect(containsPermissions).not.toHaveBeenCalled(); expect(disableFeatures).not.toHaveBeenCalled();
  });

  it('atomically disables enabled owners whose grant is missing', async () => {
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => ({
      toggles: {
        'context-menu': updates['context-menu'] ?? true,
        'plain-feature': true,
        'tab-grouping': true,
      },
    }));
    const containsPermissions = vi.fn(async (permissions: readonly ManagedOptionalPermission[]) =>
      !permissions.includes('contextMenus'));

    const result = await disableFeaturesMissingBrowserPermissions(
      {
        'context-menu': true,
        'plain-feature': true,
        'tab-grouping': true,
      },
      CHROMIUM,
      { containsPermissions, definitions, disableFeatures },
    );

    expect(containsPermissions).toHaveBeenCalledWith(['contextMenus']);
    expect(containsPermissions).toHaveBeenCalledWith(['tabGroups']);
    expect(disableFeatures).toHaveBeenCalledOnce();
    expect(disableFeatures).toHaveBeenCalledWith({ 'context-menu': false });
    expect(result).toMatchObject({
      'context-menu': false,
      'plain-feature': true,
      'tab-grouping': true,
    });
  });

  it('treats a native revocation event as authoritative while contains is stale', async () => {
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => ({
      toggles: { 'context-menu': updates['context-menu'] ?? true },
    }));
    const containsPermissions = vi.fn(async () => true);

    await expect(disableFeaturesMissingBrowserPermissions(
      { 'context-menu': true },
      CHROMIUM,
      {
        containsPermissions,
        definitions: [feature('context-menu', ['contextMenus'])],
        disableFeatures,
        knownRevokedPermissions: ['contextMenus'],
      },
    )).resolves.toEqual({ 'context-menu': false });

    expect(containsPermissions).not.toHaveBeenCalled();
    expect(disableFeatures).toHaveBeenCalledWith({ 'context-menu': false });
  });
  it('disables a supported owner on permission failure while preserving unsupported intent', async () => {
    const disableFeatures = vi.fn(async (updates: Readonly<Record<string, boolean>>) => ({
      toggles: Object.fromEntries(
        Object.entries(updates).map(([id]) => [id, false]),
      ),
    }));

    await disableFeaturesMissingBrowserPermissions(
      { 'context-menu': true, 'tab-grouping': true },
      FIREFOX,
      {
        containsPermissions: vi.fn(async () => {
          throw new Error('permissions API unavailable');
        }),
        definitions,
        disableFeatures,
      },
    );

    expect(disableFeatures).toHaveBeenCalledWith({
      'context-menu': false,
    });
  });

  it('does not mutate toggles when every required grant is present', async () => {
    const disableFeatures = vi.fn();
    const toggles = { 'context-menu': true, 'plain-feature': true };

    await expect(disableFeaturesMissingBrowserPermissions(
      toggles,
      CHROMIUM,
      {
        containsPermissions: vi.fn(async () => true),
        definitions,
        disableFeatures,
      },
    )).resolves.toEqual(toggles);
    expect(disableFeatures).not.toHaveBeenCalled();
  });

  it('removes only permissions with no enabled supported owner', async () => {
    const removePermissions = vi.fn(async () => true);

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': true, 'tab-grouping': false },
      CHROMIUM,
      {
        containsPermissions: vi.fn(async () => true),
        definitions,
        permissionReservations: createTestPermissionReservations(),
        removePermissions,
      },
    )).resolves.toEqual(['tabGroups']);
    expect(removePermissions).toHaveBeenCalledWith(['tabGroups']);
  });

  it('retains a shared permission while at least one owner remains enabled', async () => {
    const sharedDefinitions = [
      feature('first', ['contextMenus']),
      feature('second', ['contextMenus']),
    ];
    const removePermissions = vi.fn(async () => true);

    await expect(removeUnusedBrowserPermissions(
      { first: false, second: true },
      CHROMIUM,
      { definitions: sharedDefinitions, permissionReservations: createTestPermissionReservations(), removePermissions },
    )).resolves.toEqual([]);
    expect(removePermissions).not.toHaveBeenCalled();
  });

  it('never removes an install-time Firefox permission', async () => {
    const removePermissions = vi.fn(async () => true);

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': false, 'tab-grouping': false },
      FIREFOX,
      {
        containsPermissions: vi.fn(async () => true),
        definitions,
        getRequestablePermissions: () => [],
        permissionReservations: createTestPermissionReservations(),
        removePermissions,
      },
    )).resolves.toEqual([]);
    expect(removePermissions).not.toHaveBeenCalled();
  });

  it.each(['false', 'throw'] as const)(
    'treats a production-broker %s removal result as an actionable failure',
    async (failureMode) => {
      const apiRemove = vi.fn(async () => {
        if (failureMode === 'throw') throw new Error('browser remove failed');
        return false;
      });
      const broker = createBrowserPermissionBroker({ remove: apiRemove });

      await expect(removeUnusedBrowserPermissions(
        { 'context-menu': false },
        CHROMIUM,
        {
          containsPermissions: vi.fn(async () => true),
          definitions: [feature('context-menu', ['contextMenus'])],
          permissionReservations: createTestPermissionReservations(),
          removePermissions: (permissions) => broker.remove(permissions),
        },
      )).rejects.toThrow('removal was not confirmed: contextMenus');
      expect(apiRemove).toHaveBeenCalledWith({ permissions: ['contextMenus'] });
    },
  );

  it('propagates removal failures so lifecycle reconciliation can retry', async () => {
    const expected = new Error('permission removal failed');

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': false },
      CHROMIUM,
      {
        containsPermissions: vi.fn(async () => true),
        definitions,
        permissionReservations: createTestPermissionReservations(),
        removePermissions: vi.fn(async () => {
          throw expected;
        }),
      },
    )).rejects.toBe(expected);
  });

  it('does not call remove for an unused permission that is already absent', async () => {
    const removePermissions = vi.fn(async () => true);

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': false },
      CHROMIUM,
      {
        containsPermissions: vi.fn(async () => false),
        definitions: [feature('context-menu', ['contextMenus'])],
        permissionReservations: createTestPermissionReservations(),
        removePermissions,
      },
    )).resolves.toEqual([]);
    expect(removePermissions).not.toHaveBeenCalled();
  });

  it('does not re-remove a permission identified by the native revocation event', async () => {
    const containsPermissions = vi.fn(async () => true);
    const removePermissions = vi.fn(async () => {
      throw new Error('contextMenus.remove is unavailable after native revocation');
    });

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': false },
      CHROMIUM,
      {
        containsPermissions,
        definitions: [feature('context-menu', ['contextMenus'])],
        knownRevokedPermissions: ['contextMenus'],
        permissionReservations: createTestPermissionReservations(),
        removePermissions,
      },
    )).resolves.toEqual([]);

    expect(containsPermissions).not.toHaveBeenCalled();
    expect(removePermissions).not.toHaveBeenCalled();
  });
  it('accepts a false removal only when an external revocation won the race', async () => {
    const containsPermissions = vi.fn()
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    await expect(removeUnusedBrowserPermissions(
      { 'context-menu': false },
      CHROMIUM,
      {
        containsPermissions,
        definitions: [feature('context-menu', ['contextMenus'])],
        permissionReservations: createTestPermissionReservations(),
        removePermissions: vi.fn(async () => false),
      },
    )).resolves.toEqual(['contextMenus']);
  });
});
