import { isJourneyNextRecordType, TRANSACTION_JOURNEY_FILE_TYPES } from '../netsuite/journey-target';
import {
  isAdvancedPdfEditorSnapshotResult,
  isAdvancedPdfTemplateId,
} from '../page-bridge/advanced-pdf-editor';
import {
  isFsmConfigurationListOptions, isFsmConfigurationListResult,
  isFsmConfigurationReadOptions, isFsmConfigurationReadResult,
} from '../page-bridge/fsm-configuration-contract';
import { isNativePopupEvidencePayload, isNativePopupEvidenceResult } from '../page-bridge/native-popup-evidence-contract';
import { isRecordActionIdentity } from '../page-bridge/record-action-identity';
import { isInventoryPayload, isInventoryResult } from '../inventory/contract';

// Stable wire identities: already-open content contexts must survive a RaccoDeck
// update. The exact source checks below deliberately accept no branding aliases.
export const PAGE_READ_OPERATION_REQUEST = 'nsp:page-read-operation';
export const PAGE_READ_OPERATION_RESPONSE = 'nsp:page-read-operation-response';
export const PAGE_READ_OPERATION_SOURCE = 'netsuite-powertoys-content';
export const PAGE_READ_MAIN_WORLD_SOURCE = 'netsuite-powertoys-page-read-main';

export const PAGE_READ_MIN_TIMEOUT_MS = 1_000;
export const PAGE_READ_MAX_TIMEOUT_MS = 30_000;
export const PAGE_READ_MAX_PAYLOAD_BYTES = 1_100_000;
export const PAGE_READ_MAX_RESULT_BYTES = 5_500_000;

export const PAGE_READ_COMMANDS = [
  'stockInventoryContext',
  'stockInventoryRead',
  'advancedPdfEditorSnapshot',
  'currentRecordSnapshot',
  'exposeConsoleModules',
  'fieldHelpAuditHistory',
  'fieldHelpSnapshot',
  'getLineIds',
  'listFsmConfigurations',
  'nativePopupEvidence',
  'readFsmConfiguration',
  'recordActionIdentity',
  'recordObjectSnapshot',
  'recordScriptWorkflowSummary',
  'savedSearchDefinition',
  'refreshSublistMachine',
  'resolveSuiteletContext',
  'resetFormSubmitState',
  'suiteql',
  'transactionJourneySearch',
] as const;

export type PageReadCommand = (typeof PAGE_READ_COMMANDS)[number];

export type PageReadBridgeResult =
  | { data: unknown; ok: true }
  | { error: string; ok: false };

export interface PageReadOperationRequest {
  command: PageReadCommand;
  correlationId: string;
  pageUrl: string;
  payload: Record<string, unknown>;
  source: typeof PAGE_READ_OPERATION_SOURCE;
  timeoutMs: number;
  type: typeof PAGE_READ_OPERATION_REQUEST;
}

export interface PageReadOperationResponse {
  command: PageReadCommand;
  correlationId: string;
  fallback?: 'firefox-main';
  result: PageReadBridgeResult;
  source: typeof PAGE_READ_OPERATION_RESPONSE;
}

export interface PageReadMainWorldResult {
  command: PageReadCommand;
  correlationId: string;
  result: PageReadBridgeResult;
  source: typeof PAGE_READ_MAIN_WORLD_SOURCE;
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

function isString(value: unknown, maxLength = 1_000_000): value is string {
  return typeof value === 'string' && value.length <= maxLength;
}

function isNonEmptyString(value: unknown, maxLength = 256): value is string {
  return isString(value, maxLength) && value.trim().length > 0;
}

function isIdentifier(value: unknown, maxLength = 256): value is string {
  return isNonEmptyString(value, maxLength) && !/[\u0000-\u001f\u007f]/.test(value);
}

function isSuiteletIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function isSavedSearchIdentifier(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[1-9]\d{0,19}|customsearch_[A-Za-z0-9_]{1,115})$/i.test(value);
}

function isNetSuiteInternalId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

function isOptionalNetSuiteInternalId(value: unknown): boolean {
  return value === undefined || isNetSuiteInternalId(value);
}

function isOptionalString(value: unknown, maxLength = 1_000_000): boolean {
  return value === undefined || isString(value, maxLength);
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

function isIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum;
}

function isOptionalIntegerInRange(value: unknown, minimum: number, maximum: number): boolean {
  return value === undefined || isIntegerInRange(value, minimum, maximum);
}

function isStringArray(value: unknown, maximumItems: number, maximumItemLength = 1_000_000): value is string[] {
  return Array.isArray(value)
    && value.length <= maximumItems
    && value.every((item) => isString(item, maximumItemLength));
}

function isIdentifierArray(value: unknown, maximumItems: number): value is string[] {
  return Array.isArray(value)
    && value.length <= maximumItems
    && value.every((item) => isIdentifier(item, 128));
}

function byteLengthWithin(value: unknown, limit: number): boolean {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength <= limit;
  } catch {
    return false;
  }
}

function isEmptyPayload(value: UnknownRecord): boolean {
  return Object.keys(value).length === 0;
}

