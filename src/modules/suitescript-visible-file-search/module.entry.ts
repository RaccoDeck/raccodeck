import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { withoutUrlHash as normalizeTargetUrl } from '../../core/utils/url';
import { normalizeMultilineText } from '../../core/utils/text';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { neutralizeSpreadsheetFormulaValue } from '../../core/netsuite/dom-tables';
import { isNetSuiteHostname, resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { openWorkbench } from '../../core/ui-kit/workbench';

export const SUITESCRIPT_SOURCE_CANDIDATE_LIMIT = 1_000;
export const SUITESCRIPT_SOURCE_LIMIT = 50;
export const SUITESCRIPT_SOURCE_TEXT_LIMIT = 250_000;
export const SUITESCRIPT_TOTAL_TEXT_LIMIT = 1_000_000;
export const SUITESCRIPT_SOURCE_LINE_LIMIT = 10_000;
export const SUITESCRIPT_MATCH_LIMIT = 5_000;
export const SUITESCRIPT_CONTEXT_LIMIT = 1_000;
export const SUITESCRIPT_QUERY_LIMIT = 200;
export const SUITESCRIPT_DISPLAY_LIMIT = 300;
export const SUITESCRIPT_COPY_TIMEOUT_MS = 2_500;

export interface VisibleScriptSource {
  id: string;
  label: string;
  text: string;
  truncated: boolean;
}

export interface SuiteScriptSearchMatch {
  column: number;
  context: string;
  line: number;
  sourceId: string;
  sourceLabel: string;
}

export interface SuiteScriptSearchOptions {
  wholeWord?: boolean;
}

export interface VisibleSuiteScriptSourceCapture {
  candidateSourcesExamined: number;
  candidateSourcesTotal: number;
  sourceCharactersCaptured: number;
  sourcesCaptured: number;
  truncated: boolean;
}

export interface VisibleSuiteScriptSourceCollection {
  capture: VisibleSuiteScriptSourceCapture;
  sources: VisibleScriptSource[];
}

export interface SuiteScriptSearchReport {
  capture: VisibleSuiteScriptSourceCapture & {
    matchesCaptured: number;
    matchesTruncated: boolean;
  };
  matches: SuiteScriptSearchMatch[];
  query: string;
  supportedPage: boolean;
  supportReason?: string;
  url: string;
  wholeWord: boolean;
}

export interface SuiteScriptSearchTargetQualification {
  allowed: boolean;
  reason?: string;
  url: string;
}

export type SuiteScriptExportFormat = 'json' | 'csv' | 'txt';

const SOURCE_SELECTORS = [
  'textarea',
  'pre',
  'code',
  '.cm-content',
  '.CodeMirror-code',
  '.ace_text-layer',
  '[data-field-type="textarea"]',
].join(',');
const OWNED_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
  '[id^="nsp-"]',
].join(', ');
const SENSITIVE_ASSIGNMENT_PATTERN = /((?:password|passwd|pwd|secret|token|credential|authorization|auth[_ -]?code|csrf|signature|private[_ -]?key|certificate|cookie|session)\s*[:=]\s*)(["'`])([^"'`]*)(\2)/gi;

const cleanText = normalizeMultilineText;

function isBlockedVisibleFileSearchDocument(root: ParentNode): boolean {
  const ownerDocument = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(ownerDocument.title.trim()) || ownerDocument.querySelector('input[type="password"]')) return true;
  const text = (ownerDocument.body?.innerText || ownerDocument.body?.textContent || '').slice(0, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(text);
}

export function qualifySuiteScriptVisibleFileSearchTarget(
  expectedUrl: string,
  root: ParentNode = document,
  liveUrl = location.href,
): SuiteScriptSearchTargetQualification {
  const target = resolveSameOriginNetSuiteHttpsUrl(expectedUrl, expectedUrl);
  const safeUrl = target ? sanitizeNetSuiteUrl(target.href) : '';
  if (!target || !/^\/app\//i.test(target.pathname) || !/\.nl$/i.test(target.pathname)) {
    return { allowed: false, reason: 'SuiteScript File Search requires an HTTPS NetSuite application page.', url: safeUrl };
  }
  const liveTarget = resolveSameOriginNetSuiteHttpsUrl(liveUrl, expectedUrl);
  if (!liveTarget || normalizeTargetUrl(liveTarget) !== normalizeTargetUrl(target)) {
    return { allowed: false, reason: 'SuiteScript File Search target changed before the operation started.', url: safeUrl };
  }
  if (isBlockedVisibleFileSearchDocument(root)) {
    return {
      allowed: false,
      reason: 'SuiteScript File Search is unavailable on login, Notice, permission, error, or expired-session pages.',
      url: safeUrl,
    };
  }
  return { allowed: true, url: safeUrl };
}

function sourceLabel(element: HTMLElement, index: number): string {
  const fieldWrapper = element.closest<HTMLElement>('.uir-field-wrapper, [data-nsps-label]');
  return (
    fieldWrapper?.getAttribute('data-nsps-label') ||
    element.getAttribute('aria-label') ||
    element.getAttribute('name') ||
    element.id ||
    `visible-source-${index + 1}`
  ).trim().replace(/\s+/g, ' ').slice(0, 200);
}

function sourceText(element: HTMLElement): string {
  if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') {
    return cleanText((element as HTMLTextAreaElement | HTMLInputElement).value);
  }
  return cleanText(element.textContent);
}

function isVisibleSourceElement(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true' || current.matches(OWNED_SELECTOR)) return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  if (element.tagName === 'INPUT' && (element as HTMLInputElement).type === 'hidden') return false;
  return true;
}

function looksLikeSuiteScript(text: string): boolean {
  return /\bdefine\s*\(|\brequire\s*\(|N\/[A-Za-z]+|nlapi[A-Z]\w+|SuiteScript|@NApiVersion/i.test(text);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findQueryColumns(line: string, query: string, options: SuiteScriptSearchOptions): number[] {
  const normalizedLine = line.toLowerCase();
  const normalizedQuery = query.toLowerCase();
  if (!options.wholeWord) {
    const column = normalizedLine.indexOf(normalizedQuery);
    return column < 0 ? [] : [column];
  }

  const matcher = new RegExp(`(^|[^A-Za-z0-9_$])(${escapeRegExp(query)})(?=$|[^A-Za-z0-9_$])`, 'i');
  const match = matcher.exec(line);
  return match ? [match.index + match[1].length] : [];
}

export function collectVisibleSuiteScriptSourcesWithReport(root: ParentNode = document): VisibleSuiteScriptSourceCollection {
  const sources: VisibleScriptSource[] = [];
  const seen = new Set<string>();
  const candidatesWithSentinel = Array.from(root.querySelectorAll<HTMLElement>(SOURCE_SELECTORS))
    .slice(0, SUITESCRIPT_SOURCE_CANDIDATE_LIMIT + 1);
  const candidates = candidatesWithSentinel.slice(0, SUITESCRIPT_SOURCE_CANDIDATE_LIMIT);
  let sourceCharactersCaptured = 0;
  let truncated = candidatesWithSentinel.length > candidates.length;

  for (const element of candidates) {
    if (sources.length >= SUITESCRIPT_SOURCE_LIMIT || sourceCharactersCaptured >= SUITESCRIPT_TOTAL_TEXT_LIMIT) {
      truncated = true;
      break;
    }
    if (!isVisibleSourceElement(element) || element.parentElement?.closest(SOURCE_SELECTORS)) continue;

    const rawText = sourceText(element);
    const lines = rawText.split('\n');
    const remainingCharacters = SUITESCRIPT_TOTAL_TEXT_LIMIT - sourceCharactersCaptured;
    const text = lines.slice(0, SUITESCRIPT_SOURCE_LINE_LIMIT).join('\n')
      .slice(0, Math.min(SUITESCRIPT_SOURCE_TEXT_LIMIT, remainingCharacters));
    const sourceTruncated = text.length < rawText.length || lines.length > SUITESCRIPT_SOURCE_LINE_LIMIT;
    if (text.length < 20 || !looksLikeSuiteScript(text)) continue;

    const key = text;
    if (seen.has(key)) continue;
    seen.add(key);

    sources.push({
      id: (element.id || element.getAttribute('name') || `visible-source-${sources.length + 1}`).slice(0, 200),
      label: sourceLabel(element, sources.length),
      text,
      truncated: sourceTruncated,
    });
    sourceCharactersCaptured += text.length;
    if (sourceTruncated) truncated = true;
  }

  return {
    capture: {
      candidateSourcesExamined: candidates.length,
      candidateSourcesTotal: candidatesWithSentinel.length,
      sourceCharactersCaptured,
      sourcesCaptured: sources.length,
      truncated,
    },
    sources,
  };
}

export function collectVisibleSuiteScriptSources(root: ParentNode = document): VisibleScriptSource[] {
  return collectVisibleSuiteScriptSourcesWithReport(root).sources;
}

function sanitizeMatchContext(value: string): string {
  return value
    .replace(/https?:\/\/[^\s<>"']+/gi, (candidate) => sanitizeNetSuiteUrl(candidate))
    .replace(SENSITIVE_ASSIGNMENT_PATTERN, '$1$2[redacted]$4');
}

function boundedContext(line: string, column: number): string {
  const start = Math.max(0, column - Math.floor(SUITESCRIPT_CONTEXT_LIMIT / 3));
  const end = Math.min(line.length, start + SUITESCRIPT_CONTEXT_LIMIT);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < line.length ? '…' : '';
  return sanitizeMatchContext(`${prefix}${line.slice(start, end)}${suffix}`.trim());
}

function searchSources(
  sources: readonly VisibleScriptSource[],
  query: string,
  options: SuiteScriptSearchOptions,
): { matches: SuiteScriptSearchMatch[]; truncated: boolean } {
  const normalizedQuery = query.trim().slice(0, SUITESCRIPT_QUERY_LIMIT);
  const matches: SuiteScriptSearchMatch[] = [];

  for (const source of sources) {
    const lines = source.text.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trimEnd();
      const columns = normalizedQuery
        ? findQueryColumns(line, normalizedQuery, options)
        : (/\bdefine\s*\(|\brequire\s*\(|N\/[A-Za-z]+|nlapi[A-Z]\w+/i.test(line) ? [0] : []);
      for (const column of columns) {
        if (matches.length >= SUITESCRIPT_MATCH_LIMIT) return { matches, truncated: true };
        matches.push({
          column: column + 1,
          context: boundedContext(line, column),
          line: index + 1,
          sourceId: source.id,
          sourceLabel: source.label,
        });
      }
    }
  }
  return { matches, truncated: false };
}

export function searchVisibleSuiteScript(
  root: ParentNode = document,
  query = '',
  options: SuiteScriptSearchOptions = {},
): SuiteScriptSearchMatch[] {
  return searchSources(collectVisibleSuiteScriptSources(root), query, options).matches;
}

export function buildSuiteScriptSearchReport(
  root: ParentNode = document,
  query = '',
  options: SuiteScriptSearchOptions = {},
  expectedUrl = location.href,
  liveUrl = location.href,
): SuiteScriptSearchReport {
  const qualification = qualifySuiteScriptVisibleFileSearchTarget(expectedUrl, root, liveUrl);
  if (!qualification.allowed) {
    return {
      capture: {
        candidateSourcesExamined: 0,
        candidateSourcesTotal: 0,
        matchesCaptured: 0,
        matchesTruncated: false,
        sourceCharactersCaptured: 0,
        sourcesCaptured: 0,
        truncated: false,
      },
      matches: [],
      query: query.trim().slice(0, SUITESCRIPT_QUERY_LIMIT),
      supportedPage: false,
      supportReason: qualification.reason,
      url: qualification.url,
      wholeWord: Boolean(options.wholeWord),
    };
  }
  const collection = collectVisibleSuiteScriptSourcesWithReport(root);
  const searched = searchSources(collection.sources, query, options);
  return {
    capture: {
      ...collection.capture,
      matchesCaptured: searched.matches.length,
      matchesTruncated: searched.truncated,
      truncated: collection.capture.truncated || searched.truncated,
    },
    matches: searched.matches,
    query: query.trim().slice(0, SUITESCRIPT_QUERY_LIMIT),
    supportedPage: true,
    url: qualification.url,
    wholeWord: Boolean(options.wholeWord),
  };
}

function csvCell(value: string | number): string {
  const text = neutralizeSpreadsheetFormulaValue(String(value));
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function suiteScriptMatchesToJson(matches: SuiteScriptSearchMatch[]): string {
  return JSON.stringify(matches, null, 2);
}

export function suiteScriptMatchesToCsv(matches: SuiteScriptSearchMatch[]): string {
  const header = ['sourceLabel', 'sourceId', 'line', 'column', 'context'];
  const rows = matches.map((match) => [
    match.sourceLabel,
    match.sourceId,
    match.line,
    match.column,
    match.context,
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
}

export function suiteScriptMatchesToText(matches: SuiteScriptSearchMatch[]): string {
  return matches
    .map((match) => `${match.sourceLabel}:${match.line}:${match.column} ${match.context}`)
    .join('\n');
}

export function exportSuiteScriptMatches(
  matches: SuiteScriptSearchMatch[],
  format: SuiteScriptExportFormat,
): string {
  if (format === 'csv') return suiteScriptMatchesToCsv(matches);
  if (format === 'txt') return suiteScriptMatchesToText(matches);
  return suiteScriptMatchesToJson(matches);
}

function renderSuiteScriptSearchRows(body: HTMLTableSectionElement, matches: SuiteScriptSearchMatch[], ownerDocument: Document): void {
  body.replaceChildren();
  for (const match of matches.slice(0, SUITESCRIPT_DISPLAY_LIMIT)) {
    const row = ownerDocument.createElement('tr');
    for (const value of [match.sourceLabel, String(match.line), String(match.column), match.context]) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
}

async function writeClipboardText(value: string, ownerDocument: Document): Promise<void> {
  const ownerWindow = ownerDocument.defaultView ?? window;
  if (ownerWindow.navigator.clipboard?.writeText) {
    let timeoutId: number | undefined;
    try {
      await Promise.race([
        ownerWindow.navigator.clipboard.writeText(value),
        new Promise<never>((_, reject) => {
          timeoutId = ownerWindow.setTimeout(() => reject(new Error('Clipboard timed out.')), SUITESCRIPT_COPY_TIMEOUT_MS);
        }),
      ]);
      return;
    } catch {
      // Continue with the local selection fallback.
    } finally {
      if (timeoutId !== undefined) ownerWindow.clearTimeout(timeoutId);
    }
  }
  const textarea = ownerDocument.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'absolute';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  ownerDocument.body.append(textarea);
  textarea.select();
  try {
    if (!ownerDocument.execCommand?.('copy')) throw new Error('Clipboard is unavailable.');
  } finally {
    textarea.remove();
    ownerDocument.getSelection()?.removeAllRanges();
  }
}

export function renderSuiteScriptVisibleFileSearchPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const ownerDocument = container.ownerDocument;
  const ownerWindow = ownerDocument.defaultView ?? window;
  const contentDocument = context.uiAdapter?.contentDocument ?? ownerDocument;
  const expectedUrl = getNetSuiteApplicationDocumentUrl(contentDocument) ??
    (context.url || ownerWindow.location.href);
  const currentLiveUrl = (): string =>
    getNetSuiteApplicationDocumentUrl(contentDocument) ?? expectedUrl;
  const abortController = new AbortController();
  let disposed = false;
  let operationInFlight = false;
  let refreshTimeout: number | undefined;
  let qualification = qualifySuiteScriptVisibleFileSearchTarget(expectedUrl, contentDocument, currentLiveUrl());
  let collection = qualification.allowed
    ? collectVisibleSuiteScriptSourcesWithReport(contentDocument)
    : { capture: {
      candidateSourcesExamined: 0,
      candidateSourcesTotal: 0,
      sourceCharactersCaptured: 0,
      sourcesCaptured: 0,
      truncated: false,
    }, sources: [] };
  let searched = searchSources(collection.sources, '', {});

  const root = ownerDocument.createElement('div');
  root.setAttribute('data-nsp-suitescript-visible-file-search', '1');
  root.style.display = 'grid';
  root.style.gap = '10px';
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';

  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const input = ownerDocument.createElement('input');
  input.type = 'search';
  input.maxLength = SUITESCRIPT_QUERY_LIMIT;
  input.placeholder = 'Search N/record, nlapiLoadRecord, function name...';
  const wholeWordLabel = ownerDocument.createElement('label');
  const wholeWord = ownerDocument.createElement('input');
  wholeWord.type = 'checkbox';
  wholeWordLabel.append(wholeWord, ownerDocument.createTextNode(' Whole word'));
  const refresh = ownerDocument.createElement('button');
  refresh.type = 'button';
  refresh.textContent = 'Refresh visible source';
  const copyJson = ownerDocument.createElement('button');
  copyJson.type = 'button';
  copyJson.textContent = 'Copy JSON';
  const copyCsv = ownerDocument.createElement('button');
  copyCsv.type = 'button';
  copyCsv.textContent = 'Copy CSV';
  const copyText = ownerDocument.createElement('button');
  copyText.type = 'button';
  copyText.textContent = 'Copy TXT';
  toolbar.append(input, wholeWordLabel, refresh, copyJson, copyCsv, copyText);
  const status = createStatusRegion({ className: 'muted', document: ownerDocument });

  const table = ownerDocument.createElement('table');
  const head = ownerDocument.createElement('thead');
  const headerRow = ownerDocument.createElement('tr');
  for (const label of ['Source', 'Line', 'Col', 'Context']) {
    const header = ownerDocument.createElement('th');
    header.scope = 'col';
    header.textContent = label;
    headerRow.append(header);
  }
  head.append(headerRow);
  table.append(head);
  const body = ownerDocument.createElement('tbody');
  table.append(body);

  const buttons = [refresh, copyJson, copyCsv, copyText];
  const setBusy = (busy: boolean) => {
    input.disabled = busy || !qualification.allowed;
    wholeWord.disabled = busy || !qualification.allowed;
    for (const button of buttons) {
      button.disabled = busy || !qualification.allowed;
      button.setAttribute('aria-busy', busy ? 'true' : 'false');
    }
  };

  const currentReport = (): SuiteScriptSearchReport => ({
    capture: {
      ...collection.capture,
      matchesCaptured: searched.matches.length,
      matchesTruncated: searched.truncated,
      truncated: collection.capture.truncated || searched.truncated,
    },
    matches: searched.matches,
    query: input.value.trim().slice(0, SUITESCRIPT_QUERY_LIMIT),
    supportedPage: qualification.allowed,
    supportReason: qualification.reason,
    url: qualification.url,
    wholeWord: wholeWord.checked,
  });

  const sourceSnapshotIsCurrent = () => {
    const liveCollection = collectVisibleSuiteScriptSourcesWithReport(contentDocument);
    return liveCollection.sources.length === collection.sources.length && liveCollection.sources.every((source, index) => {
      const captured = collection.sources[index];
      return source.id === captured?.id && source.label === captured.label && source.text === captured.text;
    });
  };

  const update = () => {
    searched = searchSources(collection.sources, input.value, { wholeWord: wholeWord.checked });
    const report = currentReport();
    summary.textContent = qualification.allowed
      ? `${report.capture.sourcesCaptured} visible SuiteScript source block(s), ${report.capture.matchesCaptured} match(es). Search stays local to the current page.${report.capture.truncated ? ' Capture was capped; JSON reports the boundary.' : ''}`
      : qualification.reason ?? 'SuiteScript File Search is unavailable on this page.';
    renderSuiteScriptSearchRows(body, searched.matches, ownerDocument);
  };

  const runCopy = async (button: HTMLButtonElement, label: string, value: () => string) => {
    if (operationInFlight || disposed || abortController.signal.aborted) return;
    qualification = qualifySuiteScriptVisibleFileSearchTarget(expectedUrl, contentDocument, currentLiveUrl());
    if (!qualification.allowed) {
      update();
      setBusy(false);
      status.setText(qualification.reason ?? 'The page target changed; reopen the search.', { busy: false });
      return;
    }
    if (!sourceSnapshotIsCurrent()) {
      status.setText('Visible source changed; refresh the search before copying.', { busy: false });
      return;
    }
    operationInFlight = true;
    setBusy(true);
    const originalLabel = button.textContent ?? label;
    button.textContent = 'Copying...';
    status.setText(`Copying ${label}...`, { busy: true });
    try {
      const text = value();
      await writeClipboardText(text, ownerDocument);
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(`${label} copied (${text.length.toLocaleString()} characters).`, { busy: false });
      }
    } catch (error) {
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        status.setText(error instanceof Error ? error.message : 'Unable to copy search results.', { busy: false });
      }
    } finally {
      operationInFlight = false;
      if (!disposed && !abortController.signal.aborted && root.isConnected) {
        button.textContent = originalLabel;
        setBusy(false);
      }
    }
  };

  input.addEventListener('input', update, { signal: abortController.signal });
  wholeWord.addEventListener('change', update, { signal: abortController.signal });
  copyJson.addEventListener('click', () => void runCopy(copyJson, 'JSON', () => JSON.stringify(currentReport(), null, 2)), { signal: abortController.signal });
  copyCsv.addEventListener('click', () => void runCopy(copyCsv, 'CSV', () => suiteScriptMatchesToCsv(searched.matches)), { signal: abortController.signal });
  copyText.addEventListener('click', () => void runCopy(copyText, 'TXT', () => [
    `Source: ${qualification.url}`,
    `Query: ${input.value.trim().slice(0, SUITESCRIPT_QUERY_LIMIT) || '(SuiteScript signatures)'}`,
    `Sources: ${collection.capture.sourcesCaptured}`,
    `Matches: ${searched.matches.length}`,
    `Capture truncated: ${collection.capture.truncated || searched.truncated ? 'yes' : 'no'}`,
    '',
    suiteScriptMatchesToText(searched.matches),
  ].join('\n')), { signal: abortController.signal });
  refresh.addEventListener('click', () => {
    if (operationInFlight || refreshTimeout !== undefined || disposed || abortController.signal.aborted) return;
    operationInFlight = true;
    setBusy(true);
    refresh.textContent = 'Refreshing...';
    status.setText('Refreshing visible SuiteScript sources...', { busy: true });
    refreshTimeout = ownerWindow.setTimeout(() => {
      refreshTimeout = undefined;
      if (disposed || abortController.signal.aborted) return;
      qualification = qualifySuiteScriptVisibleFileSearchTarget(expectedUrl, contentDocument, currentLiveUrl());
      collection = qualification.allowed
        ? collectVisibleSuiteScriptSourcesWithReport(contentDocument)
        : { capture: {
          candidateSourcesExamined: 0,
          candidateSourcesTotal: 0,
          sourceCharactersCaptured: 0,
          sourcesCaptured: 0,
          truncated: false,
        }, sources: [] };
      operationInFlight = false;
      refresh.textContent = 'Refresh visible source';
      update();
      setBusy(false);
      status.setText(
        qualification.allowed
          ? `Refresh complete: ${collection.sources.length} visible source block(s).`
          : qualification.reason ?? 'Unable to refresh this page.',
        { busy: false },
      );
      helpers?.setStatus({
        text: qualification.allowed ? 'SuiteScript File Search refreshed.' : qualification.reason ?? 'Unsupported page.',
        tone: qualification.allowed ? 'success' : 'warning',
      });
    }, 0);
  }, { signal: abortController.signal });

  root.append(summary, toolbar, status.element, table);
  container.replaceChildren();
  container.append(root);
  update();
  setBusy(false);

  context.scope?.add(() => {
    disposed = true;
    abortController.abort();
    if (refreshTimeout !== undefined) ownerWindow.clearTimeout(refreshTimeout);
    root.remove();
  });
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'suitescript-visible-file-search', context });
  },
  renderPanel(container, context, helpers) {
    renderSuiteScriptVisibleFileSearchPanel(container, context, helpers);
  },
};

export default entry;
