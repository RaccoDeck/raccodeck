import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { isNetSuiteBlockedDocument } from '../../core/netsuite/blocked-document';
import { isComputedVisibleElement } from '../../core/dom/visible';
import { escapeFormulaSafeCsv as escapeRecordExportCsv } from '../../core/utils/text';
import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import {
  readRecordObjectSnapshot,
  type BridgeResult,
  type RecordObjectSnapshot,
} from '../../core/page-bridge/page-bridge';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { appendMetric } from '../../core/ui-kit/content';

export const RECORD_EXPORT_FIELD_LIMIT = 250;
export const RECORD_EXPORT_FIELD_CANDIDATE_LIMIT = 1_000;
export const RECORD_EXPORT_SUBLIST_LIMIT = 100;
export const RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT = 200;
export const RECORD_EXPORT_SUBLIST_FIELD_LIMIT = 40;
export const RECORD_EXPORT_SUBLIST_LINE_LIMIT = 100;
export const RECORD_EXPORT_TEXT_LIMIT = 2_000;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_FIELD_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

export interface RecordExportPageEligibility {
  allowed: boolean;
  reason?: string;
  recordId?: string;
  url: string;
}

export interface RecordExportSnapshot {
  capture: {
    excludedSensitiveFields: number;
    fieldCandidatesCaptured: number;
    fieldCandidatesTotal: number;
    fieldsCaptured: number;
    sublistCandidatesCaptured: number;
    sublistCandidatesTotal: number;
    sublistsCaptured: number;
    truncated: boolean;
  };
  context: ReturnType<typeof getNetSuiteUrlContext>;
  fields: Array<{
    id: string;
    label: string;
    uiMode: string;
    value: string;
  }>;
  sublists: Array<{
    columns: Array<{ id?: string; index: number; label: string }>;
    columnCount: number;
    id: string;
    label: string;
    rowCount: number;
    uiMode: string;
  }>;
  supportedPage: boolean;
  supportReason?: string;
  url: string;
}

export interface RecordExportPayload extends RecordExportSnapshot {
  limits: {
    fieldLimit: number;
    sublistLimit: number;
    sublistFieldLimit: number;
    sublistLineLimit: number;
  };
  recordObject: RecordObjectSnapshot | { error: string };
}

type ReadRecordObjectSnapshot = typeof readRecordObjectSnapshot;

function sanitizeExportMessage(value: string): string {
  return value.replace(/https?:\/\/[^\s<>"']+/gi, (url) => {
    const trailingPunctuation = url.match(/[),.;:!?]+$/)?.[0] ?? '';
    const urlWithoutTrailingPunctuation = trailingPunctuation
      ? url.slice(0, -trailingPunctuation.length)
      : url;
    return `${sanitizeNetSuiteUrl(urlWithoutTrailingPunctuation)}${trailingPunctuation}`;
  }).slice(0, RECORD_EXPORT_TEXT_LIMIT);
}

function serializeRowsToCsv(rows: Array<Record<string, string | number | undefined>>, headers: string[]): string {
  return [
    headers.join(','),
    ...rows.map((row) => headers.map((header) => escapeRecordExportCsv(row[header] ?? '')).join(',')),
  ].join('\n');
}

const isVisible = (element: HTMLElement | undefined): boolean => isComputedVisibleElement(element, OWNED_SELECTOR);

function cleanExportText(value: string): string {
  return sanitizeExportMessage(value.trim().replace(/\s+/g, ' '));
}

function isSensitiveField(id: string, label = ''): boolean {
  return SENSITIVE_FIELD_PATTERN.test(id) || SENSITIVE_FIELD_PATTERN.test(label);
}

