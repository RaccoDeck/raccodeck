import { isBundleDropdownOperation, validateBundleDropdownOperation, validateBundleDropdownResult } from '../page-bridge/bundle-dropdown-contract';
import { isRecordEditSaveNative, validateRecordEditSaveNative, validateRecordEditSaveNativeResult } from '../page-bridge/record-edit-save-contract';
import { validateFieldHelpScopedWrite } from '../write/field-help-lease';
import { isRecordEditorScopedWrite, validateRecordEditorScopedWrite } from '../write/record-editor-lease';
import { isAutomatedStringIdOperation, validateAutomatedStringIdOperation, validateAutomatedStringIdResult } from '../write/automated-string-id-lease';
import type { PageWriteResult, WriteOperation } from '../page-bridge/page-write-runner';
import { validateSavedSearchDraftOperation, validateSavedSearchDraftResult } from '../page-bridge/saved-search-draft-contract';
import { validateSavedSearchSummaryNativeOperation, validateSavedSearchSummaryNativeResult,
  validateSavedSearchSummaryPublicRowOperation, validateSavedSearchSummaryPublicRowResult } from '../page-bridge/saved-search-summary-native-contract';
import {
  advancedPdfEditorAdapterForKey,
  advancedPdfSuggestionText,
  advancedPdfTemplateUrlMatches,
  isAdvancedPdfEditorInstanceId,
  isAdvancedPdfEditorKey,
  isAdvancedPdfEditorSuggestion,
  isAdvancedPdfTemplateId,
} from '../page-bridge/advanced-pdf-editor';
import { sha256Hex16 } from '../security/hash';
import { isFsmMutationOperation, validateFsmMutationOperation, validateFsmMutationResult } from '../page-bridge/fsm-mutation-contract';

// Stable wire identities shared with already-open content contexts. Rebranding
// must not broaden the exact source validators on this privileged boundary.
export const PAGE_WRITE_OPERATION_REQUEST = 'nsp:page-write-operation';
export const PAGE_WRITE_OPERATION_RESPONSE = 'nsp:page-write-operation-response';
export const PAGE_WRITE_OPERATION_SOURCE = 'netsuite-powertoys-content';

export const PAGE_WRITE_MIN_TIMEOUT_MS = 1_000;
export const PAGE_WRITE_MAX_TIMEOUT_MS = 30_000;
export const PAGE_WRITE_MAX_PAYLOAD_BYTES = 5_500_000;
export const PAGE_WRITE_MAX_RESULT_BYTES = 5_500_000;

const WRITE_OPERATION_KINDS = new Set([
  'fieldHelpScopedWrite',
  'fsmConfigurationUpdateWithBackup', 'fsmConfigurationCreateVersion', 'fsmConfigurationActivate',
  'advancedPdfEditorInsert',
  'advancedPdfSaveEdit',
  'bodyField',
  'bulkRecordDelete',
  'bulkRecordSubmitFields',
  'capabilityProbe',
  'fieldHelpSetDisabled',
  'fieldHelpSetMandatory',
  'fieldHelpSetValue',
  'fileCreate',
  'fileDelete',
  'fileUpdate',
  'recordDelete',
  'savedSearchDraftSnapshot',
  'savedSearchDraftApply',
  'savedSearchSummaryNativeApply',
  'savedSearchSummaryPublicRowApply',
  'sublistField',
  'suiteRunner',
  'bundleDropdown',
]);

const BULK_MAX_FIELDS_PER_ROW = 100;
const BULK_MAX_FIELD_VALUE_LENGTH = 10_000;

export interface PageWriteOperationRequest {
  correlationId: string;
  operation: WriteOperation;
  pageUrl: string;
  source: typeof PAGE_WRITE_OPERATION_SOURCE;
  timeoutMs: number;
  type: typeof PAGE_WRITE_OPERATION_REQUEST;
}

export type PageWriteBridgeResult =
  | { data: Record<string, unknown>; ok: true }
  | { error: string; ok: false };

export interface PageWriteOperationResponse<T = unknown> {
  correlationId: string;
  fallback?: 'firefox-main';
  result: { data: T; ok: true } | { error: string; ok: false };
  source: typeof PAGE_WRITE_OPERATION_RESPONSE;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: UnknownRecord, required: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key))
    && keys.every((key) => allowed.has(key));
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isString(value: unknown, maxLength = 1_000_000): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isNonEmptyString(value: unknown, maxLength = 256): value is string {
  return isString(value, maxLength) && value.trim().length > 0;
}

function isOptionalString(value: unknown, maxLength = 1_000_000): boolean {
  return value === undefined || isString(value, maxLength);
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || isBoolean(value);
}

function isIdentifier(value: unknown): value is string {
  return isNonEmptyString(value, 256) && !/[\u0000-\u001f\u007f]/.test(value);
}

function isFieldIdentifier(value: unknown): value is string {
  return typeof value === 'string'
    && /^[A-Za-z_][A-Za-z0-9_]{0,255}$/.test(value)
    && value !== '__proto__'
    && value !== 'prototype'
    && value !== 'constructor';
}

function isBoundedMarker(value: unknown): value is string {
  return isNonEmptyString(value, 1_024) && !/[\u0000-\u001f\u007f]/.test(value);
}

function isPositiveNetSuiteId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value);
}

function isNetSuiteFolderId(value: unknown): value is string {
  return typeof value === 'string' && /^-?\d+$/.test(value);
}

function isHash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{16}$/i.test(value);
}

function isLowerHash(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{16}$/.test(value);
}

function isSafeFileName(value: unknown): value is string {
  return (
    isNonEmptyString(value, 255) &&
    !/[\\/\u0000-\u001f\u007f]/.test(value) &&
    value !== '.' &&
    value !== '..'
  );
}

function isStringMap(value: unknown): value is Record<string, string> {
  if (!isRecord(value) || Object.keys(value).length > 200) return false;
  return Object.entries(value).every(([key, item]) => isIdentifier(key) && isString(item));
}

