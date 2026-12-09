// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
  resolveNetSuiteUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';

const beginAudit = vi.hoisted(() => vi.fn(async (input: Record<string, unknown>) => ({
  ...input,
  id: 'suitelet-intent',
  status: 'intent-recorded',
})));
const authorizeAudit = vi.hoisted(() => vi.fn(async (intent: Record<string, unknown>, authorization?: { result?: string }) => ({
  ...intent,
  result: authorization?.result,
  status: 'delegation-authorized',
})));
const completeAudit = vi.hoisted(() => vi.fn(async (
  _intent: Record<string, unknown>,
  _outcome: Record<string, unknown>,
) => undefined));
const downloadTextFile = vi.hoisted(() => vi.fn());

vi.mock('wxt/browser', () => ({
  browser: {
    i18n: { getMessage: vi.fn(() => '') },
    storage: { local: { get: vi.fn(async () => ({})), set: vi.fn(async () => undefined) } },
  },
}));
vi.mock('../src/core/export/download', () => ({ downloadTextFile }));
vi.mock('../src/core/storage/write-power-mode', () => ({
  authorizeHighRiskDelegation: authorizeAudit,
  beginHighRiskAction: beginAudit,
  completeHighRiskAction: completeAudit,
  makeAuditValuePreview: (value: unknown) => String(value ?? '').slice(0, 64),
}));

import suiteletContextPanel, {
  buildSuiteletClearDeployLogsUrl,
  buildSuiteletContextReport,
  buildDerivedSuiteletRecordLinks,
  collectLegacyCompatibleSuiteletRecordLinks,
  collectSuiteletRecordLinks,
  collectVisibleSuiteletRecordLinks,
  buildSuiteletPreviewJsonDownload,
  getSuiteletContextResolutionPayload,
  getSafeSuiteletResponseHeaders,
  buildSuiteletPreviewDownload,
  isSameOriginHostingPreview,
  isSuiteletRecordLinkSafe,
  previewCurrentSuiteletEndpoint,
  readSuiteletPreviewBody,
  renderSuiteletContextPanel,
  resolveSuiteletRecordLinks,
  SUITELET_PREVIEW_LIMIT,
} from '../src/modules/suitelet-context-panel/module.entry';
import { suiteletContextPanelManifest } from '../src/modules/suitelet-context-panel/module.manifest';
import suiteletActions from '../src/modules/suitelet-actions/module.entry';
import { suiteletActionsManifest } from '../src/modules/suitelet-actions/module.manifest';

const endpoint = 'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo&customer=312';

function renderLiveSuitelet(container: HTMLElement): LifecycleScope {
  const scope = new LifecycleScope();
  if (!container.isConnected) document.body.append(container);
  renderSuiteletContextPanel(container, { scope, url: endpoint });
  return scope;
}

function createCommandFrame(initialUrl = 'about:blank', onNavigate?: (url: string) => void): HTMLIFrameElement {
  const frame = document.createElement('iframe');
  frame.id = 'server_commands';
  let delegatedUrl = initialUrl;
  Object.defineProperty(frame, 'src', {
    configurable: true,
    get: () => delegatedUrl,
    set: (value: string) => {
      onNavigate?.(value);
      delegatedUrl = new URL(value, endpoint).toString();
    },
  });
  return frame;
}

