// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { serializeWorksheetsToXlsx, XLSX_MIME_TYPE } from '../src/core/export/xlsx';

const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

function parseXml(source: string): Document {
  const parsed = new DOMParser().parseFromString(source, 'application/xml');
  expect(parsed.getElementsByTagName('parsererror')).toHaveLength(0);
  return parsed;
}

async function unzipXml(bytes: Uint8Array, path: string): Promise<{ source: string; parsed: Document }> {
  // Decode the actual ZIP entry and verify CRCs, not a text view over ZIP bytes.
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const entry = zip.file(path);
  expect(entry).not.toBeNull();
  const source = await entry!.async('string');
  return { source, parsed: parseXml(source) };
}

function cellText(parsed: Document): string[] {
  return Array.from(parsed.getElementsByTagNameNS(SHEET_NS, 'c'), (cell) => {
    expect(cell.getAttribute('t')).toBe('inlineStr');
    expect(cell.getElementsByTagNameNS(SHEET_NS, 'f')).toHaveLength(0);
    return cell.getElementsByTagNameNS(SHEET_NS, 't')[0]?.textContent ?? '';
  });
}

describe('XLSX observed text integrity in real archive entries', () => {
  it('writes frozen headers, a filter past Z and bounded Unicode widths in schema order', async () => {
    const headers = Array.from({ length: 28 }, (_, index) => `Column ${index + 1}`);
    const row = ['🦝'.repeat(12), '𠀋'.repeat(70), 'short\n' + 'é'.repeat(18), ...Array(25).fill('x')];
    const bytes = serializeWorksheetsToXlsx('Layout', [{ name: 'Data', headers, rows: [row] }]);
    const { parsed } = await unzipXml(bytes, 'xl/worksheets/sheet1.xml');
    const tag = (name: string) => parsed.getElementsByTagNameNS(SHEET_NS, name);
    expect(tag('pane')[0].getAttribute('ySplit')).toBe('1');
    expect(tag('pane')[0].getAttribute('topLeftCell')).toBe('A2');
    expect(tag('pane')[0].getAttribute('state')).toBe('frozen');
    expect(tag('selection')[0].getAttribute('pane')).toBe('bottomLeft');
    expect(tag('selection')[0].getAttribute('sqref')).toBe('A2');
    expect(tag('autoFilter')[0].getAttribute('ref')).toBe('A1:AB2');
    expect(Array.from(tag('col')).map(col => Number(col.getAttribute('width')))).toEqual([14, 60, 20, ...Array(25).fill(11).map((_, i) => i < 6 ? 10 : 11)]);
    expect(Array.from(tag('col')).every(col => col.getAttribute('customWidth') === '1' && !col.hasAttribute('bestFit'))).toBe(true);
    expect(Array.from(parsed.documentElement.children).map(node => node.localName)).toEqual([
      'dimension', 'sheetViews', 'cols', 'sheetData', 'autoFilter', 'pageMargins',
    ]);
    expect(cellText(parsed)).toEqual([...headers, ...row]);
  });

  it('supports per-sheet opt-out, headers only and empty sheets without invalid filter ranges', async () => {
    const bytes = serializeWorksheetsToXlsx('Sheets', [
      { name: 'Header only', headers: ['É'], rows: [] },
      { name: 'Empty', headers: [], rows: [] },
      { name: 'Metadata', headers: ['Property', 'Value'], rows: [['Rows', '1']], options: {
        enableFreezeHeader: false, autoFilter: false, autoFitColumns: false, applyHeaderStyle: false,
      } },
    ]);
    const first = (await unzipXml(bytes, 'xl/worksheets/sheet1.xml')).parsed;
    expect(first.getElementsByTagName('autoFilter')[0].getAttribute('ref')).toBe('A1:A1');
    for (const index of [2, 3]) {
      const sheet = (await unzipXml(bytes, `xl/worksheets/sheet${index}.xml`)).parsed;
      for (const tag of ['pane', 'autoFilter', 'cols']) expect(sheet.getElementsByTagName(tag)).toHaveLength(0);
    }
    expect((await JSZip.loadAsync(bytes)).file('xl/styles.xml')).toBeNull();
  });

  it('registers header styling and applies it only to the opted-in header cells', async () => {
    const bytes = serializeWorksheetsToXlsx('Style', [
      { name: 'Styled', headers: ['Header'], rows: [['=1+2']], options: { applyHeaderStyle: true } },
      { name: 'Plain', headers: ['Header'], rows: [['Other']] },
    ]);
    const styled = (await unzipXml(bytes, 'xl/worksheets/sheet1.xml')).parsed;
    expect(Array.from(styled.getElementsByTagName('c')).map(cell => cell.getAttribute('s'))).toEqual(['1', null]);
    expect(cellText(styled)).toEqual(['Header', '=1+2']);
    const plain = (await unzipXml(bytes, 'xl/worksheets/sheet2.xml')).parsed;
    expect(Array.from(plain.getElementsByTagName('c')).every(cell => !cell.hasAttribute('s'))).toBe(true);
    const styles = (await unzipXml(bytes, 'xl/styles.xml')).parsed;
    expect(styles.getElementsByTagName('cellXfs')[0].children).toHaveLength(2);
    expect(styles.getElementsByTagName('fonts')[0].children[1].getElementsByTagName('b')).toHaveLength(1);
    const rels = (await unzipXml(bytes, 'xl/_rels/workbook.xml.rels')).parsed;
    expect(Array.from(rels.getElementsByTagName('Relationship')).find(rel => rel.getAttribute('Target') === 'styles.xml')?.getAttribute('Type')).toMatch(/\/styles$/);
    const types = (await unzipXml(bytes, '[Content_Types].xml')).parsed;
    expect(Array.from(types.getElementsByTagName('Override')).some(type => type.getAttribute('PartName') === '/xl/styles.xml')).toBe(true);
  });
  it('round-trips FR/EN, astral characters and XML metacharacters without changing dimensions', async () => {
    const name = 'FR & EN 🦝 𠀋';
    const title = 'État "FR" & <EN> — 🦝 𠀋';
    const headers = ['Libellé 🦝 𠀋', 'Amount " & < > \''];
    const rows = [
      ['L’été — crème brûlée 🦝 𠀋', 'English "quoted" <tag> & apostrophe \''],
      ['日本語 𠀋 𰀀 — 𝄞 🧾', 'exact\tspacing\nretained'],
    ];
    const bytes = serializeWorksheetsToXlsx(title, [{ name, headers, rows }]);
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
    for (const entry of Object.values(zip.files).filter((entry) => /\.(?:xml|rels)$/.test(entry.name))) {
      parseXml(await entry.async('string'));
    }
    const worksheet = await unzipXml(bytes, 'xl/worksheets/sheet1.xml');
    expect(worksheet.parsed.documentElement.namespaceURI).toBe(SHEET_NS);
    expect(cellText(worksheet.parsed)).toEqual([...headers, ...rows.flat()]);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'row')).toHaveLength(3);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'c')).toHaveLength(6);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'dimension')[0].getAttribute('ref')).toBe('A1:B3');
    expect(worksheet.source).toContain('&amp;');
    expect(worksheet.source).toContain('&lt;');
    expect(worksheet.source).toContain('&gt;');
    expect(worksheet.source).toContain('&quot;');
    expect(worksheet.source).toContain('&apos;');
    const workbook = await unzipXml(bytes, 'xl/workbook.xml');
    expect(workbook.parsed.getElementsByTagNameNS(SHEET_NS, 'sheet')[0].getAttribute('name')).toBe(name);
    const core = await unzipXml(bytes, 'docProps/core.xml');
    expect(core.parsed.documentElement.getAttribute('xmlns:dc')).toBe('http://purl.org/dc/elements/1.1/');
    expect(core.parsed.getElementsByTagName('dc:title')[0].textContent).toBe(title);
    expect(XLSX_MIME_TYPE).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  });

  it('removes forbidden controls and lone surrogates, preserving valid XML code point boundaries', async () => {
    const forbiddenControls = Array.from({ length: 32 }, (_, index) => index)
      .filter((code) => code !== 9 && code !== 10 && code !== 13)
      .map((code) => String.fromCharCode(code)).join('');
    const valid = '\u0020\ud7ff\ue000\ufffd\u{10000}\u{1f99d}\u{2000b}\u{10ffff}';
    const contaminated = 'left' + forbiddenControls + '\ufffe\uffff\ud800X\udfff' + valid + 'right';
    const bytes = serializeWorksheetsToXlsx('Integrity', [{ name: 'Integrity', headers: ['Value'], rows: [[contaminated]] }]);
    const worksheet = await unzipXml(bytes, 'xl/worksheets/sheet1.xml');
    expect(cellText(worksheet.parsed)).toEqual(['Value', 'leftX' + valid + 'right']);
    expect(worksheet.source).not.toContain('\ufffdX');
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'row')).toHaveLength(2);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'c')).toHaveLength(2);
  });

  it('retains permitted whitespace in the actual UTF-8 XML entry', async () => {
    const value = 'A\tB\nC\rD';
    const bytes = serializeWorksheetsToXlsx('Whitespace', [{ name: 'Whitespace', headers: ['Text'], rows: [[value]] }]);
    const worksheet = await unzipXml(bytes, 'xl/worksheets/sheet1.xml');
    // XML readers may normalize literal CR; the serializer must still preserve the permitted input code point.
    expect(worksheet.source).toContain(value);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'c')).toHaveLength(2);
  });

  it('keeps formula-like and markup-like user strings as inline text cells', async () => {
    const values = ['=1+1', '+SUM(A1:A2)', '-2+3', '@SUM(A1:A2)', '\'="<script>&"'];
    const bytes = serializeWorksheetsToXlsx('Strings', [{ name: 'Strings', headers: ['Input'], rows: values.map((value) => [value]) }]);
    const worksheet = await unzipXml(bytes, 'xl/worksheets/sheet1.xml');
    expect(cellText(worksheet.parsed)).toEqual(['Input', ...values]);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'f')).toHaveLength(0);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'c')).toHaveLength(values.length + 1);
    expect(worksheet.parsed.getElementsByTagNameNS(SHEET_NS, 'dimension')[0].getAttribute('ref')).toBe('A1:A6');
  });
});
