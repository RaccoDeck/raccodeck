// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SUBLIST_CANDIDATE_LIMIT,
  SUBLIST_XML_MACHINE_LIMIT,
  SUBLIST_XML_RESPONSE_LIMIT,
  SUBLIST_XML_ROW_LIMIT,
  attachSublistGrids,
  attachSublistLineNumbers,
  buildRecordXmlUrl,
  buildSublistGridModel,
  buildSublistWorkbenchReport,
  cleanupSublistGrids,
  cleanupSublistLineNumbers,
  collectAdvancedSublistCandidates,
  evaluateSublistGridPage,
  fetchRecordXml,
  getFilteredSortedRows,
  paginateGridRows,
  parseSublistLinesFromRecordXml,
  serializeSublistGridRowsToCsv,
  serializeSublistGridRowsToJson,
  isSupportedSublistWorkbenchPage,
  renderSublistWorkbenchPanel,
} from '../src/modules/sublist-workbench/module.entry';
import sublistWorkbenchEntry from '../src/modules/sublist-workbench/module.entry';
import { sublistWorkbenchManifest } from '../src/modules/sublist-workbench/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
const EDIT_URL = `${RECORD_URL}&e=T`;
const NEXT_RECORD_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
const XML = `
  <nsResponse>
    <record recordType="salesorder" id="6606">
      <machine name="item" fields="item,quantity,description,empty,sys_id,itemurl,memo_display">
        <line>
          <item>Widget</item>
          <quantity>2</quantity>
          <description>Blue, large</description>
          <empty></empty>
          <sys_id>abc</sys_id>
          <itemurl>/app/common/item/item.nl?id=1</itemurl>
          <memo_display>Widget display</memo_display>
        </line>
        <line>
          <item>Service</item>
          <quantity>10</quantity>
          <description>null</description>
          <empty></empty>
        </line>
      </machine>
    </record>
  </nsResponse>
`;

function setRecordSublistHtml(): void {
  document.body.innerHTML = `
    <span id="item_txt">Items</span>
    <table id="item_splits" class="uir-machine-table">
      <thead>
        <tr class="uir-machine-headerrow">
          <td id="item_col">Item</td>
          <td id="quantity_col">Qty</td>
          <td id="empty_col">Empty</td>
        </tr>
      </thead>
      <tbody>
        <tr><td>Widget</td><td>2</td><td></td></tr>
        <tr><td>Service</td><td>10</td><td></td></tr>
      </tbody>
    </table>
    <table id="expense_splits" class="uir-machine-table uir-edit-machine-table">
      <thead>
        <tr class="uir-machine-headerrow"><td>Account</td><td>Amount</td></tr>
      </thead>
      <tbody><tr><td>6210</td><td>42.00</td></tr></tbody>
    </table>
  `;
}

