import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard as copyText } from '../../core/dom/clipboard';
import { isComputedVisibleElement } from '../../core/dom/visible';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import { normalizeTextLimited } from '../../core/utils/text';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { snapshotDomTable, serializeTableToMarkdown, type DomTableSnapshot } from '../../core/netsuite/dom-tables';
import { getNetSuiteUrlContext, type NetSuiteUrlContext } from '../../core/netsuite/detector';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl, sanitizeUrlsInText } from '../../core/netsuite/url-sanitization';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';
import type { PageIndexItem, PageIndexKind } from '../page-local-index/module.entry';

export const PAGE_SNAPSHOT_FIELD_CANDIDATE_LIMIT = 1_000;
export const PAGE_SNAPSHOT_FIELD_LIMIT = 250;
export const PAGE_SNAPSHOT_SUBLIST_CANDIDATE_LIMIT = 200;
export const PAGE_SNAPSHOT_SUBLIST_LIMIT = 100;
export const PAGE_SNAPSHOT_TABLE_CANDIDATE_LIMIT = 200;
export const PAGE_SNAPSHOT_TABLE_LIMIT = 100;
export const PAGE_SNAPSHOT_TABLE_ROW_LIMIT = 5_000;
export const PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT = 50;
export const PAGE_SNAPSHOT_INDEX_CANDIDATE_LIMIT = 2_000;
export const PAGE_SNAPSHOT_INDEX_LIMIT = 500;
export const PAGE_SNAPSHOT_TEXT_LIMIT = 2_000;
export const PAGE_SNAPSHOT_COPY_TIMEOUT_MS = 2_500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;
const INDEX_SELECTOR = [
  'button',
  'input[type="button"]',
  'input[type="submit"]',
  'a.uir-button',
  '[role="tab"]',
  'a[id$="_lnk"]',
  'a[data-toggle="tab"]',
  'a[href]',
].join(', ');

export interface PageSnapshotField {
  id: string;
  label: string;
  value: string;
}

export interface PageSnapshotSublist {
  columnCount: number;
  id: string;
  label: string;
  rowCount: number;
}

export interface PageSnapshotTable extends DomTableSnapshot {
  truncated: boolean;
}

export interface PageSnapshot {
  capture: {
    columnsCapped: number;
    fieldCandidatesCaptured: number;
    fieldCandidatesTotal: number;
    fieldsCaptured: number;
    hiddenFieldsExcluded: number;
    hiddenIndexItemsExcluded: number;
    hiddenSublistsExcluded: number;
    hiddenTablesExcluded: number;
    indexCandidatesCaptured: number;
    indexCandidatesTotal: number;
    indexItemsCaptured: number;
    sensitiveValuesRedacted: number;
    sublistCandidatesCaptured: number;
    sublistCandidatesTotal: number;
    sublistsCaptured: number;
    tableCandidatesCaptured: number;
    tableCandidatesTotal: number;
    tableRowsCaptured: number;
    tablesCaptured: number;
    truncated: boolean;
  };
  capturedAt: string;
  context: NetSuiteUrlContext;
  fields: PageSnapshotField[];
  indexItems: PageIndexItem[];
  sublists: PageSnapshotSublist[];
  supportedPage: boolean;
  supportReason?: string;
  tables: PageSnapshotTable[];
  title: string;
  url: string;
}

export interface PageSnapshotTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

const cleanText = (value: string | null | undefined): string => normalizeTextLimited(value, PAGE_SNAPSHOT_TEXT_LIMIT);

const sanitizeText = (value: string | null | undefined): string => sanitizeUrlsInText(cleanText(value));

