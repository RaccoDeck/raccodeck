/** Serialize typed spreadsheet cells without interpreting text as a formula.
 * Finite numeric values retain their type; CSV/TSV text uses the same neutralizing
 * prefix as the existing export policy. TSV control characters cannot add cells.
 */
export function serializeSpreadsheetCell(value: string | number, delimiter: ',' | '\t', precision?: number): string {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  let text = numeric && precision !== undefined ? value.toFixed(precision) : String(value);
  if (!numeric && /^\s*[=+\-@]/.test(text)) text = "'" + text;
  if (delimiter === '\t') {
    text = text.replace(/[\t\r\n]+/g, ' ');
    // Quoting is part of TSV parsing too: preserve literal quotes so a quoted
    // text value cannot expose a formula after a spreadsheet removes quotes.
    return text.includes('"') ? `"${text.replace(/"/g, '""')}"` : text;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

export function serializeSpreadsheetRow(values: readonly (string | number)[], delimiter: ',' | '\t', precision?: number): string {
  return values.map(value => serializeSpreadsheetCell(value, delimiter, precision)).join(delimiter);
}
