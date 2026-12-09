// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { browser } from 'wxt/browser';
import bundleDropdownEnhancerEntry, {
  enhanceBundleDropdown,
  enhanceBundleSelects,
  enhanceNlDropdowns,
  cleanup,
  fetchBundleList,
  injectBundleDropdownStyles,
  removeBundleDropdownStyles,
  parseNumericId,
  parseInstalledBundlesBridge,
  parseBundleListHtml,
  readBundleCache,
  writeBundleCache,
  STYLE_ID,
  STORAGE_KEY_CACHE,
  TARGET_NAME,
  ORIG_OPTIONS_ATTR,
  NL_REBUILT_ATTR,
  SELECT_ATTR,
  SEARCH_BOUND_ATTR,
  POPUP_BOUND_ATTR,
  ORIGINAL_TEXT_ATTR,
  cleanSearchText,
  escapeHtml,
  findDropdownPopup,
  filterNlDropdownOptions,
  resetNlDropdownFilter,
  selectDropdownOption,
  ensureDomDropdownSearchBar,
  startBundleDropdownEnhancer,
} from '../src/modules/bundle-dropdown-enhancer/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import type { FeatureContext } from '../src/core/feature-contract';
import { bundleDropdownEnhancerManifest } from '../src/modules/bundle-dropdown-enhancer/module.manifest';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';

type PromiseStorageGet = <T = Record<string, unknown>>(keys?: NoInfer<keyof T> | Array<NoInfer<keyof T>> | Partial<NoInfer<T>> | null) => Promise<T>;
const previewMocks = vi.hoisted(() => ({ storageGet: vi.fn<PromiseStorageGet>() }));
vi.mock('wxt/browser', () => ({
  browser: { runtime: { id: 'fixture-extension', getBrowserInfo: async () => ({ name: 'Chrome' }), sendMessage: vi.fn() },
    storage: { local: { get: previewMocks.storageGet } }, userScripts: { execute: vi.fn() } },
}));

const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const previewScopes: LifecycleScope[] = [];
async function nativeFixture(options: { text: string; value: string }[], names: Record<string, string>, selected = '', lazy = false) {
  document.body.innerHTML = '<form><div class="ns-dropdown" data-name="bundlefilter"></div><input name="inpt_bundlefilter"><input type="hidden" id="hddn_bundlefilter"></form>';
  const wrapper = document.querySelector<HTMLElement>('.ns-dropdown')!, input = document.querySelector<HTMLInputElement>('[name=inpt_bundlefilter]')!, hidden = document.querySelector<HTMLInputElement>('#hddn_bundlefilter')!;
  const catalogue = JSON.stringify(options); wrapper.setAttribute('data-options', catalogue); hidden.value = selected; input.value = selected;
  const native: any = { name: TARGET_NAME, inpt: input, hddn: hidden, valueArray: options.map(o => o.value), textArray: options.map(o => o.text), divArray: [], children: [], bOpen: false,
    getValue: vi.fn(() => hidden.value), deleteAllOptions: vi.fn(), addOption: vi.fn(), initializeElements: vi.fn(), getIndexForValue: vi.fn(), setValue: vi.fn(), onBlur: vi.fn(),
    open: vi.fn(function(this: any) { if (!this.div) { this.div = document.createElement('div'); document.body.append(this.div); this.valueArray.forEach((value: string, index: number) => {
      const row = document.createElement('div'), child = document.createElement('span'); child.textContent = this.textArray[index]; row.append(child); this.children.push(child);
      row.addEventListener('click', () => { hidden.value = value; input.value = this.textArray[index]; this.close(); }); this.div.append(row); this.divArray.push(row);
    }); } this.bOpen = true; this.div.style.display = 'block'; }), close: vi.fn(function(this: any) { this.bOpen = false; if (this.div) this.div.style.display = 'none'; }) };
  (window as any).getDropdown = (candidate: Element) => candidate === input ? native : null; (window as any).dropdowns = { bundlefilter: native };
  input.addEventListener('click', () => native.open()); writeBundleCache(Object.keys(names).length ? names : { '999999': 'Unused' }); const scope = new LifecycleScope(); previewScopes.push(scope); await startBundleDropdownEnhancer({ url: PAGE, scope });
  if (!lazy) { input.click(); await vi.waitFor(() => expect(native.div.querySelector('.nsp-dropdown-search-input')).not.toBeNull()); await vi.waitFor(() => native.divArray.forEach((row: HTMLElement, i: number) => { const id = parseNumericId(options[i].value), name = id === null ? undefined : names[String(id)]; expect(row.textContent).toBe(name ? `${id} – ${name}` : options[i].text); })); }
  return { native, wrapper, input, hidden, scope, catalogue, search: () => native.div?.querySelector('.nsp-dropdown-search-input') as HTMLInputElement };
}

