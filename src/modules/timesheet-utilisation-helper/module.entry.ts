import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { createInspectionPanelSession, type InspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { getDocumentForRoot as ownerDocument } from '../../core/dom/document';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { normalizeTextEllipsized } from '../../core/utils/text';
import {
  createRedwoodButton,
  createRedwoodStatus,
  setRedwoodButtonLabel,
} from '../../core/ui-kit/redwood-primitives';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { getLocaleSnapshot, subscribeToLocale, t, translate } from '../../ui/i18n';
import { createTimesheetStopwatch } from './stopwatch';

export { formatDecimalHours, formatElapsedTime } from './stopwatch';

export const TIMESHEET_TABLE_CANDIDATE_LIMIT = 200;
export const TIMESHEET_TABLE_LIMIT = 20;
export const TIMESHEET_ROW_CANDIDATE_LIMIT = 5_000;
export const TIMESHEET_CELL_LIMIT = 50;
export const TIMESHEET_TEXT_LIMIT = 500;
export const TIMESHEET_HOURS_LIMIT = 744;

export interface TimesheetEntryRow {
  billable: boolean;
  billableHours: number;
  date: string;
  hours: number;
  nonBillableHours: number;
  project: string;
  sourceTable: string;
  task: string;
}

export interface TimesheetProjectSummary {
  billableHours: number;
  billablePercent: number;
  nonBillableHours: number;
  project: string;
  totalHours: number;
}

export interface TimesheetUtilisationReport {
  billableHours: number;
  billablePercent: number;
  nonBillableHours: number;
  capture: {
    rowCandidatesCaptured: number;
    rowCandidatesTotal: number;
    rowsCaptured: number;
    tableCandidatesCaptured: number;
    tableCandidatesTotal: number;
    tablesCaptured: number;
    truncated: boolean;
  };
  projects: TimesheetProjectSummary[];
  rows: TimesheetEntryRow[];
  supportedPage: boolean;
  totalHours: number;
  url: string;
}

interface HeaderMap {
  billableIndex?: number;
  dateIndex?: number;
  hoursIndex?: number;
  projectIndex?: number;
  taskIndex?: number;
}

const cleanText = (value: string | null | undefined): string => normalizeTextEllipsized(value, TIMESHEET_TEXT_LIMIT);

function normalizeHeader(value: string): string {
  return cleanText(value).toLowerCase();
}

function tableCaption(table: HTMLTableElement, index: number): string {
  const caption = cleanText(table.caption?.textContent);
  if (caption) return caption;
  const id = table.id || table.getAttribute('data-label') || table.getAttribute('aria-label');
  return id ? cleanText(id) : `table-${index + 1}`;
}

export function parseTimesheetHours(value: string): number | undefined {
  const text = cleanText(value);
  const timeMatch = /^(\d{1,3}):([0-5]\d)$/.exec(text);
  if (timeMatch) {
    const hours = Number(timeMatch[1]) + Number(timeMatch[2]) / 60;
    return hours <= TIMESHEET_HOURS_LIMIT ? hours : undefined;
  }

  const numberMatch = /^(\d{1,3}(?:[.,]\d+)?)\s*(?:hours?|hrs?|h)?$/i.exec(text);
  if (!numberMatch) return undefined;

  const parsed = Number(numberMatch[1].replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= TIMESHEET_HOURS_LIMIT
    ? parsed
    : undefined;
}

function isVisibleTimesheetRow(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function isRaccoDeckUi(element: HTMLElement): boolean {
  return Boolean(element.closest([
    '[id^="nsp-"]',
    '[class^="nsp-"]',
    '[class*=" nsp-"]',
    '[data-nsp-command-center]',
    '[data-nsp-overlay-portal]',
    '[data-nsp-workbench]',
    '[data-nsp-workbench-host]',
  ].join(', ')));
}

export function isSupportedTimesheetUtilisationPage(root: ParentNode, url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !/^\/app\/accounting\/transactions\/(?:timebill|timesheet|timeentry|timesheetentry|timelist)\.nl$/i.test(parsed.pathname)
    ) return false;

    const doc = ownerDocument(root);
    if (/^(?:notice|netsuite login)$/i.test(doc?.title.trim() ?? '')) return false;
    if (doc?.querySelector('input[type="password"]')) return false;
    const pageText = (doc?.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
    return !/page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
  } catch {
    return false;
  }
}

function checkboxState(cell: HTMLTableCellElement): boolean | undefined {
  const checkbox = cell.querySelector<HTMLInputElement>('input[type="checkbox"]');
  if (!checkbox) return undefined;
  return checkbox.checked || checkbox.getAttribute('checked') === 'checked' || checkbox.getAttribute('aria-checked') === 'true';
}

function parseBillable(cellText: string, cell?: HTMLTableCellElement): boolean | undefined {
  const checkbox = cell ? checkboxState(cell) : undefined;
  if (checkbox !== undefined) return checkbox;

  const text = normalizeHeader(cellText);
  if (!text) return undefined;
  if (/\b(non[-\s]?billable|not billable|no|false|n)\b/.test(text)) return false;
  if (/\b(billable|yes|true|y)\b/.test(text)) return true;
  return undefined;
}

function mapHeaders(cells: HTMLTableCellElement[]): HeaderMap {
  const headers = cells.map((cell) => normalizeHeader(cell.textContent ?? ''));
  const find = (...patterns: RegExp[]) =>
    headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));

  const hoursIndex = find(/\bhours?\b/, /\bduration\b/, /\btime\b/);
  const billableIndex = find(/\bbillable\b/, /\bchargeable\b/, /\bnon[-\s]?billable\b/);
  const projectIndex = find(/\bproject\b/, /\bjob\b/, /\bcustomer\b/, /\bclient\b/);
  const dateIndex = find(/\bdate\b/, /\bday\b/);
  const taskIndex = find(/\btask\b/, /\bactivity\b/, /\bservice\b/, /\bitem\b/, /\bdescription\b/);

  return {
    billableIndex: billableIndex >= 0 ? billableIndex : undefined,
    dateIndex: dateIndex >= 0 ? dateIndex : undefined,
    hoursIndex: hoursIndex >= 0 ? hoursIndex : undefined,
    projectIndex: projectIndex >= 0 ? projectIndex : undefined,
    taskIndex: taskIndex >= 0 ? taskIndex : undefined,
  };
}

