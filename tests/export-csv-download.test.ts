// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadTextFile } from '../src/core/export/download';
import { executeSavedSearchResultCopy, executeSavedSearchResultDownload } from '../src/core/netsuite/search-results';
import { renderSearchResultExporterPanel } from '../src/modules/search-result-exporter/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';

const url = 'https://fixture.app.netsuite.com/app/common/search/adhocsearchresults.nl';
let scope: LifecycleScope;
let blobs: Blob[];
beforeEach(() => {
  vi.useFakeTimers(); scope = new LifecycleScope(); blobs = [];
  window.location.href = url;
  document.body.innerHTML = '<table id="div__body"><tr><th data-column-id="memo">Memo</th></tr><tr><td>Été 🦝, "quoted"</td></tr><tr><td> =1+2</td></tr></table>';
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { blobs.push(blob as Blob); return 'blob:fixture'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
});
afterEach(async () => { await scope.dispose(); vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

describe('CSV download bytes at actual export boundaries', () => {
  it('adds exactly one BOM to both Saved Search downloads while leaving Copy CSV unchanged', async () => {
    const expected = executeSavedSearchResultCopy('csv', url, document).text;
    expect(expected.startsWith('\uFEFF')).toBe(false);
    expect(expected).toContain('Été 🦝'); expect(expected).toContain("'=1+2");
    executeSavedSearchResultDownload('csv', url, document);
    const panel = document.createElement('section'); document.body.append(panel);
    renderSearchResultExporterPanel(panel, url, document, { url, scope });
    Array.from(panel.querySelectorAll('button')).find(button => button.textContent === 'Download .csv')!.click();
    expect(blobs).toHaveLength(2);
    for (const blob of blobs) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
      expect(new TextDecoder().decode(bytes)).toBe(expected);
      expect(new TextDecoder().decode(bytes.slice(3))).toBe(expected);
    }
  });
  it('keeps existing BOMs single and other download formats byte-for-byte unchanged', async () => {
    downloadTextFile('a.csv', '\uFEFFÉ🦝', 'text/csv;charset=utf-8');
    downloadTextFile('b.json', '{"label":"É🦝"}', 'application/json;charset=utf-8');
    downloadTextFile('c.md', '# É🦝', 'text/markdown;charset=utf-8');
    expect(Array.from(new Uint8Array(await blobs[0].arrayBuffer()))).toEqual(Array.from(new TextEncoder().encode('\uFEFFÉ🦝')));
    expect(await blobs[1].text()).toBe('{"label":"É🦝"}'); expect(await blobs[2].text()).toBe('# É🦝');
  });
});
