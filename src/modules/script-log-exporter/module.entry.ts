import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { copyTextToClipboard as copyText } from '../../core/dom/clipboard';
import { isNetSuiteBlockedDocument } from '../../core/netsuite/blocked-document';
import { isComputedVisible } from '../../core/dom/visible';
import { escapeFormulaSafeCsv as escapeScriptLogCsv, normalizeTextLimited } from '../../core/utils/text';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { classifyCodeText } from '../../core/netsuite/code-candidates';
import {
  isPlaceholderTableRow,
  serializeTableToMarkdown,
  snapshotDomTable,
  type DomTableSnapshot,
} from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

export interface ScriptLogCellPreview {
  column: string;
  formatted: string;
  kind: string;
}

export interface ScriptLogVisibleLink {
  href: string;
  label: string;
}

export interface ScriptLogRow {
  index: number;
  previews: ScriptLogCellPreview[];
  table: string;
  valuesByColumn: Record<string, string>;
}

export interface ScriptRuntimeHeatmapEntry {
  bucket: string;
  durationMs: number;
  row: number;
  scriptType: string;
  status: string;
  table: string;
}

export interface ScriptRuntimeHeatmapBucket {
  averageMs: number;
  bucket: string;
  count: number;
  maxMs: number;
  scriptType: string;
  statuses: Record<string, number>;
  totalMs: number;
}

export interface ScriptRuntimeHeatmap {
  buckets: ScriptRuntimeHeatmapBucket[];
  entries: ScriptRuntimeHeatmapEntry[];
}

export interface ScriptLogExport {
  capture: ScriptLogCapture;
  links: ScriptLogVisibleLink[];
  rows: ScriptLogRow[];
  runtimeHeatmap: ScriptRuntimeHeatmap;
  supportedPage: boolean;
  supportReason?: string;
  tables: DomTableSnapshot[];
  url: string;
}

export interface ScriptLogCapture {
  candidateLinksCaptured: number;
  candidateLinksObserved: number;
  candidateTablesCaptured: number;
  candidateTablesObserved: number;
  columnsCapped: number;
  hiddenOrNestedTablesExcluded: number;
  linksCaptured: number;
  rowsCaptured: number;
  sensitiveCellsRedacted: number;
  tablesCaptured: number;
  truncated: boolean;
}

export interface ScriptLogTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

export const SCRIPT_LOG_TABLE_CANDIDATE_LIMIT = 200;
export const SCRIPT_LOG_TABLE_LIMIT = 20;
export const SCRIPT_LOG_ROW_LIMIT = 5_000;
export const SCRIPT_LOG_COLUMN_LIMIT = 50;
export const SCRIPT_LOG_TEXT_LIMIT = 2_000;
export const SCRIPT_LOG_LINK_CANDIDATE_LIMIT = 1_000;
export const SCRIPT_LOG_LINK_LIMIT = 50;
export const SCRIPT_LOG_PREVIEW_TEXT_LIMIT = 12_000;
export const SCRIPT_LOG_DISPLAY_ROW_LIMIT = 300;
export const SCRIPT_LOG_COPY_TIMEOUT_MS = 2_500;

const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_KEY_PATTERN = /(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)/i;

const LOG_HEADER_KEYWORDS = [
  'date',
  'time',
  'level',
  'log',
  'message',
  'details',
  'title',
  'script',
  'deployment',
  'status',
  'type',
];

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

const cleanText = (value: string | null | undefined, limit = SCRIPT_LOG_TEXT_LIMIT): string => normalizeTextLimited(value, limit);
const isPlaceholderRow = (row: readonly string[]): boolean => isPlaceholderTableRow(row, normalize);

const isBlockedDocument = (root: ParentNode): boolean => {
  const doc = getDocument(root);
  const text = cleanText(doc.body?.innerText || doc.body?.textContent || '', 40_000).toLowerCase();
  return isNetSuiteBlockedDocument(doc, text);
};

