// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { getQuickActionContext, quickActionDefinitions } from '../src/core/quick-actions';
import { extractMachineHtml, integrationIdFromUrl, isIntegrationRecordUrl, pageIndexes, parseLogTable } from '../src/modules/integration-log-reporting/module.entry';
import { normalizeIntegrationPayloadUrl } from '../src/core/netsuite/integration-payload';

describe('integration log reporting', () => {
  it('recognizes integration records and exposes the contextual launcher only there', () => {
    const integrationUrl = 'https://123.app.netsuite.com/app/common/integration/integrapp.nl?id=42';
    expect(isIntegrationRecordUrl(integrationUrl)).toBe(true);
    expect(integrationIdFromUrl(integrationUrl)).toBe('42');
    const action = quickActionDefinitions.find((candidate) => candidate.id === 'integration-log-reporting');
    expect(action?.isAvailable?.(getQuickActionContext(integrationUrl))).toBe(true);
    expect(action?.isAvailable?.(getQuickActionContext('https://123.app.netsuite.com/app/common/scripting/script.nl?id=42'))).toBe(false);
  });

  it('parses machine rows and every declared pagination index', () => {
    const html = `<select name="mcpwslogrange"><option value="0">1 to 25</option><option value="1">26 to 50</option></select><table id="mcpwslog_splits"><thead><tr><th scope="col">Time</th><th scope="col">Duration</th><th scope="col">Status</th><th scope="col">User</th><th scope="col">HTTP Status</th><th scope="col">URL</th><th scope="col">Method</th><th scope="col">Name</th><th scope="col">Resource</th></tr></thead><tbody><tr id="mcpwslogrow0"><td>9/9/2026</td><td>1.5</td><td>FINISHED</td><td>Fixture operator</td><td>200</td><td>/services/mcp</td><td>tools/call</td><td>query</td><td>SuiteQL</td></tr></tbody></table>`;
    expect(pageIndexes(html, 'mcpwslog')).toEqual([0, 1]);
    expect(parseLogTable(html, 'mcpwslog', 'MCP')).toMatchObject([{ type: 'MCP', duration: 1.5, httpStatus: '200', method: 'tools/call' }]);
  });

  it('decodes NetSuite slave-machine JavaScript responses without executing them', () => {
    const table = '<select name="mcpwslogrange"><option value="0">1 to 25</option></select><table id="mcpwslog_splits"><thead><tr><th scope="col">Timestamp</th><th scope="col">Status</th><th scope="col">Tool Name</th></tr></thead><tbody><tr id="mcpwslogrow0"><td>now</td><td>SUCCESS</td><td>query</td></tr></tbody></table>';
    const response = `slave_machines['mcpwslog'] = ${JSON.stringify(table)}; window.status = '';`;
    expect(extractMachineHtml(response, 'mcpwslog')).toBe(table);
    expect(pageIndexes(response, 'mcpwslog')).toEqual([0]);
    expect(parseLogTable(response, 'mcpwslog', 'MCP')).toHaveLength(1);
  });

  it('rejects non-NetSuite and cross-origin payload links', () => {
    const page = 'https://123.app.netsuite.com/app/common/integration/soaplog.nl?id=2';
    expect(normalizeIntegrationPayloadUrl('/app/common/integration/soapresponse.nl?id=3&xml=T', page)).toContain('soapresponse.nl');
    expect(normalizeIntegrationPayloadUrl('https://example.test/request.xml', page)).toBeUndefined();
  });
});
