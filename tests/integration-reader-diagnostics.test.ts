// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { extractMachineHtml, loadIntegrationReport, parseLogTable, pageIndexes } from '../src/modules/integration-log-reporting/report-reader';
import { readNativeMachineEnvelope } from '../src/modules/integration-log-reporting/native-machine-response';
import { nativeBootstrap, nativeLogTable, nativeMcpRow, nativePageOptions } from './fixtures/integration-native-response';

const pageUrl = 'https://123.app.netsuite.com/app/center/card.nl';
const recordUrl = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl';
const pages = Array.from({ length: 9 }, (_, index) => index);
const response = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } });
const pageRows = (page: number, count = 25) => Array.from({ length: count }, (_, row) => nativeMcpRow(page * 25 + row));
const bootstrapRows = (indexes = pages, selected = 0) => nativeBootstrap(indexes, selected)
  .replace(nativeLogTable('mcpwslog', [nativeMcpRow(selected)]), nativeLogTable('mcpwslog', pageRows(selected)));
const machineRange = (page: number, indexes = pages, count = 25) => nativePageOptions('mcpwslog', indexes, page).replace(/\bparent\b/g, 'window')
  + '\nwindow.__nspRangeExecuted = true;\n'
  + "<machine name='mcpwslog'>" + nativeLogTable('mcpwslog', pageRows(page, count)).replace(/^<table[^>]*>/, '').replace(/<\/table>$/, '')
  + '</machine>';
const nativeComments = '\n<!-- Synthetic timing metadata -->\n<!-- Synthetic build metadata -->\n';

function fetchNativeReport(bootstrap: string, range: (page: number) => Response | Promise<Response>) {
  let activated = false;
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    if (url.href === recordUrl + '?id=42') return response('<input id="name" value="Synthetic bridge">');
    const query = url.searchParams;
    if (url.origin + url.pathname !== recordUrl || query.get('id') !== '42') return response('Unexpected route', 404);
    if (query.get('r') === 'T' && query.get('machine') === 'mcpwslog'
      && query.getAll('dotmachine').join(',') === 'soaplog,restwslog,restletlog'
      && /^\d+$/.test(query.get('ts') || '') && Array.from(query).length === 7) {
      activated = true;
      return response(bootstrap);
    }
    if (!activated || query.get('q') !== 'mcpwslogrange' || query.get('machine') !== 'mcpwslog'
      || query.get('f') !== 'T' || !/^\d+$/.test(query.get('si') || '')
      || query.get('si_mcpwslogsortfld') !== 'time' || query.get('si_mcpwslogsortdir') !== 'DOWN'
      || query.get('si_mcpwslogsortfld2') !== '' || query.get('si_mcpwslogsortdir2') !== '' || Array.from(query).length !== 9) {
      return response('Unexpected range', 404);
    }
    return range(Number(query.get('si')));
  });
}

