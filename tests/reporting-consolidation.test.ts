// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { isReadOnlySuiteQl } from '../src/core/page-bridge/suiteql-readonly';
import { buildCustomizationQuery, CUSTOMIZATION_CATEGORIES, executeCustomizationSearch, exportCustomizationsToCsv, renderCustomizationFinderPanel } from '../src/modules/customization-quick-finder/module.entry';
import { loadIntegrationReport, renderIntegrationLogReportingPanel, renderIntegrationPayload } from '../src/modules/integration-log-reporting/module.entry';
import { fetchIntegrationDocument, fetchIntegrationPayload, normalizeIntegrationDocumentUrl, normalizeIntegrationPayloadUrl, INTEGRATION_PAYLOAD_MAX_BYTES } from '../src/core/netsuite/integration-payload';
import { closeSoapXmlModal, showSoapXmlModal } from '../src/modules/soap-log-modal-viewer/module.entry';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import type { FeaturePanelHelpers } from '../src/core/feature-contract';

const mocks = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ runReadOnlySuiteQl: mocks.query }));
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));
const page = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=42';
const rawUrl = 'https://123.app.netsuite.com/app/common/integration/soapresponse.nl?id=2';
const helpers: FeaturePanelHelpers = { close: vi.fn(), openFeature: vi.fn(async () => undefined), setBusy: vi.fn(), setStatus: vi.fn() };
const scopes: LifecycleScope[] = [];
const fixture = JSON.parse(readFileSync('tests/fixtures/customization-quick-finder-results.json', 'utf8'));
const logFixture = readFileSync('tests/fixtures/integration-log-reporting.html', 'utf8');
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const scope = () => { const value = new LifecycleScope(); scopes.push(value); return value; };
const mount = () => { const container = document.createElement('div'); document.body.append(container); return container; };
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};
const response = (text: string, mime = 'text/html', status = 200) => new Response(text, { status, headers: { 'content-type': mime } });
const row = (id: string) => ({ id, type: 'SOAP', time: '09:30', duration: 1, status: 'OK', user: 'Fixture user', httpStatus: '200', url: '', method: 'get', name: 'Synthetic log', resource: '', fields: [{ key: 'time', label: 'Time', value: '09:30' }, { key: 'status', label: 'Status', value: 'OK' }], detailUrl: '/app/common/integration/soaplog.nl?id=' + id });
function reportFetcher(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input)); const machine = url.searchParams.get('machine');
  if (!machine) return Promise.resolve(response('<input id="name" value="Local fixture">'));
  const nativeHeaders: Record<string, string[]> = {
    restwslog: ['Timestamp', 'Duration', 'HTTP Status', 'Request URL', 'HTTP Method', 'Operation'],
    restletlog: ['Timestamp', 'Status', 'Script'],
    mcpwslog: ['Timestamp', 'Status', 'Tool Name'],
  };
  const emptyTable = '<table id="' + machine + '_splits"><thead><tr>'
    + nativeHeaders[machine]?.map((label) => '<th scope="col">' + label + '</th>').join('')
    + '</tr></thead><tbody></tbody></table>';
  return Promise.resolve(response(machine === 'soaplog' ? logFixture : emptyTable));
}

