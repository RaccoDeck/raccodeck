import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText as appendCoreText } from '../../core/ui-kit/content';
import { escapeFormulaSafeCsv } from '../../core/utils/text';
import {
  collectNetSuiteSublistRows,
  isNetSuiteSublistVisible,
  type NetSuiteFieldKind,
  type NetSuiteFieldReference,
  type NetSuiteSublistColumnReference,
  type NetSuiteSublistRowReference,
} from '../../core/netsuite/dom-fields';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import {
  readRecordObjectSnapshot,
  type BridgeResult,
  type CurrentRecordSublistSnapshot,
  type RecordObjectSnapshot,
} from '../../core/page-bridge/page-bridge';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createRedwoodButton } from '../../core/ui-kit/redwood-primitives';
import { runRecordWriteOperation } from '../../core/page-bridge/page-write-runner';
import { sha256AuditHash } from '../../core/security/hash';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import {
  appendWriteAuditEntry,
  beginHighRiskAction,
  completeHighRiskAction,
  getLegacyWriteAuditKey as legacyWriteAuditKey,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditFinalStatusV2,
  type WriteAuditEntry,
} from '../../core/storage/write-power-mode';
import { buildBodyFieldOperation } from '../record-editor-power-mode/module.entry';

const SUBLIST_LINE_LIMIT = 100;
const SUBLIST_FIELD_LIMIT = 40;

export function buildRecordInspectorHighRiskAuditInput(
  operation: ReturnType<typeof buildBodyFieldOperation>,
  status: HighRiskAuditFinalStatusV2,
  pageUrl: string,
  timestamp: string,
  legacyKey: string,
  role?: string,
): CreateHighRiskAuditEntryV2Input {
  return {
    actionId: 'inline-edit-field',
    featureId: 'record-inspector',
    legacyWriteAuditKey: legacyKey,
    operation: 'bodyField',
    pageUrl,
    result: status === 'success'
      ? 'Inline field update completed.'
      : status === 'timeout'
        ? 'Inline field update timed out.'
        : 'Inline field update failed.',
    riskLevel: 'write',
    role,
    safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: {
        hash: sha256AuditHash(JSON.stringify({
          afterValue: operation.afterValue,
          beforeValue: operation.beforeValue,
          fieldId: operation.fieldId,
        })),
        marker: `field:${operation.fieldId}`,
      },
    },
    status,
    target: `${operation.recordType}:${operation.recordId}:${operation.fieldId}`,
    targetUrl: operation.url ?? pageUrl,
    timestamp,
  };
}

export function buildRecordInspectorWriteAuditEntry(
  operation: ReturnType<typeof buildBodyFieldOperation>,
  result: Awaited<ReturnType<typeof runRecordWriteOperation>>,
  url: string,
  timestamp = new Date().toISOString(),
): WriteAuditEntry {
  const context = getNetSuiteUrlContext(url, document);
  const status = result.ok ? 'success' as const : 'error' as const;
  return {
    account: context.accountId,
    afterPreview: sha256AuditHash(operation.afterValue),
    beforePreview: sha256AuditHash(operation.beforeValue),
    environment: context.environment,
    error: result.ok ? undefined : 'Inline field update failed.',
    fieldId: operation.fieldId,
    operation: 'bodyField',
    recordId: operation.recordId,
    recordType: operation.recordType,
    status,
    timestamp,
  };
}

interface RecordInspectorWriteDependencies {
  appendWriteAudit?: typeof appendWriteAuditEntry;
  beginHighRiskAction?: typeof beginHighRiskAction;
  completeHighRiskAction?: typeof completeHighRiskAction;
  runOperation?: typeof runRecordWriteOperation;
}

