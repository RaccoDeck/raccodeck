import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { isNetSuiteBlockedDocument } from '../../core/netsuite/blocked-document';
import type { FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { getNetSuiteRecordActionContext } from '../../core/netsuite/record-context';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { runPageBridgeCommand, type BridgeResult } from '../../core/page-bridge/page-bridge';
import { createSemanticBadge, type SemanticBadgeTone } from '../../core/ui-kit/semantic-badge';
import { createSvgIcon } from '../../core/ui-kit/svg-icon';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createRedwoodStatus } from '../../core/ui-kit/redwood-primitives';

export const RECORD_WORKFLOW_LIMIT = 100;
export const RECORD_SCRIPT_DEPLOYMENT_LIMIT = 200;
export const RECORD_SCRIPT_WORKFLOW_TEXT_LIMIT = 2_000;

export interface RecordScriptWorkflowPageEligibility {
  allowed: boolean;
  reason?: string;
  recordId?: string;
  recordType?: string;
  mode?: 'view' | 'edit' | 'create' | 'copy';
  url: string;
}

export interface RecordWorkflowSummary {
  currentState?: string;
  id: string;
  name: string;
  releaseStatus?: string;
  url?: string;
}

export interface RecordScriptDeploymentSummary {
  deployed?: string;
  id?: string;
  name: string;
  scriptFile?: string;
  scriptFileId?: string;
  scriptId?: string;
  status?: string;
  type?: string;
  url?: string;
  executionContexts?: string;
  localizationContexts?: string;
}

export type RecordScriptWorkflowGroupId = 'userEventScripts' | 'clientScripts' | 'customForms' | 'workflows' | 'serverScriptsLocalized' | 'clientScriptsLocalized';
export interface RecordScriptFileAccess { id: string; name?: string; url?: string; contentUrl?: string; downloadUrl?: string; editUrl?: string; viewable: boolean; downloadable?: boolean; editable: boolean; locked?: boolean; warning?: string; }
export interface RecordScriptWorkflowRow { kind: 'script' | 'form' | 'workflow'; sequence: number; name: string; status?: string; releaseStatus?: string; deployed?: boolean; locked?: boolean; functions?: string[]; executionContexts?: string[]; localizationContexts?: string[]; details?: Record<string, string>; scriptFile?: RecordScriptFileAccess; url?: string; }
export interface RecordScriptWorkflowGroup { id: RecordScriptWorkflowGroupId; label: string; rows: RecordScriptWorkflowRow[]; source: 'native' | 'search-fallback' | 'unavailable'; truncated: boolean; warnings: string[]; }

export type ScriptHealthStatus = 'no-warning' | 'review' | 'inactive' | 'unknown';

export function classifyScriptHealth(row: RecordScriptWorkflowRow): ScriptHealthStatus {
  if (
    row.deployed === false ||
    /^not deployed$/i.test(row.status ?? '') ||
    /^not deployed$/i.test(row.details?.Status ?? '') ||
    /^no$/i.test(row.details?.Deployed ?? '')
  ) {
    return 'inactive';
  }
  const isTesting =
    /^testing$/i.test(row.status ?? '') ||
    /^testing$/i.test(row.releaseStatus ?? '') ||
    /^testing$/i.test(row.details?.Status ?? '') ||
    /^testing$/i.test(row.details?.['Release Status'] ?? '');
  const isDebug =
    /^debug$/i.test(row.details?.loglevel ?? '') ||
    /^debug$/i.test(row.details?.['Log Level'] ?? '') ||
    /^debug$/i.test(row.details?.LogLevel ?? '');
  if (isTesting || isDebug) {
    return 'review';
  }
  const released = /^released$/i.test(row.status ?? '') || /^released$/i.test(row.releaseStatus ?? '')
    || /^released$/i.test(row.details?.Status ?? '');
  return row.deployed === true && released ? 'no-warning' : 'unknown';
}

export interface RecordScriptWorkflowSummary {
  schemaVersion?: 2;
  record?: { id?: string; mode: 'view' | 'edit' | 'create' | 'copy'; type: string };
  nativeUrls?: { editor?: string; view?: string; edit?: string };
  groups?: RecordScriptWorkflowGroup[];
  capture: {
    deploymentLimit: number;
    deploymentsCaptured: number;
    deploymentsTruncated: boolean;
    truncated: boolean;
    workflowLimit: number;
    workflowsCaptured: number;
    workflowsTruncated: boolean;
  };
  recordId?: string;
  recordType?: string;
  scriptDeployments: RecordScriptDeploymentSummary[];
  scriptError?: string;
  workflowError?: string;
  workflows: RecordWorkflowSummary[];
}

export function fetchRecordScriptWorkflowSummary(): Promise<BridgeResult<RecordScriptWorkflowSummary>> {
  return runPageBridgeCommand<RecordScriptWorkflowSummary>('recordScriptWorkflowSummary', {}, 25000);
}

type FetchRecordScriptWorkflowSummary = () => Promise<BridgeResult<RecordScriptWorkflowSummary>>;

interface RecordScriptWorkflowPanelOptions {
  getCurrentUrl?: () => string;
  root?: ParentNode;
  url?: string;
  signal?: AbortSignal;
}

function getNetSuiteApplicationDocumentUrl(doc: Document): string | undefined {
  try {
    const parsed = new URL(doc.location?.href);
    return parsed.protocol === 'https:'
      && isNetSuiteHostname(parsed.hostname)
      && (/^\/app\//i.test(parsed.pathname) || /^\/next\//i.test(parsed.pathname))
      ? parsed.href
      : undefined;
  } catch {
    return undefined;
  }
}

const isBlockedDocument = (root: ParentNode): boolean => {
  const doc = getDocument(root);
  const pageText = (doc.body?.innerText ?? doc.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
  return isNetSuiteBlockedDocument(doc, pageText);
};

export function evaluateRecordScriptWorkflowPage(
  root: ParentNode,
  url: string,
): RecordScriptWorkflowPageEligibility {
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
      return { allowed: false, reason: 'Record Scripts & Workflows requires an HTTPS NetSuite record page.', url: safeUrl };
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
    if (/(?:^|\/)(?:search|searchresults|savedsearchresults|reportrunner|report|workflow(?:manager|list|desktop|wizard)?|script|scriptdeployment|scriptnotearchive|savedsearchlist)\.nl$/i.test(parsed.pathname)) {
      return { allowed: false, reason: 'Record Scripts & Workflows runs only on record view pages.', url: safeUrl };
    }
    if (isBlockedDocument(root)) {
      return { allowed: false, reason: 'Record Scripts & Workflows is unavailable on login, Notice, permission, error, or expired-session pages.', recordId, url: safeUrl };
    }
    const recordType = recordContext.recordType ?? parsed.searchParams.get('rectype') ?? parsed.searchParams.get('recordtype') ?? undefined;
    if (!recordType || !/^[a-z0-9_-]{1,256}$/i.test(recordType)) return { allowed: false, reason: 'The record type could not be identified on this page.', url: safeUrl };
    const mode = /^(?:t|true|1)$/i.test(parsed.searchParams.get('copy') ?? '') ? 'copy' : /^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '') ? 'edit' : recordId ? 'view' : 'create';
    return { allowed: true, recordId: /^[1-9]\d*$/.test(recordId) ? recordId : undefined, recordType, mode, url: safeUrl };
  } catch {
    return { allowed: false, reason: 'Unable to parse the current NetSuite URL.', url: '' };
  }
}

