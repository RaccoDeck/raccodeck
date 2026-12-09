// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  buildScriptLogExport,
  qualifyScriptLogTarget,
  renderScriptLogExporterPanel,
  SCRIPT_LOG_COLUMN_LIMIT,
  SCRIPT_LOG_TABLE_CANDIDATE_LIMIT,
  SCRIPT_LOG_TABLE_LIMIT,
  serializeScriptLogRowsToCsv,
  serializeScriptLogRowsToMarkdown,
} from '../src/modules/script-log-exporter/module.entry';
import { scriptLogExporterManifest } from '../src/modules/script-log-exporter/module.manifest';

describe('script log exporter', () => {
  const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl';

  beforeEach(() => {
    location.href = NETSUITE_URL;
    document.title = '';
  });

  afterEach(() => {
    document.documentElement.innerHTML = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('detects script/log-like visible tables and ignores unrelated tables', () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Title</th><th>Details</th></tr>
        <tr><td>2026-05-17</td><td>Audit</td><td>Run</td><td>{"ok":true}</td></tr>
      </table>
      <table aria-label="Items">
        <tr><th>Item</th><th>Qty</th></tr>
        <tr><td>Widget</td><td>1</td></tr>
      </table>
    `;

    const exportData = buildScriptLogExport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl');

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.rows).toMatchObject([
      {
        index: 0,
        table: 'Execution Log',
        valuesByColumn: {
          Date: '2026-05-17',
          Level: 'Audit',
          Title: 'Run',
          Details: '{"ok":true}',
        },
      },
    ]);
    expect(exportData.rows[0].previews).toEqual([{ column: 'Details', formatted: '{\n  "ok": true\n}', kind: 'json' }]);
  });

  it('serializes visible log rows as CSV and Markdown', () => {
    document.body.innerHTML = `
      <table aria-label="Script Notes">
        <tr><th>Time</th><th>Type</th><th>Message</th></tr>
        <tr><td>10:00</td><td>Debug</td><td>Hello, "world"</td></tr>
      </table>
    `;
    const exportData = buildScriptLogExport(document, 'https://example.app.netsuite.com/app/common/scripting/scriptnotearchive.nl');

    expect(serializeScriptLogRowsToCsv(exportData)).toBe('table,row,Time,Type,Message\nScript Notes,1,10:00,Debug,"Hello, ""world"""');
    expect(serializeScriptLogRowsToMarkdown(exportData)).toContain('# Visible NetSuite script/log tables');
    expect(serializeScriptLogRowsToMarkdown(exportData)).toContain('| 10:00 | Debug | Hello, "world" |');
  });

  it('builds a runtime heatmap from visible scheduled and map/reduce execution rows', () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Script Type</th><th>Deployment</th><th>Duration</th><th>Status</th></tr>
        <tr><td>2026-06-13</td><td>Scheduled</td><td>customdeploy_daily</td><td>1.5 sec</td><td>Complete</td></tr>
        <tr><td>2026-06-13</td><td>Map/Reduce</td><td>customdeploy_mr</td><td>00:02:30</td><td>Processing</td></tr>
        <tr><td>2026-06-13</td><td>Map Reduce</td><td>customdeploy_fast</td><td>350 ms</td><td>Complete</td></tr>
      </table>
    `;

    const exportData = buildScriptLogExport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl');
    const markdown = serializeScriptLogRowsToMarkdown(exportData);

    expect(exportData.runtimeHeatmap.entries).toHaveLength(3);
    expect(exportData.runtimeHeatmap.buckets).toEqual(expect.arrayContaining([
      expect.objectContaining({ bucket: '1-10s', count: 1, scriptType: 'Scheduled', statuses: { Complete: 1 } }),
      expect.objectContaining({ bucket: '1-5m', count: 1, scriptType: 'Map/Reduce', statuses: { Processing: 1 } }),
      expect.objectContaining({ bucket: '<1s', count: 1, scriptType: 'Map/Reduce', statuses: { Complete: 1 } }),
    ]));
    expect(markdown).toContain('## Runtime heatmap');
    expect(markdown).toContain('| Map/Reduce | 1-5m | 1 | 2.5 min | 2.5 min | Processing: 1 |');
  });

  it('keeps generic log type columns out of script type detection', () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Type</th><th>Duration</th><th>Status</th></tr>
        <tr><td>2026-06-13</td><td>Debug</td><td>750 ms</td><td>Complete</td></tr>
      </table>
    `;

    const exportData = buildScriptLogExport(document, 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl');

    expect(exportData.runtimeHeatmap.buckets).toEqual([
      expect.objectContaining({ bucket: '<1s', count: 1, scriptType: 'Other', statuses: { Complete: 1 } }),
    ]);
  });

  it('sanitizes source and visible links before JSON or Markdown export', () => {
    document.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=123&CSRF=secret&OAuth_Token=secret">Script</a>
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr>
        <tr><td>2026-05-22</td><td>Debug</td><td>{"ok":true}</td></tr>
      </table>
    `;
    const exportData = buildScriptLogExport(
      document,
      'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl?Signature=secret&Token=secret',
    );

    expect(exportData.url).toBe('https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl');
    expect(exportData.links[0].href).toBe('https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=123');
    expect(JSON.stringify(exportData)).not.toMatch(/secret|csrf|token|signature/i);
    expect(serializeScriptLogRowsToMarkdown(exportData)).not.toMatch(/secret|csrf|token|signature/i);
  });

  it('renders copy buttons and a bounded preview', () => {
    vi.stubGlobal('location', { href: 'https://td3050000.app.netsuite.com/app/common/scripting/scriptnotearchive.nl' });
    document.body.innerHTML = `
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr>
        <tr><td>2026-05-17</td><td>Error</td><td>Failed</td></tr>
      </table>
    `;
    const container = document.createElement('section');

    renderScriptLogExporterPanel(container);

    expect(container.textContent).toContain('1 log-like table(s), 1 visible row(s)');
    expect(container.textContent).toContain('Runtime heatmap');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Refresh visible logs',
      'Copy JSON',
      'Copy CSV',
      'Copy Markdown',
      'Copy row JSON',
      'Copy preview',
    ]);
    expect(container.querySelector('tbody')?.textContent).toContain('Execution Log');
  });

  it('rejects external, stale, login, Notice, permission, and expired-session targets', () => {
    expect(qualifyScriptLogTarget('https://example.com/app/test.nl', document, NETSUITE_URL).allowed).toBe(false);
    expect(qualifyScriptLogTarget(NETSUITE_URL, document, `${NETSUITE_URL}?whence=changed`).reason)
      .toContain('target changed');

    for (const blocked of [
      '<input type="password">',
      '<main>Permission Violation: You do not have permission.</main>',
      '<main>Your session has timed out.</main>',
      '<main>Unexpected Error</main>',
    ]) {
      document.body.innerHTML = blocked;
      expect(qualifyScriptLogTarget(NETSUITE_URL, document, NETSUITE_URL).reason).toContain('unavailable');
    }
    document.body.innerHTML = '';
    document.title = 'Notice';
    expect(qualifyScriptLogTarget(NETSUITE_URL, document, NETSUITE_URL).allowed).toBe(false);
  });

  it('excludes hidden, nested, RaccoDeck-owned, and placeholder-only tables', () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log" style="display:none">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>Hidden</td><td>Debug</td><td>secret</td></tr>
      </table>
      <div data-nsp-workbench><table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>Owned</td><td>Debug</td><td>owned</td></tr>
      </table></div>
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr>
        <tr><td>2026-08-10</td><td>Audit</td><td>Visible</td></tr>
        <tr><td colspan="3"><table aria-label="Execution Log"><tr><td>Nested</td></tr></table></td></tr>
      </table>
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>Loading</td></tr>
      </table>
    `;

    const report = buildScriptLogExport(document, NETSUITE_URL);

    expect(report.tables).toHaveLength(1);
    expect(report.rows).toHaveLength(1);
    expect(JSON.stringify(report)).toContain('Visible');
    expect(JSON.stringify({ rows: report.rows, tables: report.tables })).not.toMatch(/Hidden|Owned|Nested/);
    expect(report.capture.hiddenOrNestedTablesExcluded).toBe(3);
  });

  it('bounds candidate tables, table count, columns, rows, and display metadata', () => {
    const wideHeaders = ['Date', 'Level', 'Details', ...Array.from({ length: SCRIPT_LOG_COLUMN_LIMIT }, (_, index) => `Extra ${index}`)];
    const wideRow = wideHeaders.map((_, index) => `Value ${index}`);
    document.body.innerHTML = `
      <table aria-label="Execution Log"><tr>${wideHeaders.map((value) => `<th>${value}</th>`).join('')}</tr><tr>${wideRow.map((value) => `<td>${value}</td>`).join('')}</tr></table>
      ${Array.from({ length: SCRIPT_LOG_TABLE_LIMIT }, (_, index) => `<table aria-label="Script Notes ${index}"><tr><th>Date</th><th>Level</th><th>Message</th></tr><tr><td>2026-08-10</td><td>Debug</td><td>Row ${index}</td></tr></table>`).join('')}
    `;

    const report = buildScriptLogExport(document, NETSUITE_URL);

    expect(report.tables).toHaveLength(SCRIPT_LOG_TABLE_LIMIT);
    expect(report.tables[0].headers).toHaveLength(SCRIPT_LOG_COLUMN_LIMIT);
    expect(report.capture.columnsCapped).toBe(1);
    expect(report.capture.truncated).toBe(true);

    document.body.innerHTML = Array.from({ length: SCRIPT_LOG_TABLE_CANDIDATE_LIMIT + 1 }, () =>
      '<table><tr><td>Unrelated</td></tr></table>',
    ).join('') + '<table aria-label="Execution Log"><tr><th>Date</th><th>Level</th></tr><tr><td>Too late</td><td>Debug</td></tr></table>';
    const candidateReport = buildScriptLogExport(document, NETSUITE_URL);
    expect(candidateReport.tables).toHaveLength(0);
    expect(candidateReport.capture.candidateTablesCaptured).toBe(SCRIPT_LOG_TABLE_CANDIDATE_LIMIT);
    expect(candidateReport.capture.truncated).toBe(true);
  });

  it('redacts sensitive columns and JSON keys, sanitizes embedded URLs, and neutralizes CSV formulas', () => {
    document.body.innerHTML = `
      <a href="/app/common/scripting/script.nl?id=123&token=link-secret">Script</a>
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th><th>Session Token</th><th>Formula</th></tr>
        <tr><td>2026-08-10</td><td>Error</td><td>{"token":"json-secret","url":"https://td3050000.app.netsuite.com/app/test.nl?id=1&amp;signature=url-secret"}</td><td>column-secret</td><td>=HYPERLINK("https://example.com")</td></tr>
      </table>
    `;

    const report = buildScriptLogExport(document, NETSUITE_URL);
    const json = JSON.stringify(report);
    const csv = serializeScriptLogRowsToCsv(report);

    expect(report.rows[0].valuesByColumn['Session Token']).toBe('[redacted]');
    expect(report.rows[0].valuesByColumn.Details).toContain('[redacted]');
    expect(json).not.toMatch(/json-secret|url-secret|column-secret|link-secret/);
    expect(csv).toContain("'=HYPERLINK");
    expect(report.capture.sensitiveCellsRedacted).toBe(1);
  });

  it('marks copy immediately busy, suppresses overlap, and rejects changed source data', async () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log"><tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>2026-08-10</td><td>Audit</td><td>Before</td></tr></table>
    `;
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderScriptLogExporterPanel(container, { url: NETSUITE_URL });
    const jsonButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy JSON')!;
    const csvButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy CSV')!;

    jsonButton.click();
    expect(jsonButton.textContent).toBe('Copying...');
    expect(jsonButton.getAttribute('aria-busy')).toBe('true');
    expect(csvButton.disabled).toBe(true);
    csvButton.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    resolveCopy();
    await vi.waitFor(() => expect(jsonButton.textContent).toBe('Copy JSON'));

    document.querySelector('td:last-child')!.textContent = 'After';
    jsonButton.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('changed');
  });

  it('refreshes with immediate feedback and prevents late UI after lifecycle disposal', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <table aria-label="Execution Log"><tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>2026-08-10</td><td>Audit</td><td>Before</td></tr></table>
    `;
    const container = document.createElement('section');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderScriptLogExporterPanel(container, { url: NETSUITE_URL, scope });
    const refresh = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Refresh visible logs')!;

    refresh.click();
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    document.querySelector('td:last-child')!.textContent = 'After';
    await scope.dispose();
    container.remove();
    await vi.runAllTimersAsync();
    expect(container.textContent).toContain('Before');
  });

  it('removes the local clipboard fallback and rejects copy after navigation', async () => {
    document.body.innerHTML = `
      <table aria-label="Execution Log"><tr><th>Date</th><th>Level</th><th>Details</th></tr><tr><td>2026-08-10</td><td>Audit</td><td>Visible</td></tr></table>
    `;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    const execCommand = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    const container = document.createElement('section');
    document.body.append(container);
    renderScriptLogExporterPanel(container, { url: NETSUITE_URL });
    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy JSON')!;

    copyJson.click();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy JSON'));
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea[readonly]')).toBeNull();
    expect(document.getSelection()?.rangeCount).toBe(0);

    window.history.replaceState({}, '', `${NETSUITE_URL}?whence=changed`);
    copyJson.click();
    expect(execCommand).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('stays default-off and export-scoped', () => {
    expect(scriptLogExporterManifest.version).toBe('0.2.0');
    expect(scriptLogExporterManifest.defaultEnabled).toBe(false);
    expect(scriptLogExporterManifest.riskLevel).toBe('export');
    expect(scriptLogExporterManifest.netSuiteApis).toEqual(['dom']);
    expect(scriptLogExporterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(scriptLogExporterManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('reads active content logs and renders only in the panel owner document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="content"></iframe><iframe id="panel"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#content')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <table aria-label="Execution Log">
        <tr><th>Date</th><th>Level</th><th>Details</th></tr>
        <tr><td>2026-08-19</td><td>Audit</td><td>Embedded content row</td></tr>
      </table>`;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderScriptLogExporterPanel(container, {
      url: NETSUITE_URL,
      uiAdapter: { contentDocument } as never,
    });

    expect(container.textContent).toContain('Embedded content row');
    expect(panelDocument.querySelector('[data-nsp-script-log-exporter="1"]')).toBeTruthy();
    expect(document.querySelector('[data-nsp-script-log-exporter="1"]')).toBeNull();
  });
});