beforeEach(async () => {
  vi.clearAllMocks(); mocks.query.mockReset(); document.body.replaceChildren();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(page);
  disposeLocaleRuntime(); await initializeLocale();
});
afterEach(async () => {
  await Promise.all(scopes.splice(0).map((item) => item.dispose()));
  closeSoapXmlModal(document); disposeLocaleRuntime(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
  else Reflect.deleteProperty(navigator, 'clipboard');
  document.body.replaceChildren();
});

function soapRoot(): ShadowRoot | null {
  return document.querySelector<HTMLElement>('[data-nsp-overlay-owner="soap-log-modal-viewer"]')?.shadowRoot ?? null;
}

describe('Customization Finder consolidation', () => {
  it('uses valid read-only statements and reports errors/unsupported/row limits separately from empty results', async () => {
    for (const category of CUSTOMIZATION_CATEGORIES) expect(isReadOnlySuiteQl(buildCustomizationQuery(category.kind, "O'Brien"))).toBe(true);
    const empty = await executeCustomizationSearch('script', '', vi.fn().mockResolvedValue({ ok: true, data: { rows: [], columns: [] } }));
    expect(empty).toMatchObject({ status: 'complete', items: [], issues: [] });
    expect((await executeCustomizationSearch('script', '', vi.fn().mockResolvedValue({ ok: false, error: 'permission' }))).status).toBe('error');
    expect((await executeCustomizationSearch('script', '', vi.fn().mockResolvedValue({ ok: true, data: { rows: [{ unknown: 1 }] } }))).status).toBe('unsupported');
    const capped = await executeCustomizationSearch('script', '', vi.fn().mockResolvedValue({ ok: true, data: { rows: Array(50).fill(fixture.rows[0]), columns: fixture.columns } }));
    expect(capped).toMatchObject({ status: 'partial', issues: [{ kind: 'script', reason: 'row-limit' }] });
  });
  it('stops subsequent categories immediately when cancelled, including a pending bridge response', async () => {
    const pending = deferred<{ ok: true; data: typeof fixture }>();
    const runner = vi.fn().mockReturnValue(pending.promise);
    const abort = new AbortController();
    const job = executeCustomizationSearch('all', '', runner, abort.signal);
    abort.abort();
    expect((await job).status).toBe('cancelled'); expect(runner).toHaveBeenCalledTimes(1);
    pending.resolve({ ok: true, data: fixture }); await Promise.resolve();
    expect(runner).toHaveBeenCalledTimes(1);
    await executeCustomizationSearch('all', '', runner, abort.signal);
    expect(runner).toHaveBeenCalledTimes(1);
  });
  it('renders nonempty results using the real context, preserves focused search across EN/FR, and reports clipboard rejection', async () => {
    mocks.query.mockImplementation(async (sql: string) => ({ ok: true, data: sql.includes('FROM script ') ? fixture : { rows: [], columns: [] } }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
    const container = mount(); const lifecycle = scope();
    await renderCustomizationFinderPanel(container, { url: page, scope: lifecycle }, helpers);
    const search = container.querySelector<HTMLInputElement>('[data-testid="quick-finder-search"]')!;
    search.value = 'Order'; search.focus();
    container.querySelector<HTMLButtonElement>('[data-testid="quick-finder-search-button"]')!.click();
    await vi.waitFor(() => expect(container.querySelectorAll('tbody tr')).toHaveLength(1));
    expect(container.querySelector('a')?.href).toContain('/script.nl?id=12');
    expect(container.querySelector('th')?.scope).toBe('col');
    search.focus(); await setLocalePreference('fr');
    expect(document.activeElement).toBe(search); expect(search.value).toBe('Order'); expect(container.querySelector('section')?.lang).toBe('fr');
    expect(container.querySelector('.nsp-rds-field-label')?.textContent).toBe('Nom ou ID de script');
    container.querySelector<HTMLButtonElement>('[aria-label="Copier l’ID de script"]')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain('La copie a échoué'));
    await lifecycle.dispose(); expect(container.childElementCount).toBe(0);
  });
  it('discards stale searches and aborts the panel on close without continuing the 9-query sequence', async () => {
    const first = deferred<{ ok: true; data: typeof fixture }>();
    mocks.query.mockReturnValueOnce(first.promise).mockResolvedValue({ ok: true, data: { rows: [], columns: [] } });
    const container = mount(); const lifecycle = scope();
    await renderCustomizationFinderPanel(container, { url: page, scope: lifecycle }, helpers);
    const load = container.querySelector<HTMLButtonElement>('[data-testid="quick-finder-search-button"]')!;
    load.click(); load.click();
    await vi.waitFor(() => expect(mocks.query).toHaveBeenCalledTimes(10));
    first.resolve({ ok: true, data: fixture }); await Promise.resolve();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(0);
    const next = deferred<{ ok: true; data: typeof fixture }>(); mocks.query.mockReturnValue(next.promise);
    load.click(); await lifecycle.dispose(); const count = mocks.query.mock.calls.length;
    next.resolve({ ok: true, data: fixture }); await Promise.resolve(); await Promise.resolve();
    expect(mocks.query).toHaveBeenCalledTimes(count); expect(container.childElementCount).toBe(0);
  });
  it('neutralizes formula cells in CSV exports', () => {
    const csv = exportCustomizationsToCsv([{ id: '1', kind: 'script', scriptId: 'x', name: '=1+1', kindDetail: '', url: '' }]);
    expect(csv).toContain("'=1+1");
  });
});

describe('Bounded integration reads', () => {
  it('separates detail HTML from raw payload data and rejects unsafe routes and query smuggling', async () => {
    const detail = '/app/common/integration/soaplog.nl?id=2';
    expect(normalizeIntegrationDocumentUrl(detail, page)).toContain('soaplog.nl');
    expect(normalizeIntegrationPayloadUrl(detail, page)).toBeUndefined();
    for (const href of ['https://evil.test/app/common/integration/soapresponse.nl?id=2', '/app/common/integration/delete.nl?id=2&request=T', rawUrl + '&id=3', rawUrl + '&submit=T', rawUrl + '#x']) {
      expect(normalizeIntegrationPayloadUrl(href, page)).toBeUndefined();
    }
    const fetcher = vi.fn().mockResolvedValue(response('<html><body>Details</body></html>'));
    await expect(fetchIntegrationDocument(detail, page, 'detail', fetcher)).resolves.toContain('Details');
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('soaplog.nl'), expect.objectContaining({ method: 'GET', redirect: 'error', credentials: 'same-origin' }));
    await expect(fetchIntegrationPayload(rawUrl, fetcher)).rejects.toMatchObject({ code: 'mime' });
  });
  it('rejects redirects, failures and HTML masquerading as XML', async () => {
    const redirected = response('<ok/>', 'application/xml');
    Object.defineProperty(redirected, 'url', { value: 'https://evil.test/stolen' });
    await expect(fetchIntegrationPayload(rawUrl, vi.fn().mockResolvedValue(redirected))).rejects.toMatchObject({ code: 'redirect' });
    await expect(fetchIntegrationPayload(rawUrl, vi.fn().mockResolvedValue(response('error', 'text/plain', 500)))).rejects.toMatchObject({ code: 'http' });
    await expect(fetchIntegrationPayload(rawUrl, vi.fn().mockResolvedValue(response('<!-- prefix --><html>Login</html>', 'application/xml')))).rejects.toMatchObject({ code: 'html-payload' });
  });
  it('bounds UTF-8 bytes in a streaming response and handles pre-abort and stalled requests', async () => {
    const fetcher = vi.fn();
    const abort = new AbortController(); abort.abort();
    await expect(fetchIntegrationPayload(rawUrl, fetcher, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetcher).not.toHaveBeenCalled();
    await expect(fetchIntegrationPayload(rawUrl, vi.fn().mockResolvedValue(response('é'.repeat(INTEGRATION_PAYLOAD_MAX_BYTES / 2 + 1), 'text/plain')))).rejects.toMatchObject({ code: 'too-large' });
    vi.useFakeTimers();
    const pending = fetchIntegrationPayload(rawUrl, vi.fn().mockReturnValue(new Promise(() => undefined)));
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(12_000); await rejected;
  });
});

describe('Integration report and payload lifecycle', () => {
  it('loads nonempty log rows and marks missing/failed pagination partial rather than empty-success', async () => {
    const fetcher = vi.fn(reportFetcher);
    const report = await loadIntegrationReport('42', page, scope().signal, undefined, fetcher);
    expect(report).toMatchObject({ integrationName: 'Local fixture', status: 'complete', rows: [{ httpStatus: '200', resource: 'customer', detailUrl: '/app/common/integration/soaplog.nl?id=2' }] });
    const failed = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (url.searchParams.get('machine') === 'soaplog' && url.searchParams.get('si') === '1') return response('Permission denied', 'text/html', 403);
      if (url.searchParams.get('machine') === 'soaplog') return response('<select name="soaplogrange"><option value="0">1</option><option value="1">2</option></select>' + logFixture);
      return reportFetcher(input);
    });
    const partial = await loadIntegrationReport('42', page, scope().signal, undefined, failed);
    expect(partial.status).toBe('partial'); expect(partial.rows).toHaveLength(1);
    expect(partial.issues).toContainEqual({ machine: 'SOAP', reason: 'request-failed', stage: 'range', page: 2 });
  });
  it('does not mistake an unknown/login document for a supported empty log table', async () => {
    const report = await loadIntegrationReport('42', page, scope().signal, undefined, vi.fn(async () => response('<html><form>Login</form></html>')));
    expect(report.status).toBe('unsupported'); expect(report.issues).toHaveLength(4); expect(report.rows).toEqual([]);
  });
  it('follows detail links inertly to raw payloads, never inserts returned HTML, and cancels selection A before B', async () => {
    const slow = deferred<Response>();
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('soaplog.nl?id=2')) return slow.promise;
      if (url.includes('soaplog.nl?id=3')) return response('<html><script>throw 1</script><a href="soapresponse.nl?id=3">Response</a></html>');
      return response('<response>B only</response>', 'application/xml');
    });
    vi.stubGlobal('fetch', fetcher);
    const container = mount();
    const first = renderIntegrationPayload(container, row('2'), page); scopes.push(first);
    container.querySelector<HTMLButtonElement>('button')!.click(); await first.dispose();
    const second = renderIntegrationPayload(container, row('3'), page); scopes.push(second);
    container.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(container.querySelector('pre')?.textContent).toContain('B only'));
    slow.resolve(response('<html><a href="soapresponse.nl?id=2">Response</a></html>')); await Promise.resolve();
    expect(container.querySelectorAll('pre')).toHaveLength(1); expect(container.querySelector('script')).toBeNull();
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes('soapresponse.nl?id=2'))).toHaveLength(0);
  });
  it('loads list and current logs automatically, preserves locale state and aborts both reads on close', async () => {
    const slow = deferred<Response>(); const fetcher = vi.fn().mockReturnValue(slow.promise); vi.stubGlobal('fetch', fetcher);
    const container = mount(); const lifecycle = scope();
    renderIntegrationLogReportingPanel(container, { url: page, scope: lifecycle }, helpers);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls.map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/app/common/integration/integrapplist.nl', '/app/common/integration/integrapp.nl',
    ]);
    const signals = fetcher.mock.calls.map(([, init]) => (init as RequestInit).signal!);
    const id = container.querySelector<HTMLSelectElement>('[data-testid="integration-report-id"]')!;
    expect(id.value).toBe('42'); id.focus(); await setLocalePreference('fr');
    expect(document.activeElement).toBe(id); expect(id.value).toBe('42');
    expect(container.querySelector('.nsp-rds-field-label')?.textContent).toBe('Intégration');
    expect(container.querySelector<HTMLButtonElement>('[data-testid="integration-report-load"]')!.disabled).toBe(true);
    await lifecycle.dispose(); slow.resolve(response('<input id="name" value="Fixture">')); await Promise.resolve();
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2); expect(container.childElementCount).toBe(0);
  });
});

