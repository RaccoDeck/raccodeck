import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { appendText } from '../../core/ui-kit/content';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { downloadTextFile } from '../../core/export/download';
import { buildExportFilename } from '../../core/export/filenames';
import { getNetSuiteUrlContext } from '../../core/netsuite/detector';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import { createSvgIcon } from '../../core/icons/svg-icon';
import {
  runRecordWriteOperation,
  type SuiteRunnerExecutionType,
  type SuiteRunnerOperation,
  type SuiteRunnerResult,
} from '../../core/page-bridge/page-write-runner';
import { isReadOnlySuiteQl } from '../../core/page-bridge/page-bridge';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { getFeatureToggles, isFeatureEnabled } from '../../core/storage/feature-toggles';
import {
  getHighRiskAuditLog,
  type BeginHighRiskActionInput,
  type CompleteHighRiskActionInput,
  type CreateHighRiskAuditEntryV2Input,
  type HighRiskAuditEntryV2,
  type HighRiskAuditRecord,
  type HighRiskAuditStatusV2,
} from '../../core/storage/write-power-mode';
import {
  buildSuiteRunnerAuditEntryForFeature,
  buildSuiteRunnerOperation,
  detectSuiteRunnerApis,
  detectSuiteRunnerMutationApis,
  executeAuditedSuiteRunnerOperation,
  hashSuiteRunnerSource,
} from '../../core/suite-runner/execution-service';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { formatDate, subscribeToLocale, t } from '../../ui/i18n';
import { suiteRunnerGatedManifest } from './module.manifest';

const DEFAULT_TIMEOUT_MS = 10000;
const MAX_TIMEOUT_MS = 30000;
const DEFAULT_SUITEQL = 'SELECT id, scriptid FROM script FETCH FIRST 10 ROWS ONLY';
const DEFAULT_SCRIPT = 'return { href: location.href, title: document.title };';
let runnerTabSequence = 0;
type RunnerLabels = Array<() => void>;

function appendRunnerLabel(parent: HTMLElement, tag: keyof HTMLElementTagNameMap, key: string, fallback: string,
  labels: RunnerLabels, suffix: () => string = () => '', className?: string): HTMLElement {
  const node = appendText(parent, tag, '', className);
  const refresh = () => { node.textContent = t(key, fallback) + suffix(); };
  refresh(); labels.push(refresh);
  return node;
}

function runnerObservedDate(value: string): string {
  const date = new Date(value);
  return value.trim() && Number.isFinite(date.getTime())
    ? formatDate(date, { dateStyle: 'short', timeStyle: 'medium' })
    : t('observedValueUnknown', 'Unknown');
}

export {
  buildSuiteRunnerOperation,
  detectSuiteRunnerApis,
  detectSuiteRunnerMutationApis,
  hashSuiteRunnerSource,
};

export function normalizeSuiteRunnerModuleId(value: string): string | undefined {
  const moduleId = value.trim();
  return /^N\/[A-Za-z][A-Za-z0-9_\/]*$/.test(moduleId) ? moduleId : undefined;
}

export function buildSuiteRunnerModuleLoadSource(moduleId: string): string {
  const normalized = normalizeSuiteRunnerModuleId(moduleId);
  if (!normalized) throw new Error('Module ID must use the N/<module> form.');
  const quoted = JSON.stringify(normalized);
  return `return new Promise((resolve, reject) => {
  require([${quoted}], (module) => resolve({ moduleId: ${quoted}, exportKeys: Object.keys(module || {}).sort().slice(0, 100) }), reject);
});`;
}

export function normalizeSuiteRunnerRecordType(value: string): string | undefined {
  const recordType = value.trim().toLowerCase();
  return /^[a-z][a-z0-9_]*$/.test(recordType) ? recordType : undefined;
}

export function normalizeSuiteRunnerRecordId(value: string): string | undefined {
  const recordId = value.trim();
  return /^[1-9]\d*$/.test(recordId) ? recordId : undefined;
}

export function normalizeSuiteRunnerRecordFieldIds(value: string): string[] | undefined {
  const fieldIds = value.split(/[\s,]+/).map((fieldId) => fieldId.trim()).filter(Boolean);
  if (fieldIds.length > 25 || fieldIds.some((fieldId) => !/^[A-Za-z][A-Za-z0-9_]*$/.test(fieldId))) return undefined;
  return [...new Set(fieldIds)];
}
export interface SuiteRunnerSublistField {
  fieldId: string;
  sublistId: string;
}

