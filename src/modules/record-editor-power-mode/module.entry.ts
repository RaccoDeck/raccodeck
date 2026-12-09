import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { appendText as appendCoreText } from '../../core/ui-kit/content';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { getRecordIdFromUrl } from '../../core/netsuite/record-context';
import {
  readRecordObjectSnapshot,
  type BridgeResult,
  type CurrentRecordSublistSnapshot,
  type RecordObjectSnapshot,
} from '../../core/page-bridge/page-bridge';
import {
  runRecordWriteOperation,
  type RecordWriteOperation,
} from '../../core/page-bridge/page-write-runner';
import type { WriteCapabilityPath } from '../../core/write/write-capability-detector';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { isFeatureEnabled, getFeatureToggles } from '../../core/storage/feature-toggles';
import { sha256JsonAuditHash as sha256AuditHash } from '../../core/security/hash';
import {
  appendWriteAuditEntry,
  authorizeHighRiskDelegation,
  beginHighRiskAction,
  completeHighRiskAction,
  getRecordValueTemplates,
  getLegacyWriteAuditKey as legacyWriteAuditKey,
  getWriteAuditLog,
  makeAuditValuePreview,
  saveRecordValueTemplate,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type RecordValueTemplate,
  type WriteAuditEntry,
} from '../../core/storage/write-power-mode';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { redwoodTokenCss } from '../../core/ui-kit/redwood-tokens';
import {
  extractDisposableUatMarker,
  findDisposableMarkerEvidence,
  type DisposableMarkerEvidence,
} from '../../core/write/disposable-uat';
import { recordEditorPowerModeManifest } from './module.manifest';
import { registerRecordEditorLease, type RecordEditorScopedWrite } from '../../core/write/record-editor-lease';
import { delegateVisibleNativeRecordAction, findVisibleNativeRecordAction } from './native-record-actions';

const FIELD_LIMIT = 250;
const SUBLIST_FIELD_LIMIT = 40;
const SUBLIST_LINE_LIMIT = 100;

type DraftMode = 'bodyField' | 'sublistField';

interface EditorState {
  afterValue?: string;
  batchFieldId?: string;
  batchLinesText?: string;
  batchSublistId?: string;
  bodyFieldId?: string;
  deleteConfirmation?: string;
  draftMode?: DraftMode;
  line?: number;
  recordObjectJson?: string;
  recordObjectReviewed?: boolean;
  selectedSublistFieldId?: string;
  selectedSublistId?: string;
  selectedTemplateFieldId?: string;
  selectedTemplateId?: string;
  templateFieldsText?: string;
  templateName?: string;
  templateValue?: string;
}

interface RenderOptions {
  appendAuditEntry?: typeof appendWriteAuditEntry;
  authorizeHighRiskDelegation?: typeof authorizeHighRiskDelegation;
  beginHighRiskAction?: typeof beginHighRiskAction;
  completeHighRiskAction?: typeof completeHighRiskAction;
  auditEntries?: WriteAuditEntry[];
  onRunOperation?: typeof runRecordWriteOperation;
  onSnapshotRefresh?: typeof readRecordObjectSnapshot;
  recordEditorEnabled?: boolean;
  hostWindow?: Window;
  pageDocument?: Document;
  pageUrl?: string;
  statusText?: string;
  statusTone?: 'neutral' | 'success' | 'warning' | 'error';
  templates?: RecordValueTemplate[];
}

export interface SublistBatchEdit {
  afterValue: string;
  fieldId: string;
  line: number;
}

const appendText = appendCoreText;

function normalizeValue(value: unknown): string {
  return String(value ?? '');
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}


function getSnapshotData(snapshot: BridgeResult<RecordObjectSnapshot>): RecordObjectSnapshot | undefined {
  return snapshot.ok ? snapshot.data : undefined;
}

function getRecordSummary(snapshot: BridgeResult<RecordObjectSnapshot>, contextUrl = location.href): { id: string; type: string; url: string } {
  const data = getSnapshotData(snapshot);
  return {
    id: data?.id || new URL(contextUrl, location.href).searchParams.get('id') || '',
    type: data?.type || '',
    url: contextUrl,
  };
}

function getBodyFieldBefore(snapshot: RecordObjectSnapshot, fieldId: string): string {
  return normalizeValue(snapshot.fields.find((field) => field.id === fieldId)?.value);
}

function getSublistCellBefore(
  sublist: CurrentRecordSublistSnapshot,
  line: number,
  fieldId: string,
): string {
  return normalizeValue(sublist.rows.find((row) => row.line === line)?.values[fieldId]?.value);
}

export function buildRecordEditModeUrl(url: string): string {
  const target = new URL(url, location.href);
  target.searchParams.set('e', 'T');
  return target.toString();
}

export function buildRecordCreateUrl(url: string): string {
  const target = new URL(url, location.href);
  target.searchParams.delete('id');
  target.searchParams.delete('cp');
  target.searchParams.set('e', 'T');
  return target.toString();
}

export function buildRecordCopyUrl(url: string): string {
  const target = new URL(url, location.href);
  target.searchParams.set('e', 'T');
  target.searchParams.set('cp', 'T');
  return target.toString();
}

export function buildBodyFieldOperation(
  snapshot: RecordObjectSnapshot,
  fieldId: string,
  afterValue: string,
  url = location.href,
): Extract<RecordWriteOperation, { kind: 'bodyField' }> {
  return {
    afterValue,
    beforeValue: getBodyFieldBefore(snapshot, fieldId),
    fieldId,
    kind: 'bodyField',
    recordId: snapshot.id || '',
    recordType: snapshot.type || '',
    url,
  };
}

export function buildSublistFieldOperation(
  snapshot: RecordObjectSnapshot,
  sublistId: string,
  line: number,
  fieldId: string,
  afterValue: string,
  url = location.href,
): RecordWriteOperation {
  const sublist = snapshot.sublists.find((candidate) => candidate.id === sublistId);
  return {
    afterValue,
    beforeValue: sublist ? getSublistCellBefore(sublist, line, fieldId) : '',
    fieldId,
    kind: 'sublistField',
    line,
    recordId: snapshot.id || '',
    recordType: snapshot.type || '',
    sublistId,
    url,
  };
}

export function formatRecordWriteDiff(operation: RecordWriteOperation): string {
  if (operation.kind === 'recordDelete') {
    return `${operation.recordType} ${operation.recordId} delete record`;
  }
  const target = operation.kind === 'bodyField'
    ? operation.fieldId
    : `${operation.sublistId}[${operation.line + 1}].${operation.fieldId}`;
  return `${operation.recordType} ${operation.recordId} ${target}: "${operation.beforeValue}" -> "${operation.afterValue}"`;
}

export interface RecordObjectDraft {
  fields: Record<string, string>;
}

export function buildRecordObjectDraft(snapshot: RecordObjectSnapshot): string {
  return JSON.stringify({
    fields: Object.fromEntries(snapshot.fields.slice(0, FIELD_LIMIT).map((field) => [field.id, normalizeValue(field.value)])),
  }, null, 2);
}

export function parseRecordObjectDraft(snapshot: RecordObjectSnapshot, input: string, url = location.href): { error?: string; operations: RecordWriteOperation[] } {
  let parsed: unknown;
  try { parsed = JSON.parse(input); } catch { return { error: 'The record object JSON is invalid.', operations: [] }; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { error: 'The record object must contain a fields object.', operations: [] };
  const fields = (parsed as { fields?: unknown }).fields;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { error: 'The record object must contain a fields object.', operations: [] };
  const available = new Set(snapshot.fields.slice(0, FIELD_LIMIT).map((field) => field.id));
  const operations: RecordWriteOperation[] = [];
  for (const [fieldId, value] of Object.entries(fields as Record<string, unknown>)) {
    if (!available.has(fieldId)) return { error: `Field ${fieldId} is not available in this bounded record object.`, operations: [] };
    if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) return { error: `Field ${fieldId} must be a string, number, boolean, or null.`, operations: [] };
    const operation = buildBodyFieldOperation(snapshot, fieldId, normalizeValue(value), url);
    if (operation.kind === 'bodyField' && operation.beforeValue !== operation.afterValue) operations.push(operation);
  }
  return { operations };
}

export function buildRecordValueTemplate(
  snapshot: RecordObjectSnapshot,
  fieldIds: readonly string[],
  name: string,
  values?: Record<string, string>,
  marker?: string,
): RecordValueTemplate {
  const fields = fieldIds
    .map((fieldId) => ({
      afterValue: values?.[fieldId] ?? getBodyFieldBefore(snapshot, fieldId),
      fieldId,
    }))
    .filter((field) => field.fieldId);
  return {
    createdAt: new Date().toISOString(),
    fields,
    id: makeLocalId('template'),
    marker,
    name: name.trim() || 'Disposable record template',
    recordType: snapshot.type,
  };
}

export function buildTemplateOperations(
  snapshot: RecordObjectSnapshot,
  template: RecordValueTemplate,
  url = location.href,
): RecordWriteOperation[] {
  return template.fields.map((field) => buildBodyFieldOperation(snapshot, field.fieldId, field.afterValue, url));
}

export function parseRecordTemplateAssignments(input: string): Record<string, string> {
  return input
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce<Record<string, string>>((assignments, line) => {
      const separator = line.indexOf('=');
      if (separator <= 0) return assignments;
      const fieldId = line.slice(0, separator).trim();
      if (!fieldId) return assignments;
      assignments[fieldId] = line.slice(separator + 1).trim();
      return assignments;
    }, {});
}

export function parseSublistBatchEdits(input: string, defaultFieldId: string): SublistBatchEdit[] {
  return input
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const csv = /^(\d+)\s*,\s*([^,=\s]+)\s*,\s*(.*)$/.exec(line);
      if (csv) {
        return {
          afterValue: csv[3],
          fieldId: csv[2],
          line: Number(csv[1]) - 1,
        };
      }

      const dotted = /^(\d+)\.([^=\s]+)\s*=\s*(.*)$/.exec(line);
      if (dotted) {
        return {
          afterValue: dotted[3],
          fieldId: dotted[2],
          line: Number(dotted[1]) - 1,
        };
      }

      const simple = /^(\d+)\s*=\s*(.*)$/.exec(line);
      if (simple && defaultFieldId) {
        return {
          afterValue: simple[2],
          fieldId: defaultFieldId,
          line: Number(simple[1]) - 1,
        };
      }

      return undefined;
    })
    .filter((edit): edit is SublistBatchEdit =>
      Boolean(edit && edit.fieldId && Number.isInteger(edit.line) && edit.line >= 0),
    );
}

export function buildSublistBatchOperations(
  snapshot: RecordObjectSnapshot,
  sublistId: string,
  edits: readonly SublistBatchEdit[],
  url = location.href,
): RecordWriteOperation[] {
  return edits.map((edit) => buildSublistFieldOperation(
    snapshot,
    sublistId,
    edit.line,
    edit.fieldId,
    edit.afterValue,
    url,
  ));
}

export function buildRecordDeleteOperation(
  snapshot: RecordObjectSnapshot,
  evidence: DisposableMarkerEvidence,
  url = location.href,
): RecordWriteOperation {
  if (!evidence.marker || !evidence.fieldId) {
    throw new Error('Disposable record marker is required.');
  }
  return {
    kind: 'recordDelete',
    recordId: snapshot.id || '',
    recordType: snapshot.type || '',
    url,
  };
}

