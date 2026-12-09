import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText } from '../../core/ui-kit/content';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import {
  buildCanonicalBulkExecutionManifest,
  validateWriteOperation,
} from '../../core/messaging/page-write-operations';
import {
  runRecordWriteOperation,
  type BulkDeleteRow,
  type BulkRecordOperation,
  type BulkRecordOperationResult,
  type BulkRecordOperationRowResult,
  type BulkSubmitFieldsRow,
} from '../../core/page-bridge/page-write-runner';
import { sha256Hex, sha256Hex16 } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { getFeatureToggles, isFeatureEnabled } from '../../core/storage/feature-toggles';
import {
  beginHighRiskAction,
  completeHighRiskAction,
  getHighRiskAuditLog,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditStatusV2,
  type HighRiskAuditRecord,
} from '../../core/storage/write-power-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { createDisposableUatMarker } from '../../core/write/disposable-uat';
import { bulkAdminStudioManifest } from './module.manifest';

type BulkMode = 'submitFields' | 'delete';

const DEFAULT_SUBMIT_ROWS = '123,memo,Before memo,After memo';
const DEFAULT_DELETE_ROWS = '123,memo,NSP-UAT-20260523-bulk';
const MAX_VISIBLE_AUDIT_ROWS = 8;
const MAX_UNRESOLVED_EXECUTION_HASHES = 32;
const BULK_EXECUTION_FINGERPRINT_PATTERN = /^[a-f0-9]{16}$/;
const BULK_FIELD_IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,255}$/;
const DANGEROUS_BULK_FIELD_IDENTIFIERS = new Set(['__proto__', 'prototype', 'constructor']);

interface BulkExecutionLatchState {
  hashes: Set<string>;
  inFlightHashes: Set<string>;
  overflow: boolean;
}

const bulkExecutionLatchByDocument = new WeakMap<Document, BulkExecutionLatchState>();

function getBulkExecutionLatchState(ownerDocument: Document): BulkExecutionLatchState {
  const existing = bulkExecutionLatchByDocument.get(ownerDocument);
  if (existing) return existing;
  const created: BulkExecutionLatchState = {
    hashes: new Set<string>(),
    inFlightHashes: new Set<string>(),
    overflow: false,
  };
  bulkExecutionLatchByDocument.set(ownerDocument, created);
  return created;
}

/** @internal Test support for simulating a new page document in DOM environments. */
export function resetBulkExecutionLatchForDocument(ownerDocument: Document): void {
  bulkExecutionLatchByDocument.delete(ownerDocument);
}

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function splitBulkLine(line: string): string[] {
  if (line.includes('\t')) return line.split('\t').map(cleanText);
  if (line.includes('|')) return line.split('|').map(cleanText);
  return line.split(',').map(cleanText);
}

function isSafeBulkFieldIdentifier(value: string): boolean {
  return BULK_FIELD_IDENTIFIER_PATTERN.test(value)
    && !DANGEROUS_BULK_FIELD_IDENTIFIERS.has(value);
}

export function hashBulkExecutionManifest(executionManifest: string): string {
  return sha256Hex16(executionManifest);
}

export function parseBulkSubmitFieldsRows(text: string): BulkSubmitFieldsRow[] {
  const grouped = new Map<string, BulkSubmitFieldsRow>();
  for (const rawLine of text.split(/\r?\n/g)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const [recordId, fieldId, beforeValue, afterValue] = splitBulkLine(line);
    if (!recordId || !fieldId || beforeValue === undefined || afterValue === undefined) {
      throw new Error('Submit-field rows use: recordId,fieldId,beforeValue,afterValue');
    }
    if (!isSafeBulkFieldIdentifier(fieldId)) {
      throw new Error('Submit-field rows require a valid NetSuite field internal id.');
    }
    const row = grouped.get(recordId) ?? {
      afterValues: Object.create(null) as Record<string, string>,
      beforeValues: Object.create(null) as Record<string, string>,
      recordId,
    };
    row.beforeValues[fieldId] = beforeValue;
    row.afterValues[fieldId] = afterValue;
    grouped.set(recordId, row);
  }
  return [...grouped.values()];
}

export function parseBulkDeleteRows(text: string, defaultMarkerFieldId = 'memo', defaultMarkerValue = ''): BulkDeleteRow[] {
  const rows: BulkDeleteRow[] = [];
  const recordIds = new Set<string>();
  for (const rawLine of text.split(/\r?\n/g)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const [recordId, markerFieldId, markerValue] = splitBulkLine(line);
    if (!recordId) throw new Error('Delete rows use: recordId,markerFieldId,markerValue');
    if (recordIds.has(recordId)) {
      throw new Error(`Duplicate record id ${recordId} is not allowed in one bulk operation.`);
    }
    recordIds.add(recordId);
    rows.push({
      markerFieldId: markerFieldId || defaultMarkerFieldId,
      markerValue: markerValue || defaultMarkerValue,
      recordId,
    });
  }
  return rows;
}

function assertUniqueBulkRecordIds(rows: readonly { recordId: string }[]): void {
  const recordIds = new Set<string>();
  for (const row of rows) {
    if (recordIds.has(row.recordId)) {
      throw new Error(`Duplicate record id ${row.recordId} is not allowed in one bulk operation.`);
    }
    recordIds.add(row.recordId);
  }
}

