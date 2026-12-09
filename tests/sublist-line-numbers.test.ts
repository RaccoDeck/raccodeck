// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import entry, {
  applySublistLineNumbers,
  cleanupSublistLineNumbers,
  isSavedSearchPage,
  isSavedSearchSublist,
  mutationMayAffectSublistLineNumbers,
  SUBLIST_LINE_NUMBER_CELL_CLASS,
  SUBLIST_LINE_NUMBER_HEADER_CLASS,
} from '../src/modules/sublist-line-numbers/module.entry';
import { sublistLineNumbersManifest } from '../src/modules/sublist-line-numbers/module.manifest';

function classicSublist(): string {
  return `
    <table id="item_splits"><tbody>
      <tr class="uir-machine-headerrow"><td class="listheadertdleft">Item</td><td class="listheadertd">Quantity</td></tr>
      <tr class="uir-machine-row"><td>Widget</td><td>2</td></tr>
    </tbody></table>
  `;
}

describe('Sublist Line Numbers compatibility', () => {
  afterEach(async () => {
    await entry.onDisable?.();
    document.documentElement.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('advertises supported Next behavior after fixture and live lifecycle qualification', () => {
    expect(sublistLineNumbersManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'limited',
      next: 'supported',
    });
  });

  it('numbers the embedded Classic _splits table used by NetSuite Next and restores it', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.innerHTML = classicSublist();

    expect(applySublistLineNumbers(document)).toBe(2);
    expect(applySublistLineNumbers(document)).toBe(0);
    expect(frame.contentDocument!.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)?.textContent).toBe('#');
    expect(frame.contentDocument!.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)?.textContent).toBe('1');
    expect(frame.contentDocument!.querySelector('tr.uir-machine-row')?.textContent).toContain('Widget2');

    cleanupSublistLineNumbers(document);
    expect(frame.contentDocument!.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)).toBeNull();
    expect(frame.contentDocument!.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toBeNull();
  });

  it('does not lease an extra header over an existing native line-number column', async () => {
    document.body.innerHTML = `<table id="item_splits"><tbody>
      <tr class="uir-machine-headerrow"><th>#</th><th>Item</th><th>Quantity</th></tr>
      <tr class="uir-machine-row"><td>42</td><td>Widget</td><td><input value="unsaved"></td></tr>
    </tbody></table>`;
    const header = document.querySelector('.uir-machine-headerrow')!;
    const row = document.querySelector('.uir-machine-row')!;
    const headers = Array.from(header.children);
    const cells = Array.from(row.children);
    const input = document.querySelector('input')!;
    input.focus();
    const before = document.querySelector('table')!.outerHTML;
    await entry.onPageLoad?.({ url: 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1' });
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toBeNull();
    expect(Array.from(header.children)).toEqual(headers);
    expect(Array.from(row.children)).toEqual(cells);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('unsaved');
    await entry.onDisable?.();
    expect(document.querySelector('table')!.outerHTML).toBe(before);
    expect(document.activeElement).toBe(input);
  });

  it('preserves a late native-numbered table when the real lifecycle started without a header', async () => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    await entry.onPageLoad?.({ url: 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1' });
    document.body.innerHTML = `<table id="item_splits"><tbody>
      <tr class="uir-machine-headerrow"><th>#</th><th>Item</th><th>Quantity</th></tr>
      <tr class="uir-machine-row"><td>42</td><td>Widget</td><td><input value="unsaved"></td></tr>
    </tbody></table>`;
    const table = document.querySelector('table')!;
    const header = document.querySelector('.uir-machine-headerrow')!;
    const row = document.querySelector('.uir-machine-row')!;
    const headers = Array.from(header.children);
    const cells = Array.from(row.children);
    const input = document.querySelector('input')!;
    input.focus();
    const before = table.outerHTML;
    // Allow both real lifecycle/placement observers and their queued reconciles.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(Array.from(header.querySelectorAll('th, td'), (cell) => cell.textContent)).toEqual(['#', 'Item', 'Quantity']);
    expect(Array.from(header.children)).toEqual(headers);
    expect(Array.from(row.children)).toEqual(cells);
    expect(table.outerHTML).toBe(before);
    expect(input.value).toBe('unsaved');
    expect(document.activeElement).toBe(input);
    await entry.onDisable?.();
    expect(table.outerHTML).toBe(before);
    expect(document.activeElement).toBe(input);
  });

  it('still mounts one leased header and one number per row when a plain table arrives late', async () => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    await entry.onPageLoad?.({ url: 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1' });
    document.body.innerHTML = classicSublist();
    const header = document.querySelector('.uir-machine-headerrow')!;
    const row = document.querySelector('.uir-machine-row')!;
    const headers = Array.from(header.children);
    const cells = Array.from(row.children);
    await vi.waitFor(() => expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toHaveLength(1));
    expect(header.querySelectorAll(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)).toHaveLength(1);
    expect(document.querySelector('[data-nsp-placement-slot]')?.contains(header.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`))).toBe(true);
    expect(row.firstElementChild?.textContent).toBe('1');
    expect(Array.from(header.children).slice(1)).toEqual(headers);
    expect(Array.from(row.children).slice(1)).toEqual(cells);
    await entry.onDisable?.();
    expect(Array.from(header.children)).toEqual(headers);
    expect(Array.from(row.children)).toEqual(cells);
  });

  it('does not move a previously placed header into a replacement native-numbered table', async () => {
    document.documentElement.innerHTML = `<head></head><body>${classicSublist()}</body>`;
    await entry.onPageLoad?.({ url: 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1' });
    const oldHeader = document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)!;
    expect(oldHeader.isConnected).toBe(true);
    document.body.innerHTML = `<table id="item_splits"><tbody>
      <tr class="uir-machine-headerrow"><th>#</th><th>Item</th><th>Quantity</th></tr>
      <tr class="uir-machine-row"><td>42</td><td>Service</td><td>7</td></tr>
    </tbody></table>`;
    const table = document.querySelector('table')!;
    const header = document.querySelector('.uir-machine-headerrow')!;
    const row = document.querySelector('.uir-machine-row')!;
    const headers = Array.from(header.children);
    const cells = Array.from(row.children);
    const before = table.outerHTML;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(Array.from(header.querySelectorAll('th, td'), (cell) => cell.textContent)).toEqual(['#', 'Item', 'Quantity']);
    expect(oldHeader.isConnected).toBe(false);
    expect(Array.from(header.children)).toEqual(headers);
    expect(Array.from(row.children)).toEqual(cells);
    expect(table.outerHTML).toBe(before);
    await entry.onDisable?.();
    expect(table.outerHTML).toBe(before);
  });

  it('numbers a nested Classic table exposed only through a Next *_tab wrapper', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.innerHTML = `
      <div id="item_tab">
        <table><tbody>
          <tr id="item_headerrow"><td class="listheadertdleft">Item</td><td class="listheadertd">Quantity</td></tr>
          <tr id="itemrow1"><td>Widget</td><td>2</td></tr>
        </tbody></table>
      </div>
    `;

    expect(applySublistLineNumbers(document)).toBe(2);
    expect(frame.contentDocument!.querySelector('#item_headerrow')?.firstElementChild?.textContent).toBe('#');
    expect(frame.contentDocument!.querySelector('#itemrow1')?.firstElementChild?.textContent).toBe('1');
  });

  it('numbers a Redwood role grid with semantic column and row headers', () => {
    document.documentElement.innerHTML = `
      <body data-page-theme="redwood">
        <div data-ns-sublist-id="item" role="grid">
          <div role="row"><div role="columnheader">Item</div><div role="columnheader">Quantity</div></div>
          <div role="row" data-row-type="data"><div role="gridcell">Widget</div><div role="gridcell">2</div></div>
        </div>
      </body>
    `;

    expect(applySublistLineNumbers(document)).toBe(2);
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)?.getAttribute('role')).toBe('columnheader');
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)?.getAttribute('role')).toBe('rowheader');
    expect(document.querySelector<HTMLElement>(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)?.dataset.nspUiMode).toBe('redwood');
    expect(document.querySelector<HTMLElement>(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)?.dataset.nspUiMode).toBe('redwood');
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)?.getAttribute('data-nsp-sublist-line-number-cell')).toBe('1');
  });

  it('does not duplicate a line-number column owned by Sublist Workbench', () => {
    document.body.innerHTML = `
      <table id="item_splits"><tbody>
        <tr class="uir-machine-headerrow"><td data-nsp-sublist-line-number-cell="1">Line</td><td>Item</td></tr>
        <tr class="uir-machine-row"><td data-nsp-sublist-line-number-cell="1">1</td><td>Widget</td></tr>
      </tbody></table>
    `;

    expect(applySublistLineNumbers(document)).toBe(0);
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`))
      .toBeNull();
    const peerCell = document.querySelector('tr.uir-machine-row')!.firstElementChild!;
    const peerHeader = document.querySelector('.uir-machine-headerrow')!.firstElementChild!;
    peerCell.textContent = '42';
    expect(applySublistLineNumbers(document)).toBe(0);
    cleanupSublistLineNumbers(document);
    expect(peerCell.isConnected).toBe(true);
    expect(peerHeader.isConnected).toBe(true);
    expect(peerCell.textContent).toBe('42');
  });

  it('ignores unrelated and self-owned mutations while retaining native sublist updates', () => {
    document.body.innerHTML = `
      <div id="unrelated"></div>
      <table id="item_splits"><tbody><tr id="item-row"><td>Widget</td></tr></tbody></table>`;
    const unrelated = document.querySelector('#unrelated')!;
    const row = document.querySelector('#item-row')!;
    const ownedCell = document.createElement('td');
    ownedCell.className = SUBLIST_LINE_NUMBER_CELL_CLASS;
    const nativeCell = document.createElement('td');

    expect(mutationMayAffectSublistLineNumbers({
      addedNodes: [unrelated],
      removedNodes: [],
      target: document.body,
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectSublistLineNumbers({
      addedNodes: [ownedCell],
      removedNodes: [],
      target: row,
    } as unknown as MutationRecord)).toBe(false);
    expect(mutationMayAffectSublistLineNumbers({
      addedNodes: [nativeCell],
      removedNodes: [],
      target: row,
    } as unknown as MutationRecord)).toBe(true);
  });

  it('renumbers existing cells after prepend, reorder and removal without replacing native content', () => {
    document.body.innerHTML = classicSublist();
    const body = document.querySelector('tbody')!;
    const original = body.querySelector('.uir-machine-row')!;
    const nativeCell = original.firstElementChild!;
    const input = document.createElement('input');
    input.value = 'unsaved native value';
    nativeCell.append(input);
    const listener = vi.fn();
    input.addEventListener('input', listener);
    input.focus();
    expect(applySublistLineNumbers()).toBe(2);
    const originalNumber = original.firstElementChild!;
    const added = document.createElement('tr');
    added.className = 'uir-machine-row';
    added.innerHTML = '<td>Service</td><td>7</td>';
    body.insertBefore(added, original);

    expect(applySublistLineNumbers()).toBe(1);
    expect(Array.from(body.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`), (cell) => cell.textContent))
      .toEqual(['1', '2']);
    expect(original.firstElementChild).toBe(originalNumber);
    expect(original.children[1]).toBe(nativeCell);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('unsaved native value');
    input.dispatchEvent(new Event('input'));
    expect(listener).toHaveBeenCalledTimes(1);

    body.insertBefore(original, added);
    expect(applySublistLineNumbers()).toBe(0);
    expect([originalNumber.textContent, added.firstElementChild?.textContent]).toEqual(['1', '2']);
    original.remove();
    expect(applySublistLineNumbers()).toBe(0);
    expect(added.firstElementChild?.textContent).toBe('1');

    const mutations = new MutationObserver(() => {});
    mutations.observe(body, { childList: true, subtree: true, characterData: true });
    expect(applySublistLineNumbers()).toBe(0);
    expect(mutations.takeRecords()).toEqual([]);
    mutations.disconnect();
    cleanupSublistLineNumbers();
    expect(added.children).toHaveLength(2);
    expect(added.textContent).toBe('Service7');
  });

  it('keeps populated native row movement and removal relevant to reconciliation', () => {
    document.body.innerHTML = classicSublist();
    applySublistLineNumbers();
    const body = document.querySelector('tbody')!;
    const row = body.querySelector('.uir-machine-row')!;
    const observer = new MutationObserver(() => {});
    observer.observe(body, { childList: true, subtree: true });
    body.append(row);
    const moved = observer.takeRecords();
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.every(mutationMayAffectSublistLineNumbers)).toBe(true);
    row.remove();
    const removed = observer.takeRecords();
    expect(removed).toHaveLength(1);
    expect(mutationMayAffectSublistLineNumbers(removed[0])).toBe(true);
    observer.disconnect();
  });

  it('preserves an appended line-ID-shaped Shadow DOM badge while updating only the numeral text', () => {
    document.body.innerHTML = classicSublist();
    applySublistLineNumbers();
    const body = document.querySelector('tbody')!;
    const row = body.querySelector('.uir-machine-row')!;
    const numberCell = row.firstElementChild!;
    const numeral = numberCell.firstChild!;
    // Matches line-id-overlay's span + ShadowRoot appended to td:first-child;
    // no bridge, clipboard transport or real peer lifecycle is simulated here.
    const badge = document.createElement('span');
    badge.className = 'nsp-line-id-badge';
    const shadow = badge.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<span>key 123</span>';
    const onClick = vi.fn();
    badge.addEventListener('click', onClick);
    numberCell.append(badge);
    const added = document.createElement('tr');
    added.innerHTML = '<td>New synthetic row</td>';
    body.insertBefore(added, row);

    expect(applySublistLineNumbers()).toBe(1);
    expect(numberCell.firstChild).toBe(numeral);
    expect(numeral.nodeValue).toBe('2');
    expect(badge.parentElement).toBe(numberCell);
    expect(badge.shadowRoot).toBe(shadow);
    expect(shadow.textContent).toBe('key 123');
    badge.click();
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(applySublistLineNumbers()).toBe(0);
    expect(badge.parentElement).toBe(numberCell);
  });

  it('ignores owned number text replacement and character data mutations', () => {
    document.body.innerHTML = classicSublist();
    applySublistLineNumbers();
    const cell = document.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)!;
    const observer = new MutationObserver(() => {});
    observer.observe(cell, { childList: true, subtree: true, characterData: true });
    cell.textContent = '2';
    const replaced = observer.takeRecords();
    expect(replaced.length).toBeGreaterThan(0);
    expect(replaced.every((record) => !mutationMayAffectSublistLineNumbers(record))).toBe(true);
    cell.firstChild!.nodeValue = '3';
    const edited = observer.takeRecords();
    expect(edited).toHaveLength(1);
    expect(mutationMayAffectSublistLineNumbers(edited[0])).toBe(false);
    observer.disconnect();
  });

  it.each(['classic', 'embedded-classic', 'role-grid'] as const)(
    'reconciles native row edits through the actual lifecycle observer in %s and becomes quiet',
    async (profile) => {
      document.documentElement.innerHTML = profile === 'embedded-classic'
        ? '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>'
        : `<body${profile === 'role-grid' ? ' data-page-theme="redwood"' : ''}></body>`;
      const doc = profile === 'embedded-classic'
        ? (document.querySelector('iframe') as HTMLIFrameElement).contentDocument! : document;
      doc.body.innerHTML = profile === 'role-grid'
        ? '<div role="grid" data-ns-sublist-id="item"><div role="row"><div role="columnheader">Item</div></div><div role="row" id="a"><div role="gridcell">A</div></div><div role="row" id="b"><div role="gridcell">B</div></div><div role="row" id="c"><div role="gridcell">C</div></div></div>'
        : '<table id="item_splits"><tbody><tr class="uir-machine-headerrow"><td>Item</td></tr><tr id="a"><td>A</td></tr><tr id="b"><td>B</td></tr><tr id="c"><td>C</td></tr></tbody></table>';
      await entry.onPageLoad?.({ url: 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1' });
      const numbers = () => Array.from(doc.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`), (cell) => cell.textContent);
      expect(numbers()).toEqual(['1', '2', '3']);
      const a = doc.getElementById('a')!;
      const b = doc.getElementById('b')!;
      const c = doc.getElementById('c')!;
      const cNumber = c.firstElementChild;
      const container = a.parentElement!;
      let mutationCount = 0;
      let deliveries = 0;
      const observer = new MutationObserver((records) => { mutationCount += records.length; deliveries += 1; });
      observer.observe(doc.body, { childList: true, subtree: true, characterData: true });
      const added = a.cloneNode(true) as HTMLElement;
      added.id = 'new';
      added.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)!.remove();
      container.insertBefore(added, a);
      await vi.waitFor(() => expect(numbers()).toEqual(['1', '2', '3', '4']));
      container.insertBefore(c, added);
      await vi.waitFor(() => expect(c.firstElementChild?.textContent).toBe('1'));
      expect(c.firstElementChild).toBe(cNumber);
      expect(c.children[1].textContent).toBe('C');
      expect(numbers()).toEqual(['1', '2', '3', '4']);
      expect(a.firstElementChild?.textContent).toBe('3');
      expect(b.firstElementChild?.textContent).toBe('4');
      added.remove();
      await vi.waitFor(() => expect(numbers()).toEqual(['1', '2', '3']));
      expect(a.firstElementChild?.textContent).toBe('2');
      expect(b.firstElementChild?.textContent).toBe('3');
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(deliveries).toBeGreaterThan(0);
      const settledDeliveries = deliveries;
      const settledMutations = mutationCount;
      expect(applySublistLineNumbers(doc)).toBe(0);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(deliveries).toBe(settledDeliveries);
      expect(mutationCount).toBe(settledMutations);
      observer.disconnect();
      await entry.onDisable?.();
      expect(doc.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}, .${SUBLIST_LINE_NUMBER_HEADER_CLASS}, [data-nsp-placement-slot]`)).toHaveLength(0);
      expect(Array.from(container.children).filter((row) => ['c', 'a', 'b'].includes(row.id)).map((row) => row.id))
        .toEqual(['c', 'a', 'b']);
    },
  );

  it('reconciles a late native row and disconnects cleanly', async () => {
    let observedCallback: MutationCallback | undefined;
    const disconnect = vi.fn();
    class TestMutationObserver {
      constructor(callback: MutationCallback) {
        observedCallback = callback;
      }
      observe(): void {}
      disconnect(): void { disconnect(); }
    }
    vi.stubGlobal('MutationObserver', TestMutationObserver as unknown as typeof MutationObserver);
    Object.defineProperty(window, 'MutationObserver', {
      configurable: true,
      value: TestMutationObserver,
    });
    document.documentElement.innerHTML = `<body>${classicSublist()}</body>`;
    await entry.onPageLoad?.({
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    });
    const table = document.getElementById('item_splits')!;
    const lateRow = document.createElement('tr');
    lateRow.className = 'uir-machine-row';
    lateRow.innerHTML = '<td>Support</td><td>3</td>';
    table.querySelector('tbody')!.append(lateRow);
    expect(table.querySelectorAll('tr.uir-machine-row')).toHaveLength(2);
    expect(table.querySelectorAll('tr.uir-machine-row')[1].children).toHaveLength(2);
    expect(observedCallback).toBeTypeOf('function');
    observedCallback?.([{
      addedNodes: [lateRow],
      removedNodes: [],
      target: table.querySelector('tbody')!,
      type: 'childList',
    } as unknown as MutationRecord], {} as MutationObserver);
    await vi.waitFor(() => {
      expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toHaveLength(2);
    });
    expect(Array.from(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).map((cell) => cell.textContent))
      .toEqual(['1', '2']);

    await entry.onDisable?.();
    expect(disconnect).toHaveBeenCalled();
    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`))
      .toHaveLength(0);
  });

  it('identifies Saved Search pages and Saved Search machine tables accurately', () => {
    expect(isSavedSearchPage('https://td3050000.app.netsuite.com/app/common/search/search.nl?id=42')).toBe(true);
    expect(isSavedSearchPage('https://td3050000.app.netsuite.com/app/common/search/savedsearchresults.nl?id=42')).toBe(true);
    expect(isSavedSearchPage('https://td3050000.app.netsuite.com/app/common/search/adhocsearchresults.nl')).toBe(true);
    expect(isSavedSearchPage('https://td3050000.app.netsuite.com/app/common/custom/scriptsearch.nl')).toBe(true);
    expect(isSavedSearchPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1')).toBe(false);

    const critlist = document.createElement('table');
    critlist.id = 'critlist_splits';
    expect(isSavedSearchSublist(critlist)).toBe(true);

    const filters = document.createElement('table');
    filters.id = 'filters_splits';
    expect(isSavedSearchSublist(filters)).toBe(true);

    const summaryFilters = document.createElement('table');
    summaryFilters.id = 'summaryfilters_splits';
    expect(isSavedSearchSublist(summaryFilters)).toBe(true);

    const returnfields = document.createElement('table');
    returnfields.id = 'returnfieldsmachine';
    expect(isSavedSearchSublist(returnfields)).toBe(true);

    const summary = document.createElement('table');
    summary.id = 'summaryfields_splits';
    expect(isSavedSearchSublist(summary)).toBe(true);

    const itemSplits = document.createElement('table');
    itemSplits.id = 'item_splits';
    expect(isSavedSearchSublist(itemSplits)).toBe(false);

    const inSearchForm = document.createElement('form');
    inSearchForm.id = 'filters_form';
    inSearchForm.append(itemSplits);
    expect(isSavedSearchSublist(itemSplits)).toBe(true);
  });

  it('strictly excludes Saved Search machine tables from receiving line numbers', () => {
    document.body.innerHTML = `
      <form id="search_form" name="search_form">
        <table id="critlist_splits"><tbody>
          <tr class="uir-machine-headerrow"><td>Filter</td><td>Description</td></tr>
          <tr class="uir-machine-row"><td>Entity</td><td>contains Acme</td></tr>
        </tbody></table>
        <table id="returnfields_splits"><tbody>
          <tr class="uir-machine-headerrow"><td>Field</td><td>Summary</td></tr>
          <tr class="uir-machine-row"><td>Internal ID</td><td>Group</td></tr>
        </tbody></table>
      </form>
    `;

    expect(applySublistLineNumbers(document)).toBe(0);
    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)).toHaveLength(0);
    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toHaveLength(0);
  });

  it('skips mounting entirely on Saved Search routes', async () => {
    document.body.innerHTML = `
      <table id="critlist_splits"><tbody>
        <tr class="uir-machine-headerrow"><td>Filter</td><td>Description</td></tr>
        <tr class="uir-machine-row"><td>Entity</td><td>contains Acme</td></tr>
      </tbody></table>
    `;

    await entry.onPageLoad?.({
      url: 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=123',
    });

    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)).toHaveLength(0);
    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toHaveLength(0);
  });

  it('never numbers entry rows, focused edit rows, or total rows in transaction sublists', () => {
    document.body.innerHTML = `
      <table id="item_splits"><tbody>
        <tr class="uir-machine-headerrow"><td class="listheadertdleft">Item</td><td class="listheadertd">Quantity</td></tr>
        <tr class="uir-machine-row" id="itemrow0"><td>Widget A</td><td>5</td></tr>
        <tr class="uir-machine-row" id="itemrow1"><td>Widget B</td><td>10</td></tr>
        <tr class="uir-machine-row-focused listinlinefocusedrow" id="item_row_entry">
          <td><input id="inpt_item" value=""></td>
          <td><input id="quantity" value=""></td>
        </tr>
        <tr class="uir-list-total-row totalrow"><td>Total</td><td>15</td></tr>
      </tbody></table>
    `;

    expect(applySublistLineNumbers(document)).toBe(3);
    const header = document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`);
    expect(header?.textContent).toBe('#');
    const row0 = document.getElementById('itemrow0')!;
    expect(row0.children[0].className).toContain(SUBLIST_LINE_NUMBER_CELL_CLASS);
    expect(row0.children[0].textContent).toBe('1');
    const row1 = document.getElementById('itemrow1')!;
    expect(row1.children[0].className).toContain(SUBLIST_LINE_NUMBER_CELL_CLASS);
    expect(row1.children[0].textContent).toBe('2');

    // Entry row and total row MUST NOT be prepended with line number cell!
    const entryRow = document.getElementById('item_row_entry')!;
    expect(entryRow.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toBeNull();
    expect(entryRow.children[0].querySelector('#inpt_item')).not.toBeNull();

    const totalRow = document.querySelector('.uir-list-total-row')!;
    expect(totalRow.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toBeNull();
  });

  it('uses createNetSuitePlacementLease on anchor record.sublists with clean lifecycle', async () => {
    document.documentElement.innerHTML = `<body>${classicSublist()}</body>`;

    await entry.onPageLoad?.({
      url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
    });

    const slot = document.querySelector('[data-nsp-placement-slot="prepend"]');
    expect(slot).not.toBeNull();
    const header = slot?.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`);
    expect(header).not.toBeNull();
    expect(header?.textContent).toBe('#');
    expect(document.querySelectorAll(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toHaveLength(1);

    await entry.onDisable?.();

    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)).toBeNull();
    expect(document.querySelector(`.${SUBLIST_LINE_NUMBER_CELL_CLASS}`)).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(document.querySelector('[data-nsp-sublist-line-number-cell]')).toBeNull();
  });
});