export async function runAuditedRecordInspectorWrite(
  operation: ReturnType<typeof buildBodyFieldOperation>,
  url: string,
  dependencies: RecordInspectorWriteDependencies = {},
): Promise<Awaited<ReturnType<typeof runRecordWriteOperation>>> {
  const timestamp = new Date().toISOString();
  const role = buildFeatureExclusionContext(url, document).role;
  const seedEntry = buildRecordInspectorWriteAuditEntry(
    operation,
    { ok: false, error: 'Operation pending.' },
    url,
    timestamp,
  );
  const legacyKey = legacyWriteAuditKey(seedEntry);
  const prepared = buildRecordInspectorHighRiskAuditInput(operation, 'error', url, timestamp, legacyKey, role);
  const { result: _result, status: _status, ...intentInput } = prepared;
  let intent: HighRiskAuditEntryV2;
  try {
    intent = await (dependencies.beginHighRiskAction ?? beginHighRiskAction)(intentInput);
  } catch {
    return { ok: false, error: 'Inline update was not started because its audit intent could not be stored.' };
  }

  let result: Awaited<ReturnType<typeof runRecordWriteOperation>>;
  try {
    result = await (dependencies.runOperation ?? runRecordWriteOperation)(operation, 15000);
  } catch (error) {
    result = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const writeEntry = buildRecordInspectorWriteAuditEntry(operation, result, url, timestamp);
  const highRiskStatus: HighRiskAuditFinalStatusV2 = !result.ok && /timed out|timeout/i.test(result.error ?? '')
    ? 'timeout'
    : writeEntry.status;
  const finalInput = buildRecordInspectorHighRiskAuditInput(operation, highRiskStatus, url, timestamp, legacyKey, role);
  await Promise.allSettled([
    (dependencies.appendWriteAudit ?? appendWriteAuditEntry)(writeEntry),
    (dependencies.completeHighRiskAction ?? completeHighRiskAction)(intent, {
      legacyWriteAuditKey: legacyKey,
      result: finalInput.result,
      safeguards: finalInput.safeguards,
      status: highRiskStatus,
    }),
  ]);
  return result;
}

type RecordInspectionView = 'fields' | 'sublists' | 'N/query';
type FieldSourceFilter = 'all' | 'custom' | 'native';

export interface RecordInspectorSuiteQlQuery {
  label: string;
  query: string;
}

export function buildRecordInspectorSuiteQlQueries(
  recordTypeValue: unknown,
  recordIdValue: unknown,
): RecordInspectorSuiteQlQuery[] | undefined {
  if (typeof recordTypeValue !== 'string' || typeof recordIdValue !== 'string') return undefined;
  const recordType = recordTypeValue.trim().toLowerCase();
  const recordId = recordIdValue.trim();
  if (!/^[a-z][a-z0-9_]*$/.test(recordType) || !/^[1-9][0-9]*$/.test(recordId)) return undefined;

  const queries: RecordInspectorSuiteQlQuery[] = [
    { label: 'Query Record Detail', query: `SELECT * FROM ${recordType} WHERE id = ${recordId}` },
    { label: 'Query System Notes', query: `SELECT * FROM systemnote WHERE record = ${recordId} AND recordtypeid = '${recordType}' ORDER BY date DESC` },
  ];
  if (['salesorder', 'purchaseorder', 'invoice', 'cashsale', 'itemfulfillment'].includes(recordType)) {
    queries.push({
      label: 'Query Transaction Lines',
      query: `SELECT * FROM transactionline WHERE transaction = ${recordId} ORDER BY linesequencenumber ASC`,
    });
  }
  return queries;
}

interface DomSublistInspection {
  columns: NetSuiteSublistColumnReference[];
  columnCount: number;
  fieldLimit: number;
  id: string;
  label: string;
  lineLimit: number;
  rowCount: number;
  rows: NetSuiteSublistRowReference[];
  truncated: boolean;
  uiMode: string;
  visible: boolean;
  warnings: string[];
}

export interface RecordInspection {
  context: ReturnType<typeof getNetSuiteUrlContext>;
  fields: NetSuiteFieldReference[];
  sublists: DomSublistInspection[];
  url: string;
}

export interface InspectorExportPayload {
  context: ReturnType<typeof getNetSuiteUrlContext>;
  dom: {
    fields: Array<{
      fieldKind: NetSuiteFieldKind;
      id: string;
      label: string;
      source: 'custom' | 'native';
      uiMode: string;
      value: string;
    }>;
    sublists: DomSublistInspection[];
  };
  recordObject: RecordObjectSnapshot | { error: string };
  sublists: InspectorSublistView[];
  url: string;
}

interface InspectorState {
  hideEmpty?: boolean;
  detailQuery?: string;
  fieldKind?: 'all' | NetSuiteFieldKind;
  fieldQuery?: string;
  fieldSource?: FieldSourceFilter;
  loadedAt?: number;
  previousPayload?: InspectorExportPayload;
  signal?: AbortSignal;
  selectedSublistId?: string;
  sourceDocument?: Document;
  sublistQuery?: string;
  view?: RecordInspectionView;
  readSnapshot?: () => Promise<BridgeResult<RecordObjectSnapshot>>;
}

export interface InspectorSublistView {
  columns: NetSuiteSublistColumnReference[];
  columnCount: number;
  fieldLimit?: number;
  id: string;
  label: string;
  lineLimit?: number;
  rowCount: number;
  rows: CurrentRecordSublistSnapshot['rows'];
  source?: string;
  truncated: boolean;
  uiMode: string;
  warnings: string[];
}

export function buildRecordInspection(url: string, root: ParentNode = document): RecordInspection {
  const adapter = resolveNetSuiteUiAdapter(root);
  return {
    context: getNetSuiteUrlContext(url, root),
    fields: adapter.collectFields(),
    sublists: adapter.collectSublists().map((sublist) => {
      const visible = isNetSuiteSublistVisible(sublist);
      const rows = visible ? collectNetSuiteSublistRows(sublist, SUBLIST_LINE_LIMIT, SUBLIST_FIELD_LIMIT) : [];
      const truncated = sublist.rowCount > rows.length || sublist.columnCount > SUBLIST_FIELD_LIMIT;
      return {
        id: sublist.id,
        label: sublist.label,
        rowCount: sublist.rowCount,
        columnCount: sublist.columnCount,
        columns: sublist.columns.slice(0, SUBLIST_FIELD_LIMIT).map((column) => ({ ...column })),
        fieldLimit: SUBLIST_FIELD_LIMIT,
        lineLimit: SUBLIST_LINE_LIMIT,
        rows,
        truncated,
        uiMode: sublist.uiMode,
        visible,
        warnings: truncated ? ['Visible DOM sublist preview is bounded to 100 rows and 40 columns.'] : [],
      };
    }),
    url,
  };
}

const appendText = appendCoreText;

function appendCode(parent: HTMLElement, value: string): HTMLElement {
  const code = document.createElement('code');
  code.textContent = value;
  parent.appendChild(code);
  return code;
}

const escapeRecordInspectorCsv = (value: string | number | undefined): string => escapeFormulaSafeCsv(value ?? '');

function getCellDisplay(cell: { text: string; value: string } | undefined): string {
  if (!cell) return '';
  if (cell.text && cell.text !== cell.value) return `${cell.text} (${cell.value})`;
  return cell.text || cell.value;
}

function apiSublistById(snapshot: BridgeResult<RecordObjectSnapshot>): Map<string, CurrentRecordSublistSnapshot> {
  if (!snapshot.ok) return new Map();
  return new Map(snapshot.data.sublists.map((sublist) => [sublist.id.toLowerCase(), sublist]));
}

function labelFromFieldId(fieldId: string): string {
  return fieldId
    .replace(/^cust(?:col|body|record|entity|item)_/i, '')
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || fieldId;
}

function mergeColumns(
  domColumns: NetSuiteSublistColumnReference[],
  apiFields: string[],
): NetSuiteSublistColumnReference[] {
  const byId = new Map(domColumns.filter((column) => column.id).map((column) => [column.id!.toLowerCase(), column]));
  const columns: NetSuiteSublistColumnReference[] = [];
  const seen = new Set<string>();

  for (const fieldId of apiFields) {
    const domColumn = byId.get(fieldId.toLowerCase());
    columns.push({
      id: fieldId,
      index: columns.length,
      label: domColumn?.label || labelFromFieldId(fieldId),
    });
    seen.add(fieldId.toLowerCase());
  }

  for (const column of domColumns) {
    const key = (column.id || column.label).toLowerCase();
    if (seen.has(key)) continue;
    columns.push({ ...column, index: columns.length });
    seen.add(key);
  }

  return columns;
}

export function buildInspectorSublistViews(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
): InspectorSublistView[] {
  const apiSublists = apiSublistById(apiSnapshot);
  const domSublists = new Map(inspection.sublists.map((sublist) => [sublist.id.toLowerCase(), sublist]));
  const ids = new Set<string>([...domSublists.keys(), ...apiSublists.keys()]);

  return [...ids].sort().map((id) => {
    const dom = domSublists.get(id);
    const api = apiSublists.get(id);
    const columns = mergeColumns(dom?.columns ?? [], api?.fields ?? []);

    return {
      id: api?.id ?? dom?.id ?? id,
      label: dom?.label ?? api?.id ?? id,
      rowCount: api?.lineCount ?? dom?.rowCount ?? 0,
      columnCount: Math.max(columns.length, dom?.columnCount ?? 0, api?.fields.length ?? 0),
      columns,
      rows: api?.rows ?? dom?.rows ?? [],
      source: api?.source ?? (!apiSnapshot.ok && dom?.visible ? 'visible-dom' : undefined),
      uiMode: dom?.uiMode ?? inspection.context.uiMode,
      lineLimit: api?.lineLimit ?? dom?.lineLimit,
      fieldLimit: api?.fieldLimit ?? dom?.fieldLimit,
      truncated: Boolean(api?.truncated ?? dom?.truncated),
      warnings: api?.warnings?.filter(Boolean) ?? dom?.warnings ?? [],
    };
  });
}

export function serializeInspectorSublistToCsv(sublist: InspectorSublistView): string {
  const headers = ['line', ...sublist.columns.map((column) => column.id || column.label)];
  return [
    headers.map(escapeRecordInspectorCsv).join(','),
    ...sublist.rows.map((row) =>
      [
        row.line + 1,
        ...sublist.columns.map((column) => getCellDisplay(row.values[column.id || column.label])),
      ].map(escapeRecordInspectorCsv).join(','),
    ),
  ].join('\n');
}

function makeExportObject(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  sublists = buildInspectorSublistViews(inspection, apiSnapshot),
): InspectorExportPayload {
  return {
    url: inspection.url,
    context: inspection.context,
    dom: {
      fields: inspection.fields.map((field) => ({
        fieldKind: field.fieldKind,
        id: field.id,
        label: field.label,
        source: getFieldSource(field),
        value: field.value,
        uiMode: field.uiMode,
      })),
      sublists: inspection.sublists,
    },
    sublists,
    recordObject: apiSnapshot.ok ? apiSnapshot.data : { error: apiSnapshot.error },
  };
}

function makeExportPayload(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  sublists = buildInspectorSublistViews(inspection, apiSnapshot),
): string {
  return JSON.stringify(makeExportObject(inspection, apiSnapshot, sublists), null, 2);
}

function recordIdFromUrl(urlLike: string): string | undefined {
  try {
    return new URL(urlLike).searchParams.get('id') ?? undefined;
  } catch {
    return undefined;
  }
}

export function buildRecordInspectorFilename(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  extension = 'json',
): string {
  const recordType = apiSnapshot.ok ? apiSnapshot.data.type : undefined;
  const recordId = apiSnapshot.ok ? apiSnapshot.data.id || recordIdFromUrl(inspection.url) : recordIdFromUrl(inspection.url);

  return buildExportFilename(
    [
      'netsuite',
      'record-inspector',
      inspection.context.pageType,
      recordType,
      recordId ? `record-${recordId}` : undefined,
      inspection.fields.length ? `${inspection.fields.length}-fields` : undefined,
      inspection.sublists.length ? `${inspection.sublists.length}-sublists` : undefined,
    ],
    extension,
    'netsuite-record-inspector',
  );
}

export interface RecordSchemaField {
  id: string;
  label: string;
  fieldKind: NetSuiteFieldKind;
  source: 'custom' | 'native';
  uiMode?: string;
  valueType: string;
}

export interface RecordSchemaSublist {
  id: string;
  label: string;
  columnCount: number;
  columns: Array<{
    id?: string;
    label: string;
    index?: number;
  }>;
}

export interface RecordSchemaPayload {
  schemaVersion: '1.1';
  sanitized: false;
  valuesOmitted: true;
  privacyNotice: string;
  recordType?: string;
  pageType: string;
  environment: string;
  fields: RecordSchemaField[];
  sublists: RecordSchemaSublist[];
  suiteQlQueries?: RecordInspectorSuiteQlQuery[];
}

export function inferFieldValueType(kind: NetSuiteFieldKind | string, sampleValue?: string): string {
  switch (kind) {
    case 'checkbox':
      return 'BOOLEAN';
    case 'number':
      return 'NUMBER';
    case 'date':
      return 'DATE';
    case 'select':
    case 'multiselect':
      return 'SELECT';
    case 'textarea':
      return 'TEXTAREA';
    case 'link':
      return 'URL';
    case 'radio':
      return 'RADIO';
    case 'empty':
      return 'EMPTY';
    case 'hidden':
      return 'HIDDEN';
    default: {
      const val = (sampleValue ?? '').trim();
      if (/^(true|false|T|F)$/i.test(val)) return 'BOOLEAN';
      if (/^-?\d+(\.\d+)?$/.test(val)) return 'NUMBER';
      if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(val)) return 'DATE';
      return 'STRING';
    }
  }
}