export function buildBulkExecutionManifest(operation: Pick<
  BulkRecordOperation,
  'dryRun' | 'kind' | 'recordType' | 'rows' | 'stopOnError'
>): string {
  return buildCanonicalBulkExecutionManifest(operation);
}

function withBulkExecutionManifest(operation: BulkRecordOperation): BulkRecordOperation {
  // The page bridge retains legacy backup* field names for wire compatibility.
  // This artifact proves execution continuity; it is not a record snapshot.
  const backupExport = buildBulkExecutionManifest(operation);
  const backupHash = hashBulkExecutionManifest(backupExport);
  return {
    ...operation,
    backupExport,
    backupHash,
  };
}

export function buildBulkSubmitFieldsOperation(
  recordType: string,
  rows: BulkSubmitFieldsRow[],
  options: {
    dryRun?: boolean;
    stopOnError?: boolean;
    url?: string;
  } = {},
): BulkRecordOperation {
  assertUniqueBulkRecordIds(rows);
  return withBulkExecutionManifest({
    dryRun: options.dryRun ?? false,
    kind: 'bulkRecordSubmitFields',
    recordType,
    rows,
    stopOnError: options.stopOnError ?? true,
    url: options.url,
  });
}

export function buildBulkDeleteOperation(
  recordType: string,
  marker: string,
  rows: BulkDeleteRow[],
  options: {
    dryRun?: boolean;
    stopOnError?: boolean;
    url?: string;
  } = {},
): BulkRecordOperation {
  if (!marker.trim()) throw new Error('A disposable delete marker is required.');
  assertUniqueBulkRecordIds(rows);
  const guardedRows = rows.map((row) => ({
    ...row,
    markerFieldId: row.markerFieldId || 'memo',
    markerValue: row.markerValue || marker.trim(),
  }));
  return withBulkExecutionManifest({
    dryRun: options.dryRun ?? false,
    kind: 'bulkRecordDelete',
    recordType,
    rows: guardedRows,
    stopOnError: options.stopOnError ?? true,
    url: options.url,
  });
}

function buildOperationFromInputs(
  mode: BulkMode,
  recordType: string,
  rowText: string,
  marker: string,
  options: {
    dryRun?: boolean;
    stopOnError?: boolean;
    url?: string;
  } = {},
): BulkRecordOperation {
  if (mode === 'delete') {
    return buildBulkDeleteOperation(recordType, marker, parseBulkDeleteRows(rowText, 'memo', marker), options);
  }
  return buildBulkSubmitFieldsOperation(recordType, parseBulkSubmitFieldsRows(rowText), options);
}

function renderStyle(root: HTMLElement): void {
  const style = root.ownerDocument.createElement('style');
  style.textContent = `
    .nsp-bulk-admin { display: grid; gap: 12px; max-width: 1120px; }
    .nsp-bulk-admin section { border: 1px solid #d7d5d2; border-radius: 4px; padding: 10px; }
    .nsp-bulk-admin h3 { margin: 0 0 8px; }
    .nsp-bulk-admin label { display: grid; gap: 4px; }
    .nsp-bulk-admin textarea { min-height: 135px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
    .nsp-bulk-admin .grid { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(220px, 1fr)); }
    .nsp-bulk-admin .toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
    .nsp-bulk-admin .muted { color: #5f5b56; }
    .nsp-bulk-admin .warning { color: #8a6116; }
    .nsp-bulk-admin .error { color: #ba0000; }
    .nsp-bulk-admin .success { color: #257a3e; }
    .nsp-bulk-admin .phrase { background: #f8f6f2; border-left: 3px solid #d9bd62; padding: 8px; white-space: pre-wrap; }
    .nsp-bulk-admin table { width: 100%; }
    @media (max-width: 760px) {
      .nsp-bulk-admin .grid { grid-template-columns: 1fr; }
    }
  `;
  root.append(style);
}

function renderBulkAdminLockedState(root: HTMLElement): void {
  const section = root.ownerDocument.createElement('section');
  appendText(section, 'h3', 'Bulk Admin Studio module disabled');
  appendText(section, 'p', 'Enable Bulk Admin Studio to prepare an explicitly launched and audited batch.', 'warning');
  appendText(section, 'p', 'Target validation, execution-manifest continuity, stop-on-error, and high-risk audit remain enforced. Dry-run and manifest export are optional tools.', 'muted');
  root.append(section);
}

function renderAudit(parent: HTMLElement, entries: readonly HighRiskAuditRecord[]): void {
  appendText(parent, 'h3', 'High-risk audit');
  const bulkEntries = entries.filter((entry) =>
    entry.operation === 'bulkRecordSubmitFields' || entry.operation === 'bulkRecordDelete',
  );
  if (!bulkEntries.length) {
    appendText(parent, 'p', 'No local bulk admin audit entries yet.', 'muted');
    return;
  }

  const panelDocument = parent.ownerDocument;
  const table = panelDocument.createElement('table');
  const head = panelDocument.createElement('thead');
  const header = panelDocument.createElement('tr');
  for (const label of ['Time', 'Status', 'Operation', 'Target', 'Result']) appendText(header, 'th', label);
  head.append(header);
  const body = panelDocument.createElement('tbody');
  for (const entry of bulkEntries.slice(0, MAX_VISIBLE_AUDIT_ROWS)) {
    const row = panelDocument.createElement('tr');
    appendText(row, 'td', entry.timestamp);
    appendText(row, 'td', entry.status);
    appendText(row, 'td', entry.operation);
    appendText(row, 'td', entry.targetLabel ?? entry.recordId ?? '');
    appendText(row, 'td', entry.resultPreview ?? entry.error ?? '');
    body.append(row);
  }
  table.append(head, body);
  parent.append(table);
}