function isUsableHeader(map: HeaderMap): boolean {
  return map.hoursIndex !== undefined &&
    map.billableIndex !== undefined &&
    (map.dateIndex !== undefined || map.projectIndex !== undefined || map.taskIndex !== undefined);
}

function cellValue(cells: HTMLTableCellElement[], index: number | undefined): string {
  return index === undefined ? '' : cleanText(cells[index]?.textContent);
}

function extractRows(
  table: HTMLTableElement,
  sourceTable: string,
  remainingRows: number,
): { candidates: number; rows: TimesheetEntryRow[] } {
  const allRows = Array.from(table.rows);
  const headerRowIndex = allRows.findIndex((row) => {
    if (!isVisibleTimesheetRow(row) || isRaccoDeckUi(row)) return false;
    const headerCells = (Array.from(row.cells) as HTMLTableCellElement[]).slice(0, TIMESHEET_CELL_LIMIT);
    return isUsableHeader(mapHeaders(headerCells));
  });
  if (headerRowIndex < 0) return { candidates: 0, rows: [] };

  const headerMap = mapHeaders(Array.from(allRows[headerRowIndex].cells) as HTMLTableCellElement[]);
  if (headerMap.hoursIndex === undefined || headerMap.billableIndex === undefined) {
    return { candidates: 0, rows: [] };
  }

  const entries: TimesheetEntryRow[] = [];
  const candidateRows = allRows.slice(headerRowIndex + 1);
  for (const row of candidateRows.slice(0, remainingRows)) {
    if (!isVisibleTimesheetRow(row) || isRaccoDeckUi(row)) continue;
    const cells = (Array.from(row.cells) as HTMLTableCellElement[]).slice(0, TIMESHEET_CELL_LIMIT);
    if (!cells.length || cells.every((cell) => !cleanText(cell.textContent))) continue;

    const hours = parseTimesheetHours(cellValue(cells, headerMap.hoursIndex));
    if (hours === undefined || hours === 0) continue;

    const billableCell = headerMap.billableIndex === undefined ? undefined : cells[headerMap.billableIndex];
    const task = cellValue(cells, headerMap.taskIndex);
    const billable = parseBillable(cellValue(cells, headerMap.billableIndex), billableCell);
    if (billable === undefined) continue;

    entries.push({
      billable,
      billableHours: billable ? hours : 0,
      date: cellValue(cells, headerMap.dateIndex),
      hours,
      nonBillableHours: billable ? 0 : hours,
      project: cellValue(cells, headerMap.projectIndex) || 'Unassigned',
      sourceTable,
      task,
    });
  }

  return { candidates: candidateRows.length, rows: entries };
}

