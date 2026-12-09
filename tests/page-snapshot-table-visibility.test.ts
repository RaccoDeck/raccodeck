// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { snapshotDomTable } from '../src/core/netsuite/dom-tables';
import { isComputedVisibleElement } from '../src/core/dom/visible';
import { buildPageSnapshot, serializePageSnapshotToMarkdown } from '../src/modules/page-snapshot-exporter/module.entry';

const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const visible = (element: HTMLElement) => isComputedVisibleElement(element, '[id^="nsp-"], [data-nsp-workbench-host]');
const hiddenStates = ['hidden', 'aria-hidden="true"', 'style="display:none"', 'style="visibility:hidden"', 'style="visibility:collapse"', 'class="css-hidden"'];
const capture = () => buildPageSnapshot(document, url, '2026-10-22T00:00:00.000Z', url);

describe('Snapshot table visible-text policy', () => {
  beforeEach(() => {
    document.head.innerHTML = '<style>.css-hidden { display:none }</style>';
    document.body.innerHTML = '';
  });
  afterEach(() => { document.documentElement.innerHTML = '<head></head><body></body>'; });

  it.each(hiddenStates)('excludes hidden row/descendant/caption/header text from the actual snapshot (%s)', state => {
    document.body.innerHTML = `<table aria-label="Fallback">
      <caption>Visible caption <span ${state}>CAPTION_MARKER</span><span id="nsp-caption">OWNED_CAPTION</span></caption>
      <thead><tr><th>Public<span ${state}>HEADER_MARKER</span><span id="nsp-header">OWNED_HEADER</span></th><th>Info</th></tr></thead>
      <tbody><tr ${state}><td>ROW_MARKER</td><td>Hidden row</td></tr>
      <tr><td>Visible<span ${state}>CELL_MARKER</span><span data-nsp-workbench-host>OWNED_CELL</span><script>EXECUTABLE_MARKER</script><table><tr><td>NESTED_MARKER</td></tr></table> tail</td><td>Adjacent</td></tr></tbody></table>`;
    const snapshot = capture();
    expect(snapshot.tables).toHaveLength(1);
    expect(snapshot.tables[0]).toMatchObject({ caption: 'Visible caption', headers: ['Public', 'Info'], rows: [['Visible tail', 'Adjacent']] });
    const output = JSON.stringify(snapshot.tables) + serializePageSnapshotToMarkdown(snapshot).split('## Tables')[1];
    for (const marker of ['CAPTION_MARKER', 'HEADER_MARKER', 'ROW_MARKER', 'CELL_MARKER', 'OWNED_CAPTION', 'OWNED_HEADER', 'OWNED_CELL', 'EXECUTABLE_MARKER', 'NESTED_MARKER']) expect(output).not.toContain(marker);
  });

  it.each(['', 'hidden'])('keeps an empty/hidden middle header slot aligned with a recognized sensitive third column (%s)', state => {
    document.body.innerHTML = `<table><thead><tr><th>Public</th><th ${state}>${state ? 'HIDDEN_SLOT' : ''}</th><th>Authorization</th></tr></thead>
      <tbody><tr><td>Public value</td><td>Middle value</td><td>SYNTHETIC_REDACT_ME</td></tr></tbody></table>`;
    const snapshot = capture();
    expect(snapshot.tables[0].headers).toEqual(['Public', 'Column 2', 'Authorization']);
    expect(snapshot.tables[0].rows).toEqual([['Public value', 'Middle value', '[redacted]']]);
    expect(snapshot.capture.sensitiveValuesRedacted).toBe(1);
    expect(serializePageSnapshotToMarkdown(snapshot).split('## Tables')[1]).not.toContain('SYNTHETIC_REDACT_ME');
  });

  it('preserves the first real data row when the structural header is hidden', () => {
    document.body.innerHTML = '<table><thead hidden><tr><th>HIDDEN_HEADER</th><th>HIDDEN_OTHER</th></tr></thead><tbody><tr><td>First</td><td>Kept</td></tr><tr><td>Second</td><td>Also kept</td></tr></tbody></table>';
    const snapshot = capture();
    expect(snapshot.tables[0].headers).toEqual(['Column 1', 'Column 2']);
    expect(snapshot.tables[0].rows).toEqual([['First', 'Kept'], ['Second', 'Also kept']]);
  });

  it('masks a hidden middle cell without shifting the visible cell after it', () => {
    document.body.innerHTML = '<table><tr><th>First</th><th>Middle</th><th>Last</th></tr><tr><td>A</td><td hidden>HIDDEN_CELL</td><td>C</td></tr></table>';
    expect(capture().tables[0].rows).toEqual([['A', '', 'C']]);
  });

  it.each(['caption', 'heading'])('does not use an invisible %s as the table caption', source => {
    document.body.innerHTML = `${source === 'heading' ? '<h2 class="css-hidden">HIDDEN_CAPTION</h2>' : ''}<table>${source === 'caption' ? '<caption hidden>HIDDEN_CAPTION</caption>' : ''}<tr><td>Visible</td></tr></table>`;
    expect(capture().tables[0].caption).toBe('table-1');
  });

  it('does not let hidden rows consume the opted-in maxRows budget', () => {
    document.body.innerHTML = '<table><tr><th>Column</th></tr><tr hidden><td>HIDDEN_ROW</td></tr><tr><td>Visible one</td></tr><tr><td>Visible two</td></tr></table>';
    expect(snapshotDomTable(document.querySelector('table')!, 0, { maxRows: 1, isVisible: visible }).rows).toEqual([['Visible one']]);
  });

  it('uses the first visible TD row for fallback width instead of losing later visible columns', () => {
    document.body.innerHTML = '<table><tr hidden><td>HIDDEN_ROW</td></tr><tr><td>Alpha</td><td>Beta</td><td>Gamma</td></tr></table>';
    const snapshot = capture();
    expect(snapshot.tables[0].headers).toEqual(['Column 1', 'Column 2', 'Column 3']);
    expect(snapshot.tables[0].rows).toEqual([['Alpha', 'Beta', 'Gamma']]);
  });

  it('checks computed styles in the original iframe, preserves native nodes/properties/events and plain TD data', () => {
    document.body.innerHTML = '<iframe></iframe>';
    const child = document.querySelector('iframe')!.contentDocument!;
    child.head.innerHTML = '<style>.child-hidden { display:none }</style>';
    child.body.innerHTML = '<table><tr><td>Alpha<span class="child-hidden">HIDDEN_CHILD</span><span id="nsp-peer">OWNED_CHILD</span><input id="native" value="Not text"></td><td>Beta</td></tr><tr><td>Gamma</td><td>Delta</td></tr></table>';
    const input = child.getElementById('native') as HTMLInputElement;
    input.value = 'Current property preserved';
    let events = 0;
    input.addEventListener('input', () => events++);
    input.addEventListener('change', () => events++);
    input.focus();
    const html = child.body.innerHTML;
    const table = child.querySelector('table')!;
    const result = snapshotDomTable(table, 0, { isVisible: visible });
    expect(result.headers).toEqual(['Column 1', 'Column 2']);
    expect(result.rows).toEqual([['Alpha', 'Beta'], ['Gamma', 'Delta']]);
    expect(child.body.innerHTML).toBe(html);
    expect(child.getElementById('native')).toBe(input);
    expect(input.value).toBe('Current property preserved');
    expect(child.activeElement).toBe(input);
    expect(events).toBe(0);
  });

  it('retains callback-absent raw-reader semantics and all plain TD first-row data', () => {
    document.body.innerHTML = '<table><caption>Raw caption<span hidden> RAW</span></caption><tr><td>Alpha</td><td>Beta</td></tr><tr hidden><td>Raw hidden</td><td>Kept by raw policy</td></tr></table>';
    expect(snapshotDomTable(document.querySelector('table')!)).toEqual({
      caption: 'Raw caption RAW', headers: ['Column 1', 'Column 2'], rows: [['Alpha', 'Beta'], ['Raw hidden', 'Kept by raw policy']],
    });
  });

  it.each([undefined, visible])('keeps invalid row budgets fail-closed with or without visibility (%s)', isVisible => {
    document.body.innerHTML = '<table><tr><td>Must not capture with an invalid budget</td></tr></table>';
    expect(snapshotDomTable(document.querySelector('table')!, 0, { maxRows: Number.NaN, isVisible }).rows).toEqual([]);
  });
});
