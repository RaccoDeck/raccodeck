// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { fetchIntegrationDocument, normalizeIntegrationDocumentUrl } from '../src/core/netsuite/integration-payload';
import {
  extractMachineHtml,
  loadIntegrationChoices,
  loadIntegrationReport,
  parseIntegrationChoices,
  parseLogTable,
} from '../src/modules/integration-log-reporting/report-reader';

const page = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=2';
const integrationListUrl = 'https://123.app.netsuite.com/app/common/integration/integrapplist.nl';
const response = (text: string, status = 200) => new Response(text, {
  status,
  headers: { 'content-type': 'text/html' },
});
const table = (machine: string, headers: string[], rows = '') => `<table id="${machine}_splits"><thead><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;

describe('integration report native data reader', () => {
  it('decodes single-quoted slave-machine data and maps the documented MCP shape by headers', () => {
    const html = table('mcpwslog', ['Timestamp', 'Duration', 'Status', 'User', 'HTTP Response', 'Method', 'URL Path'],
      '<tr id="mcpwslogrow0"><td>2026-09-10 01:00</td><td>1.5</td><td>SUCCESS</td><td>reader@example.test</td><td>200</td><td>tools/call</td><td>/services/mcp/v1/all</td></tr>');
    const escaped = html.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const source = `slave_machines['mcpwslog'] = '${escaped}';`;
    expect(extractMachineHtml(source, 'mcpwslog')).toBe(html);
    const parsed = parseLogTable(source, 'mcpwslog', 'MCP');
    expect(parsed).toMatchObject([{
      time: '2026-09-10 01:00', duration: 1.5, status: 'SUCCESS', httpStatus: '200',
      method: 'tools/call', url: '/services/mcp/v1/all',
    }]);
    expect(parsed[0].fields).toEqual(expect.arrayContaining([
      { key: 'timestamp', label: 'Timestamp', value: '2026-09-10 01:00' },
    ]));
  });

  it('does not invent positional values, zero durations, or tolerate ambiguous/misaligned schemas', () => {
    const positional = '<table id="mcpwslog"><tr id="mcpwslogrow0"><td>now</td><td>SUCCESS</td><td>tools/call</td></tr></table>';
    expect(parseLogTable(positional, 'mcpwslog', 'MCP')).toEqual([]);
    const missingDuration = table('mcpwslog', ['Timestamp', 'Status', 'Tool Name'],
      '<tr id="mcpwslogrow0"><td>now</td><td>SUCCESS</td><td>query</td></tr>');
    expect(parseLogTable(missingDuration, 'mcpwslog', 'MCP')[0]).toMatchObject({ duration: null, name: 'query' });
    const misaligned = table('mcpwslog', ['Timestamp', 'Status'], '<tr id="mcpwslogrow0"><td>now</td><td>SUCCESS</td><td>extra</td></tr>');
    expect(parseLogTable(misaligned, 'mcpwslog', 'MCP')).toEqual([]);
  });

  it('keeps sibling machine tables isolated inside a shared Classic layout table', () => {
    const soap = table('soaplog', ['Timestamp', 'Status'], '<tr id="soaplogrow0"><td>soap</td><td>SUCCESS</td></tr>');
    const mcp = table('mcpwslog', ['Timestamp', 'Status', 'Tool Name'], '<tr id="mcpwslogrow0"><td>mcp</td><td>SUCCESS</td><td>query</td></tr>');
    const layout = `<table id="layout"><tbody><tr><td>${soap}${mcp}</td></tr></tbody></table>`;
    expect(parseLogTable(layout, 'mcpwslog', 'MCP')).toMatchObject([{ time: 'mcp', name: 'query' }]);
    expect(parseLogTable(layout, 'soaplog', 'SOAP')).toMatchObject([{ time: 'soap' }]);
  });

  it('rejects an incompatible lazy-machine header instead of reusing the record-page schema', async () => {
    const initial = '<input id="name" value="MCP bridge">' + ['soaplog', 'restwslog', 'restletlog', 'mcpwslog']
      .map((machine) => table(machine, ['Timestamp', 'Status'])).join('');
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (!url.searchParams.has('machine')) return response(initial);
      const machine = url.searchParams.get('machine')!;
      if (machine === 'mcpwslog') return response(`<table id="mcpwslog"><thead><tr><th>Timestamp</th><th>Status</th></tr><tr><th>Time</th><th>State</th></tr></thead></table>`);
      return response(table(machine, ['Timestamp', 'Status']));
    });
    const report = await loadIntegrationReport('2', page, new AbortController().signal, undefined, fetcher);
    expect(report.integrationName).toBe('MCP bridge');
    expect(report.status).toBe('partial');
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({ status: 'unsupported', rowCount: 0 });
  });

  it('loads choices only from the canonical native integration list using the guarded read-only transport', async () => {
    const html = '<table><tr><td><a href="/app/common/integration/integrapp.nl?id=2">MCP bridge</a></td></tr></table>';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input) === integrationListUrl
      ? response(html)
      : response('Unknown native route', 404));

    const loaded = await loadIntegrationChoices(page, new AbortController().signal, fetcher);

    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(integrationListUrl, expect.objectContaining({
      method: 'GET', credentials: 'same-origin', redirect: 'error', signal: expect.any(AbortSignal),
    }));
    expect(normalizeIntegrationDocumentUrl('/app/common/integration/integrapplist.nl', page, 'list')).toBe(integrationListUrl);
    expect(loaded).toMatchObject({
      status: 'complete',
      items: [{ id: '2', name: 'MCP bridge', href: 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=2' }],
      issues: [],
    });
  });

  it.each([
    '/app/common/integration/integrationlist.nl',
    '/app/common/integration/integrapplist.nl?page=2',
    '/app/common/integration/integrapplist.nl?id=2',
    '/app/common/integration/integrapplist.nl#next',
    '/app/common/integration/integrapplist.nl/extra',
    '/app/site/hosting/scriptlet.nl?script=1&deploy=1',
    'http://123.app.netsuite.com/app/common/integration/integrapplist.nl',
    'https://other.app.netsuite.com/app/common/integration/integrapplist.nl',
    'https://reader@123.app.netsuite.com/app/common/integration/integrapplist.nl',
  ])('rejects unreviewed or unsafe list URL %s before any fetch', async (href) => {
    const fetcher = vi.fn(async () => response('<table></table>'));

    expect(normalizeIntegrationDocumentUrl(href, page, 'list')).toBeUndefined();
    await expect(fetchIntegrationDocument(href, page, 'list', fetcher)).rejects.toMatchObject({ code: 'unsafe-url' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('resolves native relative links against the fetched list when launched from Home', async () => {
    const html = `<table><tr><td><a href="integrapp.nl?id=2">MCP bridge</a></td></tr></table>
      <a rel="next" href="integrapplist.nl?page=2">Next</a>`;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input) === integrationListUrl
      ? response(html)
      : response('Unknown native route', 404));

    const loaded = await loadIntegrationChoices(
      'https://123.app.netsuite.com/app/center/card.nl', new AbortController().signal, fetcher,
    );

    expect(loaded).toMatchObject({
      status: 'partial',
      items: [{ id: '2', name: 'MCP bridge', href: 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=2' }],
      issues: [{ reason: 'limit' }],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('discovers only same-origin native record links and reports unvisited list pagination as partial', async () => {
    const html = `<select id="state"><option>All</option><option>Enabled</option></select>
      <table><tr><td><a href="/app/common/integration/integrapp.nl?id=2">MCP bridge</a></td></tr></table>
      <a href="https://evil.example/app/common/integration/integrapp.nl?id=9">Other</a>
      <a rel="next" href="/app/common/integration/integrapplist.nl?page=2">Next</a>`;
    expect(parseIntegrationChoices(html, page)).toMatchObject([{ id: '2', name: 'MCP bridge' }]);
    const fetcher = vi.fn(async (input: RequestInfo | URL) => String(input) === integrationListUrl
      ? response(html)
      : response('Unknown native route', 404));
    const loaded = await loadIntegrationChoices(page, new AbortController().signal, fetcher);
    expect(loaded).toMatchObject({ status: 'partial', items: [{ id: '2', name: 'MCP bridge' }], issues: [{ reason: 'limit' }] });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