export function buildRecordSchemaPayload(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  sublists = buildInspectorSublistViews(inspection, apiSnapshot),
): RecordSchemaPayload {
  const recordTypeValue = apiSnapshot.ok ? apiSnapshot.data.type : undefined;

  const fields: RecordSchemaField[] = inspection.fields.map((field) => ({
    id: field.id,
    label: field.label,
    fieldKind: field.fieldKind,
    source: getFieldSource(field),
    uiMode: field.uiMode,
    valueType: inferFieldValueType(field.fieldKind, field.value),
  }));

  const schemaSublists: RecordSchemaSublist[] = sublists.map((s) => ({
    id: s.id,
    label: s.label,
    columnCount: s.columns.length,
    columns: s.columns.map((col) => ({
      id: col.id,
      label: col.label,
      index: col.index,
    })),
  }));

  return {
    schemaVersion: '1.1',
    sanitized: false,
    valuesOmitted: true,
    privacyNotice: 'Field and row values are omitted. Identifiers, labels and inferred types may still disclose account-specific information. Review before sharing.',
    recordType: recordTypeValue,
    pageType: inspection.context.pageType,
    environment: inspection.context.environment,
    fields,
    sublists: schemaSublists,
  };
}

export function makeSchemaExportPayload(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  sublists = buildInspectorSublistViews(inspection, apiSnapshot),
): string {
  return JSON.stringify(buildRecordSchemaPayload(inspection, apiSnapshot, sublists), null, 2);
}

