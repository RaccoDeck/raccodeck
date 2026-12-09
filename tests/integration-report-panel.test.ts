// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resetObserverBus } from '../src/core/observer/observer-bus';
import { integrationReportCsv, renderIntegrationLogReportingPanel } from '../src/modules/integration-log-reporting/module.entry';
import type { IntegrationLogReport, IntegrationLogRow } from '../src/modules/integration-log-reporting/report-reader';
import { integrationReportCss } from '../src/modules/integration-log-reporting/report-styles';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';

const mocks = vi.hoisted(() => ({ loadChoices: vi.fn(), loadReport: vi.fn(), download: vi.fn() }));
// These mocks isolate the panel's interactions. Bounded authenticated reads and
// service-table parsing are exercised separately against the real reader.
vi.mock('../src/modules/integration-log-reporting/report-reader', async (original) => ({
  ...await original<typeof import('../src/modules/integration-log-reporting/report-reader')>(),
  loadIntegrationChoices: mocks.loadChoices,
  loadIntegrationReport: mocks.loadReport,
}));
vi.mock('../src/core/export/download', () => ({ downloadTextFile: mocks.download }));
vi.mock('../src/core/ui-kit/workbench', () => ({ openWorkbench: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'auto' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));

const PAGE = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=42';
const HOME = 'https://123.app.netsuite.com/app/center/card.nl';
type NativeLogRow = Omit<IntegrationLogRow, 'fields'> & { fields: NonNullable<IntegrationLogRow['fields']> };
type NativeLogReport = Omit<IntegrationLogReport, 'rows' | 'services'> & { rows: NativeLogRow[]; services: NonNullable<IntegrationLogReport['services']> };
const scopes: LifecycleScope[] = [];
const choices = {
  items: [
    { id: '42', name: 'Orders & Fulfillment', href: PAGE },
    { id: '77', name: 'Finance Exchange', href: PAGE.replace('42', '77') },
  ],
  status: 'complete', issues: [],
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => { resolve = complete; reject = fail; });
  return { promise, resolve, reject };
}
function logRow(type: string, id: string, values: Record<string, string>, detailUrl?: string): NativeLogRow {
  return {
    id, type, time: '2026-09-10 10:00', duration: 1, status: 'SUCCESS', user: 'Fixture operator',
    httpStatus: '200', url: '', method: '', name: '', resource: '', ...values, detailUrl,
    fields: Object.entries(values).map(([key, value]) => ({ key, label: key === 'resource' ? 'MCP resource' : key === 'name' ? 'RESTlet script' : key === 'method' ? 'HTTP method' : key, value })),
  };
}
function makeReport(integrationId = '42'): NativeLogReport {
  const rows = [
    logRow('SOAP', 'soap-1', { time: 'SOAP morning', status: 'SUCCESS', method: 'get' }, '/app/common/integration/soaplog.nl?id=2'),
    logRow('REST Web Services', 'rest-1', { time: 'REST morning', status: 'FAILED', method: 'PATCH' }),
    logRow('RESTlets', 'restlet-1', { time: 'Script morning', status: 'SUCCESS', name: 'customscript_sync' }),
    logRow('MCP', 'mcp-1', { time: 'MCP morning', status: 'SUCCESS', resource: 'SuiteQL resource' }),
  ];
  const machineByType: Record<string, string> = { SOAP: 'soaplog', 'REST Web Services': 'restwslog', RESTlets: 'restletlog', MCP: 'mcpwslog' };
  return {
    integrationId, integrationName: integrationId === '42' ? 'Orders & Fulfillment' : 'Finance Exchange', rows,
    status: 'complete', unavailable: [], issues: [],
    services: rows.map((row) => ({
      machine: machineByType[row.type], label: row.type, status: 'complete',
      columns: row.fields.map(({ key, label }) => ({ key, label })), rowCount: 1, issues: [],
    })),
  };
}
function mount(url = PAGE) {
  const scope = new LifecycleScope(); scopes.push(scope);
  const host = document.createElement('div'); document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const container = document.createElement('div'); shadow.append(container);
  const helpers = { close: vi.fn(), openFeature: vi.fn(), setBusy: vi.fn(), setStatus: vi.fn() };
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  renderIntegrationLogReportingPanel(container, { url, scope }, helpers);
  const element = <T extends HTMLElement>(id: string) => container.querySelector<T>(`[data-testid="integration-report-${id}"]`)!;
  return { host, shadow, container, scope, helpers, element };
}
function change(control: HTMLSelectElement | HTMLInputElement, value: string) {
  control.value = value;
  control.dispatchEvent(new Event(control.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
}
async function load(mounted: ReturnType<typeof mount>) {
  await vi.waitFor(() => expect(mounted.element<HTMLSelectElement>('id').textContent).toContain('Finance Exchange'));
  await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
}
function assertNoSuccess(helpers: ReturnType<typeof mount>['helpers']) {
  expect(helpers.setStatus).not.toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' }));
}
function assertLiveStatus(element: HTMLElement, visuallyHidden: boolean) {
  expect(element.getAttribute('role')).toBe('status');
  expect(element.getAttribute('aria-live')).toBe('polite');
  expect(element.getAttribute('aria-atomic')).toBe('true');
  expect(element.hidden).toBe(false);
  expect(element.getAttribute('aria-hidden')).not.toBe('true');
  expect(element.classList.contains('nsp-integration-sr-only')).toBe(visuallyHidden);
}

describe('Integration Log Reporting panel controls and lifetime', () => {
  beforeEach(async () => {
    vi.clearAllMocks(); mocks.loadChoices.mockReset(); mocks.loadReport.mockReset();
    mocks.loadChoices.mockResolvedValue(choices); mocks.loadReport.mockImplementation(async (id: string) => makeReport(id));
    document.body.replaceChildren(); document.title = '';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE);
    disposeLocaleRuntime(); await initializeLocale();
  });
  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    resetObserverBus(); disposeLocaleRuntime(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  it('loads the list on Home without choosing an integration and loads only the user selection', async () => {
    const mounted = mount(HOME);
    expect(mocks.loadChoices).toHaveBeenCalledOnce(); expect(mocks.loadReport).not.toHaveBeenCalled();
    expect(mounted.element('id').tagName).toBe('SELECT');
    await vi.waitFor(() => expect(mounted.element<HTMLSelectElement>('id').textContent).toContain('Orders & Fulfillment'));
    expect(mounted.element<HTMLSelectElement>('id').textContent).toContain('Finance Exchange');
    expect(mounted.element<HTMLSelectElement>('id').value).toBe('');
    expect(mounted.element<HTMLButtonElement>('load').disabled).toBe(true);
    expect(mocks.loadReport).not.toHaveBeenCalled();
    change(mounted.element<HTMLSelectElement>('id'), '77');
    expect(mocks.loadReport.mock.calls[0][0]).toBe('77');
    expect(mocks.loadReport).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
    change(mounted.element<HTMLSelectElement>('id'), '77');
    expect(mocks.loadReport).toHaveBeenCalledOnce();
  });

  it('loads the native integration and list once in parallel after mounting', async () => {
    const pendingChoices = deferred<typeof choices>(); mocks.loadChoices.mockReturnValue(pendingChoices.promise);
    const pendingReport = deferred<IntegrationLogReport>(); mocks.loadReport.mockReturnValue(pendingReport.promise);
    const mounted = mount();
    expect(mocks.loadChoices).toHaveBeenCalledOnce(); expect(mocks.loadReport).toHaveBeenCalledOnce();
    expect(mocks.loadReport.mock.calls[0][0]).toBe('42');
    expect(mounted.element<HTMLSelectElement>('id').disabled).toBe(false);
    expect(mounted.element<HTMLButtonElement>('load').disabled).toBe(true);
    expect(mounted.element<HTMLButtonElement>('integrations-load').disabled).toBe(true);
    mounted.element<HTMLButtonElement>('load').dispatchEvent(new Event('click'));
    mounted.element<HTMLButtonElement>('integrations-load').dispatchEvent(new Event('click'));
    expect(mocks.loadChoices).toHaveBeenCalledOnce(); expect(mocks.loadReport).toHaveBeenCalledOnce();
    pendingChoices.resolve(choices); pendingReport.resolve(makeReport()); await load(mounted);
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('keeps successful announcements accessible without repeating visible status banners', async () => {
    const report = makeReport();
    report.services.forEach((group) => { group.pagesLoaded = 1; group.pagesDeclared = 1; });
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount();
    const status = mounted.element('status'); const listStatus = mounted.element('list-status');
    assertLiveStatus(status, false); assertLiveStatus(listStatus, false);
    expect(status.textContent).toContain('Loading integration logs');
    expect(listStatus.textContent).toContain('Loading available integrations');
    await load(mounted);
    expect(mounted.element('status')).toBe(status); expect(mounted.element('list-status')).toBe(listStatus);
    assertLiveStatus(status, true); assertLiveStatus(listStatus, true);
    expect(status.textContent).toBe('Log report ready.');
    expect(listStatus.textContent).toContain('current role’s accessible list');
    for (const group of mounted.container.querySelectorAll<HTMLElement>('[data-service]')) {
      assertLiveStatus(group.querySelector<HTMLElement>('.nsp-rds-status')!, true);
      const pages = group.querySelector<HTMLElement>('.nsp-integration-page-summary')!;
      expect(pages.textContent).toContain('1 / 1 pages loaded.');
      expect(pages.hidden).toBe(false);
      expect(pages.closest('[data-testid="integration-report-service-toggle"]')).not.toBeNull();
    }
    await setLocalePreference('fr');
    expect(mounted.element('status')).toBe(status); expect(mounted.element('list-status')).toBe(listStatus);
    assertLiveStatus(status, true); assertLiveStatus(listStatus, true);
    expect(mounted.container.querySelector('.nsp-integration-page-summary')?.textContent).toContain('1 / 1 pages chargées.');
  });

  it('makes pending list and log announcements visible until loading completes', async () => {
    const pendingChoices = deferred<typeof choices>(); mocks.loadChoices.mockReturnValue(pendingChoices.promise);
    const pendingReport = deferred<IntegrationLogReport>(); mocks.loadReport.mockReturnValue(pendingReport.promise);
    const mounted = mount();
    const listStatus = mounted.element('list-status'); const status = mounted.element('status');
    mounted.element<HTMLButtonElement>('integrations-load').click();
    assertLiveStatus(listStatus, false); expect(listStatus.getAttribute('aria-busy')).toBe('true');
    expect(listStatus.textContent).toContain('Loading available integrations');
    pendingChoices.resolve(choices);
    await vi.waitFor(() => expect(listStatus.getAttribute('aria-busy')).toBe('false'));
    assertLiveStatus(listStatus, true);
    mounted.element<HTMLButtonElement>('load').click();
    assertLiveStatus(status, false); expect(status.getAttribute('aria-busy')).toBe('true');
    expect(status.textContent).toContain('Loading integration logs');
    expect(mounted.element<HTMLButtonElement>('csv').disabled).toBe(true);
    pendingReport.resolve(makeReport());
    await vi.waitFor(() => expect(status.getAttribute('aria-busy')).toBe('false'));
    assertLiveStatus(status, true);
  });

  it.each(['list', 'logs'] as const)('keeps the shared loading state busy after %s finishes first', async (first) => {
    const list = deferred<typeof choices>(); const logs = deferred<IntegrationLogReport>();
    mocks.loadChoices.mockReturnValue(list.promise); mocks.loadReport.mockReturnValue(logs.promise);
    const mounted = mount();
    const refreshList = mounted.element<HTMLButtonElement>('integrations-load');
    const refreshLogs = mounted.element<HTMLButtonElement>('load');
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(true);
    if (first === 'list') list.resolve(choices); else logs.resolve(makeReport());
    await vi.waitFor(() => expect((first === 'list' ? refreshList : refreshLogs).disabled).toBe(false));
    expect((first === 'list' ? refreshLogs : refreshList).disabled).toBe(true);
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(true);
    expect(mounted.container.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
    if (first === 'list') logs.resolve(makeReport()); else list.resolve(choices);
    await vi.waitFor(() => expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false));
    expect(refreshList.disabled).toBe(false); expect(refreshLogs.disabled).toBe(false);
  });

  it.each(['list', 'logs'] as const)('keeps the independent read usable when the initial %s request fails', async (failed) => {
    const list = deferred<typeof choices>(); const logs = deferred<IntegrationLogReport>();
    mocks.loadChoices.mockReturnValue(list.promise); mocks.loadReport.mockReturnValue(logs.promise);
    const mounted = mount();
    if (failed === 'list') list.reject(new Error('Synthetic failure')); else logs.reject(new Error('Synthetic failure'));
    const failedStatus = mounted.element(failed === 'list' ? 'list-status' : 'status');
    await vi.waitFor(() => expect(failedStatus.getAttribute('aria-busy')).toBe('false'));
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(true);
    if (failed === 'list') logs.resolve(makeReport()); else list.resolve(choices);
    await vi.waitFor(() => expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false));
    expect(mounted.element<HTMLSelectElement>('id').disabled).toBe(false);
    expect(mounted.element<HTMLSelectElement>('id').value).toBe('42');
    expect(failedStatus.textContent).toContain(failed === 'list' ? 'could not be loaded' : 'Logs unavailable');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(failed === 'list' ? 4 : 0);
    expect(mounted.element<HTMLButtonElement>('csv').disabled).toBe(failed !== 'list');
    mocks.loadChoices.mockResolvedValue(choices); mocks.loadReport.mockResolvedValue(makeReport());
    mounted.element<HTMLButtonElement>(failed === 'list' ? 'integrations-load' : 'load').click();
    await load(mounted);
    expect(mocks.loadChoices).toHaveBeenCalledTimes(failed === 'list' ? 2 : 1);
    expect(mocks.loadReport).toHaveBeenCalledTimes(failed === 'logs' ? 2 : 1);
  });

  it('retains filters for both refresh commands and resets them only on a new integration', async () => {
    const mounted = mount(); await load(mounted);
    const service = mounted.element<HTMLSelectElement>('service'); const filter = mounted.element<HTMLInputElement>('filter');
    change(service, 'MCP'); change(filter, 'SuiteQL');
    mounted.element<HTMLButtonElement>('integrations-load').click();
    await vi.waitFor(() => expect(mounted.element<HTMLButtonElement>('integrations-load').disabled).toBe(false));
    expect(mocks.loadReport).toHaveBeenCalledOnce(); expect(service.value).toBe('MCP'); expect(filter.value).toBe('SuiteQL');
    mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.element<HTMLButtonElement>('load').disabled).toBe(false));
    expect(mocks.loadReport).toHaveBeenCalledTimes(2); expect(service.value).toBe('MCP'); expect(filter.value).toBe('SuiteQL');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(1);
    change(mounted.element<HTMLSelectElement>('id'), '77');
    expect(service.value).toBe('all'); expect(filter.value).toBe('');
    expect(mocks.loadReport).toHaveBeenCalledTimes(3);
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
  });

  it('cancels rapid A to B to C selections and permits only the latest result, progress and busy state', async () => {
    const first = deferred<IntegrationLogReport>(); const second = deferred<IntegrationLogReport>(); const third = deferred<IntegrationLogReport>();
    mocks.loadReport.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
    mocks.loadChoices.mockResolvedValue({ ...choices, items: [...choices.items, { id: '99', name: 'Third integration', href: PAGE.replace('42', '99') }] });
    const mounted = mount();
    await vi.waitFor(() => expect(mounted.element('id').textContent).toContain('Third integration'));
    change(mounted.element<HTMLSelectElement>('id'), '77');
    change(mounted.element<HTMLSelectElement>('id'), '99');
    expect(mocks.loadReport.mock.calls.map(([id]) => id)).toEqual(['42', '77', '99']);
    const signals = mocks.loadReport.mock.calls.map((call) => call[2] as AbortSignal);
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true, false]);
    mounted.helpers.setBusy.mockClear(); mounted.helpers.setStatus.mockClear();
    mocks.loadReport.mock.calls[0][3]('SOAP', 25, 50);
    first.resolve(makeReport('42')); second.reject(new Error('Cancelled stale request'));
    await Promise.resolve(); await Promise.resolve();
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(mounted.element('status').textContent).not.toContain('25/50');
    expect(mounted.helpers.setBusy).not.toHaveBeenCalled(); expect(mounted.helpers.setStatus).not.toHaveBeenCalled();
    third.resolve(makeReport('99'));
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
    mounted.element<HTMLButtonElement>('json').click();
    expect(JSON.parse(mocks.download.mock.calls[0][1]).integrationId).toBe('99');
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('clears selection without issuing a read and keeps a pending list independently busy', async () => {
    const list = deferred<typeof choices>(); const logs = deferred<IntegrationLogReport>();
    mocks.loadChoices.mockReturnValue(list.promise); mocks.loadReport.mockReturnValue(logs.promise);
    const mounted = mount();
    const signal = mocks.loadReport.mock.calls[0][2] as AbortSignal;
    change(mounted.element<HTMLSelectElement>('id'), '');
    expect(signal.aborted).toBe(true); expect(mocks.loadReport).toHaveBeenCalledOnce();
    expect(mounted.element<HTMLButtonElement>('load').disabled).toBe(true);
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(true);
    logs.resolve(makeReport()); list.resolve(choices);
    await vi.waitFor(() => expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false));
    expect(mounted.element<HTMLSelectElement>('id').value).toBe('');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
  });

  it('localizes refresh commands without restarting automatic reads or replacing controls', async () => {
    const list = deferred<typeof choices>(); const logs = deferred<IntegrationLogReport>();
    mocks.loadChoices.mockReturnValue(list.promise); mocks.loadReport.mockReturnValue(logs.promise);
    const mounted = mount(); const select = mounted.element<HTMLSelectElement>('id'); select.focus();
    const refreshList = mounted.element<HTMLButtonElement>('integrations-load'); const refreshLogs = mounted.element<HTMLButtonElement>('load');
    expect(refreshList.textContent).toBe('Refresh integrations'); expect(refreshLogs.textContent).toBe('Refresh logs');
    expect(refreshList.querySelector('svg')).not.toBeNull(); expect(refreshLogs.querySelector('svg')).not.toBeNull();
    await setLocalePreference('fr');
    expect(mounted.shadow.activeElement).toBe(select); expect(mounted.element('id')).toBe(select); expect(select.value).toBe('42');
    expect(refreshList.textContent).toBe('Actualiser les intégrations'); expect(refreshLogs.textContent).toBe('Actualiser les logs');
    expect(mocks.loadChoices).toHaveBeenCalledOnce(); expect(mocks.loadReport).toHaveBeenCalledOnce();
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(true);
  });

  it.each(['partial', 'unsupported', 'error'] as const)('keeps %s report and service diagnostics visible', async (state) => {
    const report = makeReport(); report.status = state;
    const mcp = report.services.find((group) => group.label === 'MCP')!;
    mcp.status = state; mcp.issues = [{ machine: 'MCP', reason: state === 'error' ? 'request-failed' : 'unsupported-structure' }];
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
    assertLiveStatus(mounted.element('status'), false);
    expect(mounted.element('status').dataset.tone).toBe('warning');
    assertLiveStatus(mounted.container.querySelector<HTMLElement>('[data-service="MCP"] .nsp-rds-status')!, false);
    expect(mounted.container.querySelector('[data-service="MCP"] .nsp-rds-badge')?.textContent).toContain('Incomplete');
  });

  it('restores a visible error after a successful list or report refresh rejects', async () => {
    const mounted = mount(); await load(mounted);
    mocks.loadChoices.mockRejectedValue(new Error('Synthetic list unavailable'));
    mounted.element<HTMLButtonElement>('integrations-load').click();
    await vi.waitFor(() => expect(mounted.element('list-status').textContent).toContain('could not be loaded'));
    assertLiveStatus(mounted.element('list-status'), false);
    expect(mounted.element('list-status').getAttribute('aria-busy')).toBe('false');
    mocks.loadReport.mockRejectedValue(new Error('Synthetic report unavailable'));
    mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.element('status').textContent).toContain('Logs unavailable'));
    assertLiveStatus(mounted.element('status'), false);
    expect(mounted.element('status').getAttribute('aria-busy')).toBe('false');
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
  });

  it('groups compact export labels with counts while retaining full EN/FR action names and focus', async () => {
    const mounted = mount(); await load(mounted);
    const csv = mounted.element<HTMLButtonElement>('csv'); const json = mounted.element<HTMLButtonElement>('json');
    const metadata = mounted.container.querySelector('.nsp-integration-metadata')!;
    expect(metadata.contains(csv)).toBe(true); expect(metadata.contains(json)).toBe(true);
    expect(metadata.contains(mounted.element('empty-services'))).toBe(true);
    expect(metadata.querySelector('.nsp-integration-note')?.textContent).toContain('4 / 4 log rows.');
    for (const [control, format] of [[csv, 'CSV'], [json, 'JSON']] as const) {
      expect(control.querySelector('[data-nsp-button-label]')?.textContent).toBe(format);
      expect(control.title).toBe('Download ' + format);
      expect(control.getAttribute('aria-label')).toBe('Download ' + format);
      expect(control.querySelector('svg')).not.toBeNull();
    }
    csv.focus(); await setLocalePreference('fr');
    expect(mounted.shadow.activeElement).toBe(csv);
    for (const [control, format] of [[csv, 'CSV'], [json, 'JSON']] as const) {
      expect(control.querySelector('[data-nsp-button-label]')?.textContent).toBe(format);
      expect(control.title).toBe('Télécharger le ' + format);
      expect(control.getAttribute('aria-label')).toBe('Télécharger le ' + format);
    }
    expect(mocks.loadReport).toHaveBeenCalledTimes(1); expect(mocks.download).not.toHaveBeenCalled();
  });

  it('reads the native VIEW name before fetching and preserves it when a report has only an ID', async () => {
    const native = document.createElement('span'); native.id = 'name_val'; native.textContent = 'Native Bridge'; document.body.append(native);
    const report = makeReport(); report.integrationName = '42'; mocks.loadReport.mockResolvedValue(report);
    mocks.loadChoices.mockRejectedValue(new Error('Synthetic list unavailable'));
    const mounted = mount();
    expect(mounted.element<HTMLSelectElement>('id').selectedOptions[0].textContent).toBe('Native Bridge (#42)');
    expect(mocks.loadChoices).toHaveBeenCalledOnce(); expect(mocks.loadReport).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
    expect([...mounted.container.querySelectorAll('.nsp-integration-note')].some((item) => item.textContent?.startsWith('Native Bridge (#42) —'))).toBe(true);
    mounted.element<HTMLButtonElement>('json').click();
    expect(JSON.parse(mocks.download.mock.calls[0][1]).integrationName).toBe('Native Bridge');
    await setLocalePreference('fr');
    expect(mounted.element<HTMLSelectElement>('id').selectedOptions[0].textContent).toBe('Native Bridge (#42)');
  });

  it('enriches the selected option from the fetched native record while the list is still pending', async () => {
    mocks.loadChoices.mockReturnValue(deferred<typeof choices>().promise);
    const mounted = mount();
    await vi.waitFor(() => expect(mounted.element<HTMLSelectElement>('id').selectedOptions[0].textContent).toBe('Orders & Fulfillment (#42)'));
    expect(mocks.loadChoices).toHaveBeenCalledOnce();
  });

  it('keeps independent accordion state through filtering, sorting and locale updates', async () => {
    const mounted = mount(); await load(mounted);
    const selector = '[data-service="SOAP"] [data-testid="integration-report-service-toggle"]';
    const toggle = mounted.container.querySelector<HTMLButtonElement>(selector)!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true'); toggle.click();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(mounted.container.querySelector<HTMLElement>('[data-service="SOAP"] .nsp-integration-service-content')!.hidden).toBe(true);
    expect(mounted.container.querySelector('[data-service="MCP"] [aria-expanded="true"]')).not.toBeNull();
    change(mounted.element<HTMLInputElement>('filter'), 'morning');
    expect(mounted.container.querySelector(selector)?.getAttribute('aria-expanded')).toBe('false');
    const retained = mounted.container.querySelector<HTMLButtonElement>(selector)!; retained.focus();
    await setLocalePreference('fr'); expect(mounted.shadow.activeElement).toBe(retained);
    expect(retained.getAttribute('aria-expanded')).toBe('false');
    expect(mocks.loadReport).toHaveBeenCalledTimes(1);
  });

  it('keeps full-cell sort hover and inset focus compatible with Firefox 115', () => {
    // Contract only: actual hit areas and outline geometry are checked in both browsers.
    expect(integrationReportCss).toMatch(/\.nsp-integration-sort::before\s*\{[^}]*inset: 0/);
    expect(integrationReportCss).toContain('th[aria-sort]:hover');
    expect(integrationReportCss).toMatch(/th\[aria-sort\]:focus-within\s*\{[^}]*outline-offset: -2px/);
    expect(integrationReportCss).not.toMatch(/^[^\n]*:has\([^\n]*\{/m);
  });

  it('sorts loaded rows numerically with stable ties, accessible headers, preserved focus and matching exports', async () => {
    const report = makeReport();
    const rows = [logRow('MCP', 'slow', { duration: '10' }), logRow('MCP', 'fast', { duration: '2' }), logRow('MCP', 'tie', { duration: '2' })];
    report.rows = rows; report.services = [{ machine: 'mcpwslog', label: 'MCP', status: 'complete', rowCount: 3, issues: [], columns: [{ key: 'duration', label: 'Duration (Secs)' }] }];
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(3));
    const order = () => [...mounted.container.querySelectorAll<HTMLElement>('tbody tr')].map((row) => row.dataset.logId);
    mounted.container.scrollTop = 420; mounted.container.scrollLeft = 12;
    mounted.container.querySelector<HTMLElement>('[data-scroll-machine="mcpwslog"]')!.scrollLeft = 95;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    mounted.container.querySelector<HTMLButtonElement>('[data-sort-key="duration"]')!.click();
    expect(mounted.container.scrollTop).toBe(420); expect(mounted.container.scrollLeft).toBe(12);
    expect(mounted.container.querySelector<HTMLElement>('[data-scroll-machine="mcpwslog"]')!.scrollLeft).toBe(95);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(order()).toEqual(['fast', 'tie', 'slow']); expect(mounted.container.querySelector('th')?.getAttribute('aria-sort')).toBe('ascending');
    const sort = mounted.container.querySelector<HTMLButtonElement>('[data-sort-key="duration"]')!;
    expect(mounted.shadow.activeElement).toBe(sort);
    await setLocalePreference('fr'); expect(mounted.shadow.activeElement).toBe(sort);
    expect(sort.getAttribute('aria-label')).toBe('Trier Duration (Secs) par ordre décroissant');
    sort.click(); expect(order()).toEqual(['slow', 'fast', 'tie']);
    expect(mounted.container.querySelector('th')?.getAttribute('aria-sort')).toBe('descending');
    mounted.element<HTMLButtonElement>('json').click();
    const exported = JSON.parse(mocks.download.mock.calls[0][1]);
    expect(exported.rows.map((row: IntegrationLogRow) => row.id)).toEqual(order());
    expect(exported.sorts.mcpwslog).toEqual({ key: 'duration', direction: 'descending' });
    mounted.element<HTMLButtonElement>('csv').click();
    expect(mocks.download.mock.calls[1][1]).toBe('\uFEFFType,MCP: duration\nMCP,10\nMCP,2\nMCP,2');
    expect(mocks.loadReport).toHaveBeenCalledTimes(1); expect(report.rows.map((row) => row.id)).toEqual(['slow', 'fast', 'tie']);
  });

  it('identifies a failed later page while preserving rows and never hides partial zero-row services', async () => {
    const report = makeReport(); report.status = 'partial';
    const mcp = report.services.find((group) => group.label === 'MCP')!;
    mcp.status = 'partial'; mcp.pagesLoaded = 1; mcp.pagesDeclared = 9;
    mcp.issues = [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }];
    const soap = report.services[0]; soap.status = 'error'; soap.rowCount = 0; soap.issues = [{ machine: 'SOAP', reason: 'request-failed', stage: 'range', page: 1 }];
    report.rows = report.rows.filter((row) => row.type !== 'SOAP'); mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(3));
    const text = mounted.container.querySelector('[data-service="MCP"] .nsp-rds-status')!.textContent;
    expect(text).toContain('1 / 9 pages loaded.'); expect(text).toContain('Page 2:'); expect(text).toContain('previously loaded rows are preserved');
    expect(text).not.toContain('this does not mean there are no logs');
    expect(mounted.container.querySelector('[data-service="SOAP"]')?.textContent).toContain('Request failed');
  });

  it('reconciles complete list refreshes but preserves the selected option while its logs are pending', async () => {
    const mounted = mount();
    const select = mounted.element<HTMLSelectElement>('id');
    const refresh = mounted.element<HTMLButtonElement>('integrations-load');
    refresh.click();
    await vi.waitFor(() => expect(select.textContent).toContain('Finance Exchange'));
    const pending = deferred<IntegrationLogReport>(); mocks.loadReport.mockReturnValue(pending.promise);
    change(select, '77');
    const selected = select.selectedOptions[0];
    const signal = mocks.loadReport.mock.calls[1][2] as AbortSignal;
    mocks.loadChoices.mockResolvedValue({
      status: 'complete', issues: [],
      items: [{ id: '99', name: 'Additional Integration', href: PAGE.replace('42', '99') }],
    });
    refresh.click();
    await vi.waitFor(() => expect(refresh.disabled).toBe(false));
    expect(select.value).toBe('77'); expect(select.selectedOptions[0]).toBe(selected);
    expect([...select.options].map((option) => option.value)).toEqual(['', '77', '99']);
    expect(signal.aborted).toBe(false); expect(mocks.loadReport).toHaveBeenCalledTimes(2);
    pending.resolve(makeReport('77'));
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4));
    expect(mounted.container.textContent).toContain('Finance Exchange (#77)');
  });

  it('keeps previous options and selection on a partial list refresh and discloses incompleteness', async () => {
    const mounted = mount();
    const select = mounted.element<HTMLSelectElement>('id');
    const refresh = mounted.element<HTMLButtonElement>('integrations-load');
    refresh.click();
    await vi.waitFor(() => expect(select.textContent).toContain('Finance Exchange'));
    const selected = select.selectedOptions[0];
    mocks.loadChoices.mockResolvedValue({
      status: 'partial', issues: [{ reason: 'limit' }],
      items: [{ id: '99', name: 'Additional Integration', href: PAGE.replace('42', '99') }],
    });
    refresh.click();
    await vi.waitFor(() => expect(select.textContent).toContain('Additional Integration'));
    expect(select.value).toBe('42'); expect(select.selectedOptions[0]).toBe(selected);
    expect([...select.options].map((option) => option.value)).toEqual(['', '42', '77', '99']);
    expect(mounted.element('list-status').textContent).toContain('Partial integration list');
    expect(mounted.element('list-status').dataset.tone).toBe('warning');
    assertLiveStatus(mounted.element('list-status'), false);
    expect(mocks.loadReport).toHaveBeenCalledOnce();
  });

  it('filters by service and text, resets both without fetching, and shows matching native columns', async () => {
    const mounted = mount(); await load(mounted);
    const service = mounted.element<HTMLSelectElement>('service');
    const filter = mounted.element<HTMLInputElement>('filter');
    change(service, 'MCP');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(mounted.container.querySelector('table')?.textContent).toContain('MCP resource');
    expect(mounted.container.querySelector('table')?.textContent).not.toContain('RESTlet script');
    change(filter, 'SuiteQL');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(1);
    const help = mounted.container.querySelector<HTMLElement>(`#${filter.getAttribute('aria-describedby')}`)!;
    expect(help.hidden).toBe(false); expect(help.classList.contains('nsp-integration-sr-only')).toBe(false);
    expect(help.textContent).toContain('does not change NetSuite’s date range or fetch older logs');
    mounted.element<HTMLButtonElement>('reset').click();
    expect(service.value).toBe('all'); expect(filter.value).toBe('');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(4);
    expect(mocks.loadChoices).toHaveBeenCalledTimes(1); expect(mocks.loadReport).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['SOAP', 'get', 'RESTlet script'],
    ['REST Web Services', 'PATCH', 'MCP resource'],
    ['RESTlets', 'customscript_sync', 'HTTP method'],
    ['MCP', 'SuiteQL resource', 'RESTlet script'],
  ])('renders the %s service without projecting unrelated service columns', async (service, value, absentColumn) => {
    const mounted = mount(); await load(mounted);
    change(mounted.element<HTMLSelectElement>('service'), service);
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(mounted.container.querySelector('tbody')?.textContent).toContain(value);
    expect([...mounted.container.querySelectorAll('th')].map((cell) => cell.textContent).join(' ')).not.toContain(absentColumn);
    expect([...mounted.container.querySelectorAll('th')].every((cell) => cell.scope === 'col')).toBe(true);
  });

  it('omits unsupported MCP details and disables exports when no filtered rows remain', async () => {
    const mounted = mount(); await load(mounted);
    change(mounted.element<HTMLSelectElement>('service'), 'MCP');
    expect(mounted.element<HTMLButtonElement>('details')).toBeNull();
    expect([...mounted.container.querySelectorAll('th')].map((cell) => cell.textContent)).not.toContain('Details');
    change(mounted.element<HTMLInputElement>('filter'), 'no matching log');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    const noMatches = mounted.container.querySelector<HTMLElement>('[data-service="MCP"] .nsp-rds-status')!;
    assertLiveStatus(noMatches, false); expect(noMatches.textContent).toContain('No loaded rows match these filters.');
    expect(mounted.element<HTMLButtonElement>('csv').disabled).toBe(true);
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
    mounted.element<HTMLButtonElement>('csv').click(); mounted.element<HTMLButtonElement>('json').click();
    expect(mocks.download).not.toHaveBeenCalled();
  });

  it('distinguishes an unrecognized service from a recognized empty table', async () => {
    const report = makeReport();
    report.rows = report.rows.filter((row) => !['RESTlets', 'MCP'].includes(row.type));
    report.status = 'partial'; report.unavailable = ['MCP'];
    report.issues = [{ machine: 'MCP', reason: 'unsupported-structure' }];
    const restlet = report.services.find((service) => service.label === 'RESTlets')!;
    restlet.rowCount = 0;
    const mcp = report.services.find((service) => service.label === 'MCP')!;
    mcp.status = 'unsupported'; mcp.columns = []; mcp.rowCount = 0;
    mcp.issues = [{ machine: 'MCP', reason: 'unsupported-structure' }];
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount();
    mounted.element<HTMLButtonElement>('load').click();
    await vi.waitFor(() => expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(2));
    expect(mounted.container.querySelector('[data-service="RESTlets"]')).toBeNull();
    mounted.element<HTMLButtonElement>('empty-services').click();
    expect(mounted.container.querySelector('[data-service="RESTlets"]')?.textContent).toContain('No logs in the recognized table');
    assertLiveStatus(mounted.container.querySelector<HTMLElement>('[data-service="RESTlets"] .nsp-rds-status')!, false);
    assertLiveStatus(mounted.container.querySelector<HTMLElement>('[data-service="MCP"] .nsp-rds-status')!, false);
    expect(mounted.container.querySelector('[data-service="MCP"]')?.textContent).toContain('this does not mean there are no logs');
    expect(mounted.container.querySelector('[data-service="MCP"]')?.textContent).not.toContain('No logs in the recognized table');
  });

  it('exports only filtered rows while keeping report completeness metadata and excluding loaded payloads', async () => {
    const report = makeReport(); report.status = 'partial';
    report.issues.push({ machine: 'SOAP', reason: 'limit' });
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); await load(mounted);
    change(mounted.element<HTMLSelectElement>('service'), 'RESTlets');
    mounted.element<HTMLButtonElement>('json').click();
    const exported = JSON.parse(mocks.download.mock.calls[0][1]);
    expect(exported.status).toBe('partial'); expect(exported.issues).toContainEqual({ machine: 'SOAP', reason: 'limit' });
    expect(exported.rows).toHaveLength(1); expect(exported.rows[0].type).toBe('RESTlets');
    expect(exported).not.toHaveProperty('payload');
    mounted.element<HTMLButtonElement>('csv').click();
    expect(mocks.download.mock.calls[1][1]).toContain('customscript_sync');
    expect(mocks.download.mock.calls[1][1]).not.toContain('SuiteQL resource');
  });

  it('namespaces native CSV columns and escapes formula or quoted values without changing log data', () => {
    const soap = logRow('SOAP', 'soap-csv', { name: '=1+1', resource: 'Customer, "A"' });
    const mcp = logRow('MCP', 'mcp-csv', { name: '@query', resource: 'SuiteQL' });
    soap.fields.find((field) => field.key === 'resource')!.label = 'Resource';
    const before = JSON.stringify([soap, mcp]);
    const csv = integrationReportCsv([soap, mcp]);
    expect(csv.split('\n')[0]).toContain('SOAP: Resource');
    expect(csv.split('\n')[0]).toContain('MCP: MCP resource');
    expect(csv).toContain("'=1+1"); expect(csv).toContain("'@query");
    expect(csv).toContain('"Customer, ""A"""');
    expect(JSON.stringify([soap, mcp])).toBe(before);
  });

  it('exports MCP native values without invented duration or columns from SOAP', () => {
    const mcp = logRow('MCP', 'mcp-native', { status: 'SUCCESS', resource: 'SuiteQL raw value' });
    const csv = integrationReportCsv([mcp]);
    expect(csv.split('\n')[0]).toBe('Type,MCP: status,MCP: MCP resource');
    expect(csv).not.toContain('Duration'); expect(csv).not.toContain('SOAP');
    expect(csv.split('\n')[1]).toBe('MCP,SUCCESS,SuiteQL raw value');
  });

  it('downloads UTF-8 CSV bytes with one BOM and native accents, not header decorations', async () => {
    const report = makeReport();
    const mcp = report.rows.find((row) => row.type === 'MCP')!;
    const field = mcp.fields.find((item) => item.key === 'resource')!;
    field.label = 'Ressource, "détaillée"'; field.value = 'Équipe — 東京\nDeuxième ligne';
    report.services.find((group) => group.label === 'MCP')!.columns.find((item) => item.key === 'resource')!.label = field.label;
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); await load(mounted);
    change(mounted.element<HTMLSelectElement>('service'), 'MCP');
    const before = JSON.stringify(report);
    // Deliberately add decorative SVG text: exports must use the model, never
    // rendered header text, accessibility labels or sort icons.
    for (const svg of mounted.container.querySelectorAll('th svg')) {
      const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
      title.textContent = 'fixture-sort-decoration'; svg.append(title);
    }
    expect(mounted.container.querySelector('thead')?.textContent).toContain('fixture-sort-decoration');

    const createObjectURL = vi.fn((_blob: Blob) => 'blob:https://123.app.netsuite.com/csv-fixture');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const realDownload = await vi.importActual<typeof import('../src/core/export/download')>('../src/core/export/download');
    mocks.download.mockImplementationOnce(realDownload.downloadTextFile);
    vi.useFakeTimers();
    mounted.element<HTMLButtonElement>('csv').click();
    expect(mocks.download).toHaveBeenCalledWith('integration-42-logs.csv', expect.any(String), 'text/csv;charset=utf-8', document);
    expect(createObjectURL).toHaveBeenCalledOnce(); expect(click).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('text/csv;charset=utf-8');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(3));
    expect(csv).toBe(integrationReportCsv([mcp]));
    expect(csv).not.toContain('\uFEFF');
    expect(csv.split('\n')[0]).toBe('Type,MCP: time,MCP: status,"MCP: Ressource, ""détaillée"""');
    expect(csv).toContain('"Équipe — 東京\nDeuxième ligne"');
    expect(csv).not.toContain('fixture-sort-decoration'); expect(csv).not.toContain('<svg');
    expect(JSON.stringify(report)).toBe(before);
    mounted.element<HTMLButtonElement>('json').click();
    const json = mocks.download.mock.calls[1][1] as string;
    expect(json.charCodeAt(0)).toBe('{'.charCodeAt(0));
    expect(JSON.parse(json).rows[0].fields).toEqual(mcp.fields);
    vi.advanceTimersByTime(2000);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:https://123.app.netsuite.com/csv-fixture');
  });

  it('retains formula neutralization and multiline quoting in UTF-8 CSV data', () => {
    const row = logRow('MCP', 'formula-csv', { name: ' \t+SUM(1,2)', resource: '-1\r\nRésumé', method: '@function', status: '=1+1' });
    const before = JSON.stringify(row);
    const csv = integrationReportCsv([row]);
    expect(csv).toContain('"\' \t+SUM(1,2)"');
    expect(csv).toContain('"\'-1\r\nRésumé"');
    expect(csv).toContain("'@function"); expect(csv).toContain("'=1+1");
    expect(JSON.stringify(row)).toBe(before);
  });

  it('keeps an actually loaded payload out of JSON and CSV reports', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input).includes('soaplog.nl')
      ? new Response('<a href="/app/common/integration/soapresponse.nl?id=2">Response</a>', { headers: { 'content-type': 'text/html' } })
      : new Response('<response>fixture-payload-body-only</response>', { headers: { 'content-type': 'application/xml' } }));
    vi.stubGlobal('fetch', fetcher);
    const mounted = mount(); await load(mounted);
    mounted.container.querySelector<HTMLButtonElement>('tr[data-log-id="soap-1"] [data-testid="integration-report-details"]')!.click();
    mounted.container.querySelector<HTMLButtonElement>('[data-testid="integration-payload-load"]')!.click();
    await vi.waitFor(() => expect(mounted.container.querySelector('pre')?.textContent).toContain('fixture-payload-body-only'));
    expect(fetcher).toHaveBeenCalledTimes(2); expect(mocks.download).not.toHaveBeenCalled();
    mounted.element<HTMLButtonElement>('json').click(); mounted.element<HTMLButtonElement>('csv').click();
    expect(mocks.download).toHaveBeenCalledTimes(2);
    for (const [, content] of mocks.download.mock.calls) expect(content).not.toContain('fixture-payload-body-only');
    expect(JSON.parse(mocks.download.mock.calls[0][1]).rows).toHaveLength(4);
    expect(mounted.container.querySelector('pre')?.textContent).toContain('fixture-payload-body-only');
  });

  it('retains named selection, filter value and focus when switching EN/FR', async () => {
    const mounted = mount(); await load(mounted);
    const service = mounted.element<HTMLSelectElement>('service'); change(service, 'SOAP');
    const filter = mounted.element<HTMLInputElement>('filter'); change(filter, 'morning'); filter.focus();
    await setLocalePreference('fr');
    expect(mounted.shadow.activeElement).toBe(filter); expect(filter.value).toBe('morning');
    expect(service.value).toBe('SOAP'); expect(mounted.element<HTMLSelectElement>('id').value).toBe('42');
    expect(mounted.container.querySelector('[data-nsp-integration-log-reporting]')?.getAttribute('lang')).toBe('fr');
    expect(mocks.loadReport).toHaveBeenCalledTimes(1); expect(mocks.loadChoices).toHaveBeenCalledTimes(1);
  });

  it('keeps native labels and values inert, untranslated and focused row controls stable across locale changes', async () => {
    const report = makeReport();
    const soap = report.rows[0];
    soap.fields[0].label = 'Horodatage NetSuite';
    soap.fields[0].value = '<img src=x onerror="throw 1"> 2026-09-10';
    report.services[0].columns[0].label = 'Horodatage NetSuite';
    mocks.loadReport.mockResolvedValue(report);
    const mounted = mount(); await load(mounted);
    const table = mounted.container.querySelector('[data-service="SOAP"] table')!;
    const before = table.querySelector('tbody td')?.textContent;
    const details = table.querySelector<HTMLButtonElement>('[data-testid="integration-report-details"]')!;
    details.focus(); await setLocalePreference('fr');
    expect(mounted.shadow.activeElement).toBe(details);
    expect(table.querySelector('th')?.textContent).toBe('Horodatage NetSuite');
    expect(table.querySelector('tbody td')?.textContent).toBe(before);
    expect(table.querySelector('img, script')).toBeNull();
    expect(details.getAttribute('aria-label')).toBe('Afficher les détails du journal');
  });

  it('clears old exports and payload when the selected integration changes', async () => {
    const mounted = mount(); await load(mounted);
    mounted.container.querySelector<HTMLButtonElement>('tr[data-log-id="soap-1"] [data-testid="integration-report-details"]')!.click();
    expect(mounted.container.querySelector('[data-nsp-integration-payload]')).not.toBeNull();
    change(mounted.element<HTMLSelectElement>('id'), '77');
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(mounted.container.querySelector('[data-nsp-integration-payload]')).toBeNull();
    expect(mounted.element<HTMLButtonElement>('csv').disabled).toBe(true);
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
    expect(mocks.loadReport).toHaveBeenCalledTimes(2);
  });

  it('clears the selected payload as soon as a local service filter hides its row', async () => {
    const mounted = mount(); await load(mounted);
    mounted.container.querySelector<HTMLButtonElement>('tr[data-log-id="soap-1"] [data-testid="integration-report-details"]')!.click();
    expect(mounted.container.querySelector('[data-nsp-integration-payload]')).not.toBeNull();
    change(mounted.element<HTMLSelectElement>('service'), 'MCP');
    expect(mounted.container.querySelector('[data-nsp-integration-payload]')).toBeNull();
    expect(mocks.loadReport).toHaveBeenCalledTimes(1);
  });

  it('refuses a stale export after an eventless host-URL change', async () => {
    const mounted = mount(); await load(mounted);
    window.history.replaceState({}, '', PAGE + '&record=changed');
    mounted.element<HTMLButtonElement>('json').click();
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
    expect(mounted.element('status').textContent).toContain('The NetSuite page changed');
    assertLiveStatus(mounted.element('status'), false);
  });

  it('aborts the old log request when integration selection changes and ignores its late result', async () => {
    const pending = deferred<IntegrationLogReport>(); const latest = deferred<IntegrationLogReport>();
    mocks.loadReport.mockReturnValueOnce(pending.promise).mockReturnValueOnce(latest.promise);
    const mounted = mount(); mounted.element<HTMLButtonElement>('integrations-load').click();
    await vi.waitFor(() => expect(mounted.element<HTMLSelectElement>('id').textContent).toContain('Finance Exchange'));
    const signal = mocks.loadReport.mock.calls[0][2] as AbortSignal;
    change(mounted.element<HTMLSelectElement>('id'), '77'); expect(signal.aborted).toBe(true);
    pending.resolve(makeReport()); await Promise.resolve(); await Promise.resolve();
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(mounted.element<HTMLButtonElement>('json').disabled).toBe(true);
  });

  it.each(['close', 'navigate'] as const)('aborts a pending integration list after %s and ignores a late response', async (action) => {
    const pending = deferred<typeof choices>(); mocks.loadChoices.mockReturnValue(pending.promise);
    const mounted = mount(HOME);
    const signal = mocks.loadChoices.mock.calls[0][1] as AbortSignal;
    if (action === 'close') await mounted.scope.dispose();
    else { window.history.replaceState({}, '', PAGE + '&route=changed'); window.dispatchEvent(new PopStateEvent('popstate')); }
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    pending.resolve(choices); await Promise.resolve(); await Promise.resolve();
    assertNoSuccess(mounted.helpers); expect(mocks.loadReport).not.toHaveBeenCalled();
    if (action === 'close') expect(mounted.container.childElementCount).toBe(0);
    else {
      expect(mounted.element<HTMLButtonElement>('integrations-load').disabled).toBe(true);
      expect(mounted.element<HTMLSelectElement>('id').textContent).not.toContain('Finance Exchange');
    }
  });

  it.each(['close', 'navigate'] as const)('aborts a pending log report after %s and ignores a late response', async (action) => {
    const pending = deferred<IntegrationLogReport>(); mocks.loadReport.mockReturnValue(pending.promise);
    const mounted = mount(); mounted.element<HTMLButtonElement>('integrations-load').click();
    await vi.waitFor(() => expect(mounted.element<HTMLSelectElement>('id').textContent).toContain('Finance Exchange'));
    change(mounted.element<HTMLSelectElement>('id'), '42'); mounted.element<HTMLButtonElement>('load').click();
    mounted.helpers.setStatus.mockClear();
    const signal = mocks.loadReport.mock.calls[0][2] as AbortSignal;
    if (action === 'close') await mounted.scope.dispose();
    else { window.history.replaceState({}, '', PAGE + '&route=changed'); window.dispatchEvent(new PopStateEvent('popstate')); }
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    pending.resolve(makeReport()); await Promise.resolve(); await Promise.resolve();
    assertNoSuccess(mounted.helpers);
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
  });

  it.each(['close', 'navigate'] as const)('cancels both automatic reads on %s without reviving busy or rendered results', async (action) => {
    const list = deferred<typeof choices>(); const logs = deferred<IntegrationLogReport>();
    mocks.loadChoices.mockReturnValue(list.promise); mocks.loadReport.mockReturnValue(logs.promise);
    const mounted = mount();
    const listSignal = mocks.loadChoices.mock.calls[0][1] as AbortSignal;
    const logSignal = mocks.loadReport.mock.calls[0][2] as AbortSignal;
    if (action === 'close') await mounted.scope.dispose();
    else { window.history.replaceState({}, '', PAGE + '&route=changed'); window.dispatchEvent(new PopStateEvent('popstate')); }
    await vi.waitFor(() => { expect(listSignal.aborted).toBe(true); expect(logSignal.aborted).toBe(true); });
    expect(mounted.helpers.setBusy).toHaveBeenLastCalledWith(false);
    mounted.helpers.setBusy.mockClear(); mounted.helpers.setStatus.mockClear();
    list.resolve(choices); logs.resolve(makeReport());
    mocks.loadReport.mock.calls[0][3]('MCP', 9, 9);
    await Promise.resolve(); await Promise.resolve();
    expect(mounted.helpers.setBusy).not.toHaveBeenCalled(); expect(mounted.helpers.setStatus).not.toHaveBeenCalled();
    expect(mounted.container.querySelectorAll('tbody tr')).toHaveLength(0);
    expect(mounted.container.textContent).not.toContain('Finance Exchange');
    if (action === 'close') expect(mounted.container.childElementCount).toBe(0);
    else expect(mounted.element('status').textContent).toContain('The NetSuite page changed');
  });

  it.each(['close', 'navigate', 'select'] as const)('aborts the selected payload request after %s without following its late response', async (action) => {
    const pending = deferred<Response>(); const fetcher = vi.fn().mockReturnValue(pending.promise);
    vi.stubGlobal('fetch', fetcher);
    const mounted = mount(); await load(mounted);
    mounted.container.querySelector<HTMLButtonElement>('tr[data-log-id="soap-1"] [data-testid="integration-report-details"]')!.click();
    mounted.container.querySelector<HTMLButtonElement>('[data-testid="integration-payload-load"]')!.click();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const signal = (fetcher.mock.calls[0][1] as RequestInit).signal!;
    if (action === 'close') await mounted.scope.dispose();
    else if (action === 'select') change(mounted.element<HTMLSelectElement>('id'), '77');
    else { window.history.replaceState({}, '', PAGE + '&route=changed'); window.dispatchEvent(new PopStateEvent('popstate')); }
    await vi.waitFor(() => expect(signal.aborted).toBe(true));
    pending.resolve(new Response('<a href="/app/common/integration/soapresponse.nl?id=2">Response</a>', { headers: { 'content-type': 'text/html' } }));
    await Promise.resolve(); await Promise.resolve();
    expect(fetcher).toHaveBeenCalledTimes(1); expect(mounted.container.querySelector('pre')).toBeNull();
    expect(mocks.download).not.toHaveBeenCalled();
  });
});
