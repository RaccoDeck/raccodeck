import { describe, expect, it, vi } from 'vitest';
import {
  closeSidePanelForTab,
  disableDefaultSidePanel,
  isNetSuiteLoggedInUrl,
  keepSidePanelUserOpenedOnly,
  openSidePanelForTab,
  syncSidePanelAvailabilityForOpenTabs,
  syncSidePanelAvailabilityForTab,
} from '../src/core/browser/side-panel';

describe('side panel lifecycle', () => {
  it('keeps toolbar clicks routed to the popup instead of the side panel', async () => {
    const setPanelBehavior = vi.fn(async () => undefined);

    await keepSidePanelUserOpenedOnly({
      sidePanel: { setPanelBehavior },
    });

    expect(setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: false });
  });

  it('disables the global default side panel', async () => {
    const setOptions = vi.fn(async () => undefined);

    await disableDefaultSidePanel({
      sidePanel: { setOptions },
    });

    expect(setOptions).toHaveBeenCalledWith({ enabled: false });
  });

  it('detects only logged-in NetSuite app URLs as side-panel eligible', () => {
    expect(isNetSuiteLoggedInUrl('https://td3050000.app.netsuite.com/app/center/card.nl')).toBe(true);
    expect(isNetSuiteLoggedInUrl('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312')).toBe(
      true,
    );
    expect(isNetSuiteLoggedInUrl('https://td3050000.app.netsuite.com/app/login/secure/myroles/myroles.nl')).toBe(
      true,
    );
    expect(
      isNetSuiteLoggedInUrl(
        'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
      ),
    ).toBe(false);
    expect(isNetSuiteLoggedInUrl('https://system.netsuite.com/pages/customerlogin.jsp')).toBe(false);
    expect(isNetSuiteLoggedInUrl('https://example.com/app/center/card.nl')).toBe(false);
  });

  it('enables the side panel for logged-in NetSuite tabs', async () => {
    const setOptions = vi.fn(async () => undefined);

    await syncSidePanelAvailabilityForTab(
      { id: 7, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      { sidePanel: { setOptions } },
    );

    expect(setOptions).toHaveBeenCalledWith({ tabId: 7, path: 'sidepanel.html', enabled: true });
  });

  it('disables the side panel for login, external, and unknown tabs', async () => {
    const setOptions = vi.fn(async () => undefined);

    await syncSidePanelAvailabilityForTab(
      {
        id: 8,
        url: 'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl?redirect=%2Fapp%2Fcenter%2Fcard.nl',
      },
      { sidePanel: { setOptions } },
    );
    await syncSidePanelAvailabilityForTab(
      { id: 9, url: 'https://example.com/app/center/card.nl' },
      { sidePanel: { setOptions } },
    );
    await syncSidePanelAvailabilityForTab({ id: 10 }, { sidePanel: { setOptions } });

    expect(setOptions).toHaveBeenNthCalledWith(1, { tabId: 8, enabled: false });
    expect(setOptions).toHaveBeenNthCalledWith(2, { tabId: 9, enabled: false });
    expect(setOptions).toHaveBeenNthCalledWith(3, { tabId: 10, enabled: false });
  });

  it('syncs side-panel availability across open tabs', async () => {
    const setOptions = vi.fn(async () => undefined);
    const query = vi.fn(async () => [
      { id: 11, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      { id: 12, url: 'https://example.com/' },
    ]);

    await syncSidePanelAvailabilityForOpenTabs({
      sidePanel: { setOptions },
      tabs: { query },
    });

    expect(query).toHaveBeenCalledWith({});
    expect(setOptions).toHaveBeenNthCalledWith(1, { enabled: false });
    expect(setOptions).toHaveBeenNthCalledWith(2, { tabId: 11, path: 'sidepanel.html', enabled: true });
    expect(setOptions).toHaveBeenNthCalledWith(3, { tabId: 12, enabled: false });
  });

  it('still syncs tab availability if global default disable is rejected', async () => {
    const setOptions = vi
      .fn()
      .mockRejectedValueOnce(new Error('Global options are not supported'))
      .mockResolvedValue(undefined);
    const query = vi.fn(async () => [
      { id: 13, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
    ]);

    await syncSidePanelAvailabilityForOpenTabs({
      sidePanel: { setOptions },
      tabs: { query },
    });

    expect(query).toHaveBeenCalledWith({});
    expect(setOptions).toHaveBeenNthCalledWith(1, { enabled: false });
    expect(setOptions).toHaveBeenNthCalledWith(2, { tabId: 13, path: 'sidepanel.html', enabled: true });
  });

  it('opens a tab-specific side panel only from an eligible active tab', async () => {
    const open = vi.fn(async () => undefined);
    const setOptions = vi.fn(async () => undefined);

    await openSidePanelForTab(
      {
        id: 19,
        url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
        windowId: 2,
      },
      {
        sidePanel: { open, setOptions },
      },
    );

    expect(setOptions).toHaveBeenCalledWith({ tabId: 19, path: 'sidepanel.html', enabled: true });
    expect(open).toHaveBeenCalledWith({ tabId: 19 });
  });

  it('opens the Firefox sidebar directly in the user-gesture call stack', async () => {
    let invokedSynchronously = false;
    const open = vi.fn(() => {
      invokedSynchronously = true;
      return Promise.resolve();
    });

    const openPromise = openSidePanelForTab(
      {
        id: 19,
        url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      },
      {
        sidebarAction: { open },
      },
    );

    expect(invokedSynchronously).toBe(true);
    await expect(openPromise).resolves.toBeUndefined();
    expect(open).toHaveBeenCalledWith();
  });

  it('closes the tab-specific side panel when the browser supports it', async () => {
    const close = vi.fn(async () => undefined);

    const didClose = await closeSidePanelForTab(
      {
        id: 19,
        url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
        windowId: 2,
      },
      {
        sidePanel: { close },
      },
    );

    expect(didClose).toBe(true);
    expect(close).toHaveBeenCalledWith({ tabId: 19 });
  });

  it('closes the Firefox sidebar synchronously without tab options', async () => {
    let invokedSynchronously = false;
    const close = vi.fn(() => {
      invokedSynchronously = true;
      return Promise.resolve();
    });

    const closePromise = closeSidePanelForTab(
      {
        id: 19,
        url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312',
      },
      {
        sidebarAction: { close },
      },
    );

    expect(invokedSynchronously).toBe(true);
    await expect(closePromise).resolves.toBe(true);
    expect(close).toHaveBeenCalledWith();
  });

  it('requires a tab id for Chrome side-panel close instead of falling back to a window', async () => {
    const close = vi.fn(async () => undefined);

    await expect(
      closeSidePanelForTab(
        { windowId: 2 },
        { sidePanel: { close } },
      ),
    ).rejects.toThrow('No active browser tab is available for the side panel.');
    expect(close).not.toHaveBeenCalled();
  });

  it('reports unsupported side-panel close capability without throwing', async () => {
    await expect(
      closeSidePanelForTab(
        { id: 21, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
        { sidePanel: {} },
      ),
    ).resolves.toBe(false);
  });

  it('does not open the side panel outside a logged-in NetSuite page', async () => {
    const open = vi.fn(async () => undefined);
    const setOptions = vi.fn(async () => undefined);

    await expect(
      openSidePanelForTab(
        { id: 20, url: 'https://td3050000.app.netsuite.com/app/login/secure/enterpriselogin.nl' },
        { sidePanel: { open, setOptions } },
      ),
    ).rejects.toThrow('Open a logged-in NetSuite page before opening the side panel.');
    expect(setOptions).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
