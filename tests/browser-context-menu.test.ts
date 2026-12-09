import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  default as browserContextMenuEntry,
  browserContextMenuActions,
  buildBrowserContextMenuItems,
  isAllowedContextMenuPageUrl,
  runBrowserContextMenuAction,
} from '../src/modules/browser-context-menu/module.entry';
import { browser } from 'wxt/browser';
import { FEATURE_ACTION_MESSAGE_VERSION } from '../src/core/messaging/feature-actions';

vi.mock('wxt/browser', () => ({
  browser: {
    tabs: {
      sendMessage: vi.fn(),
    },
  },
}));

const sendMessage = vi.mocked(browser.tabs.sendMessage);

describe('browser context menu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete (browser as unknown as { contextMenus?: unknown }).contextMenus;
    delete (browser as unknown as { permissions?: unknown }).permissions;
  });

  it('builds one parent menu and child actions scoped to NetSuite pages', () => {
    const items = buildBrowserContextMenuItems();

    expect(items[0]).toMatchObject({
      id: 'nsp-browser-context-menu',
      title: 'RaccoDeck',
    });
    expect(items).toHaveLength(browserContextMenuActions.length + 1);
    for (const item of items) {
      expect(item.contexts).toEqual(['page', 'selection', 'link']);
      expect(item.documentUrlPatterns?.some((pattern) => pattern.includes('netsuite.com'))).toBe(true);
    }
    for (const child of items.slice(1)) {
      expect(child.parentId).toBe('nsp-browser-context-menu');
    }
    expect(items.find((item) => item.id === 'nsp-copy-record-id')?.visible).toBe(false);
  });

  it('reveals Copy ID only for persistent Classic or Redwood record URLs', async () => {
    const shownListeners: Array<(info: { pageUrl?: string }) => void> = [];
    const update = vi.fn((_id, _properties, callback?: () => void) => callback?.());
    const removeShown = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: vi.fn((_item, callback?: () => void) => callback?.()),
      remove: vi.fn((_id, callback?: () => void) => callback?.()),
      update,
      refresh: vi.fn(),
      onClicked: { addListener: vi.fn(), removeListener: vi.fn() },
      onShown: { addListener: vi.fn((listener) => shownListeners.push(listener)), removeListener: removeShown },
    };
    await browserContextMenuEntry.onEnable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' });
    shownListeners[0]({ pageUrl: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312' });
    shownListeners[0]({ pageUrl: 'https://td3050000.app.netsuite.com/app/center/card.nl' });
    expect(update).toHaveBeenNthCalledWith(1, 'nsp-copy-record-id', { visible: true });
    expect(update).toHaveBeenNthCalledWith(2, 'nsp-copy-record-id', { visible: false });
    await browserContextMenuEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' });
    expect(removeShown).toHaveBeenCalledWith(shownListeners[0]);
  });

  it('puts bounded direct copies before the safe launcher panels', () => {
    expect(browserContextMenuActions.slice(0, 2).map((action) => action.directAction)).toEqual(['copy-menu-path', 'copy-record-id']);
    expect(browserContextMenuActions.slice(2).map((action) => action.featureId)).toEqual([
      'command-palette',
      'url-context-tools',
      'page-local-index',
      'field-id-overlay',
      'record-inspector',
      'record-exporter',
      'quick-search-palette',
      'split-view-shell',
    ]);
  });

  it('accepts only NetSuite page URLs for click execution', () => {
    expect(isAllowedContextMenuPageUrl('https://td3050000.app.netsuite.com/app/center/card.nl')).toBe(true);
    expect(isAllowedContextMenuPageUrl('https://system.netsuite.com/app/common/search/search.nl')).toBe(true);
    expect(isAllowedContextMenuPageUrl('https://example.com/app/center/card.nl')).toBe(false);
    expect(isAllowedContextMenuPageUrl('not a url')).toBe(false);
    expect(isAllowedContextMenuPageUrl(undefined)).toBe(false);
  });

  it('delegates activation consent and action execution to the NetSuite content boundary', async () => {
    sendMessage.mockImplementation(async (_tabId, message: any) => ({ ok: true, requestId: message.requestId }) as never);

    await expect(
      runBrowserContextMenuAction(
        'nsp-open-record-inspector',
        321,
        'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      ),
    ).resolves.toBe(true);

    expect(sendMessage).toHaveBeenCalledWith(321, expect.objectContaining({
      activateIfDisabled: true,
      expectedUrl: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      featureId: 'record-inspector',
      requestId: expect.any(String),
      source: 'context-menu',
      type: 'nsp:feature-action',
      version: FEATURE_ACTION_MESSAGE_VERSION,
    }), { frameId: 0 });
  });

  it('does not message tabs for unknown, missing, or non-NetSuite menu clicks', async () => {
    await expect(runBrowserContextMenuAction('unknown-menu-id', 321, 'https://td3050000.app.netsuite.com/app/center/card.nl')).resolves.toBe(false);
    await expect(runBrowserContextMenuAction('nsp-open-record-inspector', undefined, 'https://td3050000.app.netsuite.com/app/center/card.nl')).resolves.toBe(false);
    await expect(runBrowserContextMenuAction('nsp-open-record-inspector', 321, 'https://example.com/app/center/card.nl')).resolves.toBe(false);

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('rejects missing or partial native APIs and retries cleanly when the API returns', async () => {
    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('Context Menus API is unavailable after permission grant.');

    const partialCreate = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: partialCreate,
      onClicked: { addListener: vi.fn() },
    };
    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('Context Menus API is unavailable after permission grant.');
    expect(partialCreate).not.toHaveBeenCalled();

    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    const removeListener = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };

    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length);
    expect(addListener).toHaveBeenCalledTimes(1);

    await browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it('registers and removes the Chromium context menu lifecycle cleanly', async () => {
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    const removeListener = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: {
        addListener,
        removeListener,
      },
    };

    await browserContextMenuEntry.onEnable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' });

    const items = buildBrowserContextMenuItems();
    expect(remove).toHaveBeenCalledTimes(items.length);
    expect(remove.mock.calls.map(([id]) => id)).toEqual(items.map((item) => item.id).reverse());
    expect(create).toHaveBeenCalledTimes(items.length);
    expect(create.mock.calls.map(([item]) => item.id)).toEqual(items.map((item) => item.id));
    expect(addListener).toHaveBeenCalledTimes(1);

    await browserContextMenuEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' });

    expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
    expect(remove).toHaveBeenCalledTimes(items.length * 2);
  });

  it('rejects disable cleanup without a removal API and retries after recovery', async () => {
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: vi.fn(),
      onClicked: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    };

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('Context menu removal is unavailable.');

    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: vi.fn(),
      remove,
      onClicked: {
        addListener: vi.fn(),
        removeListener: vi.fn(),
      },
    };

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length);
  });

  it('rolls back a listener that throws after partial registration', async () => {
    const activeListeners: Array<(info: { menuItemId: string | number }) => void> = [];
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn((listener) => {
      activeListeners.push(listener);
      throw new Error('listener install failed');
    });
    const removeListener = vi.fn((listener) => {
      const index = activeListeners.indexOf(listener);
      if (index >= 0) activeListeners.splice(index, 1);
    });
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };

    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('listener install failed');

    expect(addListener).toHaveBeenCalledTimes(1);
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(activeListeners).toEqual([]);
    expect(remove).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length * 2);
  });

  it('retains failed listener cleanup and retries it after the native API recovers', async () => {
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    let listenerCleanupFails = true;
    const removeListener = vi.fn(() => {
      if (listenerCleanupFails) throw new Error('listener cleanup failed');
    });
    const contextMenusApi = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };
    (browser as unknown as { contextMenus: unknown }).contextMenus = contextMenusApi;

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('listener cleanup failed');
    expect(removeListener).toHaveBeenCalledTimes(1);

    listenerCleanupFails = false;

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(removeListener).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length * 3);

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(addListener).toHaveBeenCalledTimes(2);

    await browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(removeListener).toHaveBeenCalledTimes(3);
  });

  it('rejects a queued activation when the native API becomes partial without leaving active state', async () => {
    let releaseFirstRemoval!: () => void;
    let signalFirstRemoval!: () => void;
    const firstRemovalStarted = new Promise<void>((resolve) => {
      signalFirstRemoval = resolve;
    });
    let shouldBlockRemoval = true;
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => {
      if (shouldBlockRemoval) {
        shouldBlockRemoval = false;
        signalFirstRemoval();
        return new Promise<void>((resolve) => {
          releaseFirstRemoval = () => {
            callback?.();
            resolve();
          };
        });
      }
      callback?.();
      return undefined;
    });
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const completeApi = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };
    (browser as unknown as { contextMenus: unknown }).contextMenus = completeApi;

    const firstEnable = browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    await firstRemovalStarted;
    const queuedEnable = browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    const partialCreate = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: partialCreate,
      onClicked: { addListener: vi.fn() },
    };

    const firstFailure = expect(firstEnable).rejects.toThrow(
      'Context Menus API is unavailable after permission grant.',
    );
    const queuedFailure = expect(queuedEnable).rejects.toThrow(
      'Context Menus API is unavailable after permission grant.',
    );
    releaseFirstRemoval();
    await Promise.all([firstFailure, queuedFailure]);

    expect(create).not.toHaveBeenCalled();
    expect(partialCreate).not.toHaveBeenCalled();
    expect(addListener).not.toHaveBeenCalled();
    expect(removeListener).not.toHaveBeenCalled();

    (browser as unknown as { contextMenus: unknown }).contextMenus = completeApi;
    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length);
    expect(addListener).toHaveBeenCalledTimes(1);

    await browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it('accepts native cleanup after external permission revocation and clears stale ownership', async () => {
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const contains = vi.fn(async () => true);
    (browser as unknown as { permissions: unknown }).permissions = { contains };
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(addListener).toHaveBeenCalledTimes(1);

    contains.mockResolvedValue(false);
    delete (browser as unknown as { contextMenus?: unknown }).contextMenus;

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(removeListener).not.toHaveBeenCalled();

    const recoveredCreate = vi.fn((_item, callback?: () => void) => callback?.());
    const recoveredRemove = vi.fn((_id, callback?: () => void) => callback?.());
    const recoveredAddListener = vi.fn();
    const recoveredRemoveListener = vi.fn();
    contains.mockResolvedValue(true);
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create: recoveredCreate,
      remove: recoveredRemove,
      onClicked: {
        addListener: recoveredAddListener,
        removeListener: recoveredRemoveListener,
      },
    };

    await expect(browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(recoveredCreate).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length);
    expect(recoveredAddListener).toHaveBeenCalledTimes(1);

    await browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    expect(recoveredRemoveListener).toHaveBeenCalledTimes(1);
  });

  it('uses the explicit native revocation signal when Chrome permission state is stale', async () => {
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const contains = vi.fn(async () => true);
    (browser as unknown as { permissions: unknown }).permissions = { contains };
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });

    delete (browser as unknown as { contextMenus?: unknown }).contextMenus;
    removeListener.mockImplementation(() => {
      throw new Error("'contextMenus.onClicked.removeListener' is not available in this context.");
    });
    remove.mockImplementation(() => {
      throw new Error("'contextMenus.remove' is not available in this context.");
    });

    await expect(browserContextMenuEntry.onDisable?.({
      revokedPermissions: ['contextMenus'],
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(removeListener).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledTimes(buildBrowserContextMenuItems().length);
  });
  it('rechecks permission state when Chrome removes the API before contains catches up', async () => {
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => callback?.());
    const addListener = vi.fn();
    const removeListener = vi.fn();
    const contains = vi.fn(async () => true);
    (browser as unknown as { permissions: unknown }).permissions = { contains };
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: { addListener, removeListener },
    };

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });

    contains
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    delete (browser as unknown as { contextMenus?: unknown }).contextMenus;
    removeListener.mockImplementation(() => {
      throw new Error("'contextMenus.onClicked.removeListener' is not available in this context.");
    });
    remove.mockImplementation(() => {
      throw new Error("'contextMenus.remove' is not available in this context.");
    });

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).resolves.toBeUndefined();
    expect(contains).toHaveBeenCalledTimes(4);
  });

  it('propagates a real menu cleanup failure before permission revocation', async () => {
    let failCleanup = false;
    const create = vi.fn((_item, callback?: () => void) => callback?.());
    const remove = vi.fn((_id, callback?: () => void) => {
      if (failCleanup) return Promise.reject(new Error('cleanup failed'));
      callback?.();
      return undefined;
    });
    const addListener = vi.fn();
    const removeListener = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: {
        addListener,
        removeListener,
      },
    };

    await browserContextMenuEntry.onEnable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    });
    failCleanup = true;

    await expect(browserContextMenuEntry.onDisable?.({
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    })).rejects.toThrow('cleanup failed');
  });

  it('serializes overlapping context menu registrations to avoid duplicate Chromium IDs', async () => {
    const activeMenuIds = new Set<string>();
    const duplicateMenuIds: string[] = [];
    const create = vi.fn((item: { id: string }, callback?: () => void) => {
      if (activeMenuIds.has(item.id)) {
        duplicateMenuIds.push(item.id);
      }
      activeMenuIds.add(item.id);
      callback?.();
    });
    const remove = vi.fn((id: string, callback?: () => void) => {
      activeMenuIds.delete(id);
      callback?.();
    });
    const addListener = vi.fn();
    const removeListener = vi.fn();
    (browser as unknown as { contextMenus: unknown }).contextMenus = {
      create,
      remove,
      onClicked: {
        addListener,
        removeListener,
      },
    };

    await Promise.all([
      browserContextMenuEntry.onEnable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }),
      browserContextMenuEntry.onEnable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }),
    ]);

    const items = buildBrowserContextMenuItems();
    expect(duplicateMenuIds).toEqual([]);
    expect(create).toHaveBeenCalledTimes(items.length * 2);
    expect(addListener).toHaveBeenCalledTimes(1);
    expect(activeMenuIds).toEqual(new Set(items.map((item) => item.id)));

    await browserContextMenuEntry.onDisable?.({ url: 'https://td3050000.app.netsuite.com/app/center/card.nl' });

    expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
    expect(activeMenuIds.size).toBe(0);
  });
});
