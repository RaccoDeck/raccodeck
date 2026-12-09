// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Window } from 'happy-dom';
import { copyTableToClipboard, serializeClipboardTable } from '../src/core/export/table-clipboard';
import { beginExportCopy, getPendingExportCopy, waitForExportCopy } from '../src/core/export/clipboard-write';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('dual-format clipboard snapshot', () => {
  it('quotes TSV and escapes HTML with formula protection in headers and every cell', () => {
    const headers = ['=Header', 'Details', 'Missing'];
    const rows = [[' \t=1+2', '<script>x</script> & "quoted"\nÉ🦝'], ['+2', 'a\tb'], ['-3', '@4', 'Extra']];
    const result = serializeClipboardTable({ headers, rows });
    expect(result.text).toBe("'=Header\tDetails\tMissing\r\n\"' \t=1+2\"\t\"<script>x</script> & \"\"quoted\"\"\nÉ🦝\"\t\r\n'+2\t\"a\tb\"\t\r\n'-3\t'@4\tExtra");
    const html = new DOMParser().parseFromString(result.html, 'text/html');
    expect(html.querySelectorAll('script, a, style')).toHaveLength(0);
    expect(html.querySelectorAll('th[scope="col"]')).toHaveLength(3);
    expect(Array.from(html.querySelectorAll('th,td')).map(cell => cell.textContent)).toEqual([
      "'=Header", 'Details', 'Missing', "' \t=1+2", '<script>x</script> & "quoted"\nÉ🦝', '', "'+2", 'a\tb', '', "'-3", "'@4", 'Extra',
    ]);
    expect(result.html).toContain('&lt;script&gt;');
  });

  it('writes one item with two owner-window blobs and never reads or falls back', async () => {
    const owner = new Window();
    try {
      const doc = owner.document as unknown as Document;
      const items: Record<string, Blob>[] = [];
      class Item { constructor(data: Record<string, Blob>) { items.push(data); } }
      Object.defineProperty(owner, 'ClipboardItem', { configurable: true, value: Item });
      const write = vi.fn(async () => undefined), writeText = vi.fn(), read = vi.fn();
      Object.defineProperty(owner.navigator, 'clipboard', { configurable: true, value: { write, writeText, read } });
      await copyTableToClipboard({ headers: ['É'], rows: [['=1']] }, doc);
      expect(write).toHaveBeenCalledExactlyOnceWith([expect.any(Item)]);
      expect(items).toHaveLength(1);
      expect(Object.keys(items[0])).toEqual(['text/plain', 'text/html']);
      expect(await items[0]['text/plain'].text()).toBe("É\r\n'=1");
      expect(await items[0]['text/html'].text()).toContain('&#39;=1');
      expect(writeText).not.toHaveBeenCalled(); expect(read).not.toHaveBeenCalled();
      Object.defineProperty(owner, 'ClipboardItem', { value: undefined });
      await expect(copyTableToClipboard({ headers: [], rows: [] }, doc)).rejects.toThrow('unavailable');
      expect(write).toHaveBeenCalledOnce(); expect(writeText).not.toHaveBeenCalled();
    } finally { await owner.happyDOM.close(); }
  });

  it.each(['resolve', 'reject'] as const)('holds a native reservation after timeout/abort until %s and permits an independent document', async outcome => {
    vi.useFakeTimers();
    let resolve!: () => void, reject!: (error: Error) => void;
    const native = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    const pending = beginExportCopy(document, () => native)!;
    const signal = new AbortController();
    const wait = waitForExportCopy(pending.completion, document, signal.signal).catch(() => 'ended');
    await vi.advanceTimersByTimeAsync(5001);
    expect(await wait).toBe('ended'); signal.abort();
    const duplicate = vi.fn(async () => undefined);
    expect(beginExportCopy(document, duplicate)).toBeUndefined(); expect(duplicate).not.toHaveBeenCalled();
    const other = document.implementation.createHTMLDocument();
    expect(beginExportCopy(other, duplicate)).toBeDefined(); await Promise.resolve();
    expect(duplicate).toHaveBeenCalledOnce();
    if (outcome === 'resolve') resolve(); else reject(Error('late rejection'));
    await Promise.resolve();
    expect(getPendingExportCopy(document)).toBeUndefined();
    expect(beginExportCopy(document, duplicate)).toBeDefined(); await Promise.resolve();
    expect(duplicate).toHaveBeenCalledTimes(2); expect(vi.getTimerCount()).toBe(0);
  });
});
