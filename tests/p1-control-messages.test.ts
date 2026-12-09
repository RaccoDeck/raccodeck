// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  tabs: {
    query: vi.fn(),
    sendMessage: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  DASHBOARD_REFRESH_FRAME_SCOPE,
  DASHBOARD_REFRESH_SCHEMA_VERSION,
  DASHBOARD_REFRESH_SOURCE,
  createDashboardRefreshRequest,
  executeDashboardRefreshRequest,
  isDashboardRefreshRequest,
  isDashboardRefreshResponse,
  runDashboardRefreshInTarget,
  type DashboardRefreshRequest,
} from '../src/core/messaging/dashboard-refresh';
import {
  TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
  TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
  TEMPORARY_PAGE_BYPASS_SOURCE,
  createTemporaryPageBypassRequest,
  executeTemporaryPageBypassRequest,
  isTemporaryPageBypassRequest,
  isTemporaryPageBypassResponse,
  setTemporaryPageBypassInActiveTab,
  type TemporaryPageBypassRequest,
} from '../src/core/messaging/page-bypass';

const HOST = 'td3050000.app.netsuite.com';
const PAGE_URL = `https://${HOST}/app/accounting/account/account.nl?id=2181&e=T`;
const OTHER_PAGE_URL = `https://${HOST}/app/common/entity/custjob.nl?id=42`;
const DASHBOARD_URL = `https://${HOST}/app/center/card.nl?sc=-29`;
const OTHER_DASHBOARD_URL = `https://${HOST}/app/center/card.nl?sc=-30`;

function pageSuccess(
  request: TemporaryPageBypassRequest,
  disabledCount = 1,
) {
  return {
    correlationId: request.correlationId,
    disabledCount,
    frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
    ok: true as const,
    operation: request.operation,
    schemaVersion: TEMPORARY_PAGE_BYPASS_SCHEMA_VERSION,
    source: TEMPORARY_PAGE_BYPASS_SOURCE,
  };
}

function dashboardSuccess(request: DashboardRefreshRequest, refreshed = 1) {
  return {
    correlationId: request.correlationId,
    frameScope: DASHBOARD_REFRESH_FRAME_SCOPE,
    ok: true as const,
    refreshed,
    schemaVersion: DASHBOARD_REFRESH_SCHEMA_VERSION,
    source: DASHBOARD_REFRESH_SOURCE,
  };
}