function buildAuditEntry(
  operation: RecordWriteOperation,
  status: WriteAuditEntry['status'],
  contextUrl: string,
  error?: string,
  capabilityPath?: WriteCapabilityPath,
  timestamp = new Date().toISOString(),
  pageRoot: ParentNode = document,
): WriteAuditEntry {
  const context = getNetSuiteUrlContext(contextUrl, pageRoot);
  const fieldId = operation.kind === 'recordDelete' ? '(record)' : operation.fieldId;
  return {
    account: context.accountId,
    afterPreview: operation.kind === 'recordDelete'
      ? 'not-applicable'
      : sha256AuditHash({ afterValue: operation.afterValue, fieldId: operation.fieldId }),
    beforePreview: operation.kind === 'recordDelete'
      ? sha256AuditHash({ recordId: operation.recordId, recordType: operation.recordType })
      : sha256AuditHash({ beforeValue: operation.beforeValue, fieldId: operation.fieldId }),
    capabilityPath,
    environment: context.environment,
    error: error ? 'Record operation failed.' : undefined,
    fieldId,
    line: operation.kind === 'sublistField' ? operation.line : undefined,
    operation: operation.kind,
    recordId: operation.recordId,
    recordType: operation.recordType,
    status,
    sublistId: operation.kind === 'sublistField' ? operation.sublistId : undefined,
    timestamp,
  };
}

function buildTemplateAuditEntry(
  snapshot: RecordObjectSnapshot,
  template: RecordValueTemplate,
  status: WriteAuditEntry['status'],
  contextUrl: string,
  error?: string,
  capabilityPath?: string,
  timestamp = new Date().toISOString(),
  pageRoot: ParentNode = document,
): WriteAuditEntry {
  const context = getNetSuiteUrlContext(contextUrl, pageRoot);
  return {
    account: context.accountId,
    afterPreview: sha256AuditHash(template.fields.map((field) => ({
      afterValue: field.afterValue,
      fieldId: field.fieldId,
    }))),
    beforePreview: sha256AuditHash({ templateId: template.id, templateName: template.name }),
    capabilityPath,
    environment: context.environment,
    error: error ? 'Record template operation failed.' : undefined,
    fieldId: template.fields.map((field) => field.fieldId).join(', ').slice(0, 64) || '(none)',
    operation: 'recordTemplateApply',
    recordId: snapshot.id,
    recordType: snapshot.type,
    status,
    timestamp,
  };
}

function buildSublistBatchAuditEntry(
  snapshot: RecordObjectSnapshot,
  operations: readonly RecordWriteOperation[],
  status: WriteAuditEntry['status'],
  contextUrl: string,
  error?: string,
  capabilityPath?: string,
  timestamp = new Date().toISOString(),
  pageRoot: ParentNode = document,
): WriteAuditEntry {
  const context = getNetSuiteUrlContext(contextUrl, pageRoot);
  const firstOperation = operations.find((operation): operation is Extract<RecordWriteOperation, { kind: 'sublistField' }> => operation.kind === 'sublistField');
  return {
    account: context.accountId,
    afterPreview: sha256AuditHash(operations.map((operation) => operation.kind === 'sublistField'
      ? { afterValue: operation.afterValue, fieldId: operation.fieldId, line: operation.line, sublistId: operation.sublistId }
      : { kind: operation.kind })),
    beforePreview: sha256AuditHash(operations.map((operation) => operation.kind === 'sublistField'
      ? { beforeValue: operation.beforeValue, fieldId: operation.fieldId, line: operation.line, sublistId: operation.sublistId }
      : { kind: operation.kind })),
    capabilityPath,
    environment: context.environment,
    error: error ? 'Record sublist batch operation failed.' : undefined,
    fieldId: operations.map((operation) => operation.kind === 'sublistField' ? operation.fieldId : '').filter(Boolean).join(', ').slice(0, 64) || '(none)',
    line: firstOperation?.line,
    operation: 'recordSublistBatchApply',
    recordId: snapshot.id,
    recordType: snapshot.type,
    status,
    sublistId: firstOperation?.sublistId,
    timestamp,
  };
}

interface RecordHighRiskAuditDetails {
  actionId: string;
  dryRun?: boolean;
  marker?: string;
  operations: readonly RecordWriteOperation[];
}

function safeRecordAuditMarker(entry: WriteAuditEntry, marker?: string): string {
  const disposableMarker = extractDisposableUatMarker(marker);
  if (disposableMarker) return disposableMarker;
  return `record:${entry.operation}`;
}

function highRiskResult(status: HighRiskAuditFinalStatusV2): string {
  switch (status) {
    case 'success': return 'Record operation completed.';
    case 'cancelled': return 'Record operation cancelled before execution.';
    case 'timeout': return 'Record operation timed out.';
    case 'delegated-unobservable': return 'Operation delegated to a visible native NetSuite control; outcome not observable.';
    case 'blocked': return 'Record operation blocked.';
    default: return 'Record operation failed.';
  }
}

export function buildRecordHighRiskAuditInput(
  entry: WriteAuditEntry,
  contextUrl: string,
  status: HighRiskAuditFinalStatusV2,
  details: RecordHighRiskAuditDetails,
  pageRoot: ParentNode = document,
): CreateHighRiskAuditEntryV2Input {
  const payload = details.operations.map((operation) => operation.kind === 'recordDelete'
    ? { kind: operation.kind, recordId: operation.recordId, recordType: operation.recordType }
    : {
        afterValue: operation.afterValue,
        beforeValue: operation.beforeValue,
        fieldId: operation.fieldId,
        kind: operation.kind,
        line: operation.kind === 'sublistField' ? operation.line : undefined,
        recordId: operation.recordId,
        recordType: operation.recordType,
        sublistId: operation.kind === 'sublistField' ? operation.sublistId : undefined,
      });
  return {
    actionId: details.actionId,
    featureId: 'record-editor-power-mode',
    legacyWriteAuditKey: legacyWriteAuditKey(entry),
    operation: entry.operation,
    pageUrl: contextUrl,
    role: buildFeatureExclusionContext(contextUrl, pageRoot).role,
    result: highRiskResult(status),
    riskLevel: entry.operation === 'recordDelete' ? 'destructive' : 'write',
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: details.dryRun ?? false,
      payload: {
        hash: sha256AuditHash(payload.length ? payload : {
          fieldId: entry.fieldId,
          operation: entry.operation,
          recordId: entry.recordId,
          recordType: entry.recordType,
        }),
        marker: safeRecordAuditMarker(entry, details.marker),
      },
    },
    status,
    target: entry.sublistId
      ? `${entry.recordType}:${entry.recordId}:${entry.sublistId}[${(entry.line ?? 0) + 1}].${entry.fieldId}`
      : `${entry.recordType}:${entry.recordId}:${entry.fieldId}`,
    targetUrl: details.operations[0]?.url ?? contextUrl,
    timestamp: entry.timestamp,
  };
}

function getHighRiskStatusForWrite(status: WriteAuditEntry['status'], error?: string): HighRiskAuditFinalStatusV2 {
  if (/timed out|timeout/i.test(error ?? '')) return 'timeout';
  return status;
}

async function beginRecordAudit(
  options: RenderOptions,
  entry: WriteAuditEntry,
  contextUrl: string,
  details: RecordHighRiskAuditDetails,
): Promise<HighRiskAuditEntryV2> {
  const prepared = buildRecordHighRiskAuditInput(entry, contextUrl, 'blocked', details, options.pageDocument);
  const { result: _result, status: _status, ...intentInput } = prepared;
  return (options.beginHighRiskAction ?? beginHighRiskAction)(intentInput);
}

async function completeRecordAudit(
  options: RenderOptions,
  intent: HighRiskAuditEntryV2,
  entry: WriteAuditEntry,
  contextUrl: string,
  highRiskStatus: HighRiskAuditFinalStatusV2,
  details: RecordHighRiskAuditDetails,
): Promise<boolean> {
  const finalInput = buildRecordHighRiskAuditInput(entry, contextUrl, highRiskStatus, details, options.pageDocument);
  const persistence = await Promise.allSettled([
    (options.appendAuditEntry ?? appendWriteAuditEntry)(entry),
    (options.completeHighRiskAction ?? completeHighRiskAction)(intent, {
      legacyWriteAuditKey: finalInput.legacyWriteAuditKey,
      result: finalInput.result,
      safeguards: finalInput.safeguards,
      status: highRiskStatus,
    }),
  ]);
  return persistence.every((result) => result.status === 'fulfilled');
}

function getResultCapabilityPath(result: Awaited<ReturnType<typeof runRecordWriteOperation>>): WriteCapabilityPath | undefined {
  if (!result.ok || !result.data || typeof result.data !== 'object') return undefined;
  const path = (result.data as { capabilityPath?: unknown }).capabilityPath;
  return path === '2.x' || path === '1.0' || path === 'dom-assisted' || path === 'none' ? path : undefined;
}

function renderStyle(root: HTMLElement): void {
  const document = root.ownerDocument;
  const style = document.createElement('style');
  style.textContent = `
    ${redwoodTokenCss}
    .nsp-record-editor { box-sizing: border-box; color: var(--nsp-rds-text-primary); display: grid; font-family: var(--nsp-rds-font-primary); gap: 12px; max-width: 1120px; min-width: 0; width: 100%; overflow-wrap: anywhere; }
    .nsp-record-editor section { background: var(--nsp-rds-surface-base); border: 1px solid var(--nsp-rds-border-divider); border-radius: 4px; box-sizing: border-box; min-width: 0; padding: 10px; }
    .nsp-record-editor h3 { margin: 0 0 8px; }
    .nsp-record-editor .muted { color: var(--nsp-rds-text-secondary); }
    .nsp-record-editor .warning { color: var(--nsp-rds-text-warning); }
    .nsp-record-editor .error { color: var(--nsp-rds-text-danger); }
    .nsp-record-editor .success { color: var(--nsp-rds-text-success); }
    .nsp-record-editor .grid { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); min-width: 0; }
    .nsp-record-editor label { display: grid; gap: 4px; min-width: 0; }
    .nsp-record-editor input, .nsp-record-editor select, .nsp-record-editor textarea { background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-border-enabled); border-radius: 4px; box-sizing: border-box; color: var(--nsp-rds-text-primary); font: inherit; max-width: 100%; min-height: 32px; min-width: 0; padding: 6px 8px; width: 100%; }
    .nsp-record-editor textarea { font-family: monospace; max-height: 320px; min-height: 120px; resize: vertical; }
    .nsp-record-editor button { background: var(--nsp-rds-field-surface); border: 1px solid var(--nsp-rds-border-enabled); border-radius: 4px; color: var(--nsp-rds-text-primary); cursor: pointer; font: inherit; min-height: 32px; padding: 6px 10px; }
    .nsp-record-editor button:disabled { color: var(--nsp-rds-text-disabled); cursor: default; }
    .nsp-record-editor button:focus-visible, .nsp-record-editor a:focus-visible, .nsp-record-editor input:focus-visible, .nsp-record-editor select:focus-visible, .nsp-record-editor textarea:focus-visible { outline: 2px solid var(--nsp-rds-border-focus); outline-offset: 2px; }
    .nsp-record-editor .toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
    .nsp-record-editor .toolbar a { align-items: center; border: 1px solid var(--nsp-rds-border-enabled); border-radius: 4px; color: var(--nsp-rds-text-link); display: inline-flex; min-height: 28px; padding: 3px 8px; text-decoration: none; }
    .nsp-record-editor .diff { background: var(--nsp-rds-surface-warning); border-left: 3px solid var(--nsp-rds-border-warning); color: var(--nsp-rds-text-primary); padding: 8px; white-space: pre-wrap; }
    .nsp-record-editor table { border-collapse: collapse; table-layout: fixed; width: 100%; }
    .nsp-record-editor th, .nsp-record-editor td { border-bottom: 1px solid var(--nsp-rds-border-divider); overflow-wrap: anywhere; padding: 6px; text-align: left; vertical-align: top; }
    .nsp-record-editor caption { color: var(--nsp-rds-text-secondary); padding-bottom: 8px; text-align: left; }
    @media (max-width: 760px) {
      .nsp-record-editor .grid { grid-template-columns: 1fr; }
    }
  `;
  root.appendChild(style);
}