const isBlockedDocument = (root: ParentNode): boolean => {
  const doc = getDocument(root);
  const pageText = (doc.body?.innerText ?? doc.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
  return isNetSuiteBlockedDocument(doc, pageText);
};

export function evaluateRecordExportPage(root: ParentNode, url: string): RecordExportPageEligibility {
  try {
    const parsed = new URL(url);
    const recordContext = getNetSuiteRecordActionContext(parsed.href, root);
    const recordId = recordContext.recordId ?? '';
    const safeRecordUrl = new URL(`${parsed.origin}${parsed.pathname}`);
    for (const param of ['id', 'rectype', 'recordtype']) {
      const value = parsed.searchParams.get(param);
      if (value && /^[a-z0-9_-]+$/i.test(value)) safeRecordUrl.searchParams.set(param, value);
    }
    const safeUrl = sanitizeNetSuiteUrl(safeRecordUrl.toString());
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port
    ) {
      return { allowed: false, reason: 'Record Exporter requires an HTTPS NetSuite record page.', url: safeUrl };
    }
    const isClassicRecordCandidate =
      /^\/app\//i.test(parsed.pathname) &&
      /\.nl$/i.test(parsed.pathname) &&
      !/^\/app\/center\//i.test(parsed.pathname);
    const isNextRecordCandidate =
      recordContext.pageType === 'record' &&
      recordContext.recordFamily !== 'unknown' &&
      /^\/next\//i.test(parsed.pathname);
    if (!isClassicRecordCandidate && !isNextRecordCandidate) {
      return { allowed: false, reason: 'Open a supported NetSuite record page.', url: safeUrl };
    }
    if (/(?:^|\/)(?:search|searchresults|savedsearchresults|reportrunner|report|workflow(?:manager|list|desktop|wizard)?|scriptnotearchive|savedsearchlist)\.nl$/i.test(parsed.pathname)) {
      return { allowed: false, reason: 'Record Exporter runs only on record view pages.', url: safeUrl };
    }
    if (!/^[1-9]\d*$/.test(recordId)) {
      return { allowed: false, reason: 'Open a NetSuite record view page with a positive numeric internal ID.', url: safeUrl };
    }
    if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) {
      return { allowed: false, reason: 'Record Exporter is read-only and does not run in edit mode.', recordId, url: safeUrl };
    }
    if (isBlockedDocument(root)) {
      return { allowed: false, reason: 'Record Exporter is unavailable on login, Notice, permission, error, or expired-session pages.', recordId, url: safeUrl };
    }
    return { allowed: true, recordId, url: safeUrl };
  } catch {
    return { allowed: false, reason: 'Unable to parse the current NetSuite URL.', url: '' };
  }
}

export function buildRecordExportSnapshot(url: string, root: ParentNode = document): RecordExportSnapshot {
  const eligibility = evaluateRecordExportPage(root, url);
  const adapter = resolveNetSuiteUiAdapter(root);
  const allFieldCandidates = eligibility.allowed ? adapter.collectFields() : [];
  const fieldCandidates = allFieldCandidates.slice(0, RECORD_EXPORT_FIELD_CANDIDATE_LIMIT);
  const eligibleFields = fieldCandidates.filter((field) =>
    field.fieldKind !== 'hidden' &&
    !isSensitiveField(field.id, field.label) &&
    isVisible(field.labelElement) &&
    (!field.valueElement || isVisible(field.valueElement)),
  );
  const fields = eligibleFields.slice(0, RECORD_EXPORT_FIELD_LIMIT);
  const allSublistCandidates = eligibility.allowed ? adapter.collectSublists() : [];
  const sublistCandidates = allSublistCandidates.slice(0, RECORD_EXPORT_SUBLIST_CANDIDATE_LIMIT);
  const eligibleSublists = sublistCandidates.filter((sublist) => isVisible(sublist.element));
  const sublists = eligibleSublists.slice(0, RECORD_EXPORT_SUBLIST_LIMIT);
  const safeUrl = eligibility.url || sanitizeNetSuiteUrl(url);
  const context = getNetSuiteUrlContext(safeUrl, root);

  return {
    capture: {
      excludedSensitiveFields: fieldCandidates.filter((field) => isSensitiveField(field.id, field.label)).length,
      fieldCandidatesCaptured: fieldCandidates.length,
      fieldCandidatesTotal: allFieldCandidates.length,
      fieldsCaptured: fields.length,
      sublistCandidatesCaptured: sublistCandidates.length,
      sublistCandidatesTotal: allSublistCandidates.length,
      sublistsCaptured: sublists.length,
      truncated: allFieldCandidates.length > fieldCandidates.length || allSublistCandidates.length > sublistCandidates.length || eligibleFields.length > fields.length || eligibleSublists.length > sublists.length || sublists.some((sublist) => sublist.columns.length > RECORD_EXPORT_SUBLIST_FIELD_LIMIT),
    },
    context: { ...context, url: safeUrl },
    fields: fields.map((field) => ({
      id: field.id,
      label: cleanExportText(field.label),
      value: cleanExportText(field.value),
      uiMode: field.uiMode,
    })),
    sublists: sublists.map((sublist) => ({
      id: sublist.id,
      label: cleanExportText(sublist.label),
      rowCount: sublist.rowCount,
      columnCount: sublist.columnCount,
      columns: sublist.columns.slice(0, RECORD_EXPORT_SUBLIST_FIELD_LIMIT).map((column) => ({
        ...column,
        label: cleanExportText(column.label),
      })),
      uiMode: sublist.uiMode,
    })),
    supportedPage: eligibility.allowed,
    supportReason: eligibility.reason,
    url: safeUrl,
  };
}

