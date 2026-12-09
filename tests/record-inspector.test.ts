// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readRecordObjectSnapshotMock = vi.hoisted(() => vi.fn());

vi.mock('../src/core/page-bridge/page-bridge', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/core/page-bridge/page-bridge')>();
  return {
    ...actual,
    readRecordObjectSnapshot: readRecordObjectSnapshotMock,
  };
});

import type { FeaturePanelHelpers } from '../src/core/feature-contract';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { BridgeResult, RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import { recordInspectorManifest } from '../src/modules/record-inspector/module.manifest';
import recordInspectorEntry, {
  buildInspectorSublistViews,
  buildRecordInspection,
  buildRecordInspectorFilename,
  buildRecordInspectorHighRiskAuditInput,
  buildRecordInspectorSuiteQlQueries,
  buildRecordSchemaFilename,
  buildRecordSchemaPayload,
  inferFieldValueType,
  makeSchemaExportPayload,
  renderRecordInspectorPanel,
  runAuditedRecordInspectorWrite,
  serializeInspectorSublistToCsv,
  type InspectorExportPayload,
} from '../src/modules/record-inspector/module.entry';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

it('neutralizes formula prefixes in copied sublist headers and values', () => {
  const csv = serializeInspectorSublistToCsv({
    id:'item', label:'Items', rowCount:1, columnCount:1,
    columns:[{id:'=heading',label:'=heading',index:0}],
    rows:[{line:0,values:{'=heading':{value:'=1+1',text:'=1+1'}}}],
    warnings:[], truncated:false, uiMode:'classic',
  });
  expect(csv).toContain("'=heading");
  expect(csv).toContain("'=1+1");
});

it('omits native cell values from values-omitted Inspector schema labels', () => {
  loadFixture('semantic-field-identity.html');
  const inspection = buildRecordInspection('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1', document);
  const schema = buildRecordSchemaPayload(inspection, { ok: false, error: 'Synthetic API unavailable' });
  expect(schema.valuesOmitted).toBe(true);
  expect(JSON.stringify(schema.fields)).not.toMatch(/GROSS_A|TAX_A|GROSS_B/);
  expect(schema.fields.map(({ id }) => id)).toEqual(['grossamt']);
});

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((next) => {
    resolve = next;
  });
  return { promise, resolve };
}

function makeSnapshot(options: { truncated?: boolean } = {}): BridgeResult<RecordObjectSnapshot> {
  return {
    ok: true,
    data: {
      id: '1',
      type: 'salesorder',
      fields: [
        { id: 'entity', text: 'Acme Redwood', value: '123' },
      ],
      sublists: [
        {
          id: 'item',
          lineCount: 2,
          lineLimit: 100,
          fieldLimit: 40,
          fields: ['item', 'quantity'],
          source: 'xml+suiteScript1',
          rows: [
            {
              line: 0,
              values: {
                item: { text: 'Consulting', value: '456' },
                quantity: { text: '', value: '2' },
              },
            },
            {
              line: 1,
              values: {
                item: { text: 'Support', value: '789' },
                quantity: { text: '', value: '1' },
              },
            },
          ],
          truncated: Boolean(options.truncated),
          warnings: options.truncated ? ['Could not read getSublistText for item.quantity[1]: unavailable'] : [],
        },
        {
          id: 'expense',
          lineCount: 1,
          lineLimit: 100,
          fieldLimit: 40,
          fields: ['account', 'amount', 'memo'],
          source: 'xml',
          rows: [
            {
              line: 0,
              values: {
                account: { text: 'Travel', value: '6210' },
                amount: { text: '', value: '42.00' },
                memo: { text: '', value: 'Office visit' },
              },
            },
          ],
          truncated: false,
          warnings: [],
        },
      ],
      metadata: {
        source: 'xml',
        suiteScript1Enriched: true,
        usedEditMode: false,
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1&xml=T',
      },
      warnings: [],
    },
  };
}

