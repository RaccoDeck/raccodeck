import { getJourneyNextTarget } from '../netsuite/journey-target';
import { browser } from 'wxt/browser';
import {
  PAGE_READ_MAIN_WORLD_SOURCE,
  PAGE_READ_OPERATION_RESPONSE,
  clampPageReadTimeout,
  getRecordScriptWorkflowValidationDiagnostic,
  isPageReadMainWorldResult,
  isPageReadOperationRequest,
  validatePageReadBridgeResult,
  type PageReadOperationResponse,
} from '../messaging/page-read-operations';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getBrowserSupport } from '../browser/capabilities';
import {
  buildPageReadMainWorldSource,
} from './page-read-main-world';

interface PageReadMessageSender {
  documentId?: string;
  frameId?: number;
  id?: string;
  tab?: {
    id?: number;
    url?: string;
  };
  url?: string;
}

interface UserScriptsExecutor {
  execute<T>(injection: {
    injectImmediately?: boolean;
    js: [{ code: string }];
    target: { documentIds?: string[]; frameIds?: number[]; tabId: number };
    world: 'MAIN';
  }): Promise<Array<{ documentId: string; error?: string; frameId: number; result?: T }>>;
}

interface ScriptingExecutor {
  executeScript<T>(injection: {
    args: [string];
    func: (source: string) => Promise<T>;
    target: { allFrames?: boolean; documentIds?: string[]; frameIds?: number[]; tabId: number };
    world: 'MAIN';
  }): Promise<Array<{ documentId?: string; error?: string; frameId: number; result?: T }>>;
}

