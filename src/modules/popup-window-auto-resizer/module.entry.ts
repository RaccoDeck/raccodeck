import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { browser } from 'wxt/browser';

export const POPUP_RESIZE_MESSAGE_ACTION = 'NSP_RESIZE_POPUP_WINDOW';

export interface PopupResizeRequest {
  action: typeof POPUP_RESIZE_MESSAGE_ACTION;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  screenWidth: number;
  screenHeight: number;
}

export function shouldResizePopupWindow(win: {
  type?: string;
  tabs?: unknown[];
  state?: string;
} | null | undefined): { shouldResize: boolean; reason?: string } {
  if (!win) {
    return { shouldResize: false, reason: 'Target window not found' };
  }
  // STRICT POPUP GUARD: The window MUST be of type 'popup'.
  // If it is 'normal' (a regular browser window with tabs), NEVER touch or resize it!
  if (win.type !== 'popup') {
    return { shouldResize: false, reason: `Window is type '${win.type}', not 'popup'` };
  }
  // If the window has multiple tabs, it is a regular multi-tab window: NEVER resize it!
  if (win.tabs && win.tabs.length > 1) {
    return { shouldResize: false, reason: `Window has ${win.tabs.length} tabs` };
  }
  // If already maximized or fullscreen, no-op
  if (win.state === 'maximized' || win.state === 'fullscreen') {
    return { shouldResize: false, reason: 'Window already maximized' };
  }
  return { shouldResize: true };
}

export function isNetSuitePopupWindow(win: Window = window, urlLike: string = win.location?.href ?? ''): boolean {
  try {
    // 1. Must be top frame
    if (win.top !== win) return false;

    // 2. Standard browser tab check: in Chrome/Firefox, if toolbar or locationbar is visible, it is a regular browser tab!
    // In standalone popups created via window.open(..., '', 'width=...,height=...'), toolbars are false.
    if (win.toolbar?.visible === true || win.locationbar?.visible === true || win.menubar?.visible === true) {
      return false;
    }

    const url = new URL(urlLike, 'https://netsuite.local');
    const pathname = url.pathname.toLowerCase();
    const search = url.search.toLowerCase();

    // 3. Must match a known popup route or popup URL parameter
    const isKnownPopupPath =
      pathname.includes('/inventorynumberrecord.nl') ||
      pathname.includes('/inventorydetail.nl') ||
      pathname.includes('/binlookup.nl') ||
      pathname.includes('/addressbook.nl') ||
      pathname.includes('/quickview.nl');

    const hasPopupParam =
      search.includes('nlpopup=t') ||
      search.includes('pop=t') ||
      search.includes('frame=be') ||
      search.includes('quicksearch=');

    if (!isKnownPopupPath && !hasPopupParam) {
      return false;
    }

    // 4. Must not already occupy nearly the full available screen
    const availWidth = win.screen?.availWidth || 1600;
    const availHeight = win.screen?.availHeight || 1000;
    if (win.outerWidth > 0 && win.outerHeight > 0) {
      if (win.outerWidth >= availWidth * 0.95 && win.outerHeight >= availHeight * 0.95) {
        return false;
      }
    }

    return true;
  } catch {
    return false;
  }
}

export async function requestPopupAutoResize(win: Window = window): Promise<boolean> {
  const availLeft = (win.screen as unknown as { availLeft?: number })?.availLeft ?? 0;
  const availTop = (win.screen as unknown as { availTop?: number })?.availTop ?? 0;
  const availWidth = win.screen?.availWidth || 1600;
  const availHeight = win.screen?.availHeight || 1000;
  const screenWidth = win.screen?.width || availWidth;
  const screenHeight = win.screen?.height || availHeight;

  try {
    const response = await browser.runtime.sendMessage({
      action: POPUP_RESIZE_MESSAGE_ACTION,
      availLeft,
      availTop,
      availWidth,
      availHeight,
      screenWidth,
      screenHeight,
    });
    if (response && typeof response === 'object' && 'ok' in response && (response as { ok?: boolean }).ok) {
      try {
        win.dispatchEvent(new Event('resize'));
      } catch {
        // ignore
      }
      return true;
    }
  } catch {
    // Runtime message might fail in unit tests or isolated contexts
  }

  // Local fallback: move to monitor available top-left and expand to available dimensions
  try {
    if (typeof win.moveTo === 'function') {
      win.moveTo(availLeft, availTop);
    }
    if (typeof win.resizeTo === 'function') {
      win.resizeTo(availWidth, availHeight);
    }
    try {
      win.dispatchEvent(new Event('resize'));
    } catch {
      // ignore
    }
    return true;
  } catch {
    // ignore
  }
  return false;
}

function handlePopupResize(context: FeatureContext): void {
  const win = (context.uiAdapter?.hostDocument?.defaultView ?? window) as Window;
  if (isNetSuitePopupWindow(win, context.url || win.location?.href || '')) {
    requestPopupAutoResize(win).catch(() => undefined);
  }
}

export const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    handlePopupResize(context);
  },
  onPageLoad(context: FeatureContext) {
    handlePopupResize(context);
  },
};

export default entry;