export function buildRecordSchemaFilename(
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  extension = 'json',
): string {
  const recordType = apiSnapshot.ok ? apiSnapshot.data.type : undefined;
  return buildExportFilename(
    [
      'netsuite',
      'record-schema-values-omitted',
      recordType || inspection.context.pageType,
      `${inspection.fields.length}-fields`,
      `${inspection.sublists.length}-sublists`,
    ],
    extension,
    'netsuite-record-schema',
  );
}

function getFieldSource(field: Pick<NetSuiteFieldReference, 'id'>): 'custom' | 'native' {
  return /^cust[a-z0-9]*_/i.test(field.id) ? 'custom' : 'native';
}

function getAvailableFieldKinds(fields: NetSuiteFieldReference[]): NetSuiteFieldKind[] {
  return [...new Set(fields.map((field) => field.fieldKind))].sort();
}

function isEmptyValue(value: string | undefined): boolean {
  return !String(value ?? '').trim();
}

function changedFieldIdsFromPrevious(
  inspection: RecordInspection,
  previousPayload?: InspectorExportPayload,
): Set<string> {
  if (!previousPayload) return new Set();
  const previous = new Map(previousPayload.dom.fields.map((field) => [field.id.toLowerCase(), field.value]));
  const changed = new Set<string>();
  for (const field of inspection.fields) {
    const key = field.id.toLowerCase();
    if (previous.has(key) && previous.get(key) !== field.value) changed.add(key);
  }
  return changed;
}

function formatLoadedAge(loadedAt: number | undefined, now = Date.now()): string {
  if (!loadedAt) return '';
  const minutes = Math.max(0, Math.floor((now - loadedAt) / 60000));
  return minutes === 1 ? 'Loaded 1 minute ago' : `Loaded ${minutes} minutes ago`;
}

function filterFields(
  inspection: RecordInspection,
  query: string,
  source: FieldSourceFilter = 'all',
  fieldKind: InspectorState['fieldKind'] = 'all',
  hideEmpty = false,
): RecordInspection['fields'] {
  const normalized = query.trim().toLowerCase();

  return inspection.fields.filter((field) =>
    (source === 'all' || getFieldSource(field) === source) &&
    (fieldKind === 'all' || field.fieldKind === fieldKind) &&
    (!hideEmpty || !isEmptyValue(field.value)) &&
    (!normalized || `${field.id} ${field.label} ${field.value} ${field.fieldKind} ${getFieldSource(field)}`.toLowerCase().includes(normalized)),
  );
}

function appendToolbarButton(parent: HTMLElement, label: string, value: () => string): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => {
    navigator.clipboard?.writeText(value()).catch(() => undefined);
  });
  parent.appendChild(button);
}

function appendTab(
  parent: HTMLElement,
  label: string,
  active: boolean,
  onClick: () => void,
): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.setAttribute('aria-pressed', String(active));
  if (active) button.style.fontWeight = '700';
  button.addEventListener('click', onClick);
  parent.appendChild(button);
}

function makeTable(headers: string[]): HTMLTableElement {
  const table = document.createElement('table');
  const head = document.createElement('thead');
  const header = document.createElement('tr');
  for (const label of headers) appendText(header, 'th', label);
  head.appendChild(header);
  table.appendChild(head);
  table.appendChild(document.createElement('tbody'));
  return table;
}