function roundHours(value: number): number {
  return Math.round(value * 100) / 100;
}

function percent(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : 0;
}

function summarizeProjects(rows: TimesheetEntryRow[]): TimesheetProjectSummary[] {
  const projects = new Map<string, TimesheetProjectSummary>();
  for (const row of rows) {
    const current =
      projects.get(row.project) ??
      {
        billableHours: 0,
        billablePercent: 0,
        nonBillableHours: 0,
        project: row.project,
        totalHours: 0,
      };
    current.totalHours += row.hours;
    current.billableHours += row.billableHours;
    current.nonBillableHours += row.nonBillableHours;
    projects.set(row.project, current);
  }

  return Array.from(projects.values())
    .map((project) => ({
      ...project,
      billableHours: roundHours(project.billableHours),
      billablePercent: percent(project.billableHours, project.totalHours),
      nonBillableHours: roundHours(project.nonBillableHours),
      totalHours: roundHours(project.totalHours),
    }))
    .sort((a, b) => b.totalHours - a.totalHours || a.project.localeCompare(b.project));
}

export function buildTimesheetUtilisationReport(
  root: ParentNode = document,
  url = location.href,
): TimesheetUtilisationReport {
  const supportedPage = isSupportedTimesheetUtilisationPage(root, url);
  const allTables = supportedPage
    ? Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    : [];
  const tableCandidates = allTables.slice(0, TIMESHEET_TABLE_CANDIDATE_LIMIT);
  const rows: TimesheetEntryRow[] = [];
  let rowCandidatesTotal = 0;
  let rowCandidatesCaptured = 0;
  let tablesCaptured = 0;
  let tableScanTruncated = false;

  if (supportedPage) {
    for (const [index, table] of tableCandidates.entries()) {
      if (tablesCaptured >= TIMESHEET_TABLE_LIMIT || rowCandidatesCaptured >= TIMESHEET_ROW_CANDIDATE_LIMIT) {
        tableScanTruncated = index < tableCandidates.length;
        break;
      }
      if (
        !isVisibleTimesheetRow(table) ||
        isRaccoDeckUi(table) ||
        table.querySelector('table') ||
        table.parentElement?.closest('table')
      ) continue;
      const result = extractRows(
        table,
        tableCaption(table, index),
        TIMESHEET_ROW_CANDIDATE_LIMIT - rowCandidatesCaptured,
      );
      if (result.candidates === 0) continue;
      tablesCaptured += 1;
      rowCandidatesTotal += result.candidates;
      rowCandidatesCaptured += Math.min(result.candidates, TIMESHEET_ROW_CANDIDATE_LIMIT - rowCandidatesCaptured);
      rows.push(...result.rows);
    }
  }
  const totalHours = rows.reduce((sum, row) => sum + row.hours, 0);
  const billableHours = rows.reduce((sum, row) => sum + row.billableHours, 0);
  const nonBillableHours = rows.reduce((sum, row) => sum + row.nonBillableHours, 0);

  return {
    billableHours: roundHours(billableHours),
    billablePercent: percent(billableHours, totalHours),
    capture: {
      rowCandidatesCaptured,
      rowCandidatesTotal,
      rowsCaptured: rows.length,
      tableCandidatesCaptured: tableCandidates.length,
      tableCandidatesTotal: allTables.length,
      tablesCaptured,
      truncated: allTables.length > tableCandidates.length ||
        tableScanTruncated ||
        rowCandidatesTotal > rowCandidatesCaptured,
    },
    nonBillableHours: roundHours(nonBillableHours),
    projects: summarizeProjects(rows),
    rows,
    supportedPage,
    totalHours: roundHours(totalHours),
    url: sanitizeNetSuiteUrl(url),
  };
}