function haveMatchingBulkFieldMaps(
  beforeValues: unknown,
  afterValues: unknown,
): beforeValues is Record<string, string> {
  if (!isRecord(beforeValues) || !isRecord(afterValues)) return false;
  const beforeFieldIds = Object.keys(beforeValues);
  const afterFieldIds = Object.keys(afterValues);
  if (
    beforeFieldIds.length === 0
    || beforeFieldIds.length > BULK_MAX_FIELDS_PER_ROW
    || afterFieldIds.length !== beforeFieldIds.length
  ) {
    return false;
  }
  if (!beforeFieldIds.every((fieldId) =>
    isFieldIdentifier(fieldId)
    && isString(beforeValues[fieldId], BULK_MAX_FIELD_VALUE_LENGTH)
    && hasOwn(afterValues, fieldId)
    && isString(afterValues[fieldId], BULK_MAX_FIELD_VALUE_LENGTH),
  )) {
    return false;
  }
  return afterFieldIds.every((fieldId) => isFieldIdentifier(fieldId) && hasOwn(beforeValues, fieldId));
}

function hasOwn(value: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key);
}

function isRecordCapabilityPath(value: unknown): boolean {
  return value === '1.0' || value === '2.x';
}

function isCapabilityPath(value: unknown): boolean {
  return value === '1.0' || value === '2.x' || value === 'dom-assisted' || value === 'none';
}

function mapsMatch(left: unknown, right: Record<string, string>): boolean {
  if (!isStringMap(left)) return false;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length
    && rightKeys.every((key) => hasOwn(left, key) && left[key] === right[key]);
}

function isBoundedStructuredValue(
  value: unknown,
  depth = 0,
  seen = new WeakSet<object>(),
): boolean {
  if (depth > 10) return false;
  if (value === null || value === undefined || typeof value === 'boolean') return true;
  if (typeof value === 'string') return value.length <= 10_000;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || seen.has(value)) return false;
  seen.add(value);
  if (Array.isArray(value)) {
    return value.length <= 5_000
      && value.every((item) => isBoundedStructuredValue(item, depth + 1, seen));
  }
  const entries = Object.entries(value as UnknownRecord);
  return entries.length <= 100
    && entries.every(([key, item]) =>
      key.length <= 256 && isBoundedStructuredValue(item, depth + 1, seen),
    );
}

function detectSuiteRunnerApis(source: string, executionType: unknown): string[] {
  const apis: string[] = [];
  const patterns: Array<[string, RegExp]> = [
    ['N/record', /\bN\/record\b|record\.(load|submitFields|create|delete)/i],
    ['N/file', /\bN\/file\b|file\.(load|create|delete)/i],
    ['N/search', /\bN\/search\b|search\.create/i],
    ['N/query', /\bN\/query\b|query\.runSuiteQL/i],
    ['N/https', /\bN\/https\b|https\.(get|post|put|delete)/i],
    ['nlapi', /\bnlapi[A-Z]\w+/],
    ['fetch', /\bfetch\s*\(/],
  ];
  for (const [name, pattern] of patterns) {
    if (pattern.test(source)) apis.push(name);
  }
  if (executionType === 'suiteql' && !apis.includes('N/query')) apis.push('N/query');
  return apis;
}

function detectsSuiteRunnerMutation(source: string): boolean {
  return /\b(record\.submitFields|record\.create|record\.delete|file\.create|file\.delete|\.save\s*\(|nlapiSubmit\w*|nlapiDelete\w*|nlapiCreate\w*|https\.(post|put|delete)|fetch\s*\()/i.test(source);
}

function byteLengthWithin(value: unknown, limit: number): boolean {
  try {
    const serialized = JSON.stringify(value);
    return typeof serialized === 'string'
      && new TextEncoder().encode(serialized).byteLength <= limit;
  } catch {
    return false;
  }
}

function hasValidUrl(operation: UnknownRecord): boolean {
  return isNonEmptyString(operation.url, 4_096);
}


function isSavedSearchDraftUrl(value: unknown): boolean {
  if (!isNonEmptyString(value, 4_096)) return false;
  try {
    return new URL(value).pathname === '/app/common/search/search.nl';
  } catch {
    return false;
  }
}

function validateRecordTarget(operation: UnknownRecord): boolean {
  return (
    isIdentifier(operation.recordType) &&
    isIdentifier(operation.recordId) &&
    hasValidUrl(operation)
  );
}

function validateBulkRows(operation: UnknownRecord, deleteOperation: boolean): boolean {
  if (!Array.isArray(operation.rows) || operation.rows.length === 0 || operation.rows.length > 100) return false;
  const recordIds = new Set<string>();
  return operation.rows.every((row) => {
    if (!isRecord(row) || !isPositiveNetSuiteId(row.recordId) || recordIds.has(row.recordId)) return false;
    recordIds.add(row.recordId);
    if (deleteOperation) {
      return (
        hasOnlyKeys(row, ['markerFieldId', 'markerValue', 'recordId']) &&
        isFieldIdentifier(row.markerFieldId) &&
        isBoundedMarker(row.markerValue)
      );
    }
    return (
      hasOnlyKeys(
        row,
        ['afterValues', 'beforeValues', 'recordId'],
        ['markerFieldId', 'markerValue'],
      ) &&
      haveMatchingBulkFieldMaps(row.beforeValues, row.afterValues) &&
      isOptionalString(row.markerFieldId, 256) &&
      isOptionalString(row.markerValue)
    );
  });
}

function canonicalizeBulkManifestValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeBulkManifestValue);
  if (!isRecord(value)) return value;
  const output: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value).sort()) {
    output[key] = canonicalizeBulkManifestValue(value[key]);
  }
  return output;
}

