import { isRecordEditorScopedWrite, recordEditorAuthorizationError, recordEditorLeaseError, type RecordEditorScopedWrite } from '../write/record-editor-lease';
import { isBundleDropdownOperation, bundleDeadlineCurrent, type BundleDropdownOperation, type BundleDropdownResult } from './bundle-dropdown-contract';
import { isAutomatedStringIdOperation, automatedStringIdAuthorizationError, automatedStringIdLeaseError, type AutomatedStringIdOperation, type AutomatedStringIdResult } from '../write/automated-string-id-lease';
import { isFieldHelpScopedWrite, getFieldHelpLeaseError, getFieldHelpScopedAuthorizationError, revokeFieldHelpLease, hasFieldHelpNativeMetadata, type FieldHelpScopedWriteOperation } from '../write/field-help-lease';
import { getBundleDropdownAuthorizationError, getBundleDropdownRuntimeError, noteBundleDropdownResult, watchPendingBundleDropdownOperation } from '../write/bundle-dropdown-authorization';
import { browser } from 'wxt/browser';
import { isRecordEditSaveNative, type RecordEditSaveNativeOperation, type RecordEditSaveNativeResult } from './record-edit-save-contract';
import { getBrowserSupport } from '../browser/capabilities';
import { isFsmMutationOperation, type FsmMutationOperation, type FsmMutationResult, type FsmNativeLifetimeResult } from './fsm-mutation-contract';
import { registerFsmNativeLifetime, getFsmNativeLifetimeError, type FsmNativeOwner } from './fsm-native-lifetime';
import { getSavedSearchDraftAuthorizationError, getSavedSearchDraftRuntimeError, isSavedSearchDraftOperation } from '../write/saved-search-draft-authorization';
import type { SavedSearchDraftOperation, SavedSearchDraftResult } from './saved-search-draft-contract';
import { isSavedSearchSummaryOperation, validateSavedSearchSummaryPublicRowOperation,
  type SavedSearchSummaryNativeApply, type SavedSearchSummaryNativeResult, type SavedSearchSummaryPublicRowApply, type SavedSearchSummaryPublicRowResult } from './saved-search-summary-native-contract';
import { getSavedSearchSummaryAuthorizationError, getSavedSearchSummaryRuntimeError, reserveSavedSearchSummaryOperation } from '../write/saved-search-summary-authorization';
import {
  PAGE_WRITE_OPERATION_REQUEST,
  PAGE_WRITE_OPERATION_SOURCE,
  clampPageWriteTimeout,
  isPageWriteOperationResponse,
  validatePageWriteBridgeResult,
  validatePageWriteOperationResult,
  validateWriteOperation,
  type PageWriteOperationRequest,
} from '../messaging/page-write-operations';
import type { WriteCapabilityPath, WriteCapabilityReport } from '../write/write-capability-detector';
import type { BridgeResult } from './page-bridge';
import {
  PAGE_WRITE_MAIN_WORLD_SOURCE,
  buildPageWriteMainWorldSource,
} from './page-write-main-world';
import type {
  AdvancedPdfEditorAdapter,
  AdvancedPdfEditorSuggestion,
} from './advanced-pdf-editor';

export type RecordWriteOperation =
  | {
      afterValue: string;
      beforeValue: string;
      fieldId: string;
      kind: 'bodyField';
      recordId: string;
      recordType: string;
      url?: string;
    }
  | {
      afterValue: string;
      beforeValue: string;
      fieldId: string;
      kind: 'sublistField';
      line: number;
      recordId: string;
      recordType: string;
      sublistId: string;
      url?: string;
    }
  | {
      kind: 'recordDelete';
      recordId: string;
      recordType: string;
      url?: string;
    };

export interface CapabilityProbeOperation {
  includeModuleLoad?: boolean;
  kind: 'capabilityProbe';
  url?: string;
}


export type SuiteRunnerExecutionType = 'suiteql' | 'suitescript1' | 'suitescript2';

export interface SuiteRunnerOperation {
  codeHash: string;
  executionType: SuiteRunnerExecutionType;
  kind: 'suiteRunner';
  source: string;
  url?: string;
}