function appendLockedState(root: HTMLElement): void {
  const document = root.ownerDocument;
  const section = document.createElement('section');
  appendText(section, 'h3', t('recordEditorDisabledTitle', 'Record Editor module disabled'));
  appendText(section, 'p', t('recordEditorDisabledHelp', 'Enable Record Editor to prepare one scoped mutation at a time.'), 'warning');
  appendText(section, 'p', t('recordEditorInspectorBoundary', 'The Record Inspector remains read-only. This editor validates targets and before-state before writing.'), 'muted');
  root.appendChild(section);
}

function appendAudit(section: HTMLElement, entries: readonly WriteAuditEntry[]): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordEditorAuditTitle', 'Audit'));
  if (!entries.length) {
    appendText(section, 'p', t('recordEditorAuditEmpty', 'No local write audit entries yet.'), 'muted');
    return;
  }

  const table = document.createElement('table');
  appendText(table, 'caption', t('recordEditorAuditCaption', 'Latest local audit entries; these do not establish a restorable backup.'));
  const head = document.createElement('thead');
  const header = document.createElement('tr');
  for (const label of [t('recordEditorAuditTime', 'Time'), t('recordEditorAuditStatus', 'Status'), t('recordEditorAuditCapability', 'Capability'), t('recordEditorAuditRecord', 'Record'), t('recordEditorTarget', 'Target'), t('recordEditorAuditError', 'Error')]) appendText(header, 'th', label).setAttribute('scope', 'col');
  head.appendChild(header);
  const body = document.createElement('tbody');
  for (const entry of entries.slice(0, 8)) {
    const row = document.createElement('tr');
    appendText(row, 'td', entry.timestamp);
    appendText(row, 'td', t('recordEditorAuditState_' + entry.status.replaceAll('-', '_'), entry.status));
    appendText(row, 'td', entry.capabilityPath ?? '');
    appendText(row, 'td', `${entry.recordType || ''} ${entry.recordId || ''}`.trim());
    appendText(row, 'td', entry.sublistId ? `${entry.sublistId}[${(entry.line ?? 0) + 1}].${entry.fieldId}` : entry.fieldId);
    appendText(row, 'td', entry.error ?? '');
    body.appendChild(row);
  }
  table.append(head, body);
  section.appendChild(table);
}

function prependVisibleAuditEntry(options: RenderOptions, entry: WriteAuditEntry): WriteAuditEntry[] {
  return [entry, ...(options.auditEntries ?? [])];
}

interface AuxiliaryOwner {
  root: HTMLElement;
  isCurrent(): boolean;
  revision(): number;
  changed(): void;
  composition(control: HTMLElement, active: boolean): void;
  acquire(): (() => void) | undefined;
}

/** Capture the immutable sequence and deadline before recording its durable intent. */
function prepareNativeRecordAction(options: RenderOptions, owner: AuxiliaryOwner, context: FeatureContext, current: () => boolean, entry: WriteAuditEntry, details: RecordHighRiskAuditDetails, markerFieldId = '') {
  const operations = details.operations.map(operation => ({ ...operation }));
  const lease = options.onRunOperation || !context.scope || options.pageDocument !== document ? undefined : registerRecordEditorLease(owner.root, context.scope.signal, current, context.url);
  const audit = buildRecordHighRiskAuditInput(entry, context.url, 'blocked', { ...details, operations }, options.pageDocument);
  return {
    revoke: () => lease?.revoke(),
    run: async (operation: RecordWriteOperation, intent: HighRiskAuditEntryV2, index: number) => {
      if (options.onRunOperation) return options.onRunOperation(operation, 12000);
      if (!lease) return { ok: false as const, error: t('recordEditorOwnerUnavailable', 'Original Editor owner is unavailable in this document.') };
      const scoped: RecordEditorScopedWrite = {
        kind: 'recordEditorScopedWrite', phase: 'execute', leaseId: lease.leaseId, intentId: intent.id,
        issuedAt: lease.issuedAt, expiresAt: lease.expiresAt, ownerHostId: lease.ownerHostId,
        url: context.url, role: audit.role ?? '', actionId: details.actionId, auditOperation: entry.operation,
        target: audit.target, marker: audit.safeguards.payload.marker, payloadHash: audit.safeguards.payload.hash,
        operations, index, markerFieldId,
      };
      return runRecordWriteOperation(scoped, 12000);
    },
  };
}

function captureDocumentOwnership(documents: readonly Document[]): () => boolean {
  const roots = documents.map((document) => ({ document, root: document.documentElement }));
  const frames: { frame: Element; document: Document; ownerRoot: HTMLElement }[] = [];
  try {
    for (const document of documents) {
      const seen = new Set<Document>();
      let current = document;
      while (current.defaultView?.frameElement) {
        if (seen.has(current)) return () => false;
        seen.add(current);
        const frame = current.defaultView.frameElement;
        frames.push({ frame, document: current, ownerRoot: frame.ownerDocument.documentElement });
        current = frame.ownerDocument;
      }
    }
  } catch { return () => false; }
  return () => {
    try {
      return roots.every(({ document, root }) => root !== null && document.documentElement === root)
        && frames.every(({ frame, document, ownerRoot }) => frame.isConnected
          && frame.ownerDocument.documentElement === ownerRoot && 'contentDocument' in frame && frame.contentDocument === document);
    } catch { return false; }
  };
}