describe('record inspector XML-first sublists', () => {
  beforeEach(() => {
    loadFixture('netsuite-redwood-record.html');
    readRecordObjectSnapshotMock.mockReset();
    readRecordObjectSnapshotMock.mockResolvedValue(makeSnapshot());
  });

  it('retains established support and declares values-omitted metadata without privacy certification', () => {
    expect(recordInspectorManifest.uiSupport).toEqual({ classic: 'supported', redwood: 'supported', next: 'limited' });
    expect(recordInspectorManifest.requiredUiCapabilities).toEqual([
      'content-document', 'record-fields-read', 'record-sublists-read',
    ]);
    expect(recordInspectorManifest).toMatchObject({ experimental: false, defaultEnabled: false, riskLevel: 'write' });
    expect(recordInspectorManifest.keywords).toContain('values-omitted');
    expect(recordInspectorManifest.keywords).not.toContain('sanitized');
    expect(recordInspectorManifest.keywords).not.toContain('pii-safe');
  });

  it('merges DOM sublist metadata with currentRecord rows', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const views = buildInspectorSublistViews(inspection, makeSnapshot());

    expect(views.map((sublist) => [sublist.id, sublist.label, sublist.rowCount, sublist.columnCount])).toEqual([
      ['expense', 'expense', 1, 3],
      ['item', 'Items', 2, 2],
    ]);
    expect(views.find((sublist) => sublist.id === 'item')?.columns.map((column) => [column.id, column.label])).toEqual([
      ['item', 'Item'],
      ['quantity', 'Quantity'],
    ]);
    expect(views.find((sublist) => sublist.id === 'item')?.source).toBe('xml+suiteScript1');
  });

  it('renders bounded visible Classic sublist cells when the Next record API is unavailable', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.innerHTML = `
      <table id="item_splits"><tbody>
        <tr class="uir-machine-headerrow">
          <td class="listheadertdleft listheadertextb">Item</td>
          <td class="listheadertd listheadertextbrt">Quantity</td>
        </tr>
        <tr class="uir-machine-row uir-machine-row-odd">
          <td><a href="/app/common/item/item.nl?id=365">NINV_Cat6 ethernet cable - 50 ft.</a></td>
          <td>5</td>
        </tr>
      </tbody></table>
    `;
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/next/sales-order/6606',
      document,
    );
    const unavailableSnapshot = { ok: false, error: 'Record XML is unavailable from the Next host frame.' } as const;
    const views = buildInspectorSublistViews(inspection, unavailableSnapshot);
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, unavailableSnapshot, {
      selectedSublistId: 'item',
      view: 'sublists',
    });

    expect(views[0]).toMatchObject({
      columnCount: 2,
      rowCount: 1,
      source: 'visible-dom',
    });
    expect(views[0].rows[0].values).toEqual({
      item_1: { text: 'NINV_Cat6 ethernet cable - 50 ft.', value: 'NINV_Cat6 ethernet cable - 50 ft.' },
      quantity_2: { text: '5', value: '5' },
    });
    expect(container.textContent).toContain('1 lines | 2 columns | showing up to 100 lines and 40 columns | visible-dom');
    expect(container.textContent).toContain('NINV_Cat6 ethernet cable - 50 ft.');
    expect(container.textContent).toContain('5');
  });

  it('builds stable contextual full JSON download filenames', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(buildRecordInspectorFilename(inspection, makeSnapshot())).toMatch(
      /^netsuite-record-inspector-record-salesorder-record-1-\d+-fields-\d+-sublists\.json$/,
    );
  });

  it('renders sublist navigation and transaction lines when the sublists view is selected', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      selectedSublistId: 'item',
      view: 'sublists',
    });

    expect(container.textContent).toContain('Fields');
    expect(container.textContent).toContain('Sublists');
    expect(container.textContent).toContain('Items (item)');
    expect(container.textContent).toContain('Consulting (456)');
    expect(container.textContent).toContain('Support (789)');
  });

  it('routes Record Editor and SuiteQL links through the panel helper with typed input', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');
    const openFeature = vi.fn(async () => undefined);
    const helpers: FeaturePanelHelpers = {
      close: vi.fn(),
      openFeature,
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {}, helpers);
    const sourceFilter = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Filter fields by native or custom source"]',
    )!;
    sourceFilter.value = 'custom';
    sourceFilter.dispatchEvent(new Event('change', { bubbles: true }));

    container.querySelector<HTMLButtonElement>('[data-testid="record-inspector-open-power-editor"]')!.click();
    expect(openFeature).toHaveBeenLastCalledWith('record-editor-power-mode');

    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.includes('SuiteQL (Related Tables)'))!
      .click();
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent?.includes('Query Record Detail'))!
      .click();

    expect(openFeature).toHaveBeenLastCalledWith('suiteql-scratchpad-readonly', {
      panelInput: {
        query: 'SELECT * FROM salesorder WHERE id = 1',
      },
    });
  });

  it('builds SuiteQL only from a valid NetSuite table identifier and positive numeric internal ID', () => {
    expect(buildRecordInspectorSuiteQlQueries('salesorder', '42')).toEqual([
      { label: 'Query Record Detail', query: 'SELECT * FROM salesorder WHERE id = 42' },
      {
        label: 'Query System Notes',
        query: "SELECT * FROM systemnote WHERE record = 42 AND recordtypeid = 'salesorder' ORDER BY date DESC",
      },
      {
        label: 'Query Transaction Lines',
        query: 'SELECT * FROM transactionline WHERE transaction = 42 ORDER BY linesequencenumber ASC',
      },
    ]);
  });

  it('builds a complete V2 inline-edit audit without storing field values in clear text', () => {
    const pageUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
    const input = buildRecordInspectorHighRiskAuditInput({
      afterValue: 'new-sensitive-value',
      beforeValue: 'old-sensitive-value',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '1',
      recordType: 'salesorder',
      url: pageUrl,
    }, 'success', pageUrl, new Date().toISOString(), 'write:test-key');

    expect(input).toMatchObject({
      actionId: 'inline-edit-field',
      featureId: 'record-inspector',
      legacyWriteAuditKey: 'write:test-key',
      operation: 'bodyField',
      pageUrl,
      status: 'success',
      target: 'salesorder:1:memo',
      targetUrl: pageUrl,
    });
    expect(input.safeguards.backup).toEqual({ hash: 'not-applicable', state: 'not-created' });
    expect(input.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(input)).not.toContain('sensitive-value');
  });

  it('does not run an inline update when its durable intent cannot be stored', async () => {
    const runOperation = vi.fn();
    const pageUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
    const result = await runAuditedRecordInspectorWrite({
      afterValue: 'new-sensitive-value',
      beforeValue: 'old-sensitive-value',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '1',
      recordType: 'salesorder',
      url: pageUrl,
    }, pageUrl, {
      beginHighRiskAction: vi.fn(async () => { throw new Error('storage unavailable'); }),
      runOperation,
    });

    expect(result).toEqual(expect.objectContaining({ ok: false }));
    expect(runOperation).not.toHaveBeenCalled();
  });

  it('returns the true inline result and keeps both audit ledgers secret-free when finalization fails', async () => {
    document.body.insertAdjacentHTML(
      'afterbegin',
      '<span data-role-name="Transaction Administrator">Transaction Administrator</span>',
    );
    const pageUrl = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
    const appendWriteAudit = vi.fn(async () => undefined);
    const beginHighRiskAction = vi.fn(async () => ({ id: 'intent-1', status: 'intent-recorded' } as any));
    const runOperation = vi.fn(async () => ({ ok: false as const, error: 'raw-sensitive-runner-error' }));
    const completeHighRiskAction = vi.fn(async () => { throw new Error('storage unavailable'); });
    const result = await runAuditedRecordInspectorWrite({
      afterValue: 'new-sensitive-value',
      beforeValue: 'old-sensitive-value',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '1',
      recordType: 'salesorder',
      url: pageUrl,
    }, pageUrl, {
      appendWriteAudit,
      beginHighRiskAction,
      completeHighRiskAction,
      runOperation: runOperation as any,
    });

    expect(result).toEqual({ ok: false, error: 'raw-sensitive-runner-error' });
    expect(beginHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({
      role: 'Transaction Administrator',
    }));
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'intent-1' }),
      expect.objectContaining({ status: 'error' }),
    );
    const legacyEntry = (appendWriteAudit.mock.calls as unknown[][])[0]?.[0] as any;
    expect(legacyEntry?.beforePreview).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(legacyEntry?.afterPreview).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(legacyEntry)).not.toContain('sensitive-value');
    expect(JSON.stringify(legacyEntry)).not.toContain('raw-sensitive-runner-error');
  });

  it.each([
    ['salesorder UNION SELECT * FROM employee', '1'],
    ['salesorder.transaction', '1'],
    ['salesorder', '1 OR 1=1'],
    ['salesorder', '0'],
    ['salesorder', '-1'],
  ])('rejects an unsafe SuiteQL record context %#', (recordType, recordId) => {
    expect(buildRecordInspectorSuiteQlQueries(recordType, recordId)).toBeUndefined();
  });

  it('renders a safe refusal without passing a query when record context is malicious', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const snapshot = makeSnapshot();
    if (!snapshot.ok) throw new Error('Expected a record snapshot fixture.');
    snapshot.data.type = 'salesorder UNION SELECT * FROM employee';
    snapshot.data.id = '1 OR 1=1';
    const container = document.createElement('div');
    const openFeature = vi.fn(async () => undefined);

    renderRecordInspectorPanel(container, inspection, snapshot, { view: 'N/query' }, {
      close: vi.fn(),
      openFeature,
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.textContent).toContain('No query was generated.');
    expect(container.textContent).not.toContain('Query Record Detail');
    expect(openFeature).not.toHaveBeenCalled();
  });

  it('omits DOM-only structural containers when the record snapshot is available', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    inspection.sublists.push({
      id: 'layout_shell',
      label: 'Layout shell',
      rowCount: 2,
      columnCount: 1,
      columns: [{ id: 'label', index: 0, label: 'Label' }],
      fieldLimit: 40,
      lineLimit: 100,
      rows: [],
      truncated: false,
      uiMode: inspection.context.uiMode,
      visible: true,
      warnings: [],
    });
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), { view: 'sublists' });

    expect(container.textContent).toContain('Items (item)');
    expect(container.textContent).not.toContain('Layout shell');
  });
  it('clears the selected-sublist filter when navigating to a different sublist', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      detailQuery: 'Consulting',
      selectedSublistId: 'item',
      view: 'sublists',
    });
    Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'expense (expense) - 1 rows')!
      .click();

    expect(container.querySelector<HTMLInputElement>('input[aria-label="Filter selected sublist rows or columns"]')?.value).toBe('');
    expect(container.textContent).toContain('Office visit');
    expect(container.textContent).toContain('42.00');
  });
  it('downloads full JSON with the contextual record inspector filename', async () => {
    const originalCreateObjectUrl = URL.createObjectURL;
    const originalRevokeObjectUrl = URL.revokeObjectURL;
    const blobs: Blob[] = [];
    const downloads: string[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        blobs.push(blob);
        return `blob:nsp-record-inspector-${blobs.length}`;
      }),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
      downloads.push(this.download);
    });

    try {
      const inspection = buildRecordInspection(
        'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
        document,
      );
      const container = document.createElement('div');

      renderRecordInspectorPanel(container, inspection, makeSnapshot());
      Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === 'Download full JSON')!
        .click();

      expect(downloads).toHaveLength(1);
      expect(downloads[0]).toMatch(
        /^netsuite-record-inspector-record-salesorder-record-1-\d+-fields-\d+-sublists\.json$/,
      );
      expect(blobs).toHaveLength(1);
      expect(blobs[0].type).toBe('application/json;charset=utf-8');
      expect(await blobs[0].text()).toContain('"recordObject"');
    } finally {
      clickSpy.mockRestore();
      if (originalCreateObjectUrl) {
        Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: originalCreateObjectUrl });
      } else {
        delete (URL as unknown as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
      }
      if (originalRevokeObjectUrl) {
        Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: originalRevokeObjectUrl });
      } else {
        delete (URL as unknown as { revokeObjectURL?: typeof URL.revokeObjectURL }).revokeObjectURL;
      }
    }
  });

  it('starts on fields and surfaces source and type filters', () => {
    document.getElementById('main_form')?.insertAdjacentHTML(
      'beforeend',
      '<span id="custbody_region_fs_lbl">Region</span><select id="custbody_region"><option value="west" selected>West</option></select>',
    );
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot());

    expect(container.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.textContent).toBe('Fields');
    expect(container.textContent).toContain('custbody_region');
    expect(container.textContent).toContain('custom');
    expect(container.textContent).toContain('select');
    expect(container.textContent).not.toContain('Consulting (456)');

    const sourceFilter = container.querySelector<HTMLSelectElement>('select[aria-label="Filter fields by native or custom source"]');
    const typeFilter = container.querySelector<HTMLSelectElement>('select[aria-label="Filter fields by type"]');

    expect(Array.from(sourceFilter?.options ?? []).map((option) => option.textContent)).toEqual(['All sources', 'Native', 'Custom']);
    expect(Array.from(typeFilter?.options ?? []).map((option) => option.value)).toEqual(expect.arrayContaining(['input', 'select', 'text']));
  });

  it('keeps the field filter focused and preserves its selection while updating results', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');
    document.body.appendChild(container);
    renderRecordInspectorPanel(container, inspection, makeSnapshot());

    const filter = container.querySelector<HTMLInputElement>('input[aria-label="Filter fields by id, label, value, source, or type"]')!;
    filter.focus();
    filter.value = 'entity';
    filter.setSelectionRange(2, 5);
    filter.dispatchEvent(new Event('input', { bubbles: true }));

    expect(document.activeElement).toBe(filter);
    expect(filter.selectionStart).toBe(2);
    expect(filter.selectionEnd).toBe(5);
    expect(container.textContent).toContain('entity');
    expect(container.textContent).not.toContain('trandate');
  });
  it('filters fields by native/custom source and inferred UI type', () => {
    document.getElementById('main_form')?.insertAdjacentHTML(
      'beforeend',
      '<span id="custbody_region_fs_lbl">Region</span><select id="custbody_region"><option value="west" selected>West</option></select>',
    );
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      fieldKind: 'select',
      fieldSource: 'custom',
      view: 'fields',
    });

    expect(container.textContent).toContain('custbody_region');
    expect(container.textContent).toContain('Region');
    expect(container.textContent).not.toContain('entity');
    expect(container.textContent).not.toContain('trandate');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      fieldKind: 'select',
      fieldSource: 'native',
      view: 'fields',
    });

    expect(container.textContent).toContain('No fields match the current filters.');
    expect(container.textContent).not.toContain('custbody_region');
  });

  it('hides empty DOM fields on request', () => {
    document.getElementById('main_form')?.insertAdjacentHTML(
      'beforeend',
      `
        <span id="custbody_empty_fs_lbl">Empty Field</span><input id="custbody_empty" name="custbody_empty" value="">
        <span id="custbody_filled_fs_lbl">Filled Field</span><input id="custbody_filled" name="custbody_filled" value="Ready">
      `,
    );
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      hideEmpty: true,
      view: 'fields',
    });

    expect(container.textContent).toContain('Filled Field');
    expect(container.textContent).toContain('custbody_filled');
    expect(container.textContent).not.toContain('Empty Field');
    expect(container.textContent).not.toContain('custbody_empty');
    const hideEmptyToggle = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Show empty fields');
    expect(hideEmptyToggle?.getAttribute('aria-pressed')).toBe('true');
  });

  it('marks DOM fields changed since the previous inspector snapshot', () => {
    document.getElementById('main_form')?.insertAdjacentHTML(
      'beforeend',
      '<span id="custbody_region_fs_lbl">Region</span><input id="custbody_region" name="custbody_region" value="East">',
    );
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const snapshot = makeSnapshot();
    if (!snapshot.ok) throw new Error('Expected fixture snapshot to be ok');
    const previousPayload: InspectorExportPayload = {
      url: inspection.url,
      context: inspection.context,
      dom: {
        fields: [
          {
            fieldKind: 'input',
            id: 'custbody_region',
            label: 'Region',
            source: 'custom',
            uiMode: inspection.context.uiMode,
            value: 'West',
          },
        ],
        sublists: [],
      },
      sublists: [],
      recordObject: snapshot.data,
    };
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      loadedAt: Date.now(),
      previousPayload,
      view: 'fields',
    });

    expect(container.textContent).toContain('1 DOM field value changes since the previous snapshot.');
    const changedRow = container.querySelector<HTMLTableRowElement>('tr[data-nsp-record-inspector-changed="true"]');
    expect(changedRow?.textContent).toContain('custbody_region');
    expect(changedRow?.textContent).toContain('Changed since refresh');
  });

  it('filters sublists and selected rows or columns', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {
      detailQuery: 'memo',
      selectedSublistId: 'expense',
      sublistQuery: 'expense',
      view: 'sublists',
    });

    expect(container.textContent).toContain('expense (expense)');
    expect(container.textContent).toContain('Memo (memo)');
    expect(container.textContent).toContain('Office visit');
    expect(container.textContent).not.toContain('Consulting');
  });

  it('abandons deferred initial and refresh continuations after lifecycle abort', async () => {
    const initialDeferred = createDeferred<BridgeResult<RecordObjectSnapshot>>();
    readRecordObjectSnapshotMock.mockReset();
    readRecordObjectSnapshotMock.mockReturnValueOnce(initialDeferred.promise);
    const initialScope = new LifecycleScope();
    const initialContainer = document.createElement('div');
    const initialSetStatus = vi.fn();
    const initialHelpers: FeaturePanelHelpers = {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: initialSetStatus,
    };

    const initialRender = Promise.resolve(recordInspectorEntry.renderPanel?.(
      initialContainer,
      {
        scope: initialScope,
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      },
      initialHelpers,
    ));
    expect(initialContainer.textContent).toBe(
      'Inspecting DOM fields and NetSuite record XML...',
    );
    expect(initialSetStatus).toHaveBeenCalledTimes(1);

    await initialScope.dispose();
    initialDeferred.resolve(makeSnapshot());
    await initialRender;

    expect(initialContainer.textContent).toBe(
      'Inspecting DOM fields and NetSuite record XML...',
    );
    expect(initialContainer.textContent).not.toContain('Record XML:');
    expect(initialSetStatus).toHaveBeenCalledTimes(1);

    const refreshDeferred = createDeferred<BridgeResult<RecordObjectSnapshot>>();
    readRecordObjectSnapshotMock.mockReset();
    readRecordObjectSnapshotMock.mockResolvedValueOnce(makeSnapshot());
    readRecordObjectSnapshotMock.mockReturnValueOnce(refreshDeferred.promise);
    const refreshScope = new LifecycleScope();
    const refreshContainer = document.createElement('div');
    const refreshSetStatus = vi.fn();
    const refreshHelpers: FeaturePanelHelpers = {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: refreshSetStatus,
    };

    await recordInspectorEntry.renderPanel?.(
      refreshContainer,
      {
        scope: refreshScope,
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      },
      refreshHelpers,
    );
    refreshSetStatus.mockClear();
    const sourceFilter = refreshContainer.querySelector<HTMLSelectElement>(
      'select[aria-label="Filter fields by native or custom source"]',
    )!;
    sourceFilter.value = 'custom';
    sourceFilter.dispatchEvent(new Event('change', { bubbles: true }));
    Array.from(refreshContainer.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === 'Refresh snapshot')!
      .click();

    expect(readRecordObjectSnapshotMock).toHaveBeenCalledTimes(2);
    expect(refreshContainer.textContent).toBe(
      'Refreshing DOM fields and NetSuite record XML...',
    );
    expect(refreshSetStatus).toHaveBeenCalledOnce();

    await refreshScope.dispose();
    refreshDeferred.resolve(makeSnapshot());
    await refreshDeferred.promise;
    await Promise.resolve();
    await Promise.resolve();

    expect(refreshContainer.textContent).toBe(
      'Refreshing DOM fields and NetSuite record XML...',
    );
    expect(refreshContainer.textContent).not.toContain('Record XML:');
    expect(refreshSetStatus).toHaveBeenCalledTimes(1);
  });
  it('copies selected sublist JSON and CSV and surfaces truncation warnings', () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');

    renderRecordInspectorPanel(container, inspection, makeSnapshot({ truncated: true }), {
      selectedSublistId: 'item',
      view: 'sublists',
    });

    expect(container.textContent).toContain('Preview truncated.');
    expect(container.textContent).toContain('Could not read getSublistText');

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button'));
    buttons.find((button) => button.textContent === 'Copy selected sublist JSON')!.click();
    expect((writeText.mock.calls as unknown as [string][]).at(-1)?.[0]).toContain('"id": "item"');

    buttons.find((button) => button.textContent === 'Copy selected sublist CSV')!.click();
    expect((writeText.mock.calls as unknown as [string][]).at(-1)?.[0]).toContain('line,item,quantity');
    expect(serializeInspectorSublistToCsv(buildInspectorSublistViews(inspection, makeSnapshot())[1])).toContain('Consulting (456),2');
  });

  it('infers field value types cleanly for NetSuite data types', () => {
    expect(inferFieldValueType('checkbox')).toBe('BOOLEAN');
    expect(inferFieldValueType('number')).toBe('NUMBER');
    expect(inferFieldValueType('date')).toBe('DATE');
    expect(inferFieldValueType('select')).toBe('SELECT');
    expect(inferFieldValueType('textarea')).toBe('TEXTAREA');
    expect(inferFieldValueType('link')).toBe('URL');
    expect(inferFieldValueType('radio')).toBe('RADIO');
    expect(inferFieldValueType('empty')).toBe('EMPTY');
    expect(inferFieldValueType('hidden')).toBe('HIDDEN');
    expect(inferFieldValueType('text', '42')).toBe('NUMBER');
    expect(inferFieldValueType('text', 'true')).toBe('BOOLEAN');
    expect(inferFieldValueType('text', '01/15/2025')).toBe('DATE');
    expect(inferFieldValueType('text', 'Customer ABC')).toBe('STRING');
  });

  it('builds a values-omitted schema with sublist columns without claiming metadata sanitization', () => {
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const schema = buildRecordSchemaPayload(inspection, makeSnapshot());

    expect(schema.sanitized).toBe(false);
    expect(schema.valuesOmitted).toBe(true);
    expect(schema.suiteQlQueries).toBeUndefined();
    expect(schema.privacyNotice).toContain('Review before sharing');
    expect(schema.schemaVersion).toBe('1.1');
    expect(schema.recordType).toBe('salesorder');
    expect(schema.fields.length).toBeGreaterThan(0);
    // Fields must not have a raw 'value' property
    expect((schema.fields[0] as unknown as Record<string, unknown>).value).toBeUndefined();
    expect(schema.fields[0].valueType).toBeDefined();

    // Sublists must have column schemas without row data
    expect(schema.sublists.length).toBe(2);
    expect(schema.sublists.find((s) => s.id === 'item')?.columns.map((c) => c.id)).toEqual(['item', 'quantity']);
    expect((schema.sublists[0] as unknown as Record<string, unknown>).rows).toBeUndefined();

    // Filename identifies the values-omitted boundary, not a privacy guarantee.
    const filename = buildRecordSchemaFilename(inspection, makeSnapshot());
    expect(filename).toContain('record-schema-values-omitted');
    expect(filename.endsWith('.json')).toBe(true);

    // makeSchemaExportPayload produces valid JSON
    const jsonStr = makeSchemaExportPayload(inspection, makeSnapshot());
    const parsed = JSON.parse(jsonStr);
    expect(parsed.sanitized).toBe(false);
    expect(parsed.fields).toBeDefined();
  });

  it('renders copy and download schema buttons with Redwood SVG icons in inspector panel', () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const inspection = buildRecordInspection(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );
    const container = document.createElement('div');
    document.body.append(container);
    const setStatus = vi.fn();
    const helpers: FeaturePanelHelpers = {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus,
    };

    renderRecordInspectorPanel(container, inspection, makeSnapshot(), {}, helpers);

    const copySchemaBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((btn) => btn.textContent?.includes('Copy schema (values omitted)'));
    const downloadSchemaBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((btn) => btn.textContent?.includes('Download schema'));

    expect(copySchemaBtn).toBeDefined();
    expect(downloadSchemaBtn).toBeDefined();

    // Verify Redwood SVG icons inside the buttons
    const shieldSvg = copySchemaBtn!.querySelector('svg[data-nsp-icon="copy"]');
    const downloadSvg = downloadSchemaBtn!.querySelector('svg[data-nsp-icon="download"]');
    expect(shieldSvg).not.toBeNull();
    expect(downloadSvg).not.toBeNull();

    // Test clicking copy schema button
    copySchemaBtn!.click();
    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedText = (writeText.mock.calls as unknown as [string][])[0][0];
    const parsed = JSON.parse(copiedText);
    expect(parsed.sanitized).toBe(false);
    expect(parsed.recordType).toBe('salesorder');
  });
});