function parseTransactionJourneyPayload(value: UnknownRecord): { id: string; origin: string; recordType: string } | undefined {
  if (
    !hasOnlyKeys(value, ['recordId', 'recordType', 'url'], ['documentTimeOrigin']) ||
    (value.documentTimeOrigin !== undefined && (!isJourneyNextRecordType(String(value.recordType)) || typeof value.documentTimeOrigin !== 'number'
      || !Number.isFinite(value.documentTimeOrigin) || value.documentTimeOrigin <= 0)) ||
    !isNetSuiteInternalId(value.recordId) ||
    !isIdentifier(value.recordType, 128) ||
    !isNonEmptyString(value.url, 4_096)
  ) return undefined;
  try {
    const url = new URL(value.url);
    const file = url.pathname.split('/').pop()?.replace(/\.nl$/i, '').toLowerCase() ?? '';
    const urlRecordType = TRANSACTION_JOURNEY_FILE_TYPES[file];
    if (
      url.protocol !== 'https:' ||
      !/(^|\.)netsuite(?:-staging)?\.com$/i.test(url.hostname) ||
      url.username ||
      url.password ||
      url.port ||
      !urlRecordType ||
      (value.documentTimeOrigin !== undefined && (!/^\/app\/accounting\/transactions\/[a-z]+\.nl$/.test(url.pathname) || url.searchParams.getAll('id').length !== 1)) ||
      urlRecordType !== value.recordType ||
      url.searchParams.get('id') !== value.recordId ||
      Array.from(url.searchParams.keys()).some((key) => key !== 'id') ||
      url.hash
    ) return undefined;
    return { id: value.recordId, origin: url.origin, recordType: value.recordType };
  } catch {
    return undefined;
  }
}

function isSnapshotLimitPayload(value: UnknownRecord, allowFieldIds: boolean): boolean {
  if (!hasOnlyKeys(
    value,
    [],
    allowFieldIds
      ? ['fieldIds', 'fieldLimit', 'sublistFieldLimit', 'sublistLineLimit']
      : ['fieldLimit', 'sublistFieldLimit', 'sublistLineLimit'],
  )) {
    return false;
  }
  return (
    (value.fieldIds === undefined || (allowFieldIds && isIdentifierArray(value.fieldIds, 250))) &&
    isOptionalIntegerInRange(value.fieldLimit, 0, 500) &&
    isOptionalIntegerInRange(value.sublistFieldLimit, 0, 100) &&
    isOptionalIntegerInRange(value.sublistLineLimit, 0, 500)
  );
}

export function isPageReadCommand(value: unknown): value is PageReadCommand {
  return typeof value === 'string' && (PAGE_READ_COMMANDS as readonly string[]).includes(value);
}

export function validatePageReadPayload(
  command: PageReadCommand,
  value: unknown,
): value is Record<string, unknown> {
  if (!isRecord(value) || !byteLengthWithin(value, PAGE_READ_MAX_PAYLOAD_BYTES)) return false;

  switch (command) {
    case 'stockInventoryContext':
    case 'stockInventoryRead':
      return isInventoryPayload(command, value);
    case 'recordActionIdentity':
      return hasOnlyKeys(value, ['contentUrl']) && isNonEmptyString(value.contentUrl, 32768);
    case 'nativePopupEvidence':
      return isNativePopupEvidencePayload(value);
    case 'listFsmConfigurations':
      return isFsmConfigurationListOptions(value);
    case 'readFsmConfiguration':
      return isFsmConfigurationReadOptions(value);
    case 'advancedPdfEditorSnapshot':
      return hasOnlyKeys(value, ['templateId']) && isAdvancedPdfTemplateId(value.templateId);
    case 'currentRecordSnapshot':
      return isSnapshotLimitPayload(value, true);
    case 'recordObjectSnapshot':
      return isSnapshotLimitPayload(value, false);
    case 'savedSearchDefinition':
      return hasOnlyKeys(value, ['id'], ['searchType']) &&
        isSavedSearchIdentifier(value.id) &&
        (value.searchType === undefined || isSuiteletIdentifier(value.searchType));
    case 'suiteql':
      return (
        hasOnlyKeys(value, ['query'], ['pageSize']) &&
        isNonEmptyString(value.query, 1_000_000) &&
        isOptionalIntegerInRange(value.pageSize, 1, 1_000)
      );
    case 'transactionJourneySearch':
      return Boolean(parseTransactionJourneyPayload(value));
    case 'fieldHelpAuditHistory':
      return (
        hasOnlyKeys(value, [], ['recordId', 'fieldId']) &&
        (value.recordId === undefined || isIdentifier(value.recordId, 256)) &&
        (value.fieldId === undefined || isIdentifier(value.fieldId, 256))
      );
    case 'fieldHelpSnapshot':
      return (
        hasOnlyKeys(value, ['fieldId'], ['lineIndex', 'sublistId', 'recordType', 'recordId']) &&
        isIdentifier(value.fieldId, 256) &&
        (value.sublistId === undefined || isIdentifier(value.sublistId, 256)) &&
        (value.lineIndex === undefined || isIntegerInRange(value.lineIndex, 0, 10_000_000)) &&
        (value.recordType === undefined || isIdentifier(value.recordType, 256)) &&
        (value.recordId === undefined || isIdentifier(value.recordId, 256))
      );
    case 'getLineIds':
      return hasOnlyKeys(value, ['sublists']) && isIdentifierArray(value.sublists, 100);
    case 'refreshSublistMachine':
      return hasOnlyKeys(value, ['machine']) && isIdentifier(value.machine, 128);
    case 'resolveSuiteletContext':
      return (
        hasOnlyKeys(value, ['scriptId'], ['deployId']) &&
        isSuiteletIdentifier(value.scriptId) &&
        (value.deployId === undefined || isSuiteletIdentifier(value.deployId))
      );
    case 'exposeConsoleModules':
    case 'recordScriptWorkflowSummary':
    case 'resetFormSubmitState':
      return isEmptyPayload(value);
    default:
      return false;
  }
}

function validateFieldSnapshot(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['id', 'text', 'value']) &&
    isIdentifier(value.id, 256) &&
    isString(value.text) &&
    isString(value.value)
  );
}