function isSameRecordTarget(expectedUrl: string, actualUrl: string): boolean {
  try {
    const expected = new URL(expectedUrl);
    const actual = new URL(actualUrl);
    return expected.origin === actual.origin &&
      expected.pathname === actual.pathname &&
      expected.searchParams.get('id') === actual.searchParams.get('id') &&
      expected.searchParams.get('rectype') === actual.searchParams.get('rectype') &&
      expected.searchParams.get('recordtype') === actual.searchParams.get('recordtype') &&
      expected.searchParams.get('e') === actual.searchParams.get('e') &&
      expected.searchParams.get('copy') === actual.searchParams.get('copy');
  } catch {
    return false;
  }
}

function cleanSummaryText(value: string | undefined): string {
  return String(value ?? '')
    .replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => sanitizeNetSuiteUrl(candidate))
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, RECORD_SCRIPT_WORKFLOW_TEXT_LIMIT);
}

function safeSummaryLink(href: string | undefined, expectedPath: RegExp, sourceUrl: string, preserveScriptEditorOptions = false): string | undefined {
  if (!href) return undefined;
  try {
    const current = new URL(sourceUrl);
    const parsed = new URL(href, current.href);
    const id = parsed.searchParams.get('id') ?? '';
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.origin !== current.origin ||
      !expectedPath.test(parsed.pathname) ||
      !/^[1-9]\d*$/.test(id)
    ) return undefined;
    const safe = new URL(`${parsed.origin}${parsed.pathname}`);
    safe.searchParams.set('id', id);
    if (preserveScriptEditorOptions) {
      if (/\/edittextmediaitem\.nl$/i.test(parsed.pathname)) {
        safe.searchParams.set('e', 'T');
        safe.searchParams.set('l', 'T');
        safe.searchParams.set('target', 'filesize');
        safe.searchParams.set('syntaxHighlighting', 'T');
      } else if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) safe.searchParams.set('e', 'T');
    } else if (/^(?:t|true|1)$/i.test(parsed.searchParams.get('e') ?? '')) safe.searchParams.set('e', 'T');
    return sanitizeNetSuiteUrl(safe.toString());
  } catch {
    return undefined;
  }
}

function safeMediaActionLink(href: string | undefined, fileId: string, download: boolean, sourceUrl: string): string | undefined {
  if (!href || !/^[1-9]\d*$/.test(fileId)) return undefined;
  try {
    const current = new URL(sourceUrl);
    const parsed = new URL(href, current.href);
    const allowedKeys = new Set(['id', 'c', 'h', 'mv', '_xt', 'fcts', '_xd']);
    if (
      parsed.protocol !== 'https:' || !isNetSuiteHostname(parsed.hostname) || parsed.origin !== current.origin ||
      parsed.pathname !== '/core/media/media.nl' || parsed.searchParams.get('id') !== fileId ||
      parsed.username || parsed.password || parsed.port || parsed.hash ||
      Array.from(parsed.searchParams.keys()).some((key) => !allowedKeys.has(key)) ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(parsed.searchParams.get('c') ?? '') ||
      !/^[A-Za-z0-9_-]{16,256}$/.test(parsed.searchParams.get('h') ?? '') ||
      (parsed.searchParams.has('mv') && !/^[A-Za-z0-9_-]{1,128}$/.test(parsed.searchParams.get('mv') ?? '')) ||
      (parsed.searchParams.has('_xt') && !/^\.[A-Za-z0-9]{1,16}$/.test(parsed.searchParams.get('_xt') ?? '')) ||
      (parsed.searchParams.has('fcts') && !/^\d{1,20}$/.test(parsed.searchParams.get('fcts') ?? '')) ||
      (download ? parsed.searchParams.get('_xd') !== 'T' : parsed.searchParams.has('_xd'))
    ) return undefined;
    const safe = new URL(`${parsed.origin}${parsed.pathname}`);
    for (const key of ['id', 'c', 'h', 'mv', '_xt', 'fcts', '_xd']) {
      const value = parsed.searchParams.get(key);
      if (value !== null) safe.searchParams.set(key, value);
    }
    return safe.toString();
  } catch { return undefined; }
}

function safeNativeEditorLink(href: string | undefined, sourceUrl: string): string | undefined {
  if (!href) return undefined;
  try {
    const source = new URL(sourceUrl); const url = new URL(href, source);
    const type = url.searchParams.get('id') ?? '';
    if (url.origin !== source.origin || !/^\/app\/common\/scripting\/scriptedrecord\.nl$/i.test(url.pathname) || !/^[a-z0-9_-]{1,256}$/i.test(type)) return undefined;
    return sanitizeNetSuiteUrl(`${url.origin}${url.pathname}?id=${encodeURIComponent(type)}&e=T`);
  } catch { return undefined; }
}

