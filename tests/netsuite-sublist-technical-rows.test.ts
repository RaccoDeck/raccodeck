// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { collectNetSuiteSublistMetadata, collectNetSuiteSublistRows } from '../src/core/netsuite/dom-fields';
import { buildFormDocumentationReport, serializeFormDocumentationMarkdown } from '../src/modules/form-field-documentation-generator/module.entry';
import { buildPageSnapshot, serializePageSnapshotToMarkdown } from '../src/modules/page-snapshot-exporter/module.entry';

const fixture = readFileSync('tests/fixtures/netsuite-sublist-technical-rows.html', 'utf8');
const criteriaFixture = readFileSync('tests/fixtures/netsuite-criteria-native-technical-rows.html', 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const expectedValues = [['Line A', '2'], ['Line B', '3'], ['', ''], ['Details', '4'], ['Edited line', '5'], ['Linked line', '6'], ['BundleNested', '7']];
const nonVisibleNativeControls = [
  { name: 'hidden attribute input', markup: '<input id="fixture_hidden_attribute" type="text" hidden>' },
  { name: 'ARIA-hidden input', markup: '<input id="fixture_aria_hidden" type="text" aria-hidden="true">' },
  { name: 'display:none ancestor select', markup: '<span style="display:none"><select id="fixture_display_none"><option>Hidden select text</option></select></span>' },
  { name: 'visibility:hidden ancestor textarea', markup: '<span style="visibility:hidden"><textarea id="fixture_visibility_hidden">Hidden textarea text</textarea></span>' },
] as const;

describe('shared sublist business-row cohort', () => {
  afterEach(() => { document.documentElement.innerHTML = '<head></head><body></body>'; });

  it.each([true, false])('counts only existing native Criteria data across readers/reports (existing=%s)', existing => {
    document.documentElement.innerHTML = criteriaFixture;
    if (!existing) document.getElementById('filters_row_1')!.remove();
    const input = document.querySelector<HTMLInputElement>('#inpt_filterfilter_2')!;
    const hiddenControls = Array.from(document.querySelectorAll<HTMLInputElement>('#hddn_filterfilter_2, #indx_filterfilter_2'));
    for (const control of hiddenControls) {
      Object.defineProperty(control, 'value', { get: () => { throw new Error('blank editor classification must not read hidden native values'); } });
    }
    expect(document.querySelector('.uir-machine-row-focused script')?.textContent).toContain('not-visible-criteria-data');
    expect(document.querySelector('[data-nsp-field-finder-launcher="1"]')).not.toBeNull();
    input.focus();
    let events = 0;
    for (const name of ['input', 'change', 'click']) document.addEventListener(name, countEvent);
    function countEvent() { events++; }
    const before = document.body.innerHTML;
    const count = existing ? 1 : 0;
    try {
      const sublist = collectNetSuiteSublistMetadata(document)[0];
      expect.soft(sublist.rowCount).toBe(count);
      expect(sublist.columns.map(column => [column.id, column.label])).toEqual([
        ['filter_1', 'Filter'], ['description_2', 'Description'], ['formula_3', 'Formula'],
      ]);
      expect.soft(collectNetSuiteSublistRows(sublist).map(row => row.values)).toEqual(existing ? [{
        filter_1: { text: 'Type', value: 'Type' },
        description_2: { text: 'is Inventory Item', value: 'is Inventory Item' },
        formula_3: { text: '', value: '' },
      }] : []);
      const form = buildFormDocumentationReport(url, document, url);
      expect(form.qualification.allowed).toBe(true);
      expect.soft(JSON.parse(JSON.stringify(form)).sublists.map((row: { id: string; rowCount: number; columnCount: number }) => [row.id, row.rowCount, row.columnCount]))
        .toEqual([['filters', count, 3]]);
      expect.soft(serializeFormDocumentationMarkdown(form).split('\n').find(line => line.includes('| filters |'))).toContain(`| ${count} | 3 |`);
      const snapshot = buildPageSnapshot(document, url, '2026-10-24T00:00:00.000Z');
      expect.soft(snapshot.sublists.map(row => [row.id, row.rowCount, row.columnCount])).toEqual([['filters', count, 3]]);
      expect.soft(serializePageSnapshotToMarkdown(snapshot).split('\n').find(line => line.includes('| filters |'))).toContain(`| ${count} | 3 |`);
      expect(document.body.innerHTML).toBe(before);
      expect(document.activeElement).toBe(input);
      expect(document.getElementById('inpt_filterfilter_2')).toBe(input);
      expect(input.value).toBe('');
      expect(events).toBe(0);
    } finally {
      for (const name of ['input', 'change', 'click']) document.removeEventListener(name, countEvent);
    }
  });

  it.each(nonVisibleNativeControls)('does not read non-visible native $name across shared Criteria readers', ({ markup }) => {
    for (const existing of [true, false]) {
      document.documentElement.innerHTML = criteriaFixture;
      if (!existing) document.getElementById('filters_row_1')!.remove();
      document.querySelector('.uir-machine-focused-cell')!.insertAdjacentHTML('beforeend', markup);
      const control = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[id^="fixture_"]')!;
      Object.defineProperty(control, 'value', { get: () => { throw new Error('blank editor classification must not read non-visible native values'); } });
      const count = existing ? 1 : 0;
      const sublist = collectNetSuiteSublistMetadata(document)[0];
      expect(sublist.rowCount).toBe(count);
      expect(collectNetSuiteSublistRows(sublist)).toHaveLength(count);
      expect(buildFormDocumentationReport(url, document, url).sublists.map(row => row.rowCount)).toEqual([count]);
      expect(buildPageSnapshot(document, url, '2026-10-24T00:00:00.000Z').sublists.map(row => row.rowCount)).toEqual([count]);
    }
  });

  it.each(['hidden', 'collapse', 'none'])('excludes computed-hidden rows despite nonempty client rects (%s)', visibility => {
    document.documentElement.innerHTML = criteriaFixture;
    const spacer = document.querySelector<HTMLElement>('.uir-machine-row-last')!;
    spacer.removeAttribute('style');
    spacer.classList.add('fixture-hidden-row');
    const style = document.createElement('style');
    style.textContent = `.fixture-hidden-row { ${visibility === 'none' ? 'display:none' : `visibility:${visibility}`} }`;
    document.head.append(style);
    Object.defineProperty(spacer, 'getClientRects', { value: () => [{ width: 300, height: 3 }] });
    expect(spacer.getClientRects().length).toBe(1);
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(1);
    expect(collectNetSuiteSublistRows(sublist)).toHaveLength(1);
  });

  it.each(['id', 'data-line-id', 'data-line-uuid', 'lineuuid', 'value', 'plain-row', 'plain-cell', 'no-action-row'])('retains existing/ambiguous inline rows with %s evidence', evidence => {
    document.documentElement.innerHTML = criteriaFixture;
    const editor = document.querySelector<HTMLElement>('.uir-machine-row-focused')!;
    if (['id', 'data-line-id', 'data-line-uuid', 'lineuuid'].includes(evidence)) editor.setAttribute(evidence, 'existing-native-line');
    if (evidence === 'value') document.querySelector<HTMLInputElement>('#inpt_filterfilter_2')!.value = 'Type';
    if (evidence === 'plain-row') editor.classList.remove('listtextnonedit');
    if (evidence === 'plain-cell') editor.firstElementChild!.className = '';
    if (evidence === 'no-action-row') document.querySelector('.uir-machine-button-row')!.remove();
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(2);
    expect(collectNetSuiteSublistRows(sublist)).toHaveLength(2);
  });

  it('excludes explicit button/add rows while retaining empty, button, link and inline-edited business rows', () => {
    document.documentElement.innerHTML = fixture;
    const input = document.querySelector<HTMLInputElement>('#fixture_inline_field')!;
    let events = 0;
    input.addEventListener('input', () => events++);
    input.addEventListener('change', () => events++);
    const before = document.body.innerHTML;
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(7);
    expect(sublist.columns.map(column => [column.id, column.label])).toEqual([['field', 'Field'], ['summarytype', 'Summary']]);
    const rows = collectNetSuiteSublistRows(sublist);
    expect(rows.map(row => [row.values.field.value, row.values.summarytype.value])).toEqual(expectedValues);
    expect(rows.map(row => row.line)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(document.body.innerHTML).toBe(before);
    expect(document.getElementById('fixture_inline_field')).toBe(input);
    expect(input.value).toBe('Edited line');
    expect(events).toBe(0);
  });

  it('applies row caps after excluding technical rows without losing the inline-edited business row', () => {
    document.documentElement.innerHTML = fixture;
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(collectNetSuiteSublistRows(sublist, 6, 1).map(row => row.values.field.value))
      .toEqual(['Line A', 'Line B', '', 'Details', 'Edited line', 'Linked line']);
    expect(collectNetSuiteSublistRows(sublist, 0)).toEqual([]);
  });

  it('keeps the same correct cohort in the embedded Classic document of Next', () => {
    document.body.innerHTML = '<div data-page-theme="next"><iframe id="classicIframe"></iframe></div>';
    const child = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    child.documentElement.innerHTML = fixture;
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(7);
    expect(sublist.element.ownerDocument).toBe(child);
    expect(collectNetSuiteSublistRows(sublist).map(row => row.values.field.value))
      .toEqual(['Line A', 'Line B', '', 'Details', 'Edited line', 'Linked line', 'BundleNested']);
  });

  it.each(['redwood', 'aria', 'tbody'] as const)('applies the explicit technical marker contract in the %s collector branch', branch => {
    const row = (content: string, technical = '') => branch === 'tbody'
      ? `<tr class="${technical}"><td>${content}</td><td>2</td></tr>`
      : `<div role="row" ${branch === 'redwood' ? 'data-widget="GridRowSegment" data-row-type="data"' : ''} class="${technical}"><span role="gridcell">${content}</span><span role="gridcell">2</span></div>`;
    const add = branch === 'tbody' ? '<tr><td class="uir-new-row" colspan="2">Add Row</td></tr>'
      : `<div role="row" ${branch === 'redwood' ? 'data-widget="GridRowSegment" data-row-type="data"' : ''}><span role="gridcell" class="uir-new-row">Add Row</span></div>`;
    const rows = row('Business') + row('Native buttons', 'uir-machine-button-row') + add;
    document.body.innerHTML = `<div data-sublist-id="lines" role="grid"><div role="row"><span role="columnheader" data-column-id="field">Field</span><span role="columnheader" data-column-id="summarytype">Summary</span></div>${branch === 'tbody' ? '<table><tbody>' + rows + '</tbody></table>' : rows}</div>`;
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(1);
    expect(collectNetSuiteSublistRows(sublist).map(row => row.values.field.value)).toEqual(['Business']);
  });

  it('does not reject genuine cells whose child happens to bear a new-row-like class', () => {
    document.body.innerHTML = '<table id="item_splits"><tr><th data-column-id="item">Item</th></tr><tr><td><span class="uir-new-row">Business text</span></td></tr></table>';
    const sublist = collectNetSuiteSublistMetadata(document)[0];
    expect(sublist.rowCount).toBe(1);
    expect(collectNetSuiteSublistRows(sublist)[0].values.item.value).toBe('Business text');
  });

  it('propagates the seven-row count through actual Form Documentation and Snapshot sublist reports', () => {
    document.documentElement.innerHTML = fixture;
    const before = document.body.innerHTML;
    const form = buildFormDocumentationReport(url, document, url);
    expect(form.qualification.allowed).toBe(true);
    expect(form.sublists.map(sublist => [sublist.id, sublist.rowCount, sublist.columnCount])).toEqual([['returnfields', 7, 2]]);
    expect(serializeFormDocumentationMarkdown(form).split('\n').find(line => line.includes('| returnfields |'))).toContain('| 7 | 2 |');
    const snapshot = buildPageSnapshot(document, url, '2026-10-22T00:00:00.000Z');
    expect(snapshot.sublists.map(sublist => [sublist.id, sublist.rowCount, sublist.columnCount])).toEqual([['returnfields', 7, 2]]);
    expect(serializePageSnapshotToMarkdown(snapshot).split('\n').find(line => line.includes('| returnfields |'))).toContain('| 7 | 2 |');
    expect(document.body.innerHTML).toBe(before);
  });
});