function validateSublistCell(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['text', 'value']) &&
    isString(value.text) &&
    isString(value.value)
  );
}

function validateSublistRow(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['line', 'values']) ||
    !isIntegerInRange(value.line, 0, 10_000_000) ||
    !isRecord(value.values) ||
    Object.keys(value.values).length > 100
  ) {
    return false;
  }
  return Object.entries(value.values).every(
    ([fieldId, cell]) => isIdentifier(fieldId, 256) && validateSublistCell(cell),
  );
}

function validateSublistSnapshot(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(
      value,
      ['fields', 'id', 'lineCount', 'rows', 'truncated'],
      ['fieldLimit', 'lineLimit', 'source', 'warnings'],
    ) ||
    !isIdentifier(value.id, 256) ||
    !isIntegerInRange(value.lineCount, 0, 10_000_000) ||
    !isIdentifierArray(value.fields, 100) ||
    !Array.isArray(value.rows) ||
    value.rows.length > 500 ||
    !value.rows.every(validateSublistRow) ||
    typeof value.truncated !== 'boolean' ||
    !isOptionalIntegerInRange(value.fieldLimit, 0, 100) ||
    !isOptionalIntegerInRange(value.lineLimit, 0, 500) ||
    !isOptionalString(value.source, 64) ||
    (value.warnings !== undefined && !isStringArray(value.warnings, 100, 4_096))
  ) {
    return false;
  }
  return true;
}

function validateCurrentRecordSnapshot(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['fields', 'sublists'], ['id', 'type']) &&
    isOptionalString(value.id, 256) &&
    isOptionalString(value.type, 256) &&
    Array.isArray(value.fields) &&
    value.fields.length <= 500 &&
    value.fields.every(validateFieldSnapshot) &&
    Array.isArray(value.sublists) &&
    value.sublists.length <= 200 &&
    value.sublists.every(validateSublistSnapshot)
  );
}

function validateRecordObjectSnapshot(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, ['fields', 'metadata', 'sublists', 'warnings'], ['id', 'type']) ||
    !validateCurrentRecordSnapshot({
      fields: value.fields,
      id: value.id,
      sublists: value.sublists,
      type: value.type,
    }) ||
    !isRecord(value.metadata) ||
    !hasOnlyKeys(value.metadata, ['source', 'suiteScript1Enriched', 'usedEditMode'], ['url']) ||
    value.metadata.source !== 'xml' ||
    typeof value.metadata.suiteScript1Enriched !== 'boolean' ||
    typeof value.metadata.usedEditMode !== 'boolean' ||
    !isOptionalString(value.metadata.url, 4_096) ||
    !isStringArray(value.warnings, 100, 4_096)
  ) {
    return false;
  }
  return true;
}

function validateJsonValue(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) {
    return value.length <= 2_000 && value.every((item) => validateJsonValue(item, depth + 1));
  }
  if (!isRecord(value) || Object.keys(value).length > 1_000) return false;
  return Object.entries(value).every(
    ([key, item]) => isIdentifier(key, 512) && validateJsonValue(item, depth + 1),
  );
}

function validateSuiteQlResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['columns', 'rows']) &&
    isStringArray(value.columns, 1_000, 512) &&
    Array.isArray(value.rows) &&
    value.rows.length <= 1_000 &&
    value.rows.every((row) => isRecord(row) && validateJsonValue(row))
  );
}

function validateSavedSearchDefinition(value: unknown, payload?: Record<string, unknown>): boolean {
  if (!isRecord(value) || !hasOnlyKeys(value, ['columns', 'filterExpression', 'id', 'searchType', 'settings'])) return false;
  if (
    !isSavedSearchIdentifier(value.id) ||
    (payload?.id !== undefined && value.id !== payload.id) ||
    !isSuiteletIdentifier(value.searchType)
  ) return false;
  if (!Array.isArray(value.filterExpression) || value.filterExpression.length > 2_000) return false;
  if (!Array.isArray(value.columns) || value.columns.length > 500 || !Array.isArray(value.settings) || value.settings.length > 100) return false;
  const savedSearchColumnKeys = new Set(['name', 'join', 'formula', 'function', 'label', 'summary', 'sort', 'whenOrderedBy', 'whenOrderedByJoin', 'whenOrderedByAlias']);
  const validRecord = (item: unknown, maxKeys: number): item is Record<string, unknown> =>
    isRecord(item) && Object.keys(item).length <= maxKeys && Object.entries(item).every(([key, entry]) => isIdentifier(key, 128) && isString(entry, 20_000));
  const validSetting = (item: unknown): item is { name: string; value: string } =>
    isRecord(item) && hasOnlyKeys(item, ['name', 'value']) && isSuiteletIdentifier(item.name) && isString(item.value, 20_000);
  return value.columns.every((column) => validRecord(column, 10) && isNonEmptyString(column.name, 20_000) && Object.keys(column).every((key) => savedSearchColumnKeys.has(key))) &&
    value.settings.every(validSetting) &&
    validateJsonValue(value.filterExpression);
}

const TRANSACTION_RELATIONSHIPS = new Set([
  'applied-to-current',
  'created-from',
  'created-from-current',
  'created-from-source',
  'line-link-next',
  'line-link-previous',
  'payment-applied-invoice',
  'payment-chain-source',
  'journey-edge',
  'current',
]);

