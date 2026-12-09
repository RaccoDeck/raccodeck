// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildPageSnapshot,
  qualifyPageSnapshotTarget,
  renderPageSnapshotExporterPanel,
  serializePageSnapshotToMarkdown,
} from '../src/modules/page-snapshot-exporter/module.entry';
import { pageSnapshotExporterManifest } from '../src/modules/page-snapshot-exporter/module.manifest';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/common/entity/customer.nl?id=42';
const NEXT_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';

describe('page snapshot exporter', () => {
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

  it('captures visible context, fields, sublists, tables, and page index items', () => {
    document.title = 'Customer : Acme';
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="entityid_fs_lbl">Name</span>
        <span id="entityid_fs">Acme</span>
      </div>
      <a id="contacts_lnk">Contacts</a>
      <table id="contacts_splits" aria-label="Contacts">
        <tr><th>Name</th><th>Email</th></tr>
        <tr><td>Ada</td><td>ada@example.com</td></tr>
      </table>
      <button id="save">Save</button>
      <a href="/app/common/entity/customer.nl?id=42">Open customer</a>
    `;

    const snapshot = buildPageSnapshot(
      document,
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=42',
      '2026-05-17T00:00:00.000Z',
    );

    expect(snapshot.title).toBe('Customer : Acme');
    expect(snapshot.context.pageType).toBe('record');
    expect(snapshot.context.environment).toBe('test-drive');
    expect(snapshot.fields).toEqual([{ id: 'entityid', label: 'Name', value: 'Acme' }]);
    expect(snapshot.sublists.map((sublist) => [sublist.id, sublist.label, sublist.rowCount])).toEqual([
      ['contacts', 'Contacts', 1],
    ]);
    expect(snapshot.tables[0].rows).toEqual([['Ada', 'ada@example.com']]);
    expect(snapshot.indexItems.some((item) => item.kind === 'button' && item.label === 'Save')).toBe(true);
    expect(snapshot.indexItems.some((item) => item.kind === 'link' && item.label === 'Open customer')).toBe(true);
  });

  it('serializes a bounded Markdown handoff document', () => {
    document.body.innerHTML = `
      <span id="memo_fs_lbl">Memo</span><span id="memo_fs">Ready</span>
      <table><tr><td>First</td><td>Second</td></tr></table>
    `;
    const snapshot = buildPageSnapshot(document, 'https://td3050000.app.netsuite.com/app/common/record.nl', '2026-05-17T00:00:00.000Z');

    const markdown = serializePageSnapshotToMarkdown(snapshot);

    expect(markdown).toContain('# NetSuite page');
    expect(markdown).toContain('Context: record');
    expect(markdown).toContain('| Fields | 1 |');
    expect(markdown).toContain('| memo | Memo | Ready |');
    expect(markdown).toContain('## Tables');
    expect(markdown).toContain('| First | Second |');
  });

  it('renders copy buttons and a field preview', () => {
    document.title = 'Customer';
    document.body.innerHTML = '<span id="entityid_fs_lbl">Name</span><span id="entityid_fs">Acme</span>';
    const container = document.createElement('section');
    document.body.append(container);

    renderPageSnapshotExporterPanel(container);

    expect(container.textContent).toContain('Local visible-page snapshot');
    expect(Array.from(container.querySelectorAll('button')).map((button) => button.textContent)).toEqual([
      'Refresh snapshot',
      'Copy JSON',
      'Copy Markdown',
    ]);
    expect(container.querySelector('tbody')?.textContent).toContain('entityid');
  });

  it('rejects external, stale, login, and sensitive target URLs', () => {
    expect(qualifyPageSnapshotTarget('https://example.com/app/record.nl', document, NETSUITE_URL).allowed).toBe(false);
    expect(qualifyPageSnapshotTarget(NETSUITE_URL, document, `${NETSUITE_URL}&whence=changed`).reason)
      .toContain('target changed');

    document.title = 'Notice';
    expect(qualifyPageSnapshotTarget(NETSUITE_URL, document, NETSUITE_URL).reason).toContain('unavailable');
    document.title = '';

    const qualified = qualifyPageSnapshotTarget(
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
      document,
      `${NETSUITE_URL}&token=secret&csrf=hidden#fragment`,
    );
    expect(qualified.allowed).toBe(true);
    expect(qualified.url).not.toContain('secret');
    expect(qualified.url).not.toContain('hidden');
    expect(qualified.url).not.toContain('#fragment');
  });

  it('accepts an exact NetSuite Next application route and separates content capture from host context', () => {
    location.href = NEXT_URL;
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<span id="memo_fs_lbl">Memo</span><span id="memo_fs">Next visible value</span>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    expect(qualifyPageSnapshotTarget(NEXT_URL, contentDocument, NEXT_URL)).toEqual({
      allowed: true,
      url: NEXT_URL,
    });
    const snapshot = buildPageSnapshot(
      contentDocument,
      NEXT_URL,
      '2026-08-20T14:00:00.000Z',
      NEXT_URL,
      document,
    );
    expect(snapshot.supportedPage).toBe(true);
    expect(snapshot.context.uiMode).toBe('next');
    expect(snapshot.fields).toContainEqual({ id: 'memo', label: 'Memo', value: 'Next visible value' });

    renderPageSnapshotExporterPanel(container, { uiAdapter, url: 'about:blank' });
    expect(container.firstElementChild?.ownerDocument).toBe(panelDocument);
    expect(container.textContent).toContain('Next visible value');
    expect(contentDocument.querySelector('[data-nsp-page-snapshot-exporter]')).toBeNull();
  });

  it('excludes hidden and owned content, sanitizes URLs, and redacts sensitive values', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span id="sessiontoken_fs_lbl">Session Token</span>
        <span id="sessiontoken_fs">do-not-export</span>
      </div>
      <div class="uir-field-wrapper">
        <span id="memo_fs_lbl">Memo</span>
        <span id="memo_fs">See ${NETSUITE_URL}&amp;token=secret#fragment.</span>
      </div>
      <div style="display:none">
        <span id="hidden_fs_lbl">Hidden</span><span id="hidden_fs">private</span>
        <button id="hidden-button">Hidden action</button>
        <table aria-label="Hidden"><tr><th>Name</th></tr><tr><td>Secret row</td></tr></table>
      </div>
      <div id="nsp-owned"><button>RaccoDeck action</button></div>
      <table aria-label="Visible">
        <tr><th>Name</th><th>Authorization</th></tr>
        <tr><td>Visible row<table><tr><td>Nested secret</td></tr></table></td><td>Bearer secret</td></tr>
      </table>
      <a href="${NETSUITE_URL}&amp;token=secret#fragment">Open customer</a>
      <a href="https://example.com/private">External</a>
    `;

    const snapshot = buildPageSnapshot(document, NETSUITE_URL);
    const serialized = JSON.stringify(snapshot);

    expect(snapshot.fields.find((field) => field.id === 'sessiontoken')?.value).toBe('[redacted]');
    expect(snapshot.fields.find((field) => field.id === 'memo')?.value).not.toContain('secret');
    expect(snapshot.tables).toHaveLength(1);
    expect(snapshot.tables[0].rows[0]).toEqual(['Visible row', '[redacted]']);
    expect(snapshot.indexItems.find((item) => item.label === 'Open customer')?.href).not.toContain('secret');
    expect(snapshot.indexItems.find((item) => item.label === 'External')?.href).toBeUndefined();
    expect(serialized).not.toContain('Nested secret');
    expect(serialized).not.toContain('RaccoDeck action');
    expect(serialized).not.toContain('Hidden action');
    expect(snapshot.capture.sensitiveValuesRedacted).toBe(2);
    expect(snapshot.capture.hiddenFieldsExcluded).toBe(1);
    expect(snapshot.capture.hiddenTablesExcluded).toBe(2);
  });

  it('bounds fields, sublists, tables, and page-index candidates', () => {
    const fields = Array.from({ length: 1_002 }, (_, index) => `
      <span id="field_${index}_fs_lbl">Field ${index}</span><span id="field_${index}_fs">Value ${index}</span>
    `).join('');
    const tables = Array.from({ length: 201 }, (_, index) => `
      <table id="list_${index}_splits" aria-label="List ${index}">
        <tr><th>Name</th></tr><tr><td>Row ${index}</td></tr>
      </table>
    `).join('');
    const buttons = Array.from({ length: 2_001 }, (_, index) => `<button id="button-${index}">Action ${index}</button>`).join('');
    document.body.innerHTML = fields + tables + buttons;

    const snapshot = buildPageSnapshot(document, NETSUITE_URL);

    expect(snapshot.fields).toHaveLength(250);
    expect(snapshot.sublists).toHaveLength(100);
    expect(snapshot.tables).toHaveLength(100);
    expect(snapshot.indexItems).toHaveLength(500);
    expect(snapshot.capture.fieldCandidatesCaptured).toBe(1_000);
    expect(snapshot.capture.fieldCandidatesTotal).toBe(1_001);
    expect(snapshot.capture.sublistCandidatesCaptured).toBe(200);
    expect(snapshot.capture.sublistCandidatesTotal).toBe(201);
    expect(snapshot.capture.tableCandidatesCaptured).toBe(200);
    expect(snapshot.capture.tableCandidatesTotal).toBe(201);
    expect(snapshot.capture.indexCandidatesCaptured).toBe(2_000);
    expect(snapshot.capture.indexCandidatesTotal).toBe(2_001);
    expect(snapshot.capture.truncated).toBe(true);
  });

  it('caps table columns and text while preserving completeness metadata', () => {
    const headers = Array.from({ length: 51 }, (_, index) => index === 0 ? 'Name' : `Column ${index + 1}`);
    const longValue = `Start ${'x'.repeat(2_100)} End`;
    document.body.innerHTML = `
      <table aria-label="Large visible table">
        <thead><tr>${headers.map((header) => `<th>${header}</th>`).join('')}</tr></thead>
        <tbody><tr>${headers.map((_, columnIndex) => `<td>${columnIndex === 0 ? longValue : `0-${columnIndex}`}</td>`).join('')}</tr></tbody>
      </table>
    `;

    const snapshot = buildPageSnapshot(document, NETSUITE_URL);

    expect(snapshot.tables[0].headers).toHaveLength(50);
    expect(snapshot.tables[0].rows).toHaveLength(1);
    expect(snapshot.tables[0].rows[0][0]).toHaveLength(2_000);
    expect(snapshot.tables[0].truncated).toBe(true);
    expect(snapshot.capture.columnsCapped).toBe(1);
    expect(snapshot.capture.tableRowsCaptured).toBe(1);
    expect(snapshot.capture.truncated).toBe(true);
  });

  it('caps the overall visible table row capture at 5,000 rows', () => {
    document.body.innerHTML = `
      <table aria-label="Large visible table">
        <thead><tr><th>Name</th></tr></thead>
        <tbody>${Array.from({ length: 5_001 }, (_, index) => `<tr><td>Row ${index}</td></tr>`).join('')}</tbody>
      </table>
    `;

    const snapshot = buildPageSnapshot(document, NETSUITE_URL);

    expect(snapshot.tables[0].rows).toHaveLength(5_000);
    expect(snapshot.tables[0].truncated).toBe(true);
    expect(snapshot.capture.tableRowsCaptured).toBe(5_000);
    expect(snapshot.capture.truncated).toBe(true);
  });

  it('marks copy immediately busy and suppresses overlapping actions', async () => {
    document.body.innerHTML = '<span id="memo_fs_lbl">Memo</span><span id="memo_fs">Ready</span>';
    let resolveCopy!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { resolveCopy = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderPageSnapshotExporterPanel(container, { url: NETSUITE_URL });
    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy JSON')!;
    const copyMarkdown = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy Markdown')!;

    copyJson.click();
    expect(copyJson.textContent).toBe('Copying...');
    expect(copyJson.getAttribute('aria-busy')).toBe('true');
    expect(copyMarkdown.disabled).toBe(true);
    copyMarkdown.click();
    expect(writeText).toHaveBeenCalledTimes(1);

    resolveCopy();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy JSON'));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('JSON copied');
  });

  it('refreshes with immediate feedback and cancels pending work on disposal', async () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<span id="memo_fs_lbl">Memo</span><span id="memo_fs">Before</span>';
    const container = document.createElement('section');
    document.body.append(container);
    const scope = new LifecycleScope();
    renderPageSnapshotExporterPanel(container, { url: NETSUITE_URL, scope });
    const refresh = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Refresh snapshot')!;

    refresh.click();
    refresh.click();
    expect(refresh.textContent).toBe('Refreshing...');
    expect(refresh.getAttribute('aria-busy')).toBe('true');
    document.querySelector('#memo_fs')!.textContent = 'After';
    await scope.dispose();
    container.remove();
    await vi.runAllTimersAsync();
    expect(container.textContent).toContain('Before');
  });

  it('rejects copy after navigation and reports clipboard failures', async () => {
    document.body.innerHTML = '<span id="memo_fs_lbl">Memo</span><span id="memo_fs">Ready</span>';
    const writeText = vi.fn().mockRejectedValue(new Error('Clipboard denied.'));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const container = document.createElement('section');
    document.body.append(container);
    renderPageSnapshotExporterPanel(container, { url: NETSUITE_URL });
    const copyJson = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Copy JSON')!;

    copyJson.click();
    await vi.waitFor(() => expect(copyJson.textContent).toBe('Copy JSON'));
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Clipboard denied.');

    window.history.replaceState({}, '', `${NETSUITE_URL}&whence=changed`);
    copyJson.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('target changed');
  });

  it('stays default-off and export-scoped', () => {
    expect(pageSnapshotExporterManifest.defaultEnabled).toBe(false);
    expect(pageSnapshotExporterManifest.riskLevel).toBe('export');
    expect(pageSnapshotExporterManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(pageSnapshotExporterManifest.uiSupport?.next).toBe('supported');
  });
});
