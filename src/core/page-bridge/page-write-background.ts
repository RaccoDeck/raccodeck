import { isRecordEditorScopedWrite, recordEditorAuthorizationError, recordEditorCurrent } from '../write/record-editor-lease';
import { isBundleDropdownOperation, bundleDeadlineCurrent } from './bundle-dropdown-contract';
import { isAutomatedStringIdOperation, automatedStringIdAuthorizationError, automatedStringIdCurrent } from '../write/automated-string-id-lease';
import { isFieldHelpScopedWrite, fieldHelpLeaseCurrent, getFieldHelpScopedAuthorizationError } from '../write/field-help-lease';
import { getBundleDropdownAuthorizationError } from '../write/bundle-dropdown-authorization';
import { browser } from 'wxt/browser';
import { isRecordEditSaveNative } from './record-edit-save-contract';
import { getBrowserSupport } from '../browser/capabilities';
import { isFsmMutationOperation } from './fsm-mutation-contract';
import { fsmMutationNotDispatched, noteFsmMutationCompletion, runSerializedFsmMutation } from './fsm-mutation-queue';
import {
  PAGE_WRITE_OPERATION_RESPONSE,
  clampPageWriteTimeout,
  isPageWriteOperationRequest,
  validatePageWriteBridgeResult,
  validatePageWriteOperationResult,
  type PageWriteBridgeResult,
  type PageWriteOperationResponse,
} from '../messaging/page-write-operations';
import { matchesNetSuiteMatchPatterns } from '../netsuite/hosts';
import { getSavedSearchDraftAuthorizationError, isSavedSearchDraftOperation } from '../write/saved-search-draft-authorization';
import { authorizeSavedSearchSummaryDispatch } from '../write/saved-search-summary-authorization';
import { isSavedSearchSummaryOperation } from './saved-search-summary-native-contract';
import {
  PAGE_WRITE_MAIN_WORLD_SOURCE,
  buildPageWriteMainWorldSource,
} from './page-write-main-world';

interface PageWriteMessageSender {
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
    target: { allFrames?: boolean; frameIds?: number[]; tabId: number };
    world: 'MAIN';
  }): Promise<Array<{ error?: string; frameId: number; result?: T }>>;
}

