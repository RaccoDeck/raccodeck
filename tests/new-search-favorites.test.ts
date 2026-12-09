// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { entry, cleanupNewSearchFavoritesDom } from '../src/modules/new-search-favorites/module.entry';
import { newSearchFavoritesManifest } from '../src/modules/new-search-favorites/module.manifest';
import { LifecycleScope } from '../src/core/lifecycle-scope';

const SEARCH_URL = 'https://123456.app.netsuite.com/app/common/search/search.nl';
const TYPE_ROWS = `
  <tr id="row_customer"><td><a href="/app/common/search/search.nl?searchtype=Customer">Customer</a></td></tr>
  <tr id="row_item"><td><a href="/app/common/search/search.nl?searchtype=Item">Item</a></td></tr>`;

function expectNoFavoritesUi(): void {
  expect(document.getElementById('nsp-search-favorites-container')).toBeNull();
  expect(document.querySelector('.nsp-nsf-star')).toBeNull();
  expect(document.querySelector('[data-nsp-native-bridge="new-search-favorites"]')).toBeNull();
}

function filterTypes(value: string): void {
  const input = document.getElementById('nsp-search-favorites-container')?.shadowRoot
    ?.querySelector<HTMLInputElement>('input.nsp-search-filter');
  expect(input).not.toBeNull();
  input!.value = value;
  input!.dispatchEvent(new Event('input'));
}