function operationRisk(operation: BulkRecordOperation): CreateHighRiskAuditEntryV2Input['riskLevel'] {
  return operation.kind === 'bulkRecordDelete' ? 'destructive' : 'write';
}

export function buildBulkHighRiskAuditEntries(
  operation: BulkRecordOperation,
  status: HighRiskAuditStatusV2,
  contextUrl: string,
  result?: BulkRecordOperationResult,
  error?: string,
  pageRoot: ParentNode = document,
): CreateHighRiskAuditEntryV2Input[] {
  const visibleContext = buildFeatureExclusionContext(contextUrl, pageRoot);
  const auditPageUrl = (() => {
    const parsed = new URL(contextUrl);
    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  })();
  const backupSafeguard: CreateHighRiskAuditEntryV2Input['safeguards']['backup'] = {
    hash: 'not-applicable',
    state: 'not-created',
  };
  const unobservableAfterDispatch = !operation.dryRun && !result && (
    status === 'success'
    || status === 'error'
    || status === 'timeout'
    || status === 'delegated-unobservable'
  );
  const effectiveStatus: HighRiskAuditStatusV2 = unobservableAfterDispatch
    ? (status === 'timeout' ? 'timeout' : 'delegated-unobservable')
    : status;
  const rows: Array<(BulkRecordOperationRowResult | {
    recordId: string;
    status: HighRiskAuditStatusV2;
  }) & { skipped?: boolean }> = operation.rows.map((operationRow, index) => {
    const completedRow = result?.rows[index];
    if (completedRow) return completedRow;
    const skipped = Boolean(result?.stoppedOnError || result?.unknownCount);
    return {
      recordId: operationRow.recordId,
      skipped,
      status: skipped ? 'cancelled' : effectiveStatus,
    };
  });
  return rows.map((row, index) => {
    const rowResult = row as BulkRecordOperationRowResult;
    const rowStatus: HighRiskAuditStatusV2 = row.status === 'dryRun'
      ? 'success'
      : row.status === 'unknown'
      ? 'delegated-unobservable'
      : row.status;
    const invocationOutcomeUnknown = Boolean(result && rowResult.status === 'unknown');
    const rowError = result && rowResult.status === 'error' ? rowResult.error : undefined;
    const transportErrorHash = unobservableAfterDispatch && error
      ? '; transportErrorHash=sha256:' + sha256Hex(error)
      : '';
    const payload = JSON.stringify({
      kind: operation.kind,
      recordType: operation.recordType,
      row: operation.rows[index] ?? row,
      stopOnError: operation.stopOnError,
    });
    const targetIdentity = `${operation.kind}\n${operation.recordType}\n${row.recordId}`;
    return {
      actionId: `${operation.kind}.row`,
      featureId: bulkAdminStudioManifest.id,
      operation: operation.kind,
      pageUrl: auditPageUrl,
      result: row.skipped
        ? result?.unknownCount
          ? 'Bulk row cancelled; not executed after an invocation with an unknown outcome.'
          : 'Bulk row cancelled; not executed after stop-on-error.'
        : unobservableAfterDispatch || invocationOutcomeUnknown
        ? 'Bulk row dispatched; runner outcome is unobservable' + transportErrorHash + '.'
        : rowError
        ? `Bulk row failed; errorHash=sha256:${sha256Hex(rowError)}`
        : `Bulk row ${rowStatus}; ${result ? `${result.successCount}/${result.rowCount} completed` : 'outcome recorded'}.`,
      riskLevel: operationRisk(operation),
      role: visibleContext.role,
      safeguards: {
        backup: backupSafeguard,
        dryRun: operation.dryRun,
        payload: {
          hash: `sha256:${sha256Hex(payload)}`,
          marker: `bulk-row:${sha256Hex(targetIdentity).slice(0, 32)}`,
        },
      },
      status: rowStatus,
      target: `bulk-row:${sha256Hex(targetIdentity).slice(0, 32)}`,
      targetUrl: auditPageUrl,
    } satisfies CreateHighRiskAuditEntryV2Input;
  });
}