export function qualifyScriptLogTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): ScriptLogTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return { allowed: false, reason: 'Script Log Exporter requires an HTTPS NetSuite application page.', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'Script Log Exporter target changed before the operation started.', url: safeUrl };
  }
  if (isBlockedDocument(root)) {
    return {
      allowed: false,
      reason: 'Script Log Exporter is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

const isVisible = (element: HTMLElement): boolean => isComputedVisible(element, OWNED_SELECTOR);

function sanitizeText(value: string, limit = SCRIPT_LOG_TEXT_LIMIT): string {
  const bounded = cleanText(value, limit);
  const urlSafe = bounded.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const trailing = candidate.match(/[),.;:!?]+$/)?.[0] ?? '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${sanitizeNetSuiteUrl(url)}${trailing}`;
  });
  return urlSafe.replace(
    /(\b(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)\b["']?\s*[=:]\s*["']?)([^"',;\s}\]]+)/gi,
    '$1[redacted]',
  );
}

function sanitizeMultilineText(value: string, limit = SCRIPT_LOG_PREVIEW_TEXT_LIMIT): string {
  const bounded = value.slice(0, limit);
  const urlSafe = bounded.replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => {
    const trailing = candidate.match(/[),.;:!?]+$/)?.[0] ?? '';
    const url = trailing ? candidate.slice(0, -trailing.length) : candidate;
    return `${sanitizeNetSuiteUrl(url)}${trailing}`;
  });
  return urlSafe.replace(
    /(\b(?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)\b["']?\s*[=:]\s*["']?)([^"',;\s}\]]+)/gi,
    '$1[redacted]',
  );
}

function redactJsonValue(input: unknown, key?: string, depth = 0): unknown {
  if (key && SENSITIVE_KEY_PATTERN.test(key)) return '[redacted]';
  if (depth >= 20) return '[depth capped]';
  if (typeof input === 'string') return sanitizeText(input, SCRIPT_LOG_PREVIEW_TEXT_LIMIT);
  if (Array.isArray(input)) return input.slice(0, 2_000).map((item) => redactJsonValue(item, undefined, depth + 1));
  if (input && typeof input === 'object') {
    return Object.fromEntries(
      Object.entries(input as Record<string, unknown>)
        .slice(0, 2_000)
        .map(([childKey, child]) => [childKey, redactJsonValue(child, childKey, depth + 1)]),
    );
  }
  return input;
}

