// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildSystemNotesExport,
  qualifySystemNotesTarget,
  renderSystemNotesExporterPanel,
  serializeSystemNotesToMarkdown,
} from '../src/modules/system-notes-exporter/module.entry';
import { systemNotesExporterManifest } from '../src/modules/system-notes-exporter/module.manifest';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/common/entity/customer.nl?id=1';

describe('system notes exporter', () => {
  beforeEach(() => {
    location.href = NETSUITE_URL;
    document.title = '';
  });

  afterEach(() => {
    document.documentElement.innerHTML = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('detects System Notes tables by caption and audit columns', () => {
    document.body.innerHTML = `
      <table>
        <caption>System Notes</caption>
        <thead>
          <tr><th>Date</th><th>Set By</th><th>Field</th><th>Old Value</th><th>New Value</th></tr>
        </thead>
        <tbody>
          <tr><td>5/17/2026</td><td>Kathryn Glass</td><td>Name</td><td>Old</td><td>New</td></tr>
        </tbody>
      </table>
    `;

    const exportData = buildSystemNotesExport(document, NETSUITE_URL);

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0]).toMatchObject({
      caption: 'System Notes',
      headers: ['Date', 'Set By', 'Field', 'Old Value', 'New Value'],
      rows: [{ Date: '5/17/2026', 'Set By': 'Kathryn Glass', Field: 'Name', 'Old Value': 'Old', 'New Value': 'New' }],
    });
  });

  it('detects user notes and ignores unrelated visible tables', () => {
    document.body.innerHTML = `
      <table id="item_splits">
        <thead><tr><th>Item</th><th>Quantity</th></tr></thead>
        <tbody><tr><td>Widget</td><td>1</td></tr></tbody>
      </table>
      <table aria-label="User Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/17/2026</td><td>Admin</td><td>Reviewed</td></tr></tbody>
      </table>
    `;

    const exportData = buildSystemNotesExport(document);

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0].caption).toBe('User Notes');
    expect(exportData.tables[0].rows[0]).toEqual({
      Author: 'Admin',
      Date: '5/17/2026',
      Note: 'Reviewed',
    });
  });

  it('ignores note split tables that only contain loading placeholders', () => {
    document.body.innerHTML = `
      <table id="systemnotes_splits" aria-label="System Notes">
        <thead>
          <tr><th>Date</th><th>Set By</th><th>Field</th><th>Old Value</th><th>New Value</th></tr>
        </thead>
        <tbody>
          <tr><td colspan="5">Loading</td></tr>
        </tbody>
      </table>
      <table id="systemnotes__tab" aria-label="System Notes">
        <thead>
          <tr><th>Date</th><th>Set By</th><th>Field</th><th>Old Value</th><th>New Value</th></tr>
        </thead>
        <tbody>
          <tr><td>5/18/2026</td><td>Admin</td><td>Status</td><td>Pending</td><td>Approved</td></tr>
        </tbody>
      </table>
    `;

    const exportData = buildSystemNotesExport(document);

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0].rows[0]).toMatchObject({
      Date: '5/18/2026',
      Field: 'Status',
      'New Value': 'Approved',
      'Old Value': 'Pending',
      'Set By': 'Admin',
    });
  });

  it('removes loading placeholders from mixed loaded notes tables', () => {
    document.body.innerHTML = `
      <table id="systemnotes__tab" aria-label="System Notes">
        <thead>
          <tr><th>Date</th><th>Set By</th><th>Field</th><th>Old Value</th><th>New Value</th></tr>
        </thead>
        <tbody>
          <tr><td>Loading</td></tr>
          <tr><td>5/22/2026</td><td>Admin</td><td>Status</td><td>Pending</td><td>Approved</td></tr>
          <tr><td>No records to show</td></tr>
        </tbody>
      </table>
    `;

    const exportData = buildSystemNotesExport(document);
    const markdown = serializeSystemNotesToMarkdown(exportData);

    expect(exportData.tables).toHaveLength(1);
    expect(exportData.tables[0].rows).toEqual([
      {
        Date: '5/22/2026',
        Field: 'Status',
        'New Value': 'Approved',
        'Old Value': 'Pending',
        'Set By': 'Admin',
      },
    ]);
    expect(exportData.tables[0].sourceTable.rows).toEqual([
      ['5/22/2026', 'Admin', 'Status', 'Pending', 'Approved'],
    ]);
    expect(markdown).toContain('Approved');
    expect(markdown).not.toContain('Loading');
    expect(markdown).not.toContain('No records to show');
  });

  it('renders copy buttons and Markdown output', () => {
    document.body.innerHTML = `
      <table>
        <caption>System Notes</caption>
        <thead><tr><th>Date</th><th>Set By</th><th>Field</th></tr></thead>
        <tbody><tr><td>5/17/2026</td><td>Admin</td><td>Status</td></tr></tbody>
      </table>
    `;
    const container = document.createElement('section');
    document.body.append(container);

    renderSystemNotesExporterPanel(container);
    const markdown = serializeSystemNotesToMarkdown(buildSystemNotesExport(document, 'https://example.app.netsuite.com/app/test.nl'));

    expect(container.textContent).toContain('1 visible notes/audit table(s) detected');
    expect(container.textContent).toContain('System Notes');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Refresh visible notes',
      'Copy all JSON',
      'Copy all Markdown',
      'Copy CSV',
      'Copy Markdown',
      'Copy JSON',
    ]);
    expect(markdown).toContain('# NetSuite visible notes export');
    expect(markdown).toContain('| Date | Set By | Field |');
  });

  it('rejects external, stale, login, and sensitive target URLs', () => {
    expect(qualifySystemNotesTarget('https://example.com/app/record.nl', document, NETSUITE_URL).allowed).toBe(false);
    expect(qualifySystemNotesTarget(NETSUITE_URL, document, `${NETSUITE_URL}&whence=changed`).reason)
      .toContain('target changed');

    document.title = 'NetSuite Login';
    expect(qualifySystemNotesTarget(NETSUITE_URL, document, NETSUITE_URL).reason).toContain('unavailable');
    document.title = '';

    const qualified = qualifySystemNotesTarget(
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
      document,
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
    );
    expect(qualified.allowed).toBe(true);
    expect(qualified.url).not.toContain('secret');
    expect(qualified.url).not.toContain('hidden');
    expect(qualified.url).not.toContain('#fragment');
  });

  it('excludes hidden and nested tables and rejects caption-only history tables', () => {
    document.body.innerHTML = `
      <table aria-label="System Notes" style="display:none">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/17/2026</td><td>Hidden</td><td>Do not export</td></tr></tbody>
      </table>
      <table aria-label="History">
        <thead><tr><th>Product</th><th>Quantity</th></tr></thead>
        <tbody><tr><td>Widget</td><td>1</td></tr></tbody>
      </table>
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody>
          <tr><td>5/18/2026</td><td>Admin</td><td>Visible note</td></tr>
          <tr><td colspan="3"><table aria-label="System Notes"><tbody><tr><td>Nested secret</td></tr></tbody></table></td></tr>
        </tbody>
      </table>
    `;

    const report = buildSystemNotesExport(document, NETSUITE_URL);

    expect(report.tables).toHaveLength(1);
    expect(JSON.stringify(report.tables)).not.toContain('Hidden');
    expect(JSON.stringify(report.tables)).not.toContain('Widget');
    expect(JSON.stringify(report.tables)).not.toContain('Nested secret');
    expect(report.capture.hiddenTablesExcluded).toBe(2);
  });

  it('redacts sensitive columns and sanitizes URLs embedded in visible cells', () => {
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th><th>Session Token</th></tr></thead>
        <tbody><tr>
          <td>5/18/2026</td><td>Admin</td>
          <td>See https://td3050000.app.netsuite.com/app/common/entity/customer.nl?id=1&amp;token=secret#fragment.</td>
          <td>do-not-export</td>
        </tr></tbody>
      </table>
    `;

    const report = buildSystemNotesExport(document, NETSUITE_URL);
    const row = report.tables[0].rows[0];

    expect(row['Session Token']).toBe('[redacted]');
    expect(row.Note).toContain('customer.nl?id=1');
    expect(row.Note).not.toContain('secret');
    expect(row.Note).not.toContain('#fragment');
    expect(report.capture.sensitiveCellsRedacted).toBe(1);
  });

  it('bounds table and column output and reports truncation', () => {
    const headers = ['Date', 'Author', 'Note', ...Array.from({ length: 48 }, (_, index) => `Extra ${index + 1}`)];
    const row = headers.map((_, index) => `Value ${index + 1}`);
    const wideTable = `
      <table aria-label="System Notes">
        <thead><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead>
        <tbody><tr>${row.map((value) => `<td>${value}</td>`).join('')}</tr></tbody>
      </table>
    `;
    document.body.innerHTML = wideTable + Array.from({ length: 20 }, (_, index) => `
      <table aria-label="User Notes ${index + 1}">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Note ${index + 1}</td></tr></tbody>
      </table>
    `).join('');

    const report = buildSystemNotesExport(document, NETSUITE_URL);

    expect(report.tables).toHaveLength(20);
    expect(report.tables[0].headers).toHaveLength(50);
    expect(report.tables[0].truncated).toBe(true);
    expect(report.capture.columnsCapped).toBe(1);
    expect(report.capture.truncated).toBe(true);
  });

  it('caps candidate enumeration before scanning later tables', () => {
    document.body.innerHTML = Array.from({ length: 201 }, () => `
      <table><tbody><tr><td>Unrelated</td></tr></tbody></table>
    `).join('') + `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Too late</td></tr></tbody>
      </table>
    `;

    const report = buildSystemNotesExport(document, NETSUITE_URL);

    expect(report.tables).toHaveLength(0);
    expect(report.capture.candidateTablesCaptured).toBe(200);
    expect(report.capture.candidateTablesTotal).toBe(201);
    expect(report.capture.truncated).toBe(true);
  });

  it('caps loaded rows and visible cell text', () => {
    const longNote = `Start ${'x'.repeat(2_100)} End`;
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody>
          ${Array.from({ length: 5_001 }, (_, index) => `
            <tr><td>5/18/2026</td><td>Admin</td><td>${index === 0 ? longNote : `Note ${index}`}</td></tr>
          `).join('')}
        </tbody>
      </table>
    `;

    const report = buildSystemNotesExport(document, NETSUITE_URL);

    expect(report.capture.rowsCaptured).toBe(5_000);
    expect(report.tables[0].rows).toHaveLength(5_000);
    expect(report.tables[0].rows[0].Note).toHaveLength(2_000);
    expect(report.tables[0].truncated).toBe(true);
    expect(report.capture.truncated).toBe(true);
  });

  it('marks copy immediately busy and suppresses overlapping copy actions', async () => {
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Reviewed</td></tr></tbody>
      </table>
    `;
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderSystemNotesExporterPanel(container, { url: NETSUITE_URL });
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    const copyJson = buttons.find((button) => button.textContent === 'Copy all JSON')!;
    const copyMarkdown = buttons.find((button) => button.textContent === 'Copy all Markdown')!;

    copyJson.click();
    expect(copyJson.textContent).toBe('Copying...');
    expect(copyJson.getAttribute('aria-busy')).toBe('true');
    expect(copyMarkdown.disabled).toBe(true);
    copyMarkdown.click();
    expect(writeText).toHaveBeenCalledTimes(1);

    resolveCopy();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy all JSON'));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('JSON copied');
  });

  it('refreshes with immediate feedback and cancels pending work on scope disposal', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Before</td></tr></tbody>
      </table>
    `;
    const container = document.createElement('section');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderSystemNotesExporterPanel(container, { url: NETSUITE_URL, scope });
    const refresh = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Refresh visible notes')!;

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

  it('rejects copy after navigation instead of exporting a stale report', () => {
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Reviewed</td></tr></tbody>
      </table>
    `;
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderSystemNotesExporterPanel(container, { url: NETSUITE_URL });
    window.history.replaceState({}, '', `${NETSUITE_URL}&whence=changed`);

    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy all JSON')!;
    copyJson.click();

    expect(writeText).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('reports clipboard failures and restores the initiating control', async () => {
    document.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>5/18/2026</td><td>Admin</td><td>Reviewed</td></tr></tbody>
      </table>
    `;
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard denied.'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderSystemNotesExporterPanel(container, { url: NETSUITE_URL });
    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy all JSON')!;

    copyJson.click();

    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy all JSON'));
    expect(copyJson.disabled).toBe(false);
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Clipboard denied.');
  });

  it('stays default-off and export-scoped', () => {
    expect(systemNotesExporterManifest.defaultEnabled).toBe(false);
    expect(systemNotesExporterManifest.riskLevel).toBe('export');
    expect(systemNotesExporterManifest.netSuiteApis).toEqual(['dom']);
    expect(systemNotesExporterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(systemNotesExporterManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('reads embedded Classic notes while rendering controls only in the workbench document', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <table aria-label="System Notes">
        <thead><tr><th>Date</th><th>Author</th><th>Note</th></tr></thead>
        <tbody><tr><td>8/19/2026</td><td>Admin</td><td>Embedded evidence</td></tr></tbody>
      </table>`;
    const panel = panelDocument.createElement('section');
    panelDocument.body.append(panel);
    const adapter = resolveNetSuiteUiAdapter(document);

    renderSystemNotesExporterPanel(panel, { uiAdapter: adapter, url: NETSUITE_URL });

    expect(panel.textContent).toContain('1 visible notes/audit table(s) detected');
    expect(panel.textContent).toContain('Embedded evidence');
    expect(contentDocument.querySelector('[data-nsp-system-notes-exporter]')).toBeNull();
    expect(document.querySelector('[data-nsp-system-notes-exporter]')).toBeNull();
  });
});