function escapeTimesheetMarkdownCell(value: string | number): string {
  return String(value).replace(/\|/g, '\\|');
}

export function serializeTimesheetUtilisationMarkdown(report: TimesheetUtilisationReport): string {
  const projectRows = report.projects.map(
    (project) =>
      `| ${escapeTimesheetMarkdownCell(project.project)} | ${project.totalHours} | ${project.billableHours} | ${project.nonBillableHours} | ${project.billablePercent}% |`,
  );
  const detailRows = report.rows.map(
    (row) =>
      `| ${escapeTimesheetMarkdownCell(row.date)} | ${escapeTimesheetMarkdownCell(row.project)} | ${escapeTimesheetMarkdownCell(row.task)} | ${row.hours} | ${row.billable ? 'Yes' : 'No'} | ${escapeTimesheetMarkdownCell(row.sourceTable)} |`,
  );

  return [
    '# Timesheet utilisation',
    '',
    `Source: ${report.url}`,
    `Supported page: ${report.supportedPage ? 'Yes' : 'No'}`,
    `Visible rows: ${report.rows.length}`,
    `Capture complete: ${report.capture.truncated ? 'No' : 'Yes'}`,
    `Candidate rows: ${report.capture.rowCandidatesCaptured}/${report.capture.rowCandidatesTotal}`,
    `Tables captured: ${report.capture.tablesCaptured}`,
    `Total hours: ${report.totalHours}`,
    `Billable hours: ${report.billableHours}`,
    `Non-billable hours: ${report.nonBillableHours}`,
    `Billable utilisation: ${report.billablePercent}%`,
    '',
    '## By project',
    '',
    '| Project | Total hours | Billable hours | Non-billable hours | Billable % |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...projectRows,
    '',
    '## Visible rows',
    '',
    '| Date | Project | Task | Hours | Billable | Table |',
    '| --- | --- | --- | ---: | --- | --- |',
    ...detailRows,
  ].join('\n');
}

export function writeTimesheetClipboardText(value: string, doc: Document = document): Promise<void> {
  return copyTextToClipboard(value, doc, { timeoutMs: 5000 });
}

const activeSessions = new Set<InspectionPanelSession>();
/** Compatibility cleanup export. Timers themselves belong to individual panel scopes. */
export function clearStopwatchInterval(): void {
  for (const session of [...activeSessions]) session.dispose();
}

