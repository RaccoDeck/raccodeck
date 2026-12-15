// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/platform/contracts';
import definition from '../src/modules/status-page-auto-refresh/module.definition';
import {
  areStatusTasksComplete,
  clampInterval,
  cleanupStatusPageAutoRefresh,
  CONTAINER_ATTR,
  CONTAINER_ID,
  createAutoRefreshWidget,
  findRefreshButton,
  initializeStatusPageAutoRefresh,
  mountAutoRefreshWidget,
  STORAGE_KEY_AUTOSTART,
  STORAGE_KEY_INTERVAL,
  STORAGE_KEY_STOP_COMPLETE,
  triggerPageRefresh,
  updateWidgetDisplay,
} from '../src/modules/status-page-auto-refresh/module.entry';
import { statusPageAutoRefreshManifest } from '../src/modules/status-page-auto-refresh/module.manifest';

describe('status-page-auto-refresh', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    cleanupStatusPageAutoRefresh(document);
  });

  it('declares a safe experimental manifest matching platform standards', () => {
    expect(statusPageAutoRefreshManifest.id).toBe('status-page-auto-refresh');
    expect(statusPageAutoRefreshManifest.defaultEnabled).toBe(false);
    expect(statusPageAutoRefreshManifest.riskLevel).toBe('read');
    expect(statusPageAutoRefreshManifest.iconKey).toBe('timer');
    expect(statusPageAutoRefreshManifest.categoryKey).toBe('categoryProductivity');
    expect(statusPageAutoRefreshManifest.groupKey).toBe('qol');
    expect(statusPageAutoRefreshManifest.cleanupRequired).toBe(true);
    expect(statusPageAutoRefreshManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(statusPageAutoRefreshManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
  });

  it('clamps intervals between 2 and 300 seconds safely', () => {
    expect(clampInterval(10)).toBe(10);
    expect(clampInterval(1)).toBe(2);
    expect(clampInterval(0)).toBe(2);
    expect(clampInterval(-5)).toBe(2);
    expect(clampInterval(350)).toBe(300);
    expect(clampInterval('60')).toBe(60);
    expect(clampInterval('invalid')).toBe(10);
    expect(clampInterval(null)).toBe(10);
  });

  it('locates native NetSuite refresh buttons and ignores internal widget controls', () => {
    document.body.innerHTML = `
      <form id="main_form">
        <table>
          <tr>
            <td><input type="button" id="refresh" value="Refresh" /></td>
          </tr>
        </table>
      </form>
    `;

    const btn = findRefreshButton(document);
    expect(btn).not.toBeNull();
    expect(btn?.id).toBe('refresh');

    // Inside auto-refresh container, should not match as native target
    const widget = document.createElement('div');
    widget.setAttribute(CONTAINER_ATTR, 'true');
    widget.innerHTML = '<button id="refresh">Internal</button>';
    document.body.append(widget);

    const target = findRefreshButton(document);
    expect(target).toBe(btn);
  });

  it('detects completed status tasks across various NetSuite status tables', () => {
    // 1. Empty table
    document.body.innerHTML = '<table><tr><th>Date</th><th>Status</th></tr></table>';
    expect(areStatusTasksComplete(document)).toBe(false);

    // 2. In-progress task
    document.body.innerHTML = `
      <table class="uir-table-block">
        <tr class="uir-list-row-tr">
          <td>CSV Import</td>
          <td>Processing (50%)</td>
        </tr>
      </table>
    `;
    expect(areStatusTasksComplete(document)).toBe(false);

    // 3. Complete task
    document.body.innerHTML = `
      <table class="uir-table-block">
        <tr class="uir-list-row-tr">
          <td>CSV Import</td>
          <td>Complete (100%)</td>
        </tr>
      </table>
    `;
    expect(areStatusTasksComplete(document)).toBe(true);

    // 4. Multiple rows: one complete, one pending
    document.body.innerHTML = `
      <table class="uir-table-block">
        <tr class="uir-list-row-tr">
          <td>Job 1</td>
          <td>Complete</td>
        </tr>
        <tr class="uir-list-row-tr">
          <td>Job 2</td>
          <td>Pending</td>
        </tr>
      </table>
    `;
    expect(areStatusTasksComplete(document)).toBe(false);

    // 5. Multiple rows: all complete or failed (terminal)
    document.body.innerHTML = `
      <table id="tbl_scriptstatus">
        <tr class="uir-list-row-tr">
          <td>Scheduled Script</td>
          <td>100% Complete</td>
        </tr>
        <tr class="uir-list-row-tr">
          <td>Map/Reduce Script</td>
          <td>Failed</td>
        </tr>
      </table>
    `;
    expect(areStatusTasksComplete(document)).toBe(true);
  });

  it('constructs Redwood-compliant UI widget with SVG icons and functional controls', () => {
    const onToggle = vi.fn();
    const onIntervalChange = vi.fn();
    const onRefreshNow = vi.fn();
    const onStopOnCompleteChange = vi.fn();

    const widget = createAutoRefreshWidget(
      document,
      {
        active: true,
        intervalSeconds: 15,
        remainingSeconds: 15,
        stopOnComplete: true,
      },
      {
        onToggle,
        onIntervalChange,
        onRefreshNow,
        onStopOnCompleteChange,
      },
    );

    expect(widget.id).toBe(CONTAINER_ID);
    expect(widget.getAttribute(CONTAINER_ATTR)).toBe('true');

    // Check SVG icons
    const svgIcons = widget.querySelectorAll('svg[data-nsp-icon]');
    expect(svgIcons.length).toBeGreaterThanOrEqual(2);
    expect(svgIcons[0].getAttribute('data-nsp-icon')).toBe('timer');

    // Check countdown text
    const countdown = widget.querySelector('.nsp-status-countdown');
    expect(countdown?.textContent).toBe('15s');

    // Check toggle button
    const toggleBtn = widget.querySelector<HTMLButtonElement>('.nsp-status-toggle-btn');
    expect(toggleBtn?.textContent).toBe('Pause');
    toggleBtn?.click();
    expect(onToggle).toHaveBeenCalledWith(false);

    // Check interval input
    const input = widget.querySelector<HTMLInputElement>('input[type="number"]');
    expect(input?.value).toBe('15');
    if (input) {
      input.value = '30';
      input.dispatchEvent(new Event('change'));
      expect(onIntervalChange).toHaveBeenCalledWith(30);
    }

    // Check refresh now button
    const refreshNowBtn = widget.querySelector<HTMLButtonElement>('.nsp-status-refresh-now-btn');
    refreshNowBtn?.click();
    expect(onRefreshNow).toHaveBeenCalled();

    // Check stop on complete checkbox
    const stopChk = widget.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(stopChk?.checked).toBe(true);
    if (stopChk) {
      stopChk.checked = false;
      stopChk.dispatchEvent(new Event('change'));
      expect(onStopOnCompleteChange).toHaveBeenCalledWith(false);
    }
  });

  it('mounts into NetSuite button bar row next to native refresh button', () => {
    document.body.innerHTML = `
      <table>
        <tbody>
          <tr id="button_row">
            <td id="td_save"><input type="button" value="Save" /></td>
            <td id="td_refresh"><input type="button" id="refresh" value="Refresh" /></td>
          </tr>
        </tbody>
      </table>
    `;

    const widget = document.createElement('div');
    widget.id = CONTAINER_ID;
    const mounted = mountAutoRefreshWidget(document, widget);

    expect(mounted).toBe(true);
    const addedCell = document.querySelector('.nsp-status-auto-refresh-cell');
    expect(addedCell).not.toBeNull();
    expect(addedCell?.contains(widget)).toBe(true);
  });

  it('updates display between active and paused states cleanly', () => {
    document.body.innerHTML = `
      <div id="${CONTAINER_ID}" ${CONTAINER_ATTR}="true">
        <span class="nsp-status-refresh-dot"></span>
        <span class="nsp-status-countdown">10s</span>
        <button class="nsp-status-toggle-btn">Pause</button>
      </div>
    `;

    updateWidgetDisplay(document, {
      active: false,
      intervalSeconds: 10,
      remainingSeconds: 10,
      stopOnComplete: true,
    });

    const dot = document.querySelector<HTMLElement>('.nsp-status-refresh-dot');
    expect(['#94a3b8', 'rgb(148, 163, 184)']).toContain(dot?.style.backgroundColor);
    const btn = document.querySelector<HTMLButtonElement>('.nsp-status-toggle-btn');
    expect(btn?.textContent).toBe('Resume');

    updateWidgetDisplay(document, {
      active: true,
      intervalSeconds: 10,
      remainingSeconds: 7,
      stopOnComplete: true,
    });

    expect(['#10b981', 'rgb(16, 185, 129)']).toContain(dot?.style.backgroundColor);
    const countdown = document.querySelector<HTMLElement>('.nsp-status-countdown');
    expect(countdown?.textContent).toBe('7s');
    expect(btn?.textContent).toBe('Pause');
  });

  it('triggers click on native refresh button when interval fires', () => {
    document.body.innerHTML = `
      <table><tr><td><input type="button" id="refresh" value="Refresh" /></td></tr></table>
    `;
    const btn = document.getElementById('refresh')!;
    const clickSpy = vi.spyOn(btn, 'click');

    triggerPageRefresh(document);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('initializes, counts down every second, and halts when all tasks complete', () => {
    document.body.innerHTML = `
      <table>
        <tr>
          <td><input type="button" id="refresh" value="Refresh" /></td>
        </tr>
      </table>
      <table class="uir-table-block">
        <tr class="uir-list-row-tr">
          <td>CSV Task</td>
          <td>Processing (50%)</td>
        </tr>
      </table>
    `;

    localStorage.setItem(STORAGE_KEY_INTERVAL, JSON.stringify(3));
    localStorage.setItem(STORAGE_KEY_AUTOSTART, JSON.stringify(true));
    localStorage.setItem(STORAGE_KEY_STOP_COMPLETE, JSON.stringify(true));

    const refreshBtn = document.getElementById('refresh')!;
    const clickSpy = vi.spyOn(refreshBtn, 'click');

    initializeStatusPageAutoRefresh({
      url: 'https://fixture.netsuite.com/app/setup/upload/csv/csvstatus.nl',
    });

    const widget = document.getElementById(CONTAINER_ID);
    expect(widget).not.toBeNull();

    // Advance 1s -> 2s remaining
    vi.advanceTimersByTime(1000);
    expect(widget?.querySelector('.nsp-status-countdown')?.textContent).toBe('2s');

    // Advance 1s -> 1s remaining
    vi.advanceTimersByTime(1000);
    expect(widget?.querySelector('.nsp-status-countdown')?.textContent).toBe('1s');

    // Advance 1s -> reaches 0, triggers refresh!
    vi.advanceTimersByTime(1000);
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Now pretend task completed in DOM
    document.querySelector('.uir-list-row-tr td:nth-child(2)')!.textContent = 'Complete (100%)';

    // Advance next interval (3s) -> should detect complete and stop!
    vi.advanceTimersByTime(3000);
    expect(clickSpy).toHaveBeenCalledTimes(1); // Not called again!
    expect(widget?.querySelector('.nsp-status-countdown')?.textContent).toContain('Complete');
  });

  it('integrates with feature lifecycle and disposes cleanly', async () => {
    document.body.innerHTML = `
      <table>
        <tr>
          <td><input type="button" id="refresh" value="Refresh" /></td>
        </tr>
      </table>
    `;

    const entry = await definition.loaders.content!();
    const scope = new LifecycleScope();

    entry.onPageLoad?.({
      url: 'https://fixture.netsuite.com/app/common/scripting/scriptstatus.nl',
      scope,
    });

    expect(document.getElementById(CONTAINER_ID)).not.toBeNull();

    await scope.dispose();
    await scope.dispose();

    expect(document.getElementById(CONTAINER_ID)).toBeNull();
    expect(scope.disposed).toBe(true);
  });

  it.each([
    '/app/site/hosting/scriptlet.nl?script=123&deploy=2',
    '/app/common/scripting/script.nl?id=123',
  ])('leaves a generic Refresh button alone on %s', async (path) => {
    document.body.innerHTML = '<button type="button" data-action="refresh">Refresh</button>';
    const refresh = document.querySelector('button')!;
    const click = vi.spyOn(refresh, 'click');
    const entry = await definition.loaders.content!();
    const context = { url: `https://fixture.netsuite.com${path}` };

    await entry.onEnable?.(context);
    await entry.onPageLoad?.(context);
    vi.advanceTimersByTime(30_000);

    expect(document.getElementById(CONTAINER_ID)).toBeNull();
    expect(click).not.toHaveBeenCalled();
  });
});
