import { browser } from 'wxt/browser';
import {
  NETSUITE_MATCH_PATTERNS,
  matchesNetSuiteMatchPatterns,
} from '../netsuite/hosts';

export const PACKAGED_CONTENT_SCRIPT_FILE = 'content-scripts/content.js';
export const CONTENT_SCRIPT_HEALTH_MESSAGE = 'netsuite-powertoys-content-health';
export const CONTENT_SCRIPT_HEALTH_VERSION = 3;
export const CONTENT_SCRIPT_RUNTIME_ATTRIBUTE = 'data-nsp-content-runtime';
export const CONTENT_SCRIPT_RUNTIME_PROBE_EVENT = 'nsp:content-runtime-probe';
export const CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE =
  'netsuite-powertoys-wrapper-frame-ready';
export const CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION = 1;

export interface ContentScriptWrapperFrameReadyMessage {
  type: typeof CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE;
  version: typeof CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION;
}

export interface ContentScriptHealthRequest {
  expectedUrl: string;
  type: typeof CONTENT_SCRIPT_HEALTH_MESSAGE;
  version: typeof CONTENT_SCRIPT_HEALTH_VERSION;
}

export interface ContentScriptHealthResponse {
  ok: true;
  type: typeof CONTENT_SCRIPT_HEALTH_MESSAGE;
  url: string;
  version: typeof CONTENT_SCRIPT_HEALTH_VERSION;
}

interface ReinjectionTab {
  id?: number;
  url?: string;
}

interface ContentScriptInjectionDetails {
  files: string[];
  injectImmediately: true;
  target: {
    tabId: number;
  };
  world: 'ISOLATED';
}

export interface ContentScriptReinjectionBrowserApi {
  runtime?: {
    getManifest?: () => { manifest_version?: number };
    getURL?: (path: string) => string;
  };
  scripting?: {
    executeScript?: (
      details: ContentScriptInjectionDetails,
    ) => Promise<unknown> | unknown;
  };
  tabs?: {
    query?: (
      queryInfo: { discarded: false; url: string[] },
    ) => Promise<ReinjectionTab[]> | ReinjectionTab[];
    sendMessage?: (
      tabId: number,
      message: ContentScriptHealthRequest,
      options: { frameId: 0 },
    ) => Promise<unknown> | unknown;
  };
}

export interface ContentScriptReinjectionResult {
  attemptedTabIds: number[];
  failedTabIds: number[];
  injectedTabIds: number[];
}

function emptyResult(): ContentScriptReinjectionResult {
  return {
    attemptedTabIds: [],
    failedTabIds: [],
    injectedTabIds: [],
  };
}

function isChromeMv3Runtime(
  browserLike: ContentScriptReinjectionBrowserApi,
): boolean {
  const runtimeApi = browserLike.runtime;
  const getManifest = runtimeApi?.getManifest;
  const getURL = runtimeApi?.getURL;
  if (typeof getManifest !== 'function' || typeof getURL !== 'function') {
    return false;
  }

  try {
    return (
      getManifest.call(runtimeApi).manifest_version === 3
      && getURL.call(runtimeApi, '').startsWith('chrome-extension://')
    );
  } catch {
    return false;
  }
}

function buildInjectionDetails(
  tabId: number,
): ContentScriptInjectionDetails {
  return {
    files: [PACKAGED_CONTENT_SCRIPT_FILE],
    injectImmediately: true,
    target: { tabId },
    world: 'ISOLATED',
  };
}

export function isContentScriptHealthRequest(
  value: unknown,
): value is ContentScriptHealthRequest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Object.keys(candidate).length === 3
    && candidate.type === CONTENT_SCRIPT_HEALTH_MESSAGE
    && candidate.version === CONTENT_SCRIPT_HEALTH_VERSION
    && typeof candidate.expectedUrl === 'string'
    && candidate.expectedUrl.length > 0
    && candidate.expectedUrl.length <= 32768;
}

export function isContentScriptWrapperFrameReadyMessage(
  value: unknown,
): value is ContentScriptWrapperFrameReadyMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Object.keys(candidate).length === 2
    && candidate.type === CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE
    && candidate.version === CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION;
}

export function buildContentScriptHealthResponse(
  request: ContentScriptHealthRequest,
  currentUrl: string,
  runtimeActive: boolean,
): ContentScriptHealthResponse | undefined {
  if (!runtimeActive || request.expectedUrl !== currentUrl) return undefined;
  return {
    ok: true,
    type: CONTENT_SCRIPT_HEALTH_MESSAGE,
    url: currentUrl,
    version: CONTENT_SCRIPT_HEALTH_VERSION,
  };
}

