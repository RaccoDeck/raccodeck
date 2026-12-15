import { browser } from 'wxt/browser';
import type { BrowserSupport } from '../feature-contract';
import { safeExecute } from '../utils/async';

type BrowserKey = keyof BrowserSupport;

function detectFromUserAgent(): BrowserKey {
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent.toLowerCase();

  if (userAgent.includes('firefox')) return 'firefox';
  if (userAgent.includes('safari') && !userAgent.includes('chrom')) return 'safari';
  return 'chromium';
}

function detectFromExtensionUrl(): BrowserKey {
  // Device emulation can change a tab's user agent, but not the extension URL.
  try {
    const { protocol } = new URL(browser.runtime.getURL('/'));
    if (protocol === 'chrome-extension:') return 'chromium';
    if (protocol === 'moz-extension:') return 'firefox';
    if (protocol === 'safari-web-extension:') return 'safari';
  } catch {
    // Fall back when the runtime does not expose an extension URL.
  }
  return detectFromUserAgent();
}

export async function getBrowserSupport(): Promise<BrowserSupport> {
  const reported = await safeExecute(async (): Promise<BrowserKey | undefined> => {
    const info = await (browser.runtime as any).getBrowserInfo?.();
    const name = `${info?.name ?? ''}`.toLowerCase();
    if (name.includes('firefox')) return 'firefox';
    if (name.includes('safari')) return 'safari';
    if (name.includes('chrome') || name.includes('chromium') || name.includes('brave') || name.includes('edge')) {
      return 'chromium';
    }
    return undefined;
  }, undefined);
  const detected = reported ?? detectFromExtensionUrl();

  return {
    chromium: detected === 'chromium',
    firefox: detected === 'firefox',
    safari: detected === 'safari',
  };
}

export function isFeatureSupported(
  featureSupport: Partial<BrowserSupport> | undefined,
  browserSupport: BrowserSupport,
): boolean {
  if (!featureSupport) return true;

  const activeBrowser = (Object.keys(browserSupport) as BrowserKey[]).find((key) => browserSupport[key]);
  if (!activeBrowser) {
    return true;
  }

  return featureSupport[activeBrowser] !== false;
}

interface BrowserPanelCapabilities {
  sidebarAction?: {
    close?: unknown;
    open?: unknown;
  };
  sidePanel?: {
    close?: unknown;
    open?: unknown;
    setOptions?: unknown;
  };
}

export function hasSidePanelOpenApi(
  browserLike: Record<string, unknown> = browser as unknown as Record<string, unknown>,
): boolean {
  const panelApi = browserLike as BrowserPanelCapabilities;
  return (
    typeof panelApi.sidebarAction?.open === 'function'
    || (
      typeof panelApi.sidePanel?.open === 'function'
      && typeof panelApi.sidePanel.setOptions === 'function'
    )
  );
}

export function hasSidePanelCloseApi(
  browserLike: Record<string, unknown> = browser as unknown as Record<string, unknown>,
): boolean {
  const panelApi = browserLike as BrowserPanelCapabilities;
  return (
    typeof panelApi.sidebarAction?.close === 'function'
    || typeof panelApi.sidePanel?.close === 'function'
  );
}

export const hasSidePanelApi = hasSidePanelOpenApi;