describe('integration report local failure diagnostics', () => {
  it('identifies unsupported page two while preserving the first 25 MCP rows and declared page count', async () => {
    const fetcher = fetchNativeReport(bootstrapRows(), () => response('<div>Unsupported native range</div>'));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.status).toBe('partial');
    expect(report.rows).toHaveLength(25);
    expect(report.rows.map((row) => row.id)).toEqual(Array.from({ length: 25 }, (_, row) => 'mcpwslog-0-' + row));
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'partial', rowCount: 25, pagesLoaded: 1, pagesDeclared: 9,
      issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }],
    });
    expect(report.services?.filter((service) => service.machine !== 'mcpwslog')
      .map(({ status, rowCount, pagesLoaded, pagesDeclared }) => ({ status, rowCount, pagesLoaded, pagesDeclared })))
      .toEqual(Array.from({ length: 3 }, () => ({ status: 'complete', rowCount: 0, pagesLoaded: 1, pagesDeclared: 1 })));
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('si'))).toEqual([null, null, '1']);
  });

  it('locates a later request failure without retaining the thrown error or response content', async () => {
    const fetcher = fetchNativeReport(bootstrapRows(), () => {
      throw new Error('SENSITIVE_NOT_A_DIAGNOSTIC https://example.test/private');
    });
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.rows).toHaveLength(25);
    expect(report.issues).toEqual([{ machine: 'MCP', reason: 'request-failed', stage: 'range', page: 2 }]);
    expect(JSON.stringify(report.issues)).not.toMatch(/SENSITIVE|https:|private|body|stack/);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'partial', pagesLoaded: 1, pagesDeclared: 9,
    });
  });

  it.each(['unsupported-structure', 'request-failed'] as const)
    ('locates a first-range %s while retaining the captured nonzero page', async (reason) => {
      const fetcher = fetchNativeReport(bootstrapRows(pages, 2), () => response('Unknown range', reason === 'request-failed' ? 403 : 200));
      const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
      expect(report.status).toBe('partial');
      expect(report.rows).toHaveLength(25);
      expect(report.rows.every((row) => row.id.startsWith('mcpwslog-2-'))).toBe(true);
      expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
        status: 'partial', pagesLoaded: 1, pagesDeclared: 9,
        issues: [
          { machine: 'MCP', reason, stage: 'range', page: 1 },
          { machine: 'MCP', reason: 'limit', stage: 'bootstrap', page: 3 },
        ],
      });
      expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('si'))).toEqual([null, null, '0']);
    });

  it('does not invent a page number when bootstrap selection is unknown', async () => {
    const bootstrap = bootstrapRows().replace(nativePageOptions('mcpwslog', pages, 0), nativePageOptions('mcpwslog', pages));
    const fetcher = fetchNativeReport(bootstrap, () => response('No range should be requested', 500));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.status).toBe('partial');
    expect(report.rows).toHaveLength(25);
    expect(report.issues).toEqual([
      { machine: 'MCP', reason: 'unsupported-structure', stage: 'bootstrap' },
      { machine: 'MCP', reason: 'limit', stage: 'bootstrap' },
    ]);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({ pagesLoaded: 1, pagesDeclared: 9 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('leaves the declared total unknown for an invalid bootstrap paginator', async () => {
    const bootstrap = bootstrapRows().replace("'0',true", 'dynamicPage,true');
    const fetcher = fetchNativeReport(bootstrap, () => response('No range should be requested', 500));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.rows).toHaveLength(25);
    expect(report.issues).toEqual([
      { machine: 'MCP', reason: 'unsupported-structure', stage: 'bootstrap' },
      { machine: 'MCP', reason: 'limit', stage: 'bootstrap' },
    ]);
    const service = report.services?.find((candidate) => candidate.machine === 'mcpwslog');
    expect(service).toMatchObject({ status: 'partial', pagesLoaded: 1 });
    expect(service?.pagesDeclared).toBeUndefined();
  });

  it('counts a retained nonzero bootstrap page once when a preceding later range fails', async () => {
    const fetcher = fetchNativeReport(bootstrapRows([0, 1, 2], 2), (page) => page === 0
      ? response(nativeLogTable('mcpwslog', pageRows(0))) : response('Unsupported range'));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.rows).toHaveLength(50);
    expect(new Set(report.rows.map((row) => row.id)).size).toBe(50);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'partial', pagesLoaded: 2, pagesDeclared: 3,
      issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }],
    });
  });

  it('counts successful cached and fetched pages without duplicating a selected bootstrap page', async () => {
    const fetcher = fetchNativeReport(bootstrapRows([0, 1, 2], 2), (page) => response(nativeLogTable('mcpwslog', pageRows(page))));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.status).toBe('complete');
    expect(report.rows).toHaveLength(75);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'complete', pagesLoaded: 3, pagesDeclared: 3, issues: [],
    });
  });

  it('reports the failed first range when no captured MCP table is recognized', async () => {
    const bootstrap = bootstrapRows().replace(nativeLogTable('mcpwslog', pageRows(0)), '<div>No recognized MCP table</div>');
    const fetcher = fetchNativeReport(bootstrap, () => response('Unsupported range'));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'unsupported', rowCount: 0, pagesLoaded: 0,
      issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 1 }],
    });
  });

  it('propagates owner cancellation without converting it into a request diagnostic', async () => {
    const owner = new AbortController();
    const fetcher = fetchNativeReport(bootstrapRows(), () => {
      owner.abort();
      return response('Cancelled');
    });
    await expect(loadIntegrationReport('42', pageUrl, owner.signal, undefined, fetcher)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('literal native machine range envelope', () => {
  it('places standalone native rows in an inert table and keeps the bare prelude out of HTML', () => {
    const source = machineRange(1);
    const envelope = readNativeMachineEnvelope(source, 'mcpwslog');
    expect(envelope.status).toBe('recognized');
    if (envelope.status !== 'recognized') throw new Error('Synthetic machine envelope was not recognized');
    expect(envelope.paginationSource).toContain("window.getFormElementViaFormName('mcpwslog_main_form', 'mcpwslogrange')");
    expect(envelope.rowsHtml).toContain('id="mcpwslogrow0"');
    const html = extractMachineHtml(source, 'mcpwslog');
    expect(html).toMatch(/^<table id="mcpwslog_splits">/);
    expect(html).not.toMatch(/__nspRangeExecuted|getFormElementViaFormName|addSelectOption/);
    const rows = parseLogTable(source, 'mcpwslog', 'MCP', 1);
    expect(rows).toHaveLength(25);
    expect(rows[0]).toMatchObject({ id: 'mcpwslog-1-0', name: 'synthetic-tool-25', duration: 0.25, httpStatus: '200' });
    expect((window as unknown as Record<string, unknown>).__nspRangeExecuted).toBeUndefined();
  });

  it('preserves the native bare prelude for separate pagination reading', () => {
    expect(pageIndexes(machineRange(1), 'mcpwslog')).toEqual(pages);
  });

  it('discards complete trailing native comment blocks while preserving the rows and pagination', () => {
    const source = machineRange(1) + nativeComments;
    expect(readNativeMachineEnvelope(source, 'mcpwslog').status).toBe('recognized');
    expect(parseLogTable(source, 'mcpwslog', 'MCP', 1)).toHaveLength(25);
    expect(pageIndexes(source, 'mcpwslog')).toEqual(pages);
    expect(extractMachineHtml(source, 'mcpwslog')).not.toContain('Synthetic timing metadata');
    expect(extractMachineHtml(source, 'mcpwslog')).not.toContain('Synthetic build metadata');
  });

  it.each([
    'unexpected plain text',
    '<script>window.__nspRangeExecuted = true</script>',
    '<!-- unclosed comment',
    '<!-- nested <!-- comment -->',
    '<!-- complete comment --> unexpected text',
    '<!-- complete comment --><div>Other content</div>',
  ])('rejects a non-comment or malformed trailer %s', (suffix) => {
    const source = machineRange(1) + suffix;
    expect(readNativeMachineEnvelope(source, 'mcpwslog').status).toBe('invalid');
    expect(parseLogTable(source, 'mcpwslog', 'MCP', 1)).toEqual([]);
  });

  it.each([
    ['foreign name', (source: string) => source.replace("name='mcpwslog'", "name='soaplog'")],
    ['extra attribute', (source: string) => source.replace("name='mcpwslog'", "name='mcpwslog' data-extra='unsupported'")],
    ['missing close', (source: string) => source.replace('</machine>', '')],
    ['duplicate', (source: string) => source + "<machine name='mcpwslog'></machine>"],
    ['nested', (source: string) => source.replace('</machine>', "<machine name='mcpwslog'></machine></machine>")],
    ['unexpected suffix', (source: string) => source + '<div>Other content</div>'],
  ])('rejects %s envelopes without falling back to an unrelated table', (_label, change) => {
    const source = change(machineRange(1));
    expect(readNativeMachineEnvelope(source, 'mcpwslog').status).toBe('invalid');
    expect(extractMachineHtml(source, 'mcpwslog')).toBe('');
    expect(parseLogTable(source, 'mcpwslog', 'MCP', 1)).toEqual([]);
  });

  it('retains each confirmed page when native range envelopes follow a 25-row bootstrap', async () => {
    const fetcher = fetchNativeReport(bootstrapRows([0, 1, 2]), (page) => response(machineRange(page, [0, 1, 2])));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report).toMatchObject({ status: 'complete', issues: [], unavailable: [] });
    expect(report.rows).toHaveLength(75);
    expect(new Set(report.rows.map((row) => row.id)).size).toBe(75);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'complete', rowCount: 75, pagesLoaded: 3, pagesDeclared: 3,
    });
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('si'))).toEqual([null, null, '1', '2']);
    expect((window as unknown as Record<string, unknown>).__nspRangeExecuted).toBeUndefined();
  });

  it('loads all 220 synthetic rows across nine declared pages with native comment trailers', async () => {
    const fetcher = fetchNativeReport(bootstrapRows(), (page) => response(machineRange(page, pages, page === 8 ? 20 : 25) + nativeComments));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report).toMatchObject({ status: 'complete', issues: [], unavailable: [] });
    expect(report.rows).toHaveLength(220);
    expect(new Set(report.rows.map((row) => row.id)).size).toBe(220);
    expect(report.rows.at(-1)).toMatchObject({ id: 'mcpwslog-8-19', name: 'synthetic-tool-219' });
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      status: 'complete', rowCount: 220, pagesLoaded: 9, pagesDeclared: 9,
    });
    expect(fetcher.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('si')))
      .toEqual([null, null, '1', '2', '3', '4', '5', '6', '7', '8']);
    expect((window as unknown as Record<string, unknown>).__nspRangeExecuted).toBeUndefined();
  });

  it('keeps malformed native rows partial instead of silently dropping them beside valid comment trailers', async () => {
    const malformed = machineRange(1).replace('</machine>', '<tr id="mcpwslogrow25"><td>Unaligned native row</td></tr></machine>') + nativeComments;
    const fetcher = fetchNativeReport(bootstrapRows(), () => response(malformed));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.rows).toHaveLength(25);
    expect(report.status).toBe('partial');
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      pagesLoaded: 1, pagesDeclared: 9,
      issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }],
    });
  });

  it.each(['', '<!-- no native rows -->', 'Unexpected response text', '<p>Unexpected response text</p>',
    '<script>window.__nspRangeExecuted = true</script>',
    '<tr id="mcpwslogheader"><td class="listheadertd">Time</td></tr>'])
    ('does not turn a row-free machine body into an empty successful range: %s', async (body) => {
      const range = nativePageOptions('mcpwslog', [0, 1], 1).replace(/\bparent\b/g, 'window')
        + "<machine name='mcpwslog'>" + body + '</machine>' + nativeComments;
      const fetcher = fetchNativeReport(bootstrapRows([0, 1]), () => response(range));
      const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
      expect(report.status).toBe('partial');
      expect(report.rows).toHaveLength(25);
      expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
        pagesLoaded: 1,
        issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }],
      });
    });

  it('accepts an explicit native no-data marker in a range envelope', async () => {
    const emptyRows = nativeLogTable('mcpwslog').replace(/^<table[^>]*>/, '').replace(/<\/table>$/, '');
    const range = nativePageOptions('mcpwslog', [0, 1], 1).replace(/\bparent\b/g, 'window')
      + "<machine name='mcpwslog'>" + emptyRows + '</machine>' + nativeComments;
    const fetcher = fetchNativeReport(bootstrapRows([0, 1]), () => response(range));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.status).toBe('complete');
    expect(report.rows).toHaveLength(25);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({ pagesLoaded: 2, pagesDeclared: 2, issues: [] });
  });

  it('keeps an incorrectly selected range partial and retains only the previously established page', async () => {
    const fetcher = fetchNativeReport(bootstrapRows([0, 1]), () => response(machineRange(0, [0, 1])));
    const report = await loadIntegrationReport('42', pageUrl, new AbortController().signal, undefined, fetcher);
    expect(report.status).toBe('partial');
    expect(report.rows).toHaveLength(25);
    expect(report.services?.find((service) => service.machine === 'mcpwslog')).toMatchObject({
      pagesLoaded: 1, pagesDeclared: 2,
      issues: [{ machine: 'MCP', reason: 'unsupported-structure', stage: 'range', page: 2 }],
    });
  });
});
