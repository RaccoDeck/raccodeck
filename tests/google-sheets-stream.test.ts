// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import {
  appendGoogleSheetsButton,
  GOOGLE_SHEETS_NEW_URL,
  serializeCellForTsv,
  serializeRowsToTsv,
  streamToGoogleSheets,
} from '../src/core/export/google-sheets-stream';

describe('google-sheets-stream', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  it('serializes single cells for TSV with appropriate quoting when necessary', () => {
    expect(serializeCellForTsv('Simple')).toBe('Simple');
    expect(serializeCellForTsv(12345)).toBe('12345');
    expect(serializeCellForTsv(null)).toBe('');
    expect(serializeCellForTsv(undefined)).toBe('');

    // Cells containing tabs, quotes, or newlines must be quoted
    expect(serializeCellForTsv('Hello\tWorld')).toBe('"Hello\tWorld"');
    expect(serializeCellForTsv('Line1\nLine2')).toBe('"Line1\nLine2"');
    expect(serializeCellForTsv('Item "Special"')).toBe('"Item ""Special"""');
  });

  it('serializes 2D tables into tab-delimited text', () => {
    const headers = ['ID', 'Entity Name', 'Amount'];
    const rows = [
      ['101', 'Acme Corp', 1500.5],
      ['102', 'Global "Tech"\tLLC', 2700],
    ];

    const tsv = serializeRowsToTsv(headers, rows);
    const lines = tsv.split('\r\n');

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('ID\tEntity Name\tAmount');
    expect(lines[1]).toBe('101\tAcme Corp\t1500.5');
    expect(lines[2]).toBe('102\t"Global ""Tech""\tLLC"\t2700');
  });

  it('writes to clipboard and opens Google Sheets in a new tab', async () => {
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    const openSpy = vi.fn();

    const mockWindow = {
      document,
      navigator: {
        clipboard: {
          writeText: writeTextSpy,
        },
      },
      open: openSpy,
    } as unknown as Window;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: writeTextSpy } });

    const result = await streamToGoogleSheets({
      headers: ['Item', 'Qty'],
      rows: [['Widget A', 10], ['Widget B', 25]],
      targetWindow: mockWindow,
    });

    expect(result.success).toBe(true);
    expect(result.rowCount).toBe(2);
    expect(result.copiedBytes).toBeGreaterThan(0);

    expect(writeTextSpy).toHaveBeenCalledTimes(1);
    expect(writeTextSpy).toHaveBeenCalledWith('Item\tQty\r\nWidget A\t10\r\nWidget B\t25');

    expect(openSpy).toHaveBeenCalledWith(
      GOOGLE_SHEETS_NEW_URL,
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('renders Redwood-styled button with vector SVG icon and handles clicks', async () => {
    const container = document.createElement('div');
    document.body.append(container);

    const getData = vi.fn().mockReturnValue({
      headers: ['Column 1', 'Column 2'],
      rows: [['Val A', 'Val B']],
    });

    const button = appendGoogleSheetsButton(container, getData);
    expect(button.className).toContain('nsp-google-sheets-btn');
    expect(button.textContent).toContain('Copy for Google Sheets');

    const icon = button.querySelector('svg[data-nsp-icon]');
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute('data-nsp-icon')).toBe('external-link');

    // Spy on clipboard and window.open
    const writeTextSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: writeTextSpy,
      },
      configurable: true,
    });
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    button.click();
    expect(getData).toHaveBeenCalled();

    await vi.waitFor(() => expect(button.disabled).toBe(false));
    expect(writeTextSpy).toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledWith(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer');
  });

  it.each(['=IMPORTXML("https://example.invalid", "//x")', '+cmd', '-12', '@SUM(A1)', ' \t=1'])('neutralizes spreadsheet formulas: %s', (value) => {
    const serialized = serializeCellForTsv(value);
    expect(serialized.replace(/^"/, '').startsWith("'")).toBe(true);
  });

  it('fails closed on missing or rejected clipboard and does not open a sheet', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    for (const clipboard of [undefined, { writeText: vi.fn().mockRejectedValue(new Error('denied')) }]) {
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
      expect(await streamToGoogleSheets({ headers: ['x'], rows: [['y']], targetWindow: window }))
        .toMatchObject({ success: false, reason: 'clipboard', copiedBytes: 0 });
    }
    expect(open).not.toHaveBeenCalled();
  });

  it('counts UTF-8 bytes and never places exported data or title in the URL', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const result = await streamToGoogleSheets({ headers: ['É'], rows: [['à']], sheetTitle: 'private', targetWindow: window });
    expect(result.copiedBytes).toBe(new TextEncoder().encode('É\r\nà').byteLength);
    expect(open).toHaveBeenCalledWith(GOOGLE_SHEETS_NEW_URL, '_blank', 'noopener,noreferrer');
  });

  it('does not announce success before completion, and ignores repeated clicks and late completion after disposal', async () => {
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const scope = new LifecycleScope();
    const button = appendGoogleSheetsButton(document.body, () => ({ headers: ['x'], rows: [['y']] }), false, undefined, { scope });
    button.click(); button.click();
    expect(button.disabled).toBe(true);
    expect(document.body.textContent).not.toContain('Copied.');
    expect(writeText).toHaveBeenCalledTimes(1);
    await scope.dispose();
    finish();
    await Promise.resolve(); await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(button.disabled).toBe(true);
  });

  it('bounds a stuck clipboard request but reserves native writes until actual settlement', async () => {
    vi.useFakeTimers();
    let finish!: () => void;
    const writeText = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const button = appendGoogleSheetsButton(document.body, () => ({ headers: ['x'], rows: [['y']] }));
    button.click();
    await vi.advanceTimersByTimeAsync(5001);
    expect(button.disabled).toBe(false);
    expect(document.body.textContent).toContain('Copy failed');
    expect(open).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    button.click(); await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledOnce();
    finish(); await vi.advanceTimersByTimeAsync(0);
    expect(open).not.toHaveBeenCalled();
    writeText.mockResolvedValue(undefined);
    button.click(); await vi.advanceTimersByTimeAsync(0);
    expect(writeText).toHaveBeenCalledTimes(2); expect(open).toHaveBeenCalledOnce();
  });
});