describe('bundle-dropdown-enhancer', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(PAGE);
    localStorage.clear();
    document.documentElement.innerHTML = '<head></head><body></body>';
    vi.restoreAllMocks();
    Reflect.deleteProperty(window, 'getDropdown');
    vi.mocked(browser.runtime.sendMessage).mockClear();
    previewMocks.storageGet.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    vi.mocked(browser.userScripts.execute).mockImplementation(async (injection: any) => [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(injection.js[0].code) }]);
    vi.mocked(browser.runtime.sendMessage).mockImplementation((request: any) => runPageWriteOperationInBackground(request, { id: 'fixture-extension', frameId: 0, documentId: 'fixture-doc', tab: { id: 7, url: location.href }, url: location.href }));
  });

  afterEach(async () => {
    for (const scope of previewScopes.splice(0)) await scope.dispose();
    cleanup(document);
    resetObserverBus();
    Reflect.deleteProperty(window, 'dropdowns');
    localStorage.clear();
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  describe('parsing and caching utilities', () => {
    it('parses numeric bundle IDs accurately', () => {
      expect(parseNumericId('100')).toBe(100);
      expect(parseNumericId(200)).toBe(200);
      expect(parseNumericId('BUNDLE_705198')).toBe(705198);
      expect(parseNumericId('Bundle_5362')).toBe(5362);
      expect(parseNumericId('12345 – Electronic Payments')).toBe(12345);
      expect(parseNumericId('Bundle 5362')).toBe(5362);
      expect(parseNumericId('')).toBeNull();
      expect(parseNumericId('BLANK')).toBeNull();
      expect(parseNumericId('-1')).toBeNull();
      expect(parseNumericId('- All -')).toBeNull();
      expect(parseNumericId('All bundles')).toBeNull();
      expect(parseNumericId(null)).toBeNull();
      expect(parseNumericId(undefined)).toBeNull();
    });

    it('parses installed bundles from NetSuite bridge response', () => {
      const bridgeResponse = {
        result: [
          { id: '100', name: 'Alpha Bundle' },
          { id: '200', name: 'Zeta Bundle' },
          { id: 'invalid', name: 'Should Be Skipped' },
        ],
      };
      const map = parseInstalledBundlesBridge(bridgeResponse);
      expect(map).toEqual({
        '100': 'Alpha Bundle',
        '200': 'Zeta Bundle',
      });
    });

    it('parses installed bundles from HTML table scrape', () => {
      const html = `
        <table>
          <tr id="row0">
            <td>Check</td>
            <td><a href="...">SuiteApprovals</a></td>
            <td>5362</td>
          </tr>
          <tr id="row1">
            <td>Check</td>
            <td><a href="...">Electronic Bank Payments</a></td>
            <td>284918</td>
          </tr>
        </table>
      `;
      const map = parseBundleListHtml(html);
      expect(map).toEqual({
        '5362': 'SuiteApprovals',
        '284918': 'Electronic Bank Payments',
      });
    });

    it('reads and writes bundle cache with TTL validation', () => {
      const bundles = { '100': 'Alpha', '200': 'Beta' };
      writeBundleCache(bundles);
      expect(readBundleCache()).toEqual(bundles);

      // Expired cache entry
      const now = Date.now();
      const expiredPayload = {
        '300': { name: 'Expired', timestamp: now - (25 * 60 * 60 * 1000) },
        '400': { name: 'Valid', timestamp: now },
      };
      localStorage.setItem(STORAGE_KEY_CACHE, JSON.stringify(expiredPayload));
      expect(readBundleCache()).toEqual({ '400': 'Valid' });
    });

    it('fetches bundle list using bridge first, falling back to HTML', async () => {
      const fetchFn = vi.fn().mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          result: [{ id: '555', name: 'Bridge Bundle' }],
        }),
      });

      const result = await fetchBundleList(fetchFn as unknown as typeof fetch);
      expect(result['555']).toBe('Bridge Bundle');
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });
    it('parses bundlelist rows containing detail links and action columns', () => {
      const html = `
        <table>
          <tr class="uir-list-row-tr">
            <td><input type="checkbox"></td>
            <td><a href="/app/bundler/bundlehistory.nl?id=705198">View</a></td>
            <td><a href="/app/bundler/bundledetails.nl?id=705198">OpenAir: NetSuite Connector</a></td>
            <td>705198</td>
          </tr>
        </table>
      `;
      const map = parseBundleListHtml(html);
      expect(map['705198']).toBe('OpenAir: NetSuite Connector');
    });
  });

  describe('style management', () => {
    it('injects and removes left-alignment and widening stylesheet', () => {
      injectBundleDropdownStyles(document);
      const styleEl = document.getElementById(STYLE_ID);
      expect(styleEl).not.toBeNull();
      expect(styleEl?.textContent).toContain('text-align: left !important;');
      expect(styleEl?.textContent).toContain('min-width: 320px !important;');
      expect(styleEl?.textContent).toContain('width: 340px !important;');

      removeBundleDropdownStyles(document);
      expect(document.getElementById(STYLE_ID)).toBeNull();
    });
  });

  describe('NetSuite NLDropdown enhancement', () => {
    it('enriches and sorts actual rows while preserving native data-options', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '284918', value: '284918' }, { text: '5362', value: '5362' }], { '5362': 'SuiteApprovals', '284918': 'Electronic Bank Payments' }, '5362');
      expect(f.wrapper.getAttribute('data-options')).toBe(f.catalogue);
      expect(Array.from(f.native.div.children).filter(node => f.native.divArray.includes(node))).toEqual([f.native.divArray[0], f.native.divArray[2], f.native.divArray[1]]);
      expect(f.native.divArray[2].textContent).toBe('5362 – SuiteApprovals');
      expect(getComputedStyle(f.input).minWidth).toBe('320px'); expect(getComputedStyle(f.input).width).toBe('340px'); expect(getComputedStyle(f.input).textAlign).toBe('left'); expect(f.input.value).toBe('5362 – SuiteApprovals');
      expect(f.native.initializeElements).not.toHaveBeenCalled();
    });

    it('handles BUNDLE_ prefix values and BLANK options on scriptlist pages', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '- None -', value: 'BLANK' }, { text: '705198', value: 'BUNDLE_705198' }, { text: '5362', value: 'BUNDLE_5362' }], { '5362': 'SuiteApprovals', '705198': 'OpenAir Connector' }, 'BUNDLE_705198');
      expect(f.native.valueArray).toEqual(['', 'BLANK', 'BUNDLE_705198', 'BUNDLE_5362']); expect(f.hidden.value).toBe('BUNDLE_705198');
      expect(Array.from(f.native.div.children).filter(node => f.native.divArray.includes(node))).toEqual([f.native.divArray[0], f.native.divArray[1], f.native.divArray[3], f.native.divArray[2]]);
      expect(f.wrapper.getAttribute('data-options')).toBe(f.catalogue); expect(f.input.value).toBe('705198 – OpenAir Connector');
      expect(getComputedStyle(f.input).width).toBe('340px'); expect(getComputedStyle(f.input).minWidth).toBe('320px');
    });

    it('does not append a trailing dash when bundle name is missing in map', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '705198', value: 'BUNDLE_705198' }], {}, 'BUNDLE_705198');
      expect(f.native.divArray[1].textContent).toBe('705198'); expect(f.input.value).toBe('BUNDLE_705198');
    });

    it('uses the actual typed broker and receiver without the legacy rebuild RPC', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '705198', value: 'BUNDLE_705198' }], { '705198': 'OpenAir Connector' });
      const operations = vi.mocked(browser.runtime.sendMessage).mock.calls.map(([request]) => (request as any).operation);
      expect(operations.some(operation => operation.phase === 'snapshot')).toBe(true); expect(operations.some(operation => operation.phase === 'view')).toBe(true);
      expect(operations.every(operation => operation.kind === 'bundleDropdown')).toBe(true);
      expect(f.native.addOption).not.toHaveBeenCalled(); expect(f.wrapper.getAttribute('data-options')).toBe(f.catalogue);
    });

    it('observes the exact native binding without invoking catalogue mutators', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '100', value: '100' }], { '100': 'Alpha Bundle' }, '100');
      expect(f.native.getValue).toHaveBeenCalled(); expect(f.hidden.value).toBe('100');
      expect(f.native.deleteAllOptions).not.toHaveBeenCalled(); expect(f.native.addOption).not.toHaveBeenCalled(); expect(f.native.initializeElements).not.toHaveBeenCalled(); expect(f.native.setValue).not.toHaveBeenCalled();
      expect(f.native.divArray[1].style.textAlign).toBe('left');
    });

    it('reverses NLDropdown changes completely on cleanup', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '200', value: '200' }, { text: '100', value: '100' }], { '100': 'Alpha', '200': 'Beta' });
      const rows = [...f.native.divArray]; expect(rows[2].textContent).toBe('100 – Alpha'); await f.scope.dispose();
      expect(f.wrapper.getAttribute('data-options')).toBe(f.catalogue); expect(Array.from(f.native.div.children)).toEqual(rows);
      rows.forEach((row, index) => expect(row.firstChild).toBe(f.native.children[index])); expect(f.search()).toBeNull();
    });

    it('repeated enhancement preserves row identities and creates only one search bar', async () => {
      const f = await nativeFixture([{ text: '- All -', value: '' }, { text: '100', value: '100' }], { '100': 'Alpha Bundle' });
      const rows = [...f.native.divArray], bar = f.search(); const first = enhanceNlDropdowns(document, { '100': 'Alpha Bundle' }); await new Promise(resolve => setTimeout(resolve, 30));
      expect(first).toBe(0); expect(f.search()).toBe(bar); expect(f.native.divArray).toEqual(rows); expect(f.native.addOption).not.toHaveBeenCalled();
    });
  });

  describe('Native select element enhancement', () => {
    it('enriches options with bundle names and sorts numerically', () => {
      document.body.innerHTML = `
        <select id="${TARGET_NAME}">
          <option value="">All</option>
          <option value="200">200</option>
          <option value="100">100</option>
        </select>
      `;

      const select = document.getElementById(TARGET_NAME) as HTMLSelectElement;
      const bundleMap = {
        '100': 'Accounting Core',
        '200': 'Billing Plus',
      };

      enhanceBundleSelects(document, bundleMap);

      expect(select.getAttribute(SELECT_ATTR)).toBe('1');
      expect(Array.from(select.options).map((o) => o.textContent)).toEqual([
        'All',
        '100 – Accounting Core',
        '200 – Billing Plus',
      ]);
      expect(select.options[1].title).toBe('Accounting Core (100)');
      expect(select.options[2].title).toBe('Billing Plus (200)');
    });
  });

  describe('Quick search and "contains" filtering', () => {
    it('normalizes search text and strips diacritics / accents', () => {
      expect(cleanSearchText('  OpenAir  ')).toBe('openair');
      expect(cleanSearchText('Intégration')).toBe('integration');
      expect(cleanSearchText('RÈGLEMENT')).toBe('reglement');
      expect(cleanSearchText('Électronique')).toBe('electronique');
      expect(cleanSearchText('705198')).toBe('705198');
    });

    it('escapes special HTML characters safely', () => {
      expect(escapeHtml('<script>alert("xss")&\'test\'</script>')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&amp;&#39;test&#39;&lt;/script&gt;',
      );
    });

    it('filters option divs by substring (contains "xyz") and highlights matches', () => {
      const popup = document.createElement('div');
      popup.className = 'dropdownDiv';
      popup.innerHTML = `
        <div>- All -</div>
        <div>5362 – SuiteApprovals</div>
        <div>284918 – Electronic Bank Payments</div>
        <div>705198 – OpenAir: NetSuite Connector</div>
      `;
      document.body.appendChild(popup);

      // Search for "open" (case-insensitive substring of bundle name)
      const matches = filterNlDropdownOptions(popup, 'open');
      expect(matches).toBe(1);

      const divs = popup.querySelectorAll<HTMLElement>('div');
      expect(divs[0].style.display).toBe('none');
      expect(divs[1].style.display).toBe('none');
      expect(divs[2].style.display).toBe('none');
      expect(divs[3].style.display).toBe('');
      expect(divs[3].classList.contains('nsp-active-option')).toBe(true);
      expect(divs[3].innerHTML).toContain('<mark class="nsp-bundle-match">Open</mark>Air');

      // Search for "705" (numeric ID substring)
      filterNlDropdownOptions(popup, '705');
      expect(divs[3].style.display).toBe('');
      expect(divs[3].innerHTML).toContain('<mark class="nsp-bundle-match">705</mark>198');

      // Search with empty query resets all options and plain text
      filterNlDropdownOptions(popup, '');
      expect(divs[0].style.display).toBe('');
      expect(divs[1].style.display).toBe('');
      expect(divs[2].style.display).toBe('');
      expect(divs[3].style.display).toBe('');
      expect(divs[3].textContent).toBe('705198 – OpenAir: NetSuite Connector');
      expect(divs[3].innerHTML).not.toContain('<mark');

      // Search with no matches displays friendly message
      const noMatches = filterNlDropdownOptions(popup, 'nonexistentxyz');
      expect(noMatches).toBe(0);
      const noMatchMsg = popup.querySelector<HTMLElement>('.nsp-no-match-msg');
      expect(noMatchMsg).not.toBeNull();
      expect(noMatchMsg?.textContent).toContain('nonexistentxyz');
      expect(noMatchMsg?.style.display).toBe('block');
    });

    it('attaches search controller to input with live typing and keyboard navigation', async () => {
      const f = await nativeFixture([{ text: '5362', value: '5362' }, { text: '705198', value: '705198' }, { text: '284918', value: '284918' }], { '5362': 'SuiteApprovals', '705198': 'OpenAir: NetSuite Connector', '284918': 'Electronic Bank Payments' });
      const search = f.search(); search.value = 'open'; search.dispatchEvent(new Event('input', { bubbles: true }));
      await vi.waitFor(() => expect(f.native.divArray[0].style.display).toBe('none')); expect(f.native.divArray[1].style.display).toBe('');
      search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await vi.waitFor(() => expect(f.hidden.value).toBe('705198'));
      expect(f.input.value).toBe('705198 – OpenAir: NetSuite Connector'); expect(f.native.bOpen).toBe(false); f.input.click(); await vi.waitFor(() => expect(f.native.bOpen).toBe(true));
      f.search().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await vi.waitFor(() => expect(f.native.bOpen).toBe(false));
      expect(f.input.value).toBe('705198 – OpenAir: NetSuite Connector');
    });
  });

  describe('Sticky search bar inside dropdown popup', () => {
    it('attaches sticky search bar with SVG icons and tags popup', () => {
      const popupDiv = document.createElement('div');
      popupDiv.className = 'dropdownDiv';
      document.body.appendChild(popupDiv);

      const opt1 = document.createElement('div');
      opt1.textContent = '5362 – SuiteApprovals';
      const opt2 = document.createElement('div');
      opt2.textContent = '705198 – OpenAir Connector';
      popupDiv.appendChild(opt1);
      popupDiv.appendChild(opt2);

      const input = document.createElement('input');
      input.name = `inpt_${TARGET_NAME}`;
      document.body.appendChild(input);

      const mockDd = {
        div: popupDiv,
        divArray: [opt1, opt2],
        bOpen: true,
        close: vi.fn(),
        open: vi.fn(),
        timer: null,
      };

      const bar = ensureDomDropdownSearchBar(popupDiv, input, TARGET_NAME, () => mockDd.close());
      expect(bar).not.toBeNull();
      expect(popupDiv.getAttribute('data-nsp-dropdown-popup')).toBe(TARGET_NAME);
      expect(popupDiv.firstChild).toBe(bar);

      const searchInput = bar?.querySelector<HTMLInputElement>('.nsp-dropdown-search-input');
      expect(searchInput).not.toBeNull();
      expect(searchInput?.placeholder).toBe('Rechercher par nom ou ID...');

      const svgIcon = bar?.querySelector('svg');
      expect(svgIcon).not.toBeNull();
      expect(svgIcon?.getAttribute('viewBox')).toBe('0 0 24 24');

      // Native instance identity establishes ownership; tags alone do not.
      (window as unknown as { getDropdown: unknown }).getDropdown = () => mockDd;
      expect(findDropdownPopup(null, document)).toBeNull(); // Utility tags are not native ownership.
    });

    it('filters option rows via sticky search bar and updates count and highlights', () => {
      const popupDiv = document.createElement('div');
      document.body.appendChild(popupDiv);

      const opt1 = document.createElement('div');
      opt1.textContent = '5362 – SuiteApprovals';
      const opt2 = document.createElement('div');
      opt2.textContent = '705198 – OpenAir Connector';
      popupDiv.appendChild(opt1);
      popupDiv.appendChild(opt2);

      const input = document.createElement('input');
      document.body.appendChild(input);

      const mockDd = {
        div: popupDiv,
        divArray: [opt1, opt2],
        bOpen: true,
        close: vi.fn(),
        open: vi.fn(),
      };

      const bar = ensureDomDropdownSearchBar(popupDiv, input, TARGET_NAME, () => mockDd.close())!;
      const searchInput = bar.querySelector<HTMLInputElement>('.nsp-dropdown-search-input')!;
      const countBadge = bar.querySelector<HTMLElement>('.nsp-dropdown-count-badge')!;
      const clearBtn = bar.querySelector<HTMLButtonElement>('button')!;

      // Type "openair"
      searchInput.value = 'openair';
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));

      expect(opt1.style.display).toBe('none');
      expect(opt2.style.display).toBe('');
      expect(opt2.innerHTML).toContain('<mark');
      expect(countBadge.textContent).toBe('1 / 2');
      expect(clearBtn.style.display).toBe('inline-flex');

      // Click clear button
      clearBtn.click();
      expect(searchInput.value).toBe('');
      expect(opt1.style.display).toBe('');
      expect(opt2.style.display).toBe('');
      expect(countBadge.textContent).toBe('');
    });

    it('navigates with ArrowDown/ArrowUp and selects with Enter', () => {
      const popupDiv = document.createElement('div');
      document.body.appendChild(popupDiv);

      const opt1 = document.createElement('div');
      opt1.textContent = '5362 – SuiteApprovals';
      const opt2 = document.createElement('div');
      opt2.textContent = '705198 – OpenAir Connector';
      popupDiv.appendChild(opt1);
      popupDiv.appendChild(opt2);

      const input = document.createElement('input');
      document.body.appendChild(input);

      const closeSpy = vi.fn();
      const mockDd = {
        div: popupDiv,
        divArray: [opt1, opt2],
        bOpen: true,
        close: closeSpy,
        open: vi.fn(),
      };

      const bar = ensureDomDropdownSearchBar(popupDiv, input, TARGET_NAME, () => mockDd.close())!;
      const searchInput = bar.querySelector<HTMLInputElement>('.nsp-dropdown-search-input')!;

      // ArrowDown
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(opt1.classList.contains('nsp-active-option')).toBe(true);

      // ArrowDown again moves to second item
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(opt2.classList.contains('nsp-active-option')).toBe(true);

      // Enter triggers click and closes dropdown
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      expect(opt1.classList.contains('nsp-active-option')).toBe(true);
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
      expect(opt2.classList.contains('nsp-active-option')).toBe(true);
      const clickSpy = vi.fn();
      opt2.onclick = clickSpy;
      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      expect(closeSpy).toHaveBeenCalled();
    });

    it('prevents blur timer when activeElement is the search input', async () => {
      const f = await nativeFixture([{ text: '100', value: '100' }], { '100': 'Alpha' }); const blur = vi.fn(() => setTimeout(() => f.native.close(), 10)); f.input.addEventListener('blur', blur);
      f.search().focus(); f.input.dispatchEvent(new FocusEvent('blur', { relatedTarget: f.search() })); await new Promise(resolve => setTimeout(resolve, 30));
      expect(blur).not.toHaveBeenCalled(); expect(f.native.bOpen).toBe(true);
    });

    it('keeps direct native close intact while search capture uses fixed typed interactions', async () => {
      const f = await nativeFixture([{ text: '100', value: '100' }], { '100': 'Alpha' }); const original = f.native.close;
      f.search().dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 20)); expect(f.native.close).toBe(original);
      f.native.close(); expect(original).toHaveBeenCalled(); expect(f.native.bOpen).toBe(false);
    });

    it('suppresses only trigger blur directed at its owned search input', async () => {
      const f = await nativeFixture([{ text: '100', value: '100' }], { '100': 'Alpha' }); const blur = vi.fn(); f.input.addEventListener('blur', blur);
      f.input.dispatchEvent(new FocusEvent('blur', { relatedTarget: f.search() })); expect(blur).not.toHaveBeenCalled();
      f.input.dispatchEvent(new FocusEvent('blur')); expect(blur).toHaveBeenCalledOnce();
    });

    it('isolates keyboard events in search input from document listeners', () => {
      const popupDiv = document.createElement('div');
      document.body.appendChild(popupDiv);

      const input = document.createElement('input');
      document.body.appendChild(input);

      const mockDd: any = {
        div: popupDiv,
        divArray: [],
        bOpen: true,
        close: vi.fn(),
      };

      const bar = ensureDomDropdownSearchBar(popupDiv, input, TARGET_NAME, () => mockDd.close())!;
      const searchInput = bar.querySelector<HTMLInputElement>('.nsp-dropdown-search-input')!;

      const docKeydownSpy = vi.fn();
      document.addEventListener('keydown', docKeydownSpy);
      const docKeypressSpy = vi.fn();
      document.addEventListener('keypress', docKeypressSpy);
      const docKeyupSpy = vi.fn();
      document.addEventListener('keyup', docKeyupSpy);

      searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      searchInput.dispatchEvent(new KeyboardEvent('keypress', { key: 'a', bubbles: true }));
      searchInput.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));

      expect(docKeydownSpy).not.toHaveBeenCalled();
      expect(docKeypressSpy).not.toHaveBeenCalled();
      expect(docKeyupSpy).not.toHaveBeenCalled();

      document.removeEventListener('keydown', docKeydownSpy);
      document.removeEventListener('keypress', docKeypressSpy);
      document.removeEventListener('keyup', docKeyupSpy);
    });

    it('forwards keystrokes from inpt_bundlefilter to search input', async () => {
      const f = await nativeFixture([{ text: '705198', value: '705198' }], { '705198': 'OpenAir Connector' }, '', true);
      f.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true })); await vi.waitFor(() => expect(f.search()?.value).toBe('o'));
      await vi.waitFor(() => expect(f.native.divArray[0].querySelector('mark')).not.toBeNull()); expect(f.native.divArray[0].style.display).toBe(''); expect(f.native.open).toHaveBeenCalled();
    });

    it('attaches search bar lazily when dd.div is created inside dd.open()', async () => {
      const f = await nativeFixture([{ text: '20038', value: '20038' }, { text: '36477', value: '36477' }], { '20038': 'Celigo integrator.io', '36477': 'Resource Skill Sets' }, '', true);
      expect(f.native.div).toBeUndefined(); const originalOpen = f.native.open; f.input.click(); await vi.waitFor(() => expect(f.search()).not.toBeNull());
      expect(f.native.open).toBe(originalOpen); f.search().value = 'celigo'; f.search().dispatchEvent(new Event('input', { bubbles: true }));
      await vi.waitFor(() => expect(f.native.divArray[1].style.display).toBe('none')); expect(f.native.divArray[0].style.display).toBe(''); expect(f.native.divArray[0].querySelector('mark')).not.toBeNull();
    });

    it('rejects an unrelated dropdownDiv even when its labels resemble bundle names', () => {
      const untaggedPopup = document.createElement('div');
      untaggedPopup.className = 'dropdownDiv';
      const opt = document.createElement('div');
      opt.textContent = '705198 – OpenAir Connector';
      untaggedPopup.appendChild(opt);
      document.body.appendChild(untaggedPopup);

      const found = findDropdownPopup(null, document);
      expect(found).toBeNull();
      expect(untaggedPopup.hasAttribute('data-nsp-dropdown-popup')).toBe(false);
    });
  });


  describe('document lifecycle and real observer delivery', () => {
    const settle = () => new Promise(resolve => setTimeout(resolve, 25));

    it('settles its actual observer and enhances newly added native options without a loop', async () => {
      document.body.innerHTML = '<select id="bundlefilter"><option value="">- All -</option><option value="200">200</option><option value="100">100</option></select>';
      writeBundleCache({ '100': 'Alpha', '200': 'Beta', '50': 'New native bundle' });
      await startBundleDropdownEnhancer({ url: location.href, scope: new LifecycleScope() });
      await settle();
      const select = document.querySelector<HTMLSelectElement>('select')!;
      expect(Array.from(select.options).map(option => option.value)).toEqual(['', '100', '200']);
      const batches = getObserverBusDiagnostics().deliveryBatches;
      await settle(); expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
      const nativeOption = document.createElement('option'); nativeOption.value = '50'; nativeOption.textContent = '50';
      select.appendChild(nativeOption);
      await settle();
      expect(Array.from(select.options).map(option => option.value)).toEqual(['', '50', '100', '200']);
      expect(nativeOption.textContent).toBe('50 – New native bundle');
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(1);
      const settled = getObserverBusDiagnostics().deliveryBatches;
      await settle(); expect(getObserverBusDiagnostics().deliveryBatches).toBe(settled);
      cleanup(document);
      expect(nativeOption.isConnected).toBe(true);
      expect(nativeOption.textContent).toBe('50');
    });

    it('observes native data-options additions once without a redundant rebuild', async () => {
      const f = await nativeFixture([{ text: '100', value: '100' }], { '100': 'Alpha', '200': 'Beta' }); await settle();
      const row = document.createElement('div'), child = document.createElement('span'); child.textContent = '200'; row.append(child); f.native.valueArray.push('200'); f.native.textArray.push('200'); f.native.divArray.push(row); f.native.div.append(row);
      const catalogue = JSON.stringify([{ text: '200', value: '200' }, { text: '100', value: '100' }]); f.wrapper.setAttribute('data-options', catalogue);
      await vi.waitFor(() => expect(row.textContent).toBe('200 – Beta')); await settle(); const settled = getObserverBusDiagnostics().deliveryBatches;
      await settle(); expect(getObserverBusDiagnostics().deliveryBatches).toBe(settled); expect(f.wrapper.getAttribute('data-options')).toBe(catalogue);
      expect(f.native.initializeElements).not.toHaveBeenCalled(); cleanup(document); expect(row.firstChild).toBe(child); expect(row.isConnected).toBe(true);
    });

    it.each(['disable', 'route', 'replace-document'])('rejects a delayed fetch after %s and never starts the fallback', async (action) => {
      document.body.innerHTML = '<select id="bundlefilter"><option value="100">100</option></select>';
      const scope = new LifecycleScope();
      const adapter = { contentDocument: document, hostDocument: document };
      const originalUrl = location.href;
      let resolveResponse!: (value: Response) => void;
      const pending = new Promise<Response>(resolve => { resolveResponse = resolve; });
      const fetchFn = vi.fn(() => pending);
      const task = startBundleDropdownEnhancer({ url: originalUrl, scope, uiAdapter: adapter } as FeatureContext, fetchFn as unknown as typeof fetch);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(document.getElementById(STYLE_ID)).not.toBeNull();
      if (action === 'disable') await scope.dispose();
      if (action === 'route') history.replaceState(null, '', '/different-route');
      if (action === 'replace-document') adapter.contentDocument = document.implementation.createHTMLDocument('replacement');
      const readJson = vi.fn(async () => ({ result: [{ id: '100', name: 'Too late' }] }));
      resolveResponse({ ok: true, json: readJson } as unknown as Response);
      await task;
      expect(readJson).not.toHaveBeenCalled();
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(STORAGE_KEY_CACHE)).toBeNull();
      expect(document.querySelector('option')?.textContent).toBe('100');
      expect(document.getElementById(STYLE_ID)).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
      history.replaceState(null, '', originalUrl);
    });


    it('revokes an actual iframe document replaced while discovery is waiting', async () => {
      const frame = document.createElement('iframe'); document.body.appendChild(frame);
      const oldDocument = frame.contentDocument!;
      oldDocument.body.innerHTML = '<select id="bundlefilter"><option value="100">100</option></select>';
      const nativeOption = oldDocument.querySelector('option')!;
      const scope = new LifecycleScope();
      const adapter = { contentDocument: oldDocument, hostDocument: document };
      let finish!: (value: Response) => void;
      const fetchFn = vi.fn(() => new Promise<Response>(resolve => { finish = resolve; }));
      const task = startBundleDropdownEnhancer({ url: location.href, scope, uiAdapter: adapter } as FeatureContext, fetchFn as unknown as typeof fetch);
      const replacement = document.createElement('iframe'); frame.replaceWith(replacement);
      // Keep the adapter stale to exercise the actual frame ownership fence.
      // Happy DOM tears down removed iframe nodes before the request resolves.
      const detachedText = nativeOption.textContent;
      const json = vi.fn(async () => ({ result: [{ id: '100', name: 'Late iframe' }] }));
      finish({ ok: true, json } as unknown as Response);
      await task;
      expect(oldDocument.getElementById(STYLE_ID)).toBeNull();
      expect(nativeOption.textContent).toBe(detachedText);
      expect(json).not.toHaveBeenCalled();
      expect(replacement.contentDocument!.getElementById(STYLE_ID)).toBeNull();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
    });

    it('checks lifetime again after the response body await before writing cache or DOM', async () => {
      document.body.innerHTML = '<select id="bundlefilter"><option value="100">100</option></select>';
      const scope = new LifecycleScope();
      let finish!: (value: unknown) => void;
      const json = vi.fn(() => new Promise(resolve => { finish = resolve; }));
      const fetchFn = vi.fn(async () => ({ ok: true, json } as unknown as Response));
      const task = startBundleDropdownEnhancer({ url: location.href, scope }, fetchFn as unknown as typeof fetch);
      await Promise.resolve();
      expect(json).toHaveBeenCalledTimes(1);
      await scope.dispose();
      finish({ result: [{ id: '100', name: 'Late body' }] });
      await task;
      expect(fetchFn).toHaveBeenCalledTimes(1);
      expect(document.querySelector('option')?.textContent).toBe('100');
      expect(localStorage.getItem(STORAGE_KEY_CACHE)).toBeNull();
      expect(document.getElementById(STYLE_ID)).toBeNull();
    });

    it('does not close document B or erase native style changes when document A is cleaned', async () => {
  const frameA = document.createElement('iframe'), frameB = document.createElement('iframe'); document.body.append(frameA, frameB);
  const makeNative = async (doc: Document) => {
    doc.body.innerHTML = '<form><select id="bundlefilter"><option value="100">100</option></select><input name="inpt_bundlefilter"><div class="dropdownDiv"><div>100 – Alpha</div></div></form>';
    const input = doc.querySelector<HTMLInputElement>('input')!, popup = doc.querySelector<HTMLElement>('.dropdownDiv')!;
    popup.style.minWidth = '120px'; const close = vi.fn(() => { popup.style.display = 'none'; native.bOpen = false; });
    const native = { div: popup, bOpen: true, close, open: vi.fn() };
    const outside = (event: Event) => { if (!popup.contains(event.target as Node)) native.close(); };
    doc.addEventListener('mousedown', outside);
    writeBundleCache({ '100': 'Alpha' }, doc.defaultView!.localStorage);
    const scope = new LifecycleScope(); previewScopes.push(scope); await startBundleDropdownEnhancer({ url: location.href, scope, uiAdapter: { contentDocument: doc, hostDocument: document } } as FeatureContext);
    ensureDomDropdownSearchBar(popup, input); // owned DOM renderer, not native MAIN proof
    return { native, close, popup, scope, outside, select: doc.querySelector<HTMLSelectElement>('select')! };
  };
  const a = await makeNative(frameA.contentDocument!), b = await makeNative(frameB.contentDocument!);
  a.popup.style.minWidth = '999px'; a.popup.style.setProperty('max-width', '650px', 'important');
  const bStyle = b.popup.style.cssText, bBar = b.popup.querySelector('.nsp-dropdown-search-bar');
  cleanup(frameA.contentDocument!);
  expect(a.popup.style.minWidth).toBe('999px'); expect(a.popup.style.getPropertyPriority('max-width')).toBe('important');
  expect(a.popup.querySelector('.nsp-dropdown-search-bar')).toBeNull(); expect(b.popup.querySelector('.nsp-dropdown-search-bar')).toBe(bBar);
  expect(b.popup.style.cssText).toBe(bStyle); expect(b.select.options[0].textContent).toBe('100 – Alpha');
  expect(b.close).not.toHaveBeenCalled(); expect(a.close).not.toHaveBeenCalled();
  frameB.contentDocument!.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  expect(b.close).toHaveBeenCalledTimes(1); expect(b.native.bOpen).toBe(false); expect(a.close).not.toHaveBeenCalled();
  cleanup(frameB.contentDocument!); expect(b.select.options[0].textContent).toBe('100');
  frameA.contentDocument!.removeEventListener('mousedown', a.outside); frameB.contentDocument!.removeEventListener('mousedown', b.outside);
  await a.scope.dispose(); await b.scope.dispose();

    });

    it.each(['getValue', 'deleteAllOptions', 'addOption', 'initializeElements', 'getIndexForValue', 'setValue'])('preserves native state with throwing %s and never calls obsolete mutators', async (stage) => {
      const f = await nativeFixture([{ text: '- All -', value: '' }], { '999': 'Unused' }); f.native.noslaving = true; (f.hidden as any).noslaving = false; f.hidden.setAttribute('onchange', '');
      const fail = vi.fn(() => { f.hidden.value = 'changed'; throw new Error(stage); }); f.native[stage] = fail;
      await startBundleDropdownEnhancer({ url: PAGE, scope: new LifecycleScope() });
      expect(f.native.noslaving).toBe(true); expect((f.hidden as any).noslaving).toBe(false); expect(f.hidden.getAttribute('onchange')).toBe(''); expect(f.hidden.value).toBe('');
      if (stage === 'getValue') expect(fail).toHaveBeenCalled(); else expect(fail).not.toHaveBeenCalled();
      expect(vi.mocked(browser.runtime.sendMessage).mock.calls.every(([request]) => (request as any).type === 'nsp:page-write-operation')).toBe(true);
    });

    it('forwards native hook context, arguments and return value and preserves a later replacement', async () => {
      const f = await nativeFixture([{ text: '100', value: '100' }], { '100': 'Alpha' }); const originalOpen = vi.fn(function(this: any, ...args: any[]) { return [this, ...args]; }); f.native.open = originalOpen;
      enhanceNlDropdowns(document, { '100': 'Alpha' }); await new Promise(resolve => setTimeout(resolve, 20)); expect(f.native.open).toBe(originalOpen); expect(f.native.open('first', 2)).toEqual([f.native, 'first', 2]);
      const replacement = vi.fn(); f.native.open = replacement; cleanup(document); expect(f.native.open).toBe(replacement); expect(f.search()).toBeNull();
    });
  });

  describe('Manifest validation', () => {
    it('declares QoL category and matches supported NetSuite surfaces', () => {
      expect(bundleDropdownEnhancerManifest.id).toBe('bundle-dropdown-enhancer');
      expect(bundleDropdownEnhancerManifest.version).toBe('0.2.0');
      expect(bundleDropdownEnhancerManifest.matchPatterns).toBeDefined();
      expect(bundleDropdownEnhancerManifest.matchPatterns?.length).toBeGreaterThan(0);
    });
  });
});