export function normalizeSuiteRunnerSublistFields(value: string): SuiteRunnerSublistField[] | undefined {
  const pairs = value.split(/[\s,]+/).map((pair) => pair.trim()).filter(Boolean);
  if (pairs.length > 10) return undefined;
  const seen = new Set<string>();
  const normalized: SuiteRunnerSublistField[] = [];
  for (const pair of pairs) {
    const [sublistId, fieldId, extra] = pair.split(':');
    if (extra !== undefined || !/^[A-Za-z][A-Za-z0-9_]*$/.test(sublistId ?? '') || !/^[A-Za-z][A-Za-z0-9_]*$/.test(fieldId ?? '')) return undefined;
    const key = `${sublistId}:${fieldId}`;
    if (!seen.has(key)) { seen.add(key); normalized.push({ sublistId, fieldId }); }
  }
  return normalized;
}
export function buildSuiteRunnerRecordLoadSource(recordType: string, recordId: string, requestedFieldIds = '', requestedSublistFields = ''): string {
  const normalizedType = normalizeSuiteRunnerRecordType(recordType);
  const normalizedId = normalizeSuiteRunnerRecordId(recordId);
  const normalizedFieldIds = normalizeSuiteRunnerRecordFieldIds(requestedFieldIds);
  const normalizedSublistFields = normalizeSuiteRunnerSublistFields(requestedSublistFields);
  if (!normalizedType || !normalizedId) throw new Error('Record type and a positive internal ID are required.');
  if (!normalizedFieldIds) throw new Error('Record fields must be comma- or space-separated field IDs (up to 25).');
  if (!normalizedSublistFields) throw new Error('Sublist fields must use sublistId:fieldId entries (up to 10).');
  const quotedType = JSON.stringify(normalizedType);
  const quotedId = JSON.stringify(Number(normalizedId));
  const quotedFieldIds = JSON.stringify(normalizedFieldIds);
  const quotedSublistFields = JSON.stringify(normalizedSublistFields);
  return `return new Promise((resolve, reject) => {
  require(['N/record'], (record) => {
    try {
      const recordObject = record.load({ type: ${quotedType}, id: ${quotedId}, isDynamic: false });
      const fields = (recordObject.getFields ? recordObject.getFields() : []).slice().sort();
      const sublists = (recordObject.getSublists ? recordObject.getSublists() : []).slice().sort().map((id) => {
        try { return { id, lineCount: recordObject.getLineCount({ sublistId: id }) }; }
        catch (_error) { return { id, lineCount: null }; }
      });
      const requestedValues = {};
      ${quotedFieldIds}.forEach((fieldId) => {
        try {
          const value = recordObject.getValue({ fieldId });
          const entry = typeof value === 'string'
            ? { value: value.slice(0, 500), truncated: value.length > 500 }
            : Array.isArray(value)
              ? { value: value.slice(0, 10).map((item) => String(item).slice(0, 100)), truncated: value.length > 10 }
              : { value: value === undefined ? null : value, truncated: false };
          try {
            const text = recordObject.getText({ fieldId });
            if (typeof text === 'string') { entry.text = text.slice(0, 500); entry.textTruncated = text.length > 500; }
            else if (Array.isArray(text)) { entry.text = text.slice(0, 10).map((item) => String(item).slice(0, 100)); entry.textTruncated = text.length > 10; }
          } catch (_error) { /* Display text is optional and never retried. */ }
          requestedValues[fieldId] = entry;
        } catch (_error) { requestedValues[fieldId] = { error: 'unavailable' }; }
      });
      const requestedSublistValues = {};
      ${quotedSublistFields}.forEach(({ sublistId, fieldId }) => {
        let lineCount;
        try { lineCount = recordObject.getLineCount({ sublistId }); }
        catch (_error) { requestedSublistValues[sublistId + '.' + fieldId] = { error: 'unavailable' }; return; }
        const values = [];
        for (let line = 0; line < Math.min(lineCount, 20); line += 1) {
          try {
            const value = recordObject.getSublistValue({ sublistId, fieldId, line });
            const entry = typeof value === 'string'
              ? { line: line + 1, value: value.slice(0, 500), truncated: value.length > 500 }
              : { line: line + 1, value: value === undefined ? null : value, truncated: false };
            try {
              const text = recordObject.getSublistText({ sublistId, fieldId, line });
              if (typeof text === 'string') { entry.text = text.slice(0, 500); entry.textTruncated = text.length > 500; }
            } catch (_error) { /* Display text is optional and never retried. */ }
            values.push(entry);
          } catch (_error) { values.push({ line: line + 1, error: 'unavailable' }); }
        }
        requestedSublistValues[sublistId + '.' + fieldId] = { lineCount, truncated: lineCount > 20, values };
      });
      resolve({ recordType: ${quotedType}, recordId: ${quotedId}, fieldCount: fields.length, fields: fields.slice(0, 100), requestedValues, requestedSublistValues, sublists: sublists.slice(0, 50) });
    } catch (error) { reject(error); }
  }, reject);
});`;
}
export function buildSuiteRunnerAuditEntry(
  operation: SuiteRunnerOperation,
  status: HighRiskAuditStatusV2,
  contextUrl: string,
  result?: SuiteRunnerResult,
  error?: string,
  pageRoot: ParentNode = document,
): CreateHighRiskAuditEntryV2Input {
  return buildSuiteRunnerAuditEntryForFeature(
    suiteRunnerGatedManifest.id,
    operation,
    status,
    contextUrl,
    result,
    error,
    pageRoot,
  );
}

function renderStyle(root: HTMLElement): void {
  const style = root.ownerDocument.createElement('style');
  style.textContent = `
    .nsp-suite-runner { display: grid; gap: 12px; max-width: 1120px; min-width: 0; color: var(--nsp-rds-text-primary, #161513); }
    .nsp-suite-runner section { border: 1px solid var(--nsp-rds-border-divider, #d7d5d2); border-radius: 4px; padding: 10px; min-width: 0; overflow-wrap: anywhere; }
    .nsp-suite-runner h3 { margin: 0 0 8px; }
    .nsp-suite-runner label { display: grid; gap: 4px; }
    .nsp-suite-runner textarea { min-height: 180px; min-width: 0; max-width: 100%; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; }
    .nsp-suite-runner .grid { display: grid; gap: 8px; grid-template-columns: repeat(2, minmax(220px, 1fr)); }
    .nsp-suite-runner .toolbar { display: flex; flex-wrap: wrap; gap: 8px; }
    .nsp-suite-runner .muted { color: var(--nsp-rds-text-secondary, #5f5b56); }
    .nsp-suite-runner .warning { color: var(--nsp-rds-text-warning, #8a6116); }
    .nsp-suite-runner .error { color: var(--nsp-rds-text-danger, #ba0000); }
    .nsp-suite-runner .success { color: var(--nsp-rds-text-success, #257a3e); }
    .nsp-suite-runner .phrase { background: var(--nsp-rds-surface-subtle, #f8f6f2); border-left: 3px solid var(--nsp-rds-border-warning, #d9bd62); padding: 8px; white-space: pre-wrap; }
    .nsp-suite-runner .nsp-suite-runner-table-scroll { overflow-x: auto; max-width: 100%; }
    .nsp-suite-runner pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .nsp-suite-runner table { width: 100%; }
    @media (max-width: 760px) {
      .nsp-suite-runner .grid { grid-template-columns: 1fr; }
    }
  `;
  root.append(style);
}

function normalizeTimeout(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_TIMEOUT_MS;
  return Math.max(1000, Math.min(MAX_TIMEOUT_MS, Math.round(parsed)));
}

function defaultSource(executionType: SuiteRunnerExecutionType): string {
  return executionType === 'suiteql' ? DEFAULT_SUITEQL : DEFAULT_SCRIPT;
}

function renderSuiteRunnerLockedState(root: HTMLElement, labels: RunnerLabels): void {
  const section = root.ownerDocument.createElement('section');
  appendRunnerLabel(section, 'h3', 'suiteRunnerDisabledHeading', 'SuiteRunner module disabled', labels);
  appendRunnerLabel(section, 'p', 'suiteRunnerEnableHint', 'Enable SuiteRunner to explicitly launch audited snippets in the current NetSuite page.', labels, undefined, 'warning');
  appendRunnerLabel(section, 'p', 'suiteRunnerExplicitRunHint', 'Snippets never execute on load. Every run is user-initiated, account-scoped, bounded, and audited.', labels, undefined, 'muted');
  root.append(section);
}

