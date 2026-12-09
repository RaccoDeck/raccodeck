import { getNetSuiteUrlContext } from '../netsuite/detector';
import {
  runRecordWriteOperation,
  type FileWriteOperation,
  type FileWriteResult,
} from '../page-bridge/page-write-runner';
import { validateWriteOperation } from '../messaging/page-write-operations';
import { sha256Hex, sha256Hex16 } from '../security/hash';
import {
  appendWriteAuditEntry,
  beginHighRiskAction,
  completeHighRiskAction,
  HIGH_RISK_AUDIT_NOT_APPLICABLE,
  makeAuditValuePreview,
  type BeginHighRiskActionInput,
  type CompleteHighRiskActionInput,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type HighRiskAuditStatusV2,
  type WriteAuditEntry,
} from '../storage/write-power-mode';
import type { WriteCapabilityPath } from './write-capability-detector';

function isWriteCapabilityPath(value: unknown): value is WriteCapabilityPath {
  return value === '2.x' || value === '1.0' || value === 'dom-assisted' || value === 'none';
}

function hasSafeFileResultSnapshot(candidate: Partial<FileWriteResult>): boolean {
  return typeof candidate.fileName === 'string'
    && candidate.fileName.length > 0
    && candidate.fileName.length <= 255
    && !/[\\/\u0000-\u001f\u007f]/.test(candidate.fileName)
    && candidate.fileName !== '.'
    && candidate.fileName !== '..'
    && typeof candidate.folderId === 'string'
    && /^-?\d+$/.test(candidate.folderId);
}

export function getFileWriteCapabilityPath(result: { data?: unknown; ok: boolean }): WriteCapabilityPath | undefined {
  if (!result.ok || !result.data || typeof result.data !== 'object') return undefined;
  const path = (result.data as { capabilityPath?: unknown }).capabilityPath;
  return isWriteCapabilityPath(path) ? path : undefined;
}

export function hashFileWriteContents(contents: string): string {
  return sha256Hex16(contents);
}

export function getFileWriteContentHash(operation: FileWriteOperation): string | undefined {
  if (operation.kind === 'fileDelete') return undefined;
  return operation.contentHash || hashFileWriteContents(operation.contents);
}

export interface FileHighRiskAuditOptions {
  actionId: string;
  featureId: string;
  getCurrentRole?: () => string | undefined;
  marker?: string;
  role?: string;
  signal?: AbortSignal;
  targetUrl?: string;
  unexpectedResultError?: string;
}

export interface FileWriteAuditRuntime {
  appendWriteAuditEntry: typeof appendWriteAuditEntry;
  beginHighRiskAction: typeof beginHighRiskAction;
  completeHighRiskAction: typeof completeHighRiskAction;
  runOperation: typeof runRecordWriteOperation;
}

export interface AuditedFileWriteExecution {
  auditWarnings: string[];
  error?: string;
  intent?: HighRiskAuditEntryV2;
  outcomeUnknown?: boolean;
  result?: FileWriteResult;
}

export function getFileWriteRetryFingerprint(
  operation: FileWriteOperation,
  contextUrl: string,
): string {
  let contextOrigin = '';
  try {
    contextOrigin = new URL(contextUrl).origin.toLocaleLowerCase();
  } catch {
    contextOrigin = 'invalid-context';
  }
  const semanticOperation = operation.kind === 'fileDelete'
    ? { fileId: operation.fileId, kind: operation.kind }
    : {
        contentHash: hashFileWriteContents(operation.contents),
        fileId: operation.kind === 'fileUpdate' ? operation.fileId : undefined,
        fileName: operation.fileName,
        fileType: operation.fileType,
        folderId: operation.folderId,
        kind: operation.kind,
      };
  return `sha256:${sha256Hex(JSON.stringify({ contextOrigin, operation: semanticOperation }))}`;
}

export function shouldLatchFileWriteRetry(execution: AuditedFileWriteExecution): boolean {
  return execution.result?.outcome === 'partial'
    || execution.outcomeUnknown === true;
}