export function buildCanonicalBulkExecutionManifest(operation: Pick<
  Extract<WriteOperation, { kind: 'bulkRecordDelete' | 'bulkRecordSubmitFields' }>,
  'dryRun' | 'kind' | 'recordType' | 'rows' | 'stopOnError'
>): string {
  // This identity participates in backup/audit hashes, so version 1 stays stable.
  return JSON.stringify({
    artifact: 'netsuite-powertoys-bulk-execution-manifest',
    version: 1,
    kind: operation.kind,
    dryRun: operation.dryRun,
    recordType: operation.recordType,
    rowCount: operation.rows.length,
    rows: canonicalizeBulkManifestValue(operation.rows),
    stopOnError: operation.stopOnError,
  }, null, 2);
}

export function validateWriteOperation(value: unknown): value is WriteOperation {
  if (isRecord(value) && isRecordEditSaveNative(value)) return validateRecordEditSaveNative(value);
  if (isPdfReplacement(value)) return validatePdfReplacement(value);
  if (isRecordEditorScopedWrite(value)) return validateRecordEditorScopedWrite(value, validateWriteOperation);
  if (isAutomatedStringIdOperation(value)) return validateAutomatedStringIdOperation(value);
  if (isRecord(value) && value.kind === 'fieldHelpScopedWrite') return validateFieldHelpScopedWrite(value, validateWriteOperation);
  if (isRecord(value) && isFsmMutationOperation(value)) return validateFsmMutationOperation(value) && value.native !== undefined;
  if (isRecord(value) && isBundleDropdownOperation(value)) return validateBundleDropdownOperation(value);
  if (isRecord(value) && value.kind === 'savedSearchSummaryNativeApply') return validateSavedSearchSummaryNativeOperation(value);
  if (isRecord(value) && value.kind === 'savedSearchSummaryPublicRowApply') return validateSavedSearchSummaryPublicRowOperation(value);
  if (!isRecord(value) || !isNonEmptyString(value.kind, 64) || !WRITE_OPERATION_KINDS.has(value.kind)) {
    return false;
  }

  switch (value.kind) {
    case 'advancedPdfEditorInsert':
      return (
        hasOnlyKeys(
          value,
          [
            'currentHash',
            'editorInstanceId',
            'editorKey',
            'kind',
            'suggestion',
            'templateId',
            'url',
          ],
        )
        && isAdvancedPdfTemplateId(value.templateId)
        && isAdvancedPdfEditorInstanceId(value.editorInstanceId)
        && isAdvancedPdfEditorKey(value.editorKey)
        && isLowerHash(value.currentHash)
        && isAdvancedPdfEditorSuggestion(value.suggestion)
        && isNonEmptyString(value.url, 4_096)
        && advancedPdfTemplateUrlMatches(value.url, value.templateId)
      );
    case 'advancedPdfSaveEdit': {
      const hasEditorKey = hasOwn(value, 'editorKey');
      const hasEditorInstanceId = hasOwn(value, 'editorInstanceId');
      const hasCurrentHash = hasOwn(value, 'currentHash');
      return (
        hasOnlyKeys(
          value,
          ['controlFingerprint', 'kind', 'templateId', 'url'],
          ['currentHash', 'editorInstanceId', 'editorKey'],
        )
        && isAdvancedPdfTemplateId(value.templateId)
        && isLowerHash(value.controlFingerprint)
        && hasEditorKey === hasCurrentHash
        && hasEditorKey === hasEditorInstanceId
        && (!hasEditorKey || (
          isAdvancedPdfEditorInstanceId(value.editorInstanceId)
          && isAdvancedPdfEditorKey(value.editorKey)
          && isLowerHash(value.currentHash)
        ))
        && isNonEmptyString(value.url, 4_096)
        && advancedPdfTemplateUrlMatches(value.url, value.templateId)
      );
    }
    case 'capabilityProbe':
      return (
        hasOnlyKeys(value, ['kind', 'url'], ['includeModuleLoad']) &&
        hasValidUrl(value) &&
        isOptionalBoolean(value.includeModuleLoad)
      );
    case 'savedSearchDraftSnapshot':
    case 'savedSearchDraftApply':
      return validateSavedSearchDraftOperation(value) && isSavedSearchDraftUrl(value.url);
    case 'savedSearchSummaryNativeApply':
      return validateSavedSearchSummaryNativeOperation(value);
    case 'savedSearchSummaryPublicRowApply':
      return validateSavedSearchSummaryPublicRowOperation(value);
    case 'bodyField':
      return (
        hasOnlyKeys(
          value,
          ['afterValue', 'beforeValue', 'fieldId', 'kind', 'recordId', 'recordType', 'url'],
        ) &&
        validateRecordTarget(value) &&
        isIdentifier(value.fieldId) &&
        isString(value.beforeValue) &&
        isString(value.afterValue)
      );
    case 'sublistField':
      return (
        hasOnlyKeys(
          value,
          ['afterValue', 'beforeValue', 'fieldId', 'kind', 'line', 'recordId', 'recordType', 'sublistId', 'url'],
        ) &&
        validateRecordTarget(value) &&
        isIdentifier(value.fieldId) &&
        isIdentifier(value.sublistId) &&
        Number.isSafeInteger(value.line) &&
        Number(value.line) >= 0 &&
        isString(value.beforeValue) &&
        isString(value.afterValue)
      );
    case 'recordDelete':
      return (
        hasOnlyKeys(value, ['kind', 'recordId', 'recordType', 'url']) &&
        validateRecordTarget(value)
      );
    case 'fileCreate':
    case 'fileUpdate':
      return (
        hasOnlyKeys(
          value,
          value.kind === 'fileCreate'
            ? ['contents', 'contentHash', 'fileName', 'fileType', 'folderId', 'kind', 'url']
            : ['contents', 'contentHash', 'fileId', 'fileName', 'fileType', 'folderId', 'kind', 'url'],
        ) &&
        hasValidUrl(value) &&
        (value.kind === 'fileCreate' || isPositiveNetSuiteId(value.fileId)) &&
        isNetSuiteFolderId(value.folderId) &&
        isSafeFileName(value.fileName) &&
        (value.fileType === 'JAVASCRIPT' || value.fileType === 'PLAINTEXT') &&
        isString(value.contents, 5_000_000) &&
        isHash(value.contentHash)
      );
    case 'fileDelete':
      return (
        hasOnlyKeys(value, ['fileId', 'kind', 'url']) &&
        hasValidUrl(value) &&
        isPositiveNetSuiteId(value.fileId)
      );
    case 'fieldHelpSetValue':
      return (
        hasOnlyKeys(
          value,
          ['fieldId', 'kind', 'url', 'value', 'valueHash'],
          ['beforeValue', 'text'],
        ) &&
        hasValidUrl(value) &&
        isIdentifier(value.fieldId) &&
        isString(value.value) &&
        isHash(value.valueHash) &&
        isOptionalString(value.text) &&
        isOptionalString(value.beforeValue)
      );
    case 'fieldHelpSetMandatory':
      return (
        hasOnlyKeys(
          value,
          ['fieldId', 'kind', 'required', 'url'],
          ['beforeRequired'],
        ) &&
        hasValidUrl(value) &&
        isIdentifier(value.fieldId) &&
        isBoolean(value.required) &&
        isOptionalBoolean(value.beforeRequired)
      );
    case 'fieldHelpSetDisabled':
      return (
        hasOnlyKeys(
          value,
          ['disabled', 'fieldId', 'kind', 'url'],
          ['beforeDisabled'],
        ) &&
        hasValidUrl(value) &&
        isIdentifier(value.fieldId) &&
        isBoolean(value.disabled) &&
        isOptionalBoolean(value.beforeDisabled)
      );
    case 'suiteRunner':
      return (
        hasOnlyKeys(value, ['codeHash', 'executionType', 'kind', 'source', 'url']) &&
        hasValidUrl(value) &&
        (value.executionType === 'suiteql' ||
          value.executionType === 'suitescript1' ||
          value.executionType === 'suitescript2') &&
        isString(value.source, 1_000_000) &&
        isHash(value.codeHash)
      );
    case 'bulkRecordSubmitFields':
    case 'bulkRecordDelete': {
      if (
        !hasOnlyKeys(
          value,
          ['dryRun', 'kind', 'recordType', 'rows', 'stopOnError', 'url'],
          ['backupExport', 'backupHash'],
        ) ||
        !hasValidUrl(value) ||
        !isFieldIdentifier(value.recordType) ||
        !isBoolean(value.dryRun) ||
        !isBoolean(value.stopOnError) ||
        !validateBulkRows(value, value.kind === 'bulkRecordDelete')
      ) {
        return false;
      }
      const hasBackupExport = hasOwn(value, 'backupExport');
      const hasBackupHash = hasOwn(value, 'backupHash');
      if (
        (!value.dryRun && (!hasBackupExport || !hasBackupHash))
        || hasBackupExport !== hasBackupHash
      ) {
        return false;
      }
      if (!hasBackupExport) return value.dryRun;
      if (!isNonEmptyString(value.backupExport, 5_000_000) || !isHash(value.backupHash)) {
        return false;
      }
      const canonicalManifest = buildCanonicalBulkExecutionManifest(value as unknown as Extract<
        WriteOperation,
        { kind: 'bulkRecordDelete' | 'bulkRecordSubmitFields' }
      >);
      return value.backupExport === canonicalManifest
        && value.backupHash === sha256Hex16(canonicalManifest);
    }
    default:
      return false;
  }
}