export function buildSuiteRunnerResultExport(result: SuiteRunnerResult): { content: string; filename: string; mimeType: string } {
  return {
    content: JSON.stringify(result, null, 2),
    filename: buildExportFilename(['netsuite', 'suite-runner', result.executionType, result.codeHash], 'json'),
    mimeType: 'application/json;charset=utf-8',
  };
}

function appendRunnerResultExportActions(parent: HTMLElement, result: SuiteRunnerResult, current: () => boolean, labels: RunnerLabels, signal: AbortSignal): () => void {
  const panelDocument = parent.ownerDocument;
  const activity = new AbortController();
  let copying = false;
  let feedback: { key: string; fallback: string; tone: string } | undefined;
  const actions = panelDocument.createElement('div');
  actions.className = 'toolbar';
  const copy = panelDocument.createElement('button');
  copy.type = 'button';
  copy.dataset.testid = 'suite-runner-copy-result';
  const download = panelDocument.createElement('button');
  download.type = 'button';
  download.dataset.testid = 'suite-runner-download-result';
  const status = panelDocument.createElement('p');
  status.dataset.testid = 'suite-runner-copy-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const refreshCopy = () => {
    copy.textContent = t('suiteRunnerCopyResult', 'Copy result JSON');
    copy.disabled = copying || activity.signal.aborted || !current();
    download.textContent = t('suiteRunnerDownloadResult', 'Download result JSON');
    download.disabled = activity.signal.aborted || !current();
    status.textContent = feedback ? t(feedback.key, feedback.fallback) : '';
    status.className = feedback?.tone ?? 'muted';
  };
  const revoke = () => {
    activity.abort();
    copying = false; feedback = undefined;
    copy.disabled = true; copy.removeAttribute('aria-busy'); status.removeAttribute('aria-busy');
    download.disabled = true;
    status.textContent = '';
  };
  signal.addEventListener('abort', revoke, { once: true });
  if (signal.aborted) revoke();
  refreshCopy(); labels.push(refreshCopy);
  copy.addEventListener('click', async () => {
    if (copying || activity.signal.aborted || !current()) return;
    copying = true;
    feedback = { key: 'suiteRunnerCopyingResult', fallback: 'Copying result JSON...', tone: 'muted' };
    copy.setAttribute('aria-busy', 'true'); status.setAttribute('aria-busy', 'true'); refreshCopy();
    try {
      await copyTextToClipboard(buildSuiteRunnerResultExport(result).content, panelDocument, {
        allowFallback: false, timeoutMs: 5000, signal: activity.signal,
      });
      if (activity.signal.aborted || !current()) return;
      feedback = { key: 'suiteRunnerResultCopied', fallback: 'Result JSON copied.', tone: 'success' };
    } catch (error) {
      if (activity.signal.aborted || !current()) return;
      const message = error instanceof Error ? error.message : '';
      feedback = message === 'Clipboard timed out.'
        ? { key: 'suiteRunnerClipboardTimeout', fallback: 'Clipboard confirmation timed out. The browser may still finish copying.', tone: 'warning' }
        : message === 'Clipboard is unavailable.'
          ? { key: 'suiteRunnerClipboardUnavailable', fallback: 'Clipboard is unavailable in this document.', tone: 'warning' }
          : { key: 'suiteRunnerCopyFailed', fallback: 'Result JSON could not be copied. Try again.', tone: 'error' };
    } finally {
      if (!activity.signal.aborted && current()) {
        copying = false;
        copy.removeAttribute('aria-busy'); status.removeAttribute('aria-busy'); refreshCopy();
      }
    }
  });
  download.addEventListener('click', () => {
    if (activity.signal.aborted || !current()) return;
    const exportData = buildSuiteRunnerResultExport(result);
    downloadTextFile(exportData.filename, exportData.content, exportData.mimeType, panelDocument);
  });
  actions.append(copy, download);
  parent.append(actions, status);
  return () => { signal.removeEventListener('abort', revoke); revoke(); };
}