function validateTransactionRecord(
  value: unknown,
  payload: UnknownRecord | undefined,
  current: boolean,
): boolean {
  const target = payload ? parseTransactionJourneyPayload(payload) : undefined;
  return (
    isRecord(value) &&
    hasOnlyKeys(
      value,
      ['relationship'],
      ['amount', 'date', 'parentSalesOrderId', 'recordId', 'recordType', 'source', 'statusText', 'text', 'title', 'tranId', 'url', 'viaRecordId', 'viaRecordType'],
    ) &&
    TRANSACTION_RELATIONSHIPS.has(String(value.relationship)) &&
    (value.relationship !== 'payment-applied-invoice' || (target?.recordType === 'customerpayment' && value.recordType === 'invoice' &&
      (value.source === 'N/query' || value.source === 'N/search'))) &&
    (value.relationship === 'payment-chain-source' ? (
      target?.recordType === 'customerpayment' && value.source === 'N/query' && isNetSuiteInternalId(value.viaRecordId) && value.viaRecordId !== value.recordId &&
      ((value.viaRecordType === 'invoice' && value.recordType === 'salesorder') ||
        (value.viaRecordType === 'salesorder' && (value.recordType === 'estimate' || value.recordType === 'opportunity')) ||
        (value.viaRecordType === 'estimate' && value.recordType === 'opportunity'))
    ) : value.relationship === 'journey-edge' ? (
      value.source === 'N/query' && isNetSuiteInternalId(value.viaRecordId) && value.viaRecordId !== value.recordId &&
      value.recordId !== target?.id && typeof value.viaRecordType === 'string' &&
      (value.recordType !== 'itemfulfillment' || value.parentSalesOrderId === value.viaRecordId)
    ) : value.viaRecordId === undefined && value.viaRecordType === undefined) &&
    (value.parentSalesOrderId === undefined || (
      !current &&
      value.recordType === 'itemfulfillment' &&
      isNetSuiteInternalId(value.parentSalesOrderId) &&
      (value.relationship === 'created-from-source' || (value.relationship === 'journey-edge' && value.viaRecordType === 'salesorder' && value.parentSalesOrderId === value.viaRecordId) || (
        (value.relationship === 'created-from-current' || value.relationship === 'line-link-next') &&
        target?.recordType === 'salesorder' && target.id === value.parentSalesOrderId
      ))
    )) &&
    (current ? value.relationship === 'current' : value.relationship !== 'current') &&
    isOptionalString(value.amount, 256) &&
    isOptionalString(value.date, 256) &&
    isNetSuiteInternalId(value.recordId) &&
    isIdentifier(value.recordType, 128) &&
    (!current || Boolean(target && value.recordId === target.id && value.recordType === target.recordType)) &&
    (value.source === undefined || value.source === 'N/query' || value.source === 'N/search') &&
    isOptionalString(value.statusText, 2_000) &&
    isOptionalString(value.text, 2_000) &&
    isOptionalString(value.title, 256) &&
    isOptionalString(value.tranId, 256) &&
    isNonEmptyString(value.url, 4_096) &&
    (() => {
      try {
        const url = new URL(value.url);
        const file = url.pathname.split('/').pop()?.replace(/\.nl$/i, '').toLowerCase() ?? '';
        return Boolean(
          target &&
          url.origin === target.origin &&
          TRANSACTION_JOURNEY_FILE_TYPES[file] === value.recordType &&
          url.searchParams.get('id') === value.recordId &&
          Array.from(url.searchParams.keys()).every((key) => key === 'id') &&
          !url.hash,
        );
      } catch {
        return false;
      }
    })()
  );
}

function hasJourneyRelationshipEvidence(records: UnknownRecord[], current: UnknownRecord): boolean {
  const root = current.recordType;
  const payment = root === 'customerpayment';
  const keys = new Set(records.map(r => [r.relationship, r.recordType, r.recordId].join(':')));
  if (!records.every(r => {
    if (r.relationship === 'payment-chain-source') {
      const viaRelationship = r.viaRecordType === 'invoice' ? 'payment-applied-invoice' : 'payment-chain-source';
      return keys.has([viaRelationship, r.viaRecordType, r.viaRecordId].join(':'));
    }
    if (r.relationship !== 'created-from-source') return true;
    if (r.parentSalesOrderId === undefined) return !payment || r.recordType !== 'itemfulfillment';
    return keys.has([payment ? 'payment-chain-source' : 'created-from', 'salesorder', r.parentSalesOrderId].join(':'));
  })) return false;
  const edges = records.filter(r => r.relationship === 'journey-edge');
  if (!edges.length) return true;
  const accepted = new Set<UnknownRecord>();
  const reached = new Set([`${root}:${current.recordId}`]);
  if (payment) for (const r of records) {
    if (r.relationship === 'payment-applied-invoice') reached.add(`invoice:${r.recordId}`);
  }
  // Admit parents before descendants. A downstream payment, quote or return cannot become a new root.
  function step(via: string, next: string) {
    for (const r of edges) {
      if (r.viaRecordType !== via || r.recordType !== next || !reached.has(`${via}:${r.viaRecordId}`)) continue;
      accepted.add(r);
      reached.add(`${next}:${r.recordId}`);
    }
  }
  const sales = root === 'opportunity' || root === 'estimate' || root === 'salesorder' || root === 'itemfulfillment';
  const returns = root === 'creditmemo' || root === 'itemreceipt' || root === 'returnauthorization';
  if (!payment) {
    step('creditmemo', 'returnauthorization'); step('itemreceipt', 'returnauthorization'); step('creditmemo', 'invoice');
    step('returnauthorization', 'invoice'); step('returnauthorization', 'salesorder');
    step('invoice', 'salesorder'); step('itemfulfillment', 'salesorder');
    step('salesorder', 'estimate'); step('salesorder', 'opportunity'); step('estimate', 'opportunity');
    if (root === 'opportunity') { step('opportunity', 'estimate'); step('opportunity', 'salesorder'); }
    if (root === 'opportunity' || root === 'estimate') step('estimate', 'salesorder');
    if (sales) { step('salesorder', 'invoice'); step('salesorder', 'returnauthorization'); }
    step('salesorder', 'itemfulfillment'); step('invoice', 'customerpayment');
  }
  if (!returns) { step('invoice', 'returnauthorization'); step('invoice', 'creditmemo'); }
  step('returnauthorization', 'itemreceipt'); step('returnauthorization', 'creditmemo');
  return accepted.size === edges.length;
}

