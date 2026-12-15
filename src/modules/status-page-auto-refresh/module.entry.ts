import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { t } from '../../ui/i18n';
import { acquireScriptLogControls, findScriptLogRefreshButton, type ScriptLogControlsLease } from '../../core/netsuite/script-log-controls';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { safeUrl } from '../../core/utils/url';

export const REFRESH_SELECTOR =
  'input#refresh, button#refresh, input[name="refresh"], input[type="button"][value="Refresh" i], input[type="submit"][value="Refresh" i], button[data-action="refresh"]';
export const CONTAINER_ATTR = 'data-nsp-status-auto-refresh';
export const CONTAINER_ID = 'nsp-status-page-auto-refresh';

export const STORAGE_KEY_INTERVAL = 'nsp_status_page_refresh_interval';
export const STORAGE_KEY_AUTOSTART = 'nsp_status_page_refresh_autostart';
export const STORAGE_KEY_STOP_COMPLETE = 'nsp_status_page_refresh_stop_complete';

const DEFAULT_INTERVAL = 10;
const MIN_INTERVAL = 2;
const MAX_INTERVAL = 300;
const STATUS_PAGE_PATH = /^\/app\/(?:common\/scripting\/(?:scriptstatus|mapreducestatus)|setup\/(?:upload\/)?(?:csv\/)?(?:csvstatus|csvimportstatus)|common\/search\/searchjobstatus)\.nl$/i;
const SCRIPT_RECORD_PATH = /^\/app\/common\/scripting\/(?:script|scriptrecord|scriptdeploy)\.nl$/i;

export interface AutoRefreshState {
  active: boolean;
  intervalSeconds: number;
  remainingSeconds: number;
  stopOnComplete: boolean;
  completed?: boolean;
}

let activeTimerId: number | undefined;
let activeDocument: Document = document;
let activeWindow: Window = window;
let scriptControlsLease: ScriptLogControlsLease | undefined;
let unsubscribeMutations: (() => void) | undefined;
let mountedWidget: HTMLElement | undefined;
let lifecycleOwner: symbol | undefined;
let currentState: AutoRefreshState = {
  active: false,
  intervalSeconds: DEFAULT_INTERVAL,
  remainingSeconds: DEFAULT_INTERVAL,
  stopOnComplete: true,
  completed: false,
};

export function clampInterval(val: unknown): number {
  const parsed = parseInt(String(val), 10);
  if (Number.isNaN(parsed)) return DEFAULT_INTERVAL;
  return Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, parsed));
}

export function findRefreshButton(doc: Document): HTMLElement | null {
  if (doc.querySelector('[id="scriptnote_main_form"], [id="refreshscriptnote"]')) {
    return findScriptLogRefreshButton(doc);
  }
  const buttons = Array.from(doc.querySelectorAll<HTMLElement>(REFRESH_SELECTOR));
  return buttons.find((btn) => !btn.closest(`[${CONTAINER_ATTR}]`)) ?? null;
}

export function areStatusTasksComplete(doc: Document): boolean {
  const rows = Array.from(
    doc.querySelectorAll<HTMLTableRowElement>(
      'tr.uir-list-row-tr, table.uir-table-block tr, table.listtable tr[id^="row_"], table#csvstatus_splits tr, table#tbl_scriptstatus tr',
    ),
  );
  if (rows.length === 0) return false;

  let activeOrCompleteFound = 0;

  for (const row of rows) {
    const text = (row.textContent || '').toLowerCase();
    if (row.querySelector('th') || text.includes('date created') || text.includes('script type')) {
      continue;
    }

    const hasInProgress =
      text.includes('in progress') ||
      text.includes('pending') ||
      text.includes('processing') ||
      text.includes('queued');
    const hasFinished =
      text.includes('complete') ||
      text.includes('100%') ||
      text.includes('finished') ||
      text.includes('failed') ||
      text.includes('cancelled');

    if (hasInProgress) {
      return false;
    }
    if (hasFinished) {
      activeOrCompleteFound++;
    }
  }

  return activeOrCompleteFound > 0;
}

export function triggerPageRefresh(doc: Document): void {
  const refreshBtn = findRefreshButton(doc);
  if (refreshBtn) {
    refreshBtn.click();
  } else {
    doc.defaultView?.location.reload();
  }
}

export function clearActiveTimers(): void {
  if (activeTimerId !== undefined) {
    activeWindow.clearInterval(activeTimerId);
    activeTimerId = undefined;
  }
}