function renderRunnerResult(parent: HTMLElement, result: SuiteRunnerResult, current: () => boolean, labels: RunnerLabels, receivedAt: string, signal: AbortSignal): () => void {
  appendRunnerLabel(parent, 'h3', 'suiteRunnerResultHeading', 'Result', labels);
  appendRunnerLabel(parent, 'p', 'suiteRunnerResponseReceived', 'Response received', labels,
    () => ` (${result.executionType}; ${result.elapsedMs} ms).`, 'muted');
  const received = parent.ownerDocument.createElement('p');
  received.dataset.testid = 'suite-runner-received-at';
  appendRunnerLabel(received, 'span', 'suiteRunnerOutcomeReceivedAt', 'Outcome received locally at', labels, () => ': ');
  const time = parent.ownerDocument.createElement('time');
  time.dateTime = receivedAt;
  const refreshTime = () => { time.textContent = runnerObservedDate(receivedAt); };
  refreshTime(); labels.push(refreshTime); received.append(time); parent.append(received);
  const count = appendRunnerLabel(parent, 'p', 'suiteRunnerRowsDisplayedReceived', 'Rows displayed / received', labels,
    () => result.rows === undefined ? ': ' + t('observedValueUnknown', 'Unknown') : `: ${Math.min(25, result.rows.length)} / ${result.rows.length}`, 'muted');
  count.dataset.testid = 'suite-runner-row-count';
  if (result.rows?.length) {
    const panelDocument = parent.ownerDocument;
    const columns = result.columns?.length ? result.columns : Object.keys(result.rows[0] ?? {});
    const table = panelDocument.createElement('table');
    appendRunnerLabel(table, 'caption', 'suiteRunnerReceivedRowsCaption', 'Received response rows (bounded display)', labels);
    const head = panelDocument.createElement('thead');
    const header = panelDocument.createElement('tr');
    for (const column of columns) appendText(header, 'th', column).setAttribute('scope', 'col');
    head.append(header);
    const body = panelDocument.createElement('tbody');
    for (const row of result.rows.slice(0, 25)) {
      const tr = panelDocument.createElement('tr');
      for (const column of columns) appendText(tr, 'td', String(row[column] ?? ''));
      body.append(tr);
    }
    table.append(head, body);
    const scroll = panelDocument.createElement('div');
    scroll.className = 'nsp-suite-runner-table-scroll'; scroll.append(table); parent.append(scroll);
  } else {
    const pre = parent.ownerDocument.createElement('pre');
    if (result.resultPreview) pre.textContent = result.resultPreview;
    else {
      const refresh = () => { pre.textContent = t('suiteRunnerEmptyResult', '(empty result)'); };
      refresh(); labels.push(refresh);
    }
    parent.append(pre);
  }
  return appendRunnerResultExportActions(parent, result, current, labels, signal);
}
function renderAudit(parent: HTMLElement, entries: readonly HighRiskAuditRecord[], labels: RunnerLabels): void {
  appendRunnerLabel(parent, 'h3', 'suiteRunnerAuditHeading', 'High-risk audit', labels);
  const runnerEntries = entries.filter((entry) =>
    entry.operation === 'suiteqlExecute' ||
    entry.operation === 'suitescript1Execute' ||
    entry.operation === 'suitescript2Execute',
  );
  const count = appendRunnerLabel(parent, 'p', 'suiteRunnerAuditDisplayedMatching', 'Audit entries displayed / matching received local snapshot', labels,
    () => `: ${Math.min(8, runnerEntries.length)} / ${runnerEntries.length}`, 'muted');
  count.dataset.testid = 'suite-runner-audit-count';
  if (!runnerEntries.length) {
    appendRunnerLabel(parent, 'p', 'suiteRunnerAuditEmpty', 'No matching entries in this local audit snapshot.', labels, undefined, 'muted');
    return;
  }

  const panelDocument = parent.ownerDocument;
  const table = panelDocument.createElement('table');
  appendRunnerLabel(table, 'caption', 'suiteRunnerAuditSnapshotCaption', 'Local SuiteRunner audit snapshot', labels);
  const head = panelDocument.createElement('thead');
  const header = panelDocument.createElement('tr');
  for (const [key, label] of [['suiteRunnerAuditTime', 'Time'], ['suiteRunnerAuditStatus', 'Status'], ['suiteRunnerAuditOperation', 'Operation'], ['suiteRunnerAuditTarget', 'Target'], ['suiteRunnerResultHeading', 'Result']]) {
    appendRunnerLabel(header, 'th', key, label, labels).setAttribute('scope', 'col');
  }
  head.append(header);
  const body = panelDocument.createElement('tbody');
  for (const entry of runnerEntries.slice(0, 8)) {
    const row = panelDocument.createElement('tr');
    const version2 = 'schemaVersion' in entry && entry.schemaVersion === 2;
    appendRunnerLabel(row, 'td', version2 ? 'suiteRunnerIntentRecordedAt' : 'suiteRunnerLocalEntryTime',
      version2 ? 'Intent recorded at' : 'Local entry time', labels, () => ': ' + runnerObservedDate(entry.timestamp));
    appendText(row, 'td', entry.status);
    appendText(row, 'td', entry.operation);
    appendText(row, 'td', entry.targetLabel ?? entry.codeHash ?? '');
    appendText(row, 'td', entry.resultPreview ?? entry.error ?? '');
    body.append(row);
  }
  table.append(head, body);
  const scroll = panelDocument.createElement('div'); scroll.className = 'nsp-suite-runner-table-scroll';
  scroll.append(table); parent.append(scroll);
}

interface SuiteRunnerView {
  active: boolean;
  generation: number;
  invalidate?: () => void;
}

