// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import searchFormulaAutocompleteEntry from '../src/modules/search-formula-autocomplete/module.entry';
import { searchFormulaAutocompleteManifest } from '../src/modules/search-formula-autocomplete/module.manifest';
import stockLensHoverEntry from '../src/modules/stock-lens-hover/module.entry';
import { stockLensHoverManifest } from '../src/modules/stock-lens-hover/module.manifest';
import { entry as systemNotesLiveFilterEntry } from '../src/modules/system-notes-live-filter/module.entry';
import { systemNotesLiveFilterManifest } from '../src/modules/system-notes-live-filter/module.manifest';

const INVENTORY_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const SEARCH_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?searchtype=Transaction';
const RECORD_URL = 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1';

function createNextDocuments(): {
  adapter: ReturnType<typeof resolveNetSuiteUiAdapter>;
  contentDocument: Document;
} {
  document.documentElement.innerHTML = `
    <head></head>
    <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  return { adapter: resolveNetSuiteUiAdapter(document), contentDocument };
}

afterEach(async () => {
  await searchFormulaAutocompleteEntry.onDisable?.();
  await stockLensHoverEntry.onDisable?.({ url: INVENTORY_URL });
  await systemNotesLiveFilterEntry.onDisable?.({ url: RECORD_URL });
  document.documentElement.innerHTML = '';
});

describe('stock, formula, and system-notes content DOM adapters', () => {
  it('declares the shared UI contract while retaining Next UAT as an explicit gate', () => {
    for (const manifest of [
      stockLensHoverManifest,
      searchFormulaAutocompleteManifest,
      systemNotesLiveFilterManifest,
    ]) {
      expect(manifest.uiSupport).toEqual({
        classic: 'supported',
        redwood: 'supported',
        next: 'needs-uat',
      });
      expect(manifest.requiredUiCapabilities).toContain('content-document');
      expect(manifest.requiredUiCapabilities).toContain('route-lifecycle');
    }
    expect(stockLensHoverManifest.requiredUiCapabilities).toContain('overlay-host');
    expect(searchFormulaAutocompleteManifest.requiredUiCapabilities).toContain('overlay-host');
  });

  it('mounts and cleans the stock trigger and managed popover in embedded Classic content', async () => {
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<a href="/app/common/item/item.nl?id=50">WIDGET-ALPHA</a>';
    const context = { settings: { triggerMode: 'hover' }, uiAdapter: adapter, url: INVENTORY_URL };

    await stockLensHoverEntry.onEnable?.(context);
    const target = contentDocument.querySelector<HTMLElement>('a')!;
    const ContentMouseEvent = contentDocument.defaultView?.MouseEvent ?? MouseEvent;
    target.dispatchEvent(new ContentMouseEvent('mouseenter', { bubbles: true }));

    expect(contentDocument.getElementById('nsp-stock-lens-popover')).toBeTruthy();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="stock-lens-hover"]')).toBeTruthy();
    expect(document.getElementById('nsp-stock-lens-popover')).toBeNull();

    await stockLensHoverEntry.onDisable?.(context);
    expect(target.classList.contains('nsp-stock-lens-trigger')).toBe(false);
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="stock-lens-hover"]')).toBeNull();
  });

  it('renders formula suggestions through the managed overlay in embedded Classic content', async () => {
    const { adapter, contentDocument } = createNextDocuments();
    // Synthetic embedded document: give the real route guard its intended content URL.
    Object.defineProperty(contentDocument, 'location', { configurable: true, value: new URL(SEARCH_URL) });
    contentDocument.body.innerHTML = `
      <table><tbody><tr><td><textarea id="formula"></textarea></td></tr></tbody></table>
      <div class="ns-dropdown" data-name="field"></div>`;
    const select = contentDocument.querySelector<HTMLElement>('.ns-dropdown')!;
    select.dataset.options = JSON.stringify([{ value: 'entity', text: 'Entity' }]);
    const context = { uiAdapter: adapter, url: SEARCH_URL };

    await searchFormulaAutocompleteEntry.onPageLoad?.(context);
    const formula = contentDocument.getElementById('formula') as HTMLTextAreaElement;
    formula.value = '{enti';
    formula.setSelectionRange(formula.value.length, formula.value.length);
    const ContentEvent = contentDocument.defaultView?.Event ?? Event;
    formula.dispatchEvent(new ContentEvent('input', { bubbles: true }));

    expect(contentDocument.getElementById('nsp-formula-autocomplete-dropdown')?.textContent)
      .toContain('{entity}');
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="search-formula-autocomplete"]'))
      .toBeTruthy();
    expect(document.getElementById('nsp-formula-autocomplete-dropdown')).toBeNull();

    await searchFormulaAutocompleteEntry.onDisable?.();
    expect(contentDocument.querySelector('[data-nsp-overlay-owner="search-formula-autocomplete"]'))
      .toBeNull();
  });

  it('mounts, filters, and restores system-note rows only in embedded Classic content', async () => {
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div id="systemnotes_splits">
        <table class="uir-machine-table">
          <tr class="uir-machine-row"><td>2026-08-01</td><td>Admin</td><td>UI</td><td>Change</td><td>Memo</td><td>Old</td><td>New</td></tr>
          <tr class="uir-machine-row"><td>2026-08-02</td><td>User</td><td>UI</td><td>Change</td><td>Terms</td><td>30</td><td>60</td></tr>
        </table>
      </div>`;
    const context = { uiAdapter: adapter, url: RECORD_URL };

    await systemNotesLiveFilterEntry.onEnable?.(context);
    const toolbar = contentDocument.querySelector<HTMLElement>('[data-testid="system-notes-filter-toolbar"]')!;
    const search = toolbar.shadowRoot!.querySelector<HTMLInputElement>('[data-testid="sysnotes-filter-search-input"]')!;
    search.value = 'Terms';
    const ContentEvent = contentDocument.defaultView?.Event ?? Event;
    search.dispatchEvent(new ContentEvent('input', { bubbles: true }));

    expect(toolbar.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');
    expect(contentDocument.querySelectorAll<HTMLTableRowElement>('tr.uir-machine-row')[0].style.display)
      .toBe('none');
    expect(document.querySelector('[data-testid="system-notes-filter-toolbar"]')).toBeNull();

    await systemNotesLiveFilterEntry.onDisable?.(context);
    expect(contentDocument.querySelector('[data-testid="system-notes-filter-toolbar"]')).toBeNull();
    expect(contentDocument.querySelectorAll<HTMLTableRowElement>('tr.uir-machine-row')[0].style.display)
      .toBe('');
  });
});