describe('P1 control message contracts', () => {
  beforeEach(() => {
    browserMock.tabs.query.mockReset();
    browserMock.tabs.sendMessage.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts only strict, current, correlated page-bypass requests and responses', () => {
    const request = createTemporaryPageBypassRequest(PAGE_URL, 'pause');
    const response = pageSuccess(request, 3);

    expect(isTemporaryPageBypassRequest(request)).toBe(true);
    expect(isTemporaryPageBypassRequest({ ...request, extra: true })).toBe(false);
    expect(isTemporaryPageBypassRequest({ ...request, source: 'foreign' })).toBe(false);
    expect(isTemporaryPageBypassRequest({ ...request, expectedUrl: 'https://example.com/' })).toBe(false);
    expect(isTemporaryPageBypassRequest({ ...request, expiresAt: Date.now() - 1 })).toBe(false);
    expect(isTemporaryPageBypassResponse(response, request)).toBe(true);
    expect(isTemporaryPageBypassResponse({ ...response, correlationId: 'stale-correlation' }, request)).toBe(false);
    expect(isTemporaryPageBypassResponse({ ...response, source: 'foreign' }, request)).toBe(false);
    expect(isTemporaryPageBypassResponse({ ...response, extra: true }, request)).toBe(false);
  });

  it('fails page bypass closed for a subframe, wrong target, and concurrent navigation', async () => {
    const request = createTemporaryPageBypassRequest(PAGE_URL, 'pause');
    const setBypassEnabled = vi.fn();
    const disable = vi.fn(async () => 2);
    const resume = vi.fn(async () => undefined);

    const subframe = await executeTemporaryPageBypassRequest(request, {
      disable,
      getCurrentUrl: () => PAGE_URL,
      isTopFrame: false,
      resume,
      setBypassEnabled,
    });
    expect(subframe).toMatchObject({ ok: false, correlationId: request.correlationId });
    expect(disable).not.toHaveBeenCalled();

    const wrongTarget = await executeTemporaryPageBypassRequest(request, {
      disable,
      getCurrentUrl: () => OTHER_PAGE_URL,
      isTopFrame: true,
      resume,
      setBypassEnabled,
    });
    expect(wrongTarget).toMatchObject({ ok: false, correlationId: request.correlationId });
    expect(disable).not.toHaveBeenCalled();

    let currentUrl = PAGE_URL;
    disable.mockImplementationOnce(async () => {
      currentUrl = OTHER_PAGE_URL;
      return 2;
    });
    const navigated = await executeTemporaryPageBypassRequest(request, {
      disable,
      getCurrentUrl: () => currentUrl,
      isTopFrame: true,
      resume,
      setBypassEnabled,
    });
    expect(navigated).toMatchObject({ ok: false, correlationId: request.correlationId });
    expect(setBypassEnabled).toHaveBeenLastCalledWith(true);
  });

  it('sends page bypass only to the captured top frame and rejects stale responses', async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 12, url: PAGE_URL }]);
    browserMock.tabs.sendMessage.mockImplementation(async (_tabId, request) => ({
      ...pageSuccess(request, 4),
      correlationId: 'stale-correlation',
    }));

    const result = await setTemporaryPageBypassInActiveTab(true);

    expect(result).toMatchObject({ ok: false });
    expect(result.ok || result.error).toBeTruthy();
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
      12,
      expect.objectContaining({
        expectedUrl: PAGE_URL,
        frameScope: TEMPORARY_PAGE_BYPASS_FRAME_SCOPE,
        operation: 'pause',
        source: TEMPORARY_PAGE_BYPASS_SOURCE,
      }),
      { frameId: 0 },
    );
  });

  it('times out page bypass and ignores a late valid response', async () => {
    vi.useFakeTimers();
    browserMock.tabs.query.mockResolvedValue([{ id: 12, url: PAGE_URL }]);
    let capturedRequest: TemporaryPageBypassRequest | undefined;
    let resolveLate: ((value: unknown) => void) | undefined;
    browserMock.tabs.sendMessage.mockImplementation((_tabId, request) => {
      capturedRequest = request;
      return new Promise((resolve) => {
        resolveLate = resolve;
      });
    });

    const pending = setTemporaryPageBypassInActiveTab(true, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: 'Temporary page bypass timed out.' });

    resolveLate?.(pageSuccess(capturedRequest!));
    await Promise.resolve();
    expect(result).toMatchObject({ ok: false, error: 'Temporary page bypass timed out.' });
  });

  it('accepts only strict, current, correlated dashboard requests and responses', () => {
    const request = createDashboardRefreshRequest(DASHBOARD_URL);
    const response = dashboardSuccess(request, 2);

    expect(isDashboardRefreshRequest(request)).toBe(true);
    expect(isDashboardRefreshRequest({ ...request, extra: true })).toBe(false);
    expect(isDashboardRefreshRequest({ ...request, source: 'foreign' })).toBe(false);
    expect(isDashboardRefreshRequest({ ...request, expectedUrl: PAGE_URL })).toBe(false);
    expect(isDashboardRefreshRequest({ ...request, expiresAt: Date.now() - 1 })).toBe(false);
    expect(isDashboardRefreshResponse(response, request.correlationId)).toBe(true);
    expect(isDashboardRefreshResponse({ ...response, correlationId: 'stale-correlation' }, request.correlationId)).toBe(false);
    expect(isDashboardRefreshResponse({ ...response, source: 'foreign' }, request.correlationId)).toBe(false);
    expect(isDashboardRefreshResponse({ ...response, extra: true }, request.correlationId)).toBe(false);
  });

  it('refreshes only the captured top-frame dashboard and detects navigation during the click', () => {
    const request = createDashboardRefreshRequest(DASHBOARD_URL);
    const root = document.createElement('div');
    const visible = document.createElement('button');
    visible.dataset.action = 'refresh';
    const hidden = document.createElement('button');
    hidden.dataset.action = 'refresh';
    hidden.hidden = true;
    const visibleClick = vi.fn();
    const hiddenClick = vi.fn();
    visible.addEventListener('click', visibleClick);
    hidden.addEventListener('click', hiddenClick);
    root.append(visible, hidden);

    let currentUrl = DASHBOARD_URL;
    const success = executeDashboardRefreshRequest(request, {
      getCurrentUrl: () => currentUrl,
      isTopFrame: true,
      root,
    });
    expect(success).toMatchObject({ ok: true, refreshed: 1, correlationId: request.correlationId });
    expect(visibleClick).toHaveBeenCalledOnce();
    expect(hiddenClick).not.toHaveBeenCalled();

    currentUrl = DASHBOARD_URL;
    visible.addEventListener('click', () => {
      currentUrl = OTHER_DASHBOARD_URL;
    }, { once: true });
    const navigated = executeDashboardRefreshRequest(
      createDashboardRefreshRequest(DASHBOARD_URL),
      {
        getCurrentUrl: () => currentUrl,
        isTopFrame: true,
        root,
      },
    );
    expect(navigated.ok).toBe(false);
  });

  it('rejects wrong dashboard targets and stale target responses', async () => {
    const request = createDashboardRefreshRequest(DASHBOARD_URL);
    const wrong = executeDashboardRefreshRequest(request, {
      getCurrentUrl: () => OTHER_DASHBOARD_URL,
      isTopFrame: true,
      root: document,
    });
    expect(wrong).toMatchObject({ ok: false, correlationId: request.correlationId });

    browserMock.tabs.sendMessage.mockImplementation(async (_tabId, sent) => ({
      ...dashboardSuccess(sent, 2),
      correlationId: 'stale-correlation',
    }));
    const stale = await runDashboardRefreshInTarget({ tabId: 8, url: DASHBOARD_URL });
    expect(stale).toMatchObject({ ok: false });
  });

  it('times out dashboard refresh and ignores a late valid response', async () => {
    vi.useFakeTimers();
    let capturedRequest: DashboardRefreshRequest | undefined;
    let resolveLate: ((value: unknown) => void) | undefined;
    browserMock.tabs.sendMessage.mockImplementation((_tabId, request) => {
      capturedRequest = request;
      return new Promise((resolve) => {
        resolveLate = resolve;
      });
    });

    const pending = runDashboardRefreshInTarget(
      { tabId: 8, url: DASHBOARD_URL },
      1_000,
    );
    await vi.advanceTimersByTimeAsync(1_000);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: 'Dashboard refresh timed out.' });

    resolveLate?.(dashboardSuccess(capturedRequest!));
    await Promise.resolve();
    expect(result).toMatchObject({ ok: false, error: 'Dashboard refresh timed out.' });
  });

  it('keeps the content runtime independent from a disabled dashboard module entry', () => {
    const content = readFileSync(join('src', 'content-runtime.ts'), 'utf8');
    expect(content).not.toContain("modules/dashboard-portlet-refresher/module.entry");
    expect(content).toContain('executeDashboardRefreshRequest');
  });
});