function failure(
  correlationId: string,
  error: string,
  fallback?: PageWriteOperationResponse['fallback'],
): PageWriteOperationResponse {
  return {
    correlationId,
    fallback,
    result: {
      ok: false,
      error: error.slice(0, 4_096) || 'Page operation failed.',
    },
    source: PAGE_WRITE_OPERATION_RESPONSE,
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

function validateSenderAndTarget(
  request: Parameters<typeof isPageWriteOperationRequest>[0] & {
    operation?: { url?: unknown; kind?: unknown; recoverOnly?: unknown };
    pageUrl?: unknown;
  },
  sender: PageWriteMessageSender,
): { frameId: number; pageUrl: URL; tabId: number } | { error: string } {
  if (!sender.id || sender.id !== browser.runtime.id) {
    return { error: 'Page operation source extension did not match.' };
  }
  if (!Number.isInteger(sender.tab?.id)) {
    return { error: 'Page operation sender tab is missing.' };
  }
  if (!Number.isInteger(sender.frameId ?? 0) || Number(sender.frameId ?? 0) < 0) {
    return { error: 'Page operation sender frame is invalid.' };
  }

  const senderUrl = parseUrl(sender.url ?? sender.tab?.url ?? '');
  const pageUrl = parseUrl(typeof request.pageUrl === 'string' ? request.pageUrl : '');
  const operationUrl = parseUrl(
    typeof request.operation?.url === 'string' ? request.operation.url : '',
  );
  if (!senderUrl || !pageUrl || !operationUrl) {
    return { error: 'Page operation URL is invalid.' };
  }
  if (
    senderUrl.username ||
    senderUrl.password ||
    senderUrl.port ||
    pageUrl.username ||
    pageUrl.password ||
    pageUrl.port ||
    operationUrl.username ||
    operationUrl.password ||
    operationUrl.port
  ) {
    return { error: 'Page operation URL credentials and custom ports are not allowed.' };
  }
  if (
    !matchesNetSuiteMatchPatterns(senderUrl.href) ||
    !matchesNetSuiteMatchPatterns(pageUrl.href) ||
    !matchesNetSuiteMatchPatterns(operationUrl.href)
  ) {
    return { error: 'Page operations are restricted to approved NetSuite hosts.' };
  }
  const sameTarget = isSamePage(pageUrl, operationUrl)
    || (request.operation && isFsmMutationOperation(request.operation) && request.operation.recoverOnly === true && pageUrl.origin === operationUrl.origin);
  if (!isSamePage(senderUrl, pageUrl) || !sameTarget) {
    return { error: 'Page operation target no longer matches the requesting NetSuite page.' };
  }

  return {
    frameId: Number(sender.frameId ?? 0),
    pageUrl,
    tabId: Number(sender.tab?.id),
  };
}

function getUserScriptsExecutor(): UserScriptsExecutor | null {
  // WXT's browser wrapper can omit the recently added Chrome userScripts API
  // even when the extension has the manifest permission.  Prefer the wrapper
  // when it supports execute, then fall back to Chrome's native namespace.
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

async function executePageWriteSource<T>(source: string): Promise<T> {
  return (0, eval)(source) as Promise<T>;
}

class PageWriteTransportTimeout extends Error {}
function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new PageWriteTransportTimeout('Page operation timed out.')), timeoutMs);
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

export async function runPageWriteOperationInBackground(
  message: unknown,
  sender: PageWriteMessageSender,
): Promise<PageWriteOperationResponse | undefined> {
  if (!isPageWriteOperationRequest(message)) return undefined;
  const request = message;
  const target = validateSenderAndTarget(request, sender);
  if ('error' in target) return isFsmMutationOperation(request.operation)
    ? { correlationId: request.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE, result: fsmMutationNotDispatched(request.operation, target.error) }
    : failure(request.correlationId, target.error);
  // The caller's lifetime includes its time waiting behind account work.
  const fsmDeadline = isFsmMutationOperation(request.operation) ? request.operation.native?.expiresAt : undefined;

  if (isSavedSearchDraftOperation(request.operation)) {
    const authorizationError = await getSavedSearchDraftAuthorizationError(target.pageUrl.href, request.operation);
    if (authorizationError) return failure(request.correlationId, authorizationError);
  }
  if (isSavedSearchSummaryOperation(request.operation)) {
    const authorizationError = await authorizeSavedSearchSummaryDispatch(target.pageUrl.href, request.operation);
    if (authorizationError) return failure(request.correlationId, authorizationError);
  }

  if (isBundleDropdownOperation(request.operation)) { const error = await getBundleDropdownAuthorizationError(target.pageUrl.href, request.operation); if (error) return failure(request.correlationId, error); }
  if (isFieldHelpScopedWrite(request.operation)) { const error = await getFieldHelpScopedAuthorizationError(request.operation); if (error) return failure(request.correlationId, error); }

  const execute = async (): Promise<PageWriteOperationResponse> => {
  const recordService = isRecordEditSaveNative(request.operation)
    ? await import('../write/record-edit-save-continuation-background') : undefined;
  if (isRecordEditSaveNative(request.operation)) {
    if (!await recordService!.authorizeRecordEditSaveNative(request.operation, { ...target, documentId: sender.documentId })) return failure(request.correlationId, 'Record Edit/Save authority expired or was revoked.');
  }
  const recordFailure = (error: string) => {
    if (isRecordEditSaveNative(request.operation)) recordService!.finishRecordEditSaveTransport(request.operation, 'closed');
    return failure(request.correlationId, error);
  };
  if (isPdfReplacement(request.operation)) {
    const error = await pdfReplacementAuthorizationError(request.operation);
    if (error || request.operation.phase !== 'release' && !pdfReplacementCurrent(request.operation)) return failure(request.correlationId, error ?? 'PDF lifetime expired.');
  }
  if (isRecordEditorScopedWrite(request.operation)) {
    const error = await recordEditorAuthorizationError(request.operation);
    if (error || !recordEditorCurrent(request.operation)) return failure(request.correlationId, error ?? 'Editor lifetime expired.');
  }
  if (isAutomatedStringIdOperation(request.operation)) {
    const error = await automatedStringIdAuthorizationError(request.operation);
    if (error || !automatedStringIdCurrent(request.operation)) return failure(request.correlationId, error ?? 'String ID lifetime expired.');
  }
  if (isFieldHelpScopedWrite(request.operation) && !fieldHelpLeaseCurrent(request.operation)) return failure(request.correlationId, 'Field Help absolute deadline expired before dispatch.');
  if (isBundleDropdownOperation(request.operation) && !bundleDeadlineCurrent(request.operation)) return failure(request.correlationId, 'Bundle dropdown absolute deadline expired before dispatch.');
  if (fsmDeadline !== undefined && Date.now() >= fsmDeadline && isFsmMutationOperation(request.operation)) {
    if (request.operation.recoverOnly) return failure(request.correlationId, 'FSM recovery expired while waiting for account work.');
    return { correlationId: request.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE, result: { ok: true, data: {
      kind: request.operation.kind, operationId: request.operation.operationId, recordId: request.operation.expected.id,
      status: 'blocked', outcome: 'unchanged', observed: [], message: 'FSM operation expired while waiting for account work; no mutation was dispatched.',
    } } };
  }
  const userScripts = getUserScriptsExecutor();
  const scripting = getScriptingExecutor();
  if (isPdfReplacement(request.operation) && !userScripts) return failure(request.correlationId, 'PDF replacement requires the validated userScripts background MAIN path.');
  if (isFieldHelpScopedWrite(request.operation) && !userScripts) {
    const support = await getBrowserSupport(); const error = await getFieldHelpScopedAuthorizationError(request.operation);
    if (error) return failure(request.correlationId, error);
    const message = support.firefox
      ? 'Field Help requires userScripts or validated Firefox fallback.'
      : 'Field Help requires Chrome userScripts. In chrome://extensions, enable "Developer mode" and "Allow user scripts" in RaccoDeck Details.';
    return failure(request.correlationId, message, support.firefox ? 'firefox-main' : undefined);
  }
  if (isBundleDropdownOperation(request.operation) && !userScripts) {
    const support = await getBrowserSupport();
    const error = await getBundleDropdownAuthorizationError(target.pageUrl.href, request.operation);
    if (error) return failure(request.correlationId, error);
    return failure(request.correlationId, 'Bundle dropdown requires Chrome userScripts or the validated Firefox one-shot fallback.', support.firefox ? 'firefox-main' : undefined);
  }
  if (!userScripts && !scripting) {
    if (isRecordEditSaveNative(request.operation) && !(await getBrowserSupport()).firefox)
      return recordFailure('Record Edit/Save MAIN transport capability is unavailable.');
    if (isFsmMutationOperation(request.operation)) return { correlationId: request.correlationId, source: PAGE_WRITE_OPERATION_RESPONSE,
      result: fsmMutationNotDispatched(request.operation, 'FSM execution is unavailable in this browser context; account-serialized background MAIN-world execution is required.') };
    return failure(
      request.correlationId,
      'Chrome userScripts and scripting execution are unavailable; use the validated Firefox MAIN fallback.',
      'firefox-main',
    );
  }

  const timeoutMs = isRecordEditSaveNative(request.operation) || isPdfReplacement(request.operation) || isRecordEditorScopedWrite(request.operation) || isAutomatedStringIdOperation(request.operation) || isFieldHelpScopedWrite(request.operation) || isBundleDropdownOperation(request.operation) || isSavedSearchSummaryOperation(request.operation) ? Math.max(1, request.operation.expiresAt - Date.now())
    : fsmDeadline === undefined ? clampPageWriteTimeout(request.timeoutMs) : Math.max(1, fsmDeadline - Date.now());
  const source = buildPageWriteMainWorldSource({
    correlationId: request.correlationId,
    expiresAt: isRecordEditSaveNative(request.operation) || isPdfReplacement(request.operation) || isRecordEditorScopedWrite(request.operation) || isAutomatedStringIdOperation(request.operation) || isFieldHelpScopedWrite(request.operation) || isBundleDropdownOperation(request.operation) || isSavedSearchSummaryOperation(request.operation) ? request.operation.expiresAt : fsmDeadline ?? Date.now() + timeoutMs,
    operation: request.operation,
    pageUrl: target.pageUrl.href,
    source: PAGE_WRITE_MAIN_WORLD_SOURCE,
  });

  let transportRejected = false;
  try {
    const pending = userScripts
        ? userScripts.execute<PageWriteBridgeResult>({
            injectImmediately: true,
            js: [{ code: source }],
            target: sender.documentId
              ? { documentIds: [sender.documentId], tabId: target.tabId }
              : { frameIds: [target.frameId], tabId: target.tabId },
            world: 'MAIN',
          })
        : scripting
          ? scripting.executeScript<PageWriteBridgeResult>({
              args: [source],
              func: executePageWriteSource,
              target: { frameIds: [target.frameId], tabId: target.tabId },
              world: 'MAIN',
            })
          : Promise.reject(new Error('MAIN-world execution is unavailable in this browser.'));
    // Reservation alone cannot recover. Only an actual trusted transport
    // invocation returning its promise engages the original Edit attempt.
    if (isRecordEditSaveNative(request.operation) && request.operation.step === 'edit') recordService!.engageRecordEditSaveNative(request.operation);
    const observedPending = pending.catch(error => { transportRejected = true; throw error; });
    if (isFsmMutationOperation(request.operation) && request.operation.native?.phase === 'execute') {
      const operation = request.operation;
      void pending.then((lateResults) => {
        const matching = lateResults.filter(candidate => candidate.frameId === target.frameId && (!sender.documentId || ('documentId' in candidate && candidate.documentId === sender.documentId)));
        const late = matching.length === 1 ? matching[0] : undefined;
        if (late && !late.error && validatePageWriteBridgeResult(late.result) && (!late.result.ok || validatePageWriteOperationResult(operation, late.result.data))) void noteFsmMutationCompletion(operation, late.result);
      }).catch(() => undefined);
    }
    const results = await withTimeout(observedPending, timeoutMs + 250);
    const exactDropdownResults = isRecordEditSaveNative(request.operation) || isPdfReplacement(request.operation) || isRecordEditorScopedWrite(request.operation) || isAutomatedStringIdOperation(request.operation) || isFsmMutationOperation(request.operation) || isFieldHelpScopedWrite(request.operation) || isBundleDropdownOperation(request.operation) || isSavedSearchSummaryOperation(request.operation) ? results.filter(candidate => candidate.frameId === target.frameId
      && (!sender.documentId || ('documentId' in candidate && candidate.documentId === sender.documentId))) : [];
    const result = isRecordEditSaveNative(request.operation) || isPdfReplacement(request.operation) || isRecordEditorScopedWrite(request.operation) || isAutomatedStringIdOperation(request.operation) || isFsmMutationOperation(request.operation) || isFieldHelpScopedWrite(request.operation) || isBundleDropdownOperation(request.operation) || isSavedSearchSummaryOperation(request.operation) ? (exactDropdownResults.length === 1 ? exactDropdownResults[0] : undefined)
      : results.find((candidate) => candidate.frameId === target.frameId) ?? results[0];
    if (!result) return recordFailure('Page operation returned no frame result.');
    if (result.error) return recordFailure(result.error);
    if (!validatePageWriteBridgeResult(result.result)) {
      return recordFailure('Page operation returned an invalid result envelope.');
    }
    if (
      result.result.ok
      && !validatePageWriteOperationResult(request.operation, result.result.data)
    ) {
      return recordFailure('Page operation result did not match the requested operation.');
    }
    if (!result.result.ok && isRecordEditSaveNative(request.operation)) recordService!.finishRecordEditSaveTransport(request.operation, 'closed');
    if (isBundleDropdownOperation(request.operation)) { const error = await getBundleDropdownAuthorizationError(target.pageUrl.href, request.operation); if (error) return failure(request.correlationId, error); }
    if (isRecordEditSaveNative(request.operation) && request.operation.step === 'edit' && result.result.ok) {
      const { acknowledgeRecordEditSaveNative } = await import('../write/record-edit-save-continuation-background');
      if (!await acknowledgeRecordEditSaveNative(request.operation, target)) return failure(request.correlationId, 'Edit was delegated, but continuation permission was revoked. Saving is unconfirmed.');
    }
    if (isFieldHelpScopedWrite(request.operation)) { const error = await getFieldHelpScopedAuthorizationError(request.operation); if (error) return failure(request.correlationId, error + (request.operation.phase === 'execute' ? ' A native effect may already have happened.' : '')); }
    if (isPdfReplacement(request.operation)) { const error = await pdfReplacementAuthorizationError(request.operation); if (error) return failure(request.correlationId, error + (request.operation.phase === 'execute' ? ' A native effect may already have happened.' : '')); }
    return {
      correlationId: request.correlationId,
      result: result.result,
      source: PAGE_WRITE_OPERATION_RESPONSE,
    };
  } catch (error) {
    if (isRecordEditSaveNative(request.operation)) recordService!.finishRecordEditSaveTransport(request.operation,
      transportRejected && !(error instanceof PageWriteTransportTimeout) ? 'lost' : 'closed');
    return failure(
      request.correlationId,
      error instanceof Error ? error.message : 'Page operation execution failed.',
    );
  }
  }
  if (isFsmMutationOperation(request.operation)) {
    // Restore-only metadata release never creates/acquires a business lock.
    if (request.operation.native?.phase === 'release') return execute();
    const result = await runSerializedFsmMutation(request.operation, async () => (await execute()).result);
    return { correlationId: request.correlationId, result, source: PAGE_WRITE_OPERATION_RESPONSE };
  }
  return execute();
}
import { isPdfReplacement, pdfReplacementAuthorizationError, pdfReplacementCurrent } from '../write/advanced-pdf-replacement-lease';