describe('SOAP clipboard confirmation', () => {
  it('keeps the focused copy control and XML text when changing locale inside the isolated modal', async () => {
    showSoapXmlModal('Fixture', '<response>unchanged</response>', document);
    const root = soapRoot()!;
    const copy = root.querySelector<HTMLButtonElement>('[data-testid="soap-copy-btn"]')!;
    const xml = root.querySelector('[data-testid="soap-xml-content"]')?.textContent;
    copy.focus(); await setLocalePreference('fr');
    expect(root.activeElement).toBe(copy);
    expect(copy.textContent).toContain('Copier XML');
    expect(root.querySelector('[data-testid="soap-xml-content"]')?.textContent).toBe(xml);
    expect(document.querySelector('[data-testid="soap-xml-modal"]')).toBeNull();
    closeSoapXmlModal(document);
    expect(document.querySelector('[data-nsp-overlay-owner="soap-log-modal-viewer"]')).toBeNull();
  });
  it('shows success only after clipboard resolution, reports failures and ignores completion after close', async () => {
    const pending = deferred<void>(); const writeText = vi.fn().mockReturnValueOnce(pending.promise).mockRejectedValue(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    showSoapXmlModal('Fixture', '<response>one</response>', document);
    soapRoot()?.querySelector<HTMLButtonElement>('[data-testid="soap-copy-btn"]')!.click();
    expect(soapRoot()?.querySelector('[data-testid="soap-copy-status"]')?.textContent).toBe('Copying…');
    pending.resolve(); await vi.waitFor(() => expect(soapRoot()?.querySelector('[data-testid="soap-copy-status"]')?.textContent).toBe('Copied'));
    soapRoot()?.querySelector<HTMLButtonElement>('[data-testid="soap-copy-btn"]')!.click();
    await vi.waitFor(() => expect(soapRoot()?.querySelector('[data-testid="soap-copy-status"]')?.textContent).toContain('Copy failed'));
    const late = deferred<void>(); writeText.mockReturnValue(late.promise);
    soapRoot()?.querySelector<HTMLButtonElement>('[data-testid="soap-copy-btn"]')!.click();
    closeSoapXmlModal(document); late.resolve(); await Promise.resolve(); expect(soapRoot()?.querySelector('[data-testid="soap-xml-modal"]')).toBeFalsy();
  });
});
