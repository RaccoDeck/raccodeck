// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'netsuite-powertoys-test',
    sendMessage: vi.fn(),
  },
  windows: {
    get: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({
  browser: browserMock,
}));

import {
  isNetSuitePopupWindow,
  requestPopupAutoResize,
  shouldResizePopupWindow,
  entry,
  POPUP_RESIZE_MESSAGE_ACTION,
} from '../src/modules/popup-window-auto-resizer/module.entry';
import { popupWindowAutoResizerManifest } from '../src/modules/popup-window-auto-resizer/module.manifest';

describe('popup-window-auto-resizer module', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    browserMock.runtime.sendMessage.mockReset();
    browserMock.windows.update.mockReset();
  });

  it('declares expected manifest properties', () => {
    expect(popupWindowAutoResizerManifest.id).toBe('popup-window-auto-resizer');
    expect(popupWindowAutoResizerManifest.defaultEnabled).toBe(true);
    expect(popupWindowAutoResizerManifest.categoryKey).toBe('categoryNavigation');
    expect(popupWindowAutoResizerManifest.frameSupport).toBe('top');
  });

  it('rejects regular browser tabs even if they visit inventory URLs', () => {
    // A regular browser tab has visible toolbar or locationbar
    const regularTabWindow = {
      toolbar: { visible: true },
      locationbar: { visible: true },
      menubar: { visible: true },
      outerWidth: 1400,
      outerHeight: 900,
      screen: { availWidth: 1920, availHeight: 1080 },
    } as unknown as Window;
    (regularTabWindow as unknown as { top: Window }).top = regularTabWindow;

    expect(
      isNetSuitePopupWindow(
        regularTabWindow,
        'https://123456.app.netsuite.com/app/accounting/transactions/inventory/numbered/inventorydetail.nl?id=15474517',
      ),
    ).toBe(false);

    expect(
      isNetSuitePopupWindow(
        regularTabWindow,
        'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      ),
    ).toBe(false);
  });

  it('detects NetSuite standalone popup windows correctly', () => {
    // In NetSuite popup windows, browser chrome (toolbar/locationbar) is hidden
    const mockPopupWindow = {
      toolbar: { visible: false },
      locationbar: { visible: false },
      menubar: { visible: false },
      opener: {},
      outerWidth: 600,
      outerHeight: 500,
      screen: { availWidth: 1920, availHeight: 1080 },
    } as unknown as Window;
    (mockPopupWindow as unknown as { top: Window }).top = mockPopupWindow;

    expect(
      isNetSuitePopupWindow(
        mockPopupWindow,
        'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      ),
    ).toBe(true);

    expect(
      isNetSuitePopupWindow(
        mockPopupWindow,
        'https://123456.app.netsuite.com/app/common/search/searchresults.nl?nlpopup=T',
      ),
    ).toBe(true);

    // Frame inside parent should not qualify
    const mockChildFrame = {
      top: mockPopupWindow,
      outerWidth: 400,
      outerHeight: 300,
      toolbar: { visible: false },
      locationbar: { visible: false },
    } as unknown as Window;
    expect(
      isNetSuitePopupWindow(
        mockChildFrame,
        'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      ),
    ).toBe(false);
  });

  it('does not qualify windows that are already full screen or nearly full screen', () => {
    const largePopupWindow = {
      toolbar: { visible: false },
      locationbar: { visible: false },
      outerWidth: 1900,
      outerHeight: 1050,
      screen: { availWidth: 1920, availHeight: 1080 },
    } as unknown as Window;
    (largePopupWindow as unknown as { top: Window }).top = largePopupWindow;

    expect(
      isNetSuitePopupWindow(
        largePopupWindow,
        'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      ),
    ).toBe(false);
  });

  it('sends resize message with full monitor work area geometry to background script', async () => {
    const dispatchEvent = vi.fn();
    const mockWindow = {
      top: null as unknown as Window,
      toolbar: { visible: false },
      locationbar: { visible: false },
      opener: {},
      outerWidth: 700,
      outerHeight: 500,
      screen: { availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040, width: 1920, height: 1080 },
      dispatchEvent,
      location: {
        href: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      },
    } as unknown as Window;
    (mockWindow as unknown as { top: Window }).top = mockWindow;

    browserMock.runtime.sendMessage.mockResolvedValueOnce({ ok: true });

    const result = await requestPopupAutoResize(mockWindow);
    expect(result).toBe(true);
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: POPUP_RESIZE_MESSAGE_ACTION,
        availLeft: 0,
        availTop: 0,
        availWidth: 1920,
        availHeight: 1040,
        screenWidth: 1920,
        screenHeight: 1080,
      }),
    );
    expect(dispatchEvent).toHaveBeenCalledWith(expect.any(Event));
  });

  it('falls back to moveTo and resizeTo with monitor work area coordinates when background message fails', async () => {
    const resizeTo = vi.fn();
    const moveTo = vi.fn();
    const dispatchEvent = vi.fn();
    const mockWindow = {
      top: null as unknown as Window,
      toolbar: { visible: false },
      locationbar: { visible: false },
      opener: {},
      outerWidth: 700,
      outerHeight: 500,
      screen: { availLeft: 1920, availTop: 0, availWidth: 1920, availHeight: 1040, width: 1920, height: 1080 },
      resizeTo,
      moveTo,
      dispatchEvent,
      location: {
        href: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      },
    } as unknown as Window;
    (mockWindow as unknown as { top: Window }).top = mockWindow;

    browserMock.runtime.sendMessage.mockRejectedValueOnce(new Error('background unavailable'));

    const result = await requestPopupAutoResize(mockWindow);
    expect(result).toBe(true);
    // Respects current monitor's availLeft/availTop
    expect(moveTo).toHaveBeenCalledWith(1920, 0);
    expect(resizeTo).toHaveBeenCalledWith(1920, 1040);
    expect(dispatchEvent).toHaveBeenCalledWith(expect.any(Event));
  });

  it('executes entry.onEnable and onPageLoad only on actual popup windows', () => {
    const mockPopupWindow = {
      top: null as unknown as Window,
      toolbar: { visible: false },
      locationbar: { visible: false },
      opener: {},
      outerWidth: 600,
      outerHeight: 400,
      screen: { availLeft: 0, availTop: 0, availWidth: 1600, availHeight: 900 },
      location: {
        href: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      },
    } as unknown as Window;
    (mockPopupWindow as unknown as { top: Window }).top = mockPopupWindow;

    browserMock.runtime.sendMessage.mockResolvedValue({ ok: true });

    entry.onEnable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      uiAdapter: {
        hostDocument: { defaultView: mockPopupWindow } as unknown as Document,
      } as any,
    });

    entry.onPageLoad?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/inventorynumberrecord.nl?id=2300616',
      uiAdapter: {
        hostDocument: { defaultView: mockPopupWindow } as unknown as Document,
      } as any,
    });

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(2);
  });

  it('ignores entry.onEnable on normal tabs with visible toolbars', () => {
    const normalTabWindow = {
      top: null as unknown as Window,
      toolbar: { visible: true },
      locationbar: { visible: true },
      outerWidth: 1400,
      outerHeight: 900,
      screen: { availWidth: 1920, availHeight: 1080 },
      location: {
        href: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/numbered/inventorydetail.nl?id=15474517',
      },
    } as unknown as Window;
    (normalTabWindow as unknown as { top: Window }).top = normalTabWindow;

    entry.onEnable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/inventory/numbered/inventorydetail.nl?id=15474517',
      uiAdapter: {
        hostDocument: { defaultView: normalTabWindow } as unknown as Document,
      } as any,
    });

    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it('enforces strict background window validation through shouldResizePopupWindow', () => {
    // 1. Missing window
    expect(shouldResizePopupWindow(null).shouldResize).toBe(false);

    // 2. Regular browser window with tabs ('normal') -> MUST BE REJECTED
    const normalWindow = {
      type: 'normal',
      tabs: [{ id: 1 }, { id: 2 }],
      state: 'normal',
    };
    const normalResult = shouldResizePopupWindow(normalWindow);
    expect(normalResult.shouldResize).toBe(false);
    expect(normalResult.reason).toContain("type 'normal'");

    // 3. Popup window but with multiple tabs -> REJECTED
    const multiTabPopup = {
      type: 'popup',
      tabs: [{ id: 1 }, { id: 2 }],
      state: 'normal',
    };
    const multiResult = shouldResizePopupWindow(multiTabPopup);
    expect(multiResult.shouldResize).toBe(false);
    expect(multiResult.reason).toContain('2 tabs');

    // 4. Popup already maximized -> NO-OP
    const alreadyMaximized = {
      type: 'popup',
      tabs: [{ id: 1 }],
      state: 'maximized',
    };
    expect(shouldResizePopupWindow(alreadyMaximized).shouldResize).toBe(false);

    // 5. Valid single-tab popup window -> ACCEPTED FOR MAXIMIZING
    const validPopup = {
      type: 'popup',
      tabs: [{ id: 1 }],
      state: 'normal',
    };
    const validResult = shouldResizePopupWindow(validPopup);
    expect(validResult.shouldResize).toBe(true);
  });
});
