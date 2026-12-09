// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { restLogExporterManifest } from '../src/modules/rest-log-exporter/module.manifest';
import restLogExporterEntry from '../src/modules/rest-log-exporter/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  buildRestLogReport,
  cleanupRestLogExporter,
  closeRestLogModal,
  isRestLogPage,
  mountRestLogButton,
  parseRestLogsFromDom,
  renderRestLogModal,
  renderRestLogPanel,
  serializeRestLogsCsv,
  serializeRestLogsJson,
  serializeRestLogsMarkdown,
  serializeRestLogsTsv,
} from '../src/modules/rest-log-exporter/module.entry';

describe('rest-log-exporter', () => {
  const initialUrl = window.location.href;
  afterEach(async () => {
    await restLogExporterEntry.onDisable?.({ url: window.location.href });
    vi.restoreAllMocks();
    cleanupRestLogExporter(document);
    document.documentElement.innerHTML = '';
    window.location.href = initialUrl;
  });

  it('declares expected manifest configuration', () => {
    expect(restLogExporterManifest).toMatchObject({
      categoryKey: 'categoryDeveloper',
      defaultEnabled: false,
      id: 'rest-log-exporter',
      pack: 'admin-developer',
      riskLevel: 'export',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(restLogExporterManifest.settings?.length).toBe(2);
    expect(restLogExporterManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(restLogExporterManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('detects REST Web Services execution log pages', () => {
    expect(isRestLogPage('https://td3050000.app.netsuite.com/app/setup/integration/restexecutionlog.nl')).toBe(true);
    expect(isRestLogPage('https://td3050000.app.netsuite.com/app/common/integration/restlog.nl?id=10')).toBe(true);
    expect(isRestLogPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(false);
    expect(isRestLogPage('https://google.com/restexecutionlog.nl')).toBe(false);
  });

  it('parses REST logs from DOM rows correctly', () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <tr class="uir-list-row-tr">
          <td>2026-08-15 14:30:00</td>
          <td>POST</td>
          <td>/services/rest/record/v1/salesOrder</td>
          <td>201 Created</td>
          <td>integration_user</td>
          <td>Shopify Sync App</td>
        </tr>
        <tr class="uir-list-row-tr">
          <td>2026-08-15 14:31:00</td>
          <td>GET</td>
          <td>/services/rest/record/v1/customer/999</td>
          <td>404 Not Found</td>
          <td>api_bot</td>
          <td>CRM Connector</td>
        </tr>
      </table>
    `;

    const logs = parseRestLogsFromDom(document);
    expect(logs.length).toBe(2);
    expect(logs[0]).toMatchObject({
      dateTime: '2026-08-15 14:30:00',
      endpoint: '/services/rest/record/v1/salesOrder',
      httpMethod: 'POST',
      integrationApp: 'Shopify Sync App',
      statusCode: 201,
      user: 'integration_user',
    });
    expect(logs[1]).toMatchObject({
      dateTime: '2026-08-15 14:31:00',
      endpoint: '/services/rest/record/v1/customer/999',
      httpMethod: 'GET',
      statusCode: 404,
    });
    expect(logs.every((row) => row.requestBody === undefined && row.responseBody === undefined)).toBe(true);
  });

  it('keeps missing statuses unknown instead of fabricating successful requests or payloads', () => {
    document.body.innerHTML = '<table class="uir-list-table"><tr class="uir-list-row-tr"><td>date</td><td>GET</td><td>/example</td><td>Unavailable</td></tr></table>';
    const report = buildRestLogReport(document);
    expect(report.entries[0].statusCode).toBeNull();
    expect(report.entries[0].requestBody).toBeUndefined();
    expect(report.successCount).toBe(0);
    expect(report.errorCount).toBe(0);
    expect(isRestLogPage('https://example.app.netsuite.com/app/common/scripting/executionlog.nl')).toBe(false);
  });

  it('renders untrusted values as text in Workbench, owns headers and cleans late clipboard work', async () => {
    window.location.href = 'https://example.app.netsuite.com/app/setup/integration/restexecutionlog.nl';
    document.body.innerHTML = '<table class="uir-list-table"><tr class="uir-list-row-tr"><td>date</td><td>GET</td><td>&lt;img src=x onerror=alert(1)&gt;</td><td>200</td><td>=IMPORTXML("x")</td></tr></table>';
    const container = document.createElement('div'); document.body.append(container);
    const scope = new LifecycleScope();
    renderRestLogPanel(container, { url: 'https://example.app.netsuite.com/app/setup/integration/restexecutionlog.nl', uiAdapter: resolveNetSuiteUiAdapter(document), scope });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('tbody')?.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.querySelectorAll('th[scope="col"]')).toHaveLength(6);
    expect(container.querySelector('caption')?.textContent).toBe('Visible REST log entries');
    let finish!: () => void;
    const copy = vi.fn((_text: string) => new Promise<void>((resolve) => { finish = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
    const button = [...container.querySelectorAll('button')].find((node) => node.textContent?.includes('Copy CSV'))!;
    button.click();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(copy.mock.calls[0][0]).toContain("'=IMPORTXML");
    await scope.dispose(); finish();
    await Promise.resolve();
    expect(container.children).toHaveLength(0);
    button.click();
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it('exports counts for the selected status subset rather than the unfiltered snapshot', async () => {
    window.location.href = 'https://example.app.netsuite.com/app/setup/integration/restexecutionlog.nl';
    document.body.innerHTML = '<table class="uir-list-table"><tr class="uir-list-row-tr"><td>date</td><td>GET</td><td>/ok</td><td>200</td></tr><tr class="uir-list-row-tr"><td>date</td><td>GET</td><td>/error</td><td>500</td></tr></table>';
    const container = document.createElement('div'); document.body.append(container);
    const scope = new LifecycleScope();
    const copy = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copy } });
    renderRestLogPanel(container, { url: window.location.href, uiAdapter: resolveNetSuiteUiAdapter(document), scope, settings: { defaultStatusFilter: 'errors' } });
    [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Copy JSON'))!.click();
    await vi.waitFor(() => expect(copy).toHaveBeenCalledOnce());
    const report = JSON.parse(copy.mock.calls[0][0]);
    expect(report).toMatchObject({ totalCount: 1, successCount: 0, errorCount: 1 });
    expect(report.entries).toHaveLength(1);
    expect(report.entries[0].endpoint).toBe('/error');
    await scope.dispose();
  });

  it('builds a report with metrics and serializes to JSON, CSV, and Markdown', () => {
    document.body.innerHTML = `
      <table class="uir-list-table">
        <tr class="uir-list-row-tr">
          <td>2026-08-15 10:00:00</td>
          <td>GET</td>
          <td>/services/rest/record/v1/inventoryItem</td>
          <td>200 OK</td>
          <td>user1</td>
          <td>App1</td>
        </tr>
        <tr class="uir-list-row-tr">
          <td>2026-08-15 10:05:00</td>
          <td>PATCH</td>
          <td>/services/rest/record/v1/inventoryItem/1</td>
          <td>500 Internal Error</td>
          <td>user2</td>
          <td>App2</td>
        </tr>
      </table>
    `;

    const report = buildRestLogReport(document);
    expect(report.totalCount).toBe(2);
    expect(report.successCount).toBe(1);
    expect(report.errorCount).toBe(1);

    const json = serializeRestLogsJson(report);
    expect(json).toContain('"totalCount": 2');

    const csv = serializeRestLogsCsv(report);
    expect(csv).toContain('DateTime,Method,StatusCode,Endpoint,User,IntegrationApp');
    expect(csv).toContain('PATCH');
    expect(csv).toContain('500');

    const tsv = serializeRestLogsTsv(report);
    expect(tsv).toContain("DateTime\tMethod\tStatusCode\tEndpoint\tUser\tIntegrationApp");
    expect(tsv).toContain("PATCH\t500\t/services/rest/record/v1/inventoryItem/1");

    const md = serializeRestLogsMarkdown(report);
    expect(md).toContain('# NetSuite REST Web Services Execution Logs');
    expect(md).toContain('| 2026-08-15 10:00:00 | GET | 200 |');
  });

  it('mounts launcher button with vector SVG icon (no emojis) and opens inspection modal with segregated theme CSS', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">REST Web Services Execution Log</div>
    `;

    mountRestLogButton(document);
    const btn = document.getElementById('nsp-rest-log-exporter-btn');
    expect(btn).toBeTruthy();
    expect(btn?.querySelector('svg')).toBeTruthy();
    expect(btn?.textContent).not.toContain('📡');
    expect(btn?.textContent).toContain('Inspect & Export REST Logs');

    btn?.click();
    const modal = document.getElementById('nsp-rest-log-modal')?.shadowRoot?.querySelector('section');
    expect(modal).toBeTruthy();
    expect(modal?.querySelector('button svg')).toBeTruthy();
    expect(modal?.textContent).toContain('Copy for Google Sheets');
    expect(modal?.textContent).toContain('Copy TSV');

    const style = document.getElementById('nsp-rest-log-style');
    expect(style).toBeTruthy();
    expect(style?.textContent).not.toContain('#nsp-rest-log-modal');
    closeRestLogModal(document);
    expect(document.getElementById('nsp-rest-log-modal')).toBeNull();
  });

  it('renders Workbench drawer panel for REST logs with export options', () => {
    const container = document.createElement('div');
    const setStatus = vi.fn();
    const helpers = { setBadge: vi.fn(), setStatus } as any;

    // Test on non-rest page
    renderRestLogPanel(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' } as any, helpers);
    expect(container.textContent).toContain('Navigate to Setup > Integration');
    expect(setStatus).toHaveBeenCalledWith(expect.objectContaining({ tone: 'neutral' }));

    // Test on rest log page
    document.body.innerHTML = `
      <table class="uir-list-table">
        <tr class="uir-list-row-tr">
          <td>2026-08-15 12:00:00</td>
          <td>POST</td>
          <td>/services/rest/record/v1/customer</td>
          <td>201 Created</td>
          <td>admin</td>
          <td>Portal</td>
        </tr>
      </table>
    `;
    const restUrl = 'https://td3050000.app.netsuite.com/app/setup/integration/restexecutionlog.nl';
    const adapter = resolveNetSuiteUiAdapter(document);
    renderRestLogPanel(container, { url: restUrl, uiAdapter: adapter } as any, helpers);

    expect(container.textContent).toContain('Google Sheets');
    expect(container.textContent).toContain('TSV');
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(container.textContent).toContain('Visible rows only');
    expect(container.querySelector('table')).toBeTruthy();
    expect(setStatus).toHaveBeenCalledWith({ text: 'Visible REST log entries', tone: 'neutral' });
  });

  it('exposes Workbench panel and launcher action on entry contract', () => {
    expect(typeof restLogExporterEntry.renderPanel).toBe('function');
    expect(typeof restLogExporterEntry.onAction).toBe('function');
  });

  it('mounts and cleans the launcher and managed modal in embedded Classic content', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <div id="div__title">REST Web Services Execution Log</div>
      <table class="uir-list-table"><tr class="uir-list-row-tr">
        <td>2026-08-19</td><td>GET</td><td>&lt;img src=x onerror=alert(1)&gt;</td><td>200</td>
      </tr></table>`;
    const adapter = resolveNetSuiteUiAdapter(document);
    const url = 'https://td3050000.app.netsuite.com/app/setup/integration/restexecutionlog.nl';
    const context = { uiAdapter: adapter, url };

    await restLogExporterEntry.onEnable?.(context);
    contentDocument.getElementById('nsp-rest-log-exporter-btn')?.click();

    expect(contentDocument.getElementById('nsp-rest-log-modal')?.shadowRoot?.textContent)
      .toContain('<img src=x onerror=alert(1)>');
    expect(contentDocument.getElementById('nsp-rest-log-modal')?.shadowRoot?.querySelector('img')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="rest-log-exporter"]')).toBeTruthy();
    expect(document.getElementById('nsp-rest-log-exporter-btn')).toBeNull();

    await restLogExporterEntry.onDisable?.(context);
    expect(contentDocument.getElementById('nsp-rest-log-exporter-btn')).toBeNull();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="rest-log-exporter"]')).toBeNull();
  });
});