export function renderTimesheetUtilisationPanel(
  container: HTMLElement,
  url = location.href,
  rootNode: ParentNode = document,
  context: FeatureContext = { url },
): void {
  const report = buildTimesheetUtilisationReport(rootNode, url);
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'nsp-rds-scope nsp-inspection-panel nsp-timesheet-panel';
  const style = doc.createElement('style');
  style.textContent = `${inspectionPanelCss}
    .nsp-timesheet-panel .nsp-timesheet-toolbar { display:flex; flex-wrap:wrap; align-items:center; gap:var(--nsp-rds-space-sm); }
    .nsp-timesheet-panel .nsp-timesheet-muted { margin:0; color:var(--nsp-rds-text-secondary); font:var(--nsp-rds-type-caption); }
    .nsp-timesheet-panel .nsp-timesheet-metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(120px,1fr)); gap:var(--nsp-rds-space-sm); }
    .nsp-timesheet-panel .nsp-timesheet-metric, .nsp-timesheet-panel .nsp-stopwatch-card { border:1px solid var(--nsp-rds-border-divider); border-radius:var(--nsp-rds-radius-md); padding:var(--nsp-rds-space-md); display:grid; gap:var(--nsp-rds-space-sm); }
    .nsp-timesheet-panel .nsp-stopwatch-card h3 { margin:0; font:var(--nsp-rds-type-subsection-title); }
    .nsp-timesheet-panel .nsp-stopwatch-display { font:700 24px/1.5 Consolas,monospace; }
    .nsp-timesheet-panel .nsp-timesheet-table-wrap { overflow:auto; }
    .nsp-timesheet-panel .nsp-timesheet-table { width:100%; border-collapse:collapse; }
    .nsp-timesheet-panel .nsp-timesheet-table th, .nsp-timesheet-panel .nsp-timesheet-table td { text-align:start; padding:var(--nsp-rds-space-sm); border-bottom:1px solid var(--nsp-rds-border-divider); }
  `;
  const summary = doc.createElement('p');
  summary.className = 'nsp-timesheet-muted';
  const metrics = doc.createElement('div');
  metrics.className = 'nsp-timesheet-metrics';
  const metricLabels = [
    ['timesheetTotalHours', 'Total hours'], ['timesheetBillableHours', 'Billable hours'],
    ['timesheetNonBillableHours', 'Non-billable hours'], ['timesheetBillablePercent', 'Billable %'],
  ] as const;
  const labels = metricLabels.map(() => doc.createElement('div'));
  [report.totalHours, report.billableHours, report.nonBillableHours, `${report.billablePercent}%`].forEach((value, i) => {
    const metric = doc.createElement('div');
    metric.className = 'nsp-timesheet-metric';
    labels[i]!.className = 'nsp-timesheet-muted';
    const content = doc.createElement('strong');
    content.textContent = String(value);
    metric.append(labels[i]!, content); metrics.append(metric);
  });
  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'timesheet-copy-status';
  const toolbar = doc.createElement('div');
  toolbar.className = 'nsp-timesheet-toolbar';
  const json = createRedwoodButton(doc, { icon: 'copy', label: '', disabled: report.rows.length === 0 });
  const markdown = createRedwoodButton(doc, { icon: 'copy', label: '', disabled: report.rows.length === 0 });
  toolbar.append(json, markdown);
  const capture = doc.createElement('p');
  capture.className = 'nsp-timesheet-muted';
  const table = doc.createElement('table');
  table.className = 'nsp-timesheet-table';
  const caption = table.createCaption();
  const header = table.createTHead().insertRow();
  const headerKeys = [
    ['timesheetProject', 'Project'], ['timesheetTotalHours', 'Total hours'],
    ['timesheetBillableHours', 'Billable hours'], ['timesheetNonBillableHours', 'Non-billable hours'],
    ['timesheetBillablePercent', 'Billable %'],
  ] as const;
  const headers = headerKeys.map(() => {
    const th = doc.createElement('th'); th.scope = 'col'; header.append(th); return th;
  });
  const body = table.createTBody();
  for (const project of report.projects) {
    const row = body.insertRow();
    for (const value of [project.project, project.totalHours, project.billableHours, project.nonBillableHours, `${project.billablePercent}%`]) {
      row.insertCell().textContent = String(value);
    }
  }
  const tableWrap = doc.createElement('div');
  tableWrap.className = 'nsp-timesheet-table-wrap'; tableWrap.append(table);
  root.append(style, summary, metrics, toolbar, status.element, capture, tableWrap);
  container.replaceChildren(root);
  let stale = false;
  let copying = false;
  let copyState: 'idle' | 'copying' | 'copied' | 'error' = 'idle';
  const session = createInspectionPanelSession(root, context, 'timesheet-utilisation-helper', () => {
    stale = true; copying = false; localize();
  });
  const { scope } = session;
  activeSessions.add(session);
  scope.add(() => { activeSessions.delete(session); });
  const stopwatch = createTimesheetStopwatch(doc, scope, session.signal, () => session.isCurrent());
  metrics.after(stopwatch);

  function localize(): void {
    root.lang = getLocaleSnapshot().language;
    const summaryKey = !report.supportedPage ? 'timesheetUnsupported' : report.rows.length ? 'timesheetSummary' : 'timesheetNoRows';
    const summaryFallback = !report.supportedPage
      ? 'This helper is available only on authenticated NetSuite time-entry and timesheet pages.'
      : report.rows.length
        ? '{rows} visible time row(s) with hours and billable state detected. Visible DOM only; no time entry is edited.'
        : 'No recognized visible rows with hours and billable state were found. This is not proof of an empty timesheet.';
    summary.textContent = translate(summaryKey, { fallback: summaryFallback, params: { rows: report.rows.length } });
    metricLabels.forEach(([key, fallback], i) => { labels[i]!.textContent = t(key, fallback); });
    headerKeys.forEach(([key, fallback], i) => { headers[i]!.textContent = t(key, fallback); });
    caption.textContent = t('timesheetProjectSummary', 'Visible hours by project');
    capture.textContent = translate('timesheetCapture', {
      fallback: '{rows} valid row(s) captured from {captured}/{total} scanned candidate row(s) across {tables} table(s).',
      params: { rows: report.rows.length, captured: report.capture.rowCandidatesCaptured, total: report.capture.rowCandidatesTotal, tables: report.capture.tablesCaptured },
    });
    if (report.capture.truncated) capture.textContent += ' ' + t('timesheetCapturePartial', 'Capture limits were reached; exports are incomplete.');
    setRedwoodButtonLabel(json, t('timesheetCopyJson', 'Copy JSON'));
    setRedwoodButtonLabel(markdown, t('timesheetCopyMarkdown', 'Copy Markdown'));
    for (const button of [json, markdown]) {
      button.disabled = stale || copying || report.rows.length === 0;
      button.setAttribute('aria-busy', String(copying));
    }
    const states = {
      idle: ['timesheetCopyReady', 'Copy a local snapshot of the visible report.'],
      copying: ['timesheetCopying', 'Copying…'],
      copied: ['timesheetCopied', 'Copied.'],
      error: ['timesheetCopyFailed', 'Copy failed. Check clipboard access and retry.'],
    } as const;
    const [copyKey, copyFallback] = states[copyState];
    status.setText(stale ? t('timesheetStale', 'The page changed. Reopen this tool before copying or timing another task.') : t(copyKey, copyFallback), { busy: copying });
    status.setTone(stale ? 'warning' : copyState === 'error' ? 'danger' : copyState === 'copied' ? 'success' : 'neutral');
  }
  const copyReport = async (format: 'json' | 'markdown'): Promise<void> => {
    if (copying || report.rows.length === 0 || !session.isCurrent()) return;
    copying = true; copyState = 'copying'; localize();
    try {
      await copyTextToClipboard(format === 'json' ? JSON.stringify(report, null, 2) : serializeTimesheetUtilisationMarkdown(report), doc, { signal: session.signal, timeoutMs: 5000 });
      if (!session.isCurrent()) return;
      copyState = 'copied';
    } catch {
      if (!session.isCurrent()) return;
      copyState = 'error';
    } finally {
      if (session.isCurrent()) { copying = false; localize(); }
    }
  };
  scope.listen(json, 'click', () => { void copyReport('json'); });
  scope.listen(markdown, 'click', () => { void copyReport('markdown'); });
  scope.add(subscribeToLocale(localize));
  localize();
}

const entry: FeatureEntry = {
  onAction(context) { openWorkbench({ initialFeatureId: 'timesheet-utilisation-helper', context }); },
  onDisable: clearStopwatchInterval,
  renderPanel(container, context) {
    const target = resolveFeatureContentTarget(context, container.ownerDocument,
      (pathname) => /^\/app\/accounting\/transactions\/(?:timebill|timesheet|timeentry|timesheetentry|timelist)\.nl$/i.test(pathname));
    renderTimesheetUtilisationPanel(container, target.expectedUrl, target.contentDocument, context);
  },
};
export default entry;