export type FileWriteOperation =
  | {
      contents: string;
      contentHash: string;
      fileName: string;
      fileType: 'JAVASCRIPT' | 'PLAINTEXT';
      folderId: string;
      kind: 'fileCreate';
      url?: string;
    }
  | {
      contents: string;
      contentHash: string;
      fileId: string;
      fileName: string;
      fileType: 'JAVASCRIPT' | 'PLAINTEXT';
      folderId: string;
      kind: 'fileUpdate';
      url?: string;
    }
  | {
      fileId: string;
      kind: 'fileDelete';
      url?: string;
    };

export type FieldHelpWriteOperation =
  | {
      beforeValue?: string;
      fieldId: string;
      kind: 'fieldHelpSetValue';
      text?: string;
      url?: string;
      value: string;
      valueHash: string;
    }
  | {
      beforeRequired?: boolean;
      fieldId: string;
      kind: 'fieldHelpSetMandatory';
      required: boolean;
      url?: string;
    }
  | {
      beforeDisabled?: boolean;
      disabled: boolean;
      fieldId: string;
      kind: 'fieldHelpSetDisabled';
      url?: string;
    };

export interface BulkSubmitFieldsRow {
  afterValues: Record<string, string>;
  beforeValues: Record<string, string>;
  markerFieldId?: string;
  markerValue?: string;
  recordId: string;
}

export interface BulkDeleteRow {
  markerFieldId?: string;
  markerValue?: string;
  recordId: string;
}

export type BulkRecordOperation =
  | {
      backupExport?: string;
      backupHash?: string;
      dryRun: boolean;
      kind: 'bulkRecordSubmitFields';
      recordType: string;
      rows: BulkSubmitFieldsRow[];
      stopOnError: boolean;
      url?: string;
    }
  | {
      backupExport?: string;
      backupHash?: string;
      dryRun: boolean;
      kind: 'bulkRecordDelete';
      recordType: string;
      rows: BulkDeleteRow[];
      stopOnError: boolean;
      url?: string;
    };

export type AdvancedPdfWriteOperation =
  | {
      currentHash: string;
      editorInstanceId: string;
      editorKey: string;
      kind: 'advancedPdfEditorInsert';
      suggestion: AdvancedPdfEditorSuggestion;
      templateId: string;
      url?: string;
    }
  | {
      controlFingerprint: string;
      currentHash?: string;
      editorInstanceId?: string;
      editorKey?: string;
      kind: 'advancedPdfSaveEdit';
      templateId: string;
      url?: string;
    };

export type WriteOperation =
  | RecordEditSaveNativeOperation
  | AdvancedPdfReplacementOperation
  | RecordEditorScopedWrite
  | AutomatedStringIdOperation
  | FieldHelpScopedWriteOperation
  | BundleDropdownOperation
  | FsmMutationOperation
  | SavedSearchDraftOperation
  | SavedSearchSummaryNativeApply
  | SavedSearchSummaryPublicRowApply
  | AdvancedPdfWriteOperation
  | CapabilityProbeOperation
  | RecordWriteOperation
  | FileWriteOperation
  | FieldHelpWriteOperation
  | SuiteRunnerOperation
  | BulkRecordOperation;

export interface RecordWriteResult {
  afterValue: string;
  beforeValue: string;
  capabilityPath?: WriteCapabilityPath;
  fieldId: string;
  kind: RecordWriteOperation['kind'];
  line?: number;
  recordId: string;
  recordType: string;
  submittedId?: string;
  sublistId?: string;
}


export interface FileWriteResult {
  capabilityPath?: WriteCapabilityPath;
  cleanup?:
    | {
        createdFileId: string;
        guidance: string;
        originalFileId: string;
        step: 'delete-original';
      }
    | {
        createdFileId: string;
        guidance: string;
        originalFileId: string;
        step: 'verify-original-file';
      }
    | {
        guidance: string;
        originalFileId?: string;
        step: 'verify-created-file';
      }
    | {
        guidance: string;
        step: 'verify-deleted-file';
      };
  fileId?: string;
  fileName?: string;
  folderId?: string;
  kind: FileWriteOperation['kind'];
  outcome?: 'success' | 'partial' | 'unknown';
  replacedFileId?: string;
}