function isBlockedPageSnapshotDocument(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim()) || doc.querySelector('input[type="password"]')) return true;
  const text = (doc.body?.innerText || doc.body?.textContent || '').slice(0, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifyPageSnapshotTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): PageSnapshotTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  const classicApplicationPage = Boolean(target && /^\/app\//i.test(target.pathname) && /\.nl$/i.test(target.pathname));
  const nextApplicationPage = Boolean(target && /^\/next(?:\/|$)/i.test(target.pathname));
  if (!target || (!classicApplicationPage && !nextApplicationPage)) {
    return { allowed: false, reason: 'Page Snapshot Exporter requires an HTTPS NetSuite application page.', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'Page Snapshot Exporter target changed before capture.', url: safeUrl };
  }
  if (isBlockedPageSnapshotDocument(root)) {
    return {
      allowed: false,
      reason: 'Page Snapshot Exporter is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

const isVisible = (element: HTMLElement | undefined): boolean => isComputedVisibleElement(element, OWNED_SELECTOR);

function sensitive(value: string): boolean {
  return SENSITIVE_PATTERN.test(value);
}

function sanitizeFieldValue(id: string, label: string, value: string): { redacted: boolean; value: string } {
  if (value && (sensitive(id) || sensitive(label))) return { redacted: true, value: '[redacted]' };
  return { redacted: false, value: sanitizeText(value) };
}

function sanitizeTable(table: DomTableSnapshot): { redacted: number; table: PageSnapshotTable } {
  let redacted = 0;
  const headers = table.headers.map((header, index) => sanitizeText(header) || `Column ${index + 1}`);
  const rows = table.rows.map((row) => headers.map((header, index) => {
    const value = sanitizeText(row[index] ?? '');
    if (value && sensitive(header)) {
      redacted += 1;
      return '[redacted]';
    }
    return value;
  }));
  return {
    redacted,
    table: { caption: sanitizeText(table.caption), headers, rows, truncated: false },
  };
}

function indexKind(node: HTMLElement): PageIndexKind {
  if (node.matches('[role="tab"], a[id$="_lnk"], a[data-toggle="tab"]')) return 'tab';
  if (node.matches('button, input[type="button"], input[type="submit"], a.uir-button')) return 'button';
  return 'link';
}

function indexLabel(node: HTMLElement): string {
  return sanitizeText(node instanceof HTMLInputElement ? node.value : node.textContent || node.getAttribute('aria-label') || node.title);
}

function indexId(node: HTMLElement, label: string): string {
  return sanitizeText(node.id || node.getAttribute('name') || label.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
}

function collectBoundedPageIndex(
  root: ParentNode,
  url: string,
  fields: PageSnapshotField[],
  sublists: PageSnapshotSublist[],
): { candidatesCaptured: number; candidatesTotal: number; hiddenExcluded: number; items: PageIndexItem[]; truncated: boolean } {
  const nodesWithSentinel = Array.from(root.querySelectorAll<HTMLElement>(INDEX_SELECTOR))
    .slice(0, PAGE_SNAPSHOT_INDEX_CANDIDATE_LIMIT + 1);
  const nodes = nodesWithSentinel.slice(0, PAGE_SNAPSHOT_INDEX_CANDIDATE_LIMIT);
  const items: PageIndexItem[] = [
    ...fields.map((field) => ({ id: field.id, kind: 'field' as const, label: field.label, value: field.value })),
    ...sublists.map((sublist) => ({
      id: sublist.id,
      kind: 'sublist' as const,
      label: sublist.label,
      value: `${sublist.rowCount} rows, ${sublist.columnCount} columns`,
    })),
  ];
  const seen = new Set(items.map((item) => `${item.kind}:${item.id}:${item.label}:${item.href ?? ''}`));
  let hiddenExcluded = 0;

  for (const node of nodes) {
    if (!isVisible(node)) {
      hiddenExcluded += 1;
      continue;
    }
    const label = indexLabel(node);
    if (!label || label.length > 120) continue;
    const kind = indexKind(node);
    const href = node instanceof HTMLAnchorElement
      ? resolveSameOriginNetSuiteHttpsUrl(node.getAttribute('href'), url)
      : undefined;
    const item: PageIndexItem = {
      href: href ? sanitizeNetSuiteUrl(href.href) : undefined,
      id: indexId(node, label),
      kind,
      label,
    };
    const key = `${item.kind}:${item.id}:${item.label}:${item.href ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }

  return {
    candidatesCaptured: nodes.length,
    candidatesTotal: nodesWithSentinel.length,
    hiddenExcluded,
    items: items.sort((a, b) => `${a.kind}:${a.label}`.localeCompare(`${b.kind}:${b.label}`)).slice(0, PAGE_SNAPSHOT_INDEX_LIMIT),
    truncated: nodesWithSentinel.length > nodes.length || items.length > PAGE_SNAPSHOT_INDEX_LIMIT,
  };
}

function emptySnapshot(
  url: string,
  capturedAt: string,
  reason: string,
  root: ParentNode,
  contextRoot: ParentNode,
): PageSnapshot {
  const context = getNetSuiteUrlContext(url, contextRoot);
  return {
    capture: {
      columnsCapped: 0,
      fieldCandidatesCaptured: 0,
      fieldCandidatesTotal: 0,
      fieldsCaptured: 0,
      hiddenFieldsExcluded: 0,
      hiddenIndexItemsExcluded: 0,
      hiddenSublistsExcluded: 0,
      hiddenTablesExcluded: 0,
      indexCandidatesCaptured: 0,
      indexCandidatesTotal: 0,
      indexItemsCaptured: 0,
      sensitiveValuesRedacted: 0,
      sublistCandidatesCaptured: 0,
      sublistCandidatesTotal: 0,
      sublistsCaptured: 0,
      tableCandidatesCaptured: 0,
      tableCandidatesTotal: 0,
      tableRowsCaptured: 0,
      tablesCaptured: 0,
      truncated: false,
    },
    capturedAt: sanitizeText(capturedAt),
    context: { ...context, url },
    fields: [],
    indexItems: [],
    sublists: [],
    supportedPage: false,
    supportReason: reason,
    tables: [],
    title: 'NetSuite page',
    url,
  };
}

export function buildPageSnapshot(
  root: ParentNode = document,
  url = location.href,
  capturedAt = new Date().toISOString(),
  liveUrl = url,
  contextRoot: ParentNode = root,
): PageSnapshot {
  const qualification = qualifyPageSnapshotTarget(url, root, liveUrl);
  if (!qualification.allowed) {
    return emptySnapshot(qualification.url, capturedAt, qualification.reason ?? 'Unsupported page.', root, contextRoot);
  }
  const doc = getDocument(root);
  const fieldCandidatesWithSentinel = resolveNetSuiteUiAdapter(root).collectFields(PAGE_SNAPSHOT_FIELD_CANDIDATE_LIMIT + 1);
  const fieldCandidates = fieldCandidatesWithSentinel.slice(0, PAGE_SNAPSHOT_FIELD_CANDIDATE_LIMIT);
  let hiddenFieldsExcluded = 0;
  let sensitiveValuesRedacted = 0;
  const eligibleFields = fieldCandidates.filter((field) => {
    const visible = field.fieldKind !== 'hidden' && isVisible(field.labelElement) && (!field.valueElement || isVisible(field.valueElement));
    if (!visible) hiddenFieldsExcluded += 1;
    return visible;
  });
  const fields = eligibleFields.slice(0, PAGE_SNAPSHOT_FIELD_LIMIT).map((field) => {
    const value = sanitizeFieldValue(field.id, field.label, field.value);
    if (value.redacted) sensitiveValuesRedacted += 1;
    return { id: sanitizeText(field.id), label: sanitizeText(field.label), value: value.value };
  });

  const sublistCandidatesWithSentinel = resolveNetSuiteUiAdapter(root).collectSublists(PAGE_SNAPSHOT_SUBLIST_CANDIDATE_LIMIT + 1);
  const sublistCandidates = sublistCandidatesWithSentinel.slice(0, PAGE_SNAPSHOT_SUBLIST_CANDIDATE_LIMIT);
  let hiddenSublistsExcluded = 0;
  const eligibleSublists = sublistCandidates.filter((sublist) => {
    const visible = isVisible(sublist.element);
    if (!visible) hiddenSublistsExcluded += 1;
    return visible;
  });
  const sublists = eligibleSublists.slice(0, PAGE_SNAPSHOT_SUBLIST_LIMIT).map((sublist) => ({
    columnCount: sublist.columnCount,
    id: sanitizeText(sublist.id),
    label: sanitizeText(sublist.label),
    rowCount: sublist.rowCount,
  }));

  const tableCandidatesWithSentinel = Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    .slice(0, PAGE_SNAPSHOT_TABLE_CANDIDATE_LIMIT + 1);
  const tableCandidates = tableCandidatesWithSentinel.slice(0, PAGE_SNAPSHOT_TABLE_CANDIDATE_LIMIT);
  const tables: PageSnapshotTable[] = [];
  let hiddenTablesExcluded = 0;
  let columnsCapped = 0;
  let tableRowsCaptured = 0;
  let tableTruncated = tableCandidatesWithSentinel.length > tableCandidates.length;

  for (let index = 0; index < tableCandidates.length; index += 1) {
    const tableElement = tableCandidates[index];
    if (!isVisible(tableElement) || Boolean(tableElement.parentElement?.closest('table'))) {
      hiddenTablesExcluded += 1;
      continue;
    }
    if (tables.length >= PAGE_SNAPSHOT_TABLE_LIMIT || tableRowsCaptured >= PAGE_SNAPSHOT_TABLE_ROW_LIMIT) {
      tableTruncated = true;
      break;
    }
    const remainingRows = PAGE_SNAPSHOT_TABLE_ROW_LIMIT - tableRowsCaptured;
    const raw = snapshotDomTable(tableElement, index, {
      isVisible,
      maxColumns: PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT + 1,
      maxRows: remainingRows + 1,
      maxTextLength: PAGE_SNAPSHOT_TEXT_LIMIT,
    });
    if (!raw.rows.length) continue;
    const columnTruncated = raw.headers.length > PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT ||
      raw.rows.some((row) => row.length > PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT);
    const rowTruncated = raw.rows.length > remainingRows;
    if (columnTruncated) columnsCapped += 1;
    const sanitized = sanitizeTable({
      caption: raw.caption,
      headers: raw.headers.slice(0, PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT),
      rows: raw.rows.slice(0, remainingRows).map((row) => row.slice(0, PAGE_SNAPSHOT_TABLE_COLUMN_LIMIT)),
    });
    sanitized.table.truncated = columnTruncated || rowTruncated;
    sensitiveValuesRedacted += sanitized.redacted;
    tableRowsCaptured += sanitized.table.rows.length;
    tables.push(sanitized.table);
    tableTruncated ||= sanitized.table.truncated;
  }

  const index = collectBoundedPageIndex(root, qualification.url, fields, sublists);
  const truncated = fieldCandidatesWithSentinel.length > fieldCandidates.length ||
    eligibleFields.length > fields.length ||
    sublistCandidatesWithSentinel.length > sublistCandidates.length ||
    eligibleSublists.length > sublists.length ||
    tableTruncated || index.truncated;
  const context = getNetSuiteUrlContext(qualification.url, contextRoot);

  return {
    capture: {
      columnsCapped,
      fieldCandidatesCaptured: fieldCandidates.length,
      fieldCandidatesTotal: fieldCandidatesWithSentinel.length,
      fieldsCaptured: fields.length,
      hiddenFieldsExcluded,
      hiddenIndexItemsExcluded: index.hiddenExcluded,
      hiddenSublistsExcluded,
      hiddenTablesExcluded,
      indexCandidatesCaptured: index.candidatesCaptured,
      indexCandidatesTotal: index.candidatesTotal,
      indexItemsCaptured: index.items.length,
      sensitiveValuesRedacted,
      sublistCandidatesCaptured: sublistCandidates.length,
      sublistCandidatesTotal: sublistCandidatesWithSentinel.length,
      sublistsCaptured: sublists.length,
      tableCandidatesCaptured: tableCandidates.length,
      tableCandidatesTotal: tableCandidatesWithSentinel.length,
      tableRowsCaptured,
      tablesCaptured: tables.length,
      truncated,
    },
    capturedAt: sanitizeText(capturedAt),
    context: { ...context, url: qualification.url },
    fields,
    indexItems: index.items,
    sublists,
    supportedPage: true,
    tables,
    title: sanitizeText(doc.title || doc.querySelector('h1')?.textContent || doc.querySelector('.uir-record-type')?.textContent) || 'NetSuite page',
    url: qualification.url,
  };
}

function markdownTable(headers: string[], rows: string[][]): string {
  const escape = (value: string) => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
  return [
    `| ${headers.map(escape).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${headers.map((_, index) => escape(row[index] ?? '')).join(' | ')} |`),
  ].join('\n');
}

export function serializePageSnapshotToMarkdown(snapshot: PageSnapshot): string {
  const counts = [
    ['Fields', String(snapshot.fields.length)],
    ['Sublists', String(snapshot.sublists.length)],
    ['Tables', String(snapshot.tables.length)],
    ['Table rows', String(snapshot.capture.tableRowsCaptured)],
    ['Indexed items', String(snapshot.indexItems.length)],
    ['Capture truncated', snapshot.capture.truncated ? 'yes' : 'no'],
  ];
  const fieldRows = snapshot.fields.slice(0, 200).map((field) => [field.id, field.label, field.value]);
  const sublistRows = snapshot.sublists.map((sublist) => [
    sublist.id,
    sublist.label,
    String(sublist.rowCount),
    String(sublist.columnCount),
  ]);
  const indexRows = snapshot.indexItems.slice(0, 200).map((item) => [
    item.kind,
    item.id,
    item.label,
    item.value ?? '',
    item.href ?? '',
  ]);

  return [
    `# ${snapshot.title}`,
    '',
    `Source: ${snapshot.url}`,
    `Captured: ${snapshot.capturedAt}`,
    `Context: ${snapshot.context.pageType} / ${snapshot.context.uiMode} / ${snapshot.context.environment}`,
    '',
    '## Counts',
    '',
    markdownTable(['Metric', 'Count'], counts),
    '',
    '## Fields',
    '',
    fieldRows.length ? markdownTable(['ID', 'Label', 'Value'], fieldRows) : '_No visible fields detected._',
    '',
    '## Sublists',
    '',
    sublistRows.length ? markdownTable(['ID', 'Label', 'Rows', 'Columns'], sublistRows) : '_No visible sublists detected._',
    '',
    '## Page Index',
    '',
    indexRows.length ? markdownTable(['Kind', 'ID', 'Label', 'Value', 'Href'], indexRows) : '_No visible page index items detected._',
    '',
    '## Tables',
    '',
    snapshot.tables.length ? snapshot.tables.map(serializeTableToMarkdown).join('\n\n') : '_No visible tables detected._',
  ].join('\n');
}

const copySnapshotText = (text: string, ownerDocument: Document): Promise<void> =>
  copyText(text, ownerDocument, { timeoutMs: PAGE_SNAPSHOT_COPY_TIMEOUT_MS });

function renderCountList(snapshot: PageSnapshot, ownerDocument: Document): HTMLElement {
  const list = ownerDocument.createElement('dl');
  list.style.display = 'grid';
  list.style.gridTemplateColumns = 'repeat(auto-fit, minmax(110px, 1fr))';
  list.style.gap = '8px';

  for (const [label, value] of [
    ['Fields', snapshot.fields.length],
    ['Sublists', snapshot.sublists.length],
    ['Tables', snapshot.tables.length],
    ['Table rows', snapshot.capture.tableRowsCaptured],
    ['Index items', snapshot.indexItems.length],
  ] as const) {
    const item = ownerDocument.createElement('div');
    item.style.border = '1px solid #d8dee9';
    item.style.borderRadius = '6px';
    item.style.padding = '8px';
    const term = ownerDocument.createElement('dt');
    term.className = 'muted';
    term.textContent = label;
    const description = ownerDocument.createElement('dd');
    description.style.fontSize = '20px';
    description.style.fontWeight = '700';
    description.style.margin = '2px 0 0';
    description.textContent = String(value);
    item.append(term, description);
    list.append(item);
  }

  return list;
}

export function renderPageSnapshotExporterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    context,
    ownerDocument,
    (pathname) => /\.nl$/i.test(pathname) || /^\/next\//i.test(pathname),
  );
  const sourceDocument = target.contentDocument;
  const hostDocument = context.uiAdapter?.hostDocument ?? ownerDocument;
  const expectedUrl = target.expectedUrl;
  const abortController = new AbortController();
  let disposed = false;
  let refreshTimeout: number | undefined;
  let operationInFlight = false;
  let snapshot = buildPageSnapshot(sourceDocument, expectedUrl, new Date().toISOString(), target.liveUrl(), hostDocument);

  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  root.setAttribute('data-nsp-page-snapshot-exporter', '1');
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const refreshButton = ownerDocument.createElement('button');
  refreshButton.type = 'button';
  refreshButton.textContent = 'Refresh snapshot';
  const copyJson = ownerDocument.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = 'Copy JSON';
  const copyMarkdown = ownerDocument.createElement('button');
  copyMarkdown.type = 'button';
  copyMarkdown.textContent = 'Copy Markdown';
  const status = createStatusRegion({ className: 'muted', document: ownerDocument });
  const content = ownerDocument.createElement('div');
  content.style.display = 'grid';
  content.style.gap = '10px';

  const buttons = [refreshButton, copyJson, copyMarkdown];
  const setBusy = (busy: boolean) => {
    for (const button of buttons) {
      button.disabled = busy || !snapshot.supportedPage;
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const renderSnapshot = () => {
    summary.textContent = snapshot.supportedPage
      ? `Local visible-page snapshot: ${snapshot.fields.length} field(s), ${snapshot.sublists.length} sublist(s), ${snapshot.tables.length} table(s), ${snapshot.capture.tableRowsCaptured} table row(s), and ${snapshot.indexItems.length} index item(s).${snapshot.capture.truncated ? ' Capture was capped; copied metadata reports the boundary.' : ''}`
      : snapshot.supportReason ?? 'Page Snapshot Exporter is unavailable on this page.';
    content.replaceChildren();
    if (!snapshot.supportedPage) return;
    content.append(renderCountList(snapshot, ownerDocument));
    const { table: fields, body } = createDataTable(['ID', 'Label', 'Value'], {
      caption: 'Visible NetSuite fields in this page snapshot',
      document: ownerDocument,
    });
    for (const field of snapshot.fields.slice(0, 60)) {
      const row = ownerDocument.createElement('tr');
      for (const value of [field.id, field.label, field.value]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
    content.append(fields);
  };

  const runCopy = async (button: HTMLButtonElement, label: string, value: () => string) => {
    if (operationInFlight || disposed || abortController.signal.aborted) return;
    const qualification = qualifyPageSnapshotTarget(expectedUrl, sourceDocument, target.liveUrl());
    if (!qualification.allowed) {
      status.setText(qualification.reason ?? 'The page target changed; reopen the exporter.', { busy: false });
      return;
    }
    operationInFlight = true;
    setBusy(true);
    const original = button.textContent ?? label;
    button.textContent = 'Copying...';
    status.setText(`Copying ${label}...`, { busy: true });
    try {
      const text = value();
      await copySnapshotText(text, ownerDocument);
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${label} copied (${text.length.toLocaleString()} characters).`, { busy: false });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy the page snapshot.', { busy: false });
      }
    } finally {
      operationInFlight = false;
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = original;
        setBusy(false);
      }
    }
  };

  copyJson.addEventListener('click', () => void runCopy(copyJson, 'JSON', () => JSON.stringify(snapshot, null, 2)), {
    signal: abortController.signal,
  });
  copyMarkdown.addEventListener('click', () => void runCopy(copyMarkdown, 'Markdown', () => serializePageSnapshotToMarkdown(snapshot)), {
    signal: abortController.signal,
  });
  refreshButton.addEventListener('click', () => {
    if (operationInFlight || refreshTimeout !== undefined || disposed || abortController.signal.aborted) return;
    operationInFlight = true;
    setBusy(true);
    refreshButton.textContent = 'Refreshing...';
    status.setText('Refreshing the visible page snapshot...', { busy: true });
    refreshTimeout = window.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      snapshot = buildPageSnapshot(
        sourceDocument,
        expectedUrl,
        new Date().toISOString(),
        target.liveUrl(),
        hostDocument,
      );
      renderSnapshot();
      operationInFlight = false;
      refreshButton.textContent = 'Refresh snapshot';
      setBusy(false);
      status.setText(
        snapshot.supportedPage
          ? `Refresh complete: ${snapshot.fields.length} field(s), ${snapshot.tables.length} table(s), ${snapshot.indexItems.length} index item(s).`
          : snapshot.supportReason ?? 'Unable to refresh this page.',
        { busy: false },
      );
      helpers?.setStatus({
        text: snapshot.supportedPage ? 'Page Snapshot Exporter refreshed.' : snapshot.supportReason ?? 'Unsupported page.',
        tone: snapshot.supportedPage ? 'success' : 'warning',
      });
    }, 0);
  }, { signal: abortController.signal });

  toolbar.append(refreshButton, copyJson, copyMarkdown);
  root.append(summary, toolbar, status.element, content);
  container.replaceChildren(root);
  renderSnapshot();
  setBusy(false);
  if (!snapshot.supportedPage) helpers?.setStatus({ text: snapshot.supportReason ?? 'Unsupported page.', tone: 'warning' });

  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) window.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    operationInFlight = false;
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'page-snapshot-exporter', context });
  },
  renderPanel(container, context, helpers) {
    renderPageSnapshotExporterPanel(container, context, helpers);
  },
};

export default entry;