describe('new-search-favorites module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    cleanupNewSearchFavoritesDom(document);
  });

  afterEach(async () => {
    await entry.onDisable?.({ url: SEARCH_URL, settings: {} });
  });

  it('does not mount on a criteria table without type links or change native values', async () => {
    document.body.innerHTML = `<div class="uir-page-title">Account Search</div>
      <table id="filters_splits" class="listtable"><tbody>
        <tr id="filters_header"><th scope="col">Filter</th></tr>
        <tr id="criteria_1" style="display: table-row"><td>Name<input value="Keep this criterion"></td></tr>
      </tbody></table>`;
    const before = document.body.innerHTML;
    localStorage.setItem('nsp-search-favorites', '["Customer"]');
    await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
    expectNoFavoritesUi();
    expect(document.body.innerHTML).toBe(before);
    expect(document.querySelector<HTMLInputElement>('#criteria_1 input')?.value).toBe('Keep this criterion');
    expect(localStorage.getItem('nsp-search-favorites')).toBe('["Customer"]');
  });

  it.each(['id=796&e=T', 'searchtype=Account&e=F', 'rectype=-1&cu=T', 'id='])
    ('rejects editor route %s even when a decoy type list exists', async (query) => {
      document.body.innerHTML = `<div class="uir-page-title">Search</div>
        <table class="listtable"><tbody>${TYPE_ROWS}</tbody></table>`;
      const before = document.body.innerHTML;
      await entry.onEnable?.({ url: `${SEARCH_URL}?${query}`, settings: {} });
      expectNoFavoritesUi();
      expect(document.body.innerHTML).toBe(before);
    });

  it.each(['filters_splits', 'columns_splits', 'results_splits'])
    ('does not treat native editor table %s as a type list', async (tableId) => {
      document.body.innerHTML = `<div class="uir-page-title">Search</div>
        <table id="${tableId}" class="listtable"><tbody>${TYPE_ROWS}</tbody></table>`;
      const before = document.body.innerHTML;
      await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
      expectNoFavoritesUi();
      expect(document.body.innerHTML).toBe(before);
    });

  it('does not mount or filter a list containing only unqualified destinations', async () => {
    document.body.innerHTML = `<div class="uir-page-title">Search</div>
      <table class="listtable"><tbody>
        <tr id="wrong_path"><td><a href="/app/common/entity/custjob.nl?searchtype=Customer">Customer record</a></td></tr>
        <tr id="wrong_host"><td><a href="https://example.com/app/common/search/search.nl?searchtype=Item">Item</a></td></tr>
        <tr id="script"><td><a href="javascript:alert('searchtype=Account')">Account</a></td></tr>
        <tr id="empty"><td><a href="/app/common/search/search.nl?searchtype=">Empty</a></td></tr>
      </tbody></table>`;
    const before = document.body.innerHTML;
    await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
    expectNoFavoritesUi();
    expect(document.body.innerHTML).toBe(before);
  });

  it('mounts before the qualified second table without touching the first table', async () => {
    document.body.innerHTML = `<div class="uir-page-title">New Search</div>
      <table id="unrelated" class="listtable"><tbody><tr id="native_other"><td>Keep visible</td></tr></tbody></table>
      <table id="types" class="listtable"><tbody>${TYPE_ROWS}</tbody></table>`;
    const unrelated = document.getElementById('unrelated')!;
    const before = unrelated.outerHTML;
    await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
    expect(document.querySelectorAll('#types .nsp-nsf-star')).toHaveLength(2);
    expect(document.getElementById('types')?.previousElementSibling?.id).toBe('nsp-search-favorites-container');
    filterTypes('customer');
    expect(document.getElementById('row_item')?.style.display).toBe('none');
    expect(unrelated.outerHTML).toBe(before);
  });

  it('filters only eligible type rows, keeping headers and unrelated rows untouched', async () => {
    // Controlled contract fixture, not an authenticated native picker capture.
    document.body.innerHTML = `<div class="uir-page-title">New Search</div>
      <table class="listtable"><tbody>
        <tr id="heading"><th scope="col">Record Type</th></tr>${TYPE_ROWS}
        <tr id="info"><td>Native information</td></tr>
        <tr id="rejected"><td><a href="/app/common/entity/custjob.nl?searchtype=Vendor">Not a type</a></td></tr>
        <tr id="peer" data-nsp-injected="another-feature"><td><a href="/app/common/search/search.nl?searchtype=Peer">Peer control</a></td></tr>
      </tbody></table>`;
    const untouched = ['heading', 'info', 'rejected', 'peer'].map((id) => document.getElementById(id)!.outerHTML);
    await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
    filterTypes('customer');
    expect(document.getElementById('row_item')?.style.display).toBe('none');
    expect(document.getElementById('row_customer')?.style.display).toBe('');
    expect(['heading', 'info', 'rejected', 'peer'].map((id) => document.getElementById(id)!.outerHTML)).toEqual(untouched);
  });

  it('declines ambiguous qualified lists without inserting or hiding anything', async () => {
    document.body.innerHTML = `<div class="uir-page-title">New Search</div>
      <table class="listtable"><tbody>${TYPE_ROWS}</tbody></table>
      <table class="listtable"><tbody><tr id="second"><td><a href="/app/common/search/search.nl?searchtype=Vendor">Vendor</a></td></tr></tbody></table>`;
    const before = document.body.innerHTML;
    await entry.onEnable?.({ url: SEARCH_URL, settings: {} });
    expectNoFavoritesUi();
    expect(document.body.innerHTML).toBe(before);
  });

  it('restores qualified display baselines and retires listeners over repeated route reconciliation', async () => {
    document.body.innerHTML = `<div class="uir-page-title">New Search</div>
      <table class="listtable"><tbody>${TYPE_ROWS}</tbody></table>`;
    const item = document.getElementById('row_item')!;
    item.style.display = 'table-row';
    const row = document.getElementById('row_customer')!;
    row.style.display = 'none';
    let scope: LifecycleScope | undefined;
    let oldInput: HTMLInputElement | null = null;
    for (let cycle = 0; cycle < 3; cycle++) {
      await scope?.dispose();
      expect(item.style.display).toBe('table-row');
      expect(row.style.display).toBe('none');
      scope = new LifecycleScope();
      await entry.onPageLoad?.({ url: SEARCH_URL, settings: {}, scope });
      expect(document.querySelectorAll('#nsp-search-favorites-container')).toHaveLength(1);
      expect(document.querySelectorAll('.nsp-nsf-star')).toHaveLength(2);
      filterTypes('missing');
      expect(item.style.display).toBe('none');
      oldInput = document.getElementById('nsp-search-favorites-container')!.shadowRoot!.querySelector('input');
    }
    await scope?.dispose();
    expectNoFavoritesUi();
    expect(item.style.display).toBe('table-row');
    expect(row.style.display).toBe('none');
    oldInput!.value = 'missing';
    oldInput!.dispatchEvent(new Event('input'));
    expect(item.style.display).toBe('table-row');
    await entry.onPageLoad?.({ url: `${SEARCH_URL}?id=796`, settings: {} });
    expectNoFavoritesUi();
  });

  it('declares expected manifest', () => {
    expect(newSearchFavoritesManifest.id).toBe('new-search-favorites');
    expect(newSearchFavoritesManifest.defaultEnabled).toBe(false);
    expect(newSearchFavoritesManifest.uiIsolation).toBe('shadow-with-native-bridge');
  });

  it('renders favorites container and filters list rows with Escape reset', async () => {
    document.body.innerHTML = `
      <div class="uir-page-title">New Search</div>
      <table class="listtable">
        <tr id="row_customer">
          <td><a href="/app/common/search/search.nl?searchtype=Customer">Customer</a></td>
        </tr>
        <tr id="row_transaction">
          <td><a href="/app/common/search/search.nl?searchtype=Transaction">Transaction</a></td>
        </tr>
        <tr id="row_item">
          <td><a href="/app/common/search/search.nl?searchtype=Item">Item</a></td>
        </tr>
      </table>
    `;

    await entry.onEnable?.({
      url: 'https://123456.app.netsuite.com/app/common/search/search.nl',
      settings: {},
    });

    const container = document.getElementById('nsp-search-favorites-container');
    expect(container).not.toBeNull();
    expect(container?.shadowRoot).not.toBeNull();

    const input = container?.shadowRoot?.querySelector<HTMLInputElement>('input.nsp-search-filter');
    expect(input).not.toBeNull();

    // Filter to 'cust'
    if (input) {
      input.value = 'cust';
      input.dispatchEvent(new Event('input'));
      expect((document.getElementById('row_customer') as HTMLElement).style.display).toBe('');
      expect((document.getElementById('row_transaction') as HTMLElement).style.display).toBe('none');
      expect((document.getElementById('row_item') as HTMLElement).style.display).toBe('none');

      // Press Escape to reset
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(input.value).toBe('');
      expect((document.getElementById('row_customer') as HTMLElement).style.display).toBe('');
      expect((document.getElementById('row_transaction') as HTMLElement).style.display).toBe('');
      expect((document.getElementById('row_item') as HTMLElement).style.display).toBe('');
    }

    await entry.onDisable?.({
      url: 'https://123456.app.netsuite.com/app/common/search/search.nl',
      settings: {},
    });
    expect(document.getElementById('nsp-search-favorites-container')).toBeNull();
  });
});
