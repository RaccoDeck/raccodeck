// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { collectNetSuiteFields, readElementValue } from '../src/core/netsuite/dom-fields';
import { buildFormDocumentationReport, serializeFormDocumentationMarkdown } from '../src/modules/form-field-documentation-generator/module.entry';
import { buildPageSnapshot, serializePageSnapshotToMarkdown } from '../src/modules/page-snapshot-exporter/module.entry';

const SEARCH_URL = 'https://1234567.app.netsuite.com/app/common/search/search.nl?id=796&e=T';

describe('observed native checkbox values', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it.each([
    { checked: false, value: 'T', disabled: false, want: 'F' },
    { checked: true, value: 'T', disabled: false, want: 'T' },
    { checked: false, value: 'on', disabled: false, want: 'F' },
    { checked: true, value: 'on', disabled: false, want: 'T' },
    { checked: false, value: 'T', disabled: true, want: 'F' },
    { checked: true, value: 'F', disabled: true, want: 'T' },
  ])('reads checked=$checked value=$value disabled=$disabled as $want without editing the control', ({ checked, value, disabled, want }) => {
    const input = document.createElement('input');
    input.type = 'checkbox'; input.value = value; input.checked = checked; input.disabled = disabled;
    document.body.append(input);
    let events = 0;
    input.addEventListener('input', () => events++);
    input.addEventListener('change', () => events++);
    const before = { html: input.outerHTML, checked: input.checked, value: input.value, disabled: input.disabled };

    expect(readElementValue(input)).toBe(want);
    expect({ html: input.outerHTML, checked: input.checked, value: input.value, disabled: input.disabled }).toEqual(before);
    expect(document.body.firstElementChild).toBe(input);
    expect(events).toBe(0);
  });

  it('uses current checked state rather than the initial checked attribute in an iframe wrapper', () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    const doc = frame.contentDocument!;
    doc.body.innerHTML = '<span id="flag_fs"><input type="checkbox" checked value="T"></span>';
    const input = doc.querySelector('input')!;
    input.checked = false;
    expect(input.hasAttribute('checked')).toBe(true);
    expect(readElementValue(doc.getElementById('flag_fs'))).toBe('F');
    input.checked = true;
    expect(readElementValue(doc.getElementById('flag_fs'))).toBe('T');
    expect(input.value).toBe('T');
  });

  it('preserves non-checkbox values and existing first-control resolution', () => {
    document.body.innerHTML = `
      <input id="radio" type="radio" value="choice">
      <input id="text" value="  T  ">
      <select id="select"><option selected value="option">Label</option></select>
      <textarea id="notes">  Notes  </textarea>
      <span id="mixed"><input type="hidden" value="native-hidden"><input type="checkbox" value="T"></span>`;
    expect(['radio', 'text', 'select', 'notes', 'mixed'].map(id => readElementValue(document.getElementById(id))))
      .toEqual(['choice', 'T', 'option', 'Notes', 'native-hidden']);
  });

  it('propagates unchecked F and checked T through both actual documentation consumers', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper"><label id="ispublic_fs_lbl" for="ispublic">Public</label><input id="ispublic" type="checkbox" checked value="T"></div>
      <div class="uir-field-wrapper"><span id="islist_fs_lbl">List view</span><span id="islist_fs"><input id="islist_fs_inp" type="checkbox" value="T"></span></div>`;
    const before = document.body.innerHTML;
    const fields = collectNetSuiteFields(document);
    expect(fields.map(({ id, fieldKind, value }) => [id, fieldKind, value])).toEqual([
      ['islist', 'checkbox', 'F'], ['ispublic', 'checkbox', 'T'],
    ]);
    const report = buildFormDocumentationReport(SEARCH_URL, document, SEARCH_URL);
    expect(report.qualification.allowed).toBe(true);
    expect(report.fields.map(({ id, valuePreview }) => [id, valuePreview])).toEqual([['islist', 'F'], ['ispublic', 'T']]);
    expect(serializeFormDocumentationMarkdown(report).split('\n').find(line => line.includes('| islist |'))).toContain('| F |');
    const snapshot = buildPageSnapshot(document, SEARCH_URL, '2026-10-22T00:00:00.000Z');
    expect(snapshot.fields.map(({ id, value }) => [id, value])).toEqual([['islist', 'F'], ['ispublic', 'T']]);
    expect(serializePageSnapshotToMarkdown(snapshot).split('\n').find(line => line.includes('| islist |'))).toContain('| F |');
    expect(document.body.innerHTML).toBe(before);
  });
});