export function renderSuiteRunnerGatedPanel(
  container: HTMLElement,
  context: FeatureContext,
  options: {
    auditEntries?: HighRiskAuditRecord[];
    onBeginAuditEntry?: (input: BeginHighRiskActionInput) => Promise<HighRiskAuditEntryV2>;
    onCompleteAuditEntry?: (
      intent: HighRiskAuditEntryV2,
      outcome: CompleteHighRiskActionInput,
    ) => Promise<unknown>;
    onRunOperation?: typeof runRecordWriteOperation;
    suiteRunnerEnabled?: boolean;
    view?: SuiteRunnerView;
  } = {},
): void {
  const panelDocument = container.ownerDocument;
  const pageDocument = context.uiAdapter?.contentDocument ?? panelDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? panelDocument;
  const hostWindow = hostDocument.defaultView ?? window;
  const currentPageUrl = () => getNetSuiteApplicationDocumentUrl(pageDocument) ?? (context.uiAdapter ? '' : context.url);
  const pageUrl = currentPageUrl();
  const hostUrl = hostWindow.location.href;
  const targetCurrent = () => Boolean(pageUrl) && (!context.uiAdapter || context.uiAdapter.contentDocument === pageDocument)
    && currentPageUrl() === pageUrl
    && hostWindow.location.href === hostUrl;
  let busy = false;
  let generation = 0;
  let pending: AbortController | undefined;
  let releaseResultActions: (() => void) | undefined;
  const root = panelDocument.createElement('div');
  const labels: RunnerLabels = [];
  const resultLabels: RunnerLabels = [];
  let refreshOutcomeStatus: (() => void) | undefined;
  const installLocaleRefresh = () => {
    if (context.scope) context.scope.add(subscribeToLocale(() => {
      if (context.scope?.signal.aborted || !root.isConnected) return;
      labels.forEach(refresh => refresh()); resultLabels.forEach(refresh => refresh());
      refreshOutcomeStatus?.();
    }));
  };
  root.className = 'nsp-suite-runner';
  renderStyle(root);

  const suiteRunnerEnabled = options.suiteRunnerEnabled ?? true;
  const netSuiteContext = getNetSuiteUrlContext(pageUrl, pageDocument);
  const account = netSuiteContext.accountId;
  const observedRole = buildFeatureExclusionContext(pageUrl, pageDocument).role;

  const summary = panelDocument.createElement('section');
  appendText(summary, 'h3', 'SuiteRunner');
  const accountSummary = appendText(summary, 'p', '', 'muted');
  accountSummary.dataset.testid = 'suite-runner-context';
  const refreshContext = () => {
    const unknown = t('observedValueUnknown', 'Unknown');
    accountSummary.textContent = `${t('suiteRunnerObservedAccount', 'Account')}: ${account || unknown}; ${t('suiteRunnerObservedRole', 'Role')}: ${observedRole || unknown}; ${t('suiteRunnerObservedEnvironment', 'Environment')}: ${netSuiteContext.environment === 'unknown' ? unknown : netSuiteContext.environment}.`;
  };
  refreshContext(); labels.push(refreshContext);
  appendRunnerLabel(summary, 'p', 'suiteRunnerOperatorWarning', 'Use this only on an intended NetSuite tab. Mutation detection is a static hint; enabled SuiteRunner snippets may read or change data with the current NetSuite session.', labels, undefined, 'warning');
  const isHomePage = netSuiteContext.pageType === 'home';
  if (isHomePage) {
    appendRunnerLabel(summary, 'p', 'suiteRunnerHomeWarning', 'SuiteScript 2.x RequireJS is not loaded on NetSuite Home/Dashboard pages. Use SuiteQL, or run SuiteScript snippets on a record or transaction page.', labels, undefined, 'warning');
  }
  root.append(summary);

  if (!suiteRunnerEnabled) {
    renderSuiteRunnerLockedState(root, labels);
    const audit = panelDocument.createElement('section');
    renderAudit(audit, options.auditEntries ?? [], labels);
    root.append(audit);
    container.textContent = '';
    container.append(root);
    installLocaleRefresh();
    return;
  }

  const editor = panelDocument.createElement('section');
  appendRunnerLabel(editor, 'h3', 'suiteRunnerEditorHeading', 'Runner', labels);
  const grid = panelDocument.createElement('div');
  grid.className = 'grid';

  const typeLabel = panelDocument.createElement('label');
  appendRunnerLabel(typeLabel, 'span', 'suiteRunnerExecutionTypeLabel', 'Execution type', labels);
  const typeSelect = panelDocument.createElement('select');
  typeSelect.dataset.testid = 'suite-runner-type';
  for (const [value, label] of [
    ['suiteql', 'SuiteQL'],
    ['suitescript2', 'SuiteScript 2.x page-context'],
    ['suitescript1', 'SuiteScript 1.0 page-context'],
  ] as const) {
    const option = panelDocument.createElement('option');
    option.value = value;
    const refresh = () => { option.textContent = value === 'suiteql' ? label : label.replace('page-context', t('suiteRunnerPageContext', 'page-context')); };
    refresh(); labels.push(refresh);
    typeSelect.append(option);
  }
  typeLabel.append(typeSelect);
  grid.append(typeLabel);

  const timeoutLabel = panelDocument.createElement('label');
  appendRunnerLabel(timeoutLabel, 'span', 'suiteRunnerTimeoutLabel', 'Timeout ms', labels);
  const timeoutInput = panelDocument.createElement('input');
  timeoutInput.dataset.testid = 'suite-runner-timeout';
  timeoutInput.type = 'number';
  timeoutInput.min = '1000';
  timeoutInput.max = String(MAX_TIMEOUT_MS);
  timeoutInput.step = '1000';
  timeoutInput.value = String(DEFAULT_TIMEOUT_MS);
  timeoutLabel.append(timeoutInput);
  grid.append(timeoutLabel);

  editor.append(grid);

  const moduleLabel = panelDocument.createElement('label');
  appendRunnerLabel(moduleLabel, 'span', 'suiteRunnerModuleIdLabel', 'N module to load', labels);
  const moduleId = panelDocument.createElement('input');
  moduleId.dataset.testid = 'suite-runner-module-id';
  moduleId.value = 'N/runtime';
  moduleId.autocomplete = 'off';
  moduleLabel.append(moduleId);
  const prepareModule = panelDocument.createElement('button');
  prepareModule.type = 'button';
  prepareModule.dataset.testid = 'suite-runner-prepare-module';
  prepareModule.textContent = t('suiteRunnerPrepareModule', 'Prepare module load');
  labels.push(() => { prepareModule.textContent = t('suiteRunnerPrepareModule', 'Prepare module load'); });
  const moduleHelp = panelDocument.createElement('p');
  moduleHelp.className = 'muted';
  moduleHelp.textContent = t('suiteRunnerModuleHelp', 'Prepares a read-only require() snippet for an N/<module> ID. Review the generated source before running it.');
  labels.push(() => { moduleHelp.textContent = t('suiteRunnerModuleHelp', 'Prepares a read-only require() snippet for an N/<module> ID. Review the generated source before running it.'); });
  editor.append(moduleLabel, prepareModule, moduleHelp);

  const recordConsoleGrid = panelDocument.createElement('div');
  recordConsoleGrid.className = 'grid';
  const recordTypeLabel = panelDocument.createElement('label');
  appendRunnerLabel(recordTypeLabel, 'span', 'suiteRunnerRecordTypeLabel', 'Record type', labels);
  const recordType = panelDocument.createElement('input');
  recordType.dataset.testid = 'suite-runner-record-type';
  recordType.value = 'customer';
  recordType.autocomplete = 'off';
  recordTypeLabel.append(recordType);
  const recordIdLabel = panelDocument.createElement('label');
  appendRunnerLabel(recordIdLabel, 'span', 'suiteRunnerRecordIdLabel', 'Record internal ID', labels);
  const recordId = panelDocument.createElement('input');
  recordId.dataset.testid = 'suite-runner-record-id';
  recordId.type = 'text';
  recordId.inputMode = 'numeric';
  recordId.autocomplete = 'off';
  recordIdLabel.append(recordId);
  const recordSublistFieldsLabel = panelDocument.createElement('label');
  appendRunnerLabel(recordSublistFieldsLabel, 'span', 'suiteRunnerRecordSublistFieldsLabel', 'Sublist fields to read (optional)', labels);
  const recordSublistFields = panelDocument.createElement('input');
  recordSublistFields.dataset.testid = 'suite-runner-record-sublist-fields';
  recordSublistFields.placeholder = t('suiteRunnerRecordSublistFieldsPlaceholder', 'item:quantity, item:amount');
  labels.push(() => { recordSublistFields.placeholder = t('suiteRunnerRecordSublistFieldsPlaceholder', 'item:quantity, item:amount'); });
  recordSublistFields.autocomplete = 'off';
  recordSublistFieldsLabel.append(recordSublistFields);
  const recordFieldsLabel = panelDocument.createElement('label');
  appendRunnerLabel(recordFieldsLabel, 'span', 'suiteRunnerRecordFieldsLabel', 'Fields to read (optional)', labels);
  const recordFields = panelDocument.createElement('input');
  recordFields.dataset.testid = 'suite-runner-record-fields';
  recordFields.placeholder = t('suiteRunnerRecordFieldsPlaceholder', 'entityid, email');
  labels.push(() => { recordFields.placeholder = t('suiteRunnerRecordFieldsPlaceholder', 'entityid, email'); });
  recordFields.autocomplete = 'off';
  recordFieldsLabel.append(recordFields);
  recordConsoleGrid.append(recordTypeLabel, recordIdLabel, recordFieldsLabel, recordSublistFieldsLabel);
  const prepareRecord = panelDocument.createElement('button');
  prepareRecord.type = 'button';
  prepareRecord.dataset.testid = 'suite-runner-prepare-record';
  prepareRecord.textContent = t('suiteRunnerPrepareRecord', 'Prepare record console');
  labels.push(() => { prepareRecord.textContent = t('suiteRunnerPrepareRecord', 'Prepare record console'); });
  const recordHelp = panelDocument.createElement('p');
  recordHelp.className = 'muted';
  recordHelp.textContent = t('suiteRunnerRecordHelp', 'Prepares a read-only N/record.load console for the supplied record type and internal ID. Explicit fields return bounded values and display text when NetSuite exposes it. Each run creates a local audit entry.');
  labels.push(() => { recordHelp.textContent = t('suiteRunnerRecordHelp', 'Prepares a read-only N/record.load console for the supplied record type and internal ID. Explicit fields return bounded values and display text when NetSuite exposes it. Each run creates a local audit entry.'); });
  editor.append(recordConsoleGrid, prepareRecord, recordHelp);
  const sourceLabel = panelDocument.createElement('label');
  appendRunnerLabel(sourceLabel, 'span', 'suiteRunnerSourceLabel', 'Source', labels);
  const source = panelDocument.createElement('textarea');
  source.dataset.testid = 'suite-runner-source';
  source.value = defaultSource('suiteql');
  sourceLabel.append(source);
  editor.append(sourceLabel);

  const derived = panelDocument.createElement('p');
  derived.className = 'phrase';
  editor.append(derived);

  const toolbar = panelDocument.createElement('div');
  toolbar.className = 'toolbar';
  const run = panelDocument.createElement('button');
  run.type = 'button';
  run.dataset.testid = 'suite-runner-run';
  const refreshRun = () => { run.textContent = t('suiteRunnerRunSnippet', 'Run snippet'); };
  refreshRun(); labels.push(refreshRun);
  toolbar.append(run);
  editor.append(toolbar);

  const status = panelDocument.createElement('p');
  status.className = 'muted';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('aria-atomic', 'true');
  const setStatus = (key: string, fallback: string, tone: string) => {
    status.className = tone;
    refreshOutcomeStatus = () => { status.textContent = t(key, fallback); };
    refreshOutcomeStatus();
  };
  const resultSection = panelDocument.createElement('section');
  const auditSection = panelDocument.createElement('section');
  root.append(editor, status, resultSection, auditSection);
  const isPanelEffectScopeCurrent = (ownedElement: Node): boolean => Boolean(
    context.scope &&
    !context.scope.signal.aborted &&
    container.isConnected &&
    root.isConnected &&
    ownedElement.isConnected &&
    root.contains(ownedElement)
    && !root.closest('[hidden], [inert]')
    && (options.view?.active ?? true)
    && targetCurrent()
  );
  const invalidate = () => {
    generation++;
    pending?.abort();
    pending = undefined;
    releaseResultActions?.(); releaseResultActions = undefined;
    busy = false;
    run.removeAttribute('aria-busy');
    if (root.isConnected) updateDerived();
  };
  if (options.view) options.view.invalidate = invalidate;
  context.scope?.add(invalidate);

  const refreshDerived = () => {
    const executionType = typeSelect.value as SuiteRunnerExecutionType;
    const sourceText = source.value.trim();
    const operation = buildSuiteRunnerOperation(executionType, sourceText, pageUrl);
    const mutationApis = detectSuiteRunnerMutationApis(sourceText);
    derived.textContent = [
      `${t('suiteRunnerCodeHashLabel', 'Code hash')}: ${operation.codeHash}`,
      `${t('suiteRunnerDetectedApisLabel', 'Detected APIs')}: ${detectSuiteRunnerApis(sourceText).join(', ') || t('suiteRunnerNoDetectedApis', 'none')}`,
      `${t('suiteRunnerMutationApisLabel', 'Mutation APIs (static hint)')}: ${mutationApis.join(', ') || t('suiteRunnerNoDetectedApis', 'none')}`,
      t('suiteRunnerStaticDetectionHint', 'Static detection can miss obfuscated or indirect mutation calls.'),
    ].join('\n');
  };
  labels.push(refreshDerived);
  const updateDerived = () => {
    refreshDerived();
    const executionType = typeSelect.value as SuiteRunnerExecutionType;
    const sourceText = source.value.trim();
    const mutationApis = detectSuiteRunnerMutationApis(sourceText);
    const suiteQlBlocked = executionType === 'suiteql' && !isReadOnlySuiteQl(sourceText);
    const missingRequire = executionType === 'suitescript2' && isHomePage;
    run.disabled = busy || !sourceText || suiteQlBlocked;
    if (busy) return;
    const [key, fallback] = !sourceText
      ? ['suiteRunnerEnterSource', 'Enter source to run.']
      : suiteQlBlocked
        ? ['suiteRunnerSuiteQlBlocked', 'SuiteQL runner accepts only one SELECT/WITH statement.']
        : missingRequire
          ? mutationApis.length
            ? ['suiteRunnerReadyMutationHome', 'Ready to run. The static scan detected mutation-capable APIs. Note: SuiteScript 2.x is not available on NetSuite Home/Dashboard pages.']
            : ['suiteRunnerRequireUnavailable', 'SuiteScript 2.x is not available on NetSuite Home/Dashboard pages. Switch to SuiteQL or run on a record page.']
          : mutationApis.length
            ? ['suiteRunnerReadyMutation', 'Ready to run. The static scan detected mutation-capable APIs.']
            : ['suiteRunnerReady', 'Ready to run.'];
    setStatus(key, fallback, !sourceText ? 'muted' : suiteQlBlocked ? 'error' : (missingRequire || mutationApis.length) ? 'warning' : 'muted');
  };

  prepareModule.addEventListener('click', () => {
    if (!isPanelEffectScopeCurrent(prepareModule) || busy) return;
    sourceByType.set(activeType, source.value);
    const normalized = normalizeSuiteRunnerModuleId(moduleId.value);
    if (!normalized) {
      setStatus('suiteRunnerModuleInvalid', 'Enter a module ID in the N/<module> form.', 'warning');
      return;
    }
    typeSelect.value = 'suitescript2';
    source.value = buildSuiteRunnerModuleLoadSource(normalized);
    activeType = 'suitescript2';
    updateDerived();
    if (isHomePage) {
      setStatus(
        'suiteRunnerModulePreparedHomeWarning',
        'Module-load snippet prepared. Note: SuiteScript 2.x is not loaded on Home/Dashboard pages; run this on a record page or use SuiteQL.',
        'warning',
      );
    } else {
      setStatus('suiteRunnerModulePrepared', 'Module-load snippet prepared. Review it before running.', 'muted');
    }
  });

  prepareRecord.addEventListener('click', () => {
    if (!isPanelEffectScopeCurrent(prepareRecord) || busy) return;
    sourceByType.set(activeType, source.value);
    const normalizedType = normalizeSuiteRunnerRecordType(recordType.value);
    const normalizedId = normalizeSuiteRunnerRecordId(recordId.value);
    const normalizedFields = normalizeSuiteRunnerRecordFieldIds(recordFields.value);
    const normalizedSublistFields = normalizeSuiteRunnerSublistFields(recordSublistFields.value);
    if (!normalizedType || !normalizedId || !normalizedFields || !normalizedSublistFields) {
      setStatus('suiteRunnerRecordInvalid', 'Enter a record type, a positive internal ID, and up to 25 valid field IDs.', 'warning');
      return;
    }
    typeSelect.value = 'suitescript2';
    source.value = buildSuiteRunnerRecordLoadSource(normalizedType, normalizedId, normalizedFields.join(","), normalizedSublistFields.map((field) => `${field.sublistId}:${field.fieldId}`).join(","));
    activeType = 'suitescript2';
    updateDerived();
    if (isHomePage) {
      setStatus(
        'suiteRunnerRecordPreparedHomeWarning',
        'Record-load console prepared. Note: SuiteScript 2.x is not loaded on Home/Dashboard pages; run this on a record page or use SuiteQL.',
        'warning',
      );
    } else {
      setStatus('suiteRunnerRecordPrepared', 'Record-load console prepared. Review it before running.', 'muted');
    }
  });
  const sourceByType = new Map<SuiteRunnerExecutionType, string>();
  let activeType: SuiteRunnerExecutionType = 'suiteql';
  typeSelect.addEventListener('change', () => {
    sourceByType.set(activeType, source.value);
    activeType = typeSelect.value as SuiteRunnerExecutionType;
    source.value = sourceByType.get(activeType) ?? defaultSource(activeType);
    updateDerived();
  });
  for (const element of [source, timeoutInput]) {
    element.addEventListener('input', updateDerived);
    element.addEventListener('change', updateDerived);
  }

  run.addEventListener('click', async () => {
    if (busy || !isPanelEffectScopeCurrent(run)) return;
    const executionType = typeSelect.value as SuiteRunnerExecutionType;
    const sourceText = source.value.trim();
    const sourcePageUrl = currentPageUrl();
    const sourceRole = buildFeatureExclusionContext(sourcePageUrl, pageDocument).role;
    const operation = buildSuiteRunnerOperation(executionType, sourceText, sourcePageUrl);
    const timeoutMs = normalizeTimeout(timeoutInput.value);
    const runGeneration = ++generation;
    const viewGeneration = options.view?.generation;
    pending = new AbortController();
    const operationSignal = pending.signal;
    const activeRun = () => generation === runGeneration && viewGeneration === options.view?.generation
      && isPanelEffectScopeCurrent(run) && !operationSignal.aborted;
    busy = true;
    run.disabled = true;
    run.setAttribute('aria-busy', 'true');
    setStatus('suiteRunnerRunningSnippet', 'Running snippet...', 'muted');
    releaseResultActions?.(); releaseResultActions = undefined;
    resultSection.textContent = '';
    resultLabels.length = 0;
    const outcome = await executeAuditedSuiteRunnerOperation({
      contextUrl: sourcePageUrl,
      featureId: suiteRunnerGatedManifest.id,
      operation,
      pageRoot: pageDocument,
      signal: operationSignal,
      timeoutMs,
      validateBeforeExecution: () =>
        activeRun() &&
        currentPageUrl() === sourcePageUrl &&
        buildFeatureExclusionContext(sourcePageUrl, pageDocument).role === sourceRole &&
        typeSelect.value === executionType &&
        source.value.trim() === sourceText &&
        normalizeTimeout(timeoutInput.value) === timeoutMs,
    }, {
      beginAudit: options.onBeginAuditEntry,
      completeAudit: options.onCompleteAuditEntry,
      runOperation: options.onRunOperation,
    });

    if (!activeRun()) return;
    busy = false;
    pending = undefined;
    run.removeAttribute('aria-busy');
    updateDerived();
    if (buildFeatureExclusionContext(sourcePageUrl, pageDocument).role !== sourceRole
      || typeSelect.value !== executionType || source.value.trim() !== sourceText
      || normalizeTimeout(timeoutInput.value) !== timeoutMs) {
      setStatus('suiteRunnerOutcomeContextChanged', 'The editor or role changed. The operation outcome belongs to the original audit entry; no result was displayed here.', 'warning');
      return;
    }
    if (outcome.ok && outcome.result) {
      releaseResultActions = renderRunnerResult(resultSection, outcome.result, () => generation === runGeneration
        && viewGeneration === options.view?.generation && isPanelEffectScopeCurrent(resultSection)
        && buildFeatureExclusionContext(sourcePageUrl, pageDocument).role === sourceRole, resultLabels, new Date().toISOString(), context.scope!.signal);
      status.className = outcome.auditFinalized ? 'success' : 'warning';
      refreshOutcomeStatus = () => {
        status.textContent = outcome.auditFinalized
          ? t('suiteRunnerResponseAudited', 'SuiteRunner response received and its outcome was audited.')
          : t('suiteRunnerResponseAuditPending', 'SuiteRunner response received; its durable audit outcome remains pending.');
      };
      refreshOutcomeStatus();
      return;
    }
    status.className = outcome.reason === 'cancelled-before-execution' ? 'warning' : 'error';
    refreshOutcomeStatus = () => {
      status.textContent = outcome.reason === 'cancelled-before-execution'
        ? t('suiteRunnerCancelledBeforeLaunch', 'SuiteRunner editor changed before launch; nothing was executed.')
        : outcome.reason === 'timeout'
          ? `${outcome.error ?? ''} ${t('suiteRunnerTimeoutUnknown', 'Waiting timed out; execution outcome is unknown.')}`.trim()
          : outcome.reason === 'audit-intent-unavailable'
            ? t('suiteRunnerAuditIntentUnavailable', 'SuiteRunner was not started because its local audit intent could not be recorded.')
            : outcome.error ?? t('suiteRunnerExecutionFailed', 'SuiteRunner execution failed.');
    };
    refreshOutcomeStatus();
  });

  renderAudit(auditSection, options.auditEntries ?? [], labels);
  updateDerived();
  container.textContent = '';
  container.append(root);
  installLocaleRefresh();
}