function validateAdvancedPdfWriteResult(
  operation: Extract<WriteOperation, { kind: 'advancedPdfEditorInsert' | 'advancedPdfSaveEdit' }>,
  data: UnknownRecord,
): boolean {
  if (data.kind !== operation.kind || data.templateId !== operation.templateId) return false;

  if (operation.kind === 'advancedPdfEditorInsert') {
    const insertedText = advancedPdfSuggestionText(operation.suggestion);
    const commonKeys = [
      'adapter',
      'beforeHash',
      'editorInstanceId',
      'editorKey',
      'insertedHash',
      'insertedLength',
      'kind',
      'outcome',
      'templateId',
    ];
    const commonResultIsValid = (
      typeof insertedText === 'string'
      && data.editorInstanceId === operation.editorInstanceId
      && data.editorKey === operation.editorKey
      && data.adapter === advancedPdfEditorAdapterForKey(operation.editorKey)
      && data.beforeHash === operation.currentHash
      && data.insertedHash === sha256Hex16(insertedText)
      && data.insertedLength === insertedText.length
    );
    if (!commonResultIsValid) return false;
    if (data.outcome === 'verified') {
      return hasOnlyKeys(data, [...commonKeys, 'afterHash'])
        && isLowerHash(data.afterHash);
    }
    return data.outcome === 'mutation-unverified'
      && hasOnlyKeys(data, commonKeys);
  }

  const optionalSnapshotKeys = operation.editorKey === undefined
    ? []
    : ['currentHash', 'editorInstanceId', 'editorKey'];
  return (
    hasOnlyKeys(
      data,
      ['controlFingerprint', 'delegated', 'kind', 'templateId'],
      optionalSnapshotKeys,
    )
    && data.controlFingerprint === operation.controlFingerprint
    && data.delegated === true
    && data.editorInstanceId === operation.editorInstanceId
    && data.editorKey === operation.editorKey
    && data.currentHash === operation.currentHash
  );
}

