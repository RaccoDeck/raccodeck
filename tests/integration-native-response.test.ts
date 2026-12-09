// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { loadIntegrationReport, parseLogTable, pageIndexes } from '../src/modules/integration-log-reporting/report-reader';
import { nativeBootstrap, nativeLogTable, nativeMcpRow, nativePageOptions } from './fixtures/integration-native-response';

const origin = 'https://123.app.netsuite.com';
const pageUrl = origin + '/app/center/card.nl';
const base = origin + '/app/common/integration/integrapp.nl';
const response = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });

function nativeFetcher(bootstrap = nativeBootstrap([0, 1, 2]), failPage?: number) {
  let activated = false;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.href === base + '?id=42') return response('<input id="name" value="Synthetic bridge">');
    const query = url.searchParams;
    if (url.origin + url.pathname !== base || query.get('id') !== '42') return response('Unknown route', 404);
    if (query.get('r') === 'T' && query.get('machine') === 'mcpwslog'
      && query.getAll('dotmachine').join(',') === 'soaplog,restwslog,restletlog'
      && /^\d+$/.test(query.get('ts') || '') && Array.from(query).length === 7) {
      activated = true;
      return response(bootstrap);
    }
    const index = Number(query.get('si'));
    if (!activated || query.get('q') !== 'mcpwslogrange' || query.get('machine') !== 'mcpwslog'
      || query.get('f') !== 'T' || !query.has('si') || Array.from(query).length !== 9
      || query.get('si_mcpwslogsortfld') !== 'time' || query.get('si_mcpwslogsortdir') !== 'DOWN'
      || query.get('si_mcpwslogsortfld2') !== '' || query.get('si_mcpwslogsortdir2') !== '') return response('Unknown range', 404);
    if (index === failPage) return response('Unavailable', 403);
    return response(nativeLogTable('mcpwslog', [nativeMcpRow(index)]));
  });
}

describe('owner-observed native integration response structure', () => {
  it('reads td machine headers and preserves native MCP duration and HTTP status', () => {
    const rows = parseLogTable(nativeBootstrap(), 'mcpwslog', 'MCP');
    expect(rows).toMatchObject([{ type: 'MCP', duration: 0.25, httpStatus: '200', name: 'synthetic-tool-0' }]);
    expect(rows[0].fields?.map((field) => field.label)).toContain('Duration (Secs)');
  });

  it('reads each machine’s script-declared page indexes without executing page_init', () => {
    const html = nativeBootstrap(Array.from({ length: 9 }, (_, index) => index));
    expect(pageIndexes(html, 'mcpwslog')).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(pageIndexes(html, 'soaplog')).toEqual([0]);
    expect((window as unknown as Record<string, unknown>).page_init).toBeUndefined();
  });

  it('activates native logs before ranges, reuses confirmed page zero and distinguishes native empty services', async () => {
    const fetcher = nativeFetcher();
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report).toMatchObject({ integrationName: 'Synthetic bridge', status: 'complete', unavailable: [], issues: [] });
    expect(report.rows.map((row) => row.name)).toEqual(['synthetic-tool-0', 'synthetic-tool-1', 'synthetic-tool-2']);
    expect(report.services?.map((service) => [service.machine, service.status, service.rowCount, service.columns.length])).toEqual([
      ['soaplog', 'complete', 0, 11], ['restwslog', 'complete', 0, 9], ['restletlog', 'complete', 0, 8], ['mcpwslog', 'complete', 3, 9],
    ]);
    expect(fetcher).toHaveBeenCalledTimes(4); // record, bootstrap, MCP pages 1 and 2
  });

  it('retains the captured native rows if a later page fails and reports a partial report', async () => {
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(undefined, 1));
    expect(report.status).toBe('partial');
    expect(report.rows.map((row) => row.name)).toEqual(['synthetic-tool-0']);
    expect(report.issues).toContainEqual({ machine: 'MCP', reason: 'request-failed', stage: 'range', page: 2 });
  });

  it('does not use a retained nonzero native page as page zero or count it twice', async () => {
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(nativeBootstrap([0, 1, 2], 2)));
    expect(report.status).toBe('complete');
    expect(report.rows.map((row) => row.name)).toEqual(['synthetic-tool-0', 'synthetic-tool-1', 'synthetic-tool-2']);
  });

  it('preserves a captured nonzero page when an earlier range fails', async () => {
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(nativeBootstrap([0, 1, 2], 2), 1));
    expect(report.status).toBe('partial');
    expect(report.rows.map((row) => row.name)).toEqual(['synthetic-tool-0', 'synthetic-tool-2']);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')?.rowCount).toBe(2);
  });

  it('requires the valid native no-data marker to reuse an unselected bootstrap page as empty', async () => {
    const malformedEmpty = nativeBootstrap().replace('colspan="11"', 'colspan="10"');
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(malformedEmpty));
    expect(report.services?.find((service) => service.machine === 'soaplog')).toMatchObject({ status: 'error', rowCount: 0 });
    const missingEmpty = nativeBootstrap().replace(/<tr class="uir-nodata-row">[\s\S]*?<\/tr>/, '');
    const missingReport = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(missingEmpty));
    expect(missingReport.services?.find((service) => service.machine === 'soaplog')?.status).not.toBe('complete');
  });

  it('does not claim completeness when later pages advertise new unvisited ranges', async () => {
    const fetcher = nativeFetcher(nativeBootstrap([0, 1]));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, async (input) => {
      if (new URL(String(input)).searchParams.get('si') === '1') return response(
        nativeLogTable('mcpwslog', [nativeMcpRow(1)]) + '<script>' + nativePageOptions('mcpwslog', [0, 1, 2], 1) + '</script>',
      );
      return fetcher(input);
    });
    expect(report.status).toBe('partial');
    expect(report.rows).toHaveLength(2);
    expect(report.issues).toContainEqual({ machine: 'MCP', reason: 'limit', stage: 'range', page: 2 });
  });

  it('rejects malformed no-data spans and mixed empty/data rows rather than dropping rows', () => {
    expect(parseLogTable(nativeLogTable('mcpwslog').replace('colspan="9"', 'colspan="8"'), 'mcpwslog')).toEqual([]);
    const mixed = nativeLogTable('mcpwslog', [nativeMcpRow(0)]).replace('</table>', '<tr class="uir-nodata-row"><td class="uir-nodata-cell" colspan="9">No records to show.</td></tr></table>');
    expect(parseLogTable(mixed, 'mcpwslog')).toEqual([]);
  });

  it('keeps readable rows partial when the response does not establish complete pagination', async () => {
    const unknownPaging = nativeBootstrap().replace(nativePageOptions('mcpwslog', [0], 0), nativePageOptions('mcpwslog', [0], 0).replace("'0',true", 'dynamicPage,true'));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, nativeFetcher(unknownPaging));
    expect(report.status).toBe('partial');
    expect(report.rows.length).toBeGreaterThan(0);
  });
});