function isBulkRecordOperationResult(
  value: unknown,
  operation: BulkRecordOperation,
): value is BulkRecordOperationResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<BulkRecordOperationResult>;
  if (
    result.kind !== operation.kind ||
    result.recordType !== operation.recordType ||
    result.dryRun !== operation.dryRun ||
    result.backupHash !== operation.backupHash ||
    result.rowCount !== operation.rows.length ||
    !Array.isArray(result.rows) ||
    result.rows.length === 0 ||
    result.rows.length > operation.rows.length ||
    typeof result.successCount !== 'number' ||
    !Number.isInteger(result.successCount) ||
    typeof result.errorCount !== 'number' ||
    !Number.isInteger(result.errorCount) ||
    typeof result.unknownCount !== 'number' ||
    !Number.isInteger(result.unknownCount) ||
    result.unknownCount < 0 ||
    result.unknownCount > 1 ||
    typeof result.stoppedOnError !== 'boolean'
  ) return false;

  const expectedIds = operation.rows.map((row) => row.recordId);
  const returnedIds = result.rows.map((row) => row?.recordId);
  if (
    new Set(expectedIds).size !== expectedIds.length ||
    new Set(returnedIds).size !== returnedIds.length ||
    returnedIds.some((recordId, index) => expectedIds[index] !== recordId)
  ) return false;

  const allowedStatuses = operation.dryRun
    ? new Set(['dryRun', 'error'])
    : new Set(['success', 'error', 'unknown']);
  if (result.rows.some((row) => !row || !allowedStatuses.has(row.status))) return false;
  const successCount = result.rows.filter((row) => row.status === 'success' || row.status === 'dryRun').length;
  const errorCount = result.rows.filter((row) => row.status === 'error').length;
  const unknownCount = result.rows.filter((row) => row.status === 'unknown').length;
  if (
    result.successCount !== successCount ||
    result.errorCount !== errorCount ||
    result.unknownCount !== unknownCount ||
    successCount + errorCount + unknownCount !== result.rows.length
  ) return false;

  if (unknownCount === 1) {
    return !operation.dryRun &&
      result.rows[result.rows.length - 1]?.status === 'unknown' &&
      result.stoppedOnError === false &&
      (!operation.stopOnError || errorCount === 0);
  }

  const isPartial = result.rows.length < operation.rows.length;
  if (isPartial) {
    return operation.stopOnError &&
      result.stoppedOnError &&
      result.rows[result.rows.length - 1]?.status === 'error';
  }
  if (result.stoppedOnError) return false;
  return !operation.stopOnError || errorCount === 0 || result.rows[result.rows.length - 1]?.status === 'error';
}

function observeBulkRunnerEnvelope(
  value: unknown,
  operation: BulkRecordOperation,
  unexpectedError: string,
): { data?: BulkRecordOperationResult; error?: string } {
  if (!value || typeof value !== 'object') return { error: unexpectedError };
  const envelope = value as { data?: unknown; error?: unknown; ok?: unknown };
  if (envelope.ok === true) {
    return isBulkRecordOperationResult(envelope.data, operation)
      ? { data: envelope.data }
      : { error: unexpectedError };
  }
  if (envelope.ok === false && typeof envelope.error === 'string' && envelope.error.trim()) {
    return { error: envelope.error };
  }
  return { error: unexpectedError };
}

function postDispatchUnknownStatus(
  operation: BulkRecordOperation,
  error: string | undefined,
): HighRiskAuditFinalStatusV2 {
  return error && /timed out|timeout/i.test(error)
    ? 'timeout'
    : operation.dryRun
    ? 'error'
    : 'delegated-unobservable';
}

function renderBulkResult(parent: HTMLElement, result: BulkRecordOperationResult): void {
  appendText(parent, 'h3', result.dryRun ? 'Dry-run result' : 'Execution result');
  appendText(
    parent,
    'p',
    `${result.successCount}/${result.rowCount} row(s) completed; ${result.errorCount} error(s); ${result.unknownCount} unknown outcome(s).`,
    result.errorCount || result.unknownCount ? 'warning' : 'success',
  );
  const panelDocument = parent.ownerDocument;
  const table = panelDocument.createElement('table');
  const head = panelDocument.createElement('thead');
  const header = panelDocument.createElement('tr');
  for (const label of ['Record', 'Status', 'Path', 'Error']) appendText(header, 'th', label);
  head.append(header);
  const body = panelDocument.createElement('tbody');
  for (const row of result.rows) {
    const tr = panelDocument.createElement('tr');
    appendText(tr, 'td', row.recordId);
    appendText(tr, 'td', row.status);
    appendText(tr, 'td', row.capabilityPath ?? '');
    appendText(tr, 'td', row.error ?? '');
    body.append(tr);
  }
  table.append(head, body);
  parent.append(table);
}

function toBulkIntentInput(
  entry: CreateHighRiskAuditEntryV2Input,
): Omit<CreateHighRiskAuditEntryV2Input, 'status'> {
  const { status: _status, ...intent } = entry;
  return intent;
}

async function beginBulkAudit(
  operation: BulkRecordOperation,
  contextUrl: string,
  pageRoot: ParentNode = document,
): Promise<HighRiskAuditEntryV2[]> {
  const entries = buildBulkHighRiskAuditEntries(
    operation,
    'intent-recorded',
    contextUrl,
    undefined,
    undefined,
    pageRoot,
  );
  const intents: HighRiskAuditEntryV2[] = [];
  try {
    for (const entry of entries) {
      intents.push(await beginHighRiskAction(toBulkIntentInput(entry)));
    }
  } catch (error) {
    for (const intent of intents) {
      try {
        await completeHighRiskAction(intent, {
          result: 'Bulk operation cancelled because not every row intent could be recorded.',
          status: 'cancelled',
        });
      } catch {
        // Any uncompleted intent remains explicit about its unknown outcome.
      }
    }
    throw error;
  }
  return intents;
}