function validateRecordWriteResult(
  operation: Extract<WriteOperation, { kind: 'bodyField' | 'recordDelete' | 'sublistField' }>,
  data: UnknownRecord,
): boolean {
  if (
    data.kind !== operation.kind
    || data.recordId !== operation.recordId
    || data.recordType !== operation.recordType
    || !isRecordCapabilityPath(data.capabilityPath)
  ) {
    return false;
  }

  if (operation.kind === 'bodyField') {
    return (
      hasOnlyKeys(
        data,
        ['afterValue', 'beforeValue', 'capabilityPath', 'fieldId', 'kind', 'recordId', 'recordType'],
      )
      && data.fieldId === operation.fieldId
      && data.beforeValue === operation.beforeValue
      && data.afterValue === operation.afterValue
    );
  }

  if (operation.kind === 'sublistField') {
    return (
      hasOnlyKeys(
        data,
        [
          'afterValue',
          'beforeValue',
          'capabilityPath',
          'fieldId',
          'kind',
          'line',
          'recordId',
          'recordType',
          'submittedId',
          'sublistId',
        ],
      )
      && data.fieldId === operation.fieldId
      && data.sublistId === operation.sublistId
      && data.line === operation.line
      && data.submittedId === operation.recordId
      && data.beforeValue === operation.beforeValue
      && data.afterValue === operation.afterValue
    );
  }

  return (
    hasOnlyKeys(
      data,
      ['afterValue', 'beforeValue', 'capabilityPath', 'fieldId', 'kind', 'recordId', 'recordType'],
    )
    && data.fieldId === ''
    && data.beforeValue === ''
    && data.afterValue === ''
  );
}

function validateFileWriteResult(
  operation: Extract<WriteOperation, { kind: 'fileCreate' | 'fileDelete' | 'fileUpdate' }>,
  data: UnknownRecord,
): boolean {
  if (
    data.kind !== operation.kind
    || data.capabilityPath !== '2.x'
  ) {
    return false;
  }

  if (data.outcome === 'unknown') {
    if (operation.kind === 'fileDelete') {
      return (
        hasOnlyKeys(data, ['capabilityPath', 'cleanup', 'fileId', 'fileName', 'folderId', 'kind', 'outcome'])
        && data.fileId === operation.fileId
        && isSafeFileName(data.fileName)
        && isNetSuiteFolderId(data.folderId)
        && isRecord(data.cleanup)
        && hasOnlyKeys(data.cleanup, ['guidance', 'step'])
        && data.cleanup.step === 'verify-deleted-file'
        && isNonEmptyString(data.cleanup.guidance, 1_024)
      );
    }
    if (
      data.fileName !== operation.fileName
      || data.folderId !== operation.folderId
      || !isRecord(data.cleanup)
      || !isNonEmptyString(data.cleanup.guidance, 1_024)
    ) return false;
    if (operation.kind === 'fileCreate') {
      return (
        hasOnlyKeys(data, ['capabilityPath', 'cleanup', 'fileName', 'folderId', 'kind', 'outcome'])
        && hasOnlyKeys(data.cleanup, ['guidance', 'step'])
        && data.cleanup.step === 'verify-created-file'
      );
    }
    if (data.cleanup.step === 'verify-created-file') {
      return (
        hasOnlyKeys(data, ['capabilityPath', 'cleanup', 'fileName', 'folderId', 'kind', 'outcome'])
        && hasOnlyKeys(data.cleanup, ['guidance', 'originalFileId', 'step'])
        && data.cleanup.originalFileId === operation.fileId
      );
    }
    return (
      data.cleanup.step === 'verify-original-file'
      && isPositiveNetSuiteId(data.fileId)
      && data.fileId !== operation.fileId
      && data.replacedFileId === operation.fileId
      && hasOnlyKeys(
        data,
        ['capabilityPath', 'cleanup', 'fileId', 'fileName', 'folderId', 'kind', 'outcome', 'replacedFileId'],
      )
      && hasOnlyKeys(data.cleanup, ['createdFileId', 'guidance', 'originalFileId', 'step'])
      && data.cleanup.createdFileId === data.fileId
      && data.cleanup.originalFileId === operation.fileId
    );
  }

  if (!isPositiveNetSuiteId(data.fileId)) return false;

  if (operation.kind === 'fileDelete') {
    return (
      hasOnlyKeys(data, ['capabilityPath', 'fileId', 'fileName', 'folderId', 'kind'])
      && data.fileId === operation.fileId
      && isSafeFileName(data.fileName)
      && isNetSuiteFolderId(data.folderId)
    );
  }

  if (
    data.fileName !== operation.fileName
    || data.folderId !== operation.folderId
  ) {
    return false;
  }

  if (operation.kind === 'fileCreate') {
    return hasOnlyKeys(data, ['capabilityPath', 'fileId', 'fileName', 'folderId', 'kind']);
  }

  if (
    data.replacedFileId !== operation.fileId
    || data.fileId === operation.fileId
    || (data.outcome !== 'success' && data.outcome !== 'partial')
  ) {
    return false;
  }
  if (data.outcome === 'success') {
    return hasOnlyKeys(
      data,
      ['capabilityPath', 'fileId', 'fileName', 'folderId', 'kind', 'outcome', 'replacedFileId'],
    );
  }
  if (
    !hasOnlyKeys(
      data,
      ['capabilityPath', 'cleanup', 'fileId', 'fileName', 'folderId', 'kind', 'outcome', 'replacedFileId'],
    )
    || !isRecord(data.cleanup)
  ) {
    return false;
  }
  return (
    hasOnlyKeys(data.cleanup, ['createdFileId', 'guidance', 'originalFileId', 'step'])
    && data.cleanup.createdFileId === data.fileId
    && data.cleanup.originalFileId === operation.fileId
    && data.cleanup.step === 'delete-original'
    && isNonEmptyString(data.cleanup.guidance, 1_024)
  );
}