async function applyAuxiliaryOperations(
  section: HTMLElement, button: HTMLButtonElement, owner: AuxiliaryOwner,
  container: HTMLElement, snapshot: RecordObjectSnapshot, context: FeatureContext,
  state: EditorState, options: RenderOptions, operations: readonly RecordWriteOperation[],
  details: RecordHighRiskAuditDetails,
  buildEntry: (status: WriteAuditEntry['status'], error?: string, paths?: string, timestamp?: string) => WriteAuditEntry,
  successText: string,
): Promise<void> {
  if (button.disabled || !operations.length || !owner.isCurrent()) return;
  const release = owner.acquire();
  if (!release) return;
  const revision = owner.revision();
  const current = () => owner.isCurrent() && owner.revision() === revision;
  button.disabled = true; button.setAttribute('aria-busy', 'true');
  const status = appendText(section, 'p', '', 'muted'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  const paths = new Set<string>(); let completed = 0; let failure: string | undefined; let stale = false; let failedRequest = false;
  const timestamp = new Date().toISOString();
  const nativeAction = prepareNativeRecordAction(options, owner, context, current, buildEntry('blocked', undefined, undefined, timestamp), details);
  let intent: HighRiskAuditEntryV2 | undefined;
  try {
    try { intent = await beginRecordAudit(options, buildEntry('blocked', undefined, undefined, timestamp), context.url, details); }
    catch {
      if (owner.isCurrent()) status.textContent = t('recordAuxIntentFailed', 'Changes not started because their audit intent could not be stored.');
      return;
    }
    for (const operation of operations) {
      if (!current()) { stale = true; failure = t('recordAuxStale', 'The panel, target, or draft changed; remaining operations were stopped.'); break; }
      try {
        const result = await nativeAction.run(operation, intent, completed);
        if (!result.ok) { failedRequest = true; failure = result.error; break; }
        completed++;
        const path = getResultCapabilityPath(result); if (path) paths.add(path);
      } catch (error) { failedRequest = true; failure = error instanceof Error ? error.message : String(error); break; }
      if (!current()) { stale = true; failure = t('recordAuxStale', 'The panel, target, or draft changed; remaining operations were stopped.'); break; }
    }
    const allApplied = completed === operations.length;
    const finalStatus: HighRiskAuditFinalStatusV2 = allApplied ? 'success' : stale && completed === 0 ? 'blocked' : getHighRiskStatusForWrite('error', failure);
    const audit = buildEntry(allApplied ? 'success' : finalStatus === 'blocked' ? 'blocked' : 'error', failure, Array.from(paths).join(', ') || undefined, timestamp);
    const count = `${completed}/${operations.length}`;
    let resultText = allApplied ? `${successText} ${count}.` : `${t('recordAuxStopped', 'Stopped after')} ${count}: ${failure ?? t('recordAuxOperationFailed', 'Operation failed.')}`;
    if (failedRequest) resultText += ` ${t('recordAuxRequestUnknown', 'The failed native request may have partial effects; no rollback was performed.')}`;
    const finalInput = buildRecordHighRiskAuditInput(audit, context.url, finalStatus, details, options.pageDocument);
    const persistence = await Promise.allSettled([
      (options.appendAuditEntry ?? appendWriteAuditEntry)(audit),
      (options.completeHighRiskAction ?? completeHighRiskAction)(intent, {
        legacyWriteAuditKey: finalInput.legacyWriteAuditKey, result: resultText,
        safeguards: finalInput.safeguards, status: finalStatus,
      }),
    ]);
    if (persistence.some((result) => result.status === 'rejected')) resultText += ` ${t('recordAuxAuditPending', 'Completed effects are retained; terminal audit pending.')}`;
    if (!owner.isCurrent()) return;
    status.textContent = resultText;
    // New typing is never cleared or replaced by the captured operation's completion.
    if (!current() || !completed || persistence.some((result) => result.status === 'rejected')) return;
    let refreshed: BridgeResult<RecordObjectSnapshot>;
    try {
      refreshed = await (options.onSnapshotRefresh ?? readRecordObjectSnapshot)(
        { fieldLimit: FIELD_LIMIT, sublistFieldLimit: SUBLIST_FIELD_LIMIT, sublistLineLimit: SUBLIST_LINE_LIMIT }, 12000,
      );
    } catch {
      if (owner.isCurrent()) status.textContent = `${resultText} ${t('recordAuxRefreshFailed', 'Snapshot refresh failed; completed effects and drafts are retained.')}`;
      return;
    }
    if (!current()) return;
    if (!refreshed.ok || refreshed.data.id !== snapshot.id || refreshed.data.type !== snapshot.type) { status.textContent = `${resultText} ${t('recordAuxRefreshFailed', 'Snapshot refresh failed; completed effects and drafts are retained.')}`; return; }
    renderRecordEditorPowerModePanel(container, refreshed, context, { ...state, recordObjectReviewed: false }, {
      ...options, auditEntries: prependVisibleAuditEntry(options, audit),
      statusText: allApplied ? `${successText} ${t('recordAuxRefreshed', 'Snapshot refreshed.')} ${count}.` : `${resultText} ${t('recordAuxRefreshed', 'Snapshot refreshed.')}`,
      statusTone: allApplied ? 'success' : 'warning',
    });
  } finally {
    nativeAction.revoke();
    release();
    if (owner.isCurrent()) { button.removeAttribute('aria-busy'); button.disabled = false; }
  }
}

function getStatusClass(tone: RenderOptions['statusTone'] = 'neutral'): string {
  return tone === 'neutral' ? 'muted' : tone;
}

function renderTemplateSection(
  section: HTMLElement,
  container: HTMLElement,
  snapshot: RecordObjectSnapshot,
  context: FeatureContext,
  state: EditorState,
  options: RenderOptions,
  owner: AuxiliaryOwner,
): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordEditorTemplatesTitle', 'Record value templates'));
  appendText(section, 'p', t('recordEditorTemplatesHelp', 'Templates are stored locally and apply only their explicit field/value assignments to the current record.'), 'muted');
  const fieldId = state.selectedTemplateFieldId || snapshot.fields.find((field) => field.id === 'memo')?.id || snapshot.fields[0]?.id || '';
  const currentValue = getBodyFieldBefore(snapshot, fieldId);

  const grid = document.createElement('div');
  grid.className = 'grid';
  const nameLabel = document.createElement('label');
  nameLabel.textContent = t('recordEditorTemplateName', 'Template name');
  const nameInput = document.createElement('input');
  nameInput.dataset.testid = 'record-template-name';
  nameInput.value = state.templateName ?? 'Disposable memo template';
  nameInput.addEventListener('input', () => { state.templateName = nameInput.value; owner.changed(); });
  nameLabel.append(nameInput);
  grid.append(nameLabel);

  const fieldLabel = document.createElement('label');
  fieldLabel.textContent = t('recordEditorTemplateField', 'Template field');
  const fieldSelect = document.createElement('select');
  fieldSelect.dataset.testid = 'record-template-field';
  for (const field of snapshot.fields.slice(0, FIELD_LIMIT)) {
    const option = document.createElement('option');
    option.value = field.id;
    option.textContent = `${field.id} (${makeAuditValuePreview(field.value || field.text)})`;
    fieldSelect.append(option);
  }
  fieldSelect.value = fieldId;
  fieldSelect.addEventListener('change', () =>
    renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, {
      ...state,
      selectedTemplateFieldId: fieldSelect.value,
      templateValue: getBodyFieldBefore(snapshot, fieldSelect.value),
    }, options),
  );
  fieldLabel.append(fieldSelect);
  grid.append(fieldLabel);

  const valueLabel = document.createElement('label');
  valueLabel.textContent = t('recordEditorTemplateValue', 'Template value');
  const valueInput = document.createElement('input');
  valueInput.dataset.testid = 'record-template-value';
  valueInput.value = state.templateValue ?? currentValue;
  valueInput.addEventListener('input', () => { state.templateValue = valueInput.value; owner.changed(); });
  valueLabel.append(valueInput);
  grid.append(valueLabel);
  section.append(grid);

  const assignmentsLabel = document.createElement('label');
  assignmentsLabel.textContent = t('recordEditorAdditionalFields', 'Additional fields');
  const assignmentsInput = document.createElement('textarea');
  assignmentsInput.dataset.testid = 'record-template-fields';
  assignmentsInput.placeholder = t('recordEditorAssignmentsPlaceholder', 'fieldid=value, one per line');
  assignmentsInput.value = state.templateFieldsText ?? '';
  assignmentsInput.addEventListener('input', () => { state.templateFieldsText = assignmentsInput.value; owner.changed(); });
  assignmentsLabel.append(assignmentsInput);
  section.append(assignmentsLabel);
  for (const input of [nameInput, valueInput, assignmentsInput]) {
    input.addEventListener('compositionstart', () => owner.composition(input, true));
    input.addEventListener('compositionend', () => owner.composition(input, false));
  }

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  const saveTemplate = document.createElement('button');
  saveTemplate.type = 'button';
  saveTemplate.dataset.testid = 'record-template-save';
  saveTemplate.textContent = t('recordEditorSaveTemplate', 'Save local template');
  saveTemplate.disabled = !fieldId;
  saveTemplate.addEventListener('click', async () => {
    if (saveTemplate.disabled || !owner.isCurrent()) return;
    const release = owner.acquire(); if (!release) return;
    const revision = owner.revision(); saveTemplate.disabled = true; saveTemplate.setAttribute('aria-busy', 'true');
    const status = appendText(section, 'p', '', 'muted'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    const assignments = parseRecordTemplateAssignments(assignmentsInput.value);
    const template = buildRecordValueTemplate(snapshot, Array.from(new Set([fieldId, ...Object.keys(assignments)])), nameInput.value, { ...assignments, [fieldId]: valueInput.value });
    try {
      const templates = await saveRecordValueTemplate(template);
      if (!owner.isCurrent() || owner.revision() !== revision) return;
      renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, { ...state, selectedTemplateId: template.id }, { ...options, templates, statusText: t('recordEditorTemplateSaved', 'Local template saved.'), statusTone: 'success' });
    } catch { if (owner.isCurrent()) status.textContent = t('recordAuxLocalSaveFailed', 'Local template could not be saved; drafts are retained.'); }
    finally { release(); if (owner.isCurrent()) { saveTemplate.removeAttribute('aria-busy'); saveTemplate.disabled = !fieldId; } }
  });
  toolbar.append(saveTemplate);
  section.append(toolbar);

  const templates = options.templates ?? [];
  if (!templates.length) {
    appendText(section, 'p', t('recordEditorTemplatesEmpty', 'No local templates saved yet.'), 'muted');
    return;
  }

  const templateLabel = document.createElement('label');
  templateLabel.textContent = t('recordEditorSavedTemplate', 'Saved template');
  const templateSelect = document.createElement('select');
  templateSelect.dataset.testid = 'record-template-select';
  for (const template of templates) {
    const option = document.createElement('option');
    option.value = template.id;
    option.textContent = `${template.name} (${template.fields.length} ${t('recordEditorFieldsCount', 'fields')})`;
    templateSelect.append(option);
  }
  templateSelect.value = state.selectedTemplateId || templates[0]?.id || '';
  templateSelect.addEventListener('change', () =>
    renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, { ...state, selectedTemplateId: templateSelect.value }, options),
  );
  templateLabel.append(templateSelect);
  section.append(templateLabel);

  const applyTemplate = document.createElement('button');
  applyTemplate.type = 'button';
  applyTemplate.dataset.testid = 'record-template-apply';
  applyTemplate.textContent = t('recordEditorApplyTemplate', 'Apply template');
  applyTemplate.disabled = !templateSelect.value;
  applyTemplate.addEventListener('click', () => {
    const selected = templates.find((candidate) => candidate.id === templateSelect.value); if (!selected) return;
    const template = { ...selected, fields: selected.fields.map((field) => ({ ...field })) };
    const operations = buildTemplateOperations(snapshot, template, context.url);
    void applyAuxiliaryOperations(section, applyTemplate, owner, container, snapshot, context, state, options, operations,
      { actionId: 'apply-record-template', marker: template.marker, operations },
      (status, error, paths, timestamp) => buildTemplateAuditEntry(snapshot, template, status, context.url, error, paths, timestamp, options.pageDocument), t('recordAuxTemplateApplied', 'Template applied.'));
  });
  section.append(applyTemplate);
}

function renderSublistBatchSection(
  section: HTMLElement,
  container: HTMLElement,
  snapshot: RecordObjectSnapshot,
  context: FeatureContext,
  state: EditorState,
  options: RenderOptions,
  owner: AuxiliaryOwner,
): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordEditorBatchTitle', 'Sublist batch edits'));
  appendText(section, 'p', t('recordEditorBatchHelp', 'Batch edits run one cell at a time, stop on first error, and re-read stale values before each submit.'), 'muted');
  const sublist = snapshot.sublists.find((candidate) => candidate.id === state.batchSublistId) ?? snapshot.sublists[0];
  if (!sublist) {
    appendText(section, 'p', t('recordEditorSublistEmpty', 'No sublist rows were captured for this record snapshot.'), 'muted');
    return;
  }

  const fieldId = sublist.fields.includes(state.batchFieldId ?? '') ? state.batchFieldId ?? '' : sublist.fields[0] || '';
  const grid = document.createElement('div');
  grid.className = 'grid';

  const sublistLabel = document.createElement('label');
  sublistLabel.textContent = t('recordEditorSublist', 'Sublist');
  const sublistSelect = document.createElement('select');
  sublistSelect.dataset.testid = 'record-batch-sublist';
  for (const candidate of snapshot.sublists) {
    const option = document.createElement('option');
    option.value = candidate.id;
    option.textContent = `${candidate.id} (${candidate.lineCount} ${t('recordEditorLinesCount', 'lines')})`;
    sublistSelect.append(option);
  }
  sublistSelect.value = sublist.id;
  sublistSelect.addEventListener('change', () =>
    renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, {
      ...state,
      batchFieldId: '',
      batchSublistId: sublistSelect.value,
    }, options),
  );
  sublistLabel.append(sublistSelect);
  grid.append(sublistLabel);

  const fieldLabel = document.createElement('label');
  fieldLabel.textContent = t('recordEditorDefaultColumn', 'Default column');
  const fieldSelect = document.createElement('select');
  fieldSelect.dataset.testid = 'record-batch-field';
  for (const candidate of sublist.fields) {
    const option = document.createElement('option');
    option.value = candidate;
    option.textContent = candidate;
    fieldSelect.append(option);
  }
  fieldSelect.value = fieldId;
  fieldSelect.addEventListener('change', () =>
    renderRecordEditorPowerModePanel(container, { ok: true, data: snapshot }, context, { ...state, batchFieldId: fieldSelect.value }, options),
  );
  fieldLabel.append(fieldSelect);
  grid.append(fieldLabel);
  section.append(grid);

  const linesLabel = document.createElement('label');
  linesLabel.textContent = t('recordEditorBatchLines', 'Batch lines');
  const linesInput = document.createElement('textarea');
  linesInput.dataset.testid = 'record-batch-lines';
  linesInput.placeholder = t('recordEditorBatchPlaceholder', '1=3 or 1.quantity=3 or 1,quantity,3');
  linesInput.value = state.batchLinesText ?? '';
  linesInput.addEventListener('input', () => { state.batchLinesText = linesInput.value; owner.changed(); updateBatch(); });
  linesLabel.append(linesInput);
  section.append(linesLabel);

  let operations = buildSublistBatchOperations(snapshot, sublist.id, parseSublistBatchEdits(linesInput.value, fieldId), context.url);
  const preview = appendText(section, 'p', '', 'diff');
  const apply = document.createElement('button'); apply.type = 'button'; apply.dataset.testid = 'record-batch-apply'; apply.textContent = t('recordEditorApplyBatch', 'Apply sublist batch');
  let composing = false;
  const updateBatch = () => {
    operations = buildSublistBatchOperations(snapshot, sublist.id, parseSublistBatchEdits(linesInput.value, fieldId), context.url);
    preview.textContent = operations.length ? operations.slice(0, 5).map(formatRecordWriteDiff).join(' | ') : t('recordEditorBatchEmpty', 'No valid batch edits parsed yet.');
    if (apply.getAttribute('aria-busy') !== 'true') apply.disabled = composing || !operations.length;
  };
  linesInput.addEventListener('compositionstart', () => { composing = true; owner.composition(linesInput, true); updateBatch(); });
  linesInput.addEventListener('compositionend', () => { composing = false; owner.composition(linesInput, false); updateBatch(); });
  updateBatch();
  apply.addEventListener('click', () => {
    if (composing) return;
    const captured = operations.map((operation) => ({ ...operation }));
    void applyAuxiliaryOperations(section, apply, owner, container, snapshot, context, state, options, captured,
      { actionId: 'apply-sublist-batch', operations: captured },
      (status, error, paths, timestamp) => buildSublistBatchAuditEntry(snapshot, captured, status, context.url, error, paths, timestamp, options.pageDocument), t('recordAuxBatchApplied', 'Sublist batch applied.'));
  });
  section.append(apply);
}