function sanitizeCellValue(value: string): string {
  const bounded = value.slice(0, SCRIPT_LOG_TEXT_LIMIT);
  if (/^[\[{]/.test(bounded.trim())) {
    try {
      return JSON.stringify(redactJsonValue(JSON.parse(bounded))).slice(0, SCRIPT_LOG_TEXT_LIMIT);
    } catch {
      // Preserve malformed log text after applying the generic sanitizer.
    }
  }
  return sanitizeText(bounded);
}

function uniqueHeaders(headers: readonly string[]): string[] {
  const used = new Map<string, number>();
  return headers.map((header, index) => {
    const base = sanitizeText(header) || `Column ${index + 1}`;
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function isLogLikeTable(table: DomTableSnapshot): boolean {
  const caption = normalize(table.caption);
  const headers = table.headers.map(normalize);
  const keywordHits = headers.filter((header) => LOG_HEADER_KEYWORDS.some((keyword) => header.includes(keyword))).length;

  if (!table.rows.some((row) => !isPlaceholderRow(row))) return false;
  if (
    (caption.includes('script note') || caption.includes('execution log') || caption.includes('script log')) &&
    keywordHits >= 1
  ) return true;
  if (keywordHits >= 2 && headers.some((header) => header.includes('date') || header.includes('time'))) return true;
  if (keywordHits >= 3) return true;
  return false;
}

function buildCellPreviews(valuesByColumn: Record<string, string>): ScriptLogCellPreview[] {
  const previews: ScriptLogCellPreview[] = [];
  for (const [column, value] of Object.entries(valuesByColumn)) {
    if (value.length > SCRIPT_LOG_PREVIEW_TEXT_LIMIT) continue;
    let previewValue = value;
    if (/^[\[{]/.test(value.trim())) {
      try {
        previewValue = JSON.stringify(redactJsonValue(JSON.parse(value)), null, 2).slice(0, SCRIPT_LOG_PREVIEW_TEXT_LIMIT);
      } catch {
        previewValue = sanitizeText(value, SCRIPT_LOG_PREVIEW_TEXT_LIMIT);
      }
    }
    const classified = classifyCodeText(previewValue);
    if (!classified || !['json', 'xml', 'sql', 'csv', 'tsv'].includes(classified.kind)) continue;
    previews.push({
      column,
      formatted: sanitizeMultilineText(classified.formatted),
      kind: classified.kind,
    });
  }
  return previews;
}

function parseRuntimeMs(value: string): number | undefined {
  const text = value.trim().toLowerCase();
  if (!text) return undefined;

  const milliseconds = text.match(/(\d+(?:\.\d+)?)\s*ms\b/);
  if (milliseconds) return Math.round(Number(milliseconds[1]));

  const unitPattern = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|seconds?|secs?|s)\b/g;
  let total = 0;
  let matched = false;
  for (const match of text.matchAll(unitPattern)) {
    const amount = Number(match[1]);
    const unit = match[2];
    if (!Number.isFinite(amount)) continue;
    matched = true;
    if (unit.startsWith('h')) total += amount * 60 * 60 * 1000;
    else if (unit.startsWith('m')) total += amount * 60 * 1000;
    else total += amount * 1000;
  }
  if (matched) return Math.round(total);

  const timecode = text.match(/\b(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\b/);
  if (!timecode) return undefined;
  const first = Number(timecode[1]);
  const second = Number(timecode[2]);
  const third = timecode[3] ? Number(timecode[3]) : undefined;
  const fraction = timecode[4] ? Number(timecode[4].padEnd(3, '0').slice(0, 3)) : 0;
  if (!Number.isFinite(first) || !Number.isFinite(second) || (third !== undefined && !Number.isFinite(third))) {
    return undefined;
  }
  if (second >= 60 || (third !== undefined && third >= 60)) return undefined;
  return third === undefined
    ? Math.round((first * 60 + second) * 1000 + fraction)
    : Math.round((first * 60 * 60 + second * 60 + third) * 1000 + fraction);
}

function findRuntimeMs(valuesByColumn: Record<string, string>): number | undefined {
  for (const [column, value] of Object.entries(valuesByColumn)) {
    if (!/(duration|elapsed|runtime|run time|execution time|time taken|seconds|minutes)/i.test(column)) continue;
    const runtime = parseRuntimeMs(value);
    if (runtime !== undefined) return runtime;
  }
  return undefined;
}

function normalizeScriptType(value: string): string | undefined {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return undefined;
  if (/map\s*\/?\s*reduce|mapreduce/i.test(trimmed)) return 'Map/Reduce';
  if (/scheduled/i.test(trimmed)) return 'Scheduled';
  if (/user\s*event/i.test(trimmed)) return 'User Event';
  if (/suitelet/i.test(trimmed)) return 'Suitelet';
  if (/restlet/i.test(trimmed)) return 'RESTlet';
  if (/client/i.test(trimmed)) return 'Client';
  if (/workflow\s*action/i.test(trimmed)) return 'Workflow Action';
  if (/mass\s*update/i.test(trimmed)) return 'Mass Update';
  return undefined;
}

function detectScriptType(valuesByColumn: Record<string, string>): string {
  for (const [column, value] of Object.entries(valuesByColumn)) {
    if (!/script\s*type/i.test(column)) continue;
    const normalized = normalizeScriptType(value);
    const trimmed = value.trim().replace(/\s+/g, ' ');
    return normalized ?? (trimmed || 'Other');
  }
  for (const [column, value] of Object.entries(valuesByColumn)) {
    if (!/\btype\b/i.test(column)) continue;
    const normalized = normalizeScriptType(value);
    if (normalized) return normalized;
  }
  const normalizedCombined = normalizeScriptType(Object.values(valuesByColumn).join(' '));
  if (normalizedCombined) return normalizedCombined;
  return 'Other';
}

function detectRuntimeStatus(valuesByColumn: Record<string, string>): string {
  for (const [column, value] of Object.entries(valuesByColumn)) {
    if (/(status|state|result|level)/i.test(column) && value.trim()) return value.trim().replace(/\s+/g, ' ');
  }
  return 'Unknown';
}

function runtimeBucket(durationMs: number): string {
  if (durationMs < 1000) return '<1s';
  if (durationMs < 10000) return '1-10s';
  if (durationMs < 60000) return '10-60s';
  if (durationMs < 300000) return '1-5m';
  return '5m+';
}

function formatDuration(durationMs: number): string {
  if (durationMs < 1000) return `${durationMs} ms`;
  if (durationMs < 60000) return `${(durationMs / 1000).toFixed(durationMs % 1000 ? 1 : 0)} s`;
  return `${(durationMs / 60000).toFixed(1)} min`;
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function buildScriptRuntimeHeatmap(rows: readonly ScriptLogRow[]): ScriptRuntimeHeatmap {
  const entries = rows
    .map((row) => {
      const durationMs = findRuntimeMs(row.valuesByColumn);
      if (durationMs === undefined) return undefined;
      return {
        bucket: runtimeBucket(durationMs),
        durationMs,
        row: row.index + 1,
        scriptType: detectScriptType(row.valuesByColumn),
        status: detectRuntimeStatus(row.valuesByColumn),
        table: row.table,
      };
    })
    .filter((entry): entry is ScriptRuntimeHeatmapEntry => Boolean(entry));

  const bucketsByKey = new Map<string, ScriptRuntimeHeatmapBucket>();
  for (const entry of entries) {
    const key = `${entry.scriptType}:${entry.bucket}`;
    const bucket = bucketsByKey.get(key) ?? {
      averageMs: 0,
      bucket: entry.bucket,
      count: 0,
      maxMs: 0,
      scriptType: entry.scriptType,
      statuses: {},
      totalMs: 0,
    };
    bucket.count += 1;
    bucket.totalMs += entry.durationMs;
    bucket.maxMs = Math.max(bucket.maxMs, entry.durationMs);
    bucket.averageMs = Math.round(bucket.totalMs / bucket.count);
    bucket.statuses[entry.status] = (bucket.statuses[entry.status] ?? 0) + 1;
    bucketsByKey.set(key, bucket);
  }

  return {
    buckets: Array.from(bucketsByKey.values()).sort((a, b) =>
      a.scriptType.localeCompare(b.scriptType) || a.maxMs - b.maxMs),
    entries,
  };
}

function sanitizeSameOriginUrl(href: string | null | undefined, baseUrl: string): string | undefined {
  if (!href || /^javascript:/i.test(href)) return undefined;
  try {
    const parsed = new URL(href, baseUrl);
    const base = new URL(baseUrl);
    if (!/^https?:$/.test(parsed.protocol) || parsed.origin !== base.origin) return undefined;
    return sanitizeNetSuiteUrl(parsed.toString());
  } catch {
    return undefined;
  }
}

function collectVisibleLogLinks(
  root: ParentNode,
  url: string,
): { candidateCount: number; candidateObserved: number; links: ScriptLogVisibleLink[]; truncated: boolean } {
  const seen = new Set<string>();
  const links: ScriptLogVisibleLink[] = [];
  const observed = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]'))
    .slice(0, SCRIPT_LOG_LINK_CANDIDATE_LIMIT + 1);
  const candidates = observed.slice(0, SCRIPT_LOG_LINK_CANDIDATE_LIMIT);
  let truncated = observed.length > candidates.length;
  for (const anchor of candidates) {
    if (!isVisible(anchor)) continue;
    const href = sanitizeSameOriginUrl(anchor.getAttribute('href'), url);
    if (!href || seen.has(href)) continue;
    if (!/\/app\/common\/scripting\/(?:script|scriptrecord|scriptdeployment|scriptnotearchive)\.nl/i.test(href)) continue;
    seen.add(href);
    links.push({
      href,
      label: sanitizeText(anchor.textContent ?? anchor.title ?? '') || href,
    });
    if (links.length >= SCRIPT_LOG_LINK_LIMIT) {
      truncated = true;
      break;
    }
  }
  return {
    candidateCount: candidates.length,
    candidateObserved: observed.length,
    links,
    truncated,
  };
}

function emptyExport(url: string, reason: string): ScriptLogExport {
  return {
    capture: {
      candidateLinksCaptured: 0,
      candidateLinksObserved: 0,
      candidateTablesCaptured: 0,
      candidateTablesObserved: 0,
      columnsCapped: 0,
      hiddenOrNestedTablesExcluded: 0,
      linksCaptured: 0,
      rowsCaptured: 0,
      sensitiveCellsRedacted: 0,
      tablesCaptured: 0,
      truncated: false,
    },
    links: [],
    rows: [],
    runtimeHeatmap: { buckets: [], entries: [] },
    supportedPage: false,
    supportReason: reason,
    tables: [],
    url,
  };
}

export function buildScriptLogExport(
  root: ParentNode = document,
  url = location.href,
  liveUrl = url,
): ScriptLogExport {
  const qualification = qualifyScriptLogTarget(url, root, liveUrl);
  if (!qualification.allowed) return emptyExport(qualification.url, qualification.reason ?? 'Unsupported page.');

  const observedTables = Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    .slice(0, SCRIPT_LOG_TABLE_CANDIDATE_LIMIT + 1);
  const candidates = observedTables.slice(0, SCRIPT_LOG_TABLE_CANDIDATE_LIMIT);
  const tables: DomTableSnapshot[] = [];
  const rows: ScriptLogRow[] = [];
  let columnsCapped = 0;
  let hiddenOrNestedTablesExcluded = 0;
  let sensitiveCellsRedacted = 0;
  let truncated = observedTables.length > candidates.length;

  for (let tableIndex = 0; tableIndex < candidates.length; tableIndex += 1) {
    const element = candidates[tableIndex];
    if (!isVisible(element) || Boolean(element.parentElement?.closest('table'))) {
      hiddenOrNestedTablesExcluded += 1;
      continue;
    }
    if (tables.length >= SCRIPT_LOG_TABLE_LIMIT || rows.length >= SCRIPT_LOG_ROW_LIMIT) {
      truncated = true;
      break;
    }
    const remainingRows = SCRIPT_LOG_ROW_LIMIT - rows.length;
    const raw = snapshotDomTable(element, tableIndex, {
      maxColumns: SCRIPT_LOG_COLUMN_LIMIT + 1,
      maxRows: remainingRows + 1,
      maxTextLength: SCRIPT_LOG_TEXT_LIMIT,
    });
    if (!isLogLikeTable(raw)) continue;
    const columnTruncated = raw.headers.length > SCRIPT_LOG_COLUMN_LIMIT ||
      raw.rows.some((row) => row.length > SCRIPT_LOG_COLUMN_LIMIT);
    const loadedRows = raw.rows.filter((row) => !isPlaceholderRow(row));
    const rowTruncated = loadedRows.length > remainingRows;
    if (columnTruncated) columnsCapped += 1;
    const headers = uniqueHeaders(raw.headers.slice(0, SCRIPT_LOG_COLUMN_LIMIT));
    const sanitizedRows = loadedRows.slice(0, remainingRows).map((row) =>
      headers.map((header, columnIndex) => {
        const value = sanitizeCellValue(row[columnIndex] ?? '');
        if (value && SENSITIVE_KEY_PATTERN.test(header)) {
          sensitiveCellsRedacted += 1;
          return '[redacted]';
        }
        return value;
      }),
    );
    const table: DomTableSnapshot = {
      caption: sanitizeText(raw.caption),
      headers,
      rows: sanitizedRows,
    };
    tables.push(table);
    for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex += 1) {
      const tableRow = table.rows[rowIndex];
      const valuesByColumn = Object.fromEntries(headers.map((header, columnIndex) => [header, tableRow[columnIndex] ?? '']));
      rows.push({
        index: rowIndex,
        previews: buildCellPreviews(valuesByColumn),
        table: table.caption,
        valuesByColumn,
      });
    }
    truncated ||= columnTruncated || rowTruncated;
  }

  const linkReport = collectVisibleLogLinks(root, qualification.url);
  truncated ||= linkReport.truncated;
  return {
    capture: {
      candidateLinksCaptured: linkReport.candidateCount,
      candidateLinksObserved: linkReport.candidateObserved,
      candidateTablesCaptured: candidates.length,
      candidateTablesObserved: observedTables.length,
      columnsCapped,
      hiddenOrNestedTablesExcluded,
      linksCaptured: linkReport.links.length,
      rowsCaptured: rows.length,
      sensitiveCellsRedacted,
      tablesCaptured: tables.length,
      truncated,
    },
    links: linkReport.links,
    rows,
    runtimeHeatmap: buildScriptRuntimeHeatmap(rows),
    supportedPage: true,
    tables,
    url: qualification.url,
  };
}

export function serializeScriptLogRowsToCsv(exportData: ScriptLogExport): string {
  const headers = Array.from(new Set(exportData.tables.flatMap((table) => table.headers)));
  return [
    ['table', 'row', ...headers].map(escapeScriptLogCsv).join(','),
    ...exportData.rows.map((row) =>
      [row.table, String(row.index + 1), ...headers.map((header) => row.valuesByColumn[header] ?? '')].map(escapeScriptLogCsv).join(','),
    ),
  ].join('\n');
}

export function serializeScriptLogRowsToMarkdown(exportData: ScriptLogExport): string {
  const heatmapRows = exportData.runtimeHeatmap.buckets.map((bucket) => {
    const statuses = Object.entries(bucket.statuses).map(([status, count]) => `${status}: ${count}`).join(', ');
    return `| ${escapeMarkdownCell(bucket.scriptType)} | ${escapeMarkdownCell(bucket.bucket)} | ${bucket.count} | ${formatDuration(bucket.averageMs)} | ${formatDuration(bucket.maxMs)} | ${escapeMarkdownCell(statuses)} |`;
  });
  return [
    '# Visible NetSuite script/log tables',
    '',
    `Source: ${exportData.url}`,
    `Tables: ${exportData.capture.tablesCaptured}`,
    `Rows: ${exportData.capture.rowsCaptured}`,
    `Links: ${exportData.capture.linksCaptured}`,
    `Capture truncated: ${exportData.capture.truncated ? 'yes' : 'no'}`,
    '',
    '## Runtime heatmap',
    '',
    heatmapRows.length
      ? ['| Script type | Runtime bucket | Rows | Average | Max | Statuses |', '| --- | --- | ---: | ---: | ---: | --- |', ...heatmapRows].join('\n')
      : 'No visible runtime duration columns detected.',
    '',
    exportData.links.length
      ? ['## Visible script/log links', '', ...exportData.links.map((link) => `- [${link.label.replace(/[\[\]]/g, '\\$&')}](${link.href})`)].join('\n')
      : '## Visible script/log links\n\nNone detected.',
    '',
    ...exportData.tables.map(serializeTableToMarkdown),
  ].join('\n\n');
}

const copyScriptLogText = (text: string, ownerDocument: Document): Promise<void> =>
  copyText(text, ownerDocument, { timeoutMs: SCRIPT_LOG_COPY_TIMEOUT_MS });

function sourceSignature(exportData: ScriptLogExport): string {
  return JSON.stringify({
    links: exportData.links,
    supportedPage: exportData.supportedPage,
    tables: exportData.tables,
    url: exportData.url,
  });
}

export function renderScriptLogExporterPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
  const expectedUrl = getNetSuiteApplicationDocumentUrl(contentDocument)
    ?? context.url
    ?? ownerWindow.location.href;
  const currentLiveUrl = () => getNetSuiteApplicationDocumentUrl(contentDocument) ?? expectedUrl;
  const abortController = new AbortController();
  let disposed = false;
  let refreshTimeout: number | undefined;
  let refreshInFlight = false;
  let copyInFlight = false;
  let copyButtons: HTMLButtonElement[] = [];
  let refreshButton: HTMLButtonElement | undefined;
  let exportData = buildScriptLogExport(contentDocument, expectedUrl, currentLiveUrl());

  const root = ownerDocument.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';
  root.setAttribute('data-nsp-script-log-exporter', '1');
  const status = createStatusRegion({ className: 'muted', document: ownerDocument });

  const setBusy = (busy: boolean) => {
    if (refreshButton) {
      refreshButton.disabled = busy;
      refreshButton.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
    for (const button of copyButtons) {
      button.disabled = busy || button.dataset.empty === 'true';
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const currentExport = () => buildScriptLogExport(contentDocument, expectedUrl, currentLiveUrl());

  const runCopy = async (
    button: HTMLButtonElement,
    label: string,
    value: () => string,
  ) => {
    if (disposed || abortController.signal.aborted || copyInFlight || refreshInFlight) return;
    const current = currentExport();
    if (!current.supportedPage) {
      status.setText(current.supportReason ?? 'The page target changed; reopen the exporter.', { busy: false });
      return;
    }
    if (sourceSignature(current) !== sourceSignature(exportData)) {
      status.setText('Visible script/log rows changed. Refresh before copying.', { busy: false });
      return;
    }
    copyInFlight = true;
    setBusy(true);
    const originalLabel = button.textContent ?? label;
    button.textContent = 'Copying...';
    status.setText(`Copying ${label}...`, { busy: true });
    try {
      const text = value();
      await copyScriptLogText(text, ownerDocument);
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${label} copied (${text.length.toLocaleString()} characters).`, { busy: false });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy visible script/log data.', { busy: false });
      }
    } finally {
      copyInFlight = false;
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setBusy(false);
      }
    }
  };

  const registerCopyButton = (
    parent: HTMLElement,
    label: string,
    value: () => string,
    disabled = false,
  ): HTMLButtonElement => {
    const button = ownerDocument.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.disabled = disabled;
    button.dataset.empty = String(disabled);
    button.addEventListener('click', () => void runCopy(button, label, value), { signal: abortController.signal });
    copyButtons.push(button);
    parent.append(button);
    return button;
  };

  const renderReport = () => {
    copyButtons = [];
    const summary = ownerDocument.createElement('p');
    summary.className = 'muted';
    summary.textContent = exportData.supportedPage
      ? `${exportData.tables.length} log-like table(s), ${exportData.rows.length} visible row(s), and ${exportData.links.length} safe link(s). Export includes only rows currently present in the DOM.${exportData.capture.truncated ? ' Capture was capped; see JSON or Markdown metadata.' : ''}`
      : exportData.supportReason ?? 'Script Log Exporter is unavailable on this page.';

    const toolbar = ownerDocument.createElement('div');
    toolbar.className = 'toolbar';
    refreshButton = ownerDocument.createElement('button');
    refreshButton.type = 'button';
    refreshButton.textContent = 'Refresh visible logs';
    refreshButton.addEventListener('click', () => {
      if (disposed || abortController.signal.aborted || refreshInFlight || copyInFlight) return;
      refreshInFlight = true;
      setBusy(true);
      refreshButton!.textContent = 'Refreshing...';
      status.setText('Refreshing visible script/log rows...', { busy: true });
      refreshTimeout = ownerWindow.setTimeout(() => {
        refreshTimeout = undefined;
        if (disposed || abortController.signal.aborted) return;
        exportData = currentExport();
        refreshInFlight = false;
        renderReport();
        setBusy(false);
        status.setText(
          exportData.supportedPage
            ? `Refresh complete: ${exportData.tables.length} table(s), ${exportData.rows.length} row(s).`
            : exportData.supportReason ?? 'Unable to refresh this page.',
          { busy: false },
        );
        helpers?.setStatus({
          text: exportData.supportedPage ? 'Script Log Exporter refreshed.' : exportData.supportReason ?? 'Unsupported page.',
          tone: exportData.supportedPage ? 'success' : 'warning',
        });
      }, 0);
    }, { signal: abortController.signal });
    toolbar.append(refreshButton);
    const empty = !exportData.supportedPage || exportData.rows.length === 0;
    registerCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(exportData, null, 2), empty);
    registerCopyButton(toolbar, 'Copy CSV', () => serializeScriptLogRowsToCsv(exportData), empty);
    registerCopyButton(toolbar, 'Copy Markdown', () => serializeScriptLogRowsToMarkdown(exportData), empty);

    const links = ownerDocument.createElement('div');
    links.style.display = 'grid';
    links.style.gap = '4px';
    for (const link of exportData.links) {
      const anchor = ownerDocument.createElement('a');
      anchor.href = link.href;
      anchor.target = '_blank';
      anchor.rel = 'noreferrer';
      anchor.textContent = link.label;
      links.append(anchor);
    }

    const heatmapSection = ownerDocument.createElement('section');
    const heatmapTitle = ownerDocument.createElement('h3');
    heatmapTitle.textContent = t('featureScriptLogExporterRuntimeHeatmapTitle', 'Runtime heatmap');
    heatmapSection.append(heatmapTitle);
    if (exportData.runtimeHeatmap.buckets.length) {
      const { table: heatmapTable, body: heatmapBody } = createDataTable(
        [
          t('featureScriptLogExporterRuntimeHeatmapScriptType', 'Script type'),
          t('featureScriptLogExporterRuntimeHeatmapBucket', 'Runtime bucket'),
          t('featureScriptLogExporterRuntimeHeatmapRows', 'Rows'),
          t('featureScriptLogExporterRuntimeHeatmapAverage', 'Average'),
          t('featureScriptLogExporterRuntimeHeatmapMax', 'Max'),
          t('featureScriptLogExporterRuntimeHeatmapStatuses', 'Statuses'),
        ],
        {
          caption: t('featureScriptLogExporterRuntimeHeatmapCaption', 'Visible script runtime heatmap'),
          document: ownerDocument,
        },
      );
      for (const bucket of exportData.runtimeHeatmap.buckets) {
        const row = ownerDocument.createElement('tr');
        const statuses = Object.entries(bucket.statuses).map(([name, count]) => `${name}: ${count}`).join(', ');
        for (const value of [
          bucket.scriptType,
          bucket.bucket,
          String(bucket.count),
          formatDuration(bucket.averageMs),
          formatDuration(bucket.maxMs),
          statuses,
        ]) {
          const cell = ownerDocument.createElement('td');
          cell.textContent = value;
          row.append(cell);
        }
        heatmapBody.append(row);
      }
      heatmapSection.append(heatmapTable);
    } else {
      const emptyHeatmap = ownerDocument.createElement('p');
      emptyHeatmap.className = 'muted';
      emptyHeatmap.textContent = t(
        'featureScriptLogExporterRuntimeHeatmapEmpty',
        'No visible runtime duration columns detected.',
      );
      heatmapSection.append(emptyHeatmap);
    }

    const resultTable = ownerDocument.createElement('table');
    const tableHead = ownerDocument.createElement('thead');
    const headerRow = ownerDocument.createElement('tr');
    for (const label of ['Table', 'Row', 'Preview', 'Actions']) {
      const header = ownerDocument.createElement('th');
      header.scope = 'col';
      header.textContent = label;
      headerRow.append(header);
    }
    tableHead.append(headerRow);
    const body = ownerDocument.createElement('tbody');
    for (const rowData of exportData.rows.slice(0, SCRIPT_LOG_DISPLAY_ROW_LIMIT)) {
      const row = ownerDocument.createElement('tr');
      const preview = Object.entries(rowData.valuesByColumn)
        .slice(0, 4)
        .map(([key, value]) => `${key}: ${value}`)
        .join(' | ');
      for (const value of [
        rowData.table,
        String(rowData.index + 1),
        rowData.previews.length
          ? rowData.previews.map((item) => `${item.column}: ${item.kind}`).join(' | ')
          : preview,
      ]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      const actions = ownerDocument.createElement('td');
      registerCopyButton(actions, 'Copy row JSON', () => JSON.stringify(rowData, null, 2));
      registerCopyButton(
        actions,
        'Copy preview',
        () => rowData.previews.map((item) => `${item.column} (${item.kind})\n${item.formatted}`).join('\n\n'),
        rowData.previews.length === 0,
      );
      row.append(actions);
      body.append(row);
    }
    resultTable.append(tableHead, body);

    root.replaceChildren(summary, toolbar, status.element, heatmapSection, links, resultTable);
  };

  container.replaceChildren(root);
  renderReport();
  if (!exportData.supportedPage) {
    helpers?.setStatus({ text: exportData.supportReason ?? 'Unsupported page.', tone: 'warning' });
  }

  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    refreshInFlight = false;
    copyInFlight = false;
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-log-exporter', context });
  },
  renderPanel(container, context, helpers) {
    renderScriptLogExporterPanel(container, context, helpers);
  },
};

export default entry;
