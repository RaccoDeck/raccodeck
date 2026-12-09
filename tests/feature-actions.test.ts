import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  tabs: {
    query: vi.fn(),
    sendMessage: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  FEATURE_ACTION_MESSAGE,
  FEATURE_ACTION_MESSAGE_VERSION,
  getActiveFeatureActionTarget,
  isFeatureActionRequest,
  isFeatureActionResponse,
  runFeatureActionInTarget,
} from '../src/core/messaging/feature-actions';

const NETSUITE_URL =
  'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79&e=T';

function request(overrides: Record<string, unknown> = {}) {
  return {
    expectedUrl: NETSUITE_URL,
    expiresAt: Date.now() + 15_000,
    featureId: 'record-inspector',
    requestId: 'request_12345678',
    source: 'popup',
    type: FEATURE_ACTION_MESSAGE,
    version: FEATURE_ACTION_MESSAGE_VERSION,
    ...overrides,
  };
}

describe('feature action messaging', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('accepts only a strict, versioned, correlated NetSuite launch envelope', () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    try {
      expect(isFeatureActionRequest(request())).toBe(true);
      expect(isFeatureActionRequest(request({ extra: true }))).toBe(false);
      expect(isFeatureActionRequest(request({ version: 1 }))).toBe(false);
      expect(isFeatureActionRequest(request({ featureId: '__proto__' }))).toBe(false);
      expect(isFeatureActionRequest(request({ expiresAt: undefined }))).toBe(false);
      expect(isFeatureActionRequest(request({ expiresAt: Number.NaN }))).toBe(false);
      expect(isFeatureActionRequest(request({ expiresAt: Date.now() + 60_001 }))).toBe(false);
      expect(isFeatureActionRequest(request({ expectedUrl: 'https://example.com/' }))).toBe(false);
      expect(isFeatureActionRequest(request({ expectedUrl: 'http://td3050000.app.netsuite.com/' }))).toBe(false);
      expect(isFeatureActionRequest(new Date())).toBe(false);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('accepts only correlated success and bounded failure responses', () => {
    expect(isFeatureActionResponse({ ok: true, requestId: 'request_12345678' }, 'request_12345678')).toBe(true);
    expect(isFeatureActionResponse({ ok: true, error: 'unexpected', requestId: 'request_12345678' })).toBe(false);
    expect(isFeatureActionResponse({ ok: false, requestId: 'request_12345678' })).toBe(false);
    expect(isFeatureActionResponse({ ok: false, error: '', requestId: 'request_12345678' })).toBe(false);
    expect(isFeatureActionResponse({ ok: false, error: 'x'.repeat(501), requestId: 'request_12345678' })).toBe(false);
    expect(isFeatureActionResponse({ ok: false, error: 'failed', requestId: 'request_12345678' }, 'other_request_123')).toBe(false);
  });
  it('sends to the captured tab and verifies response correlation', async () => {
    browserMock.tabs.sendMessage.mockImplementation(
      async (_tabId: number, message: { requestId: string }) => ({
        ok: true,
        requestId: message.requestId,
      }),
    );

    const response = await runFeatureActionInTarget(
      { tabId: 42, url: NETSUITE_URL },
      'record-inspector',
      { activateIfDisabled: true, source: 'sidepanel' },
    );

    expect(response.ok).toBe(true);
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        activateIfDisabled: true,
        expectedUrl: NETSUITE_URL,
        expiresAt: expect.any(Number),
        featureId: 'record-inspector',
        source: 'sidepanel',
        type: FEATURE_ACTION_MESSAGE,
        version: FEATURE_ACTION_MESSAGE_VERSION,
      }),
      { frameId: 0 },
    );
  });

  it('rejects stale or malformed responses and invalid captured targets', async () => {
    browserMock.tabs.sendMessage.mockResolvedValue({
      ok: true,
      requestId: 'different_request_123',
    });

    await expect(
      runFeatureActionInTarget(
        { tabId: 42, url: NETSUITE_URL },
        'record-inspector',
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: 'Feature launch returned an invalid or stale response.',
    });

    await expect(
      runFeatureActionInTarget(
        { tabId: 42, url: 'https://example.com/' },
        'record-inspector',
      ),
    ).resolves.toMatchObject({
      ok: false,
      error: 'The captured NetSuite tab target is invalid.',
    });
  });

  it('expires delayed requests at the same deadline sent to the content script', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-30T12:00:00.000Z'));
    browserMock.tabs.sendMessage.mockImplementation(
      () => new Promise(() => undefined),
    );

    try {
      const responsePromise = runFeatureActionInTarget(
        { tabId: 42, url: NETSUITE_URL },
        'record-inspector',
        { timeoutMs: 1_000 },
      );
      const sentRequest = browserMock.tabs.sendMessage.mock.calls[0]?.[1] as {
        expiresAt: number;
      };
      expect(sentRequest.expiresAt).toBe(Date.now() + 1_000);

      await vi.advanceTimersByTimeAsync(1_000);
      await expect(responsePromise).resolves.toMatchObject({
        ok: false,
        error: 'Feature launch timed out.',
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it('captures only an active HTTPS NetSuite tab', async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 42, url: NETSUITE_URL },
    ]);
    await expect(getActiveFeatureActionTarget()).resolves.toEqual({
      tabId: 42,
      url: NETSUITE_URL,
    });

    browserMock.tabs.query.mockResolvedValue([
      { id: 42, url: 'https://example.com/' },
    ]);
    await expect(getActiveFeatureActionTarget()).resolves.toBeUndefined();
  });
});