export type FieldHelpWriteResult =
  | {
      afterValue: string;
      beforeValue?: string;
      capabilityPath: 'nlapi' | 'currentRecord' | 'dom-assisted';
      fieldId: string;
      kind: 'fieldHelpSetValue';
      text: string;
      value: string;
    }
  | {
      beforeRequired?: boolean;
      capabilityPath: 'nlapi';
      fieldId: string;
      kind: 'fieldHelpSetMandatory';
      required: boolean;
    }
  | {
      beforeDisabled?: boolean;
      capabilityPath: 'nlapi';
      disabled: boolean;
      fieldId: string;
      kind: 'fieldHelpSetDisabled';
    };

export interface SuiteRunnerResult {
  codeHash: string;
  columns?: string[];
  detectedApis: string[];
  elapsedMs: number;
  executionType: SuiteRunnerExecutionType;
  kind: 'suiteRunner';
  mutationDetected: boolean;
  resultPreview: string;
  rows?: Record<string, unknown>[];
  value?: unknown;
}

export interface BulkRecordOperationRowResult {
  afterValues?: Record<string, string>;
  beforeValues?: Record<string, string>;
  capabilityPath?: WriteCapabilityPath;
  error?: string;
  markerFieldId?: string;
  markerValue?: string;
  recordId: string;
  status: 'success' | 'error' | 'dryRun' | 'unknown';
}

export interface BulkRecordOperationResult {
  backupHash?: string;
  dryRun: boolean;
  errorCount: number;
  kind: BulkRecordOperation['kind'];
  recordType: string;
  rowCount: number;
  rows: BulkRecordOperationRowResult[];
  stoppedOnError: boolean;
  successCount: number;
  unknownCount: number;
}

interface AdvancedPdfEditorInsertResultCommon {
  adapter: AdvancedPdfEditorAdapter;
  beforeHash: string;
  editorInstanceId: string;
  editorKey: string;
  insertedHash: string;
  insertedLength: number;
  kind: 'advancedPdfEditorInsert';
  templateId: string;
}

export type AdvancedPdfEditorInsertResult =
  | (AdvancedPdfEditorInsertResultCommon & {
      afterHash: string;
      outcome: 'verified';
    })
  | (AdvancedPdfEditorInsertResultCommon & {
      outcome: 'mutation-unverified';
    });

export interface AdvancedPdfSaveEditResult {
  controlFingerprint: string;
  currentHash?: string;
  delegated: true;
  editorInstanceId?: string;
  editorKey?: string;
  kind: 'advancedPdfSaveEdit';
  templateId: string;
}

export type AdvancedPdfWriteResult =
  | AdvancedPdfEditorInsertResult
  | AdvancedPdfSaveEditResult;