describe('Suitelet context preview', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    authorizeAudit.mockClear();
    beginAudit.mockClear();
    completeAudit.mockClear();
  });

  it('retires Suitelet Actions behind the canonical audited panel', () => {
    expect(suiteletActions).toBe(suiteletContextPanel);
    expect(suiteletActionsManifest.riskLevel).toBe('destructive');
    expect(suiteletActionsManifest.netSuiteApis).toEqual([]);
    expect(suiteletActionsManifest.requiredUiCapabilities).toEqual([]);
    expect(suiteletActionsManifest.uiSupport).toEqual({
      classic: 'not-applicable',
      redwood: 'not-applicable',
      next: 'not-applicable',
    });
    expect(evaluateNetSuiteUiCompatibility(
      suiteletActionsManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: false, status: 'not-applicable' });
  });

  it('declares one content-document implementation across the three UI shells', () => {
    expect(suiteletContextPanelManifest.requiredUiCapabilities).toEqual(['content-document']);
    expect(suiteletContextPanelManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(evaluateNetSuiteUiCompatibility(
      suiteletContextPanelManifest,
      new ClassicUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      suiteletContextPanelManifest,
      new RedwoodUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility(
      suiteletContextPanelManifest,
      new NextUiAdapter(document),
    )).toMatchObject({ allowed: true, status: 'needs-uat' });
  });

  it('renders in the panel owner while reading and delegating through embedded content', async () => {
    vi.stubGlobal('location', { href: endpoint });
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe><section id="panel"></section></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span id="spn_cRR_d1">Administrator</span>
      <a href="/app/common/scripting/script.nl?id=123">Visible Script</a>
    `;
    const frame = contentDocument.createElement('iframe');
    frame.id = 'server_commands';
    let delegatedUrl = 'about:blank';
    Object.defineProperty(frame, 'src', {
      configurable: true,
      get: () => delegatedUrl,
      set: (value: string) => {
        delegatedUrl = new URL(value, endpoint).toString();
      },
    });
    contentDocument.body.append(frame);
    const container = document.querySelector<HTMLElement>('#panel')!;
    const scope = new LifecycleScope();

    renderSuiteletContextPanel(container, {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: endpoint,
    });

    expect(container.textContent).toContain('Visible Script');
    expect(container.querySelectorAll('*')).not.toHaveLength(0);
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
    expect(document.querySelector('iframe#server_commands')).toBeNull();
    expect(contentDocument.querySelector('iframe#server_commands')).toBe(frame);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!
      .click();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

    expect(delegatedUrl).toContain('/app/common/scripting/scriptnote.nl');
    await scope.dispose();
  });

  it('uses only the current same-origin hosting URL and bounds the response preview', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const report = buildSuiteletContextReport(document, endpoint);
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => 'x'.repeat(SUITELET_PREVIEW_LIMIT + 1) }));

    const result = await previewCurrentSuiteletEndpoint(report, { fetcher: fetcher as unknown as typeof fetch });

    expect(fetcher).toHaveBeenCalledWith(report.safeCurrentUrl, expect.objectContaining({ credentials: 'same-origin' }));
    expect(result.body).toHaveLength(SUITELET_PREVIEW_LIMIT);
    expect(result.truncated).toBe(true);
    expect(isSameOriginHostingPreview({ ...report, safeCurrentUrl: 'https://outside.example/app/site/hosting/scriptlet.nl' })).toBe(false);
    for (const unsafeUrl of [
      'http://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
      'https://outside.example/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
      'https://user@td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
      'https://user:password@td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
      'https://td3050000.app.netsuite.com:8443/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
    ]) {
      expect(isSameOriginHostingPreview(
        { ...report, safeCurrentUrl: unsafeUrl },
        endpoint,
      ), unsafeUrl).toBe(false);
    }
  });

  it('cancels a streamed body at the preview limit without reading later chunks', async () => {
    const encoder = new TextEncoder();
    const chunks = [encoder.encode('abcd'), encoder.encode('efgh')];
    const cancel = vi.fn(async () => undefined);
    const releaseLock = vi.fn();
    const reader = {
      cancel,
      read: vi.fn(async () => ({ done: chunks.length === 0, value: chunks.shift() })),
      releaseLock,
    };

    const result = await readSuiteletPreviewBody({ body: { getReader: () => reader }, text: async () => 'unused' } as unknown as Response, 5);

    expect(result).toEqual({ body: 'abcde', truncated: true });
    expect(reader.read).toHaveBeenCalledTimes(2);
    expect(cancel).toHaveBeenCalledOnce();
    expect(releaseLock).toHaveBeenCalledOnce();
  });

  it('rejects a response whose declared size exceeds the local preview limit', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const report = buildSuiteletContextReport(document, endpoint);
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-length': String(SUITELET_PREVIEW_LIMIT + 1) }),
      text: async () => 'not read',
    }));

    await expect(previewCurrentSuiteletEndpoint(report, { fetcher: fetcher as unknown as typeof fetch }))
      .rejects.toThrow('preview limit');
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it('surfaces only already-visible same-account script and deployment records', () => {
    vi.stubGlobal('location', { href: endpoint });
    document.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=12">Script record</a>
      <a href="/app/common/scripting/scriptdeployment.nl?id=34">Deployment record</a>
      <a href="https://outside.example/app/common/scripting/script.nl?id=56">Outside</a>
      <a href="/app/common/media/mediaitem.nl?id=78">File</a>
    `;
    const report = buildSuiteletContextReport(document, endpoint);
    expect(collectVisibleSuiteletRecordLinks(report).map((link) => link.label)).toEqual(['Script record', 'Deployment record']);
    const container = document.createElement('section');
    renderLiveSuitelet(container);
    expect(container.textContent).toContain('Script and deployment records');
    expect(Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).filter((link) => link.target === '_blank').map((link) => link.textContent)).toContain('Script record');
  });

  it('derives canonical Script and numeric Deployment links when no anchors are visible', () => {
    const numericEndpoint = 'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=44';
    const report = buildSuiteletContextReport(document, numericEndpoint);

    expect(buildDerivedSuiteletRecordLinks(report)).toEqual([
      {
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=customscript_demo',
        kind: 'script',
        label: 'Script record',
        source: 'derived-from-url',
      },
      {
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=44',
        kind: 'deployment',
        label: 'Deployment record',
        source: 'derived-from-url',
      },
    ]);
    expect(collectVisibleSuiteletRecordLinks(report)).toEqual([]);
    expect(collectLegacyCompatibleSuiteletRecordLinks(report)).toHaveLength(2);
    for (const link of collectSuiteletRecordLinks(report)) {
      expect(isSuiteletRecordLinkSafe(link, report)).toBe(true);
    }
  });

  it('resolves a custom deployment ID through the exact typed read operation', async () => {
    const report = buildSuiteletContextReport(document, endpoint);
    const resolver = vi.fn(async () => ({
      ok: true as const,
      data: {
        deploymentInternalId: '34',
        scriptInternalId: '12',
      },
    }));

    const result = await resolveSuiteletRecordLinks(report, endpoint, resolver);

    expect(getSuiteletContextResolutionPayload(report)).toEqual({
      deployId: 'customdeploy_demo',
      scriptId: 'customscript_demo',
    });
    expect(resolver).toHaveBeenCalledWith(
      'customscript_demo',
      'customdeploy_demo',
      8_000,
    );
    expect(result).toEqual({
      ok: true,
      data: {
        deploymentInternalId: '34',
        scriptInternalId: '12',
      },
    });
    expect(collectLegacyCompatibleSuiteletRecordLinks(report, result.ok ? result.data : {})).toEqual([
      expect.objectContaining({
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12',
        kind: 'script',
        source: 'resolved-page-context',
      }),
      expect.objectContaining({
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=34',
        kind: 'deployment',
        source: 'resolved-page-context',
      }),
    ]);
  });

  it('renders resolved links without visible anchors and stops updating after lifecycle disposal', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const scope = new LifecycleScope();
    const resolver = vi.fn(async () => ({
      ok: true as const,
      data: { deploymentInternalId: '34', scriptInternalId: '12' },
    }));
    const container = document.createElement('section');
    document.body.append(container);

    renderSuiteletContextPanel(container, { scope, url: endpoint }, resolver);
    await vi.waitFor(() => expect(container.textContent).toContain('Deployment record resolved.'));

    const recordLinks = Array.from(container.querySelectorAll<HTMLAnchorElement>('a'))
      .map((link) => link.href)
      .filter((href) => href.includes('/app/common/scripting/'));
    expect(recordLinks).toEqual([
      'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=12',
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptrecord.nl?id=34',
    ]);
    expect(resolver).toHaveBeenCalledOnce();
    await scope.dispose();
  });

  it('rejects malformed identifiers, insecure hosts, and unvalidated resolution IDs', async () => {
    const resolver = vi.fn(async () => ({
      ok: true as const,
      data: { deploymentInternalId: '\"><img src=x onerror=alert(1)>' },
    }));
    for (const unsafeEndpoint of [
      'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=%22%3E%3Cimg&deploy=customdeploy_demo',
      'http://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
      'https://outside.example/app/site/hosting/scriptlet.nl?script=customscript_demo&deploy=customdeploy_demo',
    ]) {
      const report = buildSuiteletContextReport(document, unsafeEndpoint);
      expect(buildDerivedSuiteletRecordLinks(report)).toEqual([]);
      await expect(resolveSuiteletRecordLinks(report, unsafeEndpoint, resolver))
        .resolves.toEqual(expect.objectContaining({ ok: false }));
    }
    expect(resolver).not.toHaveBeenCalled();

    const safeReport = buildSuiteletContextReport(document, endpoint);
    const links = buildDerivedSuiteletRecordLinks(safeReport, {
      deploymentInternalId: '\"><img src=x onerror=alert(1)>',
      scriptInternalId: 'javascript:alert(1)',
    });
    expect(links).toEqual([
      expect.objectContaining({
        href: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=customscript_demo',
        kind: 'script',
      }),
    ]);
  });

  it('does not update resolved links after scope abort or panel removal', async () => {
    vi.stubGlobal('location', { href: endpoint });

    for (const teardown of ['abort', 'remove'] as const) {
      document.body.replaceChildren();
      const scope = new LifecycleScope();
      const container = document.createElement('section');
      document.body.append(container);
      let settle: (
        result: {
          data: { deploymentInternalId: string; scriptInternalId: string };
          ok: true;
        },
      ) => void = () => undefined;
      const resolver = vi.fn(() => new Promise<{
        data: { deploymentInternalId: string; scriptInternalId: string };
        ok: true;
      }>((resolve) => {
        settle = resolve;
      }));

      renderSuiteletContextPanel(container, { scope, url: endpoint }, resolver);
      await vi.waitFor(() => expect(resolver).toHaveBeenCalledOnce());
      expect(container.textContent).toContain('Resolving the exact deployment record');

      if (teardown === 'abort') await scope.dispose();
      else container.remove();
      settle({
        data: { deploymentInternalId: '34', scriptInternalId: '12' },
        ok: true,
      });
      await Promise.resolve();
      await Promise.resolve();

      expect(container.textContent).not.toContain('Deployment record resolved.');
      expect(Array.from(container.querySelectorAll<HTMLAnchorElement>('a'))
        .some((link) => link.href.endsWith('/scriptrecord.nl?id=34'))).toBe(false);
      await scope.dispose();
    }
  });
  it('requests only after the explicit preview action without an operation confirmation', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => 'local response',
    }));
    vi.stubGlobal('fetch', fetcher);
    const container = document.createElement('section');
    document.body.append(container);

    renderLiveSuitelet(container);
    const preview = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Preview current response')!;
    expect(container.querySelector('input')).toBeNull();
    preview.click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());

    expect(beginAudit).toHaveBeenCalledWith(expect.not.objectContaining({
      confirmationPhrase: expect.anything(),
    }));
    expect(authorizeAudit).not.toHaveBeenCalled();
    expect(container.textContent).toContain('local response');
  });

  it('audits intent before requesting the current endpoint', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const order: string[] = [];
    beginAudit.mockImplementationOnce(async (input: Record<string, unknown>) => {
      order.push('audit');
      return { ...input, id: 'suitelet-intent', status: 'intent-recorded' };
    });
    const fetcher = vi.fn(async () => { order.push('fetch'); return { ok: true, status: 200, headers: new Headers(), text: async () => 'local response' }; });
    vi.stubGlobal('fetch', fetcher);
    const container = document.createElement('section');
    document.body.append(container);

    renderSuiteletContextPanel(container);
    const report = buildSuiteletContextReport(document, endpoint);
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Preview current response')!.click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());

    expect(order).toEqual(['audit', 'fetch']);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'preview.current-response',
      featureId: 'suitelet-context-panel',
      operation: 'suiteletPreview',
      pageUrl: 'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl',
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-applicable' },
        dryRun: false,
        payload: {
          hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
          marker: expect.stringMatching(/^suitelet-preview:/),
        },
      },
      target: expect.stringMatching(/^suitelet-preview:/),
      targetUrl: 'https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl',
    }));
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent', status: 'intent-recorded' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(container.textContent).toContain('local response');
  });

  it('keeps custom Suitelet parameters and PII out of audit URLs and targets', async () => {
    const piiEndpoint = `${endpoint}&email=alice%40example.com&memo=private-note`;
    vi.stubGlobal('location', { href: piiEndpoint });
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => 'ok',
    })));
    const container = document.createElement('section');
    document.body.append(container);

    renderSuiteletContextPanel(container);
    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Preview current response')!
      .click();
    await vi.waitFor(() => expect(beginAudit).toHaveBeenCalledOnce());

    const auditInput = beginAudit.mock.calls[0][0] as Record<string, any>;
    expect(auditInput.pageUrl).toBe('https://td3050000.app.netsuite.com/app/site/hosting/scriptlet.nl');
    expect(auditInput.targetUrl).toBe(auditInput.pageUrl);
    expect(auditInput.target).toMatch(/^suitelet-preview:[a-f0-9]{32}$/);
    expect(auditInput.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(auditInput)).not.toContain('alice');
    expect(JSON.stringify(auditInput)).not.toContain('private-note');
    expect(JSON.stringify(auditInput)).not.toContain('customer=312');
  });

  it('exports only the already loaded bounded preview without another request', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const fetcher = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/plain', 'x-netsuite-token': 'private' }), text: async () => 'exportable response' }));
    vi.stubGlobal('fetch', fetcher);
    const container = document.createElement('section');
    document.body.append(container);
    renderSuiteletContextPanel(container);
    const report = buildSuiteletContextReport(document, endpoint);
    const download = buildSuiteletPreviewDownload(report, 'exportable response');
    expect(download).toMatchObject({ content: 'exportable response', filename: expect.stringContaining('suitelet'), mimeType: 'text/plain;charset=utf-8' });
    const downloadButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Download preview')!;
    expect(downloadButton.closest('div')?.hidden).toBe(true);
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Preview current response')!.click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    expect(downloadButton.closest('div')?.hidden).toBe(false);
    downloadButton.click();
    expect(downloadTextFile).toHaveBeenCalledWith(download.filename, 'exportable response', download.mimeType);
    const jsonDownloadButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Download response JSON')!;
    jsonDownloadButton.click();
    const jsonDownload = downloadTextFile.mock.calls.at(-1)!;
    expect(jsonDownload[0]).toContain('response-preview');
    expect(jsonDownload[2]).toBe('application/json;charset=utf-8');
    expect(JSON.parse(String(jsonDownload[1]))).toMatchObject({
      body: 'exportable response',
      endpoint: report.safeCurrentUrl,
      headers: { 'content-type': 'text/plain' },
      status: 200,
    });
    expect(String(jsonDownload[1])).not.toContain('private');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('cancels an in-flight preview request without submitting anything', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    vi.stubGlobal('fetch', fetcher);
    const container = document.createElement('section');
    document.body.append(container);

    renderSuiteletContextPanel(container);
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Preview current response')!.click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
    Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Cancel preview')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain('cancelled'));

    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('/app/site/hosting/scriptlet.nl'), expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('cancels preview when the visible role changes during intent storage', async () => {
    vi.stubGlobal('location', { href: endpoint });
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
    let releaseIntent: () => void = () => undefined;
    beginAudit.mockImplementationOnce((input: Record<string, unknown>) => new Promise((resolve) => {
      releaseIntent = () => resolve({ ...input, id: 'suitelet-intent', status: 'intent-recorded' });
    }));
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const container = document.createElement('section');
    document.body.append(container);
    renderSuiteletContextPanel(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Preview current response')!.click();
    await vi.waitFor(() => expect(beginAudit).toHaveBeenCalledOnce());
    document.querySelector('#spn_cRR_d1')!.textContent = 'Sales Manager';
    releaseIntent();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent' }),
      expect.objectContaining({ status: 'cancelled' }),
    ));

    expect(fetcher).not.toHaveBeenCalled();
  });

  it('delegates Clear Deploy Logs only after durable authorization and records one terminal', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const order: string[] = [];
    beginAudit.mockImplementationOnce(async (input: Record<string, unknown>) => {
      order.push('begin');
      return { ...input, id: 'suitelet-intent', status: 'intent-recorded' };
    });
    authorizeAudit.mockImplementationOnce(async (intent: Record<string, unknown>, authorization?: { result?: string }) => {
      order.push('authorize');
      return { ...intent, result: authorization?.result, status: 'delegation-authorized' };
    });
    completeAudit.mockImplementationOnce(async () => {
      order.push('complete');
      return undefined;
    });
    const frame = createCommandFrame('about:blank', () => order.push('effect'));
    document.body.append(frame);
    const report = buildSuiteletContextReport(document, endpoint);
    const target = buildSuiteletClearDeployLogsUrl(report, endpoint);

    expect(target).toBe(
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptnote.nl?delete=T&script=1&scripttype=customscript_demo',
    );
    expect(buildSuiteletClearDeployLogsUrl(
      { ...report, params: { script: '"><img src=x onerror=alert(1)>' } },
      endpoint,
    )).toBeUndefined();
    expect(buildSuiteletClearDeployLogsUrl(report, 'https://outside.example/app/site/hosting/scriptlet.nl'))
      .toBeUndefined();

    const container = document.createElement('section');
    renderLiveSuitelet(container);
    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!
      .click();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

    expect(frame.src).toBe(target);
    expect(order).toEqual(['begin', 'authorize', 'effect', 'complete']);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'suiteletClearDeployLogs',
      riskLevel: 'destructive',
      safeguards: expect.objectContaining({
        backup: { hash: 'not-applicable', state: 'not-created' },
        dryRun: false,
      }),
      target: expect.stringMatching(/^suitelet-clear-logs:/),
      targetUrl: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnote.nl',
    }));
    expect(authorizeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent', status: 'intent-recorded' }),
      expect.objectContaining({ result: expect.stringContaining('authorized') }),
    );
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent', status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(JSON.stringify(beginAudit.mock.calls)).not.toContain('confirmationPhrase');
  });

  it('does not navigate Clear Deploy Logs when intent storage fails', async () => {
    vi.stubGlobal('location', { href: endpoint });
    beginAudit.mockRejectedValueOnce(new Error('intent unavailable'));
    const frame = createCommandFrame();
    document.body.append(frame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();

    await vi.waitFor(() => expect(container.textContent).toContain('intent could not be recorded'));
    expect(frame.src).toBe('about:blank');
    expect(authorizeAudit).not.toHaveBeenCalled();
    expect(completeAudit).not.toHaveBeenCalled();
  });

  it('does not navigate Clear Deploy Logs when authorization storage fails', async () => {
    vi.stubGlobal('location', { href: endpoint });
    authorizeAudit.mockRejectedValueOnce(new Error('authorization unavailable'));
    const frame = createCommandFrame();
    document.body.append(frame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();

    await vi.waitFor(() => expect(container.textContent).toContain('authorization could not be recorded'));
    expect(frame.src).toBe('about:blank');
    expect(completeAudit).toHaveBeenCalledOnce();
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ status: 'error' }),
    );
  });

  it('revalidates the native command frame after the intent write awaits', async () => {
    vi.stubGlobal('location', { href: endpoint });
    let releaseIntent: () => void = () => undefined;
    beginAudit.mockImplementationOnce((input: Record<string, unknown>) => new Promise((resolve) => {
      releaseIntent = () => resolve({ ...input, id: 'suitelet-intent', status: 'intent-recorded' });
    }));
    const originalFrame = createCommandFrame();
    document.body.append(originalFrame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!
      .click();
    await vi.waitFor(() => expect(beginAudit).toHaveBeenCalledOnce());
    const replacement = createCommandFrame();
    originalFrame.replaceWith(replacement);
    releaseIntent();

    await vi.waitFor(() => expect(container.textContent).toContain('command frame changed'));
    expect(originalFrame.src).toBe('about:blank');
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent' }),
      expect.objectContaining({ status: 'cancelled' }),
    );
  });
  it('revalidates the native command frame after authorization storage', async () => {
    vi.stubGlobal('location', { href: endpoint });
    let releaseAuthorization: () => void = () => undefined;
    authorizeAudit.mockImplementationOnce((intent: Record<string, unknown>, authorization?: { result?: string }) =>
      new Promise((resolve) => {
        releaseAuthorization = () => resolve({
          ...intent,
          result: authorization?.result,
          status: 'delegation-authorized',
        });
      }));
    const originalFrame = createCommandFrame();
    document.body.append(originalFrame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();
    await vi.waitFor(() => expect(authorizeAudit).toHaveBeenCalledOnce());
    const replacement = createCommandFrame();
    originalFrame.replaceWith(replacement);
    releaseAuthorization();

    await vi.waitFor(() => expect(container.textContent).toContain('command frame changed'));
    expect(originalFrame.src).toBe('about:blank');
    expect(completeAudit).toHaveBeenCalledOnce();
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'cancelled' }),
    );
  });

  it('records an error when authorized Clear Deploy Logs frame navigation throws', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const effect = vi.fn(() => {
      throw new Error('frame navigation failed');
    });
    const frame = createCommandFrame('about:blank', effect);
    document.body.append(frame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();

    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());
    expect(effect).toHaveBeenCalledOnce();
    expect(frame.src).toBe('about:blank');
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'error' }),
    );
  });

  it('keeps Clear Deploy Logs authorized when terminal storage is interrupted', async () => {
    vi.stubGlobal('location', { href: endpoint });
    completeAudit.mockRejectedValueOnce(new Error('page unloaded'));
    const frame = createCommandFrame();
    document.body.append(frame);
    const target = buildSuiteletClearDeployLogsUrl(buildSuiteletContextReport(document, endpoint), endpoint)!;
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();

    await vi.waitFor(() => expect(container.textContent).toContain('audit outcome remains pending'));
    expect(frame.src).toBe(target);
    expect(completeAudit).toHaveBeenCalledOnce();
    expect(completeAudit.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
      status: 'delegation-authorized',
    }));
  });

  it('does not dispatch the removed public pre-click event', async () => {
    vi.stubGlobal('location', { href: endpoint });
    const frame = createCommandFrame();
    frame.addEventListener('nsp:native-suitelet-clear-logs-intent', () => {
      frame.name = 'mutated-command-target';
    });
    document.body.append(frame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    ));

    expect(frame.name).toBe('');
    expect(frame.src).toContain('/app/common/scripting/scriptnote.nl');
  });
  it('cancels Clear Deploy Logs when the visible role changes during intent storage', async () => {
    vi.stubGlobal('location', { href: endpoint });
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span>';
    let releaseIntent: () => void = () => undefined;
    beginAudit.mockImplementationOnce((input: Record<string, unknown>) => new Promise((resolve) => {
      releaseIntent = () => resolve({ ...input, id: 'suitelet-intent', status: 'intent-recorded' });
    }));
    const frame = createCommandFrame();
    document.body.append(frame);
    const container = document.createElement('section');
    document.body.append(container);
    renderLiveSuitelet(container);

    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Clear Deploy Logs')!.click();
    await vi.waitFor(() => expect(beginAudit).toHaveBeenCalledOnce());
    document.querySelector('#spn_cRR_d1')!.textContent = 'Sales Manager';
    releaseIntent();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suitelet-intent' }),
      expect.objectContaining({ status: 'cancelled' }),
    ));

    expect(frame.src).toBe('about:blank');
  });
  it('exports only sanitized headers in the local JSON preview artifact', () => {
    const headers = getSafeSuiteletResponseHeaders(new Headers({
      'content-type': 'application/json',
      'set-cookie': 'session=secret',
      'x-netsuite-token': 'private',
    }));
    expect(headers).toEqual({ 'content-type': 'application/json' });

    const report = buildSuiteletContextReport(document, endpoint);
    const artifact = buildSuiteletPreviewJsonDownload(report, {
      body: '{"ok":true}',
      headers,
      status: 200,
      truncated: false,
    });
    expect(artifact).toMatchObject({ filename: expect.stringContaining('suitelet'), mimeType: 'application/json;charset=utf-8' });
    expect(JSON.parse(artifact.content)).toMatchObject({ body: '{"ok":true}', endpoint: report.safeCurrentUrl, headers, status: 200 });
    expect(artifact.content).not.toContain('secret');
    expect(artifact.content).not.toContain('private');
  });
});