function validateTransactionJourneyResult(value: unknown, payload?: UnknownRecord): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['current', 'relatedTransactions', 'warnings']) &&
    validateTransactionRecord(value.current, payload, true) &&
    Array.isArray(value.relatedTransactions) &&
    value.relatedTransactions.length <= 200 &&
    value.relatedTransactions.every((record) => validateTransactionRecord(record, payload, false)) &&
    hasJourneyRelationshipEvidence(value.relatedTransactions, value.current as UnknownRecord) &&
    isStringArray(value.warnings, 20, 2_000)
  );
}

function validateFieldHelpResult(value: unknown, payload?: Record<string, unknown>): boolean {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(
      value,
      ['fieldId', 'options', 'text', 'value'],
      [
        'canSetDisabled',
        'canSetMandatory',
        'canSetValue',
        'disabled',
        'lineIndex',
        'recordId',
        'recordType',
        'required',
        'sublistId',
        'clientScripts',
      ],
    ) ||
    !isOptionalBoolean(value.canSetDisabled) ||
    !isOptionalBoolean(value.canSetMandatory) ||
    !isOptionalBoolean(value.canSetValue) ||
    !isOptionalBoolean(value.disabled) ||
    !isOptionalBoolean(value.required) ||
    !isIdentifier(value.fieldId, 256) ||
    (payload?.fieldId !== undefined && value.fieldId !== payload.fieldId) ||
    !isOptionalString(value.recordId, 256) ||
    !isOptionalString(value.recordType, 256) ||
    !isOptionalString(value.sublistId, 256) ||
    (value.lineIndex !== undefined && !isIntegerInRange(value.lineIndex, 0, 10_000_000)) ||
    (value.clientScripts !== undefined && (
      !Array.isArray(value.clientScripts) ||
      value.clientScripts.length > 100 ||
      !value.clientScripts.every((cs) =>
        isRecord(cs) &&
        isString(cs.id, 256) &&
        isString(cs.name, 256) &&
        isOptionalString(cs.status, 256) &&
        isOptionalString(cs.version, 64) &&
        (cs.events === undefined || isStringArray(cs.events, 50, 128))
      )
    )) ||
    !isString(value.text, 100_000) ||
    !isString(value.value, 100_000) ||
    !Array.isArray(value.options) ||
    value.options.length > 500
  ) {
    return false;
  }
  return value.options.every(
    (option) =>
      isRecord(option) &&
      hasOnlyKeys(option, ['text', 'value']) &&
      isString(option.text, 2_000) &&
      isString(option.value, 2_000),
  );
}

function validateFieldHelpAuditHistory(value: unknown): boolean {
  if (!Array.isArray(value) || value.length > 200) return false;
  return value.every(
    (row) =>
      isRecord(row) &&
      isString(row.date, 256) &&
      isString(row.name, 256) &&
      isString(row.role, 256) &&
      isString(row.fieldname, 256) &&
      isString(row.oldvalue, 4_000) &&
      isString(row.newvalue, 4_000),
  );
}

function validateLineIdsResult(value: unknown): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length <= 100 &&
    Object.entries(value).every(
      ([sublistId, lineIds]) =>
        isIdentifier(sublistId, 128) && isStringArray(lineIds, 10_000, 256),
    )
  );
}

function validateWorkflow(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['id', 'name'], ['currentState', 'releaseStatus', 'url']) &&
    isNetSuiteInternalId(value.id) &&
    isString(value.name, 2_000) &&
    isOptionalString(value.currentState, 2_000) &&
    isOptionalString(value.releaseStatus, 1_000) &&
    isOptionalRecordScriptLink(value.url, 'workflow')
  );
}

function isOptionalRecordScriptLink(value: unknown, kind: 'script' | 'workflow'): boolean {
  if (value === undefined) return true;
  if (!isString(value, 4_096) || !value) return false;
  try {
    const parsed = new URL(value);
    const allowedPath = kind === 'workflow'
      ? /^\/app\/common\/workflow\/setup\//i
      : /^\/app\/common\/scripting\/script(?:record)?\.nl$/i;
    return parsed.protocol === 'https:' &&
      /(^|\.)netsuite(?:-staging)?\.com$/i.test(parsed.hostname) &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      allowedPath.test(parsed.pathname) &&
      isNetSuiteInternalId(parsed.searchParams.get('id')) &&
      Array.from(parsed.searchParams.keys()).every((key) => key === 'id' || key === 'e') &&
      (parsed.searchParams.get('e') === null || /^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) &&
      !parsed.hash;
  } catch {
    return false;
  }
}

function validateScriptDeployment(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(
      value,
      ['name'],
      [
        'deployed',
        'executionContexts',
        'id',
        'localizationContexts',
        'scriptFile',
        'scriptFileId',
        'scriptId',
        'status',
        'type',
        'url',
      ],
    ) &&
    isString(value.name, 2_000) &&
    isOptionalString(value.deployed, 256) &&
    isOptionalString(value.executionContexts, 2_000) &&
    isOptionalNetSuiteInternalId(value.id) &&
    isOptionalString(value.localizationContexts, 2_000) &&
    isOptionalString(value.scriptFile, 2_000) &&
    isOptionalNetSuiteInternalId(value.scriptFileId) &&
    isOptionalNetSuiteInternalId(value.scriptId) &&
    isOptionalString(value.status, 1_000) &&
    isOptionalString(value.type, 1_000) &&
    isOptionalRecordScriptLink(value.url, 'script')
  );
}