export async function completeBulkAudit(
  intents: readonly HighRiskAuditEntryV2[],
  operation: BulkRecordOperation,
  contextUrl: string,
  result?: BulkRecordOperationResult,
  error?: string,
  outcomeStatus?: HighRiskAuditFinalStatusV2,
  completeAction: typeof completeHighRiskAction = completeHighRiskAction,
): Promise<void> {
  const status: HighRiskAuditFinalStatusV2 = outcomeStatus ?? (result
    ? result.unknownCount
      ? 'delegated-unobservable'
      : (error ? (/timed out/i.test(error) ? 'timeout' : 'error') : 'success')
    : postDispatchUnknownStatus(operation, error));
  const entries = buildBulkHighRiskAuditEntries(operation, status, contextUrl, result, error);
  const completionFailures: unknown[] = [];
  for (let index = 0; index < intents.length; index += 1) {
    const entry = entries[index];
    const intent = intents[index];
    if (!entry || !intent) {
      completionFailures.push(new Error(`Bulk audit row ${index + 1} is missing its intent or outcome.`));
      continue;
    }
    try {
      await completeAction(intent, {
        result: entry.result,
        safeguards: entry.safeguards,
        status: entry.status === 'intent-recorded' || entry.status === 'delegation-authorized' ? 'error' : entry.status,
      });
    } catch (completionError) {
      completionFailures.push(completionError);
    }
  }
  if (completionFailures.length) {
    throw new AggregateError(
      completionFailures,
      `Bulk audit completion failed for ${completionFailures.length} of ${intents.length} row(s).`,
    );
  }
}