export function renderSuiteRunnerTabShell(
  container: HTMLElement,
  context: FeatureContext,
  options: Omit<NonNullable<Parameters<typeof renderSuiteRunnerGatedPanel>[2]>, 'view'> & { suiteRunnerEnabled: boolean },
): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'nsp-suite-runner-tabs';
  root.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
  const tabBar = doc.createElement('div');
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', t('suiteRunnerTabsLabel', 'Console tabs'));
  tabBar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;';
  const panels = doc.createElement('div');
  root.append(tabBar, panels);
  container.replaceChildren(root);
  let disposed = false;
  let storage: Storage | undefined;
  let count = 1;
  try {
    storage = doc.defaultView?.localStorage;
    const stored = Number(storage?.getItem('nspSuiteConsoleTabs'));
    if (Number.isInteger(stored) && stored >= 1 && stored <= 12) count = stored;
  } catch { /* Storage is optional; editor data stays in this owned panel. */ }
  let active = 0;
  const tabPrefix = 'nsp-suite-runner-tabs-' + String(++runnerTabSequence);
  const tabs: Array<{ panel: HTMLElement; button: HTMLButtonElement; view: SuiteRunnerView }> = [];
  const current = () => !disposed && !context.scope?.signal.aborted && root.isConnected;
  const select = (index: number) => {
    if (!current() || index === active) return;
    const previous = tabs[active];
    previous.view.active = false;
    previous.view.generation++;
    previous.view.invalidate?.();
    active = index;
    update();
  };
  const update = () => {
    tabs.forEach((tab, index) => {
      const selected = index === active;
      tab.view.active = selected;
      tab.panel.hidden = !selected;
      tab.panel.inert = !selected;
      tab.button.setAttribute('aria-selected', String(selected));
      tab.button.tabIndex = selected ? 0 : -1;
    });
  };
  const addTab = () => {
    const index = tabs.length;
    const button = doc.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.dataset.testid = 'suite-runner-tab';
    button.id = tabPrefix + '-tab-' + String(index);
    button.textContent = t('suiteRunnerConsoleTab', 'Console tab') + ' ' + String(index + 1);
    const panel = doc.createElement('div');
    panel.dataset.tabId = 'tab-' + String(index);
    panel.setAttribute('role', 'tabpanel');
    panel.id = tabPrefix + '-panel-' + String(index);
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('aria-labelledby', button.id);
    const view: SuiteRunnerView = { active: index === active, generation: 0 };
    tabs.push({ panel, button, view });
    button.addEventListener('click', () => select(index));
    button.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
        : (index + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
      select(next);
      tabs[next].button.focus();
    });
    tabBar.insertBefore(button, add);
    panels.append(panel);
    renderSuiteRunnerGatedPanel(panel, context, { ...options, view });
  };
  const add = doc.createElement('button');
  add.type = 'button';
  add.dataset.testid = 'suite-runner-add-tab';
  add.setAttribute('aria-label', t('suiteRunnerAddTab', 'Add console tab'));
  add.append(createSvgIcon(doc, 'plus', { size: 16 }));
  tabBar.append(add);
  for (let index = 0; index < count; index++) addTab();
  update();
  if (context.scope) context.scope.add(subscribeToLocale(() => {
    if (!current()) return;
    tabBar.setAttribute('aria-label', t('suiteRunnerTabsLabel', 'Console tabs'));
    add.setAttribute('aria-label', t('suiteRunnerAddTab', 'Add console tab'));
    tabs.forEach((tab, index) => { tab.button.textContent = t('suiteRunnerConsoleTab', 'Console tab') + ' ' + String(index + 1); });
  }));
  add.addEventListener('click', () => {
    if (!current() || tabs.length >= 12) return;
    addTab();
    try { storage?.setItem('nspSuiteConsoleTabs', String(tabs.length)); } catch { /* Preserve in-memory editors. */ }
    select(tabs.length - 1);
    tabs[active].button.focus();
  });
  context.scope?.add(() => {
    disposed = true;
    tabs.forEach((tab) => {
      tab.view.active = false;
      tab.view.generation++;
      tab.view.invalidate?.();
    });
  });
}

