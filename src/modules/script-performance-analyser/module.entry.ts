import {
  claimOverlay,
  OVERLAY_LANE,
  OVERLAY_LAYER,
  type OverlayLease,
} from '../../core/ui-kit/overlay-layer-manager';
import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { ensureDocumentStyle } from '../../core/dom/styles';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname, isNetSuitePageUrl } from '../../core/netsuite/hosts';

export { isNetSuitePageUrl as isNetSuitePage } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { createRedwoodButton, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { t } from '../../ui/i18n';

export interface LongTaskRecord {
  containerSrc?: string;
  containerType?: string;
  duration: number;
  name: string;
  startTime: number;
}

export interface PerformanceMetric {
  detail: string;
  durationMs: number | null;
  name: string;
  rating: 'critical' | 'good' | 'warning' | 'unknown';
}

export interface PerformanceReport {
  clientScriptCount: number;
  clientTimeMs: number | null;
  generatedAt: string;
  longTasks?: LongTaskRecord[];
  maxLongTaskDurationMs?: number;
  metrics: PerformanceMetric[];
  networkTimeMs: number | null;
  recommendations: string[];
  serverTimeMs: number | null;
  sublistCount: number;
  totalBlockingTimeMs?: number;
  totalLoadTimeMs: number | null;
  timingSource?: 'navigation' | 'legacy-navigation' | 'unavailable';
  url: string;
}

export interface PerformanceSettings {
  showBadgeInHeader?: boolean;
  slowPageThresholdMs?: number;
  [key: string]: unknown;
}

const BADGE_ID = 'nsp-perf-analyser-badge';
const MODAL_ID = 'nsp-perf-analyser-modal';
const STYLE_ID = 'nsp-perf-analyser-style';
const activeOverlays = new WeakMap<Document, OverlayLease>();
let activeContentDocument: Document = document;

const recordedLongTasks: LongTaskRecord[] = [];
let activeLongTaskObserver: PerformanceObserver | null = null;

export function recordLongTask(entry: {
  attribution?: Array<{ containerSrc?: string; containerType?: string }>;
  duration: number;
  name?: string;
  startTime: number;
}): void {
  const attribution = entry.attribution?.[0];
  const containerSrc = attribution?.containerSrc || '';
  if (
    containerSrc.includes('nsp-') ||
    containerSrc.includes('raccodeck') ||
    containerSrc.includes('chrome-extension:') ||
    containerSrc.includes('moz-extension:')
  ) {
    return;
  }

  recordedLongTasks.push({
    containerSrc: containerSrc || undefined,
    containerType: attribution?.containerType || undefined,
    duration: Math.round(entry.duration),
    name: entry.name || 'longtask',
    startTime: Math.round(entry.startTime),
  });
}

export function clearRecordedLongTasks(): void {
  recordedLongTasks.length = 0;
}

export function getRecordedLongTasks(): readonly LongTaskRecord[] {
  return [...recordedLongTasks];
}

export function startLongTaskObserver(win: Window = window): () => void {
  const winAny = win as unknown as { PerformanceObserver?: new (callback: (list: { getEntries: () => PerformanceEntry[] }) => void) => PerformanceObserver };
  if (typeof winAny.PerformanceObserver !== 'function') return () => {};
  try {
    const observer = new winAny.PerformanceObserver((list: { getEntries: () => PerformanceEntry[] }) => {
      for (const entry of list.getEntries()) {
        recordLongTask(entry as any);
      }
    });
    observer.observe({ type: 'longtask', buffered: true });
    activeLongTaskObserver = observer;
    return () => {
      try {
        observer.disconnect();
      } catch {}
      if (activeLongTaskObserver === observer) {
        activeLongTaskObserver = null;
      }
    };
  } catch {
    return () => {};
  }
}

function getNetSuiteDocumentUrl(doc: Document): string | undefined {
  try {
    const parsed = new URL(doc.location?.href);
    return parsed.protocol === 'https:' && isNetSuiteHostname(parsed.hostname) ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

export function collectPerformanceReport(
  root: ParentNode = document,
  currentUrl = location.href,
  settings: PerformanceSettings = {},
): PerformanceReport {
  const doc = getDocument(root);
  const win = doc.defaultView ?? window;

  let totalLoad: number | null = null;
  let serverTime: number | null = null;
  let networkTime: number | null = null;
  let clientTime: number | null = null;
  let timingSource: PerformanceReport['timingSource'] = 'unavailable';
  const duration = (start: number, end: number): number | null =>
    Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > 0 && end >= start
      ? Math.round(end - start) : null;

  try {
    const nav = win.performance?.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined;
    if (nav) {
      timingSource = 'navigation';
      serverTime = duration(nav.requestStart, nav.responseStart);
      networkTime = duration(nav.responseStart, nav.responseEnd);
      clientTime = duration(nav.responseEnd, nav.loadEventEnd);
      totalLoad = duration(nav.startTime, nav.loadEventEnd);
    } else if (win.performance?.timing) {
      const t = win.performance.timing;
      timingSource = 'legacy-navigation';
      serverTime = duration(t.requestStart, t.responseStart);
      networkTime = duration(t.responseStart, t.responseEnd);
      clientTime = duration(t.responseEnd, t.loadEventEnd);
      totalLoad = duration(t.navigationStart, t.loadEventEnd);
    }
  } catch {
    // Unavailable timing is not zero and never receives a fabricated estimate.
  }

  const scripts = Array.from(
    doc.querySelectorAll(
      'script[src*="customscript"], script[src*="suitescript"], script[src*="nlapi"], script[data-src*="customscript"], script[data-src*="suitescript"]',
    ),
  );
  const clientScriptCount = scripts.filter((script) => !script.closest('[data-nsp-injected], [data-nsp-overlay-owner]')).length;
  const sublists = Array.from(doc.querySelectorAll('table.uir-list-table, table.listtable, div.uir-machine-table-container'));
  const sublistCount = sublists.filter((node) => !node.closest('[data-nsp-injected], [data-nsp-overlay-owner]')
    && !sublists.some((parent) => parent !== node && parent.contains(node))).length;

  const threshold = settings.slowPageThresholdMs ?? 3000;
  const metrics: PerformanceMetric[] = [
    {
      detail: 'Browser request-to-first-byte interval; includes transport and server wait, not isolated server CPU time.',
      durationMs: serverTime,
      name: 'Request wait (TTFB)',
      rating: serverTime === null ? 'unknown' : serverTime > 1500 ? 'warning' : 'good',
    },
    {
      detail: 'Browser first-byte-to-last-byte interval for the navigation response, not network latency.',
      durationMs: networkTime,
      name: 'Response transfer',
      rating: networkTime === null ? 'unknown' : networkTime > 500 ? 'warning' : 'good',
    },
    {
      detail: 'Browser response-end-to-load interval; overlaps loading and execution and does not profile individual scripts.',
      durationMs: clientTime,
      name: 'Post-response load',
      rating: clientTime === null ? 'unknown' : clientTime > 2000 ? 'warning' : 'good',
    },
    {
      detail: 'Total elapsed time from request start to full window load.',
      durationMs: totalLoad,
      name: 'Total Page Load Time',
      rating: totalLoad === null ? 'unknown' : totalLoad > threshold ? 'critical' : totalLoad > threshold * 0.7 ? 'warning' : 'good',
    },
  ];

  const longTasks = [...recordedLongTasks];
  const longTaskCount = longTasks.length;
  const totalBlockingTimeMs = longTasks.reduce((sum, t) => sum + Math.max(0, t.duration - 50), 0);
  const maxLongTaskDurationMs = longTasks.length > 0 ? Math.max(...longTasks.map((t) => t.duration)) : 0;

  if (longTaskCount > 0) {
    metrics.push({
      detail: `Detected ${longTaskCount} long tasks (>50ms) freezing the main UI thread. Longest task: ${maxLongTaskDurationMs}ms.`,
      durationMs: totalBlockingTimeMs,
      name: 'UI Blocking (Long Tasks)',
      rating: totalBlockingTimeMs > 300 || longTaskCount > 3 ? 'critical' : 'warning',
    });
  }

  const recommendations: string[] = [];
  if (totalLoad !== null && totalLoad > threshold) {
    recommendations.push(`Page load time (${totalLoad}ms) exceeds the ${threshold}ms threshold. Consider auditing active client scripts.`);
  }
  if (clientScriptCount > 4) {
    recommendations.push(`Detected ${clientScriptCount} candidate client scripts. Review their measured impact before changing deployment or bundling.`);
  }
  if (sublistCount > 6) {
    recommendations.push(`Detected ${sublistCount} sublists. Enabling pagination or collapsing default sublist views can improve DOM render speed.`);
  }
  if (longTaskCount > 0) {
    recommendations.push(
      `Detected ${longTaskCount} long tasks (${totalBlockingTimeMs}ms total blocking time) that freeze the UI. Audit active Client Scripts and expensive DOM operations.`,
    );
  }
  if (recommendations.length === 0) {
    recommendations.push(totalLoad === null
      ? 'Navigation timing is unavailable or incomplete; no performance conclusion can be made.'
      : 'No configured threshold was exceeded. This does not establish script or server health.');
  }

  return {
    clientScriptCount,
    clientTimeMs: clientTime,
    generatedAt: new Date().toISOString(),
    longTasks,
    maxLongTaskDurationMs,
    metrics,
    networkTimeMs: networkTime,
    recommendations,
    serverTimeMs: serverTime,
    sublistCount,
    totalBlockingTimeMs,
    totalLoadTimeMs: totalLoad,
    timingSource,
    url: sanitizeNetSuiteUrl(currentUrl),
  };
}

export function serializePerformanceMarkdown(report: PerformanceReport): string {
  const lines = [
    '# NetSuite Page & Script Performance Report',
    '',
    `- Target URL: ${report.url}`,
    `- Generated: ${report.generatedAt}`,
    `- Total Load Time: ${report.totalLoadTimeMs === null ? 'Unavailable' : `${report.totalLoadTimeMs} ms`}`,
    `- Request wait (TTFB): ${report.serverTimeMs ?? 'Unavailable'} ms | Response transfer: ${report.networkTimeMs ?? 'Unavailable'} ms | Post-response load: ${report.clientTimeMs ?? 'Unavailable'} ms`,
    '- Browser navigation measurements only; not NetSuite APM, server CPU or individual script profiling.',
    `- Detected Client Scripts: ${report.clientScriptCount} | Sublists: ${report.sublistCount}`,
    `- Long Tasks (UI Blocking): ${report.longTasks?.length ?? 0} detected (${report.totalBlockingTimeMs ?? 0} ms blocking)`,
    '',
    '| Metric | Duration (ms) | Rating | Details |',
    '| :--- | ---: | :--- | :--- |',
  ];

  for (const m of report.metrics) {
    lines.push(`| ${m.name} | ${m.durationMs ?? 'Unavailable'} | ${m.rating.toUpperCase()} | ${m.detail} |`);
  }

  if (report.longTasks && report.longTasks.length > 0) {
    lines.push(
      '',
      `## Long Tasks (UI Blocking) — ${report.longTasks.length} detected`,
      '',
      '| Start Time (ms) | Duration (ms) | Script / Container |',
      '| ---: | ---: | :--- |',
      ...report.longTasks.map(
        (t) => `| ${t.startTime} | ${t.duration} | ${t.containerSrc || t.containerType || 'Client Script / DOM'} |`,
      ),
    );
  }

  lines.push('', '## Recommendations:');
  for (const r of report.recommendations) {
    lines.push(`- ${r}`);
  }

  return lines.join('\n');
}

function ensureScriptPerformanceAnalyserStyles(doc: Document): void {
  ensureDocumentStyle(doc, STYLE_ID, `
    /* ========================================================================== */
    /* 1. Base / Common Styles (Structural)                                       */
    /* ========================================================================== */
    #${BADGE_ID} {
      align-items: center;
      background: #fbfbf9;
      border: 1px solid #d8d4cf;
      border-radius: 3px;
      box-shadow: none;
      box-sizing: border-box;
      cursor: pointer;
      display: inline-flex;
      font: 600 11px/1.2 "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      gap: 4px;
      margin-left: 8px;
      padding: 2px 7px;
      vertical-align: middle;
      transition: background 0.15s ease, border-color 0.15s ease;
    }
    #${BADGE_ID}:hover {
      background: #f2efe9;
      border-color: #b3aba2;
    }
    #${BADGE_ID}:focus-visible {
      outline: 2px solid #00688c;
      outline-offset: 1px;
    }
    #${BADGE_ID} .nsp-perf-badge-icon {
      display: inline-block;
      flex: 0 0 12px;
      height: 12px;
      width: 12px;
      vertical-align: middle;
    }
    #${BADGE_ID}.nsp-perf-good {
      background: #f2f8f4;
      border-color: #c8e1cf;
      color: #1b5e20;
    }
    #${BADGE_ID}.nsp-perf-good .nsp-perf-badge-icon {
      color: #1b5e20;
    }
    #${BADGE_ID}.nsp-perf-warning {
      background: #fffbf0;
      border-color: #fae19c;
      color: #7a4d00;
    }
    #${BADGE_ID}.nsp-perf-warning .nsp-perf-badge-icon {
      color: #7a4d00;
    }
    #${BADGE_ID}.nsp-perf-critical {
      background: #fdf3f2;
      border-color: #f5c6c2;
      color: #92231c;
    }
    #${BADGE_ID}.nsp-perf-critical .nsp-perf-badge-icon {
      color: #92231c;
    }

    #${MODAL_ID} {
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      box-shadow: 0 20px 45px rgba(15, 23, 42, 0.25);
      color: #1e293b;
      display: flex;
      flex-direction: column;
      font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-height: min(720px, 86vh);
      min-width: min(840px, calc(100vw - 40px));
      padding: 16px;
      position: relative;
    }
    #${MODAL_ID} * { box-sizing: border-box; }
    #${MODAL_ID} .nsp-perf-header {
      align-items: center;
      border-bottom: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      margin-bottom: 12px;
      padding-bottom: 8px;
    }
    #${MODAL_ID} .nsp-perf-title { font-size: 16px; font-weight: 700; }
    #${MODAL_ID} .nsp-perf-cards {
      display: grid;
      gap: 10px;
      grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
      margin-bottom: 16px;
    }
    #${MODAL_ID} .nsp-perf-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 10px;
    }
    #${MODAL_ID} .nsp-perf-card-val {
      font-size: 20px;
      font-weight: 700;
      margin-top: 4px;
    }
    #${MODAL_ID} table {
      border-collapse: collapse;
      margin-bottom: 14px;
      width: 100%;
    }
    #${MODAL_ID} th, #${MODAL_ID} td {
      border-bottom: 1px solid #f1f5f9;
      padding: 6px 10px;
      text-align: left;
    }
    #${MODAL_ID} th { background: #f8fafc; font-weight: 600; }
    #${MODAL_ID} .nsp-perf-recs {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-radius: 6px;
      padding: 10px 14px;
    }

    /* ========================================================================== */
    /* 2. Classic NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.uir-classic #${BADGE_ID} {
      border-radius: 2px;
      font-family: "Open Sans", "Helvetica Neue", Helvetica, Arial, sans-serif;
      font-size: 11px;
    }
    body.uir-classic #${MODAL_ID} {
      border-color: #cbd5e1;
      font-family: Arial, Helvetica, sans-serif;
    }

    /* ========================================================================== */
    /* 3. Redwood NetSuite Theme Overrides                                        */
    /* ========================================================================== */
    body.ns-redwood #${BADGE_ID},
    [data-theme="redwood"] #${BADGE_ID},
    body.ns-next #${BADGE_ID},
    [data-theme="next"] #${BADGE_ID} {
      border-radius: 3px;
      font-family: "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 11px;
      padding: 3px 7px;
    }
    body.ns-redwood #${BADGE_ID}:hover,
    [data-theme="redwood"] #${BADGE_ID}:hover {
      background: #f3f4f6;
    }
    body.ns-redwood #${MODAL_ID},
    [data-theme="redwood"] #${MODAL_ID} {
      border-radius: 10px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
      font-family: "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }

    /* ========================================================================== */
    /* 4. NetSuite Next / SuiteExperience Overrides                              */
    /* ========================================================================== */
    body.ns-next #${MODAL_ID},
    [data-theme="next"] #${MODAL_ID} {
      border-radius: 6px;
      font-family: "Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
  `);
}

export function closePerformanceModal(doc: Document = document): void {
  activeOverlays.get(doc)?.release();
  activeOverlays.delete(doc);
  doc.getElementById(MODAL_ID)?.remove();
}

export function renderPerformanceModal(
  doc: Document = document,
  report: PerformanceReport,
  settings: PerformanceSettings = {},
): HTMLElement {
  closePerformanceModal(doc);
  ensureScriptPerformanceAnalyserStyles(doc);

  const overlay = claimOverlay({
    document: doc,
    owner: 'script-performance-analyser',
    slot: 'modal',
    layer: OVERLAY_LAYER.modal,
    lane: OVERLAY_LANE.free,
  });
  activeOverlays.set(doc, overlay);
  overlay.host.style.inset = '40px auto auto 50%';
  overlay.host.style.transform = 'translateX(-50%)';

  const modal = doc.createElement('section');
  modal.id = MODAL_ID;
  modal.setAttribute('aria-label', 'Performance Profiler Modal');

  const header = doc.createElement('div');
  header.className = 'nsp-perf-header';
  const title = doc.createElement('div');
  title.className = 'nsp-perf-title';
  title.textContent = report.totalLoadTimeMs === null ? t('performanceTimingUnavailable', 'Navigation timing is unavailable or incomplete.') : `Performance Analysis (${report.totalLoadTimeMs} ms)`;

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => closePerformanceModal(doc));
  header.append(title, closeBtn);

  const cards = doc.createElement('div');
  cards.className = 'nsp-perf-cards';
  for (const [label, value] of [
    ['Total Load', report.totalLoadTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.totalLoadTimeMs} ms`],
    [t('performanceRequestWait', 'Request wait'), report.serverTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.serverTimeMs} ms`],
    [t('performanceResponseTransfer', 'Response transfer'), report.networkTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.networkTimeMs} ms`],
    [t('performancePostResponseLoad', 'Post-response load'), report.clientTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.clientTimeMs} ms`],
    ['Client Scripts', String(report.clientScriptCount)],
    ['Long Tasks (>50ms)', `${report.longTasks?.length ?? 0} (${report.totalBlockingTimeMs ?? 0} ms)`],
  ]) {
    const card = doc.createElement('div');
    card.className = 'nsp-perf-card';
    const cardLabel = doc.createElement('div');
    cardLabel.textContent = label;
    const cardValue = doc.createElement('div');
    cardValue.className = 'nsp-perf-card-val';
    cardValue.textContent = value;
    card.append(cardLabel, cardValue);
    cards.append(card);
  }

  const apmBar = createApmBreakdownBar(doc, report);

  const table = doc.createElement('table');
  const tableHead = doc.createElement('thead');
  const headerRow = doc.createElement('tr');
  for (const label of ['Metric', 'Duration', 'Rating', 'Description']) {
    const headerCell = doc.createElement('th');
    headerCell.textContent = label;
    headerRow.append(headerCell);
  }
  tableHead.append(headerRow);
  const tableBody = doc.createElement('tbody');
  for (const metric of report.metrics) {
    const row = doc.createElement('tr');
    const nameCell = doc.createElement('td');
    const name = doc.createElement('strong');
    name.textContent = metric.name;
    nameCell.append(name);
    const durationCell = doc.createElement('td');
    durationCell.textContent = metric.durationMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${metric.durationMs} ms`;
    const ratingCell = doc.createElement('td');
    const rating = doc.createElement('span');
    rating.className = `nsp-badge nsp-perf-${metric.rating}`;
    rating.textContent = metric.rating.toUpperCase();
    ratingCell.append(rating);
    const detailCell = doc.createElement('td');
    detailCell.textContent = metric.detail;
    row.append(nameCell, durationCell, ratingCell, detailCell);
    tableBody.append(row);
  }
  table.append(tableHead, tableBody);

  const recs = doc.createElement('div');
  recs.className = 'nsp-perf-recs';
  const recsTitle = doc.createElement('strong');
  recsTitle.textContent = 'Actionable Recommendations:';
  const recsList = doc.createElement('ul');
  for (const recommendation of report.recommendations) {
    const item = doc.createElement('li');
    item.textContent = recommendation;
    recsList.append(item);
  }
  recs.append(recsTitle, recsList);

  modal.append(header, cards, apmBar, table, recs);

  if (report.longTasks && report.longTasks.length > 0) {
    const ltSection = doc.createElement('div');
    ltSection.className = 'nsp-perf-longtasks';
    ltSection.style.cssText = 'margin-top:12px;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:10px 14px;';
    const ltTitle = doc.createElement('strong');
    ltTitle.style.color = '#991b1b';
    ltTitle.textContent = `Long Tasks (UI Blocking) — ${report.longTasks.length} detected (${report.totalBlockingTimeMs ?? 0} ms blocking):`;
    const ltTable = doc.createElement('table');
    ltTable.style.cssText = 'margin-top:8px;width:100%;font-size:12px;';
    const ltHead = doc.createElement('thead');
    const ltHeadRow = doc.createElement('tr');
    for (const h of ['Start Time', 'Duration', 'Source / Container']) {
      const th = doc.createElement('th');
      th.textContent = h;
      ltHeadRow.append(th);
    }
    ltHead.append(ltHeadRow);
    const ltBody = doc.createElement('tbody');
    for (const t of report.longTasks) {
      const tr = doc.createElement('tr');
      const tdStart = doc.createElement('td');
      tdStart.textContent = `${t.startTime} ms`;
      const tdDur = doc.createElement('td');
      tdDur.innerHTML = `<strong>${t.duration} ms</strong>`;
      const tdSrc = doc.createElement('td');
      tdSrc.textContent = t.containerSrc || t.containerType || 'Client Script / DOM operation';
      tr.append(tdStart, tdDur, tdSrc);
      ltBody.append(tr);
    }
    ltTable.append(ltHead, ltBody);
    ltSection.append(ltTitle, ltTable);
    modal.append(ltSection);
  }
  overlay.host.append(modal);
  return modal;
}

export function createApmBreakdownBar(doc: Document, report: PerformanceReport): HTMLElement {
  const container = doc.createElement('div');
  container.className = 'nsp-apm-bar-container';
  container.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin:10px 0 14px 0;';

  const durations = [report.serverTimeMs, report.networkTimeMs, report.clientTimeMs];
  if (durations.some((value) => value === null || !Number.isFinite(value) || value < 0)) {
    container.textContent = t('performanceTimingUnavailable', 'Navigation timing is unavailable or incomplete.');
    container.setAttribute('role', 'status');
    return container;
  }
  const total = durations.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  // This is a breakdown of the three measured intervals, not the entire navigation.
  const serverPct = total > 0 ? report.serverTimeMs! / total * 100 : 0;
  const networkPct = total > 0 ? report.networkTimeMs! / total * 100 : 0;
  const clientPct = total > 0 ? report.clientTimeMs! / total * 100 : 0;

  const bar = doc.createElement('div');
  bar.className = 'nsp-apm-bar';
  bar.style.cssText = 'display:flex;height:16px;border-radius:4px;overflow:hidden;background:var(--nsp-rds-surface-muted);width:100%;';
  bar.setAttribute('aria-hidden', 'true');

  const serverSeg = doc.createElement('div');
  serverSeg.style.cssText = `width:${serverPct}%;background:#166b7a;`;
  serverSeg.title = `${t('performanceRequestWait', 'Request wait')}: ${report.serverTimeMs}ms (${serverPct.toFixed(1)}%)`;

  const networkSeg = doc.createElement('div');
  networkSeg.style.cssText = `width:${networkPct}%;background:#d97706;`;
  networkSeg.title = `${t('performanceResponseTransfer', 'Response transfer')}: ${report.networkTimeMs}ms (${networkPct.toFixed(1)}%)`;

  const clientSeg = doc.createElement('div');
  clientSeg.style.cssText = `width:${clientPct}%;background:#2563eb;`;
  clientSeg.title = `${t('performancePostResponseLoad', 'Post-response load')}: ${report.clientTimeMs}ms (${clientPct.toFixed(1)}%)`;

  bar.append(serverSeg, networkSeg, clientSeg);

  const legend = doc.createElement('div');
  legend.className = 'nsp-apm-legend';
  legend.style.cssText = 'display:flex;justify-content:space-between;font-size:11px;color:#64748b;padding:0 2px;';
  legend.textContent = [serverSeg.title, networkSeg.title, clientSeg.title].join(' | ');

  container.append(bar, legend);
  return container;
}

function findPerformanceBadgeTarget(doc: Document): HTMLElement | undefined {
  // 1. Direct heading elements containing the record or search title (strictly inline text container)
  const headingCandidate = doc.querySelector<HTMLElement>(
    'h1.title_text, h1.uir-record-type, h1.title, .pagetitle h1, .pagetitle .title_text, td.pagetitle .title_text, td.pagetitle h1, .uir-record-name, h1',
  );
  if (headingCandidate && !headingCandidate.closest('#footer_actions_form')) {
    return headingCandidate;
  }

  // 2. Table title cells in NetSuite Classic
  const tableTitleCell = doc.querySelector<HTMLElement>(
    'td.pagetitle, td.uir-list-title, #div__title td.pagetitle, #div__title td',
  );
  if (tableTitleCell) {
    const innerTextElement = tableTitleCell.querySelector<HTMLElement>('h1, .title_text, span.title');
    return innerTextElement ?? tableTitleCell;
  }

  // 3. Modern Redwood page title widgets
  const widgetCandidate = doc.querySelector<HTMLElement>(
    '[data-widget="PageTitle"] h1, [data-widget="PageTitle"], [data-widget="RecordHeader"] h1, [data-widget="RecordHeader"], .uir-page-title h1, .uir-page-title .title, .title_text',
  );
  if (widgetCandidate) {
    return widgetCandidate;
  }

  // 4. Fallback to outer title container unwrapped to inner element
  const fallback = doc.querySelector<HTMLElement>('.uir-page-title, #div__title, #ns-dashboard-heading-panel');
  if (fallback) {
    const inner = fallback.querySelector<HTMLElement>('h1, .title, td.pagetitle, td');
    return inner ?? fallback;
  }

  return undefined;
}

export function mountPerformanceBadge(
  root: ParentNode = document,
  settings: PerformanceSettings = {},
  url = getNetSuiteDocumentUrl(getDocument(root)) ?? location.href,
): void {
  const doc = getDocument(root);
  if (settings.showBadgeInHeader === false) return;
  if (doc.getElementById(BADGE_ID)) return;

  const target = findPerformanceBadgeTarget(doc);
  if (!target) return;

  ensureScriptPerformanceAnalyserStyles(doc);
  const report = collectPerformanceReport(doc, url, settings);
  const btn = doc.createElement('button');
  btn.id = BADGE_ID;
  btn.type = 'button';
  const hasSevereLongTasks = (report.totalBlockingTimeMs ?? 0) > 300 || (report.longTasks?.length ?? 0) > 3;
  const hasModerateLongTasks = (report.totalBlockingTimeMs ?? 0) > 50 || (report.longTasks?.length ?? 0) > 0;
  const isSlowPage = report.totalLoadTimeMs !== null && report.totalLoadTimeMs > (settings.slowPageThresholdMs ?? 3000);

  const ratingClass = report.totalLoadTimeMs === null ? 'nsp-perf-unknown'
    : (isSlowPage || hasSevereLongTasks) ? 'nsp-perf-critical'
    : hasModerateLongTasks ? 'nsp-perf-warning'
    : 'nsp-perf-good';
  btn.className = ratingClass;
  const durationLabel = report.totalLoadTimeMs === null ? t('performanceTimingUnavailable', 'Navigation timing is unavailable or incomplete.') : `${(report.totalLoadTimeMs / 1000).toFixed(1)}s`;
  const badgeTitle = hasModerateLongTasks
    ? `${durationLabel} | UI Blocking Long Tasks: ${report.longTasks?.length} (${report.totalBlockingTimeMs}ms)`
    : durationLabel;
  btn.title = badgeTitle;
  btn.setAttribute('aria-label', badgeTitle);

  const timerIcon = createSvgIcon(doc, 'timer', { size: 12 });
  timerIcon.classList.add('nsp-perf-badge-icon');
  btn.append(timerIcon);

  const label = doc.createElement('span');
  label.className = 'nsp-perf-badge-text';
  label.textContent = report.totalLoadTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : durationLabel;
  btn.append(label);

  btn.addEventListener('click', () => {
    renderPerformanceModal(doc, report, settings);
  });

  target.append(btn);
}

export function cleanupPerformanceAnalyser(root: ParentNode = document): void {
  const doc = getDocument(root);
  doc.getElementById(BADGE_ID)?.remove();
  doc.getElementById(STYLE_ID)?.remove();
  closePerformanceModal(doc);
  clearRecordedLongTasks();
  if (activeLongTaskObserver) {
    try {
      activeLongTaskObserver.disconnect();
    } catch {}
    activeLongTaskObserver = null;
  }
}

export function renderPerformanceAnalyserPanel(
  container: HTMLElement,
  context: FeatureContext,
  helpers?: FeaturePanelHelpers,
): void {
  const doc = container.ownerDocument;
  const target = resolveFeatureContentTarget(context, doc, (pathname) => /^\/app\//i.test(pathname));
  const contentDoc = target.contentDocument;
  const pageUrl = target.expectedUrl;

  container.textContent = '';

  if (!isNetSuitePageUrl(pageUrl)) {
    helpers?.setStatus?.({ text: 'Not on NetSuite page', tone: 'neutral' });
    const empty = doc.createElement('div');
    empty.style.cssText = 'padding:16px;text-align:center;color:#64748b;font-size:12px;border:1px dashed #cbd5e1;border-radius:6px;';
    empty.textContent = 'Open a NetSuite record or application page to inspect performance and script metrics.';
    container.append(empty);
    return;
  }

  const report = collectPerformanceReport(contentDoc, pageUrl, context.settings as PerformanceSettings);
  const isSlow = report.totalLoadTimeMs !== null && report.totalLoadTimeMs > (Number(context.settings?.slowPageThresholdMs) || 3000);
  helpers?.setStatus?.({
    text: report.totalLoadTimeMs === null ? t('performanceTimingUnavailable', 'Navigation timing is unavailable or incomplete.') : `${report.totalLoadTimeMs} ms`,
    tone: report.totalLoadTimeMs === null ? 'neutral' : isSlow ? 'warning' : 'success',
  });

  const panelRoot = doc.createElement('div');
  panelRoot.className = 'nsp-rds-scope nsp-inspection-panel';
  panelRoot.style.cssText = 'display:flex;flex-direction:column;gap:12px;font:13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;';
  container.append(panelRoot);
  const session = createInspectionPanelSession(panelRoot, context, 'script-performance-analyser', () => {
    panelRoot.querySelectorAll('button').forEach((button) => button.disabled = true);
    helpers?.setStatus({ text: t('inspectionTargetChanged', 'Page changed. Reopen the tool to inspect the current record.'), tone: 'warning' });
  });

  // Header card
  const headerCard = doc.createElement('div');
  headerCard.style.cssText = 'padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;display:flex;align-items:center;gap:10px;';
  const icon = createSvgIcon(doc, 'timer', { size: 18 });
  icon.style.color = '#0284c7';
  const textInfo = doc.createElement('div');
  textInfo.textContent = t('performanceMeasurementDisclaimer', 'Browser navigation timing only. This is not NetSuite APM or an individual script profiler.');
  headerCard.append(icon, textInfo);

  // 3-way APM bar
  const apmBar = createApmBreakdownBar(doc, report);

  // Cards
  const cards = doc.createElement('div');
  cards.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit, minmax(110px, 1fr));gap:8px;';
  for (const [label, val] of [
    ['Total Load', report.totalLoadTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.totalLoadTimeMs} ms`],
    [t('performanceRequestWait', 'Request wait'), report.serverTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.serverTimeMs} ms`],
    [t('performanceResponseTransfer', 'Response transfer'), report.networkTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.networkTimeMs} ms`],
    [t('performancePostResponseLoad', 'Post-response load'), report.clientTimeMs === null ? t('performanceUnavailableShort', 'Timing unavailable') : `${report.clientTimeMs} ms`],
    ['Scripts', String(report.clientScriptCount)],
    ['Sublists', String(report.sublistCount)],
  ]) {
    const card = doc.createElement('div');
    card.style.cssText = 'padding:8px 10px;background:#fff;border:1px solid #e2e8f0;border-radius:6px;';
    const cLabel = doc.createElement('div');
    cLabel.style.cssText = 'font-size:11px;color:#64748b;';
    cLabel.textContent = label;
    const cVal = doc.createElement('div');
    cVal.style.cssText = 'font-size:15px;font-weight:700;color:#1e293b;margin-top:2px;';
    cVal.textContent = val;
    card.append(cLabel, cVal);
    cards.append(card);
  }

  // Toolbar with Copy Markdown
  const toolbar = doc.createElement('div');
  toolbar.style.cssText = 'display:flex;justify-content:flex-end;';
  const copyMdBtn = createRedwoodButton(doc, { icon: 'copy', label: t('inspectionCopyMarkdown', 'Copy Markdown summary') });
  copyMdBtn.classList.add('nsp-perf-copy-md-btn');
  copyMdBtn.addEventListener('click', async () => {
    if (copyMdBtn.disabled || !session.isCurrent()) return;
    copyMdBtn.disabled = true;
    copyMdBtn.setAttribute('aria-busy', 'true');
    try {
      await copyTextToClipboard(serializePerformanceMarkdown(report), doc, { allowFallback: false, signal: session.signal, timeoutMs: 5000 });
      if (session.isCurrent()) setRedwoodButtonLabel(copyMdBtn, t('inspectionCopyComplete', 'Copied'));
    } catch {
      if (session.isCurrent()) setRedwoodButtonLabel(copyMdBtn, t('inspectionCopyFailed', 'Copy failed — retry'));
    } finally {
      if (session.isCurrent()) { copyMdBtn.disabled = false; copyMdBtn.removeAttribute('aria-busy'); }
    }
  });
  toolbar.append(copyMdBtn);

  // Recommendations
  const recs = doc.createElement('div');
  recs.className = 'nsp-perf-recs';
  recs.style.cssText = 'background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:10px 14px;font-size:12px;';
  const recsTitle = doc.createElement('strong');
  recsTitle.textContent = 'Actionable Recommendations:';
  const recsList = doc.createElement('ul');
  recsList.style.cssText = 'margin:6px 0 0 16px;padding:0;';
  for (const r of report.recommendations) {
    const li = doc.createElement('li');
    li.textContent = r;
    recsList.append(li);
  }
  recs.append(recsTitle, recsList);

  panelRoot.append(headerCard, apmBar, cards, toolbar, recs);
  container.append(panelRoot);
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'script-performance-analyser', context });
  },
  renderPanel(container, context, helpers) {
    return renderPerformanceAnalyserPanel(container, context, helpers);
  },
  onDisable(context) {
    const contextDocument = context.uiAdapter?.contentDocument;
    cleanupPerformanceAnalyser(activeContentDocument);
    if (contextDocument && contextDocument !== activeContentDocument) {
      cleanupPerformanceAnalyser(contextDocument);
    }
  },
  onEnable(context) {
    cleanupPerformanceAnalyser(activeContentDocument);
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    const disconnectObserver = startLongTaskObserver(activeContentDocument.defaultView ?? window);
    context.scope?.add(disconnectObserver);
    const pageUrl = getNetSuiteDocumentUrl(activeContentDocument) ?? context.url;
    if (isNetSuitePageUrl(pageUrl)) {
      mountPerformanceBadge(activeContentDocument, context.settings as PerformanceSettings, pageUrl);
    }
  },
  onPageLoad(context) {
    cleanupPerformanceAnalyser(activeContentDocument);
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    const disconnectObserver = startLongTaskObserver(activeContentDocument.defaultView ?? window);
    context.scope?.add(disconnectObserver);
    const pageUrl = getNetSuiteDocumentUrl(activeContentDocument) ?? context.url;
    if (isNetSuitePageUrl(pageUrl)) {
      mountPerformanceBadge(activeContentDocument, context.settings as PerformanceSettings, pageUrl);
    }
  },
};

export default entry;
