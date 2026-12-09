// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  collectNetSuiteFields,
  collectNetSuiteSublistMetadata,
  collectNetSuiteSublistRows,
  collectNetSuiteSublists,
  getNetSuiteColumnIdFromHeader,
  isNetSuiteSublistVisible,
} from '../src/core/netsuite/dom-fields';
import { detectNetSuiteUiMode } from '../src/core/netsuite/ui-mode';
import { buildPageDiagnostics } from '../src/modules/page-diagnostics/module.entry';
import { buildRecordInspection } from '../src/modules/record-inspector/module.entry';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

describe('NetSuite DOM compatibility helpers', () => {
  it('keeps identity-only cell data out of semantic labels while retaining explicit sublist rows', () => {
    loadFixture('semantic-field-identity.html');
    expect(collectNetSuiteFields(document).map(({ id, label, value }) => [id, label, value])).toEqual([
      ['grossamt', 'Body gross amount', 'BODY_ONLY'],
    ]);
    const sublist = collectNetSuiteSublistMetadata(document).find(({ id }) => id === 'item')!;
    expect(collectNetSuiteSublistRows(sublist)[0].values).toEqual({
      grossamt: { text: 'GROSS_A', value: 'GROSS_A' }, tax1amt: { text: 'TAX_A', value: 'TAX_A' },
    });
  });

  it('does not let rejected cells starve a later semantic label under a cap', () => {
    document.body.innerHTML = '<table><tr>' + '<td data-field-id="grossamt">GROSS_A</td>'.repeat(30) +
      '</tr></table><span data-field-id="custpage_real">Real label</span><span>BODY_ONLY</span>';
    expect(collectNetSuiteFields(document, 1).map(({ id, label, value }) => [id, label, value])).toEqual([
      ['custpage_real', 'Real label', 'BODY_ONLY'],
    ]);
    expect(collectNetSuiteFields(document, 0)).toEqual([]);
  });

  it('retains real label-bearing layout cells, oj and SuiteScript labels and plain siblings', () => {
    document.body.innerHTML = `<table><tr><td class="uir-label" data-field-id="custpage_layout">Layout label</td><td><input id="custpage_layout" value="LAYOUT"></td></tr></table>
      <oj-label for="custbody_oj">OJ label</oj-label><input id="custbody_oj" value="OJ">
      <div data-nsps-type="field" data-nsps-id="field_custpage_ss"><span data-nsps-type="field_label">SS label</span><input value="SS"></div>
      <span data-field-id="custpage_plain">Plain label</span><span>PLAIN</span>`;
    const fields = collectNetSuiteFields(document);
    expect(fields.find(({ id }) => id === 'custpage_layout')).toMatchObject({ label: 'Layout label', value: 'LAYOUT' });
    expect(fields.find(({ id }) => id === 'custbody_oj')).toMatchObject({ label: 'OJ label', value: 'OJ' });
    expect(fields.find(({ label }) => label === 'SS label')).toMatchObject({ value: 'SS' });
    expect(fields.find(({ id }) => id === 'custpage_plain')).toMatchObject({ label: 'Plain label', value: 'PLAIN' });
  });
  it('detects and parses Classic record fields', () => {
    loadFixture('netsuite-classic-record.html');

    const fields = collectNetSuiteFields(document);

    expect(detectNetSuiteUiMode(document)).toBe('classic');
    expect(fields.map((field) => [field.id, field.label, field.value, field.fieldKind])).toEqual([
      ['entity', 'Customer', 'Acme Classic', 'text'],
      ['trandate', 'Date', '1/1/2026', 'input'],
    ]);
    expect(collectNetSuiteSublists(document)).toEqual(['item']);
    expect(collectNetSuiteSublistMetadata(document).map((sublist) => [sublist.id, sublist.rowCount, sublist.columnCount])).toEqual([
      ['item', 1, 2],
    ]);
  });

  it('detects and parses Redwood record fields', () => {
    loadFixture('netsuite-redwood-record.html');

    const fields = collectNetSuiteFields(document);

    expect(detectNetSuiteUiMode(document)).toBe('redwood');
    expect(fields.map((field) => [field.id, field.label, field.value, field.fieldKind])).toEqual([
      ['entity', 'Customer', 'Acme Redwood', 'input'],
      ['trandate', 'Date', '2/2/2026', 'text'],
    ]);
    expect(collectNetSuiteSublists(document)).toEqual(['item']);
    expect(collectNetSuiteSublistMetadata(document)[0]).toMatchObject({
      id: 'item',
      label: 'Items',
      rowCount: 1,
      columnCount: 2,
    });
  });

  it('collects fields from the embedded Classic document on NetSuite Next', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.innerHTML = `
      <div id="entity_fs_lbl_uir_label">Customer</div>
      <span id="entity_val">Acme Next</span>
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

    const fields = collectNetSuiteFields(document);

    expect(detectNetSuiteUiMode(document)).toBe('next');
    expect(fields.map((field) => [field.id, field.label, field.value])).toEqual([
      ['entity', 'Customer', 'Acme Next'],
    ]);
    expect(collectNetSuiteSublists(document)).toEqual(['item']);
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist).toMatchObject({ columnCount: 2, rowCount: 1 });
    expect(sublist.columns.map((column) => [column.id, column.label])).toEqual([
      ['item_1', 'Item'],
      ['quantity_2', 'Quantity'],
    ]);
    expect(collectNetSuiteSublistRows(sublist)).toEqual([{
      line: 0,
      values: {
        item_1: { text: 'NINV_Cat6 ethernet cable - 50 ft.', value: 'NINV_Cat6 ethernet cable - 50 ft.' },
        quantity_2: { text: '5', value: '5' },
      },
    }]);
    sublist.element.hidden = true;
    expect(isNetSuiteSublistVisible(sublist)).toBe(false);
    expect(collectNetSuiteSublistRows(sublist)).toEqual([]);
  });

  it('prefers the nested Classic table inside a Next *_tab wrapper and recognizes cell-styled headers', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.innerHTML = `
      <span id="item_txt">Items</span>
      <div id="item_tab">
        <table>
          <tbody>
            <tr id="item_headerrow">
              <td class="listheadertdleft listheadertextb">Item</td>
              <td class="listheadertd listheadertextbrt">Quantity</td>
            </tr>
            <tr id="itemrow1">
              <td>NINV_Cat6 ethernet cable - 50 ft.</td>
              <td>5</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    const sublists = collectNetSuiteSublistMetadata(document);

    expect(sublists).toHaveLength(1);
    expect(sublists[0]).toMatchObject({
      id: 'item',
      label: 'Items',
      rowCount: 1,
      columnCount: 2,
    });
    expect(sublists[0].element.tagName).toBe('TABLE');
    expect(sublists[0].columns.map((column) => column.label)).toEqual(['Item', 'Quantity']);
    expect(collectNetSuiteSublistRows(sublists[0])).toEqual([{
      line: 0,
      values: {
        item_1: { text: 'NINV_Cat6 ethernet cable - 50 ft.', value: 'NINV_Cat6 ethernet cable - 50 ft.' },
        quantity_2: { text: '5', value: '5' },
      },
    }]);
  });

  it('excludes RaccoDeck line-number decorations from shared sublist data', () => {
    document.body.innerHTML = `
      <table id="item_splits">
        <tr class="uir-machine-headerrow">
          <td class="pt-line-number-header">#</td><td>Item</td><td>Quantity</td>
        </tr>
        <tr class="uir-machine-row">
          <td class="pt-line-number-cell">1</td><td>Widget</td><td>2</td>
        </tr>
      </table>
    `;

    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.columns.map((column) => column.label)).toEqual(['Item', 'Quantity']);
    expect(collectNetSuiteSublistRows(sublist)[0].values).toEqual({
      item_1: { text: 'Widget', value: 'Widget' },
      quantity_2: { text: '2', value: '2' },
    });

    document.querySelector('.pt-line-number-header')?.setAttribute('data-nsp-sublist-line-number-cell', '1');
    document.querySelector('.pt-line-number-cell')?.setAttribute('data-nsp-sublist-line-number-cell', '1');
    document.querySelector('.pt-line-number-header')?.classList.remove('pt-line-number-header');
    document.querySelector('.pt-line-number-cell')?.classList.remove('pt-line-number-cell');
    const workbenchDecorated = collectNetSuiteSublistMetadata(document)[0];
    expect(workbenchDecorated.columns.map((column) => column.label)).toEqual(['Item', 'Quantity']);
    expect(Object.values(collectNetSuiteSublistRows(workbenchDecorated)[0].values).map((entry) => entry.text))
      .toEqual(['Widget', '2']);
  });

  it('treats explicit refreshed theme attributes as Classic even with mixed Redwood shell widgets', () => {
    document.documentElement.innerHTML = `
      <body class="body_2010 nl-pagetint uir-touch-support" data-page-theme="refreshed" data-header="refreshed">
        <div data-widget="NetsuiteSystemHeader"></div>
        <div data-widget="Popover" role="dialog"></div>
        <link href="/assets/reskin_core/refreshed/1256686617.css?NS_VER=2026.1&minver=14">
      </body>
    `;

    expect(detectNetSuiteUiMode(document)).toBe('classic');
  });

  it('uses known NetSuite routes as a conservative shell fallback', () => {
    document.documentElement.innerHTML = '<body><main>Unmarked NetSuite page</main></body>';

    expect(detectNetSuiteUiMode(
      document,
      'https://12345.app.netsuite.com/app/setup/preferences.nl',
    )).toBe('classic');
    expect(detectNetSuiteUiMode(
      document,
      'https://12345.app.netsuite.com/next/sales-order/6606',
    )).toBe('next');
    expect(detectNetSuiteUiMode(
      document,
      'https://example.com/app/setup/preferences.nl',
    )).toBe('unknown');
  });

  it('builds page diagnostics from shared compatibility helpers', () => {
    loadFixture('netsuite-redwood-record.html');

    const diagnostics = buildPageDiagnostics(
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(diagnostics.context).toMatchObject({
      accountId: 'TD3050000',
      environment: 'test-drive',
      pageType: 'record',
      uiMode: 'redwood',
    });
    expect(diagnostics.fieldCount).toBe(2);
    expect(diagnostics.sublistIds).toEqual(['item']);
  });

  it('builds a DOM-only record inspection without requiring page-context APIs', () => {
    loadFixture('netsuite-classic-record.html');

    const inspection = buildRecordInspection(
      'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      document,
    );

    expect(inspection.context).toMatchObject({
      accountId: '123456',
      environment: 'production',
      pageType: 'record',
      uiMode: 'classic',
    });
    expect(inspection.fields.map((field) => field.id)).toEqual(['entity', 'trandate']);
    expect(inspection.sublists.map((sublist) => [sublist.id, sublist.label, sublist.rowCount, sublist.columnCount])).toEqual([
      ['item', 'item', 1, 2],
    ]);
  });

  it('correctly reads field values, labels, and kinds across iframe realms', () => {
    document.documentElement.innerHTML = '<body><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    const doc = frame.contentDocument!;
    doc.body.innerHTML = `
      <div class="uir-field-wrapper">
        <label id="cust_select_fs_lbl" for="cust_select">Dropdown</label>
        <select id="cust_select">
          <option value="opt1" selected>First Option</option>
          <option value="opt2">Second Option</option>
        </select>
      </div>
      <div class="uir-field-wrapper">
        <label id="cust_notes_fs_lbl" for="cust_notes">Notes</label>
        <textarea id="cust_notes">Some notes here</textarea>
      </div>
      <div class="uir-field-wrapper">
        <label id="cust_check_fs_lbl" for="cust_check">Active</label>
        <input id="cust_check" type="checkbox" checked value="T" />
      </div>
    `;

    const fields = collectNetSuiteFields(document);
    expect(fields).toHaveLength(3);
    const selectField = fields.find((f) => f.id === 'cust_select');
    expect(selectField).toBeDefined();
    expect(selectField?.fieldKind).toBe('select');
    expect(selectField?.value).toBe('opt1');

    const notesField = fields.find((f) => f.id === 'cust_notes');
    expect(notesField).toBeDefined();
    expect(notesField?.fieldKind).toBe('textarea');
    expect(notesField?.value).toBe('Some notes here');

    const checkField = fields.find((f) => f.id === 'cust_check');
    expect(checkField).toBeDefined();
    expect(checkField?.fieldKind).toBe('checkbox');
    expect(checkField?.value).toBe('T');
  });

  it('recognizes modern SuiteScript UI fields with data-nsps-type markup', () => {
    document.documentElement.innerHTML = `
      <body>
        <div data-nsps-type="field" data-field-id="custpage_custom_input">
          <div data-nsps-type="field_label"><a href="javascript:void(0)">Custom Input</a></div>
          <div data-nsps-type="field_input"><input type="text" value="Modern SuiteScript Value" /></div>
        </div>
        <div data-nsps-type="field" data-nsps-id="field_memo">
          <div data-nsps-type="label"><a>Memo Text</a></div>
          <div data-nsps-type="field_input"><textarea>Important memo</textarea></div>
        </div>
      </body>
    `;

    const fields = collectNetSuiteFields(document);
    expect(fields).toHaveLength(2);

    const inputField = fields.find((f) => f.id === 'custpage_custom_input');
    expect(inputField).toBeDefined();
    expect(inputField?.label).toBe('Custom Input');
    expect(inputField?.value).toBe('Modern SuiteScript Value');
    expect(inputField?.fieldKind).toBe('input');

    const memoField = fields.find((f) => f.id === 'memo');
    expect(memoField).toBeDefined();
    expect(memoField?.label).toBe('Memo Text');
    expect(memoField?.value).toBe('Important memo');
    expect(memoField?.fieldKind).toBe('textarea');
  });

  it('extracts column IDs using data-nsps-id="columnheader_..." and data-field-name', () => {
    const col1 = document.createElement('th');
    col1.setAttribute('data-nsps-id', 'columnheader_item');
    expect(getNetSuiteColumnIdFromHeader(col1)).toBe('item');

    const col2 = document.createElement('th');
    col2.setAttribute('data-field-name', 'custcol_memo');
    expect(getNetSuiteColumnIdFromHeader(col2)).toBe('custcol_memo');
  });
});