async function render(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): Promise<void> {
  container.textContent = t('suiteRunnerPreparingConsole', 'Preparing SuiteConsole...');
  helpers?.setStatus(t('suiteRunnerCheckingAudit', 'Checking module toggle and audit ledger...'));
  const doc = context.uiAdapter?.contentDocument ?? container.ownerDocument;
  const url = getNetSuiteApplicationDocumentUrl(doc) ?? (context.uiAdapter ? '' : context.url);
  if (!url) {
    container.textContent = t('suiteRunnerTargetUnavailable', 'The application document is not ready. Reopen this panel after it loads.');
    return;
  }
  const host = context.uiAdapter?.hostDocument ?? container.ownerDocument;
  const hostUrl = host.location.href;
  const role = buildFeatureExclusionContext(url, doc).role;
  const [toggles, auditEntries] = await Promise.all([getFeatureToggles(), getHighRiskAuditLog()]);
  if (!context.scope || context.scope.signal.aborted || !container.isConnected
    || (context.uiAdapter && context.uiAdapter.contentDocument !== doc)
    || (getNetSuiteApplicationDocumentUrl(doc) ?? context.url) !== url || host.location.href !== hostUrl
    || buildFeatureExclusionContext(url, doc).role !== role) return;
  renderSuiteRunnerTabShell(container, context, {
    auditEntries,
    suiteRunnerEnabled: isFeatureEnabled(suiteRunnerGatedManifest, toggles),
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suite-runner-gated', context });
  },
  renderPanel(container, context, helpers) {
    return render(container, context, helpers);
  },
};

export default entry;
