import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  CONTENT_SCRIPT_HEALTH_MESSAGE,
  CONTENT_SCRIPT_HEALTH_VERSION,
  CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE,
  CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION,
  PACKAGED_CONTENT_SCRIPT_FILE,
  buildContentScriptHealthResponse,
  ensureContentScriptInCompletedNextWrapper,
  isContentScriptHealthRequest,
  isContentScriptWrapperFrameReadyMessage,
  isNextEmbeddedClassicWrapperUrl,
  reinjectContentScriptIntoOpenNetSuiteTabs,
  type ContentScriptReinjectionBrowserApi,
} from '../src/core/browser/content-script-reinjection';
import { NETSUITE_MATCH_PATTERNS } from '../src/core/netsuite/hosts';

function chromeApi(
  overrides: Partial<ContentScriptReinjectionBrowserApi> = {},
): ContentScriptReinjectionBrowserApi {
  return {
    runtime: {
      getManifest: () => ({ manifest_version: 3 }),
      getURL: (path) => 'chrome-extension://extension-id/' + path,
    },
    scripting: {
      executeScript: vi.fn(async () => undefined),
    },
    tabs: {
      query: vi.fn(async () => []),
    },
    ...overrides,
  };
}

describe('installed content script reinjection', () => {
  it('strictly validates the top-frame health contract', () => {
    const request = {
      expectedUrl: 'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=1823',
      type: CONTENT_SCRIPT_HEALTH_MESSAGE,
      version: CONTENT_SCRIPT_HEALTH_VERSION,
    } as const;

    expect(isContentScriptHealthRequest(request)).toBe(true);
    expect(isContentScriptHealthRequest({ ...request, extra: true })).toBe(false);
    expect(buildContentScriptHealthResponse(request, request.expectedUrl, true)).toEqual({
      ok: true,
      type: CONTENT_SCRIPT_HEALTH_MESSAGE,
      url: request.expectedUrl,
      version: CONTENT_SCRIPT_HEALTH_VERSION,
    });
    expect(buildContentScriptHealthResponse(request, request.expectedUrl + '&e=T', true)).toBeUndefined();
    expect(buildContentScriptHealthResponse(request, request.expectedUrl, false)).toBeUndefined();
  });

  it('strictly validates the wrapper child-frame readiness signal', () => {
    const message = {
      type: CONTENT_SCRIPT_WRAPPER_FRAME_READY_MESSAGE,
      version: CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION,
    } as const;

    expect(isContentScriptWrapperFrameReadyMessage(message)).toBe(true);
    expect(isContentScriptWrapperFrameReadyMessage({ ...message, extra: true }))
      .toBe(false);
    expect(isContentScriptWrapperFrameReadyMessage({
      ...message,
      version: CONTENT_SCRIPT_WRAPPER_FRAME_READY_VERSION + 1,
    })).toBe(false);
  });

  it('recognizes only exact NetSuite Next embedded Classic wrapper routes', () => {
    expect(isNextEmbeddedClassicWrapperUrl(
      'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=1823',
    )).toBe(true);
    expect(isNextEmbeddedClassicWrapperUrl(
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
    )).toBe(false);
    expect(isNextEmbeddedClassicWrapperUrl(
      'https://example.com/next/app/common/search/search.nl?id=1823',
    )).toBe(false);
  });

  it('keeps an active Next wrapper content script and reinjects only a missing receiver', async () => {
    const url = 'https://td3050000.app.netsuite.com/next/app/common/search/search.nl?id=1823';
    const executeScript = vi.fn(async () => undefined);
    const activeSendMessage = vi.fn(async () => ({
      ok: true,
      type: CONTENT_SCRIPT_HEALTH_MESSAGE,
      url,
      version: CONTENT_SCRIPT_HEALTH_VERSION,
    }));
    const activeApi = chromeApi({
      scripting: { executeScript },
      tabs: { query: vi.fn(async () => []), sendMessage: activeSendMessage },
    });

    await expect(ensureContentScriptInCompletedNextWrapper({ id: 31, url }, activeApi))
      .resolves.toBe('active');
    expect(activeSendMessage).toHaveBeenCalledWith(31, expect.objectContaining({
      expectedUrl: url,
      type: CONTENT_SCRIPT_HEALTH_MESSAGE,
    }), { frameId: 0 });
    expect(executeScript).not.toHaveBeenCalled();

    const missingReceiver = vi.fn(async () => {
      throw new Error('Could not establish connection. Receiving end does not exist.');
    });
    const missingApi = chromeApi({
      scripting: { executeScript },
      tabs: { query: vi.fn(async () => []), sendMessage: missingReceiver },
    });
    await expect(ensureContentScriptInCompletedNextWrapper({ id: 31, url }, missingApi))
      .resolves.toBe('injected');
    expect(executeScript).toHaveBeenCalledWith({
      files: [PACKAGED_CONTENT_SCRIPT_FILE],
      injectImmediately: true,
      target: { tabId: 31 },
      world: 'ISOLATED',
    });
  });

  it('does not probe or inject ordinary Next routes or non-NetSuite pages', async () => {
    const executeScript = vi.fn(async () => undefined);
    const sendMessage = vi.fn(async () => undefined);
    const api = chromeApi({
      scripting: { executeScript },
      tabs: { query: vi.fn(async () => []), sendMessage },
    });

    await expect(ensureContentScriptInCompletedNextWrapper({
      id: 32,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    }, api)).resolves.toBe('skipped');
    await expect(ensureContentScriptInCompletedNextWrapper({
      id: 33,
      url: 'https://example.com/next/app/common/search/search.nl?id=1823',
    }, api)).resolves.toBe('skipped');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('is a no-op when the runtime identity methods are incomplete', async () => {
    const executeScript = vi.fn(async () => undefined);
    const query = vi.fn(async () => []);

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      runtime: {
        getManifest: () => ({ manifest_version: 3 }),
      },
      scripting: { executeScript },
      tabs: { query },
    }))).resolves.toEqual({
      attemptedTabIds: [],
      failedTabIds: [],
      injectedTabIds: [],
    });
    expect(query).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('is a no-op when the runtime identity probe throws', async () => {
    const executeScript = vi.fn(async () => undefined);
    const query = vi.fn(async () => []);

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      runtime: {
        getManifest: () => {
          throw new Error('extension context invalidated');
        },
        getURL: (path) => 'chrome-extension://extension-id/' + path,
      },
      scripting: { executeScript },
      tabs: { query },
    }))).resolves.toEqual({
      attemptedTabIds: [],
      failedTabIds: [],
      injectedTabIds: [],
    });
    expect(query).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('is a no-op when the scripting API is absent', async () => {
    const query = vi.fn(async () => []);

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      scripting: undefined,
      tabs: { query },
    }))).resolves.toEqual({
      attemptedTabIds: [],
      failedTabIds: [],
      injectedTabIds: [],
    });
    expect(query).not.toHaveBeenCalled();
  });

  it('does not run in Firefox even if a scripting-shaped API is exposed', async () => {
    const executeScript = vi.fn(async () => undefined);
    const query = vi.fn(async () => []);

    await reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      runtime: {
        getManifest: () => ({ manifest_version: 3 }),
        getURL: (path) => 'moz-extension://extension-id/' + path,
      },
      scripting: { executeScript },
      tabs: { query },
    }));

    expect(query).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('queries only configured NetSuite hosts and injects the packaged file in the top frame', async () => {
    const executeScript = vi.fn(async () => undefined);
    const query = vi.fn(async () => [
      { id: 7, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      { id: 7, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      { id: 8, url: 'https://example.com/app/center/card.nl' },
      { id: 9 },
      { id: -1, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
      { id: Number.MAX_SAFE_INTEGER + 1, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
    ]);

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      scripting: { executeScript },
      tabs: { query },
    }))).resolves.toEqual({
      attemptedTabIds: [7],
      failedTabIds: [],
      injectedTabIds: [7],
    });

    expect(query).toHaveBeenCalledWith({
      discarded: false,
      url: [...NETSUITE_MATCH_PATTERNS],
    });
    expect(executeScript).toHaveBeenCalledWith({
      files: [PACKAGED_CONTENT_SCRIPT_FILE],
      injectImmediately: true,
      target: { tabId: 7 },
      world: 'ISOLATED',
    });
  });

  it('never targets sandboxed descendant frames during reload recovery', async () => {
    const executeScript = vi.fn(async () => undefined);

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      scripting: { executeScript },
      tabs: {
        query: async () => [{
          id: 11,
          url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=79',
        }],
      },
    }))).resolves.toEqual({
      attemptedTabIds: [11],
      failedTabIds: [],
      injectedTabIds: [11],
    });

    expect(executeScript).toHaveBeenCalledOnce();
    expect(executeScript).toHaveBeenCalledWith({
      files: [PACKAGED_CONTENT_SCRIPT_FILE],
      injectImmediately: true,
      target: { tabId: 11 },
      world: 'ISOLATED',
    });
    expect(executeScript).not.toHaveBeenCalledWith(expect.objectContaining({
      target: expect.objectContaining({ allFrames: true }),
    }));
  });

  it('isolates a top-frame injection failure to its tab', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const executeScript = vi.fn(async (details) => {
      if (details.target.tabId === 13) {
        throw new Error('top frame failed');
      }
    });

    await expect(reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      scripting: { executeScript },
      tabs: {
        query: async () => [
          { id: 13, url: 'https://td3050000.app.netsuite.com/app/center/card.nl' },
          { id: 14, url: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1' },
        ],
      },
    }))).resolves.toEqual({
      attemptedTabIds: [13, 14],
      failedTabIds: [13],
      injectedTabIds: [14],
    });

    expect(executeScript).toHaveBeenCalledWith(expect.objectContaining({
      target: { tabId: 14 },
    }));
    expect(executeScript).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(
      '[background] content script reinjection failed for NetSuite tab',
      13,
      expect.any(Error),
    );
    warn.mockRestore();
  });

  it('preserves the native receiver for tabs and scripting methods', async () => {
    const receiverChecks: boolean[] = [];
    const runtime = {
      getManifest(this: unknown) {
        receiverChecks.push(this === runtime);
        return { manifest_version: 3 };
      },
      getURL(this: unknown, path: string) {
        receiverChecks.push(this === runtime);
        return 'chrome-extension://extension-id/' + path;
      },
    };
    const scripting = {
      async executeScript(this: unknown) {
        receiverChecks.push(this === scripting);
      },
    };
    const tabs = {
      async query(this: unknown) {
        receiverChecks.push(this === tabs);
        return [{
          id: 21,
          url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
        }];
      },
    };

    await reinjectContentScriptIntoOpenNetSuiteTabs(chromeApi({
      runtime,
      scripting,
      tabs,
    }));

    expect(receiverChecks).toEqual([true, true, true, true]);
  });

  it('keeps the background integration file-based and install/update-only', () => {
    const backgroundSource = readFileSync(join('entrypoints', 'background.ts'), 'utf8');
    const reinjectionSource = readFileSync(
      join('src', 'core', 'browser', 'content-script-reinjection.ts'),
      'utf8',
    );

    expect(backgroundSource).toContain('reinjectContentScriptIntoOpenNetSuiteTabs()');
    expect(backgroundSource).toContain('ensureContentScriptInCompletedNextWrapper');
    expect(backgroundSource).toContain("changeInfo.status === 'complete'");
    expect(backgroundSource).toContain("typeof changeInfo.title === 'string'");
    expect(backgroundSource).toContain('isContentScriptWrapperFrameReadyMessage');
    expect(backgroundSource).toContain('sender.frameId > 0');
    expect(backgroundSource).toContain('nextWrapperContentRecovery.get(tabId)');
    expect(backgroundSource).toContain('currentTab.url !== expectedUrl');
    expect(backgroundSource).toContain('browser.tabs.onRemoved.addListener');
    expect(backgroundSource).not.toContain('nextWrapperRecoveryTimers');
    expect(backgroundSource).toMatch(
      /details\.reason === 'install'\s*\|\| details\.reason === 'update'/,
    );
    expect(reinjectionSource).toContain('files: [PACKAGED_CONTENT_SCRIPT_FILE]');
    expect(reinjectionSource).toContain("world: 'ISOLATED'");
    expect(reinjectionSource).toContain('injectImmediately: true');
    expect(reinjectionSource).not.toContain('allFrames');
    expect(reinjectionSource).not.toContain('tabs.reload');
    expect(reinjectionSource).not.toMatch(/\bfunc\s*:/);
  });
});
