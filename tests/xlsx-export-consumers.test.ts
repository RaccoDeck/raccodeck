// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { serializeTablesToXlsx } from '../src/core/netsuite/dom-tables';
import { buildSavedSearchResultExport, serializeSavedSearchRowsToXlsx } from '../src/core/netsuite/search-results';
import { serializeSuiteQlRowsToXlsx } from '../src/modules/suiteql-scratchpad-readonly/module.entry';

async function worksheet(bytes: Uint8Array, index = 1) {
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  return new DOMParser().parseFromString(await zip.file(`xl/worksheets/sheet${index}.xml`)!.async('string'), 'application/xml');
}

describe('shared XLSX defaults through existing consumers', () => {
  it('preserves observed text and applies presentation through the individual visible-table adapter', async () => {
    const sheet = await worksheet(serializeTablesToXlsx([{ caption: 'Data', headers: ['Memo'], rows: [['=1+2'], ['É🦝']] }]));
    expect(Array.from(sheet.querySelectorAll('c t')).map(cell => cell.textContent)).toEqual(['Memo', '=1+2', 'É🦝']);
    expect(sheet.querySelector('autoFilter')!.getAttribute('ref')).toBe('A1:A3');
    expect(sheet.querySelector('pane')).not.toBeNull(); expect(sheet.querySelector('col')).not.toBeNull();
    expect(sheet.querySelector('f')).toBeNull();
  });

  it('keeps the Saved Search adapter and metadata text intact', async () => {
    const doc = document.implementation.createHTMLDocument();
    doc.body.innerHTML = '<table id="div__body"><tr><th>Memo</th></tr><tr><td>É🦝</td></tr></table>';
    const report = buildSavedSearchResultExport('https://fixture.app.netsuite.com/app/common/search/adhocsearchresults.nl', doc);
    const bytes = serializeSavedSearchRowsToXlsx(report);
    const sheet = await worksheet(bytes);
    expect(sheet.querySelector('autoFilter')!.getAttribute('ref')).toBe('A1:A2');
    expect(sheet.querySelector('pane')).not.toBeNull();
    expect(Array.from(sheet.querySelectorAll('c t')).map(cell => cell.textContent)).toEqual(['Memo', 'É🦝']);
    const metadata = await worksheet(bytes, 2);
    expect(metadata.documentElement.textContent).toContain('Visible rows');
    expect(metadata.querySelector('f')).toBeNull();
  });

  it('keeps SuiteQL data as text and omits panes/filters for an empty query result', async () => {
    const sheet = await worksheet(serializeSuiteQlRowsToXlsx([{ memo: '=1+2', count: 3, other: null }]));
    expect(Array.from(sheet.querySelectorAll('c t')).map(cell => cell.textContent)).toEqual(['memo', 'count', 'other', '=1+2', '3', '']);
    expect(sheet.querySelector('autoFilter')!.getAttribute('ref')).toBe('A1:C2');
    expect(sheet.querySelector('f')).toBeNull();
    const empty = await worksheet(serializeSuiteQlRowsToXlsx([]));
    expect(empty.querySelectorAll('pane, autoFilter, cols')).toHaveLength(0);
  });
});