function renderRecordObjectSection(
  section: HTMLElement, container: HTMLElement, snapshot: RecordObjectSnapshot,
  context: FeatureContext, state: EditorState, options: RenderOptions, owner: AuxiliaryOwner,
): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordObjectTitle', 'Record Object JSON'));
  appendText(section, 'p', t('recordObjectNote', 'Edit only the bounded body fields shown below. Review the explicit diff before any write.'), 'muted');
  const textarea = document.createElement('textarea'); textarea.dataset.testid = 'record-object-json'; textarea.rows = 14; textarea.value = state.recordObjectJson ?? buildRecordObjectDraft(snapshot);
  const jsonLabel = document.createElement('label'); jsonLabel.textContent = t('recordEditorJsonDraftLabel', 'Body-field JSON draft'); jsonLabel.append(textarea); section.append(jsonLabel);
  const review = document.createElement('button'); review.type = 'button'; review.dataset.testid = 'record-object-review'; review.textContent = t('recordObjectReview', 'Review JSON changes'); section.append(review);
  const preview = document.createElement('div'); section.append(preview);
  const apply = document.createElement('button'); apply.type = 'button'; apply.dataset.testid = 'record-object-apply'; apply.textContent = t('recordObjectApply', 'Apply reviewed JSON changes'); section.append(apply);
  let composing = false;
  const updateReview = () => {
    preview.replaceChildren(); apply.hidden = !state.recordObjectReviewed; if (apply.getAttribute('aria-busy') !== 'true') apply.disabled = composing || !state.recordObjectReviewed;
    if (!state.recordObjectReviewed) return;
    const draft = parseRecordObjectDraft(snapshot, textarea.value, context.url);
    if (draft.error) { appendText(preview, 'p', draft.error, 'error'); apply.disabled = true; return; }
    if (!draft.operations.length) { appendText(preview, 'p', t('recordObjectNoChanges', 'The JSON draft has no field changes.'), 'muted'); apply.disabled = true; return; }
    for (const operation of draft.operations) appendText(preview, 'p', formatRecordWriteDiff(operation), 'diff');
  };
  const changed = () => { state.recordObjectJson = textarea.value; state.recordObjectReviewed = false; owner.changed(); updateReview(); };
  textarea.addEventListener('input', changed); textarea.addEventListener('compositionstart', () => { composing = true; owner.composition(textarea, true); changed(); }); textarea.addEventListener('compositionend', () => { composing = false; owner.composition(textarea, false); changed(); });
  review.addEventListener('click', () => { if (composing) return; state.recordObjectJson = textarea.value; state.recordObjectReviewed = true; owner.changed(); updateReview(); });
  updateReview();
  apply.addEventListener('click', () => {
    if (composing || !state.recordObjectReviewed) return;
    const draft = parseRecordObjectDraft(snapshot, textarea.value, context.url); if (draft.error || !draft.operations.length) return;
    const template: RecordValueTemplate = { id: 'record-object', name: 'Record Object JSON', createdAt: new Date().toISOString(), recordType: snapshot.type, fields: draft.operations.filter((operation): operation is Extract<RecordWriteOperation, { kind: 'bodyField' }> => operation.kind === 'bodyField').map((operation) => ({ fieldId: operation.fieldId, afterValue: operation.afterValue })) };
    void applyAuxiliaryOperations(section, apply, owner, container, snapshot, context, state, options, draft.operations,
      { actionId: 'apply-record-object-json', operations: draft.operations },
      (status, error, paths, timestamp) => buildTemplateAuditEntry(snapshot, template, status, context.url, error, paths, timestamp, options.pageDocument), t('recordAuxJsonApplied', 'Reviewed JSON changes applied.'));
  });
}

function renderNavigationHelperSection(section: HTMLElement, contextUrl: string): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordEditorNavigationTitle', 'Create, copy, and edit helpers'));
  appendText(section, 'p', t('recordEditorNavigationHelp', 'These helpers only navigate to native NetSuite pages; they do not submit or save records.'), 'muted');
  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  const links: Array<[string, string, string]> = [
    ['record-helper-edit', t('recordEditorOpenEdit', 'Open Edit mode'), buildRecordEditModeUrl(contextUrl)],
    ['record-helper-create', t('recordEditorOpenCreate', 'Open Create helper'), buildRecordCreateUrl(contextUrl)],
    ['record-helper-copy', t('recordEditorOpenCopy', 'Open Copy helper'), buildRecordCopyUrl(contextUrl)],
  ];
  for (const [testId, label, href] of links) {
    const anchor = document.createElement('a');
    anchor.dataset.testid = testId;
    anchor.href = href;
    anchor.rel = 'noreferrer';
    anchor.textContent = label;
    toolbar.append(anchor);
  }
  section.append(toolbar);
}

export function isCurrentNativeDeleteRecord(
  snapshot: RecordObjectSnapshot,
  contextUrl: string,
  currentUrl = location.href,
  pageWindow: Window = window,
): boolean {
  try {
    const expected = new URL(contextUrl, currentUrl);
    const current = new URL(currentUrl, contextUrl);
    if (current.origin !== expected.origin || current.pathname !== expected.pathname) return false;
    if (!snapshot.id || getRecordIdFromUrl(current.href) !== snapshot.id) return false;
    const expectedId = getRecordIdFromUrl(expected.href);
    if (expectedId && expectedId !== snapshot.id) return false;

    const runtime = pageWindow as Window & {
      nlapiGetRecordId?: () => unknown;
      nlapiGetRecordType?: () => unknown;
    };
    if (typeof runtime.nlapiGetRecordId === 'function' &&
      String(runtime.nlapiGetRecordId() ?? '') !== snapshot.id) return false;
    if (snapshot.type && typeof runtime.nlapiGetRecordType === 'function' &&
      String(runtime.nlapiGetRecordType() ?? '') !== snapshot.type) return false;
    return true;
  } catch {
    return false;
  }
}

interface NativeDeleteControlSnapshot {
  control: HTMLElement;
  fingerprint: string;
  form: HTMLFormElement | null;
  onClick: HTMLElement['onclick'];
  onSubmit: HTMLFormElement['onsubmit'] | null;
}

function nativeDeleteControlFingerprint(control: HTMLElement): string {
  const form = control.tagName === 'BUTTON' || control.tagName === 'INPUT'
    ? (control as HTMLButtonElement | HTMLInputElement).form
    : control.closest<HTMLFormElement>('form');
  return [
    control.tagName,
    control.id,
    control.getAttribute('name') ?? '',
    control.getAttribute('type') ?? '',
    control.tagName === 'INPUT' ? (control as HTMLInputElement).value : control.textContent ?? '',
    control.getAttribute('href') ?? '',
    control.getAttribute('role') ?? '',
    control.getAttribute('aria-label') ?? '',
    control.getAttribute('title') ?? '',
    control.getAttribute('form') ?? '',
    control.getAttribute('formaction') ?? '',
    control.getAttribute('formmethod') ?? '',
    control.getAttribute('formtarget') ?? '',
    control.getAttribute('formenctype') ?? '',
    control.hasAttribute('formnovalidate') ? 'formnovalidate' : '',
    control.getAttribute('onclick') ?? '',
    control.getAttribute('data-action') ?? '',
    control.getAttribute('data-command') ?? '',
    form?.id ?? '',
    form?.getAttribute('name') ?? '',
    form?.getAttribute('action') ?? '',
    form?.action ?? '',
    form?.getAttribute('method') ?? '',
    form?.getAttribute('target') ?? '',
    form?.getAttribute('onsubmit') ?? '',
  ].join('\u0000');
}

function snapshotNativeDeleteControl(control: HTMLElement): NativeDeleteControlSnapshot {
  const form = control.tagName === 'BUTTON' || control.tagName === 'INPUT'
    ? (control as HTMLButtonElement | HTMLInputElement).form
    : control.closest<HTMLFormElement>('form');
  return {
    control,
    fingerprint: nativeDeleteControlFingerprint(control),
    form,
    onClick: control.onclick,
    onSubmit: form?.onsubmit ?? null,
  };
}

function revalidateNativeDeleteControl(
  snapshot: RecordObjectSnapshot,
  contextUrl: string,
  expected: NativeDeleteControlSnapshot,
  pageDocument: Document = document,
  currentUrl = location.href,
  pageWindow: Window = window,
): HTMLElement | undefined {
  if (!isCurrentNativeDeleteRecord(snapshot, contextUrl, currentUrl, pageWindow)) return undefined;
  const control = findVisibleNativeRecordAction('delete', pageDocument);
  if (
    control !== expected.control ||
    !control.isConnected ||
    control.onclick !== expected.onClick ||
    nativeDeleteControlFingerprint(control) !== expected.fingerprint
  ) return undefined;
  const form = control.tagName === 'BUTTON' || control.tagName === 'INPUT'
    ? (control as HTMLButtonElement | HTMLInputElement).form
    : control.closest<HTMLFormElement>('form');
  if (form !== expected.form || (form?.onsubmit ?? null) !== expected.onSubmit) return undefined;
  return control;
}