function isOptionalScriptFileAccess(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isRecord(value) || !hasOnlyKeys(value, ['editable', 'id', 'viewable'], ['contentUrl', 'downloadable', 'downloadUrl', 'editUrl', 'locked', 'name', 'url', 'warning'])) return false;
  if (!isNetSuiteInternalId(value.id) || typeof value.viewable !== 'boolean' || typeof value.editable !== 'boolean') return false;
  if (value.downloadable !== undefined && typeof value.downloadable !== 'boolean') return false;
  if (value.locked !== undefined && typeof value.locked !== 'boolean') return false;
  if (!isOptionalString(value.name, 2_000) || !isOptionalString(value.warning, 1_000)) return false;
  const validUrl = (candidate: unknown, edit: boolean): boolean => {
    if (candidate === undefined) return true;
    if (!isString(candidate, 4_096) || !candidate) return false;
    try {
      const parsed = new URL(candidate);
      const allowedPath = edit
        ? /^\/app\/common\/(?:media|record)\/(?:edittextmediaitem|mediaitem)\.nl$/i
        : /^\/app\/common\/media\/mediaitem\.nl$/i;
      return parsed.protocol === 'https:' &&
        /(^|\.)netsuite(?:-staging)?\.com$/i.test(parsed.hostname) &&
        !parsed.username && !parsed.password && !parsed.port &&
        allowedPath.test(parsed.pathname) && parsed.searchParams.get('id') === value.id &&
        Array.from(parsed.searchParams.keys()).every((key) => key === 'id' || (edit && ['e', 'l', 'target', 'syntaxHighlighting'].includes(key))) &&
        (parsed.searchParams.get('e') === null || /^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) &&
        (parsed.searchParams.get('l') === null || /^(?:t|true|1)$/i.test(parsed.searchParams.get('l') ?? '')) &&
        (parsed.searchParams.get('target') === null || parsed.searchParams.get('target') === 'filesize') &&
        (parsed.searchParams.get('syntaxHighlighting') === null || /^(?:t|true|1)$/i.test(parsed.searchParams.get('syntaxHighlighting') ?? '')) &&
        !parsed.hash;
    } catch {
      return false;
    }
  };
  const validMediaUrl = (candidate: unknown, download: boolean): boolean => {
    if (candidate === undefined) return true;
    if (!isString(candidate, 4_096) || !candidate) return false;
    try {
      const parsed = new URL(candidate);
      const allowedKeys = new Set(['id', 'c', 'h', 'mv', '_xt', 'fcts', '_xd']);
      return parsed.protocol === 'https:' && /(^|\.)netsuite(?:-staging)?\.com$/i.test(parsed.hostname) &&
        !parsed.username && !parsed.password && !parsed.port && !parsed.hash && parsed.pathname === '/core/media/media.nl' &&
        parsed.searchParams.get('id') === value.id && Array.from(parsed.searchParams.keys()).every((key) => allowedKeys.has(key)) &&
        /^[A-Za-z0-9_-]{1,64}$/.test(parsed.searchParams.get('c') ?? '') &&
        /^[A-Za-z0-9_-]{16,256}$/.test(parsed.searchParams.get('h') ?? '') &&
        (!parsed.searchParams.has('mv') || /^[A-Za-z0-9_-]{1,128}$/.test(parsed.searchParams.get('mv') ?? '')) &&
        (!parsed.searchParams.has('_xt') || /^\.[A-Za-z0-9]{1,16}$/.test(parsed.searchParams.get('_xt') ?? '')) &&
        (!parsed.searchParams.has('fcts') || /^\d{1,20}$/.test(parsed.searchParams.get('fcts') ?? '')) &&
        (download ? parsed.searchParams.get('_xd') === 'T' : !parsed.searchParams.has('_xd'));
    } catch { return false; }
  };
  return validUrl(value.url, false) && validUrl(value.editUrl, true) &&
    validMediaUrl(value.contentUrl, false) && validMediaUrl(value.downloadUrl, true) &&
    (value.viewable ? value.contentUrl !== undefined : value.contentUrl === undefined) &&
    (value.downloadable === true ? value.downloadUrl !== undefined : value.downloadUrl === undefined);
}

function validateRecordScriptWorkflowCapture(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, [
      'deploymentLimit',
      'deploymentsCaptured',
      'deploymentsTruncated',
      'truncated',
      'workflowLimit',
      'workflowsCaptured',
      'workflowsTruncated',
    ]) &&
    value.deploymentLimit === 200 &&
    isIntegerInRange(value.deploymentsCaptured, 0, 200) &&
    typeof value.deploymentsTruncated === 'boolean' &&
    typeof value.truncated === 'boolean' &&
    value.workflowLimit === 100 &&
    isIntegerInRange(value.workflowsCaptured, 0, 100) &&
    typeof value.workflowsTruncated === 'boolean' &&
    value.truncated === (value.deploymentsTruncated || value.workflowsTruncated)
  );
}

