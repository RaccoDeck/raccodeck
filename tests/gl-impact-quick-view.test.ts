// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  entry,
  findVisibleGlImpactUrl,
  mountGlTriggerButton,
  normalizeGlImpactUrl,
  parseGlImpactHtml,
  renderGlContent,
  openGlDrawer,
  unmountGlTriggerButton,
} from '../src/modules/gl-impact-quick-view/module.entry';
import { glImpactQuickViewManifest } from '../src/modules/gl-impact-quick-view/module.manifest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import * as i18n from '../src/ui/i18n';

const PAGE_FIXTURES = ['recent-modules-classic.html', 'recent-modules-redwood.html'].map(
  (name) => [name, readFileSync(join('tests', 'fixtures', name), 'utf8')] as const,
);

describe('gl-impact-quick-view module', () => {
  it('presents supplied observation metadata and neutral captured equality without changing literal rows', () => {
    const drawer = document.createElement('div');
    drawer.innerHTML = '<div class="nsp-gl-content"></div><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div>';
    const data = parseGlImpactHtml('<table id="glimpact_splits"><tr class="uir-machine-row"><td>&lt;img src=x&gt;</td><td>-2</td><td>-2</td><td>Yes</td><td>Entity</td><td>Memo</td></tr><tr class="uir-machine-row"><td>Zero</td><td>0</td><td>0</td><td>Yes</td><td></td><td></td></tr></table>', 'en');
    data.provenance = { source: '<script>native-gl-table</script>', asOf: '2026-10-02T01:02:03.000Z', state: 'estimated' };
    renderGlContent(drawer, data, '999');
    const metadata = drawer.querySelector('[data-testid="gl-result-provenance"]');
    expect(metadata?.textContent).toContain('<script>native-gl-table</script>');
    expect(metadata?.textContent).toContain('Estimate');
    expect(metadata?.querySelector('time')?.dateTime).toBe(data.provenance.asOf);
    expect(drawer.querySelector('.nsp-gl-balance-status')?.textContent).toContain('captured totals');
    expect(drawer.querySelector<HTMLElement>('.nsp-gl-balance-status')?.style.color).not.toBe('rgb(5, 150, 105)');
    expect(drawer.querySelector('script, img')).toBeNull();
    expect(drawer.querySelector('tbody')?.textContent).toContain('-2.00');
    expect(drawer.querySelector('tbody')?.textContent).toContain('0.00');
    expect(data.provenance.state).toBe('estimated');
  });

  it.each([undefined, { source: '', asOf: 'not-a-date', state: 'unknown' as const }, { source: 'native', asOf: '2026-02-30T00:00:00.000Z', state: 'unknown' as const }])('does not invent missing or invalid metadata dates', provenance => {
    const drawer = document.createElement('div');
    drawer.innerHTML = '<div class="nsp-gl-content"></div><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div>';
    renderGlContent(drawer, { rows: [], isBalanced: null, provenance }, '999');
    const metadata = drawer.querySelector('[data-testid="gl-result-provenance"]');
    expect(metadata?.textContent).toContain('Unknown');
    expect(metadata?.querySelector('time')).toBeNull();
    expect(drawer.querySelector<HTMLButtonElement>('.nsp-gl-copy-tsv')?.disabled).toBe(true);
  });

  it.each(['incomplete', 'unknown', 'stale'] as const)('retains the supplied %s metadata state with localized labels', state => {
    const original = i18n.t;
    const labels: Record<string, string> = { glResultSource: 'Source', glResultCapturedAt: 'Capture locale', glResultEstimated: 'Estimation', glResultIncomplete: 'Incomplet', glResultStale: 'Périmé', observedValueUnknown: 'Inconnu' };
    vi.spyOn(i18n, 't').mockImplementation((key, fallback) => labels[key] ?? original(key, fallback));
    const drawer = document.createElement('div');
    drawer.innerHTML = '<div class="nsp-gl-content"></div><button class="nsp-gl-copy-tsv"></button><button class="nsp-gl-export-csv"></button><div class="nsp-gl-balance-status"></div>';
    renderGlContent(drawer, { rows: [], isBalanced: null, provenance: { source: 'native-gl-table', asOf: '', state } }, '999');
    expect(drawer.querySelector('[data-testid="gl-result-provenance"]')?.textContent).toContain(state === 'stale' ? 'Périmé' : state === 'incomplete' ? 'Incomplet' : 'Inconnu');
  });
  afterEach(() => { unmountGlTriggerButton(document); vi.restoreAllMocks(); });
  it.each(['foreign', 'redirect', 'mime', 'oversize'])('rejects actual %s responses without rendering a table', async mode => {
    const url = 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999';
    const response = new Response(mode === 'oversize' ? 'x'.repeat(2_000_001) : '<table id="glimpact_splits"><tr><td>Unsafe acceptance</td></tr></table>', { headers: { 'content-type': mode === 'mime' ? 'application/json' : 'text/html' } });
    Object.defineProperty(response, 'url', { value: mode === 'foreign' ? 'https://evil.example/app/accounting/transactions/glimpact.nl?id=999' : url });
    Object.defineProperty(response, 'redirected', { value: mode === 'redirect' });
    const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(response);
    const drawer = openGlDrawer('999', document, url);
    await vi.waitFor(() => expect(drawer.querySelector('.nsp-gl-content')?.textContent).toContain('Unable to load'));
    expect(drawer.querySelector('table')).toBeNull();
    expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({ credentials: 'same-origin', redirect: 'error', signal: expect.any(AbortSignal) }));
    expect(response.body?.locked).toBe(false);
  });
  it('bounds a stalled fetch even when the native implementation ignores abort', async () => {
    vi.useFakeTimers();
    try {
      const fetch = vi.spyOn(window, 'fetch').mockImplementation(() => new Promise<Response>(() => {}));
      const drawer = openGlDrawer('999', document, 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999');
      await vi.advanceTimersByTimeAsync(12_001);
      expect((fetch.mock.calls[0][1]?.signal as AbortSignal).aborted).toBe(true);
      expect(drawer.textContent).toContain('timed out'); expect(drawer.querySelector('table')).toBeNull();
    } finally { vi.useRealTimers(); }
  });
  it('bounds and releases a stalled streaming response body', async () => {
    vi.useFakeTimers();
    try {
      const url = 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999';
      const body = new ReadableStream<Uint8Array>({ start() {} });
      const response = new Response(body, { headers: { 'content-type': 'text/html' } });
      Object.defineProperty(response, 'url', { value: url }); vi.spyOn(window, 'fetch').mockResolvedValue(response);
      const drawer = openGlDrawer('999', document, url); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      await vi.advanceTimersByTimeAsync(12_001);
      expect(drawer.textContent).toContain('timed out'); expect(body.locked).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it('aborts retained response body on close and never renders its late result into the new drawer', async () => {
    let enqueue!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(controller) { enqueue = controller; } });
    const response = new Response(stream, { headers: { 'content-type': 'text/html' } });
    Object.defineProperty(response, 'url', { value: 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999' });
    const currentResponse = new Response('<table id="glimpact_splits"><tr><td>Current B</td><td>1</td><td>1</td><td>Yes</td></tr></table>', { headers: { 'content-type': 'text/html' } });
    Object.defineProperty(currentResponse, 'url', { value: response.url });
    vi.spyOn(window, 'fetch').mockResolvedValueOnce(response).mockResolvedValueOnce(currentResponse);
    const a = openGlDrawer('999', document, response.url); await Promise.resolve(); await Promise.resolve();
    a.querySelector<HTMLButtonElement>('.nsp-gl-close-btn')!.click();
    const b = openGlDrawer('999', document, response.url); await vi.waitFor(() => expect(b.textContent).toContain('Current B'));
    try { enqueue.enqueue(new TextEncoder().encode('<table id="glimpact_splits"><tr><td>Obsolete A</td></tr></table>')); enqueue.close(); } catch { /* Proper cancellation closes this synthetic stream. */ }
    await Promise.resolve(); await Promise.resolve(); expect(b.textContent).not.toContain('Obsolete A');
    expect(response.body?.locked).toBe(false);
  });
  beforeEach(() => {
    unmountGlTriggerButton(document);
    document.body.innerHTML = '';
    (window as any).happyDOM?.setURL(
      'https://123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=999',
    );
  });

  it('is disabled by default and classifies clipboard/file output as export', () => {
    expect(glImpactQuickViewManifest.defaultEnabled).toBe(false);
    expect(glImpactQuickViewManifest.riskLevel).toBe('export');
    expect(glImpactQuickViewManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(glImpactQuickViewManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'host-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('accepts only a visible same-origin native GL Impact link', () => {
    const link = document.createElement('a');
    link.href = '/app/accounting/transactions/glimpact.nl?id=999';
    document.body.appendChild(link);

    expect(findVisibleGlImpactUrl(document)).toContain('/glimpact.nl?id=999');
    expect(
      normalizeGlImpactUrl(
        'https://evil.example/app/accounting/transactions/glimpact.nl?id=999',
        window.location.href,
      ),
    ).toBeUndefined();
    expect(
      normalizeGlImpactUrl('/app/accounting/transactions/delete.nl?id=999', window.location.href),
    ).toBeUndefined();
  });

  it.each(PAGE_FIXTURES)('finds the visible native GL link in %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(findVisibleGlImpactUrl(document)).toContain('/glimpact.nl?id=999');
  });

  it('parses native GL Impact HTML table into balanced rows and totals', () => {
    const sampleHtml = `
      <html lang="en-US">
        <body>
          <table id="glimpact_splits">
            <tr class="uir-machine-row">
              <td>1100 Accounts Receivable</td>
              <td>$1,500.00</td>
              <td>$0.00</td>
              <td>Yes</td>
              <td>Acme Corp</td>
              <td>Invoice #1042</td>
            </tr>
            <tr class="uir-machine-row">
              <td>4000 Sales Revenue</td>
              <td>$0.00</td>
              <td>$1,500.00</td>
              <td>Yes</td>
              <td>Acme Corp</td>
              <td>Invoice #1042</td>
            </tr>
          </table>
        </body>
      </html>
    `;

    const result = parseGlImpactHtml(sampleHtml);
    expect(result.rows).toHaveLength(2);
    expect(result.totalDebit).toBe(1500);
    expect(result.totalCredit).toBe(1500);
    expect(result.isBalanced).toBe(true);
  });

  it('renders GL Impact drawer content and balance status badge', () => {
    const drawer = document.createElement('div');
    drawer.innerHTML = `
      <div class="nsp-gl-content"></div>
      <div class="nsp-gl-footer">
        <button class="nsp-gl-copy-tsv"></button>
        <button class="nsp-gl-export-csv"></button>
        <div class="nsp-gl-balance-status"></div>
      </div>
    `;

    const data = {
      isBalanced: true,
      totalDebit: 500,
      totalCredit: 500,
      rows: [
        { account: '1000 Bank', debit: 500, credit: 0, posting: 'Yes', entity: 'Customer', memo: 'Pymt' },
        { account: '1100 AR', debit: 0, credit: 500, posting: 'Yes', entity: 'Customer', memo: 'Pymt' },
      ],
    };

    renderGlContent(drawer, data, '999');

    const table = drawer.querySelector('[data-testid="gl-impact-table"]');
    expect(table).not.toBeNull();

    const status = drawer.querySelector('.nsp-gl-balance-status');
    expect(status?.textContent).toContain('Balanced');
  });

  it('renders fetched values as text rather than executable HTML', () => {
    const drawer = document.createElement('div');
    drawer.innerHTML = `
      <div class="nsp-gl-content"></div>
      <button class="nsp-gl-copy-tsv"></button>
      <button class="nsp-gl-export-csv"></button>
      <div class="nsp-gl-balance-status"></div>
    `;
    renderGlContent(drawer, {
      isBalanced: true,
      totalDebit: 1,
      totalCredit: 1,
      rows: [{
        account: '<img src=x onerror=alert(1)>',
        debit: 1,
        credit: 1,
        posting: 'Yes',
        entity: '<script>bad()</script>',
        memo: 'safe',
      }],
    }, '999');

    expect(drawer.querySelector('img')).toBeNull();
    expect(drawer.querySelector('script')).toBeNull();
    expect(drawer.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('renders interactive panel for Command Center launcher', () => {
    const nativeLink = document.createElement('a');
    nativeLink.href = '/app/accounting/transactions/glimpact.nl?id=999';
    document.body.appendChild(nativeLink);
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const fetchBtn = container.querySelector('.nsp-gl-fetch-btn') as HTMLButtonElement;
    expect(fetchBtn).not.toBeNull();
    expect(fetchBtn.disabled).toBe(false);
  });

  it('reads the active content document, renders the panel in its owner, and opens the drawer on the host', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = '<a href="https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999">GL Impact</a>';
    contentDocument.documentElement.lang = 'en-US';
    const uiAdapter = resolveNetSuiteUiAdapter(document);
    expect(uiAdapter.contentDocument).toBe(contentDocument);
    const response = new Response(`
      <table id="glimpact_splits">
        <tr class="uir-machine-row"><td>1000 Bank</td><td>$1,500.00</td><td>$0.00</td><td>Yes</td><td>Acme</td><td>Memo</td></tr>
        <tr class="uir-machine-row"><td>4000 Revenue</td><td>$0.00</td><td>$1,500.00</td><td>Yes</td><td>Acme</td><td>Memo</td></tr>
      </table>`, { headers: { 'content-type': 'text/html' }, status: 200 });
    Object.defineProperty(response, 'url', { value: 'https://123.app.netsuite.com/app/accounting/transactions/glimpact.nl?id=999' });
    vi.spyOn(contentDocument.defaultView!, 'fetch').mockResolvedValue(response);
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    entry.renderPanel?.(container, {
      url: 'https://123.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=999',
      uiAdapter,
    }, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    container.querySelector<HTMLButtonElement>('.nsp-gl-fetch-btn')!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-testid="gl-impact-table"]')).toBeTruthy());
    expect(document.querySelector('[data-testid="gl-impact-table"] tbody')?.textContent).toContain('1500.00');
    expect(panelDocument.querySelector('.nsp-gl-fetch-btn')).toBeTruthy();
    expect(panelDocument.querySelector('[data-testid="gl-impact-drawer"]')).toBeNull();
    expect(contentDocument.querySelector('[data-testid="gl-impact-drawer"]')).toBeNull();
  });
});