function validateFieldHelpWriteResult(
  operation: Extract<
    WriteOperation,
    { kind: 'fieldHelpSetDisabled' | 'fieldHelpSetMandatory' | 'fieldHelpSetValue' }
  >,
  data: UnknownRecord,
): boolean {
  if (data.kind !== operation.kind || data.fieldId !== operation.fieldId) return false;

  if (operation.kind === 'fieldHelpSetValue') {
    const requestedValue = operation.value.trim();
    return (
      hasOnlyKeys(
        data,
        ['afterValue', 'beforeValue', 'capabilityPath', 'fieldId', 'kind', 'text', 'value'],
      )
      && (
        data.capabilityPath === 'nlapi'
        || data.capabilityPath === 'currentRecord'
        || data.capabilityPath === 'dom-assisted'
      )
      && isString(data.beforeValue)
      && (operation.beforeValue === undefined || data.beforeValue === operation.beforeValue)
      && data.afterValue === requestedValue
      && data.value === requestedValue
      && isString(data.text)
    );
  }

  if (operation.kind === 'fieldHelpSetMandatory') {
    return (
      hasOnlyKeys(
        data,
        ['capabilityPath', 'fieldId', 'kind', 'required'],
        ['beforeRequired'],
      )
      && data.capabilityPath === 'nlapi'
      && data.required === operation.required
      && isOptionalBoolean(data.beforeRequired)
      && (
        operation.beforeRequired === undefined
        || data.beforeRequired === operation.beforeRequired
      )
    );
  }

  return (
    hasOnlyKeys(
      data,
      ['capabilityPath', 'disabled', 'fieldId', 'kind'],
      ['beforeDisabled'],
    )
    && data.capabilityPath === 'nlapi'
    && data.disabled === operation.disabled
    && isOptionalBoolean(data.beforeDisabled)
    && (
      operation.beforeDisabled === undefined
      || data.beforeDisabled === operation.beforeDisabled
    )
  );
}

function validateSuiteRunnerResult(
  operation: Extract<WriteOperation, { kind: 'suiteRunner' }>,
  data: UnknownRecord,
): boolean {
  const expectedApis = detectSuiteRunnerApis(operation.source, operation.executionType);
  if (
    data.kind !== 'suiteRunner'
    || data.executionType !== operation.executionType
    || data.codeHash !== operation.codeHash
    || !Number.isInteger(data.elapsedMs)
    || Number(data.elapsedMs) < 0
    || Number(data.elapsedMs) > 60_000
    || data.mutationDetected !== detectsSuiteRunnerMutation(operation.source)
    || !isString(data.resultPreview, 4_003)
    || !Array.isArray(data.detectedApis)
    || data.detectedApis.length !== expectedApis.length
    || data.detectedApis.some((api, index) => api !== expectedApis[index])
  ) {
    return false;
  }

  if (operation.executionType !== 'suiteql') {
    return (
      hasOnlyKeys(
        data,
        ['codeHash', 'detectedApis', 'elapsedMs', 'executionType', 'kind', 'mutationDetected', 'resultPreview'],
        ['value'],
      )
      && isBoundedStructuredValue(data.value)
    );
  }

  if (
    !hasOnlyKeys(
      data,
      [
        'codeHash',
        'columns',
        'detectedApis',
        'elapsedMs',
        'executionType',
        'kind',
        'mutationDetected',
        'resultPreview',
        'rows',
      ],
    )
    || !Array.isArray(data.columns)
    || data.columns.length > 256
    || data.columns.some((column) => !isNonEmptyString(column, 256))
    || new Set(data.columns).size !== data.columns.length
    || !Array.isArray(data.rows)
    || data.rows.length > 5_000
  ) {
    return false;
  }
  const columns = new Set<string>(data.columns);
  return data.rows.every((row) =>
    isRecord(row)
    && Object.keys(row).every((key) => columns.has(key))
    && isBoundedStructuredValue(row),
  );
}

function validateBulkRecordResult(
  operation: Extract<WriteOperation, { kind: 'bulkRecordDelete' | 'bulkRecordSubmitFields' }>,
  data: UnknownRecord,
): boolean {
  if (
    !hasOnlyKeys(
      data,
      [
        'dryRun',
        'errorCount',
        'kind',
        'recordType',
        'rowCount',
        'rows',
        'stoppedOnError',
        'successCount',
        'unknownCount',
      ],
      ['backupHash'],
    )
    || data.kind !== operation.kind
    || data.recordType !== operation.recordType
    || data.dryRun !== operation.dryRun
    || data.backupHash !== operation.backupHash
    || !Array.isArray(data.rows)
    || data.rows.length === 0
    || data.rows.length > operation.rows.length
    || data.rowCount !== operation.rows.length
  ) {
    return false;
  }

  let errorCount = 0;
  let successCount = 0;
  let unknownCount = 0;
  for (let index = 0; index < data.rows.length; index += 1) {
    const resultRow = data.rows[index];
    const requestedRow = operation.rows[index];
    if (!isRecord(resultRow) || resultRow.recordId !== requestedRow.recordId) return false;
    const errorStatus = resultRow.status === 'error';
    const unknownStatus = resultRow.status === 'unknown';
    const successStatus = resultRow.status === (operation.dryRun ? 'dryRun' : 'success');
    if (
      !isRecordCapabilityPath(resultRow.capabilityPath)
      || (!errorStatus && !unknownStatus && !successStatus)
      || (unknownStatus && operation.dryRun)
      || (hasOwn(resultRow, 'error') !== errorStatus)
      || (errorStatus && !isNonEmptyString(resultRow.error, 4_096))
    ) {
      return false;
    }
    if (errorStatus) errorCount += 1;
    if (unknownStatus) unknownCount += 1;
    if (successStatus) successCount += 1;

    if (operation.kind === 'bulkRecordSubmitFields') {
      const requestedSubmitRow = operation.rows[index];
      if (
        !hasOnlyKeys(
          resultRow,
          ['afterValues', 'beforeValues', 'capabilityPath', 'recordId', 'status'],
          ['error'],
        )
        || !mapsMatch(resultRow.beforeValues, requestedSubmitRow.beforeValues)
        || !mapsMatch(resultRow.afterValues, requestedSubmitRow.afterValues)
      ) {
        return false;
      }
    } else {
      const requestedDeleteRow = operation.rows[index];
      if (
        !hasOnlyKeys(
          resultRow,
          ['capabilityPath', 'markerFieldId', 'markerValue', 'recordId', 'status'],
          ['error'],
        )
        || resultRow.markerFieldId !== requestedDeleteRow.markerFieldId
        || resultRow.markerValue !== requestedDeleteRow.markerValue
      ) {
        return false;
      }
    }
  }

  if (
    unknownCount > 1
    || data.errorCount !== errorCount
    || data.successCount !== successCount
    || data.unknownCount !== unknownCount
    || successCount + errorCount + unknownCount !== data.rows.length
  ) {
    return false;
  }

  if (unknownCount === 1) {
    return data.rows[data.rows.length - 1]?.status === 'unknown'
      && data.stoppedOnError === false
      && (!operation.stopOnError || errorCount === 0);
  }

  const stoppedOnError = (
    errorCount > 0
    && operation.stopOnError
    && data.rows.length < operation.rows.length
  );
  if (
    data.stoppedOnError !== stoppedOnError
  ) {
    return false;
  }
  if (!operation.stopOnError) return data.rows.length === operation.rows.length;
  const firstErrorIndex = data.rows.findIndex((row) =>
    isRecord(row) && row.status === 'error',
  );
  return firstErrorIndex < 0
    ? data.rows.length === operation.rows.length
    : firstErrorIndex === data.rows.length - 1;
}

