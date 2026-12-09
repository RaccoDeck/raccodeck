import { serializeRowsToTsv } from './google-sheets-stream';
import { neutralizeSpreadsheetFormulaValue } from '../netsuite/dom-tables';

export interface ClipboardTable {
  headers: readonly string[];
  rows: readonly (readonly string[])[];
}

function escapeCell(value: string): string {
  return neutralizeSpreadsheetFormulaValue(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Both formats describe exactly the same rectangular captured snapshot. */
export function serializeClipboardTable(table: ClipboardTable): { text: string; html: string } {
  const rows = table.rows.map(row => table.headers.map((_, index) => row[index] ?? ''));
  return {
    text: serializeRowsToTsv(table.headers, rows),
    html: '<table><thead><tr>' + table.headers.map(header => `<th scope="col">${escapeCell(header)}</th>`).join('')
      + '</tr></thead><tbody>' + rows.map(row => '<tr>' + row.map(value => `<td>${escapeCell(value)}</td>`).join('') + '</tr>').join('')
      + '</tbody></table>',
  };
}

/** No fallback: a successful result means both representations were accepted. */
export async function copyTableToClipboard(table: ClipboardTable, doc: Document): Promise<void> {
  const view = doc.defaultView as (Window & typeof globalThis) | null;
  if (!view?.ClipboardItem || !view.navigator.clipboard?.write) throw new Error('Rich clipboard is unavailable.');
  const payload = serializeClipboardTable(table);
  const item = new view.ClipboardItem({
    'text/plain': new view.Blob([payload.text], { type: 'text/plain' }),
    'text/html': new view.Blob([payload.html], { type: 'text/html' }),
  });
  await view.navigator.clipboard.write([item]);
}