export const MAX_UNRESOLVED_FILE_WRITE_FINGERPRINTS = 100;

const FILE_WRITE_RETRY_FINGERPRINTS = new WeakMap<Document, Set<string>>();

function isFileWriteRetryFingerprint(value: unknown): value is string {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/i.test(value);
}

export function readFileWriteRetryFingerprints(ownerDocument: Document): Set<string> | undefined {
  const fingerprints = FILE_WRITE_RETRY_FINGERPRINTS.get(ownerDocument);
  if (!fingerprints) return new Set<string>();
  if (
    fingerprints.size > MAX_UNRESOLVED_FILE_WRITE_FINGERPRINTS
    || [...fingerprints].some((value) => !isFileWriteRetryFingerprint(value))
  ) return undefined;
  return new Set(fingerprints);
}

export function storeFileWriteRetryFingerprints(
  ownerDocument: Document,
  fingerprints: ReadonlySet<string>,
): boolean {
  if (
    fingerprints.size > MAX_UNRESOLVED_FILE_WRITE_FINGERPRINTS
    || [...fingerprints].some((value) => !isFileWriteRetryFingerprint(value))
  ) return false;
  FILE_WRITE_RETRY_FINGERPRINTS.set(ownerDocument, new Set(fingerprints));
  return true;
}

export type FileWriteRetryReservation = 'duplicate' | 'full' | 'invalid' | 'reserved';

export function reserveFileWriteRetryFingerprint(
  ownerDocument: Document,
  fingerprint: string,
): FileWriteRetryReservation {
  if (!isFileWriteRetryFingerprint(fingerprint)) return 'invalid';
  const fingerprints = FILE_WRITE_RETRY_FINGERPRINTS.get(ownerDocument) ?? new Set<string>();
  if (
    fingerprints.size > MAX_UNRESOLVED_FILE_WRITE_FINGERPRINTS
    || [...fingerprints].some((value) => !isFileWriteRetryFingerprint(value))
  ) return 'invalid';
  if (fingerprints.has(fingerprint)) return 'duplicate';
  if (fingerprints.size >= MAX_UNRESOLVED_FILE_WRITE_FINGERPRINTS) return 'full';
  fingerprints.add(fingerprint);
  FILE_WRITE_RETRY_FINGERPRINTS.set(ownerDocument, fingerprints);
  return 'reserved';
}

export function releaseFileWriteRetryFingerprint(
  ownerDocument: Document,
  fingerprint: string,
): void {
  const fingerprints = FILE_WRITE_RETRY_FINGERPRINTS.get(ownerDocument);
  if (!fingerprints) return;
  fingerprints.delete(fingerprint);
  if (fingerprints.size === 0) FILE_WRITE_RETRY_FINGERPRINTS.delete(ownerDocument);
}

export function resetFileWriteRetryFingerprintsForTests(ownerDocument: Document): void {
  FILE_WRITE_RETRY_FINGERPRINTS.delete(ownerDocument);
}

const DEFAULT_FILE_WRITE_AUDIT_RUNTIME: FileWriteAuditRuntime = {
  appendWriteAuditEntry,
  beginHighRiskAction,
  completeHighRiskAction,
  runOperation: runRecordWriteOperation,
};

export function getFileWriteAuditPayloadHash(operation: FileWriteOperation): `sha256:${string}` {
  const payloadFingerprint = operation.kind === 'fileDelete'
    ? `fileDelete\u0000${operation.fileId}`
    : operation.contents;
  return `sha256:${sha256Hex(payloadFingerprint)}`;
}

export function getFileWriteLegacyAuditKey(entry: WriteAuditEntry): string {
  return [
    'write',
    entry.timestamp,
    entry.operation,
    entry.recordType ?? '',
    entry.recordId ?? '',
    entry.sublistId ?? '',
    entry.line ?? '',
    entry.fieldId,
  ].join(':');
}