function isContentScriptHealthResponse(
  value: unknown,
  expectedUrl: string,
): value is ContentScriptHealthResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Object.keys(candidate).length === 4
    && candidate.ok === true
    && candidate.type === CONTENT_SCRIPT_HEALTH_MESSAGE
    && candidate.version === CONTENT_SCRIPT_HEALTH_VERSION
    && candidate.url === expectedUrl;
}

export function isNextEmbeddedClassicWrapperUrl(urlLike: string): boolean {
  try {
    const url = new URL(urlLike);
    return matchesNetSuiteMatchPatterns(url.href)
      && /^\/next\/app\//i.test(url.pathname)
      && /\.nl$/i.test(url.pathname);
  } catch {
    return false;
  }
}

async function injectIntoTab(
  tabId: number,
  executeScript: (
    details: ContentScriptInjectionDetails,
  ) => Promise<unknown> | unknown,
): Promise<boolean> {
  try {
    await executeScript(buildInjectionDetails(tabId));
    return true;
  } catch (error) {
    console.warn(
      '[background] content script reinjection failed for NetSuite tab',
      tabId,
      error,
    );
    return false;
  }
}

export async function reinjectContentScriptIntoOpenNetSuiteTabs(
  browserLike: ContentScriptReinjectionBrowserApi =
    browser as unknown as ContentScriptReinjectionBrowserApi,
): Promise<ContentScriptReinjectionResult> {
  const scriptingApi = browserLike.scripting;
  const tabsApi = browserLike.tabs;
  const executeScript = scriptingApi?.executeScript;
  const queryTabs = tabsApi?.query;
  if (
    !isChromeMv3Runtime(browserLike)
    || typeof executeScript !== 'function'
    || typeof queryTabs !== 'function'
  ) {
    return emptyResult();
  }

  const tabs = await queryTabs.call(tabsApi, {
    discarded: false,
    url: [...NETSUITE_MATCH_PATTERNS],
  });
  const attemptedTabIds = [...new Set(tabs.flatMap((tab) => (
    typeof tab.id === 'number'
    && Number.isSafeInteger(tab.id)
    && tab.id >= 0
    && typeof tab.url === 'string'
    && matchesNetSuiteMatchPatterns(tab.url)
      ? [tab.id]
      : []
  )))];
  const executePackagedContentScript = (
    details: ContentScriptInjectionDetails,
  ) => executeScript.call(scriptingApi, details);
  const outcomes = await Promise.all(
    attemptedTabIds.map(async (tabId) => ({
      injected: await injectIntoTab(tabId, executePackagedContentScript),
      tabId,
    })),
  );

  return {
    attemptedTabIds,
    failedTabIds: outcomes
      .filter((outcome) => !outcome.injected)
      .map((outcome) => outcome.tabId),
    injectedTabIds: outcomes
      .filter((outcome) => outcome.injected)
      .map((outcome) => outcome.tabId),
  };
}

export async function ensureContentScriptInCompletedNextWrapper(
  tab: ReinjectionTab,
  browserLike: ContentScriptReinjectionBrowserApi =
    browser as unknown as ContentScriptReinjectionBrowserApi,
): Promise<'active' | 'injected' | 'skipped' | 'failed'> {
  const tabId = tab.id;
  const url = tab.url;
  const scriptingApi = browserLike.scripting;
  const tabsApi = browserLike.tabs;
  const executeScript = scriptingApi?.executeScript;
  const sendMessage = tabsApi?.sendMessage;
  if (
    !isChromeMv3Runtime(browserLike)
    || typeof tabId !== 'number'
    || !Number.isSafeInteger(tabId)
    || tabId < 0
    || typeof url !== 'string'
    || !isNextEmbeddedClassicWrapperUrl(url)
    || typeof executeScript !== 'function'
    || typeof sendMessage !== 'function'
  ) {
    return 'skipped';
  }

  const request: ContentScriptHealthRequest = {
    expectedUrl: url,
    type: CONTENT_SCRIPT_HEALTH_MESSAGE,
    version: CONTENT_SCRIPT_HEALTH_VERSION,
  };
  try {
    const response = await sendMessage.call(tabsApi, tabId, request, { frameId: 0 });
    if (isContentScriptHealthResponse(response, url)) return 'active';
  } catch {
    // A missing receiver is the expected signal after NetSuite replaces the
    // initial Next wrapper document during bootstrap.
  }

  return await injectIntoTab(
    tabId,
    (details) => executeScript.call(scriptingApi, details),
  ) ? 'injected' : 'failed';
}