function validateCapabilityProbeResult(
  operation: Extract<WriteOperation, { kind: 'capabilityProbe' }>,
  data: UnknownRecord,
): boolean {
  if (
    !hasOnlyKeys(
      data,
      ['domNative', 'recommendedFilePath', 'recommendedRecordPath', 'suiteScript1', 'suiteScript2'],
    )
    || !isRecord(data.domNative)
    || !isRecord(data.suiteScript1)
    || !isRecord(data.suiteScript2)
  ) {
    return false;
  }
  const domNative = data.domNative;
  const suiteScript1 = data.suiteScript1;
  const suiteScript2 = data.suiteScript2;

  const domKeys = [
    'deleteControl',
    'editForm',
    'fileCabinetPage',
    'fileInput',
    'saveControl',
    'textEditor',
  ];
  const suiteScript1Keys = [
    'deleteRecord',
    'getRecordId',
    'getRecordType',
    'loadRecord',
    'lookupField',
    'submitField',
    'submitRecord',
  ];
  if (
    !hasOnlyKeys(domNative, domKeys)
    || !domKeys.every((key) => isBoolean(domNative[key]))
    || !hasOnlyKeys(suiteScript1, suiteScript1Keys)
    || !suiteScript1Keys.every((key) => isBoolean(suiteScript1[key]))
    || !hasOnlyKeys(suiteScript2, ['errors', 'hasRequire', 'modules'])
    || !isBoolean(suiteScript2.hasRequire)
    || !isRecord(suiteScript2.errors)
    || !isRecord(suiteScript2.modules)
  ) {
    return false;
  }
  const suiteScript2Errors = suiteScript2.errors;
  const suiteScript2Modules = suiteScript2.modules;

  const moduleNames = ['N/currentRecord', 'N/file', 'N/query', 'N/record'];
  const moduleKeys = ['currentRecord', 'file', 'query', 'record'];
  if (
    !hasOnlyKeys(suiteScript2Errors, [], moduleNames)
    || !Object.values(suiteScript2Errors).every((error) => isString(error, 4_096))
    || !hasOnlyKeys(suiteScript2Modules, [], moduleKeys)
    || !Object.values(suiteScript2Modules).every((loaded) => loaded === true)
  ) {
    return false;
  }

  const shouldLoadModules = operation.includeModuleLoad !== false && suiteScript2.hasRequire;
  if (!shouldLoadModules) {
    if (
      Object.keys(suiteScript2Errors).length > 0
      || Object.keys(suiteScript2Modules).length > 0
    ) {
      return false;
    }
  } else {
    for (let index = 0; index < moduleNames.length; index += 1) {
      const loaded = hasOwn(suiteScript2Modules, moduleKeys[index]);
      const failed = hasOwn(suiteScript2Errors, moduleNames[index]);
      if (loaded === failed) return false;
    }
  }

  const expectedFilePath = suiteScript2Modules.file === true
    ? '2.x'
    : domNative.fileCabinetPage
      && (domNative.fileInput || domNative.textEditor)
      && domNative.saveControl
      ? 'dom-assisted'
      : 'none';
  const hasSuiteScript1Record = suiteScript1.getRecordId
    && suiteScript1.getRecordType
    && (
      suiteScript1.submitField
      || (suiteScript1.loadRecord && suiteScript1.submitRecord)
    );
  const expectedRecordPath = suiteScript2Modules.record === true
    ? '2.x'
    : hasSuiteScript1Record
      ? '1.0'
      : domNative.saveControl
        ? 'dom-assisted'
        : 'none';
  return (
    isCapabilityPath(data.recommendedFilePath)
    && isCapabilityPath(data.recommendedRecordPath)
    && data.recommendedFilePath === expectedFilePath
    && data.recommendedRecordPath === expectedRecordPath
  );
}