function sanitizeSummary(summary: RecordScriptWorkflowSummary, sourceUrl: string): RecordScriptWorkflowSummary {
  return {
    ...summary,
    recordId: cleanSummaryText(summary.recordId),
    recordType: cleanSummaryText(summary.recordType),
    scriptError: cleanSummaryText(summary.scriptError),
    workflowError: cleanSummaryText(summary.workflowError),
    workflows: summary.workflows.slice(0, RECORD_WORKFLOW_LIMIT).map((workflow) => ({
      currentState: cleanSummaryText(workflow.currentState),
      id: cleanSummaryText(workflow.id),
      name: cleanSummaryText(workflow.name),
      releaseStatus: cleanSummaryText(workflow.releaseStatus),
      url: safeSummaryLink(workflow.url, /^\/app\/common\/workflow\/setup\//i, sourceUrl),
    })),
    scriptDeployments: summary.scriptDeployments.slice(0, RECORD_SCRIPT_DEPLOYMENT_LIMIT).map((deployment) => ({
      deployed: cleanSummaryText(deployment.deployed),
      id: cleanSummaryText(deployment.id),
      name: cleanSummaryText(deployment.name),
      scriptFile: cleanSummaryText(deployment.scriptFile),
      scriptFileId: cleanSummaryText(deployment.scriptFileId),
      scriptId: cleanSummaryText(deployment.scriptId),
      status: cleanSummaryText(deployment.status),
      type: cleanSummaryText(deployment.type),
      executionContexts: cleanSummaryText(deployment.executionContexts),
      localizationContexts: cleanSummaryText(deployment.localizationContexts),
      url: safeSummaryLink(deployment.url, /^\/app\/common\/scripting\/script(?:record)?\.nl$/i, sourceUrl),
    })),
  };
}

function appendError(root: HTMLElement, label: string, message?: string): void {
  if (!message) return;
  const error = root.ownerDocument.createElement('p');
  error.style.color = '#b91c1c';
  error.textContent = `${label}: ${message}`;
  root.append(error);
}

function appendLinkCell(row: HTMLTableRowElement, href: string | undefined, text: string): void {
  const ownerDocument = row.ownerDocument;
  const cell = ownerDocument.createElement('td');
  if (href) {
    const link = ownerDocument.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = text;
    cell.append(link);
  } else {
    cell.textContent = text;
  }
  row.append(cell);
}

function renderTable<T>(
  root: HTMLElement,
  title: string,
  rows: T[],
  columns: Array<{ key: keyof T; label: string; linkKey?: keyof T }>,
): void {
  const ownerDocument = root.ownerDocument;
  const heading = ownerDocument.createElement('h3');
  heading.textContent = `${title} (${rows.length})`;
  root.append(heading);

  if (!rows.length) {
    const empty = ownerDocument.createElement('p');
    empty.className = 'muted';
    empty.textContent = `No ${title.toLowerCase()} found for this record type.`;
    root.append(empty);
    return;
  }

  const table = ownerDocument.createElement('table');
  const thead = ownerDocument.createElement('thead');
  const header = ownerDocument.createElement('tr');
  for (const column of columns) {
    const th = ownerDocument.createElement('th');
    th.textContent = column.label;
    header.append(th);
  }
  thead.append(header);
  table.append(thead);

  const tbody = ownerDocument.createElement('tbody');
  for (const item of rows) {
    const row = ownerDocument.createElement('tr');
    for (const column of columns) {
      const raw = item[column.key];
      const value = raw === undefined || raw === null ? '' : String(raw);
      appendLinkCell(row, column.linkKey ? String(item[column.linkKey] ?? '') : undefined, value);
    }
    tbody.append(row);
  }
  table.append(tbody);
  root.append(table);
}

function isDeploymentEnabled(deployment: RecordScriptDeploymentSummary): boolean {
  return /^(t|true|yes|y|1)$/i.test(String(deployment.deployed ?? '').trim());
}

function appendToggle(
  root: HTMLElement,
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
): HTMLInputElement {
  const ownerDocument = root.ownerDocument;
  const wrapper = ownerDocument.createElement('label');
  wrapper.style.display = 'inline-flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.gap = '6px';
  wrapper.style.marginRight = '12px';

  const input = ownerDocument.createElement('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));

  const text = ownerDocument.createElement('span');
  text.textContent = label;

  wrapper.append(input, text);
  root.append(wrapper);
  return input;
}

function renderScriptDeployments(
  root: HTMLElement,
  rows: RecordScriptDeploymentSummary[],
  state: { compact: boolean; deployedOnly: boolean },
): void {
  const deploymentRows = state.deployedOnly ? rows.filter(isDeploymentEnabled) : rows;
  renderTable(root, 'Script deployments', deploymentRows, [
    { key: 'name', label: 'Script', linkKey: 'url' },
    { key: 'type', label: 'Type' },
    { key: 'status', label: 'Status' },
    { key: 'deployed', label: 'Deployed' },
    ...(state.compact ? [] : [{ key: 'scriptFile' as const, label: 'File' }]),
  ]);
}

function renderV2Summary(container: HTMLElement, summary: RecordScriptWorkflowSummary, sourceUrl: string, signal?: AbortSignal): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.style.width = '100%';
  const record = summary.record ?? { type: summary.recordType ?? '', id: summary.recordId, mode: 'view' as const };
  const heading = doc.createElement('p');
  heading.textContent = `${t('recordScriptWorkflowRecord', 'Record')}: ${cleanSummaryText(record.type)}${record.id ? ` (#${record.id})` : ''} · ${record.mode}`;
  root.append(heading);
  const allRows = summary.groups?.flatMap((group) => group.rows) ?? [];
  const scriptRows = allRows.filter((row) => row.kind === 'script');
  const workflowRows = allRows.filter((row) => row.kind === 'workflow');
  const deployedScripts = scriptRows.filter((row) => row.deployed === true).length;
  const notDeployedScripts = scriptRows.filter((row) => row.deployed === false).length;
  const metrics = doc.createElement('p');
  metrics.className = 'muted';
  metrics.textContent = `${scriptRows.length} scripts · ${workflowRows.length} workflows · ${deployedScripts} ${t('recordScriptWorkflowDeployedCount', 'deployed')} · ${notDeployedScripts} ${t('recordScriptWorkflowNotDeployed', 'not deployed')}`;
  root.append(metrics);
  const nativeActions = doc.createElement('p');
  for (const [href, label] of [[summary.nativeUrls?.editor, t('recordScriptWorkflowOpenEditor', 'Open native editor')]] as const) {
    const safe = safeNativeEditorLink(href, sourceUrl);
    if (!safe) continue;
    const link = doc.createElement('a'); link.href = safe; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = label; link.style.marginRight = '12px'; nativeActions.append(link);
  }
  root.append(nativeActions);

  const healthyScripts = scriptRows.filter((row) => classifyScriptHealth(row) === 'no-warning').length;
  const reviewScripts = scriptRows.filter((row) => classifyScriptHealth(row) === 'review').length;
  const inactiveScripts = scriptRows.filter((row) => classifyScriptHealth(row) === 'inactive').length;
  const unknownScripts = scriptRows.filter((row) => classifyScriptHealth(row) === 'unknown').length;

  const kpiBar = doc.createElement('div');
  kpiBar.className = 'nsp-script-health-kpi-bar';
  kpiBar.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:8px 0;';

  const makeKpiChip = (label: string, count: number, tone: 'success' | 'warning' | 'neutral', iconName: 'check' | 'warning' | 'close', onClick?: () => void) => {
    const chip = doc.createElement(onClick ? 'button' : 'div');
    if (onClick) (chip as HTMLButtonElement).type = 'button';
    chip.setAttribute('data-kpi', label.toLowerCase());
    chip.style.cssText = `display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:600;line-height:1.3;${
      tone === 'success' ? 'background:#f0fdf4;border:1px solid #bbf7d0;color:#15803d;' :
      tone === 'warning' ? 'background:#fffbeb;border:1px solid #fde68a;color:#b45309;' :
      'background:#f8fafc;border:1px solid #e2e8f0;color:#64748b;'
    }${onClick ? 'cursor:pointer;user-select:none;' : ''}`;
    const icon = createSvgIcon(doc, iconName, { size: 14 });
    icon.style.color = 'currentColor';
    const text = doc.createElement('span');
    text.textContent = `${count} ${label}`;
    chip.append(icon, text);
    if (onClick) {
      chip.addEventListener('click', onClick);
      chip.title = t('recordScriptWorkflowFilterByStatus', `Click to filter by ${label}`);
    }
    return chip;
  };

  const healthyChip = makeKpiChip(t('recordScriptWorkflowNoWarning', 'No flagged condition'), healthyScripts, 'neutral', 'check');
  const reviewChip = makeKpiChip(t('recordScriptWorkflowNeedsReview', 'Needs Review'), reviewScripts, 'warning', 'warning', () => {
    reviewCheckbox.checked = !reviewCheckbox.checked;
    draw();
  });
  const inactiveChip = makeKpiChip(t('recordScriptWorkflowInactive', 'Inactive'), inactiveScripts, 'neutral', 'close');
  const unknownChip = makeKpiChip(t('recordScriptWorkflowUnknown', 'Unknown'), unknownScripts, 'neutral', 'warning');
  kpiBar.append(healthyChip, reviewChip, inactiveChip, unknownChip);
  root.append(kpiBar);
  const disclaimer = doc.createElement('p');
  disclaimer.textContent = t('recordScriptWorkflowHealthDisclaimer', 'Metadata review only: Testing and DEBUG are flags, not failures. Unflagged entries are not a health certification.');
  root.append(disclaimer);
  const copyStatus = createRedwoodStatus(doc, '');
  root.append(copyStatus.element);
  const copyCurrent = () => !signal?.aborted && root.isConnected && container.contains(root)
    && isSameRecordTarget(sourceUrl, getNetSuiteApplicationDocumentUrl(doc) ?? sourceUrl);
  const copyMetadata = async (button: HTMLButtonElement, value: string): Promise<void> => {
    if (button.disabled || !button.isConnected || !copyCurrent()) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await copyTextToClipboard(value, doc, { allowFallback: false, signal, timeoutMs: 5000 });
      if (button.isConnected && copyCurrent()) copyStatus.setText(t('inspectionCopyComplete', 'Copied'));
    } catch {
      if (button.isConnected && copyCurrent()) copyStatus.setText(t('inspectionCopyFailed', 'Copy failed — retry'));
    } finally {
      if (button.isConnected && copyCurrent()) { button.disabled = false; button.removeAttribute('aria-busy'); }
    }
  };

  const controls = doc.createElement('div'); controls.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;width:100%;margin:8px 0 12px;';
  const search = doc.createElement('input'); search.type = 'search'; search.setAttribute('aria-label', t('recordScriptWorkflowSearchLabel', 'Search scripts, forms, and workflows')); search.placeholder = t('recordScriptWorkflowSearchPlaceholder', 'Search scripts, forms, workflows…'); search.style.cssText = 'box-sizing:border-box;flex:1 1 280px;min-width:min(280px,100%);height:34px;padding:6px 10px;border:1px solid var(--nsp-border-color, #c7d0dc);border-radius:6px;background:var(--nsp-surface, #fff);color:var(--nsp-text-color, #172033);font:inherit;';
  const filter = doc.createElement('label'); filter.style.cssText = 'display:inline-flex;align-items:center;gap:8px;width:max-content;max-width:100%;padding:7px 10px;border:1px solid var(--nsp-border-color, #c7d0dc);border-radius:999px;background:var(--nsp-surface-subtle, #f6f8fb);cursor:pointer;white-space:nowrap;font-weight:600;line-height:1;';
  const checkbox = doc.createElement('input'); checkbox.type = 'checkbox'; checkbox.style.cssText = 'width:16px;height:16px;margin:0;flex:0 0 auto;accent-color:var(--nsp-color-primary, #166b7a);'; filter.append(checkbox, doc.createTextNode(t('recordScriptWorkflowDeployedOnly', 'Deployed only')));
  const reviewFilter = doc.createElement('label'); reviewFilter.style.cssText = 'display:inline-flex;align-items:center;gap:8px;width:max-content;max-width:100%;padding:7px 10px;border:1px solid var(--nsp-border-color, #c7d0dc);border-radius:999px;background:var(--nsp-surface-subtle, #f6f8fb);cursor:pointer;white-space:nowrap;font-weight:600;line-height:1;';
  const reviewCheckbox = doc.createElement('input'); reviewCheckbox.type = 'checkbox'; reviewCheckbox.style.cssText = 'width:16px;height:16px;margin:0;flex:0 0 auto;accent-color:var(--nsp-color-primary, #166b7a);'; reviewFilter.append(reviewCheckbox, doc.createTextNode(t('recordScriptWorkflowReviewQueueOnly', 'Review queue only')));
  controls.append(search, filter, reviewFilter); root.append(controls);
  const panel = doc.createElement('div'); panel.style.width = '100%';
  const byId = new Map((summary.groups ?? []).map((group) => [group.id, group]));
  const displayGroups = [
    { label: 'User Event Scripts', groups: [byId.get('userEventScripts'), byId.get('serverScriptsLocalized')].filter(Boolean) as RecordScriptWorkflowGroup[] },
    { label: 'Client Scripts', groups: [byId.get('clientScripts'), byId.get('clientScriptsLocalized')].filter(Boolean) as RecordScriptWorkflowGroup[] },
    { label: 'Custom Forms', groups: [byId.get('customForms')].filter(Boolean) as RecordScriptWorkflowGroup[] },
    { label: 'Workflows', groups: [byId.get('workflows')].filter(Boolean) as RecordScriptWorkflowGroup[] },
  ];
  const matchesSearch = (row: RecordScriptWorkflowRow): boolean => {
    const query = search.value.trim().toLocaleLowerCase();
    if (!query) return true;
    const searchable = [
      row.name,
      row.status,
      row.releaseStatus,
      row.scriptFile?.name,
      ...(row.functions ?? []),
      ...(row.executionContexts ?? []),
      ...(row.localizationContexts ?? []),
      ...Object.values(row.details ?? {}),
    ].filter(Boolean).join(' ').toLocaleLowerCase();
    return searchable.includes(query);
  };
  const appendDetailLine = (cell: HTMLTableCellElement, label: string, value: string | undefined) => {
    if (!value) return;
    const line = doc.createElement('div'); const name = doc.createElement('strong'); name.textContent = `${label}: `; line.append(name, value); cell.append(line);
  };
  const appendStateLine = (cell: HTMLTableCellElement, label: string, positive: boolean, value: string, showLabel = true) => {
    const line = doc.createElement('div'); const name = doc.createElement('strong'); name.textContent = `${label}: `;
    const icon = createSvgIcon(doc, positive ? 'check' : 'close', { size: 15 }); icon.style.cssText += `color:${positive ? '#15803d' : '#b91c1c'};margin-right:4px;`;
    const text = doc.createElement('span'); text.textContent = value;
    line.setAttribute('aria-label', `${label}: ${value}`); line.style.minHeight = '20px'; line.append(...(showLabel ? [name, icon, text] : [icon, text])); cell.append(line);
  };
  const userEventFunctionOrder = ['Before Load Function', 'Before Submit Function', 'After Submit Function'];
  const clientFunctionOrder = ['Page Init Function', 'Save Record Function', 'Field Changed Function', 'Validate Line Function'];
  const appendFunctions = (cell: HTMLTableCellElement, details: Record<string, string>, clientFunctions: boolean) => {
    const orderedKeys = clientFunctions ? clientFunctionOrder : userEventFunctionOrder;
    orderedKeys.forEach((key) => {
      const line = doc.createElement('div');
      line.style.cssText = 'display:grid;grid-template-columns:14px minmax(78px,auto) minmax(0,1fr) auto;gap:4px;align-items:baseline;min-height:21px;';
      const icon = createSvgIcon(doc, 'function', { size: 14 }); icon.style.cssText += 'color:var(--nsp-color-primary, #166b7a);';
      const label = doc.createElement('span'); label.textContent = key.replace(' Function', ''); label.style.fontWeight = '650';
      const fnValue = details[key];
      const value = doc.createElement('span'); value.textContent = fnValue || '—'; value.style.cssText = `${fnValue ? '' : 'opacity:.45;'}overflow-wrap:anywhere;min-width:0;`;
      if (!fnValue) line.setAttribute('aria-label', `${key.replace(' Function', '')}: ${t('recordScriptWorkflowNotConfigured', 'Not configured')}`);
      line.append(icon, label, value);
      if (fnValue) {
        const copyFnBtn = doc.createElement('button');
        copyFnBtn.type = 'button';
        copyFnBtn.title = `${t('recordScriptWorkflowCopyFunction', 'Copy function name')}: ${fnValue}`;
        copyFnBtn.setAttribute('aria-label', copyFnBtn.title);
        copyFnBtn.style.cssText = 'box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;padding:0;border:0;border-radius:3px;background:transparent;color:var(--nsp-text-muted, #64748b);cursor:pointer;vertical-align:middle;';
        copyFnBtn.append(createSvgIcon(doc, 'copy', { size: 12 }));
        copyFnBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          void copyMetadata(copyFnBtn, fnValue);
        });
        line.append(copyFnBtn);
      }
      cell.append(line);
    });
  };
  const apiBadge = (value: string | undefined): HTMLElement | undefined => {
    if (!value) return undefined;
    const tone: SemanticBadgeTone = value.startsWith('1.') ? 'danger' : value.startsWith('2.0') ? 'warning' : 'success';
    return createSemanticBadge(doc, value, tone, { title: `SuiteScript API ${value}` });
  };
  const appendScriptFile = (cell: HTMLTableCellElement, row: RecordScriptWorkflowRow) => {
    const file = row.scriptFile;
    if (!file) return;
    const block = doc.createElement('div'); block.style.cssText = 'display:grid;gap:4px;margin-top:6px;padding-top:6px;border-top:1px solid var(--nsp-border-color, #d5dbe5);font-size:12px;';
    const fileLine = doc.createElement('div'); fileLine.style.cssText = 'display:flex;align-items:flex-start;gap:4px;min-width:0;';
    const fileIcon = createSvgIcon(doc, 'file-code', { size: 18 }); fileIcon.style.color = 'var(--nsp-color-primary, #166b7a)';
    const recordUrl = safeSummaryLink(file.url, /^\/app\/common\/media\/mediaitem\.nl$/i, sourceUrl);
    if (recordUrl) {
      const link = doc.createElement('a'); link.href = recordUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = file.name || t('recordScriptWorkflowScriptFile', 'Script file'); link.style.cssText = 'overflow-wrap:anywhere;min-width:0;'; fileLine.append(fileIcon, link);
    } else {
      const text = doc.createElement('span'); text.textContent = file.name || t('recordScriptWorkflowScriptFile', 'Script file'); text.style.cssText = 'overflow-wrap:anywhere;min-width:0;'; fileLine.append(fileIcon, text);
    }
    const states = doc.createElement('div'); states.className = 'nsp-script-file-actions'; states.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;align-items:center;';
    const addAction = (href: string, iconName: 'eye' | 'download' | 'edit', label: string, color: string) => {
      const action = doc.createElement('a'); action.href = href; action.target = '_blank'; action.rel = 'noopener noreferrer'; action.title = label; action.setAttribute('aria-label', label);
      action.style.cssText = `box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:4px;background:transparent;color:${color};text-decoration:none;`;
      action.append(createSvgIcon(doc, iconName, { size: 16 })); states.append(action);
    };
    const contentUrl = file.viewable ? safeMediaActionLink(file.contentUrl, file.id, false, sourceUrl) : undefined;
    if (contentUrl) addAction(contentUrl, 'eye', t('recordScriptWorkflowViewFile', 'View file'), '#166b7a');
    const downloadUrl = file.downloadable ? safeMediaActionLink(file.downloadUrl, file.id, true, sourceUrl) : undefined;
    if (downloadUrl) addAction(downloadUrl, 'download', t('recordScriptWorkflowDownloadFile', 'Download file'), '#315b7c');
    const editUrl = file.editable ? safeSummaryLink(file.editUrl, /^\/app\/common\/(?:media|record)\/(?:edittextmediaitem|mediaitem)\.nl$/i, sourceUrl, true) : undefined;
    if (editUrl) addAction(editUrl, 'edit', t('recordScriptWorkflowEditFile', 'Edit file'), '#15803d');
    if (file.locked || (file.viewable && !file.editable)) {
      const label = file.locked ? t('recordScriptWorkflowLocked', 'Locked') : t('recordScriptWorkflowReadOnly', 'Read only');
      const status = doc.createElement('span'); status.title = label; status.setAttribute('role', 'img'); status.setAttribute('aria-label', label);
      status.style.cssText = `box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;color:${file.locked ? '#b91c1c' : '#64748b'};`;
      status.append(createSvgIcon(doc, 'lock', { size: 16 })); states.append(status);
    }
    if (file.warning) block.title = cleanSummaryText(file.warning);
    block.append(fileLine, states); cell.append(block);
  };
  const appendScriptLock = (cell: HTMLTableCellElement, row: RecordScriptWorkflowRow) => {
    if (!row.locked) return;
    const badge = createSemanticBadge(doc, t('recordScriptWorkflowScriptLocked', 'Script locked'), 'danger', { compact: true }); badge.prepend(createSvgIcon(doc, 'lock', { size: 13 })); badge.style.gap = '3px';
    badge.title = t('recordScriptWorkflowBundleLockHint', 'NetSuite reports this script as locked, often because its bundle is locked.');
    badge.style.margin = '4px 0 0 4px';
    cell.append(badge);
  };
  const appendOptions = (cell: HTMLTableCellElement, value: string | undefined) => {
    if (!value) return;
    const lines = value
      .replace(/\b(Yes|No)(?=[A-Z])/g, '$1\n')
      .split(/\r?\n/)
      .map((line) => cleanSummaryText(line))
      .filter(Boolean);
    for (const option of lines) {
      const line = doc.createElement('div'); line.textContent = option; line.style.cssText = 'min-height:20px;overflow-wrap:anywhere;word-break:normal;'; cell.append(line);
    }
  };
  const draw = () => {
    panel.textContent = '';
    for (const displayGroup of displayGroups) {
      const groupRows = displayGroup.groups.flatMap((group) => group.rows.map((row) => ({ ...row, localized: /localized/i.test(group.id) })));
      const section = doc.createElement('section'); section.style.cssText = 'margin:16px 0;padding:12px 0;border-top:1px solid var(--nsp-border-color, #d5dbe5);';
      const heading = doc.createElement('h3'); heading.textContent = `${displayGroup.label} (${groupRows.length})`; heading.style.margin = '0 0 6px'; section.append(heading);
      displayGroup.groups.flatMap((group) => group.warnings).map(cleanSummaryText).filter(Boolean).forEach((warning) => { const note = doc.createElement('p'); note.className = 'muted'; note.textContent = warning; section.append(note); });
      const deploymentRows = checkbox.checked
        ? groupRows.filter((row) => row.kind === 'form' || row.deployed || /^released$/i.test(row.releaseStatus ?? ''))
        : groupRows;
      const healthFilteredRows = reviewCheckbox.checked
        ? deploymentRows.filter((row) => row.kind === 'script' && classifyScriptHealth(row) === 'review')
        : deploymentRows;
      const rows = healthFilteredRows.filter(matchesSearch).map((row, index) => ({ ...row, sequence: index + 1 }));
      if (!rows.length) { const empty = doc.createElement('p'); empty.className = 'muted'; empty.textContent = t('recordScriptWorkflowEmpty', 'No entries found.'); section.append(empty); panel.append(section); continue; }
      const tableWrap = doc.createElement('div'); tableWrap.style.cssText = 'width:100%;max-width:100%;overflow-x:auto;overscroll-behavior-inline:contain;';
      const table = doc.createElement('table'); table.style.cssText = 'width:100%;min-width:1120px;border-collapse:collapse;table-layout:fixed;'; const head = doc.createElement('thead'); const header = doc.createElement('tr');
      const labels = displayGroup.label === 'Workflows' ? ['#', 'Workflow', 'Description & owner', 'Bundle', 'Status & trigger'] : displayGroup.label === 'Custom Forms' ? ['#', 'Form', 'Bundle', 'Client script & functions'] : ['#', 'Script', 'Owner', 'API', 'Bundle', 'Status', 'Functions', 'Options'];
      const widths = displayGroup.label === 'Workflows' ? ['4%', '21%', '27%', '23%', '25%'] : displayGroup.label === 'Custom Forms' ? ['4%', '28%', '28%', '40%'] : ['3%', '18%', '9%', '6%', '16%', '10%', '23%', '15%'];
      const colgroup = doc.createElement('colgroup'); widths.forEach((width) => { const col = doc.createElement('col'); col.style.width = width; colgroup.append(col); }); table.append(colgroup);
      for (const label of labels) { const th = doc.createElement('th'); th.scope = 'col'; th.textContent = label; th.style.cssText = 'padding:8px 7px;text-align:left;vertical-align:bottom;white-space:nowrap;'; header.append(th); } head.append(header); table.append(head);
      const body = doc.createElement('tbody');
      for (const row of rows) { const tr = doc.createElement('tr'); tr.style.borderTop = '1px solid var(--nsp-border-color, #d5dbe5)'; const sequence = doc.createElement('td'); sequence.textContent = String(row.sequence); const name = doc.createElement('td'); const href = safeSummaryLink(row.url, /^\/app\//i, sourceUrl); if (href) { const link = doc.createElement('a'); link.href = href; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.textContent = row.name; name.append(link); } else name.textContent = row.name;
        if (row.localized) { const map = doc.createElement('span'); const localization = row.localizationContexts?.length ? `${t('recordScriptWorkflowLocalizationDetails', 'Localization')}: ${row.localizationContexts.join(', ')}` : t('recordScriptWorkflowLocalized', 'Localized script'); map.style.cssText = 'display:inline-flex;margin-left:5px;color:var(--nsp-color-primary, #166b7a);vertical-align:middle;'; map.setAttribute('role', 'img'); map.setAttribute('aria-label', `${t('recordScriptWorkflowLocalized', 'Localized script')} — ${localization}`); map.title = localization; map.append(createSvgIcon(doc, 'globe', { size: 16 })); name.append(map); }
        appendScriptLock(name, row);
        if (row.kind === 'script') {
          appendScriptFile(name, row);
          const deployId = row.details?.['Deployment ID'] ?? row.details?.['Script ID'] ?? row.details?.id ?? row.details?.ID;
          if (deployId) {
            const deployTag = doc.createElement('div');
            deployTag.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--nsp-text-muted, #64748b);margin-top:2px;';
            const idText = doc.createElement('span');
            idText.textContent = `ID: ${deployId}`;
            const copyBtn = doc.createElement('button');
            copyBtn.type = 'button';
            copyBtn.title = `${t('recordScriptWorkflowCopyId', 'Copy ID')}: ${deployId}`;
            copyBtn.setAttribute('aria-label', copyBtn.title);
            copyBtn.style.cssText = 'box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;border:0;border-radius:3px;background:transparent;color:var(--nsp-text-muted, #64748b);cursor:pointer;';
            copyBtn.append(createSvgIcon(doc, 'copy', { size: 11 }));
            copyBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              void copyMetadata(copyBtn, deployId);
            });
            deployTag.append(idText, copyBtn);
            name.append(deployTag);
          }
        }
        tr.append(sequence, name);
        Array.from(tr.children).forEach((cell) => (cell as HTMLElement).style.cssText = 'padding:8px 7px;vertical-align:top;');
        const details = row.details ?? {};
        if (displayGroup.label === 'Workflows') {
          const owner = doc.createElement('td'); appendDetailLine(owner, 'Description', details.Description); appendDetailLine(owner, 'Owner', details.Owner);
          const bundle = doc.createElement('td'); appendDetailLine(bundle, 'Name', details['Bundle Name']); appendDetailLine(bundle, 'Number', details['From Bundle']); appendDetailLine(bundle, 'Company', details['Company Name of Bundle']);
          const status = doc.createElement('td'); appendStateLine(status, 'Status', /^released$/i.test(details.Status ?? ''), details.Status || t('recordScriptWorkflowUnknown', 'Unknown')); appendDetailLine(status, 'Trigger', details['Trigger Type']); appendDetailLine(status, 'On Create', details['On Create']); appendDetailLine(status, 'On View / Update', details['On View Or Update']); tr.append(owner, bundle, status);
        } else if (displayGroup.label === 'Custom Forms') {
          const bundle = doc.createElement('td'); appendDetailLine(bundle, 'Name', details['Bundle Name']); appendDetailLine(bundle, 'Number', details['From Bundle']); appendDetailLine(bundle, 'Company', details['Company Name of Bundle']);
          const functions = doc.createElement('td'); appendDetailLine(functions, 'Script', details.Script); appendFunctions(functions, details, true); tr.append(bundle, functions);
        } else {
          const owner = doc.createElement('td'); owner.textContent = details.Owner ?? '';
          const api = doc.createElement('td'); const badge = apiBadge(details['API Version']); if (badge) api.append(badge);
          const bundle = doc.createElement('td'); appendDetailLine(bundle, 'Name', details['Bundle Name']); appendDetailLine(bundle, 'Number', details['From Bundle']); appendDetailLine(bundle, 'Company', details['Company Name of Bundle']);
          const status = doc.createElement('td');
          appendStateLine(status, 'Release status', /^released$/i.test(details.Status ?? row.status ?? ''), details.Status || row.status || t('recordScriptWorkflowUnknown', 'Unknown'), false);
          if (row.deployed === undefined) appendDetailLine(status, 'Deployment', t('recordScriptWorkflowUnknown', 'Unknown'));
          else appendStateLine(status, 'Deployment', row.deployed, row.deployed ? t('recordScriptWorkflowDeployed', 'Deployed') : t('recordScriptWorkflowNotDeployedState', 'Not deployed'), false);
          const health = classifyScriptHealth(row);
          if (health === 'review') {
            const badge = createSemanticBadge(doc, t('recordScriptWorkflowNeedsReview', 'Needs Review'), 'warning', { compact: true });
            badge.prepend(createSvgIcon(doc, 'warning', { size: 12 }));
            badge.style.gap = '3px';
            badge.style.marginTop = '4px';
            badge.title = t('recordScriptWorkflowNeedsReviewDesc', 'Review required: Script is in Testing release status or has DEBUG log level.');
            status.append(badge);
          } else if (health === 'inactive') {
            const badge = createSemanticBadge(doc, t('recordScriptWorkflowInactive', 'Inactive'), 'neutral', { compact: true });
            badge.prepend(createSvgIcon(doc, 'close', { size: 12 }));
            badge.style.gap = '3px';
            badge.style.marginTop = '4px';
            badge.title = t('recordScriptWorkflowInactiveDesc', 'Script deployment is not active on this record.');
            status.append(badge);
          }
          const functions = doc.createElement('td'); appendFunctions(functions, details, displayGroup.label === 'Client Scripts');
          const options = doc.createElement('td'); appendOptions(options, details.Options); options.style.cssText = 'white-space:normal;overflow-wrap:anywhere;word-break:normal;min-width:0;'; tr.append(owner, api, bundle, status, functions, options);
        }
        Array.from(tr.children).forEach((cell) => (cell as HTMLElement).style.cssText = `${(cell as HTMLElement).style.cssText}padding:8px 7px;vertical-align:top;line-height:1.4;`);
        body.append(tr); }
      table.append(body); tableWrap.append(table); section.append(tableWrap); panel.append(section);
    }
  };
  search.addEventListener('input', draw);
  checkbox.addEventListener('change', draw);
  reviewCheckbox.addEventListener('change', draw);
  root.append(panel); draw(); container.textContent = ''; container.append(root);
}