function sanitizeRecordObjectSnapshot(snapshot: RecordObjectSnapshot): RecordObjectSnapshot {
  const fields = snapshot.fields
    .filter((field) => !isSensitiveField(field.id))
    .slice(0, RECORD_EXPORT_FIELD_LIMIT)
    .map((field) => ({
      ...field,
      text: cleanExportText(field.text),
      value: cleanExportText(field.value),
    }));
  return {
    ...snapshot,
    fields,
    metadata: {
      ...snapshot.metadata,
      url: snapshot.metadata.url ? sanitizeNetSuiteUrl(snapshot.metadata.url) : undefined,
    },
    sublists: snapshot.sublists.slice(0, RECORD_EXPORT_SUBLIST_LIMIT).map((sublist) => {
      const allowedFields = (sublist.fields ?? [])
        .filter((fieldId) => !isSensitiveField(fieldId))
        .slice(0, RECORD_EXPORT_SUBLIST_FIELD_LIMIT);
      return {
        ...sublist,
        fields: allowedFields,
        rows: sublist.rows.slice(0, RECORD_EXPORT_SUBLIST_LINE_LIMIT).map((row) => ({
          ...row,
          values: Object.fromEntries(allowedFields.map((fieldId) => {
            const cell = row.values[fieldId] ?? { text: '', value: '' };
            return [fieldId, {
              text: cleanExportText(cell.text),
              value: cleanExportText(cell.value),
            }];
          })),
        })),
        warnings: (sublist.warnings ?? []).map(sanitizeExportMessage),
      };
    }),
    warnings: snapshot.warnings.map(sanitizeExportMessage),
  };
}

export function buildRecordExportPayload(
  snapshot: RecordExportSnapshot,
  recordObjectResult: BridgeResult<RecordObjectSnapshot>,
): RecordExportPayload {
  return {
    ...snapshot,
    limits: {
      fieldLimit: RECORD_EXPORT_FIELD_LIMIT,
      sublistLimit: RECORD_EXPORT_SUBLIST_LIMIT,
      sublistFieldLimit: RECORD_EXPORT_SUBLIST_FIELD_LIMIT,
      sublistLineLimit: RECORD_EXPORT_SUBLIST_LINE_LIMIT,
    },
    recordObject: recordObjectResult.ok
      ? sanitizeRecordObjectSnapshot(recordObjectResult.data)
      : { error: sanitizeExportMessage(recordObjectResult.error) },
  };
}