export function validatePageWriteOperationResult(
  operation: WriteOperation,
  data: unknown,
): data is PageWriteResult {
  if (
    !validateWriteOperation(operation)
    || !isRecord(data)
    || !byteLengthWithin(data, PAGE_WRITE_MAX_RESULT_BYTES)
  ) {
    return false;
  }
  if (isPdfReplacement(operation)) {
    if (operation.phase !== 'execute') return hasOnlyKeys(data, ['kind','phase','leaseId']) && data.kind === operation.kind && data.phase === operation.phase && data.leaseId === operation.leaseId;
    return hasOnlyKeys(data, ['kind','phase','leaseId','editorInstanceId','beforeHash','afterHash','beforeLength','afterLength','outcome'])
      && data.kind === operation.kind && data.phase === 'execute' && data.leaseId === operation.leaseId && data.editorInstanceId === operation.editorInstanceId
      && data.beforeHash === operation.sourceHash && data.afterHash === operation.replacementHash && data.beforeLength === operation.source.length
      && data.afterLength === operation.replacement.length && data.outcome === 'applied';
  }

  if (isRecordEditSaveNative(operation)) return validateRecordEditSaveNativeResult(operation, data);

  if (isRecordEditorScopedWrite(operation)) return operation.phase === 'execute'
    ? validatePageWriteOperationResult(operation.operations[operation.index], data)
    : hasOnlyKeys(data, ['kind', 'phase', 'leaseId', 'index']) && data.kind === 'recordEditorLease' && data.phase === operation.phase && data.leaseId === operation.leaseId && data.index === operation.index;
  if (isAutomatedStringIdOperation(operation)) return validateAutomatedStringIdResult(operation, data);
  if (isFsmMutationOperation(operation)) {
    if (operation.native?.phase === 'capture' || operation.native?.phase === 'release') return hasOnlyKeys(data, ['kind', 'operationId', 'leaseId', 'phase'])
      && data.kind === 'fsmNativeLifetime' && data.operationId === operation.operationId && data.leaseId === operation.native.leaseId && data.phase === operation.native.phase;
    return validateFsmMutationResult(operation, data);
  }
  if (isBundleDropdownOperation(operation)) return validateBundleDropdownResult(operation, data);
  if (operation.kind === 'fieldHelpScopedWrite') {
    if (operation.phase === 'capture' || operation.phase === 'release') {
      return hasOnlyKeys(data, ['kind', 'phase', 'leaseId']) && data.kind === 'fieldHelpLease'
        && data.phase === operation.phase && data.leaseId === operation.leaseId;
    }
    const mutation = operation.mutation;
    if (mutation.kind !== 'fieldHelpViewValue') return validatePageWriteOperationResult(mutation, data);
    return hasOnlyKeys(data, ['kind', 'recordType', 'recordId', 'fieldId', 'beforeValue', 'afterValue', 'capabilityPath'])
      && data.kind === 'bodyField' && data.recordType === mutation.recordType && data.recordId === mutation.recordId
      && data.fieldId === mutation.fieldId && data.beforeValue === mutation.beforeValue && data.afterValue === mutation.value
      && (data.capabilityPath === '1.0' || data.capabilityPath === '2.x');
  }
  switch (operation.kind) {
    case 'advancedPdfEditorInsert':
    case 'advancedPdfSaveEdit':
      return validateAdvancedPdfWriteResult(operation, data);
    case 'bodyField':
    case 'recordDelete':
    case 'sublistField':
      return validateRecordWriteResult(operation, data);
    case 'fileCreate':
    case 'fileDelete':
    case 'fileUpdate':
      return validateFileWriteResult(operation, data);
    case 'fieldHelpSetDisabled':
    case 'fieldHelpSetMandatory':
    case 'fieldHelpSetValue':
      return validateFieldHelpWriteResult(operation, data);
    case 'suiteRunner':
      return validateSuiteRunnerResult(operation, data);
    case 'bulkRecordDelete':
    case 'bulkRecordSubmitFields':
      return validateBulkRecordResult(operation, data);
    case 'capabilityProbe':
      return validateCapabilityProbeResult(operation, data);
    case 'savedSearchDraftSnapshot':
    case 'savedSearchDraftApply':
      return validateSavedSearchDraftResult(operation, data);
    case 'savedSearchSummaryNativeApply':
      return validateSavedSearchSummaryNativeResult(operation, data);
    case 'savedSearchSummaryPublicRowApply':
      return validateSavedSearchSummaryPublicRowResult(operation, data);
    default:
      return false;
  }
}

export function clampPageWriteTimeout(value: unknown): number {
  if (!Number.isFinite(value)) return 10_000;
  return Math.min(PAGE_WRITE_MAX_TIMEOUT_MS, Math.max(PAGE_WRITE_MIN_TIMEOUT_MS, Math.trunc(Number(value))));
}

export function validatePageWriteBridgeResult(value: unknown): value is PageWriteBridgeResult {
  if (!isRecord(value)) return false;
  if (value.ok === true) {
    return (
      hasOnlyKeys(value, ['data', 'ok']) &&
      isRecord(value.data) &&
      byteLengthWithin(value, PAGE_WRITE_MAX_RESULT_BYTES)
    );
  }
  return (
    value.ok === false &&
    hasOnlyKeys(value, ['error', 'ok']) &&
    isNonEmptyString(value.error, 4_096)
  );
}

export function isPageWriteOperationRequest(value: unknown): value is PageWriteOperationRequest {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['correlationId', 'operation', 'pageUrl', 'source', 'timeoutMs', 'type'])
  ) return false;
  if (
    value.type !== PAGE_WRITE_OPERATION_REQUEST ||
    value.source !== PAGE_WRITE_OPERATION_SOURCE ||
    !isNonEmptyString(value.correlationId, 128) ||
    !isNonEmptyString(value.pageUrl, 4_096) ||
    !Number.isFinite(value.timeoutMs)
  ) {
    return false;
  }

  try {
    if (!byteLengthWithin(value.operation, PAGE_WRITE_MAX_PAYLOAD_BYTES)) return false;
  } catch {
    return false;
  }

  return validateWriteOperation(value.operation);
}

export function isPageWriteOperationResponse(value: unknown): value is PageWriteOperationResponse {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['correlationId', 'result', 'source'], ['fallback']) ||
    value.source !== PAGE_WRITE_OPERATION_RESPONSE ||
    !isNonEmptyString(value.correlationId, 128)
  ) {
    return false;
  }
  if (value.fallback !== undefined && value.fallback !== 'firefox-main') return false;
  return validatePageWriteBridgeResult(value.result);
}
import { isPdfReplacement, validatePdfReplacement } from '../write/advanced-pdf-replacement-lease';
