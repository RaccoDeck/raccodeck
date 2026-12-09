import { browser } from 'wxt/browser';
import { isNetSuiteHostname } from '../netsuite/hosts';

interface SidePanelTab {
  id?: number;
  windowId?: number;
  url?: string;
}

interface SidePanelBrowserApi {
  sidebarAction?: {
    close?: () => Promise<void> | void;
    open?: () => Promise<void> | void;
  };
  sidePanel?: {
    close?: (options: { tabId?: number; windowId?: number }) => Promise<void> | void;
    open?: (options: { tabId?: number; windowId?: number }) => Promise<void> | void;
    setOptions?: (options: { enabled?: boolean; path?: string; tabId?: number }) => Promise<void> | void;
    setPanelBehavior?: (behavior: { openPanelOnActionClick?: boolean }) => Promise<void> | void;
  };
  tabs?: {
    get?: (tabId: number) => Promise<SidePanelTab> | SidePanelTab;
    query?: (query?: { active?: boolean; currentWindow?: boolean }) => Promise<SidePanelTab[]> | SidePanelTab[];
  };
}

const SIDE_PANEL_PATH = 'sidepanel.html';

export function isNetSuiteLoggedInUrl(urlLike: string | undefined | null): boolean {
  if (!urlLike) return false;

  let parsed: URL;
  try {
    parsed = new URL(urlLike);
  } catch {
    return false;
  }

  if (!isNetSuiteHostname(parsed.hostname)) return false;

  const path = parsed.pathname.toLowerCase();
  if (path === '/pages/customerlogin.jsp') return false;
  if (path.startsWith('/app/login/secure/myroles/')) return true;
  if (path.startsWith('/app/login/secure/')) return false;

  return path.startsWith('/app/');
}

export async function keepSidePanelUserOpenedOnly(
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<void> {
  const sidePanel = browserLike.sidePanel;
  if (!sidePanel?.setPanelBehavior) return;

  try {
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
  } catch {
    // Older Chromium builds and non-Chromium browsers may expose only part of the API.
  }
}

export async function disableDefaultSidePanel(
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<void> {
  const sidePanel = browserLike.sidePanel;
  if (!sidePanel?.setOptions) return;

  try {
    await sidePanel.setOptions({ enabled: false });
  } catch {
    // Tab-scoped availability still protects supported pages if a browser rejects global options.
  }
}

export async function openSidePanelForTab(
  tab: SidePanelTab,
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<void> {
  if (typeof tab.id !== 'number') {
    throw new Error('No active browser tab is available for the side panel.');
  }
  if (!isNetSuiteLoggedInUrl(tab.url)) {
    throw new Error('Open a logged-in NetSuite page before opening the side panel.');
  }

  const sidebarAction = browserLike.sidebarAction;
  if (typeof sidebarAction?.open === 'function') {
    // Firefox requires this API call to happen directly in the user-gesture stack.
    await sidebarAction.open();
    return;
  }

  const sidePanel = browserLike.sidePanel;
  if (typeof sidePanel?.open !== 'function' || typeof sidePanel.setOptions !== 'function') {
    throw new Error('Side panel API is not available in this browser.');
  }

  await sidePanel.setOptions({ tabId: tab.id, path: SIDE_PANEL_PATH, enabled: true });
  await sidePanel.open({ tabId: tab.id });
}

export async function closeSidePanelForTab(
  tab: SidePanelTab,
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<boolean> {
  const sidebarAction = browserLike.sidebarAction;
  if (typeof sidebarAction?.close === 'function') {
    // Invoke Firefox synchronously, before the first await, to preserve the click gesture.
    await sidebarAction.close();
    return true;
  }

  const sidePanel = browserLike.sidePanel;
  if (typeof sidePanel?.close !== 'function') return false;

  if (typeof tab.id === 'number') {
    await sidePanel.close({ tabId: tab.id });
    return true;
  }

  throw new Error('No active browser tab is available for the side panel.');
}

export async function syncSidePanelAvailabilityForTab(
  tab: SidePanelTab,
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<void> {
  const sidePanel = browserLike.sidePanel;
  if (!sidePanel?.setOptions || typeof tab.id !== 'number') return;

  if (isNetSuiteLoggedInUrl(tab.url)) {
    await sidePanel.setOptions({ tabId: tab.id, path: SIDE_PANEL_PATH, enabled: true });
    return;
  }

  await sidePanel.setOptions({ tabId: tab.id, enabled: false });
}

export async function syncSidePanelAvailabilityForOpenTabs(
  browserLike: SidePanelBrowserApi = browser as unknown as SidePanelBrowserApi,
): Promise<void> {
  await disableDefaultSidePanel(browserLike);

  const queryTabs = browserLike.tabs?.query;
  if (!queryTabs) return;

  const tabs = await queryTabs({});
  await Promise.all(tabs.map((tab) => syncSidePanelAvailabilityForTab(tab, browserLike)));
}