export function renderBulkAdminStudioPanel(
  container: HTMLElement,
  context: FeatureContext,
  options: {
    auditEntries?: HighRiskAuditRecord[];
    bulkAdminEnabled?: boolean;
    onBeginAuditEntries?: typeof beginBulkAudit;
    onCompleteAuditEntries?: typeof completeBulkAudit;
    onRunOperation?: typeof runRecordWriteOperation;
  } = {},
): void {
  const panelDocument = container.ownerDocument;
  const pageDocument = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const hostWindow = hostDocument.defaultView ?? window;
  const pageUrl = context.url || hostWindow.location.href;
  const root = panelDocument.createElement('div');
  root.className = 'nsp-bulk-admin';
  renderStyle(root);

  const bulkAdminEnabled = options.bulkAdminEnabled ?? true;
  const netSuiteContext = getNetSuiteUrlContext(pageUrl, pageDocument);

  const summary = panelDocument.createElement('section');
  appendText(summary, 'h3', 'Bulk Admin Studio');
  appendText(summary, 'p', `Account scope: ${netSuiteContext.accountId || 'ACCOUNT'}; environment: ${netSuiteContext.environment || 'unknown'}.`, 'muted');
  appendText(summary, 'p', 'Submit-field and marker-scoped delete batches use internal execution-manifest continuity and per-row audit. Dry-run and manifest export are optional.', 'warning');
  root.append(summary);

  if (!bulkAdminEnabled) {
    renderBulkAdminLockedState(root);
    const audit = panelDocument.createElement('section');
    renderAudit(audit, options.auditEntries ?? []);
    root.append(audit);
    container.textContent = '';
    container.append(root);
    return;
  }

  const editor = panelDocument.createElement('section');
  appendText(editor, 'h3', 'Batch');
  const grid = panelDocument.createElement('div');
  grid.className = 'grid';

  const modeLabel = panelDocument.createElement('label');
  modeLabel.textContent = 'Operation';
  const modeSelect = panelDocument.createElement('select');
  modeSelect.dataset.testid = 'bulk-admin-mode';
  for (const [value, label] of [['submitFields', 'Submit fields'], ['delete', 'Delete records']] as const) {
    const option = panelDocument.createElement('option');
    option.value = value;
    option.textContent = label;
    modeSelect.append(option);
  }
  modeLabel.append(modeSelect);
  grid.append(modeLabel);

  const recordTypeLabel = panelDocument.createElement('label');
  recordTypeLabel.textContent = 'Record type';
  const recordTypeInput = panelDocument.createElement('input');
  recordTypeInput.dataset.testid = 'bulk-admin-record-type';
  recordTypeInput.value = 'customrecord_nsp_uat';
  recordTypeLabel.append(recordTypeInput);
  grid.append(recordTypeLabel);

  const markerLabel = panelDocument.createElement('label');
  markerLabel.textContent = 'Disposable marker for delete';
  const markerInput = panelDocument.createElement('input');
  markerInput.dataset.testid = 'bulk-admin-marker';
  markerInput.value = createDisposableUatMarker();
  markerLabel.append(markerInput);
  grid.append(markerLabel);

  const stopLabel = panelDocument.createElement('label');
  stopLabel.textContent = 'Stop on first error';
  const stopToggle = panelDocument.createElement('input');
  stopToggle.dataset.testid = 'bulk-admin-stop-on-error';
  stopToggle.type = 'checkbox';
  stopToggle.checked = true;
  stopLabel.append(stopToggle);
  grid.append(stopLabel);
  editor.append(grid);

  const rowsLabel = panelDocument.createElement('label');
  rowsLabel.textContent = 'Rows';
  const rowsInput = panelDocument.createElement('textarea');
  rowsInput.dataset.testid = 'bulk-admin-rows';
  rowsInput.value = DEFAULT_SUBMIT_ROWS;
  rowsLabel.append(rowsInput);
  editor.append(rowsLabel);

  const backup = panelDocument.createElement('pre');
  backup.dataset.testid = 'bulk-admin-backup';
  backup.className = 'phrase';
  const derived = panelDocument.createElement('pre');
  derived.dataset.testid = 'bulk-admin-derived';
  derived.className = 'phrase';

  editor.append(backup, derived);

  const toolbar = panelDocument.createElement('div');
  toolbar.className = 'toolbar';
  const copyBackup = panelDocument.createElement('button');
  copyBackup.type = 'button';
  copyBackup.dataset.testid = 'bulk-admin-copy-backup';
  copyBackup.textContent = 'Copy execution manifest JSON';
  const dryRun = panelDocument.createElement('button');
  dryRun.type = 'button';
  dryRun.dataset.testid = 'bulk-admin-dry-run';
  dryRun.textContent = 'Run dry-run';
  const execute = panelDocument.createElement('button');
  execute.type = 'button';
  execute.dataset.testid = 'bulk-admin-execute';
  execute.textContent = 'Execute batch';
  toolbar.append(copyBackup, dryRun, execute);
  editor.append(toolbar);

  const status = panelDocument.createElement('p');
  status.className = 'muted';
  const resultSection = panelDocument.createElement('section');
  const auditSection = panelDocument.createElement('section');
  root.append(editor, status, resultSection, auditSection);

  let currentOperation: BulkRecordOperation | undefined;
  let operationInFlight = false;
  const unresolvedExecutionLatch = getBulkExecutionLatchState(hostDocument);
  const beginAudit = options.onBeginAuditEntries ?? beginBulkAudit;
  const completeAudit = options.onCompleteAuditEntries ?? completeBulkAudit;

  const completeAuditSafely = async (
    intents: readonly HighRiskAuditEntryV2[],
    operation: BulkRecordOperation,
    data?: BulkRecordOperationResult,
    error?: string,
    outcomeStatus?: HighRiskAuditFinalStatusV2,
  ): Promise<boolean> => {
    try {
      if (outcomeStatus) {
        await completeAudit(intents, operation, pageUrl, data, error, outcomeStatus);
      } else {
        await completeAudit(intents, operation, pageUrl, data, error);
      }
      return true;
    } catch {
      // The durable intents remain in the ledger with an explicitly unknown outcome.
      return false;
    }
  };
  const isPanelEffectScopeCurrent = (ownedElement: Node): boolean => Boolean(
    context.scope &&
    !context.scope.signal.aborted &&
    container.isConnected &&
    root.isConnected &&
    ownedElement.isConnected &&
    root.contains(ownedElement)
  );
  const isCurrentOperationPayload = (operation: BulkRecordOperation): boolean => {
    if (!currentOperation) return false;
    const currentManifest = buildBulkExecutionManifest({
      ...currentOperation,
      dryRun: operation.dryRun,
    });
    return hashBulkExecutionManifest(currentManifest) === operation.backupHash;
  };
  const hasUnresolvedExecution = (backupHash: string | undefined): boolean => Boolean(
    unresolvedExecutionLatch.overflow
    || !backupHash
    || !BULK_EXECUTION_FINGERPRINT_PATTERN.test(backupHash)
    || unresolvedExecutionLatch.hashes.has(backupHash)
  );
  const hasExecutionInFlight = (backupHash: string | undefined): boolean => Boolean(
    backupHash
    && BULK_EXECUTION_FINGERPRINT_PATTERN.test(backupHash)
    && unresolvedExecutionLatch.inFlightHashes.has(backupHash)
  );
  const hasBlockedExecution = (backupHash: string | undefined): boolean => (
    hasUnresolvedExecution(backupHash) || hasExecutionInFlight(backupHash)
  );
  const reserveExecution = (backupHash: string | undefined): boolean => {
    if (hasBlockedExecution(backupHash) || !backupHash) return false;
    if (
      unresolvedExecutionLatch.hashes.size + unresolvedExecutionLatch.inFlightHashes.size
      >= MAX_UNRESOLVED_EXECUTION_HASHES
    ) {
      unresolvedExecutionLatch.overflow = true;
      return false;
    }
    unresolvedExecutionLatch.inFlightHashes.add(backupHash);
    return true;
  };
  const releaseExecutionReservation = (backupHash: string | undefined): void => {
    if (backupHash) unresolvedExecutionLatch.inFlightHashes.delete(backupHash);
  };
  const rememberUnresolvedExecution = (backupHash: string | undefined): void => {
    releaseExecutionReservation(backupHash);
    if (unresolvedExecutionLatch.overflow) return;
    if (!backupHash || !BULK_EXECUTION_FINGERPRINT_PATTERN.test(backupHash)) {
      unresolvedExecutionLatch.overflow = true;
      return;
    }
    if (unresolvedExecutionLatch.hashes.has(backupHash)) return;
    if (unresolvedExecutionLatch.hashes.size >= MAX_UNRESOLVED_EXECUTION_HASHES) {
      unresolvedExecutionLatch.overflow = true;
      return;
    }
    unresolvedExecutionLatch.hashes.add(backupHash);
  };

  const updateDerived = () => {
    try {
      const operation = buildOperationFromInputs(
        modeSelect.value as BulkMode,
        recordTypeInput.value.trim(),
        rowsInput.value,
        markerInput.value.trim(),
        {
          stopOnError: stopToggle.checked,
          url: pageUrl,
        },
      );
      if (!validateWriteOperation(operation)) {
        throw new Error('The Bulk batch does not satisfy the local typed operation contract.');
      }
      currentOperation = operation;
      const executionOutcomeUnknown = hasUnresolvedExecution(operation.backupHash);
      const executionAlreadyInFlight = hasExecutionInFlight(operation.backupHash);
      backup.textContent = operation.backupExport ?? '';
      derived.textContent = [
        `Execution manifest hash: ${operation.backupHash}`,
        `Rows: ${operation.rows.length}`,
      ].join('\n');
      copyBackup.disabled = operationInFlight;
      dryRun.disabled = operationInFlight;
      execute.disabled = operationInFlight || executionOutcomeUnknown || executionAlreadyInFlight;
      if (!operationInFlight) {
        status.textContent = executionAlreadyInFlight
          ? 'This exact batch is already executing in another panel. Wait for its observable outcome before retrying.'
          : executionOutcomeUnknown
          ? 'The previous execution outcome is unknown. Do not retry this batch; change its inputs or reload after verifying the target records. Dry-run remains available.'
          : 'Ready to execute. Dry-run and manifest export are optional.';
        status.className = executionOutcomeUnknown
          ? 'error'
          : executionAlreadyInFlight
          ? 'warning'
          : 'muted';
      }
    } catch (error) {
      currentOperation = undefined;
      backup.textContent = '';
      derived.textContent = error instanceof Error ? error.message : String(error);
      copyBackup.disabled = true;
      dryRun.disabled = true;
      execute.disabled = true;
      status.className = 'error';
      status.textContent = 'Fix row input before continuing.';
    }
  };

  modeSelect.addEventListener('change', () => {
    rowsInput.value = modeSelect.value === 'delete' ? DEFAULT_DELETE_ROWS : DEFAULT_SUBMIT_ROWS;
    updateDerived();
  });
  for (const element of [recordTypeInput, markerInput, stopToggle, rowsInput]) {
    element.addEventListener('input', updateDerived);
    element.addEventListener('change', updateDerived);
  }

  copyBackup.addEventListener('click', async () => {
    if (operationInFlight || !currentOperation?.backupExport || !isPanelEffectScopeCurrent(copyBackup)) return;
    const backupExport = currentOperation.backupExport;
    const backupHash = currentOperation.backupHash;
    const clipboard = panelDocument.defaultView?.navigator.clipboard;
    if (!clipboard?.writeText) {
      status.className = 'warning';
      status.textContent = 'Execution manifest was not copied because clipboard access is unavailable.';
      return;
    }
    try {
      await clipboard.writeText(backupExport);
      if (!isPanelEffectScopeCurrent(copyBackup) || currentOperation?.backupHash !== backupHash) {
        status.className = 'warning';
        status.textContent = 'The batch changed while the manifest was being copied. Copy the current manifest if needed.';
        return;
      }
      status.className = 'success';
      status.textContent = 'Execution manifest copied.';
    } catch {
      status.className = 'warning';
      status.textContent = 'Execution manifest was not copied.';
    }
  });

  dryRun.addEventListener('click', async () => {
    if (operationInFlight || !currentOperation || !isPanelEffectScopeCurrent(dryRun)) return;
    const sourcePageUrl = hostWindow.location.href;
    const sourceRole = buildFeatureExclusionContext(sourcePageUrl, pageDocument).role;
    const operation = { ...currentOperation, dryRun: true } as BulkRecordOperation;
    operation.backupExport = buildBulkExecutionManifest(operation);
    operation.backupHash = hashBulkExecutionManifest(operation.backupExport);
    operationInFlight = true;
    resultSection.textContent = '';
    updateDerived();
    dryRun.setAttribute('aria-busy', 'true');
    status.className = 'muted';
    status.textContent = 'Running dry-run...';
    const runOperation = options.onRunOperation ?? runRecordWriteOperation;
    let intents: HighRiskAuditEntryV2[];
    try {
      intents = await beginAudit(operation, pageUrl, pageDocument);
    } catch {
      operationInFlight = false;
      dryRun.removeAttribute('aria-busy');
      updateDerived();
      status.className = 'error';
      status.textContent = 'Dry-run was not started because its local audit intent could not be recorded.';
      return;
    }
    if (
      !isPanelEffectScopeCurrent(dryRun) ||
      hostWindow.location.href !== sourcePageUrl ||
      buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role !== sourceRole ||
      !isCurrentOperationPayload(operation)
    ) {
      await completeAuditSafely(
        intents,
        operation,
        undefined,
        'Bulk dry-run cancelled because its source context changed.',
        'cancelled',
      );
      operationInFlight = false;
      dryRun.removeAttribute('aria-busy');
      updateDerived();
      status.className = 'warning';
      status.textContent = 'Dry-run cancelled because the page or batch changed before launch.';
      return;
    }
    let data: BulkRecordOperationResult | undefined;
    let error: string | undefined;
    try {
      const observed = observeBulkRunnerEnvelope(
        await runOperation(operation, 15000),
        operation,
        'Unexpected bulk dry-run result.',
      );
      data = observed.data;
      error = observed.error;
    } catch (runError) {
      error = runError instanceof Error ? runError.message : String(runError);
    }
    const auditCompleted = await completeAuditSafely(
      intents,
      operation,
      data,
      error,
      data ? undefined : postDispatchUnknownStatus(operation, error),
    );
    operationInFlight = false;
    dryRun.removeAttribute('aria-busy');
    if (!data || error) {
      updateDerived();
      status.className = 'error';
      status.textContent = `${error || 'Unexpected bulk dry-run result.'}${auditCompleted ? '' : ' Audit outcome remains pending.'}`;
      return;
    }
    renderBulkResult(resultSection, data);
    updateDerived();
    status.className = data.errorCount ? 'warning' : 'success';
    status.textContent = !auditCompleted
      ? 'Dry-run completed; its durable audit outcome remains pending.'
      : data.errorCount
      ? 'Dry-run completed with row errors. Fix the rows before executing.'
      : 'Dry-run completed and was audited.';
    updateDerived();
  });

  execute.addEventListener('click', async () => {
    if (
      operationInFlight
      || !currentOperation
      || hasBlockedExecution(currentOperation.backupHash)
      || !isPanelEffectScopeCurrent(execute)
    ) return;
    const sourcePageUrl = hostWindow.location.href;
    const sourceRole = buildFeatureExclusionContext(sourcePageUrl, pageDocument).role;
    const operation = { ...currentOperation, dryRun: false } as BulkRecordOperation;
    operation.backupExport = buildBulkExecutionManifest(operation);
    operation.backupHash = hashBulkExecutionManifest(operation.backupExport);
    if (!reserveExecution(operation.backupHash)) {
      updateDerived();
      return;
    }
    operationInFlight = true;
    resultSection.textContent = '';
    updateDerived();
    execute.setAttribute('aria-busy', 'true');
    status.className = 'muted';
    status.textContent = 'Executing bulk operation...';
    const runOperation = options.onRunOperation ?? runRecordWriteOperation;
    let intents: HighRiskAuditEntryV2[];
    try {
      intents = await beginAudit(operation, pageUrl, pageDocument);
    } catch {
      releaseExecutionReservation(operation.backupHash);
      operationInFlight = false;
      execute.removeAttribute('aria-busy');
      updateDerived();
      status.className = 'error';
      status.textContent = 'Batch was not executed because its local audit intent could not be recorded.';
      return;
    }
    if (
      !isPanelEffectScopeCurrent(execute) ||
      hostWindow.location.href !== sourcePageUrl ||
      buildFeatureExclusionContext(hostWindow.location.href, pageDocument).role !== sourceRole ||
      !isCurrentOperationPayload(operation)
    ) {
      await completeAuditSafely(
        intents,
        operation,
        undefined,
        'Bulk execution cancelled because its source context changed.',
        'cancelled',
      );
      releaseExecutionReservation(operation.backupHash);
      operationInFlight = false;
      execute.removeAttribute('aria-busy');
      updateDerived();
      status.className = 'warning';
      status.textContent = 'Batch cancelled because the page, role, or rows changed before launch.';
      return;
    }
    let data: BulkRecordOperationResult | undefined;
    let error: string | undefined;
    try {
      const observed = observeBulkRunnerEnvelope(
        await runOperation(operation, 20000),
        operation,
        'Unexpected bulk execution result.',
      );
      data = observed.data;
      error = observed.error;
    } catch (runError) {
      error = runError instanceof Error ? runError.message : String(runError);
    }
    const invocationOutcomeUnknown = data?.unknownCount === 1;
    const auditCompleted = await completeAuditSafely(
      intents,
      operation,
      data,
      error,
      invocationOutcomeUnknown
        ? 'delegated-unobservable'
        : data
        ? undefined
        : postDispatchUnknownStatus(operation, error),
    );
    operationInFlight = false;
    execute.removeAttribute('aria-busy');
    if (!data || error || invocationOutcomeUnknown) {
      if (data) renderBulkResult(resultSection, data);
      rememberUnresolvedExecution(operation.backupHash);
      updateDerived();
      status.className = 'error';
      const outcomeMessage = invocationOutcomeUnknown
        ? 'The runner invoked a write but could not observe its outcome.'
        : error || 'Unexpected bulk execution result.';
      status.textContent = `${outcomeMessage}${auditCompleted ? '' : ' Audit outcome remains pending.'} The execution outcome is unknown; do not retry this batch. Verify the target records, then change the inputs or reload.`;
      return;
    }
    releaseExecutionReservation(operation.backupHash);
    renderBulkResult(resultSection, data);
    updateDerived();
    status.className = data.errorCount ? 'warning' : 'success';
    status.textContent = !auditCompleted
      ? 'Bulk operation completed; its durable audit outcome remains pending.'
      : data.errorCount
      ? 'Bulk operation stopped or completed with row errors; audit entries were written.'
      : 'Bulk operation completed and was audited per row.';
    updateDerived();
  });

  renderAudit(auditSection, options.auditEntries ?? []);
  updateDerived();
  container.textContent = '';
  container.append(root);
}

async function render(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): Promise<void> {
  container.textContent = 'Preparing Bulk Admin Studio...';
  helpers?.setStatus('Checking module toggle and high-risk audit ledger...');
  const [toggles, auditEntries] = await Promise.all([
    getFeatureToggles(),
    getHighRiskAuditLog(),
  ]);
  renderBulkAdminStudioPanel(container, context, {
    auditEntries,
    bulkAdminEnabled: isFeatureEnabled(bulkAdminStudioManifest as any, toggles),
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'bulk-admin-studio', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context, helpers);
  },
};

export default entry;
