import { describe, expect, it, vi } from 'vitest';
import { createBrowserPermissionBroker } from '../src/core/permissions/browser-permission-broker';

describe('browser permission broker', () => {
  it('initiates the permission request synchronously in the user gesture', async () => {
    let inGesture = true;
    const contains = vi.fn(async () => false);
    const request = vi.fn(() => {
      expect(inGesture).toBe(true);
      expect(contains).not.toHaveBeenCalled();
      return Promise.resolve(true);
    });
    const broker = createBrowserPermissionBroker({ contains, request });

    const decision = broker.requestFromUserGesture(['contextMenus', 'contextMenus', 'tabGroups']);
    inGesture = false;

    await expect(decision).resolves.toEqual({
      permissions: ['contextMenus', 'tabGroups'],
      status: 'granted',
    });
    expect(request).toHaveBeenCalledWith({ permissions: ['contextMenus', 'tabGroups'] });
  });

  it('reports denial atomically and handles empty requests without the API', async () => {
    const request = vi.fn(async () => false);
    const broker = createBrowserPermissionBroker({ request });

    await expect(broker.requestFromUserGesture(['tabGroups'])).resolves.toEqual({
      permissions: ['tabGroups'],
      status: 'denied',
    });
    await expect(createBrowserPermissionBroker(undefined).requestFromUserGesture([])).resolves.toEqual({
      permissions: [],
      status: 'not-required',
    });
  });

  it('centralizes contains/remove with stable deduplication and fail-closed errors', async () => {
    const contains = vi.fn(async () => true);
    const remove = vi.fn(async () => true);
    const broker = createBrowserPermissionBroker({ contains, remove });

    await expect(broker.contains(['tabGroups', 'tabGroups'])).resolves.toBe(true);
    await expect(broker.remove(['contextMenus', 'contextMenus'])).resolves.toBe(true);
    expect(contains).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
    expect(remove).toHaveBeenCalledWith({ permissions: ['contextMenus'] });

    const throwing = createBrowserPermissionBroker({
      contains: async () => { throw new Error('contains failed'); },
      remove: async () => { throw new Error('remove failed'); },
    });
    await expect(throwing.contains(['contextMenus'])).resolves.toBe(false);
    await expect(throwing.remove(['contextMenus'])).resolves.toBe(false);
  });

  it('treats an install-time permission as available without requesting or removing it', async () => {
    const contains = vi.fn(async () => true);
    const remove = vi.fn(async () => true);
    const request = vi.fn(async () => true);
    const broker = createBrowserPermissionBroker(
      { contains, remove, request },
      { getInstallTimePermissions: () => ['contextMenus'] },
    );

    await expect(broker.requestFromUserGesture(['contextMenus'])).resolves.toEqual({
      permissions: ['contextMenus'],
      status: 'not-required',
    });
    await expect(broker.contains(['contextMenus'])).resolves.toBe(true);
    await expect(broker.remove(['contextMenus'])).resolves.toBe(true);

    expect(request).not.toHaveBeenCalled();
    expect(contains).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('filters install-time permissions while preserving the logical receipt', async () => {
    const contains = vi.fn(async () => true);
    const remove = vi.fn(async () => true);
    const request = vi.fn(async () => true);
    const broker = createBrowserPermissionBroker(
      { contains, remove, request },
      { getInstallTimePermissions: () => ['contextMenus'] },
    );

    await expect(
      broker.requestFromUserGesture(['contextMenus', 'tabGroups']),
    ).resolves.toEqual({
      permissions: ['contextMenus', 'tabGroups'],
      status: 'granted',
    });
    await expect(broker.contains(['contextMenus', 'tabGroups'])).resolves.toBe(true);
    await expect(broker.remove(['contextMenus', 'tabGroups'])).resolves.toBe(true);

    expect(request).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
    expect(contains).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
    expect(remove).toHaveBeenCalledWith({ permissions: ['tabGroups'] });
  });
});
