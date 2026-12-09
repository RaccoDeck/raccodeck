export interface ExcelHtmlWorksheet {
  headers: readonly string[];
  name: string;
  rows: readonly (readonly string[])[];
}

function escapeHtml(value: string | number | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeWorksheetName(name: string, index: number): string {
  const normalized = name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31);
  return normalized || `Sheet ${index + 1}`;
}

function worksheetToHtml(worksheet: ExcelHtmlWorksheet, index: number): string {
  const headers = worksheet.headers.length
    ? worksheet.headers
    : worksheet.rows[0]?.map((_, columnIndex) => `Column ${columnIndex + 1}`) ?? [];
  const rows = [
    '<table>',
    `<caption>${escapeHtml(normalizeWorksheetName(worksheet.name, index))}</caption>`,
    '<thead><tr>',
    ...headers.map((header) => `<th>${escapeHtml(header)}</th>`),
    '</tr></thead>',
    '<tbody>',
    ...worksheet.rows.map((row) =>
      `<tr>${headers.map((_, columnIndex) => `<td>${escapeHtml(row[columnIndex])}</td>`).join('')}</tr>`
    ),
    '</tbody>',
    '</table>',
  ];
  return rows.join('');
}

export function serializeWorksheetsToExcelHtml(title: string, worksheets: readonly ExcelHtmlWorksheet[]): string {
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(title)}</title>`,
    '<style>table{border-collapse:collapse;margin-bottom:24px;}th,td{border:1px solid #999;padding:4px 6px;mso-number-format:"\\@";}caption{font-weight:bold;margin:0 0 8px;text-align:left;}</style>',
    '</head>',
    '<body>',
    ...worksheets.map(worksheetToHtml),
    '</body>',
    '</html>',
  ].join('');
}
