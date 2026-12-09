import type { ExcelHtmlWorksheet } from './excel-html';

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface XlsxWorksheetOptions {
  /** Presentation only: every cell remains observed text, never a formula. */
  applyHeaderStyle?: boolean;
  enableFreezeHeader?: boolean;
  autoFitColumns?: boolean;
  autoFilter?: boolean;
}

export interface XlsxWorksheet extends ExcelHtmlWorksheet {
  options?: XlsxWorksheetOptions;
}

// Character-count approximation, not Excel's font-dependent AutoFit.
const MIN_COLUMN_WIDTH = 10;
const MAX_COLUMN_WIDTH = 60;

function columnWidthsXml(rows: readonly (readonly string[])[], columnCount: number): string {
  const widths = Array<number>(columnCount).fill(MIN_COLUMN_WIDTH);
  for (const row of rows) {
    row.forEach((value, index) => {
      if (widths[index] >= MAX_COLUMN_WIDTH) return;
      let longest = 0, line = 0;
      // Iterate Unicode code points (including astral characters), not UTF-16 units.
      for (const character of value) {
        if (character === '\r' || character === '\n') { longest = Math.max(longest, line); line = 0; }
        else line += character === '\t' ? 4 : 1;
        if (line + 2 >= MAX_COLUMN_WIDTH) break;
      }
      widths[index] = Math.min(MAX_COLUMN_WIDTH, Math.max(widths[index], longest + 2, line + 2));
    });
  }
  return `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`;
}

const encoder = new TextEncoder();
let crcTable: Uint32Array | undefined;

function escapeXml(value: string | number | undefined): string {
  return String(value ?? '')
    // XML 1.0 Char ranges, evaluated as code points so valid surrogate pairs survive.
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeWorksheetName(name: string, index: number): string {
  const normalized = name.replace(/[\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31);
  return normalized || `Sheet ${index + 1}`;
}

function uniqueWorksheetNames(worksheets: readonly ExcelHtmlWorksheet[]): string[] {
  const used = new Set<string>();
  return worksheets.map((worksheet, index) => {
    const base = normalizeWorksheetName(worksheet.name, index);
    let candidate = base;
    let counter = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = ` (${counter})`;
      candidate = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
      counter += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

function columnName(index: number): string {
  let value = index + 1;
  let name = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    value = Math.floor((value - 1) / 26);
  }
  return name;
}

function worksheetToXml(worksheet: XlsxWorksheet, index: number, name: string): string {
  const headers = worksheet.headers.length
    ? worksheet.headers
    : worksheet.rows[0]?.map((_, columnIndex) => `Column ${columnIndex + 1}`) ?? [];
  const rows = headers.length ? [headers, ...worksheet.rows] : worksheet.rows;
  const maxColumns = worksheet.rows.reduce((count, row) => Math.max(count, row.length), Math.max(headers.length, 1));
  const maxRows = Math.max(rows.length, 1);
  const dimension = `A1:${columnName(maxColumns - 1)}${maxRows}`;
  const sheetRows = rows.map((row, rowIndex) => {
    const rowNumber = rowIndex + 1;
    const cells = Array.from({ length: maxColumns }, (_, columnIndex) => {
      const reference = `${columnName(columnIndex)}${rowNumber}`;
      const style = rowIndex === 0 && headers.length && worksheet.options?.applyHeaderStyle ? ' s="1"' : '';
      return `<c r="${reference}" t="inlineStr"${style}><is><t xml:space="preserve">${escapeXml(row[columnIndex])}</t></is></c>`;
    }).join('');
    return `<row r="${rowNumber}">${cells}</row>`;
  }).join('');

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<dimension ref="${dimension}"/>`,
    headers.length && worksheet.options?.enableFreezeHeader !== false
      ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>'
      : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>',
    rows.length && worksheet.options?.autoFitColumns !== false ? columnWidthsXml(rows, maxColumns) : '',
    `<sheetData>${sheetRows}</sheetData>`,
    headers.length && worksheet.options?.autoFilter !== false ? `<autoFilter ref="${dimension}"/>` : '',
    `<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/>`,
    `<!-- ${escapeXml(name || `Sheet ${index + 1}`)} -->`,
    '</worksheet>',
  ].join('');
}

function contentTypesXml(sheetCount: number, styled: boolean): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    styled ? '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' : '',
    ...Array.from({ length: sheetCount }, (_, index) =>
      `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    ),
    '</Types>',
  ].join('');
}

function rootRelationshipsXml(): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    '</Relationships>',
  ].join('');
}

function workbookXml(sheetNames: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheets>',
    ...sheetNames.map((name, index) => `<sheet name="${escapeXml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`),
    '</sheets>',
    '</workbook>',
  ].join('');
}

