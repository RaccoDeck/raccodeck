// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtimeListeners = vi.hoisted(
  () => new Set<(message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => unknown>(),
);

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'test-extension-id',
    onMessage: {
      addListener: vi.fn((listener: (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => unknown) => {
        runtimeListeners.add(listener);
      }),
      removeListener: vi.fn((listener: (message: unknown, sender: unknown, sendResponse: (response: unknown) => void) => unknown) => {
        runtimeListeners.delete(listener);
      }),
    },
    sendMessage: vi.fn(),
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  SUITESCRIPT_CONTENT_SEARCH_FETCH_TIMEOUT_MS,
  SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES,
  SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH,
  SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE,
  SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
  SUITESCRIPT_CONTENT_SEARCH_SOURCE,
  SUITESCRIPT_CONTENT_SEARCH_START,
  SUITESCRIPT_CONTENT_SEARCH_STATUS,
  SUITESCRIPT_CONTENT_SEARCH_STOP,
  isSuiteScriptContentSearchRequest,
  isSuiteScriptContentSearchResponse,
  type SuiteScriptContentSearchRequest,
  type SuiteScriptContentSearchResponse,
  type SuiteScriptContentSearchStartRequest,
  type SuiteScriptContentSearchState,
} from '../src/core/messaging/suitescript-content-search';
import {
  disposeSuiteScriptContentSearchPanel,
  renderSuiteScriptContentSearchPanel,
} from '../src/modules/suitescript-content-search/secured-panel';
import {
  SuiteScriptContentSearchRuntime,
  buildSuiteScriptMediaUrl,
} from '../src/modules/suitescript-content-search/secured-runtime';
import {
  setupSuiteScriptContentSearchBackground,
} from '../src/modules/suitescript-content-search/module.entry';
import { suitescriptContentSearchManifest } from '../src/modules/suitescript-content-search/module.manifest';

const HOST = 'td3050000.app.netsuite.com';
const ORIGIN = `https://${HOST}`;
const PAGE_URL = `${ORIGIN}/app/common/scripting/script.nl?id=42`;
const CORRELATION_A = 'nsp_ss_search_aaaaaaaaaaaaaaaa';
const CORRELATION_B = 'nsp_ss_search_bbbbbbbbbbbbbbbb';
const SENDER = {
  frameId: 0,
  id: 'test-extension-id',
  tab: { id: 42, url: PAGE_URL },
  url: PAGE_URL,
};

function startRequest(
  overrides: Partial<SuiteScriptContentSearchStartRequest> = {},
): SuiteScriptContentSearchStartRequest {
  return {
    baseUrl: ORIGIN,
    correlationId: CORRELATION_A,
    files: [{ id: '123', name: 'File 123' }],
    query: 'needle',
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_SOURCE,
    type: SUITESCRIPT_CONTENT_SEARCH_START,
    ...overrides,
  };
}

function operationRequest(
  type: typeof SUITESCRIPT_CONTENT_SEARCH_STATUS | typeof SUITESCRIPT_CONTENT_SEARCH_STOP,
  correlationId = CORRELATION_A,
): SuiteScriptContentSearchRequest {
  return {
    correlationId,
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_SOURCE,
    type,
  };
}

function responseFor(
  request: SuiteScriptContentSearchRequest,
  state?: SuiteScriptContentSearchState,
): SuiteScriptContentSearchResponse {
  return {
    correlationId: request.correlationId,
    ok: true,
    schemaVersion: SUITESCRIPT_CONTENT_SEARCH_SCHEMA_VERSION,
    source: SUITESCRIPT_CONTENT_SEARCH_RESPONSE_SOURCE,
    ...(state ? { state } : {}),
  };
}

function responseAt(url: string, text: string, headers?: Record<string, string>): Response {
  const response = new Response(text, { status: 200, headers });
  Object.defineProperty(response, 'url', { configurable: true, value: url });
  return response;
}

async function waitForFetch(fetcher: ReturnType<typeof vi.fn>, count: number): Promise<void> {
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(count));
}

function setNetSuiteLocation(): void {
  window.location.href = PAGE_URL;
}