function updateFilteredFieldRows(
  table: HTMLTableElement,
  emptyMessage: HTMLElement,
  inspection: RecordInspection,
  state: InspectorState,
  changedFieldIds: Set<string>,
  apiSnapshot?: BridgeResult<RecordObjectSnapshot>,
  onRefresh?: () => void,
): void {
  const filteredFields = filterFields(
    inspection,
    state.fieldQuery ?? '',
    state.fieldSource ?? 'all',
    state.fieldKind ?? 'all',
    Boolean(state.hideEmpty),
  );
  const body = table.tBodies[0];
  body.textContent = '';

  for (const field of filteredFields) {
    const row = document.createElement('tr');
    const changed = changedFieldIds.has(field.id.toLowerCase());
    if (changed) row.dataset.nspRecordInspectorChanged = 'true';
    
    const idCell = document.createElement('td');
    appendCode(idCell, field.id);
    row.appendChild(idCell);
    
    appendText(row, 'td', field.label);
    
    const valueCell = document.createElement('td');
    const textSpan = document.createElement('span');
    textSpan.textContent = field.value;
    valueCell.appendChild(textSpan);
    row.appendChild(valueCell);
    
    appendText(row, 'td', getFieldSource(field));
    appendText(row, 'td', field.fieldKind);
    
    const statusCell = document.createElement('td');
    statusCell.textContent = changed ? 'Changed since refresh' : '';
    if (changed) statusCell.className = 'warning';
    row.appendChild(statusCell);
    
    // Enable inline editing if API snapshot is available
    if (apiSnapshot?.ok && apiSnapshot.data) {
      valueCell.style.cursor = 'pointer';
      valueCell.title = 'Click to edit (Inline Edit)';
      valueCell.style.textDecoration = 'underline';
      valueCell.style.textDecorationStyle = 'dotted';
      valueCell.style.textDecorationColor = '#999';

      valueCell.addEventListener('click', () => {
        if (state.signal?.aborted || valueCell.querySelector('input')) return; // Already editing
        
        valueCell.textContent = '';
        const input = document.createElement('input');
        input.type = 'text';
        input.value = field.value;
        input.style.width = '100%';
        input.style.boxSizing = 'border-box';
        
        const save = async () => {
          if (state.signal?.aborted || input.disabled) return;
          const newValue = input.value;
          if (newValue === field.value) {
            cancel();
            return;
          }
          
          input.disabled = true;
          statusCell.textContent = 'Saving...';
          statusCell.className = 'muted';
          
          const operation = buildBodyFieldOperation(apiSnapshot.data, field.id, newValue, inspection.url);
          const result = await runAuditedRecordInspectorWrite(operation, inspection.url);
          if (state.signal?.aborted) return;
          
          if (result.ok) {
            statusCell.textContent = 'Saved successfully';
            statusCell.className = 'success';
            field.value = newValue; // Update local state so cancel works with new value
            if (onRefresh) onRefresh();
            else cancel();
          } else {
            statusCell.textContent = `Error: ${result.error}`;
            statusCell.className = 'error';
            input.disabled = false;
            input.focus();
          }
        };
        
        const cancel = () => {
          valueCell.textContent = '';
          textSpan.textContent = field.value;
          valueCell.appendChild(textSpan);
          statusCell.textContent = changed ? 'Changed since refresh' : '';
          statusCell.className = changed ? 'warning' : '';
        };

        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancel();
          }
        });

        valueCell.appendChild(input);
        input.focus();
      });
    }

    body.appendChild(row);
  }

  emptyMessage.hidden = filteredFields.length > 0;
}
function renderFieldsView(
  root: HTMLElement,
  container: HTMLElement,
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  state: InspectorState,
  onRefresh?: () => void,
  helpers?: FeaturePanelHelpers,
): void {
  const changedFieldIds = changedFieldIdsFromPrevious(inspection, state.previousPayload);
  const toolbar = document.createElement('div');
  toolbar.style.display = 'grid';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '8px';

  const filter = document.createElement('input');
  filter.type = 'search';
  filter.setAttribute('aria-label', 'Filter fields by id, label, value, source, or type');
  filter.placeholder = 'Filter fields by id, label, value, source, or type';
  filter.value = state.fieldQuery ?? '';

  const filters = document.createElement('div');
  filters.style.display = 'grid';
  filters.style.gap = '8px';
  filters.style.gridTemplateColumns = 'minmax(180px, 1fr) 150px 150px auto auto';

  const sourceFilter = document.createElement('select');
  sourceFilter.setAttribute('aria-label', 'Filter fields by native or custom source');
  const sourceOptions: Array<[FieldSourceFilter, string]> = [
    ['all', 'All sources'],
    ['native', 'Native'],
    ['custom', 'Custom'],
  ];
  for (const [value, label] of sourceOptions) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    sourceFilter.appendChild(option);
  }
  sourceFilter.value = state.fieldSource ?? 'all';
  sourceFilter.addEventListener('change', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, {
      ...state,
      fieldSource: sourceFilter.value as FieldSourceFilter,
      view: 'fields',
    }, helpers),
  );

  const typeFilter = document.createElement('select');
  typeFilter.setAttribute('aria-label', 'Filter fields by type');
  const allTypes = document.createElement('option');
  allTypes.value = 'all';
  allTypes.textContent = 'All types';
  typeFilter.appendChild(allTypes);
  for (const kind of getAvailableFieldKinds(inspection.fields)) {
    const option = document.createElement('option');
    option.value = kind;
    option.textContent = kind;
    typeFilter.appendChild(option);
  }
  typeFilter.value = state.fieldKind ?? 'all';
  typeFilter.addEventListener('change', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, {
      ...state,
      fieldKind: typeFilter.value as InspectorState['fieldKind'],
      view: 'fields',
    }, helpers),
  );

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy JSON';
  copy.addEventListener('click', () => navigator.clipboard?.writeText(makeExportPayload(inspection, apiSnapshot)).catch(() => undefined));
  const hideEmpty = document.createElement('button');
  hideEmpty.type = 'button';
  hideEmpty.textContent = state.hideEmpty ? 'Show empty fields' : 'Hide empty fields';
  hideEmpty.setAttribute('aria-pressed', String(Boolean(state.hideEmpty)));
  hideEmpty.addEventListener('click', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, {
      ...state,
      hideEmpty: !state.hideEmpty,
      view: 'fields',
    }, helpers),
  );
  filters.append(filter, sourceFilter, typeFilter, hideEmpty, copy);
  toolbar.appendChild(filters);
  root.appendChild(toolbar);

  const table = makeTable(['Field', 'Label', 'Value', 'Source', 'Type', 'Status']);
  const emptyMessage = appendText(root, 'p', 'No fields match the current filters.', 'muted');
  filter.addEventListener('input', () => {
    state.fieldQuery = filter.value;
    updateFilteredFieldRows(table, emptyMessage, inspection, state, changedFieldIds, apiSnapshot, onRefresh);
  });
  updateFilteredFieldRows(table, emptyMessage, inspection, state, changedFieldIds, apiSnapshot, onRefresh);
  root.appendChild(table);
  root.appendChild(emptyMessage);
}

function getVisibleSublistRows(
  sublist: InspectorSublistView,
  columns: NetSuiteSublistColumnReference[],
  query: string,
): CurrentRecordSublistSnapshot['rows'] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return sublist.rows;
  if (columns.some((column) => `${column.id || ''} ${column.label}`.toLowerCase().includes(normalized))) {
    return sublist.rows;
  }

  return sublist.rows.filter((row) =>
    String(row.line + 1).includes(normalized) ||
    columns.some((column) => {
      const key = column.id || column.label;
      return getCellDisplay(row.values[key]).toLowerCase().includes(normalized);
    }),
  );
}