export function readStoredPreference<T>(key: string, fallback: T): T {
  try {
    const val = activeWindow.localStorage?.getItem(key);
    if (val === null || val === undefined) return fallback;
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

export function saveStoredPreference(key: string, value: unknown): void {
  try {
    activeWindow.localStorage?.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or access exceptions
  }
}

export function createAutoRefreshWidget(
  doc: Document,
  state: AutoRefreshState,
  callbacks: {
    onToggle: (active: boolean) => void;
    onIntervalChange: (seconds: number) => void;
    onRefreshNow: () => void;
    onStopOnCompleteChange: (stop: boolean) => void;
  },
): HTMLElement {
  const container = doc.createElement('div');
  container.id = CONTAINER_ID;
  container.setAttribute(CONTAINER_ATTR, 'true');
  container.style.cssText =
    'display:inline-flex;flex-wrap:wrap;min-width:0;max-width:100%;box-sizing:border-box;align-items:center;gap:8px;background:#f8fafc;border:1px solid #cbd5e1;' +
    'border-radius:6px;padding:3px 8px;font-size:12px;line-height:1.4;' +
    'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;' +
    'color:#334155;vertical-align:middle;margin:2px 0;user-select:none;';

  // Icon
  const icon = createSvgIcon(doc, 'timer', { size: 14 });
  icon.style.color = '#64748b';

  // Indicator dot
  const dot = doc.createElement('span');
  dot.className = 'nsp-status-refresh-dot';
  dot.style.cssText =
    'display:inline-block;width:8px;height:8px;border-radius:50%;transition:all 0.2s ease-in-out;' +
    (state.active
      ? 'background:#10b981;box-shadow:0 0 0 2px rgba(16,185,129,0.25);'
      : 'background:#94a3b8;box-shadow:none;');

  // Live countdown
  const countdown = doc.createElement('span');
  countdown.className = 'nsp-status-countdown';
  countdown.style.cssText = 'font-weight:600;font-variant-numeric:tabular-nums;min-width:24px;';
  countdown.textContent = state.active ? `${state.remainingSeconds}s` : t('statusPageAutoRefreshPause', 'Paused');

  // Play / Pause toggle button
  const toggleBtn = doc.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.className = 'nsp-status-toggle-btn';
  toggleBtn.style.cssText =
    'background:#ffffff;border:1px solid #cbd5e1;border-radius:4px;padding:2px 8px;' +
    'font-size:11px;font-weight:500;color:#1e293b;cursor:pointer;line-height:1.3;';
  toggleBtn.textContent = state.active
    ? t('statusPageAutoRefreshPause', 'Pause')
    : t('statusPageAutoRefreshResume', 'Resume');
  toggleBtn.addEventListener('click', () => {
    callbacks.onToggle(!state.active);
  });

  // Interval input
  const intervalWrap = doc.createElement('div');
  intervalWrap.style.cssText = 'display:inline-flex;align-items:center;gap:2px;';

  const input = doc.createElement('input');
  input.type = 'number';
  input.min = String(MIN_INTERVAL);
  input.max = String(MAX_INTERVAL);
  input.step = '1';
  input.value = String(state.intervalSeconds);
  input.style.cssText =
    'width:40px;font-size:11px;padding:2px 4px;border:1px solid #cbd5e1;border-radius:4px;text-align:center;color:#1e293b;';
  input.addEventListener('change', () => {
    const clamped = clampInterval(input.value);
    input.value = String(clamped);
    callbacks.onIntervalChange(clamped);
  });

  const unit = doc.createElement('span');
  unit.style.cssText = 'color:#64748b;font-size:11px;';
  unit.textContent = t('statusPageAutoRefreshSeconds', 's');
  intervalWrap.append(input, unit);

  // Refresh now button
  const refreshNowBtn = doc.createElement('button');
  refreshNowBtn.type = 'button';
  refreshNowBtn.className = 'nsp-status-refresh-now-btn';
  refreshNowBtn.title = t('statusPageAutoRefreshNow', 'Refresh now');
  refreshNowBtn.style.cssText =
    'display:inline-flex;align-items:center;justify-content:center;background:#ffffff;' +
    'border:1px solid #cbd5e1;border-radius:4px;padding:3px 6px;cursor:pointer;color:#334155;';
  refreshNowBtn.append(createSvgIcon(doc, 'refresh', { size: 12 }));
  refreshNowBtn.addEventListener('click', () => {
    callbacks.onRefreshNow();
  });

  // Stop on complete checkbox
  const stopLabel = doc.createElement('label');
  stopLabel.style.cssText =
    'display:inline-flex;min-width:0;overflow-wrap:anywhere;align-items:center;gap:4px;font-size:11px;color:#64748b;cursor:pointer;';
  stopLabel.title = t(
    'statusPageAutoRefreshStopOnComplete',
    'Stop refreshing when all visible tasks report Complete or 100%',
  );

  const stopChk = doc.createElement('input');
  stopChk.type = 'checkbox';
  stopChk.checked = state.stopOnComplete;
  stopChk.style.margin = '0';
  stopChk.addEventListener('change', () => {
    callbacks.onStopOnCompleteChange(stopChk.checked);
  });
  stopLabel.append(stopChk, doc.createTextNode(t('statusPageAutoRefreshStopOnComplete', 'Auto-stop')));

  container.append(icon, dot, countdown, toggleBtn, intervalWrap, refreshNowBtn, stopLabel);
  return container;
}

export function updateWidgetDisplay(doc: Document, state: AutoRefreshState): void {
  const container = doc.getElementById(CONTAINER_ID);
  if (!container) return;

  const dot = container.querySelector<HTMLElement>('.nsp-status-refresh-dot');
  if (dot) {
    if (state.completed) {
      dot.style.backgroundColor = '#10b981';
      dot.style.boxShadow = 'none';
    } else {
      dot.style.backgroundColor = state.active ? '#10b981' : '#94a3b8';
      dot.style.boxShadow = state.active ? '0 0 0 2px rgba(16,185,129,0.25)' : 'none';
    }
  }

  const countdown = container.querySelector<HTMLElement>('.nsp-status-countdown');
  if (countdown) {
    if (state.completed) {
      countdown.textContent = t('statusPageAutoRefreshAllComplete', 'Complete');
    } else {
      countdown.textContent = state.active
        ? `${state.remainingSeconds}s`
        : t('statusPageAutoRefreshPause', 'Paused');
    }
  }

  const toggleBtn = container.querySelector<HTMLButtonElement>('.nsp-status-toggle-btn');
  if (toggleBtn) {
    toggleBtn.textContent = state.active
      ? t('statusPageAutoRefreshPause', 'Pause')
      : t('statusPageAutoRefreshResume', 'Resume');
  }
}

export function mountAutoRefreshWidget(doc: Document, widget: HTMLElement): boolean {
  if (doc.querySelector('[id="scriptnote_main_form"], [id="refreshscriptnote"]')) {
    scriptControlsLease?.dispose();
    scriptControlsLease = acquireScriptLogControls(doc, 'status') ?? undefined;
    if (!scriptControlsLease) return false;
    scriptControlsLease.container.append(widget);
    mountedWidget = widget;
    return true;
  }
  const refreshBtn = findRefreshButton(doc);
  if (!refreshBtn) return false;

  const td = refreshBtn.closest('td');
  const tr = td?.closest('tr');

  if (tr && td) {
    const newTd = doc.createElement('td');
    newTd.className = 'nsp-status-auto-refresh-cell';
    newTd.style.verticalAlign = 'middle';
    newTd.style.paddingLeft = '10px';
    newTd.append(widget);
    if (td.nextSibling) {
      tr.insertBefore(newTd, td.nextSibling);
    } else {
      tr.append(newTd);
    }
    mountedWidget = widget;
    return true;
  }

  const targetParent = refreshBtn.parentElement ?? refreshBtn;
  if (targetParent.nextSibling) {
    targetParent.parentElement?.insertBefore(widget, targetParent.nextSibling);
  } else {
    targetParent.parentElement?.append(widget);
  }
  mountedWidget = widget;
  return true;
}

export function startAutoRefreshTick(doc: Document): void {
  clearActiveTimers();
  activeTimerId = activeWindow.setInterval(() => {
    if (!currentState.active) return;

    currentState.remainingSeconds -= 1;

    if (currentState.remainingSeconds <= 0) {
      if (currentState.stopOnComplete && areStatusTasksComplete(doc)) {
        currentState.active = false;
        currentState.completed = true;
        saveStoredPreference(STORAGE_KEY_AUTOSTART, false);
        updateWidgetDisplay(doc, currentState);
        clearActiveTimers();
        return;
      }

      currentState.remainingSeconds = currentState.intervalSeconds;
      triggerPageRefresh(doc);
    }

    updateWidgetDisplay(doc, currentState);
  }, 1000);
}

export function initializeStatusPageAutoRefresh(context?: FeatureContext): void {
  cleanupStatusPageAutoRefresh();
  activeDocument = context?.uiAdapter?.contentDocument ?? document;
  activeWindow = activeDocument.defaultView ?? window;

  const contentPath = activeDocument.location?.pathname;
  const pathname = contentPath?.startsWith('/app/')
    ? contentPath
    : safeUrl(context?.url ?? '')?.pathname ?? '';
  const isScriptRecord = SCRIPT_RECORD_PATH.test(pathname);
  if (!isScriptRecord && !STATUS_PAGE_PATH.test(pathname)) return;

  // Shared delivery only: no module-specific observer or polling loop. Own
  // mutations are ignored while the current lease/widget is still connected.
  unsubscribeMutations = subscribeDomMutations('status-page-auto-refresh', () => {
    if (mountedWidget?.isConnected && (!scriptControlsLease || scriptControlsLease.isCurrent())) return;
    initializeStatusPageAutoRefresh(context);
  }, activeDocument.documentElement);

  const refreshBtn = isScriptRecord
    ? findScriptLogRefreshButton(activeDocument)
    : findRefreshButton(activeDocument);
  if (!refreshBtn) return;

  const storedInterval = clampInterval(readStoredPreference(STORAGE_KEY_INTERVAL, DEFAULT_INTERVAL));
  const storedAutostart = readStoredPreference(STORAGE_KEY_AUTOSTART, true);
  const storedStopComplete = readStoredPreference(STORAGE_KEY_STOP_COMPLETE, true);

  currentState = {
    active: storedAutostart,
    intervalSeconds: storedInterval,
    remainingSeconds: storedInterval,
    stopOnComplete: storedStopComplete,
    completed: false,
  };

  // If already complete on load, don't start polling
  if (currentState.active && currentState.stopOnComplete && areStatusTasksComplete(activeDocument)) {
    currentState.active = false;
    currentState.completed = true;
    saveStoredPreference(STORAGE_KEY_AUTOSTART, false);
  }

  const widget = createAutoRefreshWidget(activeDocument, currentState, {
    onToggle(active) {
      currentState.active = active;
      currentState.completed = false;
      currentState.remainingSeconds = currentState.intervalSeconds;
      saveStoredPreference(STORAGE_KEY_AUTOSTART, active);
      updateWidgetDisplay(activeDocument, currentState);
      if (active) {
        startAutoRefreshTick(activeDocument);
      } else {
        clearActiveTimers();
      }
    },
    onIntervalChange(seconds) {
      currentState.intervalSeconds = seconds;
      currentState.remainingSeconds = seconds;
      currentState.completed = false;
      saveStoredPreference(STORAGE_KEY_INTERVAL, seconds);
      updateWidgetDisplay(activeDocument, currentState);
    },
    onRefreshNow() {
      currentState.remainingSeconds = currentState.intervalSeconds;
      currentState.completed = false;
      updateWidgetDisplay(activeDocument, currentState);
      triggerPageRefresh(activeDocument);
    },
    onStopOnCompleteChange(stop) {
      currentState.stopOnComplete = stop;
      saveStoredPreference(STORAGE_KEY_STOP_COMPLETE, stop);
    },
  });

  if (!mountAutoRefreshWidget(activeDocument, widget)) return;
  mountedWidget = widget;

  if (currentState.active) {
    startAutoRefreshTick(activeDocument);
  }

  activeWindow.addEventListener('pagehide', clearActiveTimers, { once: true });
  activeWindow.addEventListener('beforeunload', clearActiveTimers, { once: true });
}

export function cleanupStatusPageAutoRefresh(doc: Document = activeDocument): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  clearActiveTimers();
  activeWindow.removeEventListener('pagehide', clearActiveTimers);
  activeWindow.removeEventListener('beforeunload', clearActiveTimers);
  scriptControlsLease?.dispose();
  scriptControlsLease = undefined;
  mountedWidget?.closest('.nsp-status-auto-refresh-cell')?.remove();
  mountedWidget?.remove();
  mountedWidget = undefined;
}

function startStatusPageAutoRefresh(context: FeatureContext): void {
  const owner = Symbol('status-page-auto-refresh');
  lifecycleOwner = owner;
  initializeStatusPageAutoRefresh(context);
  context.scope?.add(() => {
    if (lifecycleOwner !== owner) return;
    lifecycleOwner = undefined;
    cleanupStatusPageAutoRefresh(context.uiAdapter?.contentDocument ?? document);
  });
}

const entry: FeatureEntry = {
  onEnable: startStatusPageAutoRefresh,
  onDisable(context) {
    lifecycleOwner = undefined;
    cleanupStatusPageAutoRefresh(context?.uiAdapter?.contentDocument ?? document);
  },
  onPageLoad: startStatusPageAutoRefresh,
};

export default entry;