function failure(
  command: PageReadOperationResponse['command'],
  correlationId: string,
  error: string,
  fallback?: PageReadOperationResponse['fallback'],
): PageReadOperationResponse {
  return {
    command,
    correlationId,
    fallback,
    result: { ok: false, error: error.slice(0, 4_096) || 'Page read failed.' },
    source: PAGE_READ_OPERATION_RESPONSE,
  };
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isSamePage(left: URL, right: URL): boolean {
  return (
    left.origin === right.origin &&
    left.pathname === right.pathname &&
    left.search === right.search
  );
}

function isSameNextRoute(left: URL, right: URL): boolean {
  return (
    left.origin === right.origin &&
    left.pathname === right.pathname &&
    left.pathname.toLowerCase().startsWith('/next/') &&
    right.pathname.toLowerCase().startsWith('/next/')
  );
}

function validateSenderAndTarget(
  request: ReturnType<typeof getValidatedRequest>,
  sender: PageReadMessageSender,
): { frameId: number; pageUrl: URL; tabId: number; historyDocument?: string } | { error: string } {
  if (!sender.id || sender.id !== browser.runtime.id) {
    return { error: 'Page read source extension did not match.' };
  }
  if (!Number.isInteger(sender.tab?.id)) {
    return { error: 'Page read sender tab is missing.' };
  }
  if (!Number.isInteger(sender.frameId ?? 0) || Number(sender.frameId ?? 0) < 0) {
    return { error: 'Page read sender frame is invalid.' };
  }
  if (sender.documentId !== undefined && (
    typeof sender.documentId !== 'string'
    || !sender.documentId.trim()
    || sender.documentId.length > 128
  )) {
    return { error: 'Page read sender document is invalid.' };
  }

  const senderUrl = parseUrl(sender.url ?? sender.tab?.url ?? '');
  const pageUrl = parseUrl(request.pageUrl);
  if (!senderUrl || !pageUrl) {
    return { error: 'Page read URL is invalid.' };
  }
  if (
    senderUrl.username ||
    senderUrl.password ||
    senderUrl.port ||
    pageUrl.username ||
    pageUrl.password ||
    pageUrl.port
  ) {
    return { error: 'Page read URL credentials and custom ports are not allowed.' };
  }
  if (
    !matchesNetSuiteMatchPatterns(senderUrl.href) ||
    !matchesNetSuiteMatchPatterns(pageUrl.href)
  ) {
    return { error: 'Page reads are restricted to approved NetSuite HTTPS hosts.' };
  }
  // NetSuite Next can update transient query parameters between the content
  // script snapshot and Chrome's MessageSender snapshot while keeping the
  // authenticated SPA route (including its record id) unchanged.
  let historyDocument: string | undefined;
  if (!isSamePage(senderUrl, pageUrl) && !isSameNextRoute(senderUrl, pageUrl)) {
    // Chromium can retain the document's initial sender URL after pushState.
    // Only a document-bound Journey read may follow a change of transaction.
    const route = getJourneyNextTarget(pageUrl.href);
    if (request.command !== 'transactionJourneySearch' || sender.frameId !== 0 || !sender.documentId || !sender.url
      || senderUrl.origin !== pageUrl.origin || !getJourneyNextTarget(senderUrl.href)
      || !route || route.recordId !== request.payload.recordId || route.recordType !== request.payload.recordType
      || request.payload.documentTimeOrigin === undefined || new URL(String(request.payload.url)).origin !== pageUrl.origin) {
      return { error: 'Page read target no longer matches the requesting NetSuite page.' };
    }
    historyDocument = sender.documentId;
  }

  return {
    frameId: Number(sender.frameId ?? 0),
    historyDocument,
    pageUrl,
    tabId: Number(sender.tab?.id),
  };
}

function getValidatedRequest(value: unknown) {
  if (!isPageReadOperationRequest(value)) {
    throw new Error('Invalid page read request.');
  }
  return value;
}

function getUserScriptsExecutor(): UserScriptsExecutor | null {
  const wrapped = (browser as typeof browser & { userScripts?: Partial<UserScriptsExecutor> }).userScripts;
  const native = (globalThis as typeof globalThis & { chrome?: { userScripts?: Partial<UserScriptsExecutor> } }).chrome?.userScripts;
  const candidate = typeof wrapped?.execute === 'function' ? wrapped : native;
  return candidate && typeof candidate.execute === 'function'
    ? (candidate as UserScriptsExecutor)
    : null;
}

function getScriptingExecutor(): ScriptingExecutor | null {
  const candidate = (browser as typeof browser & { scripting?: Partial<ScriptingExecutor> }).scripting;
  return candidate && typeof candidate.executeScript === 'function'
    ? (candidate as ScriptingExecutor)
    : null;
}

async function executePageReadSource<T>(source: string): Promise<T> {
  return (0, eval)(source) as Promise<T>;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Page read timed out.')), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

export async function runPageReadOperationInBackground(
  message: unknown,
  sender: PageReadMessageSender,
): Promise<PageReadOperationResponse | undefined> {
  if (!isPageReadOperationRequest(message)) return undefined;
  const request = message;
  const target = validateSenderAndTarget(request, sender);
  if ('error' in target) {
    return failure(request.command, request.correlationId, target.error);
  }

  const timeoutMs = clampPageReadTimeout(request.timeoutMs);
  const source = buildPageReadMainWorldSource({
    command: request.command,
    correlationId: request.correlationId,
    expiresAt: Date.now() + timeoutMs,
    pageUrl: target.pageUrl.href,
    payload: request.payload,
    source: PAGE_READ_MAIN_WORLD_SOURCE,
  });

  try {
    const userScripts = getUserScriptsExecutor();
    const scripting = getScriptingExecutor();
    if (target.historyDocument) {
      const tab = await withTimeout(browser.tabs.get(target.tabId), timeoutMs);
      if (tab.id !== target.tabId || tab.url !== target.pageUrl.href || tab.pendingUrl || (!userScripts && !scripting)) {
        return failure(request.command, request.correlationId, 'The active transaction document could not be confirmed.');
      }
    }
    if (!userScripts && !scripting) {
      // This discrimination authorizes only the existing one-shot Firefox
      // reader. Execution/security errors never enter the fallback branch.
      const support = await withTimeout(getBrowserSupport(), timeoutMs);
      return failure(
        request.command,
        request.correlationId,
        'MAIN-world execution is unavailable in this browser.',
        support.firefox ? 'firefox-main' : undefined,
      );
    }
    const results = await withTimeout(userScripts
      ? userScripts.execute({
        injectImmediately: true,
        js: [{ code: source }],
        target: sender.documentId
          ? { documentIds: [sender.documentId], tabId: target.tabId }
          : { frameIds: [target.frameId], tabId: target.tabId },
        world: 'MAIN',
      })
      : scripting
        ? scripting.executeScript({
          args: [source],
          func: executePageReadSource,
          target: target.historyDocument
            ? { documentIds: [target.historyDocument], tabId: target.tabId }
            : { frameIds: [target.frameId], tabId: target.tabId },
          world: 'MAIN',
        })
        : Promise.reject(new Error('MAIN-world execution is unavailable in this browser.')),
      timeoutMs + 250);
    if (
      !Array.isArray(results)
      || results.length !== 1
      || results[0]?.frameId !== target.frameId
      || (sender.documentId !== undefined && results[0]?.documentId !== sender.documentId)
    ) {
      return failure(
        request.command,
        request.correlationId,
        'Page read returned an unexpected or duplicate frame/document result.',
      );
    }
    const result = results[0];
    if (result.error) {
      return failure(request.command, request.correlationId, result.error);
    }
    if (
      !isPageReadMainWorldResult(result.result, request.payload) ||
      result.result.command !== request.command ||
      result.result.correlationId !== request.correlationId ||
      !validatePageReadBridgeResult(request.command, result.result.result, request.payload)
    ) {
      return failure(
        request.command,
        request.correlationId,
        'Page read returned an invalid source, correlation, or result envelope.' +
          (request.command === 'recordScriptWorkflowSummary' && result.result && typeof result.result === 'object' &&
            'source' in result.result && result.result.source === PAGE_READ_MAIN_WORLD_SOURCE &&
            'command' in result.result && result.result.command === request.command &&
            'correlationId' in result.result && result.result.correlationId === request.correlationId &&
            'result' in result.result && result.result.result && typeof result.result.result === 'object' && 'data' in result.result.result
            ? ` Schema: ${getRecordScriptWorkflowValidationDiagnostic(result.result.result.data)}.` : ''),
      );
    }
    return {
      command: request.command,
      correlationId: request.correlationId,
      result: result.result.result,
      source: PAGE_READ_OPERATION_RESPONSE,
    };
  } catch (error) {
    return failure(
      request.command,
      request.correlationId,
      error instanceof Error ? error.message : 'Page read execution failed.',
    );
  }
}