describe('SuitePreferences 1.9 advanced sublist grid parity', () => {
  afterEach(() => {
    sublistWorkbenchEntry.onDisable?.({ url: RECORD_URL });
    cleanupSublistGrids(document);
    cleanupSublistLineNumbers(document);
    document.documentElement.innerHTML = '';
    document.title = '';
    vi.unstubAllGlobals();
  });

  it('allows only NetSuite record view pages with numeric IDs', () => {
    const nextRecordUrl = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
    expect(evaluateSublistGridPage(RECORD_URL)).toMatchObject({ allowed: true, recordId: '6606' });
    expect(buildRecordXmlUrl(RECORD_URL)).toBe(`${RECORD_URL}&xml=t`);
    expect(evaluateSublistGridPage(nextRecordUrl)).toMatchObject({ allowed: true, recordId: '6606' });
    expect(buildRecordXmlUrl(nextRecordUrl)).toBeUndefined();
    expect(evaluateSublistGridPage(EDIT_URL)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('edit mode'),
    });
    expect(evaluateSublistGridPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl')).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('numeric internal ID'),
    });
    expect(evaluateSublistGridPage('https://example.com/app/accounting/transactions/salesord.nl?id=1')).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('HTTPS NetSuite app page'),
    });
    expect(evaluateSublistGridPage(RECORD_URL.replace('https:', 'http:')).allowed).toBe(false);
    expect(evaluateSublistGridPage('https://user:pass@td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1').allowed).toBe(false);
    expect(evaluateSublistGridPage('https://td3050000.app.netsuite.com/app/common/search/search.nl?id=1').allowed).toBe(false);
    expect(evaluateSublistGridPage(`${RECORD_URL}&e=true`).allowed).toBe(false);
    expect(buildRecordXmlUrl(`${RECORD_URL}&whence=private&sc=9&token=secret`)).toBe(
      `${RECORD_URL}&xml=t`,
    );
    expect(buildRecordXmlUrl(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2&email=private@example.com',
    )).toBe(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?id=2&rectype=205&xml=t',
    );
  });

  it('rejects login, Notice, permission, and session-error documents', () => {
    setRecordSublistHtml();
    expect(isSupportedSublistWorkbenchPage(document, RECORD_URL)).toBe(true);
    document.title = 'Notice';
    expect(isSupportedSublistWorkbenchPage(document, RECORD_URL)).toBe(false);
    document.title = 'Sales Order';
    document.body.innerHTML = '<input type="password">';
    expect(isSupportedSublistWorkbenchPage(document, RECORD_URL)).toBe(false);
    document.body.innerHTML = '<p>Permission Violation: You do not have permission.</p>';
    expect(isSupportedSublistWorkbenchPage(document, RECORD_URL)).toBe(false);
  });

  it('detects only view-mode line sublist tables and extracts machine IDs', () => {
    setRecordSublistHtml();

    const candidates = collectAdvancedSublistCandidates(document);

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      id: 'item',
      label: 'Items',
      rowCount: 2,
    });
    expect(candidates[0].columns.map((column) => [column.id, column.label])).toEqual([
      ['item', 'Item'],
      ['quantity', 'Qty'],
      ['empty', 'Empty'],
    ]);
  });

  it('adds display-only line numbers to native view-mode sublists and cleans them up', () => {
    setRecordSublistHtml();

    const attachments = attachSublistLineNumbers(document);

    expect(attachments).toEqual([{ id: 'item', label: 'Items', rowCount: 2 }]);
    expect(document.querySelectorAll('[data-nsp-sublist-line-number-cell="1"]')).toHaveLength(3);
    expect(document.querySelector('#item_splits tr.uir-machine-headerrow')?.firstElementChild?.textContent).toBe('Line');
    expect(document.querySelector('#item_splits tbody tr')?.firstElementChild?.textContent).toBe('1');
    expect(document.querySelector('#expense_splits [data-nsp-sublist-line-number-cell="1"]')).toBeNull();
    expect(document.querySelector('[data-nsp-native-bridge="sublist-workbench-lines"]')).not.toBeNull();
    expect(document.querySelector('#item_splits [data-nsp-sublist-workbench-lines]')).not.toBeNull();

    expect(cleanupSublistLineNumbers(document)).toBe(1);
    expect(document.querySelector('[data-nsp-sublist-line-number-cell="1"]')).toBeNull();
    expect(document.querySelector('#item_splits')?.hasAttribute('data-nsp-sublist-line-numbered')).toBe(false);
    expect(document.querySelector('[data-nsp-native-bridge="sublist-workbench-lines"]')).toBeNull();
    expect(document.querySelector('[data-nsp-sublist-workbench-lines]')).toBeNull();
  });

  it('routes Next report, fallback, line-number, and cleanup operations through embedded Classic content', async () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span id="item_txt">Items</span>
      <table id="item_splits" class="uir-machine-table">
        <tr class="uir-machine-headerrow"><td>Item</td><td>Qty</td></tr>
        <tr class="uir-machine-row"><td>Widget</td><td>2</td></tr>
      </table>
      <table id="expense_splits" class="uir-machine-table" hidden>
        <tr class="uir-machine-headerrow"><td>Account</td><td>Amount</td></tr>
        <tr class="uir-machine-row"><td>6210</td><td>42.00</td></tr>
      </table>
    `;
    const fetcher = vi.fn();

    const report = buildSublistWorkbenchReport(document, NEXT_RECORD_URL);
    expect(report).toMatchObject({ capturedSublists: 1, totalRows: 1, totalSublists: 1 });
    expect(report.sublists[0]).toMatchObject({
      id: 'item',
      rowCount: 1,
      columnCount: 2,
      previewRows: [{ line: 1, values: ['Widget', '2'] }],
    });

    expect(attachSublistLineNumbers(document)).toEqual([{ id: 'item', label: 'Items', rowCount: 1 }]);
    expect(document.querySelector('[data-nsp-sublist-line-number-cell="1"]')).toBeNull();
    expect(contentDocument.querySelectorAll('[data-nsp-sublist-line-number-cell="1"]')).toHaveLength(2);

    await expect(attachSublistGrids({ fetcher, root: document, url: NEXT_RECORD_URL })).resolves.toEqual({
      mounted: 0,
      reason: 'Record XML is unavailable on this NetSuite UI; native sublists remain unchanged.',
    });
    expect(fetcher).not.toHaveBeenCalled();
    expect(contentDocument.querySelector('[data-nsp-sublist-grid-host="1"]')).toBeNull();

    expect(cleanupSublistLineNumbers(document)).toBe(1);
    expect(contentDocument.querySelector('[data-nsp-sublist-line-number-cell="1"]')).toBeNull();
  });

  it('reports the real Next wrapper shape without counting the cell-styled header as data', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span id="item_txt">Items</span>
      <div id="item_tab">
        <table><tbody>
          <tr id="item_headerrow">
            <td class="listheadertdleft">Item</td>
            <td class="listheadertd">Quantity</td>
          </tr>
          <tr id="itemrow1"><td>Widget</td><td>5</td></tr>
        </tbody></table>
      </div>
    `;

    const report = buildSublistWorkbenchReport(document, NEXT_RECORD_URL);

    expect(report).toMatchObject({ capturedSublists: 1, totalRows: 1, totalSublists: 1 });
    expect(report.sublists[0]).toMatchObject({
      id: 'item',
      rowCount: 1,
      columnCount: 2,
      previewRows: [{ line: 1, values: ['Widget', '5'] }],
    });
  });

  it('does not duplicate an existing native line-number column', () => {
    document.body.innerHTML = `
      <span id="item_txt">Items</span>
      <table id="item_splits" class="uir-machine-table">
        <thead>
          <tr class="uir-machine-headerrow">
            <td>Line</td>
            <td id="item_col">Item</td>
          </tr>
        </thead>
        <tbody><tr><td>1</td><td>Widget</td></tr></tbody>
      </table>
    `;

    expect(attachSublistLineNumbers(document)).toEqual([]);
    expect(document.querySelectorAll('[data-nsp-sublist-line-number-cell="1"]')).toHaveLength(0);
  });

  it('parses record XML sublist lines and normalizes null values', () => {
    expect(parseSublistLinesFromRecordXml(XML, 'item')).toEqual([
      expect.objectContaining({ description: 'Blue, large', item: 'Widget', quantity: '2' }),
      expect.objectContaining({ description: '', item: 'Service', quantity: '10' }),
    ]);
    expect(parseSublistLinesFromRecordXml(XML, 'expense')).toEqual([]);
  });

  it('builds DOM-header grids and optionally adds XML-only columns while filtering auxiliary fields', () => {
    setRecordSublistHtml();

    const defaultModel = buildSublistGridModel(document, RECORD_URL, XML);
    const expandedModel = buildSublistGridModel(document, RECORD_URL, XML, { showXmlOnlyColumns: true });

    expect(defaultModel.grids).toHaveLength(1);
    expect(defaultModel.grids[0].columns.map((column) => column.id)).toEqual(['item', 'quantity', 'empty']);
    expect(defaultModel.grids[0].emptyColumnIds).toContain('empty');
    expect(defaultModel.grids[0].rows[1].valuesByColumn.quantity).toBe('10');

    expect(expandedModel.grids[0].columns.map((column) => column.id)).toEqual([
      'item',
      'quantity',
      'empty',
      'description',
    ]);
    expect(expandedModel.grids[0].columns.map((column) => column.id)).not.toContain('sys_id');
    expect(expandedModel.grids[0].columns.map((column) => column.id)).not.toContain('itemurl');
    expect(expandedModel.grids[0].columns.map((column) => column.id)).not.toContain('memo_display');
  });

  it('excludes sensitive columns and sanitizes URL-bearing XML values', () => {
    document.body.innerHTML = `
      <span id="item_txt">Items</span>
      <table id="item_splits" class="uir-machine-table">
        <tr class="uir-machine-headerrow"><td>Item</td><td>Password</td><td>Description</td></tr>
        <tr><td>Widget</td><td>secret</td><td>See link</td></tr>
      </table>
    `;
    const xml = `
      <nsResponse><record id="6606"><machine name="item" fields="item,password,description">
        <line><item>Widget</item><password>secret</password><description>https://td3050000.app.netsuite.com/app/common/item/item.nl?id=1&amp;token=secret</description></line>
      </machine></record></nsResponse>
    `;
    const model = buildSublistGridModel(document, RECORD_URL, xml, { showXmlOnlyColumns: true });

    expect(model.grids[0].columns.map((column) => column.id)).not.toContain('password');
    expect(JSON.stringify(model.grids[0].rows)).not.toContain('secret');
    expect(model.grids[0].rows[0].valuesByColumn.description).toBe(
      'https://td3050000.app.netsuite.com/app/common/item/item.nl?id=1',
    );
  });

  it('filters, sorts, paginates, and serializes filtered grid rows', () => {
    setRecordSublistHtml();
    const grid = buildSublistGridModel(document, RECORD_URL, XML, { showXmlOnlyColumns: true }).grids[0];

    const filtered = getFilteredSortedRows(grid, 'service');
    const sorted = getFilteredSortedRows(grid, '', { columnId: 'quantity', direction: 'desc' });
    const pageTwo = paginateGridRows(sorted, 2, 1);

    expect(filtered.map((row) => row.valuesByColumn.item)).toEqual(['Service']);
    expect(sorted.map((row) => row.valuesByColumn.item)).toEqual(['Service', 'Widget']);
    expect(pageTwo.map((row) => row.valuesByColumn.item)).toEqual(['Widget']);
    expect(serializeSublistGridRowsToCsv(grid, filtered)).toContain('2,Service,10');
    expect(JSON.parse(serializeSublistGridRowsToJson(grid, filtered)).rows).toEqual([
      expect.objectContaining({ line: 2, values: expect.objectContaining({ item: 'Service' }) }),
    ]);

    grid.rows[0].valuesByColumn.item = '=HYPERLINK("https://outside.example")';
    expect(serializeSublistGridRowsToCsv(grid)).toContain("'=HYPERLINK");
  });

  it('mounts read-only inline grids and restores native sublists on cleanup', async () => {
    setRecordSublistHtml();
    attachSublistLineNumbers(document);
    const fetcher = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => XML,
    })) as unknown as typeof fetch;

    const result = await attachSublistGrids({ fetcher, root: document, url: RECORD_URL });

    expect(fetcher).toHaveBeenCalledWith(
      `${RECORD_URL}&xml=t`,
      expect.objectContaining({
        credentials: 'include',
        redirect: 'error',
        signal: expect.any(AbortSignal),
      }),
    );
    expect(result.mounted).toBe(1);
    const gridHost = document.querySelector<HTMLElement>('[data-nsp-sublist-grid-host="1"]');
    expect(gridHost?.shadowRoot?.textContent).toContain('Items (item)');
    expect(document.querySelector('[data-nsp-sublist-line-number-cell="1"]')).toBeNull();
    expect(document.querySelector<HTMLTableElement>('#item_splits')?.hasAttribute('data-nsp-sublist-workbench-grid')).toBe(true);
    expect(gridHost?.shadowRoot?.querySelector('[data-nsp-sublist-workbench-grid-style]')).toBeTruthy();

    expect(cleanupSublistGrids(document)).toBe(1);
    expect(document.querySelector('[data-nsp-sublist-grid-host="1"]')).toBeNull();
    expect(document.querySelector<HTMLTableElement>('#item_splits')?.style.display).toBe('');
    expect(document.querySelector('[data-nsp-native-bridge="sublist-workbench-grid"]')).toBeNull();
  });

  it('does not fetch or mount grids on edit pages', async () => {
    setRecordSublistHtml();
    const fetcher = vi.fn() as unknown as typeof fetch;

    const result = await attachSublistGrids({ fetcher, root: document, url: EDIT_URL });

    expect(result).toMatchObject({ mounted: 0, reason: expect.stringContaining('edit mode') });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('does not fetch without a visible view-mode sublist target', async () => {
    document.body.innerHTML = '<p>No sublists</p>';
    const fetcher = vi.fn() as unknown as typeof fetch;

    expect(await attachSublistGrids({ fetcher, root: document, url: RECORD_URL })).toMatchObject({
      mounted: 0,
      reason: expect.stringContaining('No view-mode line sublists'),
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects oversized, wrong-content, and wrong-record XML responses', async () => {
    const oversized = vi.fn(async () => ({
      headers: { get: (name: string) => name === 'content-length' ? String(SUBLIST_XML_RESPONSE_LIMIT + 1) : null },
      ok: true,
      status: 200,
      text: async () => XML,
      url: `${RECORD_URL}&xml=t`,
    })) as unknown as typeof fetch;
    await expect(fetchRecordXml(RECORD_URL, oversized)).rejects.toThrow('exceeds');

    const wrongContent = vi.fn(async () => ({
      headers: { get: (name: string) => name === 'content-type' ? 'application/json' : null },
      ok: true,
      status: 200,
      text: async () => '{}',
      url: `${RECORD_URL}&xml=t`,
    })) as unknown as typeof fetch;
    await expect(fetchRecordXml(RECORD_URL, wrongContent)).rejects.toThrow('content type');

    const wrongRecord = vi.fn(async () => ({
      headers: { get: () => 'application/xml' },
      ok: true,
      status: 200,
      text: async () => XML.replace('id="6606"', 'id="9999"'),
      url: `${RECORD_URL}&xml=t`,
    })) as unknown as typeof fetch;
    await expect(fetchRecordXml(RECORD_URL, wrongRecord)).rejects.toThrow('current record target');

    const redirected = vi.fn(async () => ({
      headers: { get: () => 'application/xml' },
      ok: true,
      status: 200,
      text: async () => XML,
      url: 'https://outside.example/record.xml',
    })) as unknown as typeof fetch;
    await expect(fetchRecordXml(RECORD_URL, redirected)).rejects.toThrow('crossed');

    const differentRecordUrl = vi.fn(async () => ({
      headers: { get: () => 'application/xml' },
      ok: true,
      status: 200,
      text: async () => XML,
      url: `${RECORD_URL.replace('6606', '6607')}&xml=t`,
    })) as unknown as typeof fetch;
    await expect(fetchRecordXml(RECORD_URL, differentRecordUrl)).rejects.toThrow('crossed');
  });

  it('preserves an existing grid when refresh fetch fails or the record changes', async () => {
    setRecordSublistHtml();
    const success = vi.fn(async () => ({ ok: true, status: 200, text: async () => XML })) as unknown as typeof fetch;
    expect((await attachSublistGrids({ fetcher: success, root: document, url: RECORD_URL })).mounted).toBe(1);

    const failure = vi.fn(async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    await expect(attachSublistGrids({ fetcher: failure, root: document, url: RECORD_URL })).rejects.toThrow('offline');
    expect(document.querySelectorAll('[data-nsp-sublist-grid-host="1"]')).toHaveLength(1);
    expect(document.querySelector<HTMLTableElement>('#item_splits')?.hasAttribute('data-nsp-sublist-workbench-grid')).toBe(true);

    const changed = await attachSublistGrids({
      fetcher: success,
      getCurrentUrl: () => RECORD_URL.replace('6606', '6607'),
      root: document,
      url: RECORD_URL,
    });
    expect(changed).toMatchObject({ mounted: 0, reason: expect.stringContaining('record changed') });
    expect(document.querySelectorAll('[data-nsp-sublist-grid-host="1"]')).toHaveLength(1);
  });

  it('bounds candidate, machine, and XML-row capture with completeness metadata', () => {
    document.body.innerHTML = Array.from(
      { length: SUBLIST_CANDIDATE_LIMIT + 2 },
      (_, index) => `<table id="list${index}_splits" class="uir-machine-table"><tr class="uir-machine-headerrow"><td>Item</td><td>Qty</td></tr><tr><td>A</td><td>1</td></tr></table>`,
    ).join('');
    const machines = Array.from(
      { length: SUBLIST_XML_MACHINE_LIMIT + 1 },
      (_, index) => `<machine name="list${index}" fields="item,quantity"><line><item>A</item><quantity>1</quantity></line></machine>`,
    ).join('');
    const model = buildSublistGridModel(
      document,
      RECORD_URL,
      `<nsResponse><record id="6606">${machines}</record></nsResponse>`,
    );
    expect(model.candidates).toHaveLength(SUBLIST_CANDIDATE_LIMIT);
    expect(model.completeness).toMatchObject({
      candidateElementsTotal: SUBLIST_CANDIDATE_LIMIT + 2,
      candidatesCaptured: SUBLIST_CANDIDATE_LIMIT,
      candidatesTotal: SUBLIST_CANDIDATE_LIMIT + 2,
      truncated: true,
      xmlSublistsCaptured: SUBLIST_XML_MACHINE_LIMIT,
      xmlSublistsTotal: SUBLIST_XML_MACHINE_LIMIT + 1,
    });

    const lines = Array.from(
      { length: SUBLIST_XML_ROW_LIMIT + 1 },
      () => '<line><item>A</item><quantity>1</quantity></line>',
    ).join('');
    setRecordSublistHtml();
    const rowModel = buildSublistGridModel(
      document,
      RECORD_URL,
      `<nsResponse><record id="6606"><machine name="item" fields="item,quantity">${lines}</machine></record></nsResponse>`,
    );
    expect(rowModel.grids[0].rows).toHaveLength(SUBLIST_XML_ROW_LIMIT);
    expect(rowModel.completeness).toMatchObject({
      truncated: true,
      xmlRowsCaptured: SUBLIST_XML_ROW_LIMIT,
      xmlRowsTotal: SUBLIST_XML_ROW_LIMIT + 1,
    });
  });

  it('keeps XML grids explicit while activation may add only local line numbers', async () => {
    setRecordSublistHtml();
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);

    await sublistWorkbenchEntry.onEnable?.({
      settings: { showNativeLineNumbers: true },
      url: RECORD_URL,
    });

    expect(fetcher).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[data-nsp-sublist-line-number-cell="1"]')).toHaveLength(3);
    expect(document.querySelector('[data-nsp-sublist-grid-host="1"]')).toBeNull();
    expect(sublistWorkbenchManifest.version).toBe('0.3.0');
  });

  it('acknowledges an XML render immediately and prevents duplicate requests', async () => {
    setRecordSublistHtml();
    const fetcher = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', fetcher);
    const panel = document.createElement('div');
    document.body.append(panel);
    renderSublistWorkbenchPanel(panel, { url: RECORD_URL });
    const renderButton = Array.from(panel.querySelectorAll('button'))
      .find((button) => button.textContent === 'Render inline grids')!;

    renderButton.click();
    renderButton.click();

    expect(renderButton.disabled).toBe(true);
    expect(renderButton.getAttribute('aria-busy')).toBe('true');
    expect(renderButton.textContent).toBe('Loading...');
    expect(panel.textContent).toContain('Loading record XML');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
