// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanFieldOptionText,
  inspectFieldOptions,
  parseFieldOptionJsonArray,
  serializeFieldOptionsToMarkdown,
} from '../src/core/netsuite/field-options';

const URL = 'https://example.app.netsuite.com/app/common/search/search.nl?id=42';

function dataSource(name: string, options: unknown[], selected: unknown[] = []): HTMLElement {
  const source = document.createElement('div');
  source.className = 'ns-multi-dropdown';
  source.dataset.name = name;
  source.dataset.options = JSON.stringify(options);
  source.dataset.selected = JSON.stringify(selected);
  document.body.append(source);
  return source;
}

describe('canonical read-only field option snapshots', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('preserves serialized > DOM > native precedence, normalized IDs and sorted output', () => {
    document.body.innerHTML = `
      <select name="Zoo"><option value="z">Native zoo</option></select>
      <select name="HDDN_Status_9"><option value="ignored">Native status</option></select>
      <div class="uir-field-wrapper" data-field-name="STATUS" data-nsps-label="Status *">
        <div class="dropdownDiv" role="listbox" nlmultidropdown="status_2">
          <span role="option" id="row_status_2_0">DOM status</span>
        </div>
      </div>
      <div class="uir-field-wrapper" data-field-name="ALPHA" data-nsps-label="Alpha **">
        <div class="dropdownDiv" role="listbox" nlmultidropdown="alpha_2">
          <span role="option" id="row_alpha_2_7" aria-selected="true" aria-disabled="true" style="padding-left:24px">DOM alpha</span>
        </div>
      </div>
      <select name="alpha"><option value="ignored">Native alpha</option></select>`;
    const source = dataSource('hddn_STATUS_4', [{ value: 'A', text: '  -- Active ' }], ['0']);
    document.querySelector('[data-field-name="STATUS"]')!.prepend(source);
    dataSource('status', [{ value: 'ignored', text: 'Later data' }]);

    const snapshot = inspectFieldOptions(document, URL);
    expect(snapshot.url).toBe(URL);
    expect(snapshot.fields.map(field => field.fieldId)).toEqual(['alpha', 'status', 'zoo']);
    expect(snapshot.fields[0]).toEqual({
      fieldId: 'alpha', kind: 'multiselect', label: 'Alpha', optionCount: 1, selectedCount: 1,
      options: [{ disabled: true, depth: 2, index: 0, selected: true, source: 'netsuite-multiselect-dom', text: 'DOM alpha', value: '7' }],
    });
    expect(snapshot.fields[1]).toEqual({
      fieldId: 'status', kind: 'multiselect', label: 'Status', optionCount: 1, selectedCount: 1,
      options: [{ disabled: false, depth: 2, index: 0, selected: true, source: 'netsuite-multiselect-data', text: '-- Active', value: 'A' }],
    });
    expect(snapshot.fields[2].options[0].source).toBe('native-select');
  });

  it.each(['', 'not-json', '{}', 'null', '[]'])('uses the next source when serialized options are unusable: %s', value => {
    const source = dataSource('status', []);
    source.dataset.options = value;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="dropdownDiv" role="listbox" nlmultidropdown="status_1">
        <span role="option" id="row_status_1_3">Fallback</span>
      </div>
      <select name="status"><option value="native">Native</option></select>`);
    expect(inspectFieldOptions(document).fields[0].options).toEqual([
      { disabled: false, depth: undefined, index: 0, selected: false, source: 'netsuite-multiselect-dom', text: 'Fallback', value: '3' },
    ]);
  });

  it('caps each source before discovery sorting and preserves the final 500-field bound', () => {
    const selects = document.createDocumentFragment();
    for (let index = 501; index >= 1; index--) {
      const select = document.createElement('select');
      select.name = `field${String(index).padStart(3, '0')}`;
      const option = document.createElement('option');
      option.value = '1';
      option.textContent = 'Choice';
      select.append(option);
      selects.append(select);
    }
    document.body.append(selects);
    const fields = inspectFieldOptions(document).fields;
    expect(fields).toHaveLength(500);
    expect(fields[0].fieldId).toBe('field002');
    expect(fields.at(-1)?.fieldId).toBe('field501');
    expect(fields.some(field => field.fieldId === 'field001')).toBe(false);
  });

  it('applies the overall field cap across all three sources after sorting', () => {
    for (let index = 0; index < 200; index++) {
      const id = String(index).padStart(3, '0');
      dataSource(`z${id}`, [{ value: '1', text: 'Serialized' }]);
      document.body.insertAdjacentHTML('beforeend', `
        <div class="uir-field-wrapper" data-field-name="m${id}">
          <div class="dropdownDiv" role="listbox" nlmultidropdown="m${id}">
            <span role="option">DOM</span>
          </div>
        </div><select name="a${id}"><option value="1">Native</option></select>`);
    }
    const fields = inspectFieldOptions(document).fields;
    expect(fields).toHaveLength(500);
    expect(fields[0].fieldId).toBe('a000');
    expect(fields[199].fieldId).toBe('a199');
    expect(fields[200].fieldId).toBe('m000');
    expect(fields[399].fieldId).toBe('m199');
    expect(fields.at(-1)?.fieldId).toBe('z099');
  });

  it('retains observed option count, but counts selection only within the 2000 captured options', () => {
    dataSource('choices', Array.from({ length: 2002 }, (_, index) => ({ value: index, text: `Choice ${index}` })), [0, 1999, 2000, 2001]);
    const field = inspectFieldOptions(document).fields[0];
    expect(field.optionCount).toBe(2002);
    expect(field.options).toHaveLength(2000);
    expect(field.selectedCount).toBe(2);
    expect(field.options[1999]).toEqual({ disabled: false, depth: undefined, index: 1999, selected: true, source: 'netsuite-multiselect-data', text: 'Choice 1999', value: '1999' });
  });

  it('bounds JSON before parsing and keeps the exact-size and non-array fallbacks', () => {
    const boundary = `["${'x'.repeat(999996)}"]`;
    expect(boundary).toHaveLength(1000000);
    expect(parseFieldOptionJsonArray(boundary)).toEqual(['x'.repeat(999996)]);
    const parse = vi.spyOn(JSON, 'parse');
    expect(parseFieldOptionJsonArray(`${boundary} `)).toEqual([]);
    expect(parse).not.toHaveBeenCalled();
    expect(parseFieldOptionJsonArray('{"value":1}')).toEqual([]);
    expect(parseFieldOptionJsonArray('[invalid]')).toEqual([]);
    expect(parseFieldOptionJsonArray(null)).toEqual([]);
    expect(parseFieldOptionJsonArray('[0,"1",false]')).toEqual([0, '1', false]);
  });

  it('normalizes whitespace and bounds serialized/native labels and values at 2000 characters', () => {
    expect(cleanFieldOptionText('  Two \n\t words  ')).toBe('Two words');
    expect(cleanFieldOptionText(null)).toBe('');
    expect(cleanFieldOptionText('x'.repeat(2001))).toBe('x'.repeat(2000));
    dataSource('data', [{ text: 't'.repeat(2001), value: 'v'.repeat(2001) }]);
    const select = document.createElement('select');
    select.name = 'native';
    const option = document.createElement('option');
    option.textContent = 'n'.repeat(2001);
    option.value = 'q'.repeat(2001);
    select.append(option);
    document.body.append(select);
    const fields = inspectFieldOptions(document).fields;
    expect(fields.map(field => [field.options[0].text.length, field.options[0].value.length])).toEqual([[2000, 2000], [2000, 2000]]);
  });

  it('keeps native blank, disabled, selected and depth evidence without mutating DOM or dispatching events', () => {
    document.body.innerHTML = `
      <select name="ignored-hidden" hidden><option>Hidden</option></select>
      <select name="ignored-style" style="display:none"><option>Hidden</option></select>
      <div class="ns-multi-dropdown"><select name="ignored-duplicate"><option>Hidden</option></select></div>
      <div class="uir-field-wrapper" data-nsps-label="Region *"><select name="region" multiple>
        <option value=""></option>
        <option value="1" selected disabled>  North</option>
        <option value="2">&gt;&gt; South</option>
      </select></div>`;
    const original = document.body.innerHTML;
    const change = vi.fn();
    document.querySelector('[name="region"]')!.addEventListener('change', change);
    const fields = inspectFieldOptions(document).fields;
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ fieldId: 'region', label: 'Region', kind: 'select', optionCount: 3, selectedCount: 1 });
    expect(fields[0].options).toEqual([
      { disabled: false, depth: undefined, index: 0, selected: false, source: 'native-select', text: '', value: '' },
      { disabled: true, depth: 1, index: 1, selected: true, source: 'native-select', text: 'North', value: '1' },
      { disabled: false, depth: 2, index: 2, selected: false, source: 'native-select', text: '>> South', value: '2' },
    ]);
    expect(document.body.innerHTML).toBe(original);
    expect(change).not.toHaveBeenCalled();
  });

  it('reads only the provided embedded document and retains its caller-supplied URL contract', () => {
    document.body.innerHTML = '<select name="host"><option value="1">Host</option></select><iframe></iframe>';
    const embedded = document.querySelector('iframe')!.contentDocument!;
    embedded.body.innerHTML = '<div class="uir-field-wrapper" data-nsps-label="Content label"><select name="content"><option value="2">Content</option></select></div>';
    const report = inspectFieldOptions(embedded, `${URL}&e=T`);
    expect(report.url).toBe(`${URL}&e=T`);
    expect(report.fields.map(field => [field.fieldId, field.label])).toEqual([['content', 'Content label']]);
    expect(inspectFieldOptions(document).fields.map(field => field.fieldId)).toEqual(['host']);
  });

  it('preserves exact Markdown including source, observed counts, pipe escaping and empty reports', () => {
    const markdown = serializeFieldOptionsToMarkdown({
      url: URL,
      fields: [{ fieldId: 'region', kind: 'select', label: 'Region', optionCount: 5, selectedCount: 1, options: [
        { disabled: true, index: 0, selected: true, source: 'native-select', text: 'A|B', value: '1|2' },
      ] }],
    });
    expect(markdown).toBe([
      '# Field option inspection', '', `Source: ${URL}`, '',
      ['## Region (region)', '', 'Kind: select', 'Options: 5', 'Selected: 1', '',
        '| Selected | Disabled | Index | Value | Text | Source |',
        '| --- | --- | ---: | --- | --- | --- |',
        '| yes | yes | 0 | 1\\|2 | A\\|B | native-select |'].join('\n'),
    ].join('\n\n'));
    expect(serializeFieldOptionsToMarkdown({ url: URL, fields: [] })).toBe(`# Field option inspection\n\n\n\nSource: ${URL}\n\n`);
  });
});