function getFileWriteTargetUrl(_operation: FileWriteOperation, contextUrl: string): string {
  const target = new URL('/app/common/media/mediaitem.nl', contextUrl);
  target.search = '';
  target.hash = '';
  return target.toString();
}

export function sanitizeFileAuditUrl(urlText: string): string {
  const url = new URL(urlText);
  url.username = '';
  url.password = '';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function hashOpaqueFileAuditTarget(label: string, value: string): string {
  return label + '-sha256:' + sha256Hex(value);
}

function getFileWriteTargetLabel(operation: FileWriteOperation): string {
  if (operation.kind !== 'fileCreate') return hashOpaqueFileAuditTarget('file-id', operation.fileId);
  return [
    hashOpaqueFileAuditTarget('folder-id', operation.folderId),
    hashOpaqueFileAuditTarget('file-name', operation.fileName),
  ].join(':');
}

function getFileWriteAuditMarker(marker: string | undefined): string {
  return marker
    ? `marker-sha256:${sha256Hex(marker)}`
    : HIGH_RISK_AUDIT_NOT_APPLICABLE;
}

export function isFileWriteResult(
  data: unknown,
  operation: FileWriteOperation,
): data is FileWriteResult {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<FileWriteResult>;
  if (
    candidate.kind !== operation.kind
    || (candidate.capabilityPath !== undefined && !isWriteCapabilityPath(candidate.capabilityPath))
  ) {
    return false;
  }
  if (candidate.outcome === 'unknown') {
    if (operation.kind === 'fileDelete') {
      return candidate.fileId === operation.fileId
        && hasSafeFileResultSnapshot(candidate)
        && candidate.cleanup?.step === 'verify-deleted-file'
        && typeof candidate.cleanup.guidance === 'string'
        && candidate.cleanup.guidance.length > 0;
    }
    if (
      candidate.fileId !== undefined
      || candidate.fileName !== operation.fileName
      || candidate.folderId !== operation.folderId
      || candidate.cleanup?.step !== 'verify-created-file'
      || typeof candidate.cleanup.guidance !== 'string'
      || candidate.cleanup.guidance.length === 0
    ) {
      if (
        operation.kind !== 'fileUpdate'
        || typeof candidate.fileId !== 'string'
        || !/^[1-9]\d*$/.test(candidate.fileId)
        || candidate.fileId === operation.fileId
        || candidate.fileName !== operation.fileName
        || candidate.folderId !== operation.folderId
        || candidate.replacedFileId !== operation.fileId
        || candidate.cleanup?.step !== 'verify-original-file'
        || candidate.cleanup.createdFileId !== candidate.fileId
        || candidate.cleanup.originalFileId !== operation.fileId
        || typeof candidate.cleanup.guidance !== 'string'
        || candidate.cleanup.guidance.length === 0
      ) return false;
      return true;
    }
    return operation.kind === 'fileCreate'
      ? candidate.cleanup.originalFileId === undefined
      : candidate.cleanup.originalFileId === operation.fileId;
  }
  if (typeof candidate.fileId !== 'string' || !/^[1-9]\d*$/.test(candidate.fileId)) return false;
  if (operation.kind === 'fileDelete') {
    return candidate.fileId === operation.fileId && hasSafeFileResultSnapshot(candidate);
  }
  if (candidate.fileName !== operation.fileName || candidate.folderId !== operation.folderId) {
    return false;
  }
  if (operation.kind === 'fileUpdate') {
    if (candidate.replacedFileId !== operation.fileId) return false;
    if (candidate.outcome === undefined || candidate.outcome === 'success') return candidate.cleanup === undefined;
    return candidate.outcome === 'partial'
      && candidate.cleanup?.step === 'delete-original'
      && candidate.cleanup.createdFileId === candidate.fileId
      && candidate.cleanup.originalFileId === operation.fileId
      && typeof candidate.cleanup.guidance === 'string'
      && candidate.cleanup.guidance.length > 0;
  }
  return candidate.outcome === undefined || candidate.outcome === 'success';
}

function safeLegacyAuditPreview(label: string, value: string): string {
  return value ? `${label}-sha256:${sha256Hex(value)}` : '';
}

export function buildFileWriteAuditEntry(
  operation: FileWriteOperation,
  status: WriteAuditEntry['status'],
  contextUrl: string,
  error?: string,
  capabilityPath?: WriteCapabilityPath,
  result?: Partial<FileWriteResult>,
  root: ParentNode = document,
): WriteAuditEntry {
  const context = getNetSuiteUrlContext(contextUrl, root);
  const fileId = operation.kind === 'fileCreate'
    ? result?.fileId ?? ''
    : operation.fileId;
  const folderId = result?.folderId || ('folderId' in operation ? operation.folderId : '');
  const fileName = result?.fileName || ('fileName' in operation ? operation.fileName : '');
  const fileType = 'fileType' in operation ? operation.fileType : undefined;

  return {
    account: context.accountId,
    afterPreview: makeAuditValuePreview(
      operation.kind === 'fileDelete' ? '' : safeLegacyAuditPreview('file-name', fileName),
    ),
    beforePreview: makeAuditValuePreview(safeLegacyAuditPreview(
      operation.kind === 'fileCreate' ? 'folder-id' : 'file-id',
      operation.kind === 'fileCreate' ? folderId : fileId,
    )),
    capabilityPath,
    environment: context.environment,
    error: error ? makeAuditValuePreview(safeLegacyAuditPreview('error', error)) : undefined,
    fieldId: operation.kind === 'fileCreate' ? 'folder' : 'file',
    operation: operation.kind,
    recordId: hashOpaqueFileAuditTarget(
      fileId ? 'file-id' : 'folder-id',
      fileId || folderId,
    ),
    recordType: fileType === 'JAVASCRIPT' ? 'script-file' : 'file',
    status,
    timestamp: new Date().toISOString(),
  };
}

export function buildFileHighRiskAuditIntent(
  operation: FileWriteOperation,
  contextUrl: string,
  options: FileHighRiskAuditOptions,
): BeginHighRiskActionInput {
  return {
    actionId: options.actionId,
    featureId: options.featureId,
    operation: operation.kind,
    pageUrl: sanitizeFileAuditUrl(contextUrl),
    result: `File ${operation.kind} intent recorded; execution outcome pending.`,
    riskLevel: operation.kind === 'fileDelete' ? 'destructive' : 'write',
    role: options.role,
    safeguards: {
      backup: operation.kind === 'fileCreate'
        ? { hash: HIGH_RISK_AUDIT_NOT_APPLICABLE, state: HIGH_RISK_AUDIT_NOT_APPLICABLE }
        : { hash: HIGH_RISK_AUDIT_NOT_APPLICABLE, state: 'not-created' },
      dryRun: false,
      payload: {
        hash: getFileWriteAuditPayloadHash(operation),
        marker: getFileWriteAuditMarker(options.marker),
      },
    },
    target: getFileWriteTargetLabel(operation),
    targetUrl: sanitizeFileAuditUrl(options.targetUrl ?? getFileWriteTargetUrl(operation, contextUrl)),
  };
}

export function buildFileHighRiskAuditCompletion(
  operation: FileWriteOperation,
  entry: WriteAuditEntry,
  status?: HighRiskAuditFinalStatusV2,
  result?: FileWriteResult,
): CompleteHighRiskActionInput {
  const finalStatus = status ?? entry.status;
  if (
    operation.kind === 'fileUpdate'
    && result?.outcome === 'partial'
    && result.fileId
    && result.cleanup?.step === 'delete-original'
  ) {
    return {
      legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
      result: [
        'File fileUpdate outcome=partial',
        'replacementCreated=true',
        'originalDelete=false',
        'cleanup=delete-original',
        `createdFile=${hashOpaqueFileAuditTarget('file-id', result.fileId)}`,
        `originalFile=${hashOpaqueFileAuditTarget('file-id', operation.fileId)}`,
        `capability=${entry.capabilityPath ?? 'unknown'}`,
      ].join('; '),
      status: 'error',
    };
  }
  if (result?.outcome === 'unknown' && result.cleanup) {
    const deleteUnknown = operation.kind === 'fileDelete' && result.cleanup.step === 'verify-deleted-file';
    if (
      operation.kind === 'fileUpdate'
      && result.cleanup.step === 'verify-original-file'
      && typeof result.fileId === 'string'
    ) {
      const createdFileId = result.fileId;
      return {
        legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
        result: [
          'File fileUpdate outcome=unknown',
          'replacementCreated=true',
          'originalDelete=unknown',
          'cleanup=verify-original-file',
          `createdFile=${hashOpaqueFileAuditTarget('file-id', createdFileId)}`,
          `originalFile=${hashOpaqueFileAuditTarget('file-id', operation.fileId)}`,
          `capability=${entry.capabilityPath ?? 'unknown'}`,
        ].join('; '),
        status: 'delegated-unobservable',
      };
    }
    let identifiers: string;
    if (operation.kind === 'fileDelete') {
      identifiers = `; targetFile=${hashOpaqueFileAuditTarget('file-id', operation.fileId)}`;
    } else if (operation.kind === 'fileUpdate') {
      identifiers = `; originalFile=${hashOpaqueFileAuditTarget('file-id', operation.fileId)}`;
    } else {
      identifiers = `; targetFolder=${hashOpaqueFileAuditTarget('folder-id', operation.folderId)}`;
    }
    return {
      legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
      result: deleteUnknown
        ? `File fileDelete outcome=unknown; deleteInvoked=true; cleanup=verify-deleted-file${identifiers}; capability=${entry.capabilityPath ?? 'unknown'}`
        : `File ${operation.kind} outcome=unknown; createAttempted=true; returnedIdValid=false; cleanup=verify-created-file${identifiers}; capability=${entry.capabilityPath ?? 'unknown'}`,
      status: 'delegated-unobservable',
    };
  }
  if (finalStatus === 'delegated-unobservable') {
    return {
      legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
      result: `File ${operation.kind} outcome=unknown; result=unobservable; retry=false; capability=${entry.capabilityPath ?? 'unknown'}`,
      status: 'delegated-unobservable',
    };
  }
  return {
    legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
    result: `File ${operation.kind} ${finalStatus}; capability ${entry.capabilityPath ?? 'unknown'}.`,
    status: finalStatus,
  };
}

export function buildFileHighRiskAuditEntry(
  operation: FileWriteOperation,
  entry: WriteAuditEntry,
  contextUrl: string,
  options: FileHighRiskAuditOptions,
  status?: HighRiskAuditStatusV2,
): CreateHighRiskAuditEntryV2Input {
  const finalStatus = status ?? entry.status;
  const intent = buildFileHighRiskAuditIntent(operation, contextUrl, options);
  return {
    ...intent,
    legacyWriteAuditKey: getFileWriteLegacyAuditKey(entry),
    result: `File ${operation.kind} ${finalStatus}; capability ${entry.capabilityPath ?? 'unknown'}.`,
    status: finalStatus,
    timestamp: entry.timestamp,
  };
}

function auditWarning(label: string, result: PromiseSettledResult<unknown>): string | undefined {
  return result.status === 'rejected' ? label : undefined;
}

export async function runAuditedFileWriteOperation(
  operation: FileWriteOperation,
  contextUrl: string,
  options: FileHighRiskAuditOptions,
  timeoutMs = 12_000,
  runtime: FileWriteAuditRuntime = DEFAULT_FILE_WRITE_AUDIT_RUNTIME,
): Promise<AuditedFileWriteExecution> {
  if (options.signal?.aborted) {
    return {
      auditWarnings: [],
      error: 'The file operation was cancelled because the feature lifecycle ended.',
    };
  }
  const readCurrentRole = (): string | undefined => {
    try {
      return options.getCurrentRole?.();
    } catch {
      return undefined;
    }
  };
  const expectedRole = options.role ?? readCurrentRole();
  const effectiveOptions = { ...options, role: expectedRole };
  const roleIsCurrent = (): boolean => !options.getCurrentRole || readCurrentRole() === expectedRole;
  const boundOperation = { ...operation, url: contextUrl } as FileWriteOperation;
  if (!validateWriteOperation(boundOperation)) {
    return {
      auditWarnings: [],
      error: 'The file operation was blocked because its local payload is invalid.',
    };
  }
  let intent: HighRiskAuditEntryV2;
  try {
    intent = await runtime.beginHighRiskAction(
      buildFileHighRiskAuditIntent(boundOperation, contextUrl, effectiveOptions),
    );
  } catch {
    return {
      auditWarnings: [],
      error: 'The operation was not run because its local intent audit could not be recorded.',
    };
  }

  let bridgeResult: Awaited<ReturnType<typeof runRecordWriteOperation>>;
  let launched = false;
  const abortedBeforeRun = Boolean(options.signal?.aborted);
  const roleChangedAfterIntent = !roleIsCurrent();
  const roleChangedImmediatelyBeforeRun = !roleChangedAfterIntent && !roleIsCurrent();
  const blockedBeforeRun = roleChangedAfterIntent || roleChangedImmediatelyBeforeRun;
  try {
    if (abortedBeforeRun) {
      bridgeResult = {
        ok: false,
        error: 'The file operation was cancelled because the feature lifecycle ended.',
      };
    } else if (blockedBeforeRun) {
      bridgeResult = {
        ok: false,
        error: 'The file operation was blocked because the live NetSuite role changed.',
      };
    } else {
      launched = true;
      bridgeResult = await runtime.runOperation(boundOperation, timeoutMs);
    }
  } catch (error) {
    bridgeResult = {
      ok: false,
      error: error instanceof Error ? error.message : 'The file operation runner failed.',
    };
  }
  const result = bridgeResult.ok && isFileWriteResult(bridgeResult.data, boundOperation)
    ? bridgeResult.data
    : undefined;
  const partial = result?.outcome === 'partial';
  const unknown = result?.outcome === 'unknown';
  const error = bridgeResult.ok
    ? (result
      ? partial
        ? result.cleanup?.guidance ?? 'The replacement was only partially completed.'
        : unknown
          ? result.cleanup?.guidance ?? 'NetSuite may have created a file, but the outcome is unknown. Do not retry.'
        : undefined
      : options.unexpectedResultError
        ?? `Unexpected file ${operation.kind.slice('file'.length).toLocaleLowerCase()} result.`)
    : bridgeResult.error;
  const timedOut = launched && /timed out|timeout/i.test(error ?? '');
  const outcomeUnknown = unknown
    || timedOut
    || (launched && !bridgeResult.ok)
    || (launched && bridgeResult.ok && !result);
  const status = blockedBeforeRun ? 'blocked' : result && !partial && !unknown ? 'success' : 'error';
  const entry = buildFileWriteAuditEntry(
    boundOperation,
    status,
    contextUrl,
    error,
    result?.capabilityPath,
    result,
  );
  const finalStatus = abortedBeforeRun
    ? 'cancelled'
    : blockedBeforeRun ? 'blocked'
      : timedOut ? 'timeout'
      : outcomeUnknown ? 'delegated-unobservable'
      : status;
  const [legacyAudit, completedAudit] = await Promise.allSettled([
    runtime.appendWriteAuditEntry(entry),
    runtime.completeHighRiskAction(
      intent,
      buildFileHighRiskAuditCompletion(boundOperation, entry, finalStatus, result),
    ),
  ]);
  const auditWarnings = [
    auditWarning('The compatibility write audit could not be recorded.', legacyAudit),
    auditWarning('The durable intent remains incomplete because its final audit could not be recorded.', completedAudit),
  ].filter((warning): warning is string => Boolean(warning));
  return { auditWarnings, error, intent, outcomeUnknown, result };
}