function createWriteRequestId(): string {
  return `nsp_write_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export type PageWriteResult =
  | RecordEditSaveNativeResult
  | AdvancedPdfReplacementResult
  | { kind: 'recordEditorLease'; phase: 'capture' | 'release'; leaseId: string; index: number }
  | AutomatedStringIdResult
  | { kind: 'fieldHelpLease'; phase: 'capture' | 'release'; leaseId: string }
  | BundleDropdownResult
  | FsmMutationResult
  | FsmNativeLifetimeResult
  | SavedSearchDraftResult
  | SavedSearchSummaryNativeResult
  | SavedSearchSummaryPublicRowResult
  | AdvancedPdfWriteResult
  | RecordWriteResult
  | FileWriteResult
  | FieldHelpWriteResult
  | SuiteRunnerResult
  | BulkRecordOperationResult
  | WriteCapabilityReport;

interface FirefoxMainWindow extends Window {
  wrappedJSObject?: {
    Function?: FunctionConstructor;
  };
}

class PageWriteFallbackTimeout extends Error {}
function withPageWriteTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(
      () => reject(new PageWriteFallbackTimeout('Page operation timed out.')),
      timeoutMs,
    );
    promise.then(
      (value) => {
        window.clearTimeout(timeout);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timeout);
        reject(error);
      },
    );
  });
}

async function runFirefoxMainWorldFallback(
  operation: WriteOperation,
  correlationId: string,
  pageUrl: string,
  timeoutMs: number,
): Promise<BridgeResult<PageWriteResult>> {
  const recordDocument = document;
  const recordTransport = isRecordEditSaveNative(operation) && operation.step === 'edit'
    ? await import('../write/record-edit-save-firefox') : undefined;
  if (isRecordEditSaveNative(operation)) {
    const support = await getBrowserSupport();
    if (!support.firefox || Date.now() >= operation.expiresAt) return { ok: false, error: 'Record action fallback requires detected Firefox and a current lifetime.' };
  }
  if (isFieldHelpScopedWrite(operation)) {
    const support = await getBrowserSupport(); const error = await getScopedFieldHelpExecutionError(operation);
    if (error) return { ok: false, error };
    if (!support.firefox) return { ok: false, error: 'Field Help fallback requires detected Firefox.' };
  }
  if (isSavedSearchDraftOperation(operation)) {
    const authorizationError = await getDraftExecutionError(operation, pageUrl);
    if (authorizationError) return { ok: false, error: authorizationError };
  }
  if (isSavedSearchSummaryOperation(operation)) {
    const authorizationError = await getSummaryExecutionError(operation, pageUrl);
    if (authorizationError) return { ok: false, error: authorizationError };
  }
  if (isBundleDropdownOperation(operation)) {
    const support = await getBrowserSupport();
    const error = await getBundleExecutionError(operation);
    if (error) return { ok: false, error };
    if (!support.firefox) return { ok: false, error: 'Bundle dropdown Firefox fallback requires a detected Firefox browser.' };
  }
  const pageWindow = (window as FirefoxMainWindow).wrappedJSObject;
  if (!pageWindow || typeof pageWindow.Function !== 'function') {
    if (recordTransport && isRecordEditSaveNative(operation)) await recordTransport.finishRecordEditSaveFirefox(operation, 'closed', recordDocument);
    return { ok: false, error: 'Firefox MAIN-world AsyncFunction fallback is unavailable.' };
  }

  const source = buildPageWriteMainWorldSource({
    correlationId,
    expiresAt: isRecordEditSaveNative(operation) || isFieldHelpScopedWrite(operation) || isBundleDropdownOperation(operation) ? operation.expiresAt : Date.now() + timeoutMs,
    operation,
    pageUrl,
    source: PAGE_WRITE_MAIN_WORLD_SOURCE,
  });

  let transportRejected = false;
  try {
    const getAsyncFunction = pageWindow.Function(
      'return Object.getPrototypeOf(async function () {}).constructor;',
    );
    const AsyncFunction = getAsyncFunction() as new (body: string) => () => Promise<unknown>;
    const execute = new AsyncFunction(`return ${source};`);
    if (recordTransport && isRecordEditSaveNative(operation)
      && !await recordTransport.engageRecordEditSaveFirefox(operation, recordDocument)) return { ok: false, error: 'Record Edit transport authority changed.' };
    const pending = Promise.resolve(execute());
    const pageResult = await withPageWriteTimeout(pending.catch(error => { transportRejected = true; throw error; }), timeoutMs + 250);
    if (isFieldHelpScopedWrite(operation)) { const error = await getScopedFieldHelpExecutionError(operation); if (error) return { ok: false, error: error + (operation.phase === 'execute' ? ' A native effect may already have happened.' : '') }; }
    if (isSavedSearchDraftOperation(operation)) {
      const currentAuthorizationError = await getDraftExecutionError(operation, pageUrl);
      if (currentAuthorizationError) return { ok: false, error: currentAuthorizationError };
    }
    if (isSavedSearchSummaryOperation(operation)) {
      const authorizationError = await getSummaryExecutionError(operation, pageUrl);
      if (authorizationError) return { ok: false, error: authorizationError + ' A native effect may already have happened.' };
    }
    if (isBundleDropdownOperation(operation)) { const error = await getBundleExecutionError(operation); if (error) return { ok: false, error }; }
    const clonedResult = JSON.parse(JSON.stringify(pageResult)) as unknown;
    if (!validatePageWriteBridgeResult(clonedResult)) {
      if (recordTransport && isRecordEditSaveNative(operation)) await recordTransport.finishRecordEditSaveFirefox(operation, 'closed', recordDocument);
      return { ok: false, error: 'Firefox MAIN-world fallback returned an invalid result envelope.' };
    }
    if (
      clonedResult.ok
      && !validatePageWriteOperationResult(operation, clonedResult.data)
    ) {
      if (recordTransport && isRecordEditSaveNative(operation)) await recordTransport.finishRecordEditSaveFirefox(operation, 'closed', recordDocument);
      return {
        ok: false,
        error: 'Firefox MAIN-world fallback result did not match the requested operation.',
      };
    }
    if (clonedResult.ok && isBundleDropdownOperation(operation)) noteBundleDropdownResult(operation, clonedResult.data as unknown as BundleDropdownResult);
    if (clonedResult.ok && isRecordEditSaveNative(operation) && operation.step === 'edit') {
      const { acknowledgeRecordEditSaveFirefox } = await import('../write/record-edit-save-firefox');
      if (!await acknowledgeRecordEditSaveFirefox(operation, recordDocument)) return { ok: false, error: 'Edit was delegated, but its continuation is unavailable. Saving is unconfirmed.' };
    }
    if (!clonedResult.ok && recordTransport && isRecordEditSaveNative(operation)) await recordTransport.finishRecordEditSaveFirefox(operation, 'closed', recordDocument);
    return clonedResult as BridgeResult<PageWriteResult>;
  } catch (error) {
    if (recordTransport && isRecordEditSaveNative(operation)) await recordTransport.finishRecordEditSaveFirefox(operation,
      transportRejected && !(error instanceof PageWriteFallbackTimeout) ? 'lost' : 'closed', recordDocument);
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Firefox MAIN-world execution failed.',
    };
  }
}

async function getDraftExecutionError(operation: WriteOperation, pageUrl: string): Promise<string | undefined> {
  if (!isSavedSearchDraftOperation(operation)) return undefined;
  const runtimeError = getSavedSearchDraftRuntimeError(pageUrl);
  if (runtimeError) return runtimeError;
  const authorizationError = await getSavedSearchDraftAuthorizationError(pageUrl, operation);
  return authorizationError ?? getSavedSearchDraftRuntimeError(pageUrl);
}

async function getSummaryExecutionError(operation: WriteOperation, pageUrl: string): Promise<string | undefined> {
  if (!isSavedSearchSummaryOperation(operation)) return undefined;
  const runtimeError = getSavedSearchSummaryRuntimeError(operation);
  if (runtimeError) return runtimeError;
  const authorizationError = await getSavedSearchSummaryAuthorizationError(pageUrl, operation);
  return authorizationError ?? getSavedSearchSummaryRuntimeError(operation);
}

async function getBundleExecutionError(operation: BundleDropdownOperation): Promise<string | undefined> {
  const before = getBundleDropdownRuntimeError(operation);
  if (before) return before;
  const authorization = await getBundleDropdownAuthorizationError(operation.url, operation);
  return authorization ?? getBundleDropdownRuntimeError(operation);
}
async function getScopedFieldHelpExecutionError(operation: FieldHelpScopedWriteOperation): Promise<string | undefined> {
  if (operation.phase === 'release') return getFieldHelpScopedAuthorizationError(operation);
  const before = getFieldHelpLeaseError(operation); if (before) return before;
  return await getFieldHelpScopedAuthorizationError(operation) ?? getFieldHelpLeaseError(operation);
}

async function runRecordWriteOperationOnce(
  operation: WriteOperation,
  timeoutMs = 10_000,
): Promise<BridgeResult<PageWriteResult>> {
  const correlationId = createWriteRequestId();
  const boundedTimeout = isRecordEditSaveNative(operation) && operation.mode === 'api' && operation.phase === 'release'
    ? Math.max(1, Math.min(1000, operation.expiresAt - Date.now()))
    : isFsmMutationOperation(operation) && operation.native ? Math.max(1, operation.native.expiresAt - Date.now())
    : isRecordEditSaveNative(operation) || isPdfReplacement(operation) || isRecordEditorScopedWrite(operation) || isAutomatedStringIdOperation(operation) || isFieldHelpScopedWrite(operation) || isBundleDropdownOperation(operation) ? Math.max(1, operation.expiresAt - Date.now()) : clampPageWriteTimeout(timeoutMs);
  const pageUrl = window.location.href;
  const requestedOperation = { ...operation, url: operation.url ?? pageUrl } as WriteOperation;
  if (!validateWriteOperation(requestedOperation)) {
    return { ok: false, error: 'Page operation payload failed schema validation.' };
  }
  if (isPdfReplacement(requestedOperation)) {
    const error = await pdfReplacementAuthorizationError(requestedOperation) || pdfReplacementLeaseError(requestedOperation);
    if (error) return { ok: false, error };
  }
  if (isRecordEditorScopedWrite(requestedOperation)) {
    const error = await recordEditorAuthorizationError(requestedOperation) || recordEditorLeaseError(requestedOperation);
    if (error) return { ok: false, error };
  }
  if (isAutomatedStringIdOperation(requestedOperation)) {
    const error = await automatedStringIdAuthorizationError(requestedOperation) || automatedStringIdLeaseError(requestedOperation);
    if (error) return { ok: false, error };
  }
  if (isFsmMutationOperation(requestedOperation) && requestedOperation.native?.phase !== 'release') {
    const error = getFsmNativeLifetimeError(requestedOperation.native); if (error) return { ok: false, error };
  }
  if (isFieldHelpScopedWrite(requestedOperation)) { const error = await getScopedFieldHelpExecutionError(requestedOperation); if (error) return { ok: false, error }; }
  if (isSavedSearchDraftOperation(requestedOperation)) {
    const authorizationError = await getDraftExecutionError(requestedOperation, pageUrl);
    if (authorizationError) return { ok: false, error: authorizationError };
  }
  if (isSavedSearchSummaryOperation(requestedOperation)) {
    const authorizationError = await getSummaryExecutionError(requestedOperation, pageUrl);
    if (authorizationError) return { ok: false, error: authorizationError };
  }

  if (isBundleDropdownOperation(requestedOperation)) { const error = await getBundleExecutionError(requestedOperation); if (error) return { ok: false, error }; }

  const request: PageWriteOperationRequest = {
    correlationId,
    operation: requestedOperation,
    pageUrl,
    source: PAGE_WRITE_OPERATION_SOURCE,
    timeoutMs: boundedTimeout,
    type: PAGE_WRITE_OPERATION_REQUEST,
  };

  try {
    const response = await withPageWriteTimeout(
      browser.runtime.sendMessage(request) as Promise<unknown>,
      boundedTimeout + 500,
    );
    if (!isPageWriteOperationResponse(response) || response.correlationId !== correlationId) {
      return { ok: false, error: 'Page operation response failed source or correlation validation.' };
    }
    if (isPdfReplacement(requestedOperation)) {
      const error = await pdfReplacementAuthorizationError(requestedOperation) || pdfReplacementLeaseError(requestedOperation);
      if (error) return { ok: false, error: error + (requestedOperation.phase === 'execute' ? ' A native effect may already have happened.' : '') };
    }
    if (isFieldHelpScopedWrite(requestedOperation)) { const error = await getScopedFieldHelpExecutionError(requestedOperation); if (error) return { ok: false, error: error + (requestedOperation.phase === 'execute' ? ' A native effect may already have happened.' : '') }; }
    if (isSavedSearchDraftOperation(requestedOperation)) {
      const currentAuthorizationError = await getDraftExecutionError(requestedOperation, pageUrl);
      if (currentAuthorizationError) return { ok: false, error: currentAuthorizationError };
    }
    if (isSavedSearchSummaryOperation(requestedOperation)) {
      const authorizationError = await getSummaryExecutionError(requestedOperation, pageUrl);
      if (authorizationError) return { ok: false, error: authorizationError + ' A native effect may already have happened.' };
    }
    if (isBundleDropdownOperation(requestedOperation)) { const error = await getBundleExecutionError(requestedOperation); if (error) return { ok: false, error }; }
    if (response.fallback === 'firefox-main') {
      if (isPdfReplacement(requestedOperation)) return { ok: false, error: 'PDF replacement requires the validated background MAIN path.' };
      if (isRecordEditorScopedWrite(requestedOperation)) return { ok: false, error: 'Editor requires the validated background MAIN path.' };
      if (isAutomatedStringIdOperation(requestedOperation)) return { ok: false, error: 'String ID requires the validated background MAIN path.' };
      if (isFsmMutationOperation(requestedOperation)) return { ok: false, error: 'FSM updates require the account-serialized background execution path.' };
      return runFirefoxMainWorldFallback(requestedOperation, correlationId, pageUrl, boundedTimeout);
    }
    if (
      response.result.ok
      && !validatePageWriteOperationResult(requestedOperation, response.result.data)
    ) {
      return {
        ok: false,
        error: 'Page operation result did not match the requested operation.',
      };
    }
    if (response.result.ok && isBundleDropdownOperation(requestedOperation)) noteBundleDropdownResult(requestedOperation, response.result.data as BundleDropdownResult);
    return response.result as BridgeResult<PageWriteResult>;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Page operation request failed.',
    };
  }
}

export async function runRecordWriteOperation(operation: WriteOperation, timeoutMs = 10_000): Promise<BridgeResult<PageWriteResult>> {
  if (isPdfReplacement(operation) && operation.phase === 'execute') {
    try {
      const captured = await runRecordWriteOperationOnce({ ...operation, phase: 'capture' }, timeoutMs);
      if (!captured.ok) return captured;
      const error = pdfReplacementLeaseError(operation); if (error) return { ok: false, error };
      return await runRecordWriteOperationOnce(operation, timeoutMs);
    } finally { await runRecordWriteOperationOnce({ ...operation, phase: 'release' }, timeoutMs); }
  }
  if (isRecordEditorScopedWrite(operation) && operation.phase === 'execute') {
    try {
      const captured = await runRecordWriteOperationOnce({ ...operation, phase: 'capture' }, timeoutMs);
      if (!captured.ok) return captured;
      const error = recordEditorLeaseError(operation); if (error) return { ok: false, error };
      return await runRecordWriteOperationOnce(operation, timeoutMs);
    } finally { await runRecordWriteOperationOnce({ ...operation, phase: 'release' }, timeoutMs); }
  }
  if (isAutomatedStringIdOperation(operation) && operation.phase === 'execute') {
    try {
      const captured = await runRecordWriteOperationOnce({ ...operation, phase: 'capture' }, timeoutMs);
      if (!captured.ok) return captured;
      const error = automatedStringIdLeaseError(operation); if (error) return { ok: false, error };
      return await runRecordWriteOperationOnce(operation, timeoutMs);
    } finally { await runRecordWriteOperationOnce({ ...operation, phase: 'release' }, timeoutMs); }
  }
  if (!isFieldHelpScopedWrite(operation)) return runRecordWriteOperationOnce(operation, timeoutMs);
  if (operation.phase === 'capture' || operation.phase === 'release') return runRecordWriteOperationOnce(operation, timeoutMs);
  const captured = await runRecordWriteOperationOnce({ ...operation, phase: 'capture' }, timeoutMs);
  if (!captured.ok) {
    const cleanupNeeded = hasFieldHelpNativeMetadata(operation.leaseId);
    revokeFieldHelpLease(operation.leaseId);
    if (cleanupNeeded) await runRecordWriteOperationOnce({ ...operation, phase: 'release' }, timeoutMs);
    return captured;
  }
  try {
    const error = getFieldHelpLeaseError(operation);
    if (error) return { ok: false, error };
    return await runRecordWriteOperationOnce({ ...operation, phase: 'execute' }, timeoutMs);
  } finally {
    // Restore-only, using the same absolute lifetime and durable intent.
    revokeFieldHelpLease(operation.leaseId);
    await runRecordWriteOperationOnce({ ...operation, phase: 'release' }, timeoutMs);
  }
}

export async function runFsmMutationOperation(operation: FsmMutationOperation, timeoutMs = 30_000, owner?: FsmNativeOwner): Promise<BridgeResult<FsmMutationResult>> {
  const denied = (message: string): BridgeResult<FsmMutationResult> => operation.recoverOnly ? { ok: false, error: message } : { ok: true, data: {
    kind: operation.kind, operationId: operation.operationId, recordId: operation.expected.id, status: 'blocked', outcome: 'unchanged', observed: [], message } };
  if (!owner || operation.native) return denied('FSM requires a fresh owning panel lifetime.');
  const lifetime = registerFsmNativeLifetime(owner, timeoutMs);
  if (!lifetime) return denied('FSM owning panel is no longer current.');
  const scoped = (phase: 'capture' | 'execute' | 'release'): FsmMutationOperation => ({ ...operation, native: { ...lifetime.native, phase } });
  try {
    const captured = await runRecordWriteOperationOnce(scoped('capture'), timeoutMs);
    if (!captured.ok) return denied(captured.error);
    // Content still owns the original roots: MAIN capture must not silently
    // renew the target if navigation/replacement happened before observation.
    if (!lifetime.current()) return denied('FSM owning context changed during native capture.');
    return await runRecordWriteOperationOnce(scoped('execute'), timeoutMs) as BridgeResult<FsmMutationResult>;
  } finally {
    lifetime.revoke();
    await runRecordWriteOperationOnce(scoped('release'), timeoutMs);
  }
}

export function detectPageWriteCapabilities(timeoutMs = 5000): Promise<BridgeResult<WriteCapabilityReport>> {
  return runRecordWriteOperation({ includeModuleLoad: true, kind: 'capabilityProbe' }, timeoutMs) as Promise<BridgeResult<WriteCapabilityReport>>;
}

export function runAdvancedPdfWriteOperation(
  operation: AdvancedPdfWriteOperation,
  timeoutMs = 8_000,
): Promise<BridgeResult<AdvancedPdfWriteResult>> {
  return runRecordWriteOperation(operation, timeoutMs) as Promise<BridgeResult<AdvancedPdfWriteResult>>;
}

export async function runSavedSearchSummaryNativeOperation(
  operation: SavedSearchSummaryNativeApply,
): Promise<BridgeResult<SavedSearchSummaryNativeResult>> {
  if (!reserveSavedSearchSummaryOperation(operation)) {
    return { ok: false, error: 'Saved Search Summary operation could not be reserved by its owning lifecycle.' };
  }
  return runRecordWriteOperation(operation, Math.max(1, operation.expiresAt - Date.now())) as Promise<BridgeResult<SavedSearchSummaryNativeResult>>;
}

export async function runSavedSearchSummaryPublicRowOperation(
  operation: SavedSearchSummaryPublicRowApply,
): Promise<BridgeResult<SavedSearchSummaryPublicRowResult>> {
  if (!validateSavedSearchSummaryPublicRowOperation(operation) || !reserveSavedSearchSummaryOperation(operation)) {
    return { ok: false, error: 'Saved Search Summary public row operation could not be reserved by its owning lifecycle.' };
  }
  return runRecordWriteOperation(operation, Math.max(1, operation.expiresAt - Date.now())) as Promise<BridgeResult<SavedSearchSummaryPublicRowResult>>;
}

export type {
  AdvancedPdfEditorSuggestion,
  AdvancedPdfFixedSnippetId,
} from './advanced-pdf-editor';

export async function runBundleDropdownOperation(operation: BundleDropdownOperation): Promise<BridgeResult<BundleDropdownResult>> {
  if (!bundleDeadlineCurrent(operation)) return { ok: false, error: 'Bundle dropdown absolute deadline expired.' };
  const stopWatching = watchPendingBundleDropdownOperation(operation);
  try {
    return await runRecordWriteOperation(operation, Math.max(1, operation.expiresAt - Date.now())) as BridgeResult<BundleDropdownResult>;
  } finally { stopWatching(); }
}
import { isPdfReplacement, pdfReplacementAuthorizationError, pdfReplacementLeaseError, type AdvancedPdfReplacementOperation, type AdvancedPdfReplacementResult } from '../write/advanced-pdf-replacement-lease';