function renderNativeRecordActionsSection(
  section: HTMLElement,
  snapshot: RecordObjectSnapshot,
  contextUrl: string,
  options: RenderOptions,
): void {
  const document = section.ownerDocument;
  const pageDocument = options.pageDocument ?? document;
  const hostWindow = options.hostWindow ?? pageDocument.defaultView ?? window;
  appendText(section, 'h3', t('recordNativeActionsTitle', 'Visible native record actions'));
  appendText(section, 'p', t('recordNativeActionsSummary', 'RaccoDeck delegates only to visible, enabled NetSuite controls on this record. It does not reconstruct actions or use hidden APIs.'), 'muted');
  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  for (const [kind, label] of [
    ['view', t('recordNativeView', 'Delegate native View')],
    ['edit', t('recordNativeEdit', 'Delegate native Edit')],
    ['copy', t('recordNativeCopy', 'Delegate native Make Copy')],
    ['print', t('recordNativePrint', 'Delegate native Print')],
  ] as const) {
    const control = findVisibleNativeRecordAction(kind, pageDocument);
    if (!control) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => delegateVisibleNativeRecordAction(kind, control));
    toolbar.append(button);
  }
  if (toolbar.childElementCount) section.append(toolbar);

  const deleteControl = findVisibleNativeRecordAction('delete', pageDocument);
  if (!deleteControl || !snapshot.id) return;
  const warning = appendText(section, 'p', t('recordNativeDeleteWarning', 'Native Delete can permanently remove the current record. RaccoDeck delegates only the visible NetSuite Delete control after a direct click.'), 'warning');
  const deleteButton = document.createElement('button');
  deleteButton.type = 'button';
  deleteButton.dataset.testid = 'record-native-delete';
  deleteButton.textContent = t('recordNativeDelete', 'Delegate native Delete');
  const status = document.createElement('p');
  status.className = 'muted';
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  const actionOwnerIsCurrent = (expectedRole: string | undefined): boolean => {
    const actionRoot = section.closest<HTMLElement>('.nsp-record-editor');
    return actionRoot !== null &&
      actionRoot.parentElement !== null &&
      section.parentElement === actionRoot &&
      deleteButton.parentElement === section &&
      isCurrentNativeDeleteRecord(snapshot, contextUrl, hostWindow.location.href, pageDocument.defaultView ?? hostWindow) &&
      buildFeatureExclusionContext(contextUrl, pageDocument).role === expectedRole;
  };
  deleteButton.addEventListener('click', async () => {
    deleteButton.disabled = true;
    const expectedRole = buildFeatureExclusionContext(contextUrl, pageDocument).role;
    const controlSnapshot = snapshotNativeDeleteControl(deleteControl);
    const timestamp = new Date().toISOString();
    const operation: Extract<RecordWriteOperation, { kind: 'recordDelete' }> = {
      kind: 'recordDelete',
      recordId: snapshot.id || '',
      recordType: snapshot.type || '',
      url: contextUrl,
    };
    const auditEntry = buildAuditEntry(operation, 'blocked', contextUrl, undefined, undefined, timestamp, pageDocument);
    const auditDetails: RecordHighRiskAuditDetails = {
      actionId: 'delegate-native-delete',
      operations: [operation],
    };
    let intent: HighRiskAuditEntryV2;
    try {
      intent = await beginRecordAudit(options, auditEntry, contextUrl, auditDetails);
    } catch {
      status.textContent = t('recordNativeDeleteAuditFailed', 'Native Delete was not delegated because its local intent audit could not be recorded.');
      deleteButton.disabled = false;
      return;
    }

    let currentControl = actionOwnerIsCurrent(expectedRole)
      ? revalidateNativeDeleteControl(snapshot, contextUrl, controlSnapshot, pageDocument, hostWindow.location.href, pageDocument.defaultView ?? hostWindow)
      : undefined;
    if (!currentControl) {
      const blockedInput = buildRecordHighRiskAuditInput(auditEntry, contextUrl, 'blocked', auditDetails, pageDocument);
      try {
        await (options.completeHighRiskAction ?? completeHighRiskAction)(intent, {
          result: blockedInput.result,
          safeguards: blockedInput.safeguards,
          status: 'blocked',
        });
      } catch {
        // The durable intent still documents the unobserved attempt.
      }
      status.textContent = t('recordNativeDeleteStale', 'Native Delete was blocked because the page, record, or visible Delete control changed.');
      deleteButton.disabled = false;
      return;
    }

    const delegatedInput = buildRecordHighRiskAuditInput(auditEntry, contextUrl, 'delegated-unobservable', auditDetails, pageDocument);
    let authorized: HighRiskAuditEntryV2;
    try {
      authorized = await (options.authorizeHighRiskDelegation ?? authorizeHighRiskDelegation)(intent, {
        result: 'Native Delete delegation authorized; execution outcome pending.',
        safeguards: delegatedInput.safeguards,
      });
    } catch {
      const blockedInput = buildRecordHighRiskAuditInput(auditEntry, contextUrl, 'blocked', auditDetails, pageDocument);
      await (options.completeHighRiskAction ?? completeHighRiskAction)(intent, {
        result: blockedInput.result,
        safeguards: blockedInput.safeguards,
        status: 'blocked',
      }).catch(() => undefined);
      status.textContent = t('recordNativeDeleteAuditFailed', 'Native Delete was not delegated because its authorization could not be recorded.');
      deleteButton.disabled = false;
      return;
    }

    // No asynchronous work is allowed between this final identity check and
    // the native click.
    currentControl = actionOwnerIsCurrent(expectedRole)
      ? revalidateNativeDeleteControl(snapshot, contextUrl, controlSnapshot, pageDocument, hostWindow.location.href, pageDocument.defaultView ?? hostWindow)
      : undefined;
    if (!currentControl) {
      const blockedInput = buildRecordHighRiskAuditInput(auditEntry, contextUrl, 'blocked', auditDetails, pageDocument);
      try {
        await (options.completeHighRiskAction ?? completeHighRiskAction)(authorized, {
          result: blockedInput.result,
          safeguards: blockedInput.safeguards,
          status: 'blocked',
        });
      } catch {
        // The durable authorization still records that no observable effect followed.
      }
      status.textContent = t('recordNativeDeleteStale', 'Native Delete was blocked because the page, record, or visible Delete control changed.');
      deleteButton.disabled = false;
      return;
    }
    try {
      // Do not use the generic helper here: it emits a public pre-click event.
      currentControl.click();
    } catch {
      const errorInput = buildRecordHighRiskAuditInput(auditEntry, contextUrl, 'error', auditDetails, pageDocument);
      await (options.completeHighRiskAction ?? completeHighRiskAction)(authorized, {
        result: errorInput.result,
        safeguards: errorInput.safeguards,
        status: 'error',
      }).catch(() => undefined);
      status.textContent = t('recordNativeDeleteClickFailed', 'Native Delete was not delegated because the native control failed.');
      deleteButton.disabled = false;
      return;
    }
    status.textContent = t('recordNativeDeleteDelegated', 'Native Delete delegation started. NetSuite may navigate before its result is visible.');
    try {
      await (options.completeHighRiskAction ?? completeHighRiskAction)(authorized, {
        result: delegatedInput.result,
        safeguards: delegatedInput.safeguards,
        status: 'delegated-unobservable',
      });
    } catch {
      status.textContent = t(
        'recordNativeDeleteAuditPending',
        'Native Delete delegation started, but its terminal audit could not be recorded.',
      );
    }
  });
  section.append(warning, deleteButton, status);
}
function renderDisposableCleanupSection(
  section: HTMLElement,
  container: HTMLElement,
  snapshot: RecordObjectSnapshot,
  context: FeatureContext,
  state: EditorState,
  markerEvidence: DisposableMarkerEvidence | undefined,
  options: RenderOptions,
  owner: AuxiliaryOwner,
): void {
  const document = section.ownerDocument;
  appendText(section, 'h3', t('recordEditorCleanupTitle', 'Disposable record cleanup'));
  if (!markerEvidence) {
    appendText(section, 'p', t('recordEditorCleanupUnavailable', 'No disposable UAT marker was found in memo/comment fields. This cleanup action remains unavailable.'), 'warning');
    return;
  }
  appendText(section, 'p', `${t('recordEditorMarker', 'Marker')} ${markerEvidence.marker} ${t('recordEditorMarkerFoundIn', 'found in')} ${markerEvidence.fieldId}.`, 'muted');

  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.testid = 'record-delete-apply';
  button.textContent = t('recordEditorDelete', 'Delete record');
  button.disabled = !snapshot.id;
  const status = appendText(section, 'p', '', 'muted');
  status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  button.addEventListener('click', async () => {
    if (button.disabled || !owner.isCurrent()) return;
    const release = owner.acquire(); if (!release) return;
    const revision = owner.revision();
    const current = () => owner.isCurrent() && owner.revision() === revision;
    const operation = buildRecordDeleteOperation(snapshot, markerEvidence, context.url || location.href);
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const auditTimestamp = new Date().toISOString();
    const auditDetails: RecordHighRiskAuditDetails = {
      actionId: 'delete-disposable-record',
      marker: markerEvidence.marker,
      operations: [operation],
    };
    const pendingAuditEntry = buildAuditEntry(
      operation,
      'blocked',
      context.url || location.href,
      undefined,
      undefined,
      auditTimestamp,
      options.pageDocument,
    );
    let intent: HighRiskAuditEntryV2;
    let dispatched = false;
    const nativeAction = prepareNativeRecordAction(options, owner, context, current, pendingAuditEntry, auditDetails, markerEvidence.fieldId);
    try {
      try {
        intent = await beginRecordAudit(options, pendingAuditEntry, context.url || location.href, auditDetails);
      } catch {
        if (owner.isCurrent()) status.textContent = t('recordEditorDeleteIntentFailed', 'Record deletion not started because its audit intent could not be stored.');
        return;
      }
      if (!current()) {
        const persisted = await completeRecordAudit(options, intent, pendingAuditEntry, context.url, 'blocked', auditDetails);
        if (owner.isCurrent()) status.textContent = `${t('recordEditorDeleteStale', 'The panel, target, or draft changed; record deletion was not started.')}${persisted ? '' : ` ${t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.')}`}`;
        return;
      }
      let result: Awaited<ReturnType<typeof runRecordWriteOperation>>;
      try {
        dispatched = true;
        result = await nativeAction.run(operation, intent, 0);
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
      const auditEntry = buildAuditEntry(
        operation,
        result.ok ? 'success' : 'error',
        context.url || location.href,
        result.ok ? undefined : result.error,
        getResultCapabilityPath(result),
        auditTimestamp,
        options.pageDocument,
      );
      const persisted = await completeRecordAudit(
        options,
        intent,
        auditEntry,
        context.url || location.href,
        getHighRiskStatusForWrite(auditEntry.status, result.ok ? undefined : result.error),
        auditDetails,
      );
      if (!owner.isCurrent()) return;
      status.textContent = result.ok
        ? t('recordEditorDeleted', 'Disposable record deleted. Close this tab or navigate away.')
        : `${result.error} ${t('recordAuxRequestUnknown', 'The failed native request may have partial effects; no rollback was performed.')}`;
      if (!persisted) status.textContent += ` ${t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.')}`;
      status.className = persisted && result.ok ? 'success' : 'warning';
    } finally {
      nativeAction.revoke();
      release();
      if (owner.isCurrent()) { button.removeAttribute('aria-busy'); button.disabled = dispatched || !snapshot.id; }
    }
  });
  section.append(button);
}

function getDefaultState(snapshot: RecordObjectSnapshot, state: EditorState): Required<Pick<EditorState, 'bodyFieldId' | 'draftMode' | 'line' | 'selectedSublistFieldId' | 'selectedSublistId'>> & EditorState {
  const firstSublist = snapshot.sublists[0];
  const firstField = firstSublist?.fields[0];
  return {
    ...state,
    bodyFieldId: state.bodyFieldId || snapshot.fields[0]?.id || '',
    draftMode: state.draftMode || 'bodyField',
    line: state.line ?? 0,
    selectedSublistFieldId: state.selectedSublistFieldId || firstField || '',
    selectedSublistId: state.selectedSublistId || firstSublist?.id || '',
  };
}

function getLaunchFieldState(snapshot: RecordObjectSnapshot, context: FeatureContext, state: EditorState): EditorState {
  if (state.bodyFieldId || state.draftMode || state.selectedSublistId) return state;
  const initialFieldId = typeof context.settings?.initialFieldId === 'string'
    ? context.settings.initialFieldId
    : '';
  if (!initialFieldId) return state;
  const field = snapshot.fields.find((candidate) => candidate.id === initialFieldId);
  if (!field) return state;
  const initialAfterValue = typeof context.settings?.initialAfterValue === 'string'
    ? context.settings.initialAfterValue
    : normalizeValue(field.value);
  return {
    ...state,
    afterValue: state.afterValue ?? initialAfterValue,
    bodyFieldId: field.id,
    draftMode: 'bodyField',
  };
}

function buildOperation(snapshot: RecordObjectSnapshot, state: EditorState, url: string): RecordWriteOperation | undefined {
  const resolved = getDefaultState(snapshot, state);
  const afterValue = normalizeValue(state.afterValue);
  if (resolved.draftMode === 'bodyField') {
    if (!resolved.bodyFieldId) return undefined;
    return buildBodyFieldOperation(snapshot, resolved.bodyFieldId, afterValue, url);
  }

  if (!resolved.selectedSublistId || !resolved.selectedSublistFieldId) return undefined;
  return buildSublistFieldOperation(
    snapshot,
    resolved.selectedSublistId,
    resolved.line,
    resolved.selectedSublistFieldId,
    afterValue,
    url,
  );
}

export function renderRecordEditorPowerModePanel(
  container: HTMLElement,
  snapshot: BridgeResult<RecordObjectSnapshot>,
  context: FeatureContext,
  state: EditorState = {},
  options: RenderOptions = {},
): void {
  const document = container.ownerDocument;
  const pageDocument = context.uiAdapter?.contentDocument ?? document;
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const hostWindow = hostDocument.defaultView ?? document.defaultView ?? window;
  const pageUrl = context.url || hostWindow.location.href;
  context = { ...context, url: pageUrl };
  options = { ...options, hostWindow, pageDocument, pageUrl };
  const root = document.createElement('div');
  root.className = 'nsp-record-editor nsp-rds-scope';
  let panelSession: ReturnType<typeof createInspectionPanelSession>;
  let draftRevision = 0;
  const panelRole = buildFeatureExclusionContext(pageUrl, pageDocument).role;
  const panelIsCurrent = () => Boolean(panelSession?.isCurrent()
    && buildFeatureExclusionContext(pageUrl, pageDocument).role === panelRole);
  const documentsCurrent = captureDocumentOwnership([document, hostDocument, pageDocument]);
  let auxiliaryBusy = false;
  const auxiliaryComposition = new Set<HTMLElement>();
  const auxiliaryOwner: AuxiliaryOwner = {
    root,
    isCurrent: () => { const current = documentsCurrent() && panelIsCurrent(); if (!current) panelSession?.dispose(); return current; },
    revision: () => draftRevision,
    changed: () => { draftRevision++; },
    composition: (control, active) => { if (active) auxiliaryComposition.add(control); else auxiliaryComposition.delete(control); draftRevision++; },
    acquire: () => { if (auxiliaryBusy || composing || auxiliaryComposition.size) return undefined; auxiliaryBusy = true; let released = false; return () => { if (!released) { released = true; auxiliaryBusy = false; } }; },
  };
  renderStyle(root);

  const recordEditorEnabled = options.recordEditorEnabled ?? true;
  const summary = getRecordSummary(snapshot, context.url || location.href);

  const summarySection = document.createElement('section');
  appendText(summarySection, 'h3', t('recordEditorSummaryTitle', 'Record summary'));
  appendText(summarySection, 'p', `${summary.type || t('recordEditorUnknownType', '(unknown type)')} ${summary.id || t('recordEditorUnknownId', '(unknown id)')}`);
  appendText(summarySection, 'p', t('recordEditorSummaryHelp', 'Every mutation is explicit, scoped to the current record, and audited locally.'), 'muted');
  root.appendChild(summarySection);

  if (!recordEditorEnabled) {
    appendLockedState(root);
    const audit = document.createElement('section');
    appendAudit(audit, options.auditEntries ?? []);
    root.appendChild(audit);
    container.textContent = '';
    container.appendChild(root);
    return;
  }

  if (!snapshot.ok) {
    const error = document.createElement('section');
    appendText(error, 'h3', t('recordEditorSnapshotUnavailable', 'Snapshot unavailable'));
    appendText(error, 'p', snapshot.error, 'error');
    root.appendChild(error);
    container.textContent = '';
    container.appendChild(root);
    return;
  }

  const snapshotData = snapshot.data;
  state = getLaunchFieldState(snapshotData, context, state);
  const markerEvidence = findDisposableMarkerEvidence(snapshotData.fields);
  const resolved = getDefaultState(snapshotData, state);
  const selectedSublist = snapshotData.sublists.find((sublist) => sublist.id === resolved.selectedSublistId) ?? snapshotData.sublists[0];
  const selectedSublistFieldId = selectedSublist?.fields.includes(resolved.selectedSublistFieldId)
    ? resolved.selectedSublistFieldId
    : selectedSublist?.fields[0] || '';
  const selectedLine = Math.max(0, Math.min(resolved.line, Math.max(0, (selectedSublist?.rows.length ?? 1) - 1)));
  const draftState: EditorState = {
    ...resolved,
    selectedSublistFieldId,
    selectedSublistId: selectedSublist?.id ?? '',
    line: selectedLine,
  };
  let operation = buildOperation(snapshotData, draftState, context.url || location.href);
  let composing = false;

  const editor = document.createElement('section');
  appendText(editor, 'h3', t('recordEditorDraftTitle', 'Draft change'));
  const grid = document.createElement('div');
  grid.className = 'grid';

  const modeLabel = document.createElement('label');
  modeLabel.textContent = t('recordEditorTarget', 'Target');
  const modeSelect = document.createElement('select');
  modeSelect.dataset.testid = 'record-editor-mode';
  for (const [value, label] of [['bodyField', t('recordEditorBodyField', 'Body field')], ['sublistField', t('recordEditorSublistField', 'Sublist field')]] as const) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    modeSelect.appendChild(option);
  }
  modeSelect.value = resolved.draftMode;
  modeSelect.addEventListener('change', () =>
    renderRecordEditorPowerModePanel(container, snapshot, context, { ...draftState, draftMode: modeSelect.value as DraftMode }, options),
  );
  modeLabel.appendChild(modeSelect);
  grid.appendChild(modeLabel);

  if (resolved.draftMode === 'bodyField') {
    const fieldLabel = document.createElement('label');
    fieldLabel.textContent = t('recordEditorField', 'Field');
    const fieldSelect = document.createElement('select');
    fieldSelect.dataset.testid = 'record-editor-body-field';
    for (const field of snapshotData.fields) {
      const option = document.createElement('option');
      option.value = field.id;
      option.textContent = `${field.id} (${makeAuditValuePreview(field.value)})`;
      fieldSelect.appendChild(option);
    }
    fieldSelect.value = resolved.bodyFieldId;
    fieldSelect.addEventListener('change', () =>
      renderRecordEditorPowerModePanel(container, snapshot, context, { ...draftState, bodyFieldId: fieldSelect.value, afterValue: '' }, options),
    );
    fieldLabel.appendChild(fieldSelect);
    grid.appendChild(fieldLabel);
  } else {
    const sublistLabel = document.createElement('label');
    sublistLabel.textContent = t('recordEditorSublist', 'Sublist');
    const sublistSelect = document.createElement('select');
    sublistSelect.dataset.testid = 'record-editor-sublist';
    for (const sublist of snapshotData.sublists) {
      const option = document.createElement('option');
      option.value = sublist.id;
      option.textContent = `${sublist.id} (${sublist.lineCount} ${t('recordEditorLinesCount', 'lines')})`;
      sublistSelect.appendChild(option);
    }
    sublistSelect.value = selectedSublist?.id ?? '';
    sublistSelect.addEventListener('change', () =>
      renderRecordEditorPowerModePanel(container, snapshot, context, {
        ...draftState,
        selectedSublistId: sublistSelect.value,
        selectedSublistFieldId: '',
        line: 0,
      }, options),
    );
    sublistLabel.appendChild(sublistSelect);
    grid.appendChild(sublistLabel);

    const lineLabel = document.createElement('label');
    lineLabel.textContent = t('recordEditorLine', 'Line');
    const lineSelect = document.createElement('select');
    lineSelect.dataset.testid = 'record-editor-line';
    for (const row of selectedSublist?.rows ?? []) {
      const option = document.createElement('option');
      option.value = String(row.line);
      option.textContent = String(row.line + 1);
      lineSelect.appendChild(option);
    }
    lineSelect.value = String(selectedLine);
    lineSelect.addEventListener('change', () =>
      renderRecordEditorPowerModePanel(container, snapshot, context, { ...draftState, line: Number(lineSelect.value) }, options),
    );
    lineLabel.appendChild(lineSelect);
    grid.appendChild(lineLabel);

    const fieldLabel = document.createElement('label');
    fieldLabel.textContent = t('recordEditorColumn', 'Column');
    const fieldSelect = document.createElement('select');
    fieldSelect.dataset.testid = 'record-editor-sublist-field';
    for (const fieldId of selectedSublist?.fields ?? []) {
      const option = document.createElement('option');
      option.value = fieldId;
      option.textContent = fieldId;
      fieldSelect.appendChild(option);
    }
    fieldSelect.value = selectedSublistFieldId;
    fieldSelect.addEventListener('change', () =>
      renderRecordEditorPowerModePanel(container, snapshot, context, { ...draftState, selectedSublistFieldId: fieldSelect.value }, options),
    );
    fieldLabel.appendChild(fieldSelect);
    grid.appendChild(fieldLabel);
  }

  const afterLabel = document.createElement('label');
  afterLabel.textContent = t('recordEditorNewValue', 'New value');
  const afterInput = document.createElement('input');
  afterInput.dataset.testid = 'record-editor-after-value';
  afterInput.value = state.afterValue ?? '';
  const updateDraft = () => {
    draftRevision += 1;
    draftState.afterValue = afterInput.value;
    operation = buildOperation(snapshotData, draftState, context.url || location.href);
    diff.textContent = operation ? formatRecordWriteDiff(operation) : '';
    diff.hidden = !operation;
    if (apply.getAttribute('aria-busy') !== 'true') apply.disabled = composing || !operation;
    if (cancel.getAttribute('aria-busy') !== 'true') cancel.disabled = composing || !operation;
  };
  afterInput.addEventListener('input', updateDraft);
  afterInput.addEventListener('compositionstart', () => { composing = true; updateDraft(); });
  afterInput.addEventListener('compositionend', () => { composing = false; updateDraft(); });
  afterLabel.appendChild(afterInput);
  grid.appendChild(afterLabel);
  editor.appendChild(grid);

  const diff = document.createElement('p');
  diff.className = 'diff'; diff.textContent = operation ? formatRecordWriteDiff(operation) : ''; diff.hidden = !operation;
  editor.append(diff);
  root.appendChild(editor);

  const recordObject = document.createElement('section');
  renderRecordObjectSection(recordObject, container, snapshotData, context, draftState, options, auxiliaryOwner);
  root.appendChild(recordObject);

  const actions = document.createElement('section');
  appendText(actions, 'h3', t('recordEditorApplyTitle', 'Apply draft'));
  appendText(actions, 'p', t('recordEditorApplyHelp', 'The explicit target and before/after values above are sent through the scoped write runner.'), 'muted');
  const completionStatus = appendText(actions, 'p', '', 'muted');
  completionStatus.setAttribute('role', 'status'); completionStatus.setAttribute('aria-live', 'polite'); completionStatus.setAttribute('aria-atomic', 'true');
  const publishCompletion = (text: string, warning = false) => {
    if (!auxiliaryOwner.isCurrent()) return;
    completionStatus.textContent = text;
    completionStatus.className = warning ? 'warning' : 'muted';
  };
  let mainNativePending = false;
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.dataset.testid = 'record-editor-apply';
  apply.textContent = t('recordEditorApply', 'Apply change');
  apply.disabled = !operation;
  const applyDraft = async (operation: RecordWriteOperation) => {
    if (apply.disabled || composing || !auxiliaryOwner.isCurrent()) return;
    const release = auxiliaryOwner.acquire(); if (!release) return;
    const capturedRevision = draftRevision;
    const current = () => auxiliaryOwner.isCurrent() && draftRevision === capturedRevision;
    apply.disabled = true;
    apply.setAttribute('aria-busy', 'true');
    apply.textContent = t('recordEditorApplying', 'Applying...');
    const refreshSnapshot = options.onSnapshotRefresh ?? readRecordObjectSnapshot;
    const auditTimestamp = new Date().toISOString();
    const auditDetails: RecordHighRiskAuditDetails = {
      actionId: operation.kind === 'bodyField' ? 'apply-body-field' : 'apply-sublist-field',
      operations: [operation],
    };
    const pendingAuditEntry = buildAuditEntry(
      operation,
      'blocked',
      context.url || location.href,
      undefined,
      undefined,
      auditTimestamp,
      options.pageDocument,
    );
    let intent: HighRiskAuditEntryV2;
    const nativeAction = prepareNativeRecordAction(options, auxiliaryOwner, context, current, pendingAuditEntry, auditDetails);
    try {
      try {
        intent = await beginRecordAudit(options, pendingAuditEntry, context.url || location.href, auditDetails);
      } catch {
        publishCompletion(t('recordEditorIntentFailed', 'Change not started because its audit intent could not be stored.'), true);
        return;
      }
      if (!current()) {
        const persisted = await completeRecordAudit(options, intent, pendingAuditEntry, pageUrl, 'blocked', auditDetails);
        publishCompletion(`${t('recordEditorApplyStale', 'The panel, target, or draft changed; this captured write was not started.')}${persisted ? '' : ` ${t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.')}`}`, true);
        return;
      }
      let result: Awaited<ReturnType<typeof runRecordWriteOperation>>;
      try {
        mainNativePending = true;
        result = await nativeAction.run(operation, intent, 0);
      } catch (error) {
        result = { ok: false, error: error instanceof Error ? error.message : String(error) };
      } finally {
        mainNativePending = false;
      }

      const auditEntry = buildAuditEntry(
        operation,
        result.ok ? 'success' : 'error',
        context.url || location.href,
        result.ok ? undefined : result.error,
        getResultCapabilityPath(result),
        auditTimestamp,
        options.pageDocument,
      );
      const persisted = await completeRecordAudit(
        options,
        intent,
        auditEntry,
        context.url || location.href,
        getHighRiskStatusForWrite(auditEntry.status, result.ok ? undefined : result.error),
        auditDetails,
      );
      let resultText = result.ok ? t('recordEditorChangeApplied', 'Change applied.') : `${result.error} ${t('recordAuxRequestUnknown', 'The failed native request may have partial effects; no rollback was performed.')}`;
      if (!persisted) resultText += ` ${t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.')}`;
      publishCompletion(resultText, !persisted || !result.ok);
      if (!current() || !persisted) return;
      if (!result.ok) {
        return;
      }
      let refreshed: BridgeResult<RecordObjectSnapshot>;
      try { refreshed = await refreshSnapshot(
        { fieldLimit: FIELD_LIMIT, sublistFieldLimit: SUBLIST_FIELD_LIMIT, sublistLineLimit: SUBLIST_LINE_LIMIT },
        12000,
      ); } catch {
        publishCompletion(`${resultText} ${t('recordAuxRefreshFailed', 'Snapshot refresh failed; completed effects and drafts are retained.')}`, true);
        return;
      }
      if (!current()) return;
      if (!refreshed.ok || refreshed.data.id !== snapshotData.id || refreshed.data.type !== snapshotData.type) {
        publishCompletion(`${resultText} ${t('recordAuxRefreshFailed', 'Snapshot refresh failed; completed effects and drafts are retained.')}`, true);
        return;
      }
      renderRecordEditorPowerModePanel(container, refreshed, context, { ...draftState, afterValue: '' }, {
        ...options,
        auditEntries: prependVisibleAuditEntry(options, auditEntry),
        statusText: t('recordEditorAppliedRefreshed', 'Change applied. Snapshot refreshed.'),
        statusTone: 'success',
      });
    } finally {
      nativeAction.revoke();
      release();
      if (auxiliaryOwner.isCurrent()) { apply.removeAttribute('aria-busy'); apply.textContent = t('recordEditorApply', 'Apply change'); apply.disabled = composing || !buildOperation(snapshotData, draftState, pageUrl); }
    }
  };
  apply.addEventListener('click', () => { if (operation) void applyDraft(operation); });
  actions.appendChild(apply);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.dataset.testid = 'record-editor-cancel';
  cancel.textContent = t('recordEditorCancel', 'Cancel draft');
  cancel.disabled = !operation;
  const cancelDraft = async (operation: RecordWriteOperation) => {
    if (cancel.disabled || composing || !auxiliaryOwner.isCurrent()) return;
    const capturedRevision = draftRevision;
    const pendingNative = mainNativePending;
    cancel.disabled = true; cancel.setAttribute('aria-busy', 'true');
    const auditEntry = buildAuditEntry(operation, 'blocked', context.url || location.href, undefined, undefined, undefined, options.pageDocument);
    const auditDetails: RecordHighRiskAuditDetails = {
      actionId: operation.kind === 'bodyField' ? 'cancel-body-field' : 'cancel-sublist-field',
      dryRun: true,
      operations: [operation],
    };
    let persisted = false;
    let intentStored = false;
    try {
      const intent = await beginRecordAudit(options, auditEntry, context.url || location.href, auditDetails);
      intentStored = true;
      persisted = await completeRecordAudit(options, intent, auditEntry, context.url || location.href, 'cancelled', auditDetails);
    } catch {
      // Cancelling has no side effect and must remain available if local audit storage is unavailable.
    }
    if (!auxiliaryOwner.isCurrent()) return;
    if (draftRevision !== capturedRevision) {
      publishCompletion(`${t('recordEditorCancelStale', 'The draft changed; the newer draft was retained.')}${persisted ? '' : ` ${t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.')}`}`, !persisted);
      cancel.removeAttribute('aria-busy'); cancel.disabled = composing || !operation; return;
    }
    let statusText = t('recordEditorDraftCancelled', 'Draft cancelled locally.');
    if (pendingNative) statusText += ` ${t('recordEditorCancelPendingNative', 'The already dispatched native request was not cancelled or rolled back.')}`;
    if (!persisted) statusText += ` ${intentStored ? t('recordEditorAuditPending', 'The action result is retained; terminal audit pending.') : t('recordEditorCancelAuditMissing', 'The local cancellation audit intent could not be stored.')}`;
    renderRecordEditorPowerModePanel(container, snapshot, context, { ...draftState, afterValue: '' }, {
      ...options,
      auditEntries: intentStored ? prependVisibleAuditEntry(options, auditEntry) : options.auditEntries,
      statusText,
      statusTone: pendingNative || !persisted ? 'warning' : 'neutral',
    });
  };
  cancel.addEventListener('click', () => { if (operation) void cancelDraft(operation); });
  actions.appendChild(cancel);
  root.appendChild(actions);

  const templates = document.createElement('section');
  renderTemplateSection(templates, container, snapshotData, context, draftState, options, auxiliaryOwner);
  root.appendChild(templates);

  const batch = document.createElement('section');
  renderSublistBatchSection(batch, container, snapshotData, context, draftState, options, auxiliaryOwner);
  root.appendChild(batch);

  const navigation = document.createElement('section');
  renderNavigationHelperSection(navigation, context.url || location.href);
  root.appendChild(navigation);

  const nativeActions = document.createElement('section');
  renderNativeRecordActionsSection(nativeActions, snapshotData, context.url || location.href, options);
  if (nativeActions.childElementCount > 2) root.appendChild(nativeActions);

  const cleanup = document.createElement('section');
  renderDisposableCleanupSection(cleanup, container, snapshotData, context, draftState, markerEvidence, options, auxiliaryOwner);
  root.appendChild(cleanup);

  if (options.statusText) {
    const status = appendText(root, 'p', options.statusText, getStatusClass(options.statusTone));
    status.dataset.testid = 'record-editor-status';
    status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
  }

  const audit = document.createElement('section');
  appendAudit(audit, options.auditEntries ?? []);
  root.appendChild(audit);

  container.textContent = '';
  container.appendChild(root);
  panelSession = createInspectionPanelSession(root, context, 'record-editor-power-mode', () => panelSession.dispose());
}

async function render(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): Promise<void> {
  const document = container.ownerDocument;
  const placeholder = document.createElement('div'); placeholder.textContent = t('recordEditorPreparing', 'Preparing Record Editor...'); container.replaceChildren(placeholder);
  const pageDocument = context.uiAdapter?.contentDocument ?? document;
  const hostDocument = context.uiAdapter?.hostDocument ?? document;
  const documentsCurrent = captureDocumentOwnership([document, hostDocument, pageDocument]);
  const role = buildFeatureExclusionContext(context.url, pageDocument).role;
  let session: ReturnType<typeof createInspectionPanelSession>;
  session = createInspectionPanelSession(placeholder, context, 'record-editor-power-mode:preparing', () => session.dispose());
  const current = () => { const valid = documentsCurrent() && session.isCurrent() && buildFeatureExclusionContext(context.url, pageDocument).role === role; if (!valid) session.dispose(); return valid; };
  if (!current()) return;
  helpers?.setStatus(t('recordEditorChecking', 'Checking module toggle and record snapshot...'));
  try {
    const [, auditEntries, templates, snapshot] = await Promise.all([
      getFeatureToggles(), getWriteAuditLog(), getRecordValueTemplates(),
      readRecordObjectSnapshot({ fieldLimit: FIELD_LIMIT, sublistFieldLimit: SUBLIST_FIELD_LIMIT, sublistLineLimit: SUBLIST_LINE_LIMIT }, 12000),
    ]);
    if (!current()) return;
    const toggles = await getFeatureToggles();
    if (!current()) return;
    const recordEditorEnabled = isFeatureEnabled(recordEditorPowerModeManifest, toggles);
    renderRecordEditorPowerModePanel(container, snapshot, context, {}, { auditEntries, recordEditorEnabled, templates });
  } catch { if (current()) placeholder.textContent = t('recordAuxPrepareFailed', 'Record Editor could not be prepared. No changes were started.'); }
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-editor-power-mode', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context, helpers);
  },
};

export default entry;