function workbookRelationshipsXml(sheetCount: number, styled: boolean): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...Array.from({ length: sheetCount }, (_, index) =>
      `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
    ),
    styled ? `<Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` : '',
    '</Relationships>',
  ].join('');
}

function stylesXml(): string {
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9E7E3"/><bgColor indexed="64"/></patternFill></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}

function corePropertiesXml(title: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    `<dc:title>${escapeXml(title)}</dc:title>`,
    '<dc:creator>RaccoDeck</dc:creator>',
    '<cp:lastModifiedBy>RaccoDeck</cp:lastModifiedBy>',
    '<dcterms:created xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:created>',
    '<dcterms:modified xsi:type="dcterms:W3CDTF">2026-01-01T00:00:00Z</dcterms:modified>',
    '</cp:coreProperties>',
  ].join('');
}

function appPropertiesXml(sheetNames: readonly string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">',
    '<Application>RaccoDeck</Application>',
    `<TitlesOfParts><vt:vector size="${sheetNames.length}" baseType="lpstr">`,
    ...sheetNames.map((name) => `<vt:lpstr>${escapeXml(name)}</vt:lpstr>`),
    '</vt:vector></TitlesOfParts>',
    '</Properties>',
  ].join('');
}

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  crcTable = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    crcTable[index] = value >>> 0;
  }
  return crcTable;
}

function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(): number {
  return 0;
}

function dosDate(): number {
  return ((2026 - 1980) << 9) | (1 << 5) | 1;
}

function writeUint16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

interface ZipEntry {
  crc: number;
  data: Uint8Array;
  localHeaderOffset: number;
  name: Uint8Array;
}

function localHeader(entry: ZipEntry): Uint8Array {
  const header = new Uint8Array(30);
  const view = new DataView(header.buffer);
  writeUint32(view, 0, 0x04034b50);
  writeUint16(view, 4, 20);
  writeUint16(view, 6, 0x0800);
  writeUint16(view, 8, 0);
  writeUint16(view, 10, dosTime());
  writeUint16(view, 12, dosDate());
  writeUint32(view, 14, entry.crc);
  writeUint32(view, 18, entry.data.length);
  writeUint32(view, 22, entry.data.length);
  writeUint16(view, 26, entry.name.length);
  writeUint16(view, 28, 0);
  return header;
}

function centralDirectoryHeader(entry: ZipEntry): Uint8Array {
  const header = new Uint8Array(46);
  const view = new DataView(header.buffer);
  writeUint32(view, 0, 0x02014b50);
  writeUint16(view, 4, 20);
  writeUint16(view, 6, 20);
  writeUint16(view, 8, 0x0800);
  writeUint16(view, 10, 0);
  writeUint16(view, 12, dosTime());
  writeUint16(view, 14, dosDate());
  writeUint32(view, 16, entry.crc);
  writeUint32(view, 20, entry.data.length);
  writeUint32(view, 24, entry.data.length);
  writeUint16(view, 28, entry.name.length);
  writeUint16(view, 30, 0);
  writeUint16(view, 32, 0);
  writeUint16(view, 34, 0);
  writeUint16(view, 36, 0);
  writeUint32(view, 38, 0);
  writeUint32(view, 42, entry.localHeaderOffset);
  return header;
}

function endOfCentralDirectory(entryCount: number, centralSize: number, centralOffset: number): Uint8Array {
  const header = new Uint8Array(22);
  const view = new DataView(header.buffer);
  writeUint32(view, 0, 0x06054b50);
  writeUint16(view, 4, 0);
  writeUint16(view, 6, 0);
  writeUint16(view, 8, entryCount);
  writeUint16(view, 10, entryCount);
  writeUint32(view, 12, centralSize);
  writeUint32(view, 16, centralOffset);
  writeUint16(view, 20, 0);
  return header;
}

function zipStore(files: readonly { content: string; path: string }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const entries: ZipEntry[] = [];
  let offset = 0;

  for (const file of files) {
    const data = encoder.encode(file.content);
    const name = encoder.encode(file.path);
    const entry: ZipEntry = {
      crc: crc32(data),
      data,
      localHeaderOffset: offset,
      name,
    };
    const header = localHeader(entry);
    parts.push(header, name, data);
    offset += header.length + name.length + data.length;
    entries.push(entry);
  }

  const centralParts = entries.flatMap((entry) => [centralDirectoryHeader(entry), entry.name]);
  const centralDirectory = concat(centralParts);
  const centralOffset = offset;
  parts.push(centralDirectory, endOfCentralDirectory(entries.length, centralDirectory.length, centralOffset));
  return concat(parts);
}

export function serializeWorksheetsToXlsx(title: string, worksheets: readonly XlsxWorksheet[]): Uint8Array {
  const workbookSheets = worksheets.length ? worksheets : [{ headers: [], name: 'Export', rows: [] }];
  const sheetNames = uniqueWorksheetNames(workbookSheets);
  const styled = workbookSheets.some(sheet => sheet.options?.applyHeaderStyle);
  const files = [
    { path: '[Content_Types].xml', content: contentTypesXml(workbookSheets.length, styled) },
    { path: '_rels/.rels', content: rootRelationshipsXml() },
    { path: 'docProps/app.xml', content: appPropertiesXml(sheetNames) },
    { path: 'docProps/core.xml', content: corePropertiesXml(title) },
    { path: 'xl/workbook.xml', content: workbookXml(sheetNames) },
    { path: 'xl/_rels/workbook.xml.rels', content: workbookRelationshipsXml(workbookSheets.length, styled) },
    ...(styled ? [{ path: 'xl/styles.xml', content: stylesXml() }] : []),
    ...workbookSheets.map((worksheet, index) => ({
      path: `xl/worksheets/sheet${index + 1}.xml`,
      content: worksheetToXml(worksheet, index, sheetNames[index]),
    })),
  ];
  return zipStore(files);
}
