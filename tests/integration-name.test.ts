// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readIntegrationRecordName } from '../src/modules/integration-log-reporting/integration-name';

// Synthetic name fields reuse the native conventions in the shared field
// fixtures; they do not establish new authenticated integration-page DOM proof.
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('native integration record name', () => {
  it.each(['name', 'name_val', 'name_display'])('reads exact %s view value with a generic page title', (id) => {
    const doc = parse(`<title>Integration</title><h1>Integration</h1><form id="main_form">
      <div class="uir-field-wrapper"><span id="name_fs_lbl" class="uir-label">Name</span>
      <span class="uir-field inputreadonly" id="${id}">Synthetic &amp; Example Bridge</span></div></form>`);
    expect(readIntegrationRecordName(doc)).toBe('Synthetic & Example Bridge');
  });

  it('reads a native name_fs view container while excluding its label and injected decoration', () => {
    const doc = parse(`<div id="name_fs"><span id="name_fs_lbl" class="uir-label">Name:</span>
      <span class="inputreadonly">Synthetic Bridge<span data-nsp-field-id-badge="1">name</span></span>
      <span id="nsp-decoration">Extension decoration</span></div>`);
    expect(readIntegrationRecordName(doc)).toBe('Synthetic Bridge');
  });

  it('reads the current edit value without setting fields or dispatching events', () => {
    const doc = parse('<form><span id="name_fs"><input id="name" name="name" value="Earlier synthetic name"></span></form>');
    const input = doc.getElementById('name') as HTMLInputElement;
    input.value = '  Updated   synthetic name  ';
    const dispatch = vi.spyOn(input, 'dispatchEvent');
    const snapshot = doc.documentElement.outerHTML;
    expect(readIntegrationRecordName(doc)).toBe('Updated synthetic name');
    expect(readIntegrationRecordName(doc)).toBe('Updated synthetic name');
    expect(input.value).toBe('  Updated   synthetic name  ');
    expect(doc.documentElement.outerHTML).toBe(snapshot);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('supports an exact input name when the input ID is absent', () => {
    expect(readIntegrationRecordName(parse('<input name="name" value="Synthetic input name">'))).toBe('Synthetic input name');
  });

  it.each(['Name', 'Nom :'])('uses one displayed native value associated with the exact %s label', (label) => {
    const doc = parse(`<div class="uir-field-wrapper"><span id="name_fs_lbl" class="uir-label">${label}</span>
      <span class="uir-field">Synthetic localized bridge</span></div>`);
    expect(readIntegrationRecordName(doc)).toBe('Synthetic localized bridge');
  });

  it('uses only the supplied document without reading the surrounding page or discovering frames', () => {
    document.body.innerHTML = '<input id="name" value="Wrong surrounding name"><iframe title="Unrelated frame"></iframe>';
    const doc = parse('<span id="name_val">Synthetic fetched name</span>');
    expect(readIntegrationRecordName(doc)).toBe('Synthetic fetched name');
  });

  it.each([
    '<title>Integration</title><h1>Integration</h1>',
    '<input id="consumer_name" value="Not the integration name">',
    '<span class="uir-field">Unassociated value</span>',
    '<div class="uir-field-wrapper"><span class="uir-label">Name</span><span class="uir-field">Unassociated label</span></div>',
    '<div class="uir-field-wrapper"><span id="name_fs_lbl">Description</span><span class="uir-field">Wrong label</span></div>',
    '<span id="name_val">   </span>',
    '<input id="name" type="hidden" value="Hidden value">',
    '<input id="name" type="password" value="Do not read">',
    '<span id="name_val" hidden>Hidden value</span>',
    '<div style="display: none"><span id="name_val">Hidden value</span></div>',
    '<div id="nsp-workbench"><span id="name_val">Injected name</span></div>',
    '<div data-nsp-injected="1"><input name="name" value="Injected name"></div>',
  ])('returns undefined when no native name is established: %s', (html) => {
    expect(readIntegrationRecordName(parse(html))).toBeUndefined();
  });

  it('ignores non-text name inputs without reading their value properties', () => {
    const doc = parse('<input id="name" type="password"><input name="name" type="hidden"><span id="name_val">Synthetic visible name</span>');
    for (const input of doc.querySelectorAll('input')) {
      Object.defineProperty(input, 'value', { get: () => { throw new Error('Must not read this control'); } });
    }
    expect(readIntegrationRecordName(doc)).toBe('Synthetic visible name');
  });

  it('ignores owned candidates before applying native ambiguity limits', () => {
    const doc = parse(`<div data-nsp-shadow-surface>${'<span id="name_val">Injected name</span>'.repeat(20)}</div>
      <span id="name_val">Synthetic native name</span>`);
    expect(readIntegrationRecordName(doc)).toBe('Synthetic native name');
  });

  it.each([
    '<span id="name_val">Synthetic first</span><input name="name" value="Synthetic second">',
    '<form><span id="name_val">Same synthetic name</span></form><form><input name="name" value="Same synthetic name"></form>',
    '<div class="uir-field-wrapper"><span id="name_fs_lbl">Name</span><span class="uir-field">First</span><span class="uir-field">Second</span></div>',
    '<span id="name_val">Synthetic name</span>'.repeat(17),
    `<span id="name_val">${'x'.repeat(513)}</span>`,
    `<span id="name_val">${'<span>x</span>'.repeat(130)}</span>`,
  ])('fails closed on ambiguous or oversized native fields', (html) => {
    expect(readIntegrationRecordName(parse(html))).toBeUndefined();
  });

  it('accepts matching input and view values in the same native form', () => {
    const doc = parse('<form><span id="name_val">Synthetic mirror</span><input id="name" name="name" value="Synthetic mirror"></form>');
    expect(readIntegrationRecordName(doc)).toBe('Synthetic mirror');
  });
});