export function renderRecordScriptWorkflowSummary(
  container: HTMLElement,
  summary: RecordScriptWorkflowSummary,
  sourceUrl = location.href,
  signal?: AbortSignal,
): void {
  if (summary.schemaVersion === 2 && summary.groups) { renderV2Summary(container, summary, sourceUrl, signal); return; }
  const ownerDocument = container.ownerDocument;
  const safeSummary = sanitizeSummary(summary, sourceUrl);
  const root = ownerDocument.createElement('div');
  const intro = ownerDocument.createElement('p');
  intro.className = 'muted';
  intro.textContent = safeSummary.recordType
    ? `Current record type: ${safeSummary.recordType}${safeSummary.recordId ? `, internal ID ${safeSummary.recordId}` : ''}.`
    : 'No current record type was detected on this page.';
  root.append(intro);

  appendError(root, 'Workflow lookup', safeSummary.workflowError);
  appendError(root, 'Script deployment lookup', safeSummary.scriptError);

  renderTable(root, 'Workflows', safeSummary.workflows, [
    { key: 'name', label: 'Name', linkKey: 'url' },
    { key: 'releaseStatus', label: 'Release status' },
    { key: 'currentState', label: 'Current state' },
    { key: 'id', label: 'Internal ID' },
  ]);

  const capture = ownerDocument.createElement('p');
  capture.className = 'muted';
  capture.textContent = `Bounded capture: ${safeSummary.capture.workflowsCaptured}/${safeSummary.capture.workflowLimit} workflows and ${safeSummary.capture.deploymentsCaptured}/${safeSummary.capture.deploymentLimit} deployments${safeSummary.capture.truncated ? ' (truncated).' : ' (complete).'}`;
  root.append(capture);

  const controls = ownerDocument.createElement('div');
  controls.style.margin = '12px 0 6px';
  const deploymentSection = ownerDocument.createElement('div');
  const state = { compact: false, deployedOnly: false };
  const redrawDeployments = () => {
    deploymentSection.textContent = '';
    renderScriptDeployments(deploymentSection, safeSummary.scriptDeployments, state);
  };

  appendToggle(controls, 'Deployed only', state.deployedOnly, (checked) => {
    state.deployedOnly = checked;
    redrawDeployments();
  });
  appendToggle(controls, 'Compact', state.compact, (checked) => {
    state.compact = checked;
    redrawDeployments();
  });

  root.append(controls, deploymentSection);
  redrawDeployments();

  container.textContent = '';
  container.append(root);
}