describe('SuiteScript Content Search P0 boundary', () => {
  beforeEach(async () => {
    vi.useRealTimers();
    runtimeListeners.clear();
    browserMock.runtime.onMessage.addListener.mockClear();
    browserMock.runtime.onMessage.removeListener.mockClear();
    browserMock.runtime.sendMessage.mockReset();
    document.body.textContent = '';
    setNetSuiteLocation();
    await disposeSuiteScriptContentSearchPanel();
  });

  it('accepts only exact, bounded, correlated NetSuite HTTPS request schemas', () => {
    const valid = startRequest();
    expect(isSuiteScriptContentSearchRequest(valid)).toBe(true);
    expect(isSuiteScriptContentSearchRequest({ ...valid, source: 'forged' })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, schemaVersion: 2 })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, correlationId: 'short' })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, baseUrl: `http://${HOST}` })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, baseUrl: 'https://example.com' })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, baseUrl: `${ORIGIN}/app/center/card.nl` })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, files: [{ id: '1&x=2', name: 'bad' }] })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, files: [{ id: '0', name: 'bad' }] })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, query: '' })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({
      ...valid,
      query: 'x'.repeat(SUITESCRIPT_CONTENT_SEARCH_MAX_QUERY_LENGTH + 1),
    })).toBe(false);
    expect(isSuiteScriptContentSearchRequest({ ...valid, confirmationPhrase: 'SEARCH' })).toBe(false);

    expect(buildSuiteScriptMediaUrl(ORIGIN, '123')?.href).toBe(
      `${ORIGIN}/core/media/media.nl?id=123&_xt=.js`,
    );
    expect(buildSuiteScriptMediaUrl('https://example.com', '123')).toBeUndefined();
    expect(buildSuiteScriptMediaUrl(`http://${HOST}`, '123')).toBeUndefined();
    expect(buildSuiteScriptMediaUrl(ORIGIN, '123&redirect=https://evil.test')).toBeUndefined();
  });

  it('declares explicit shell support and content lifecycle requirements', () => {
    expect(suitescriptContentSearchManifest.uiSupport).toEqual({
      classic: 'supported',
      next: 'needs-uat',
      redwood: 'supported',
    });
    expect(suitescriptContentSearchManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('renders the secured panel entirely in its owner document', async () => {
    document.body.innerHTML = '<iframe id="panel"></iframe>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    const scope = new LifecycleScope();

    await renderSuiteScriptContentSearchPanel(container, { scope, url: PAGE_URL });

    expect(panelDocument.querySelector('[data-nsp-suitescript-content-search]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-suitescript-content-search]')).toBeNull();
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
    await scope.dispose();
  });

  it('rejects spoofed extension, frame, host, origin and correlation before fetching', async () => {
    const fetcher = vi.fn();
    const scope = new LifecycleScope();
    const runtime = new SuiteScriptContentSearchRuntime(scope, 'test-extension-id', fetcher);

    const forgedExtension = await runtime.handleMessage(
      startRequest(),
      { ...SENDER, id: 'evil-extension' },
    );
    const forgedFrame = await runtime.handleMessage(
      startRequest(),
      { ...SENDER, frameId: 9 },
    );
    const forgedHost = await runtime.handleMessage(
      startRequest(),
      {
        ...SENDER,
        tab: { id: 42, url: 'https://example.com/app/common/scripting/script.nl' },
        url: 'https://example.com/app/common/scripting/script.nl',
      },
    );
    const forgedOrigin = await runtime.handleMessage(
      startRequest({ baseUrl: 'https://1234567.app.netsuite.com' }),
      SENDER,
    );

    expect([forgedExtension, forgedFrame, forgedHost, forgedOrigin].every((item) => !item.ok)).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();

    const accepted = await runtime.handleMessage(startRequest(), SENDER);
    expect(accepted.ok).toBe(true);
    const wrongCorrelation = await runtime.handleMessage(
      operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS, CORRELATION_B),
      SENDER,
    );
    const wrongTab = await runtime.handleMessage(
      operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS),
      { ...SENDER, tab: { ...SENDER.tab, id: 84 } },
    );
    expect(wrongCorrelation.ok).toBe(false);
    expect(wrongTab.ok).toBe(false);
    await scope.dispose();
  });

  it('uses a same-origin credentialed fetch and bounds response content', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      responseAt(String(input), 'first\nconst needle = true;\nlast'),
    );
    const scope = new LifecycleScope();
    const runtime = new SuiteScriptContentSearchRuntime(scope, 'test-extension-id', fetcher);

    await runtime.handleMessage(startRequest(), SENDER);
    await waitForFetch(fetcher, 1);
    await vi.waitFor(async () => {
      const status = await runtime.handleMessage(
        operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS),
        SENDER,
      );
      expect(status.ok && status.state?.results).toEqual([
        {
          file: { id: '123', name: 'File 123' },
          line: 2,
          matchText: 'const needle = true;',
        },
      ]);
    });

    expect(fetcher).toHaveBeenCalledWith(
      new URL(`${ORIGIN}/core/media/media.nl?id=123&_xt=.js`),
      expect.objectContaining({
        cache: 'no-store',
        credentials: 'include',
        redirect: 'error',
        signal: expect.any(AbortSignal),
      }),
    );

    const oversizedFetcher = vi.fn(async (input: RequestInfo | URL) =>
      responseAt(String(input), 'needle', {
        'content-length': String(SUITESCRIPT_CONTENT_SEARCH_MAX_FILE_BYTES + 1),
      }),
    );
    const oversizedScope = new LifecycleScope();
    const oversizedRuntime = new SuiteScriptContentSearchRuntime(
      oversizedScope,
      'test-extension-id',
      oversizedFetcher,
    );
    await oversizedRuntime.handleMessage(startRequest(), SENDER);
    await waitForFetch(oversizedFetcher, 1);
    const oversizedStatus = await oversizedRuntime.handleMessage(
      operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS),
      SENDER,
    );
    expect(oversizedStatus.ok && oversizedStatus.state?.results).toEqual([]);

    await scope.dispose();
    await oversizedScope.dispose();
  });

  it('discards cross-origin responses and late results from a superseded navigation job', async () => {
    let resolveOld:
      | ((response: Response) => void)
      | undefined;
    const fetcher = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {
        resolveOld = resolve;
      }))
      .mockImplementationOnce(async (input: RequestInfo | URL) =>
        responseAt(String(input), 'const needle = "new";'),
      );
    const scope = new LifecycleScope();
    const runtime = new SuiteScriptContentSearchRuntime(scope, 'test-extension-id', fetcher);

    await runtime.handleMessage(startRequest(), SENDER);
    await waitForFetch(fetcher, 1);
    await runtime.handleMessage(
      startRequest({
        correlationId: CORRELATION_B,
        files: [{ id: '456', name: 'File 456' }],
      }),
      SENDER,
    );
    await waitForFetch(fetcher, 2);
    resolveOld?.(
      responseAt(
        `${ORIGIN}/core/media/media.nl?id=123&_xt=.js`,
        'const needle = "old";',
      ),
    );

    await vi.waitFor(async () => {
      const status = await runtime.handleMessage(
        operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS, CORRELATION_B),
        SENDER,
      );
      expect(status.ok && status.state?.results.map((result) => result.file.id)).toEqual(['456']);
      expect(status.ok && status.state?.results[0]?.matchText).toContain('"new"');
    });

    const crossOriginFetcher = vi.fn(async () =>
      responseAt(
        'https://example.com/core/media/media.nl?id=123&_xt=.js',
        'needle from attacker',
      ),
    );
    const crossOriginScope = new LifecycleScope();
    const crossOriginRuntime = new SuiteScriptContentSearchRuntime(
      crossOriginScope,
      'test-extension-id',
      crossOriginFetcher,
    );
    await crossOriginRuntime.handleMessage(startRequest(), SENDER);
    await waitForFetch(crossOriginFetcher, 1);
    const crossOriginStatus = await crossOriginRuntime.handleMessage(
      operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS),
      SENDER,
    );
    expect(crossOriginStatus.ok && crossOriginStatus.state?.results).toEqual([]);

    await scope.dispose();
    await crossOriginScope.dispose();
  });

  it('aborts a stalled file on timeout and clears background work on scope disposal', async () => {
    vi.useFakeTimers();
    try {
      let requestSignal: AbortSignal | undefined;
      const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        requestSignal = init?.signal as AbortSignal;
        return new Promise<Response>((_resolve, reject) => {
          requestSignal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      });
      const scope = new LifecycleScope();
      const runtime = new SuiteScriptContentSearchRuntime(scope, 'test-extension-id', fetcher);
      await runtime.handleMessage(startRequest(), SENDER);
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(requestSignal?.aborted).toBe(false);

      await vi.advanceTimersByTimeAsync(SUITESCRIPT_CONTENT_SEARCH_FETCH_TIMEOUT_MS);
      expect(requestSignal?.aborted).toBe(true);
      await scope.dispose();
      expect(runtime.disposed).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    '<img src=x onerror=alert(1)> needle',
    '<svg/onload=alert(document.domain)> needle',
    '</code><script>globalThis.pwned=true</script> needle',
  ])('renders NetSuite file content as inert text: %s', async (payload) => {
    browserMock.runtime.sendMessage.mockImplementation(
      async (request: SuiteScriptContentSearchRequest) => {
        if (request.type === SUITESCRIPT_CONTENT_SEARCH_STATUS) {
          return responseFor(request, {
            currentIndex: 1,
            files: [{ id: '123', name: '<img src=x onerror=alert(1)>' }],
            isComplete: true,
            isSearching: false,
            results: [{
              file: { id: '123', name: '<img src=x onerror=alert(1)>' },
              line: 1,
              matchText: payload,
            }],
          });
        }
        return responseFor(request);
      },
    );
    const parentScope = new LifecycleScope();
    const container = document.createElement('div');
    document.body.append(container);
    await renderSuiteScriptContentSearchPanel(container, {
      scope: parentScope,
      url: PAGE_URL,
    });

    const inputs = container.querySelectorAll<HTMLInputElement>('input');
    inputs[0].value = 'needle';
    inputs[1].value = '123';
    container.querySelector<HTMLButtonElement>('button')?.click();
    await vi.waitFor(() => expect(container.textContent).toContain(payload));

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect((globalThis as { pwned?: boolean }).pwned).toBeUndefined();
    await parentScope.dispose();
  });

  it('rejects malformed or wrongly correlated background response envelopes in the panel', async () => {
    browserMock.runtime.sendMessage.mockImplementation(
      async (request: SuiteScriptContentSearchRequest) => ({
        ...responseFor(request),
        correlationId: CORRELATION_B,
        extra: '<script>alert(1)</script>',
      }),
    );
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    await renderSuiteScriptContentSearchPanel(container, { scope, url: PAGE_URL });

    const inputs = container.querySelectorAll<HTMLInputElement>('input');
    inputs[0].value = 'needle';
    inputs[1].value = '123';
    container.querySelector<HTMLButtonElement>('button')?.click();

    await vi.waitFor(() => {
      expect(container.textContent).toContain('returned an invalid response');
    });
    expect(container.querySelector('script')).toBeNull();
    await scope.dispose();
  });

  it('ignores unrelated extension messages instead of racing their response listeners', async () => {
    const scope = new LifecycleScope();
    setupSuiteScriptContentSearchBackground(scope);
    const listener = [...runtimeListeners][0];
    const sendResponse = vi.fn();

    expect(listener?.(
      { type: 'nsp:feature-action', featureId: 'command-palette' },
      SENDER,
      sendResponse,
    )).toBeUndefined();
    await Promise.resolve();
    expect(sendResponse).not.toHaveBeenCalled();

    await scope.dispose();
  });

  it('reconciles ten panel and background cycles without duplicate DOM, listeners or timers', async () => {
    browserMock.runtime.sendMessage.mockImplementation(
      async (request: SuiteScriptContentSearchRequest) => responseFor(request),
    );
    const container = document.createElement('div');
    document.body.append(container);
    let lastScope: LifecycleScope | undefined;
    let detachedButton: HTMLButtonElement | undefined;

    for (let cycle = 0; cycle < 10; cycle += 1) {
      const scope = new LifecycleScope();
      await renderSuiteScriptContentSearchPanel(container, { scope, url: PAGE_URL });
      if (cycle === 0) detachedButton = container.querySelector('button') ?? undefined;
      expect(container.querySelectorAll('[data-nsp-suitescript-content-search]')).toHaveLength(1);
      await lastScope?.dispose();
      lastScope = scope;

      const backgroundScope = new LifecycleScope();
      setupSuiteScriptContentSearchBackground(backgroundScope);
      expect(runtimeListeners.size).toBe(1);
      await backgroundScope.dispose();
      expect(runtimeListeners.size).toBe(0);
    }

    detachedButton?.click();
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();

    const liveInputs = container.querySelectorAll<HTMLInputElement>('input');
    liveInputs[0].value = 'needle';
    liveInputs[1].value = '123';
    container.querySelector<HTMLButtonElement>('button')?.click();
    await vi.waitFor(() => expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1));

    await lastScope?.dispose();
    expect(container.querySelector('[data-nsp-suitescript-content-search]')).toBeNull();
    expect(runtimeListeners.size).toBe(0);
  });

  it('validates the response schema independently of the UI', () => {
    const request = operationRequest(SUITESCRIPT_CONTENT_SEARCH_STATUS);
    const valid = responseFor(request, {
      currentIndex: 0,
      files: [],
      isComplete: false,
      isSearching: false,
      results: [],
    });
    expect(isSuiteScriptContentSearchResponse(valid, CORRELATION_A)).toBe(true);
    expect(isSuiteScriptContentSearchResponse({ ...valid, correlationId: CORRELATION_B }, CORRELATION_A)).toBe(false);
    expect(isSuiteScriptContentSearchResponse({ ...valid, extra: true }, CORRELATION_A)).toBe(false);
    expect(isSuiteScriptContentSearchResponse({
      ...valid,
      state: { ...(valid as any).state, results: [{ file: { id: '1', name: 'x' }, line: 1, matchText: 'x', html: '<img>' }] },
    }, CORRELATION_A)).toBe(false);
  });
});