function validateRecordScriptWorkflowRow(row: unknown): boolean {
  return isRecord(row) &&
      hasOnlyKeys(row, ['kind', 'name', 'sequence'], ['deployed', 'deploymentId', 'details', 'executionContexts', 'functions', 'id', 'localizationContexts', 'locked', 'owner', 'releaseStatus', 'scriptFile', 'status', 'url']) &&
      (row.kind === 'script' || row.kind === 'form' || row.kind === 'workflow') && isString(row.name, 2_000) && isIntegerInRange(row.sequence, 1, 100) &&
      (row.deployed === undefined || typeof row.deployed === 'boolean') && (row.locked === undefined || typeof row.locked === 'boolean') && (row.executionContexts === undefined || isStringArray(row.executionContexts, 50, 2_000)) && (row.functions === undefined || isStringArray(row.functions, 20, 2_000)) && (row.localizationContexts === undefined || isStringArray(row.localizationContexts, 300, 2_000)) &&
      isOptionalString(row.deploymentId, 64) && isOptionalString(row.id, 64) && isOptionalString(row.owner, 2_000) && isOptionalString(row.releaseStatus, 1_000) && isOptionalString(row.status, 2_000) &&
      isOptionalScriptFileAccess(row.scriptFile) &&
      (row.details === undefined || (isRecord(row.details) && Object.keys(row.details).length <= 20 && Object.values(row.details).every((detail) => isString(detail, 2_000)))) &&
      (row.url === undefined || (isString(row.url, 4_096) && /^https:\/\/[^/?#]+\.netsuite(?:-staging)?\.com\/app\//i.test(row.url) && !/[#]/.test(row.url)));
}

/** Schema locations only: never include account data, URLs, or row values. */
export function getRecordScriptWorkflowValidationDiagnostic(value: unknown): string {
  if (!isRecord(value)) return 'summary';
  if (Array.isArray(value.groups)) {
    for (let groupIndex = 0; groupIndex < Math.min(value.groups.length, 6); groupIndex++) {
      const group = value.groups[groupIndex];
      if (!isRecord(group) || !Array.isArray(group.rows)) return `groups[${groupIndex}]`;
      if (group.rows.length > 100) return `groups[${groupIndex}].rows.limit`;
      for (let rowIndex = 0; rowIndex < group.rows.length; rowIndex++) {
        const row = group.rows[rowIndex];
        if (validateRecordScriptWorkflowRow(row)) continue;
        const path = `groups[${groupIndex}].rows[${rowIndex}]`;
        if (!isRecord(row)) return path;
        for (const key of ['details', 'scriptFile', 'url', 'functions', 'executionContexts', 'localizationContexts', 'status', 'releaseStatus']) {
          const candidate = { ...row };
          delete candidate[key];
          if (validateRecordScriptWorkflowRow(candidate)) return `${path}.${key}`;
        }
        return path;
      }
    }
  }
  if (!validateRecordScriptWorkflowCapture(value.capture)) return 'capture';
  if (Array.isArray(value.scriptDeployments) && !value.scriptDeployments.every(validateScriptDeployment)) return 'scriptDeployments';
  if (Array.isArray(value.workflows) && !value.workflows.every(validateWorkflow)) return 'workflows';
  return 'summary.metadata';
}

function validateRecordScriptWorkflowSummary(value: unknown): boolean {
  if (isRecord(value) && value.schemaVersion === 2) {
    if (!hasOnlyKeys(value, ['capture', 'groups', 'nativeUrls', 'record', 'schemaVersion', 'scriptDeployments', 'workflows'], ['recordId', 'recordType', 'scriptError', 'workflowError'])) return false;
    const record = value.record;
    const nativeUrls = value.nativeUrls;
    const groups = value.groups;

    return isRecord(record) && hasOnlyKeys(record, ['mode', 'type'], ['id']) &&
      (record.mode === 'view' || record.mode === 'edit' || record.mode === 'create' || record.mode === 'copy') && isIdentifier(record.type, 256) && isOptionalNetSuiteInternalId(record.id) &&
      isRecord(nativeUrls) && hasOnlyKeys(nativeUrls, [], ['editor', 'view', 'edit']) && Object.values(nativeUrls).every((url) => url === undefined || (isString(url, 4_096) && /^https:\/\/[^?#]+(?:\?[^#]*)?$/i.test(url))) &&
      Array.isArray(groups) && groups.length === 6 && groups.every((group) => isRecord(group) && hasOnlyKeys(group, ['id', 'label', 'rows', 'source', 'truncated', 'warnings']) &&
        ['userEventScripts', 'clientScripts', 'customForms', 'workflows', 'serverScriptsLocalized', 'clientScriptsLocalized'].includes(String(group.id)) && isString(group.label, 256) &&
        ['native', 'search-fallback', 'unavailable'].includes(String(group.source)) && typeof group.truncated === 'boolean' && isStringArray(group.warnings, 10, 2_000) && Array.isArray(group.rows) && group.rows.length <= 100 && group.rows.every(validateRecordScriptWorkflowRow)) &&
      validateRecordScriptWorkflowCapture(value.capture) &&
      isOptionalNetSuiteInternalId(value.recordId) && (value.recordType === undefined || isIdentifier(value.recordType, 256)) &&
      isOptionalString(value.scriptError, 2_000) && isOptionalString(value.workflowError, 2_000) &&
      Array.isArray(value.workflows) && value.workflows.length === (value.capture as UnknownRecord).workflowsCaptured && value.workflows.every(validateWorkflow) &&
      Array.isArray(value.scriptDeployments) && value.scriptDeployments.length === (value.capture as UnknownRecord).deploymentsCaptured && value.scriptDeployments.every(validateScriptDeployment);
  }
  return (
    isRecord(value) &&
    hasOnlyKeys(
      value,
      ['capture', 'scriptDeployments', 'workflows'],
      ['recordId', 'recordType', 'scriptError', 'workflowError'],
    ) &&
    validateRecordScriptWorkflowCapture(value.capture) &&
    isOptionalNetSuiteInternalId(value.recordId) &&
    (value.recordType === undefined || isIdentifier(value.recordType, 256)) &&
    isOptionalString(value.scriptError, 2_000) &&
    isOptionalString(value.workflowError, 2_000) &&
    Array.isArray(value.workflows) &&
    value.workflows.length <= 100 &&
    value.workflows.length === (value.capture as UnknownRecord).workflowsCaptured &&
    value.workflows.every(validateWorkflow) &&
    Array.isArray(value.scriptDeployments) &&
    value.scriptDeployments.length <= 200 &&
    value.scriptDeployments.length === (value.capture as UnknownRecord).deploymentsCaptured &&
    value.scriptDeployments.every(validateScriptDeployment)
  );
}

function validateSuiteletContextResolution(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, [], ['deploymentInternalId', 'scriptInternalId']) &&
    isOptionalNetSuiteInternalId(value.deploymentInternalId) &&
    isOptionalNetSuiteInternalId(value.scriptInternalId)
  );
}

export function validatePageReadData(
  command: PageReadCommand,
  value: unknown,
  payload?: Record<string, unknown>,
): boolean {
  if (!byteLengthWithin(value, PAGE_READ_MAX_RESULT_BYTES)) return false;

  switch (command) {
    case 'stockInventoryContext':
    case 'stockInventoryRead':
      return isInventoryResult(command, value, payload);
    case 'recordActionIdentity':
      return isRecordActionIdentity(value) && (!payload || value.contentUrl === payload.contentUrl);
    case 'nativePopupEvidence':
      return isNativePopupEvidenceResult(value, isNativePopupEvidencePayload(payload) ? payload : undefined);
    case 'listFsmConfigurations':
      return isFsmConfigurationListResult(value, isFsmConfigurationListOptions(payload) ? payload : undefined);
    case 'readFsmConfiguration':
      return isFsmConfigurationReadResult(value, isFsmConfigurationReadOptions(payload) ? payload : undefined);
    case 'advancedPdfEditorSnapshot':
      return isAdvancedPdfEditorSnapshotResult(
        value,
        typeof payload?.templateId === 'string' ? payload.templateId : undefined,
      );
    case 'currentRecordSnapshot':
      return validateCurrentRecordSnapshot(value);
    case 'recordObjectSnapshot':
      return validateRecordObjectSnapshot(value);
    case 'suiteql':
      return validateSuiteQlResult(value);
    case 'savedSearchDefinition':
      return validateSavedSearchDefinition(value, payload);
    case 'transactionJourneySearch':
      return validateTransactionJourneyResult(value, payload);
    case 'fieldHelpAuditHistory':
      return validateFieldHelpAuditHistory(value);
    case 'fieldHelpSnapshot':
      return validateFieldHelpResult(value, payload);
    case 'getLineIds':
      return validateLineIdsResult(value);
    case 'recordScriptWorkflowSummary':
      return validateRecordScriptWorkflowSummary(value);
    case 'resolveSuiteletContext':
      return validateSuiteletContextResolution(value);
    case 'exposeConsoleModules':
    case 'refreshSublistMachine':
    case 'resetFormSubmitState':
      return typeof value === 'boolean';
    default:
      return false;
  }
}

export function validatePageReadBridgeResult(
  command: PageReadCommand,
  value: unknown,
  payload?: Record<string, unknown>,
): value is PageReadBridgeResult {
  if (!isRecord(value)) return false;
  if (value.ok === true) {
    return hasOnlyKeys(value, ['data', 'ok']) && validatePageReadData(command, value.data, payload);
  }
  return (
    value.ok === false &&
    hasOnlyKeys(value, ['error', 'ok']) &&
    isNonEmptyString(value.error, 4_096)
  );
}

export function clampPageReadTimeout(value: unknown): number {
  if (!Number.isFinite(value)) return 10_000;
  return Math.min(
    PAGE_READ_MAX_TIMEOUT_MS,
    Math.max(PAGE_READ_MIN_TIMEOUT_MS, Math.trunc(Number(value))),
  );
}

export function isPageReadOperationRequest(value: unknown): value is PageReadOperationRequest {
  return (
    isRecord(value) &&
    hasOnlyKeys(
      value,
      ['command', 'correlationId', 'pageUrl', 'payload', 'source', 'timeoutMs', 'type'],
    ) &&
    value.type === PAGE_READ_OPERATION_REQUEST &&
    value.source === PAGE_READ_OPERATION_SOURCE &&
    isPageReadCommand(value.command) &&
    isNonEmptyString(value.correlationId, 128) &&
    isNonEmptyString(value.pageUrl, 4_096) &&
    Number.isFinite(value.timeoutMs) &&
    validatePageReadPayload(value.command, value.payload)
  );
}

export function isPageReadOperationResponse(
  value: unknown,
  payload?: Record<string, unknown>,
): value is PageReadOperationResponse {
  return (
    isRecord(value) &&
    hasOnlyKeys(
      value,
      ['command', 'correlationId', 'result', 'source'],
      ['fallback'],
    ) &&
    value.source === PAGE_READ_OPERATION_RESPONSE &&
    isPageReadCommand(value.command) &&
    isNonEmptyString(value.correlationId, 128) &&
    (value.fallback === undefined || value.fallback === 'firefox-main') &&
    validatePageReadBridgeResult(value.command, value.result, payload)
  );
}

export function isPageReadMainWorldResult(
  value: unknown,
  payload?: Record<string, unknown>,
): value is PageReadMainWorldResult {
  return (
    isRecord(value) &&
    hasOnlyKeys(value, ['command', 'correlationId', 'result', 'source']) &&
    value.source === PAGE_READ_MAIN_WORLD_SOURCE &&
    isPageReadCommand(value.command) &&
    isNonEmptyString(value.correlationId, 128) &&
    validatePageReadBridgeResult(value.command, value.result, payload)
  );
}