function getVisibleSublistColumns(sublist: InspectorSublistView, query: string): NetSuiteSublistColumnReference[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return sublist.columns;

  return sublist.columns.filter((column) => {
    const key = column.id || column.label;
    return `${key} ${column.label}`.toLowerCase().includes(normalized) ||
      sublist.rows.some((row) => getCellDisplay(row.values[key]).toLowerCase().includes(normalized));
  });
}

function renderSublistsView(
  root: HTMLElement,
  container: HTMLElement,
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  state: InspectorState,
  helpers?: FeaturePanelHelpers,
): void {
  const inspectedSublists = buildInspectorSublistViews(inspection, apiSnapshot);
  // The page DOM contains structural tables that look like sublists but cannot be read through currentRecord.
  // When a record snapshot is available, show only the sublists it actually exposed.
  const sublists = inspectedSublists.filter((sublist) => Boolean(sublist.source));
  const sublistQuery = (state.sublistQuery ?? '').trim().toLowerCase();
  const filteredSublists = sublistQuery
    ? sublists.filter((sublist) => `${sublist.id} ${sublist.label}`.toLowerCase().includes(sublistQuery))
    : sublists;
  const selected = filteredSublists.find((sublist) => sublist.id === state.selectedSublistId) ?? filteredSublists[0];

  const layout = document.createElement('div');
  layout.style.display = 'grid';
  layout.style.gap = '16px';
  layout.style.gridTemplateColumns = 'minmax(240px, 300px) minmax(0, 1fr)';
  layout.style.alignItems = 'start';
  layout.style.minWidth = '0';
  layout.style.width = '100%';

  const list = document.createElement('div');
  list.style.minWidth = '0';
  const sublistFilter = document.createElement('input');
  sublistFilter.type = 'search';
  sublistFilter.setAttribute('aria-label', 'Filter sublists');
  sublistFilter.placeholder = 'Filter sublists';
  sublistFilter.value = state.sublistQuery ?? '';
  sublistFilter.style.boxSizing = 'border-box';
  sublistFilter.style.width = '100%';
  sublistFilter.addEventListener('input', () => {
    const selectionStart = sublistFilter.selectionStart;
    const selectionEnd = sublistFilter.selectionEnd;
    renderRecordInspectorPanel(container, inspection, apiSnapshot, {
      ...state,
      detailQuery: '',
      selectedSublistId: undefined,
      sublistQuery: sublistFilter.value,
      view: 'sublists',
    }, helpers);
    const nextFilter = container.querySelector<HTMLInputElement>('input[type="search"]');
    nextFilter?.focus();
    if (nextFilter && selectionStart !== null && selectionEnd !== null) nextFilter.setSelectionRange(selectionStart, selectionEnd);
  });
  list.appendChild(sublistFilter);

  const sublistButtons = document.createElement('div');
  sublistButtons.style.display = 'grid';
  sublistButtons.style.gap = '6px';
  sublistButtons.style.marginTop = '8px';
  sublistButtons.style.maxHeight = '420px';
  sublistButtons.style.overflowY = 'auto';
  sublistButtons.style.paddingRight = '4px';
  for (const sublist of filteredSublists) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${sublist.label} (${sublist.id}) - ${sublist.rowCount} rows`;
    button.title = button.textContent;
    button.setAttribute('aria-pressed', String(sublist.id === selected?.id));
    button.style.boxSizing = 'border-box';
    button.style.display = 'block';
    button.style.overflow = 'hidden';
    button.style.textAlign = 'left';
    button.style.textOverflow = 'ellipsis';
    button.style.whiteSpace = 'nowrap';
    button.style.width = '100%';
    button.addEventListener('click', () =>
      renderRecordInspectorPanel(container, inspection, apiSnapshot, {
        ...state,
        detailQuery: '',
        selectedSublistId: sublist.id,
        view: 'sublists',
      }, helpers),
    );
    sublistButtons.appendChild(button);
  }
  list.appendChild(sublistButtons);

  const detail = document.createElement('div');
  detail.style.minWidth = '0';
  if (!selected) {
    appendText(detail, 'p', 'No sublists match the current filter.', 'muted');
    layout.append(list, detail);
    root.appendChild(layout);
    return;
  }

  appendText(detail, 'h3', `${selected.label} (${selected.id})`);
  appendText(
    detail,
    'p',
    `${selected.rowCount} lines | ${selected.columnCount} columns | showing up to ${selected.lineLimit ?? 0} lines and ${selected.fieldLimit ?? 0} columns${selected.source ? ` | ${selected.source}` : ''}`,
    'muted',
  );

  if (selected.truncated) {
    appendText(detail, 'p', 'Preview truncated. Copy JSON/CSV for the bounded preview currently loaded.', 'muted');
  }
  for (const warning of selected.warnings) appendText(detail, 'p', warning, 'muted');

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.flexWrap = 'wrap';
  actions.style.gap = '8px';
  actions.style.margin = '8px 0';
  appendToolbarButton(actions, 'Copy selected sublist JSON', () => JSON.stringify(selected, null, 2));
  appendToolbarButton(actions, 'Copy selected sublist CSV', () => serializeInspectorSublistToCsv(selected));
  detail.appendChild(actions);

  const detailFilterLabel = document.createElement('label');
  detailFilterLabel.textContent = t('recordInspectorSelectedSublistFilter', 'Selected sublist filter');
  detailFilterLabel.style.display = 'grid';
  detailFilterLabel.style.gap = '4px';
  const detailFilter = document.createElement('input');
  detailFilter.type = 'search';
  detailFilter.setAttribute('aria-label', 'Filter selected sublist rows or columns');
  detailFilter.placeholder = t('recordInspectorSublistFilterPlaceholder', 'Filter rows or columns in this sublist');
  detailFilter.value = state.detailQuery ?? '';
  detailFilter.style.boxSizing = 'border-box';
  detailFilter.style.maxWidth = '560px';
  detailFilter.style.width = '100%';
  detailFilterLabel.appendChild(detailFilter);
  detail.appendChild(detailFilterLabel);

  const results = document.createElement('div');
  results.style.marginTop = '10px';
  results.style.minWidth = '0';
  const updateResults = () => {
    const visibleColumns = getVisibleSublistColumns(selected, detailFilter.value);
    const visibleRows = getVisibleSublistRows(selected, visibleColumns, detailFilter.value);
    results.textContent = '';

    const tableScroller = document.createElement('div');
    tableScroller.style.maxWidth = '100%';
    tableScroller.style.overflowX = 'auto';
    tableScroller.style.overflowY = 'hidden';
    tableScroller.style.paddingBottom = '4px';
    const table = makeTable(['Line', ...visibleColumns.map((column) => `${column.label}${column.id ? ` (${column.id})` : ''}`)]);
    table.style.minWidth = 'max-content';
    for (const rowData of visibleRows) {
      const row = document.createElement('tr');
      appendText(row, 'td', String(rowData.line + 1));
      for (const column of visibleColumns) appendText(row, 'td', getCellDisplay(rowData.values[column.id || column.label]));
      table.tBodies[0].appendChild(row);
    }
    tableScroller.appendChild(table);
    results.appendChild(tableScroller);
    if (!visibleRows.length) appendText(results, 'p', t('recordInspectorNoMatchingRows', 'No rows match the current filter.'), 'muted');
  };
  detailFilter.addEventListener('input', updateResults);
  updateResults();
  detail.appendChild(results);

  layout.append(list, detail);
  root.appendChild(layout);
}

export function renderRecordInspectorPanel(
  container: HTMLElement,
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  state: InspectorState = {},
  helpers?: FeaturePanelHelpers,
): void {
  if (state.signal?.aborted) return;
  const root = document.createElement('div');
  const activeView = state.view ?? 'fields';
  const loadedAt = state.loadedAt ?? Date.now();
  const changedFieldIds = changedFieldIdsFromPrevious(inspection, state.previousPayload);

  const summary = document.createElement('p');
  summary.textContent = [
    `Page: ${inspection.context.pageType}`,
    inspection.context.accountId ? `Account: ${inspection.context.accountId}` : '',
    `Env: ${inspection.context.environment}`,
    `UI: ${inspection.context.uiMode}`,
  ].filter(Boolean).join(' | ');
  root.appendChild(summary);

  appendText(root, 'p', `${inspection.fields.length} DOM fields | ${inspection.sublists.length} DOM sublists`, 'muted');
  const loadedAge = formatLoadedAge(loadedAt);
  if (loadedAge) appendText(root, 'p', loadedAge, 'muted');
  if (state.previousPayload) {
    appendText(root, 'p', `${changedFieldIds.size} DOM field value changes since the previous snapshot.`, 'muted');
  }
  appendText(
    root,
    'p',
    apiSnapshot.ok
      ? `Record XML: ${apiSnapshot.data.type || '(unknown type)'} ${apiSnapshot.data.id || ''} | ${apiSnapshot.data.fields.length} fields | ${apiSnapshot.data.sublists.length} sublists${apiSnapshot.data.metadata.usedEditMode ? ' | e=T retry' : ''}${apiSnapshot.data.metadata.suiteScript1Enriched ? ' | SuiteScript 1.0 enriched' : ''}`
      : `Record XML unavailable: ${apiSnapshot.error}`,
    'muted',
  );
  if (apiSnapshot.ok) {
    for (const warning of apiSnapshot.data.warnings) appendText(root, 'p', warning, 'muted');
  }

  const tabs = document.createElement('div');
  tabs.style.display = 'flex';
  tabs.style.flexWrap = 'wrap';
  tabs.style.gap = '8px';
  tabs.style.margin = '8px 0 10px';
  appendTab(tabs, 'Fields', activeView === 'fields', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, { ...state, loadedAt, view: 'fields' }, helpers),
  );
  appendTab(tabs, 'Sublists', activeView === 'sublists', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, { ...state, loadedAt, view: 'sublists' }, helpers),
  );
  appendTab(tabs, 'SuiteQL (Related Tables)', activeView === 'N/query', () =>
    renderRecordInspectorPanel(container, inspection, apiSnapshot, { ...state, loadedAt, view: 'N/query' }, helpers),
  );
  const copyFull = document.createElement('button');
  copyFull.type = 'button';
  copyFull.textContent = 'Copy full JSON';
  copyFull.addEventListener('click', () => navigator.clipboard?.writeText(makeExportPayload(inspection, apiSnapshot)).catch(() => undefined));
  tabs.appendChild(copyFull);
  const downloadFull = document.createElement('button');
  downloadFull.type = 'button';
  downloadFull.textContent = 'Download full JSON';
  downloadFull.addEventListener('click', () =>
    downloadTextFile(buildRecordInspectorFilename(inspection, apiSnapshot), makeExportPayload(inspection, apiSnapshot), 'application/json;charset=utf-8'),
  );
  tabs.appendChild(downloadFull);
  const copySchema = createRedwoodButton(root.ownerDocument, {
    icon: 'copy', label: t('recordInspectorCopySchemaValuesOmitted', 'Copy schema (values omitted)'),
  });
  const schemaHint = t('recordInspectorSchemaPrivacyHint', 'Values are omitted; identifiers and labels remain. Review before sharing.');
  copySchema.title = schemaHint;
  const schemaIsCurrent = () => !state.signal?.aborted && root.isConnected && container.contains(root)
    && (!(state.sourceDocument?.location?.href) || state.sourceDocument.location.href === 'about:blank'
      || state.sourceDocument.location.href === inspection.url);
  copySchema.addEventListener('click', async () => {
    if (!schemaIsCurrent() || copySchema.disabled) return;
    copySchema.disabled = true;
    copySchema.setAttribute('aria-busy', 'true');
    try {
      await copyTextToClipboard(makeSchemaExportPayload(inspection, apiSnapshot), root.ownerDocument,
        { allowFallback: false, signal: state.signal, timeoutMs: 5000 });
      if (schemaIsCurrent()) helpers?.setStatus({ text: t('recordInspectorSchemaCopied', 'Schema copied. Review identifiers and labels before sharing.'), tone: 'success' });
    } catch {
      if (schemaIsCurrent()) helpers?.setStatus({ text: t('recordInspectorSchemaCopyFailed', 'Schema could not be copied.'), tone: 'error' });
    } finally {
      if (schemaIsCurrent()) { copySchema.disabled = false; copySchema.removeAttribute('aria-busy'); }
    }
  });
  tabs.appendChild(copySchema);
  const downloadSchema = createRedwoodButton(root.ownerDocument, {
    icon: 'download', label: t('recordInspectorDownloadSchema', 'Download schema'),
  });
  downloadSchema.title = schemaHint;
  downloadSchema.addEventListener('click', () => {
    if (!schemaIsCurrent()) return;
    downloadTextFile(
      buildRecordSchemaFilename(inspection, apiSnapshot),
      makeSchemaExportPayload(inspection, apiSnapshot),
      'application/json;charset=utf-8',
    );
    helpers?.setStatus({ text: t('recordInspectorSchemaDownloaded', 'Schema downloaded. Review identifiers and labels before sharing.'), tone: 'success' });
  });
  tabs.appendChild(downloadSchema);
  const doRefresh = async () => {
    if (state.signal?.aborted) return;
    const previousPayload = makeExportObject(inspection, apiSnapshot);
    container.textContent = 'Refreshing DOM fields and NetSuite record XML...';
    helpers?.setStatus('Refreshing DOM fields and NetSuite record XML...');
    const nextInspection = buildRecordInspection(inspection.url, state.sourceDocument ?? document);
    const nextSnapshot = await (state.readSnapshot?.() ?? readRecordObjectSnapshot(
      { fieldLimit: 250, sublistFieldLimit: SUBLIST_FIELD_LIMIT, sublistLineLimit: SUBLIST_LINE_LIMIT },
      12000,
    ));
    if (state.signal?.aborted) return;
    renderRecordInspectorPanel(container, nextInspection, nextSnapshot, {
      ...state,
      loadedAt: Date.now(),
      previousPayload,
    }, helpers);
    if (state.signal?.aborted) return;
    helpers?.setStatus({ text: 'Record Inspector refreshed.', tone: 'success' });
  };
  
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.textContent = 'Refresh snapshot';
  refresh.addEventListener('click', doRefresh);
  tabs.appendChild(refresh);
  const editButton = document.createElement('button');
  editButton.type = 'button';
  editButton.textContent = t('quickActionRecordEditorLabel', 'Edit record');
  editButton.dataset.testid = 'record-inspector-open-power-editor';
  editButton.addEventListener('click', () => {
    void helpers?.openFeature('record-editor-power-mode');
  });
  tabs.appendChild(editButton);
  root.appendChild(tabs);

  if (activeView === 'fields') {
    renderFieldsView(root, container, inspection, apiSnapshot, state, doRefresh, helpers);
  } else if (activeView === 'N/query') {
    renderSuiteQlView(root, inspection, apiSnapshot, helpers);
  } else {
    renderSublistsView(root, container, inspection, apiSnapshot, state, helpers);
  }

  container.textContent = '';
  container.appendChild(root);
}

function renderSuiteQlView(
  root: HTMLElement,
  inspection: RecordInspection,
  apiSnapshot: BridgeResult<RecordObjectSnapshot>,
  helpers?: FeaturePanelHelpers,
) {
  const container = document.createElement('div');
  
  const snapshot = apiSnapshot.ok ? apiSnapshot.data : undefined;
  const recordTypeValue = snapshot?.type;
  const recordIdValue = snapshot?.id;
  const queries = buildRecordInspectorSuiteQlQueries(recordTypeValue, recordIdValue);
  if (!queries || typeof recordTypeValue !== 'string' || typeof recordIdValue !== 'string') {
    appendText(
      container,
      'p',
      'SuiteQL view requires a valid NetSuite record type and a positive numeric internal ID. No query was generated.',
      'muted',
    );
    root.appendChild(container);
    return;
  }

  const recordType = recordTypeValue.trim().toLowerCase();
  const recordId = recordIdValue.trim();
  
  appendText(container, 'h3', `SuiteQL Queries for ${recordType} (${recordId})`);
  appendText(container, 'p', 'Open the SuiteQL Scratchpad to run these predefined queries for related tables:', 'muted');
  

  const list = document.createElement('div');
  list.style.display = 'grid';
  list.style.gap = '8px';
  list.style.marginTop = '12px';

  for (const q of queries) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.style.display = 'grid';
    btn.style.gap = '4px';
    btn.style.justifyItems = 'start';
    btn.style.textAlign = 'left';
    const title = document.createElement('strong');
    title.textContent = q.label;
    const code = document.createElement('code');
    code.textContent = q.query;
    btn.append(title, code);
    
    btn.addEventListener('click', () => {
      void helpers?.openFeature('suiteql-scratchpad-readonly', {
        panelInput: { query: q.query },
      });
    });
    
    list.appendChild(btn);
  }
  
  container.appendChild(list);
  root.appendChild(container);
}

async function render(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  const signal = context.scope?.signal;
  if (signal?.aborted) return;
  const ownerDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    context,
    ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const inspection = buildRecordInspection(target.expectedUrl, target.contentDocument);
  container.textContent = 'Inspecting DOM fields and NetSuite record XML...';
  helpers?.setStatus('Reading DOM fields and NetSuite record XML...');
  const readSnapshot = target.contentDocument === ownerDocument
    ? () => readRecordObjectSnapshot(
        { fieldLimit: 250, sublistFieldLimit: SUBLIST_FIELD_LIMIT, sublistLineLimit: SUBLIST_LINE_LIMIT },
        12000,
      )
    : async (): Promise<BridgeResult<RecordObjectSnapshot>> => ({
        ok: false,
        error: 'Record XML is unavailable from the Next host frame; DOM fields and sublists remain available.',
      });
  const apiSnapshot = await readSnapshot();
  if (signal?.aborted) return;
  renderRecordInspectorPanel(container, inspection, apiSnapshot, {
    readSnapshot,
    signal,
    sourceDocument: target.contentDocument,
  }, helpers);
  if (signal?.aborted) return;
  helpers?.setStatus({ text: 'Record Inspector ready.', tone: 'success' });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-inspector', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context, helpers);
  },
};

export default entry;