export async function loadRecordExportPayload(
  url: string,
  root: ParentNode = document,
  readSnapshot: ReadRecordObjectSnapshot = readRecordObjectSnapshot,
): Promise<RecordExportPayload> {
  const snapshot = buildRecordExportSnapshot(url, root);
  if (!snapshot.supportedPage) {
    return buildRecordExportPayload(snapshot, {
      ok: false,
      error: snapshot.supportReason ?? 'Open a supported NetSuite record view page.',
    });
  }
  const initialDocumentUrl = getDocument(root).location?.href;
  let recordObjectResult: BridgeResult<RecordObjectSnapshot>;
  try {
    recordObjectResult = await readSnapshot({
      fieldLimit: RECORD_EXPORT_FIELD_LIMIT,
      sublistFieldLimit: RECORD_EXPORT_SUBLIST_FIELD_LIMIT,
      sublistLineLimit: RECORD_EXPORT_SUBLIST_LINE_LIMIT,
    }, 12000);
  } catch (error) {
    recordObjectResult = {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const currentUrl = getDocument(root).location?.href;
  if (initialDocumentUrl === url && currentUrl !== url) {
    recordObjectResult = { ok: false, error: 'Record Exporter target changed before capture completed.' };
  }
  return buildRecordExportPayload(snapshot, recordObjectResult);
}

export function serializeRecordFieldsToCsv(snapshot: Pick<RecordExportSnapshot, 'fields'>): string {
  return serializeRowsToCsv(snapshot.fields, ['id', 'label', 'value', 'uiMode']);
}

export function serializeRecordSublistsToCsv(snapshot: Pick<RecordExportSnapshot, 'sublists'>): string {
  const rows = snapshot.sublists.map((sublist) => ({
    id: sublist.id,
    label: sublist.label,
    rowCount: sublist.rowCount,
    columnCount: sublist.columnCount,
    columns: sublist.columns.map((column) => column.id || column.label).join('; '),
    uiMode: sublist.uiMode,
  }));

  return serializeRowsToCsv(rows, ['id', 'label', 'rowCount', 'columnCount', 'columns', 'uiMode']);
}

export function serializeRecordObjectFieldsToCsv(payload: Pick<RecordExportPayload, 'recordObject'>): string {
  if ('error' in payload.recordObject) return 'id,value,text';
  return serializeRowsToCsv(
    payload.recordObject.fields.map((field) => ({ id: field.id, value: field.value, text: field.text })),
    ['id', 'value', 'text'],
  );
}

export async function writeRecordExporterClipboardText(value: string): Promise<void> {
  const writeText = navigator.clipboard?.writeText?.bind(navigator.clipboard);
  if (writeText) {
    try {
      await writeText(value);
      return;
    } catch {
      // Content-script clipboard access can be denied; use a local selection fallback.
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.position = 'absolute';
  textarea.style.top = '0';
  document.body.append(textarea);
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);
  let copied = false;
  try {
    copied = typeof document.execCommand === 'function' && document.execCommand('copy');
  } finally {
    textarea.remove();
  }
  if (!copied) throw new Error('Clipboard copy unavailable.');
}

function appendRecordExportCopyButton(parent: HTMLElement, label: string, value: () => string, status: HTMLElement): void {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  let copying = false;
  button.addEventListener('click', async () => {
    if (copying) return;
    copying = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = 'Copying...';
    status.textContent = `Copying ${label.toLowerCase()}...`;
    try {
      await writeRecordExporterClipboardText(value());
      button.textContent = 'Copied';
      status.textContent = `${label} copied.`;
    } catch {
      button.textContent = 'Retry copy';
      status.textContent = `${label} could not be copied. Try again.`;
    } finally {
      copying = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  });
  parent.appendChild(button);
}

function makeTable(headers: string[]): HTMLTableElement {
  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');

  for (const header of headers) {
    const th = document.createElement('th');
    th.textContent = header;
    headerRow.appendChild(th);
  }

  thead.appendChild(headerRow);
  table.appendChild(thead);
  table.appendChild(document.createElement('tbody'));
  return table;
}

function appendCell(row: HTMLTableRowElement, value: string | number): void {
  const cell = document.createElement('td');
  cell.textContent = String(value);
  row.appendChild(cell);
}

export function renderRecordExporterPanel(container: HTMLElement, snapshot: RecordExportPayload): void {
  const root = document.createElement('div');

  if (!snapshot.supportedPage) {
    const unavailable = document.createElement('p');
    unavailable.setAttribute('role', 'status');
    unavailable.textContent = snapshot.supportReason ?? 'Open a supported NetSuite record view page.';
    root.appendChild(unavailable);
    container.textContent = '';
    container.appendChild(root);
    return;
  }

  const summary = document.createElement('p');
  summary.textContent = [
    `Page: ${snapshot.context.pageType}`,
    snapshot.context.accountId ? `Account: ${snapshot.context.accountId}` : '',
    `Env: ${snapshot.context.environment}`,
    `UI: ${snapshot.context.uiMode}`,
  ].filter(Boolean).join(' | ');
  root.appendChild(summary);

  appendMetric(root, 'Fields', snapshot.fields.length);
  appendMetric(root, 'Sublists', snapshot.sublists.length);
  appendMetric(
    root,
    'Visible capture',
    `${snapshot.capture.fieldsCaptured} fields from ${snapshot.capture.fieldCandidatesCaptured}/${snapshot.capture.fieldCandidatesTotal} candidates | ${snapshot.capture.sublistsCaptured} sublists from ${snapshot.capture.sublistCandidatesCaptured}/${snapshot.capture.sublistCandidatesTotal} candidates${snapshot.capture.truncated ? ' | truncated' : ' | complete'}`,
  );
  if (snapshot.capture.excludedSensitiveFields) {
    appendMetric(root, 'Sensitive fields excluded', snapshot.capture.excludedSensitiveFields);
  }
  if ('error' in snapshot.recordObject) {
    appendMetric(root, 'Bounded record object', `Unavailable: ${snapshot.recordObject.error}`);
  } else {
    appendMetric(
      root,
      'Bounded record object',
      `${snapshot.recordObject.type || '(unknown type)'} ${snapshot.recordObject.id || ''} | ${snapshot.recordObject.fields.length} fields | ${snapshot.recordObject.sublists.length} sublists`,
    );
    appendMetric(
      root,
      'Capture limits',
      `${snapshot.limits.fieldLimit} body fields | ${snapshot.limits.sublistLimit} sublists | ${snapshot.limits.sublistFieldLimit} columns and ${snapshot.limits.sublistLineLimit} rows per sublist`,
    );
    for (const warning of snapshot.recordObject.warnings) appendMetric(root, 'Record object warning', warning);
    for (const sublist of snapshot.recordObject.sublists) {
      if (sublist.truncated) appendMetric(root, 'Truncated sublist', `${sublist.id}: ${sublist.rows.length}/${sublist.lineCount} rows captured`);
      for (const warning of sublist.warnings ?? []) appendMetric(root, `${sublist.id} warning`, warning);
    }
  }

  const toolbar = document.createElement('div');
  toolbar.style.display = 'flex';
  toolbar.style.flexWrap = 'wrap';
  toolbar.style.gap = '8px';
  toolbar.style.marginBottom = '10px';
  const copyStatus = document.createElement('p');
  copyStatus.className = 'muted';
  copyStatus.setAttribute('role', 'status');
  copyStatus.setAttribute('aria-live', 'polite');
  appendRecordExportCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(snapshot, null, 2), copyStatus);
  appendRecordExportCopyButton(toolbar, 'Copy visible fields CSV', () => serializeRecordFieldsToCsv(snapshot), copyStatus);
  appendRecordExportCopyButton(toolbar, 'Copy visible sublists CSV', () => serializeRecordSublistsToCsv(snapshot), copyStatus);
  if (!('error' in snapshot.recordObject)) {
    appendRecordExportCopyButton(toolbar, 'Copy record fields CSV', () => serializeRecordObjectFieldsToCsv(snapshot), copyStatus);
  }
  root.appendChild(toolbar);
  root.appendChild(copyStatus);

  const fieldTitle = document.createElement('h3');
  fieldTitle.textContent = 'Fields';
  root.appendChild(fieldTitle);

  const fieldTable = makeTable(['ID', 'Label', 'Value']);
  for (const field of snapshot.fields.slice(0, 50)) {
    const row = document.createElement('tr');
    appendCell(row, field.id);
    appendCell(row, field.label);
    appendCell(row, field.value);
    fieldTable.tBodies[0].appendChild(row);
  }
  root.appendChild(fieldTable);

  if (snapshot.fields.length > 50) {
    appendMetric(root, 'Displayed fields', '50 (full export is available from copy buttons)');
  }

  const sublistTitle = document.createElement('h3');
  sublistTitle.textContent = 'Sublists';
  root.appendChild(sublistTitle);

  const sublistTable = makeTable(['ID', 'Label', 'Rows', 'Columns']);
  for (const sublist of snapshot.sublists) {
    const row = document.createElement('tr');
    appendCell(row, sublist.id);
    appendCell(row, sublist.label);
    appendCell(row, sublist.rowCount);
    appendCell(row, sublist.columnCount);
    sublistTable.tBodies[0].appendChild(row);
  }
  root.appendChild(sublistTable);

  container.textContent = '';
  container.appendChild(root);
}

async function render(
  container: HTMLElement,
  signal: AbortSignal | undefined,
  helpers?: FeaturePanelHelpers,
): Promise<void> {
  if (signal?.aborted) return;
  container.textContent = 'Reading visible fields and bounded NetSuite record data...';
  helpers?.setStatus('Reading visible fields and bounded NetSuite record data...');
  const payload = await loadRecordExportPayload(location.href, document);
  if (signal?.aborted) return;
  renderRecordExporterPanel(container, payload);
  if (signal?.aborted) return;
  helpers?.setStatus(
    'error' in payload.recordObject
      ? { text: 'Record Exporter ready with visible DOM fallback; bounded record data is unavailable.', tone: 'warning' }
      : { text: 'Record Exporter ready with bounded record data.', tone: 'success' },
  );
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-exporter', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context.scope?.signal, helpers);
  },
};

export default entry;