function renderRetryPanel(
  container: HTMLElement,
  helpers: FeaturePanelHelpers,
  fetchSummary: FetchRecordScriptWorkflowSummary,
  errorMessage: string,
  options: RecordScriptWorkflowPanelOptions,
): void {
  const ownerDocument = container.ownerDocument;
  const root = ownerDocument.createElement('div');
  const note = ownerDocument.createElement('p');
  note.className = 'muted';
  note.textContent = `Could not load scripts and workflows: ${errorMessage}`;
  const button = ownerDocument.createElement('button');
  button.type = 'button';
  button.textContent = 'Retry';
  button.addEventListener('click', () => {
    void loadRecordScriptWorkflowSummary(container, helpers, fetchSummary, button, options);
  });

  root.append(note, button);
  container.textContent = '';
  container.append(root);
}

async function loadRecordScriptWorkflowSummary(
  container: HTMLElement,
  helpers: FeaturePanelHelpers,
  fetchSummary: FetchRecordScriptWorkflowSummary,
  button?: HTMLButtonElement,
  options: RecordScriptWorkflowPanelOptions = {},
): Promise<void> {
  const ownerDocument = container.ownerDocument;
  const root = options.root ?? ownerDocument;
  const rootDocument = getDocument(root);
  const url = options.url ?? getNetSuiteApplicationDocumentUrl(rootDocument) ?? location.href;
  const getCurrentUrl = options.getCurrentUrl
    ?? (() => getNetSuiteApplicationDocumentUrl(rootDocument) ?? url);
  const eligibility = evaluateRecordScriptWorkflowPage(root, url);
  if (options.signal?.aborted) return;
  if (!eligibility.allowed || !isSameRecordTarget(url, getCurrentUrl())) {
    const reason = eligibility.allowed
      ? 'Record Scripts & Workflows target changed before loading.'
      : eligibility.reason ?? 'Open a supported NetSuite record view page.';
    const unavailable = ownerDocument.createElement('p');
    unavailable.setAttribute('role', 'status');
    unavailable.textContent = reason;
    container.textContent = '';
    container.append(unavailable);
    helpers.setStatus({ text: reason, tone: 'warning' });
    return;
  }

  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    container.textContent = 'Loading scripts and workflows...';
  }

  helpers.setBusy(true);
  helpers.setStatus('Loading scripts and workflows...');

  try {
    const result = await fetchSummary();
    if (options.signal?.aborted || !container.isConnected) return;
    if (result.ok) {
      if (!isSameRecordTarget(url, getCurrentUrl()) || result.data.recordId !== eligibility.recordId) {
        throw new Error('Record Scripts & Workflows target changed or returned a different record identity.');
      }
      renderRecordScriptWorkflowSummary(container, result.data, url, options.signal);
      helpers.setStatus({
        text: result.data.capture.truncated
          ? 'Scripts and workflows loaded with bounded truncation.'
          : 'Scripts and workflows loaded.',
        tone: result.data.capture.truncated ? 'warning' : 'success',
      });
    } else {
      renderRetryPanel(container, helpers, fetchSummary, result.error, options);
      helpers.setStatus({ text: result.error, tone: 'error' });
    }
  } catch (error) {
    if (options.signal?.aborted || !container.isConnected) return;
    const message = error instanceof Error ? error.message : String(error);
    renderRetryPanel(container, helpers, fetchSummary, message, options);
    helpers.setStatus({ text: message, tone: 'error' });
  }

  helpers.setBusy(false);
  button?.removeAttribute('aria-busy');
  if (button) button.disabled = false;
}

export function renderRecordScriptWorkflowPanel(
  container: HTMLElement,
  helpers: FeaturePanelHelpers,
  fetchSummary: FetchRecordScriptWorkflowSummary = fetchRecordScriptWorkflowSummary,
  options: RecordScriptWorkflowPanelOptions = {},
): Promise<void> {
  return loadRecordScriptWorkflowSummary(container, helpers, fetchSummary, undefined, options);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'record-script-workflow-viewer', context });
  },
  renderPanel(container, context, helpers) {
    const contentDocument = context.uiAdapter?.contentDocument ?? container.ownerDocument;
    const pageUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ?? context.url;
    return renderRecordScriptWorkflowPanel(container, helpers, fetchRecordScriptWorkflowSummary, {
      getCurrentUrl: () => getNetSuiteApplicationDocumentUrl(contentDocument) ?? pageUrl,
      root: contentDocument,
      url: pageUrl,
      signal: context.scope?.signal,
    });
  },
};

export default entry;
