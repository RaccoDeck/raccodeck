// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import workbench, {
  attachSublistLineNumbers,
  cleanupSublistLineNumbers,
} from '../src/modules/sublist-workbench/module.entry';
import peer, {
  applySublistLineNumbers,
  cleanupSublistLineNumbers as cleanupPeer,
} from '../src/modules/sublist-line-numbers/module.entry';

const URL = 'https://example.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1';
const CELL = '[data-nsp-sublist-line-number-cell="1"]';
const STYLE = '[data-nsp-native-bridge="sublist-workbench-lines"]';

function sublist(id = 'item'): string {
  return `<table id="${id}_splits" class="uir-machine-table"><tbody>
    <tr class="uir-machine-headerrow"><td id="${id}_header">Item</td><td>Quantity</td></tr>
    <tr class="uir-machine-row"><td id="${id}_business">Widget</td><td>2</td></tr>
  </tbody></table>`;
}

describe('Workbench line-number ownership with the real peer producer', () => {
  afterEach(async () => {
    await peer.onDisable?.();
    cleanupSublistLineNumbers(document);
    cleanupPeer(document);
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('removes its own column but preserves real peer cells, headers, and native state', () => {
    document.body.innerHTML = `<section id="own">${sublist()}</section>`;
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const own = Array.from(document.querySelectorAll(CELL));
    document.body.insertAdjacentHTML('beforeend', `<section id="peer">${sublist('expense')}</section>`);
    expect(applySublistLineNumbers(document)).toBe(2);
    const peerNodes = Array.from(document.querySelectorAll('#peer ' + CELL));
    const peerHtml = peerNodes.map((node) => node.outerHTML);
    const nativeHeader = document.querySelector('#expense_header')!;
    const business = document.querySelector('#expense_business')!;
    const input = document.createElement('input');
    input.value = 'unsaved value';
    business.append(input);
    input.focus();

    expect(cleanupSublistLineNumbers(document)).toBe(1);
    expect(own.every((node) => !node.isConnected)).toBe(true);
    expect(peerNodes.every((node) => node.isConnected)).toBe(true);
    expect(peerNodes.map((node) => node.outerHTML)).toEqual(peerHtml);
    expect(document.querySelector('#expense_header')).toBe(nativeHeader);
    expect(document.querySelector('#expense_business')).toBe(business);
    expect(business.firstChild?.textContent).toBe('Widget');
    expect(input.value).toBe('unsaved value');
    expect(document.activeElement).toBe(input);
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('keeps a peer-first column through Workbench attach, remount and disable', async () => {
    document.body.innerHTML = sublist();
    const headerRow = document.querySelector('.uir-machine-headerrow')!;
    const bodyRow = document.querySelector('.uir-machine-row')!;
    const nativeHeaders = Array.from(headerRow.children);
    const nativeCells = Array.from(bodyRow.children);
    // Exercise the peer entry's placement and observer lifecycle, as well as its producer.
    await peer.onPageLoad?.({ url: URL });
    const peerNodes = Array.from(document.querySelectorAll(CELL));
    expect(peerNodes).toHaveLength(2);
    expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(1);
    expect(attachSublistLineNumbers(document)).toEqual([]);
    await workbench.onEnable?.({ url: URL });
    await workbench.onEnable?.({ url: URL });
    await workbench.onDisable?.({ url: URL });
    expect(peerNodes.every((node) => node.isConnected)).toBe(true);
    expect(document.querySelectorAll(CELL)).toHaveLength(peerNodes.length);
    expect(document.querySelector(STYLE)).toBeNull();
    await peer.onDisable?.();
    expect(Array.from(headerRow.children)).toEqual(nativeHeaders);
    expect(Array.from(bodyRow.children)).toEqual(nativeCells);
    expect(headerRow.textContent).toBe('ItemQuantity');
    expect(bodyRow.textContent).toBe('Widget2');
  });

  it('allows peer takeover after Workbench-first cleanup without duplicates or stale cleanup damage', async () => {
    document.body.innerHTML = sublist();
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const ownHeader = document.querySelector(CELL)!;
    const headerRow = document.querySelector('.uir-machine-headerrow')!;
    const bodyRow = document.querySelector('.uir-machine-row')!;
    const nativeHeaders = Array.from(headerRow.children).slice(1);
    const nativeCells = Array.from(bodyRow.children).slice(1);
    await peer.onPageLoad?.({ url: URL });
    expect(applySublistLineNumbers(document)).toBe(0);
    expect(Array.from(headerRow.querySelectorAll(CELL), (cell) => ({
      tag: cell.tagName, parent: cell.parentElement?.tagName, text: cell.textContent,
    }))).toEqual([{ tag: 'TH', parent: 'TR', text: 'Line' }]);
    expect(Array.from(headerRow.children).slice(1)).toEqual(nativeHeaders);
    expect(Array.from(bodyRow.children).slice(1)).toEqual(nativeCells);
    expect(ownHeader.isConnected).toBe(true);
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    expect(document.querySelectorAll(CELL)).toHaveLength(2);
    expect(cleanupSublistLineNumbers(document)).toBe(1);
    await vi.waitFor(() => expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(1));
    const peerHeader = document.querySelector('.pt-line-number-header')!;
    expect(cleanupSublistLineNumbers(document)).toBe(0);
    expect(attachSublistLineNumbers(document)).toEqual([]);
    expect(peerHeader.isConnected).toBe(true);
    expect(document.querySelectorAll(CELL)).toHaveLength(2);
    await peer.onDisable?.();
    expect(Array.from(headerRow.children)).toEqual(nativeHeaders);
    expect(Array.from(bodyRow.children)).toEqual(nativeCells);
    expect(headerRow.textContent).toBe('ItemQuantity');
    expect(bodyRow.textContent).toBe('Widget2');
  });

  it('does not claim or erase foreign shared cells and table state', () => {
    document.body.innerHTML = sublist();
    const table = document.querySelector('table')!;
    table.setAttribute('data-nsp-sublist-line-numbered', '1');
    const foreign = document.createElement('td');
    foreign.setAttribute('data-nsp-sublist-line-number-cell', '1');
    foreign.textContent = 'foreign';
    table.querySelector('tr')!.prepend(foreign);
    const before = table.outerHTML;
    expect(cleanupSublistLineNumbers(document)).toBe(0);
    expect(attachSublistLineNumbers(document)).toEqual([]);
    expect(table.outerHTML).toBe(before);
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('preserves a late Workbench owner before the pending peer lease reconciles', async () => {
    document.body.innerHTML = '';
    await peer.onPageLoad?.({ url: URL });
    document.body.innerHTML = sublist();
    const header = document.querySelector('.uir-machine-headerrow')!;
    const row = document.querySelector('.uir-machine-row')!;
    const nativeHeaders = Array.from(header.children);
    const nativeCells = Array.from(row.children);
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const workbenchNumbers = Array.from(document.querySelectorAll(CELL));
    const before = document.querySelector('table')!.outerHTML;
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(Array.from(header.querySelectorAll(CELL), (cell) => ({
      tag: cell.tagName, parent: cell.parentElement?.tagName, text: cell.textContent,
    }))).toEqual([{ tag: 'TH', parent: 'TR', text: 'Line' }]);
    expect(document.querySelector('table')!.outerHTML).toBe(before);
    expect(workbenchNumbers.every((node) => node.isConnected)).toBe(true);
    expect(Array.from(header.children).slice(1)).toEqual(nativeHeaders);
    expect(Array.from(row.children).slice(1)).toEqual(nativeCells);
    expect(cleanupSublistLineNumbers(document)).toBe(1);
    await vi.waitFor(() => expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(1));
    expect(header.querySelectorAll(CELL)).toHaveLength(1);
    expect(row.querySelectorAll(CELL)).toHaveLength(1);
    await peer.onDisable?.();
    expect(Array.from(header.children)).toEqual(nativeHeaders);
    expect(Array.from(row.children)).toEqual(nativeCells);
    expect(header.textContent).toBe('ItemQuantity');
    expect(row.textContent).toBe('Widget2');
  });

  it('retires stale Workbench nodes without erasing a real peer replacement or its table state', () => {
    document.body.innerHTML = sublist();
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const stale = Array.from(document.querySelectorAll(CELL));
    const table = document.querySelector('table')!;
    // Native rerender keeps the table while replacing its descendants.
    table.innerHTML = '<tbody><tr class="uir-machine-headerrow"><td>Item</td><td>Quantity</td></tr><tr><td>Service</td><td>7</td></tr></tbody>';
    expect(applySublistLineNumbers(document)).toBe(2);
    const current = table.outerHTML;
    expect(cleanupSublistLineNumbers(document)).toBe(0);
    expect(stale.every((node) => !node.hasAttribute('data-nsp-sublist-workbench-lines'))).toBe(true);
    expect(table.outerHTML).toBe(current);
    expect(attachSublistLineNumbers(document)).toEqual([]);
    expect(document.querySelectorAll(CELL)).toHaveLength(2);
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('preserves ceded cell markers, external table overrides and unregistered lookalike cells', () => {
    document.body.innerHTML = sublist();
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const table = document.querySelector('table')!;
    const ceded = document.querySelector<HTMLElement>(CELL)!;
    ceded.setAttribute('data-nsp-sublist-workbench-lines', 'external-owner');
    table.setAttribute('data-nsp-sublist-line-numbered', 'external-owner');
    const foreign = document.createElement('td');
    foreign.className = 'nsp-sublist-line-number-cell';
    foreign.setAttribute('data-nsp-sublist-line-number-cell', '1');
    foreign.setAttribute('data-nsp-sublist-workbench-lines', '');
    foreign.textContent = 'foreign';
    table.querySelectorAll('tr')[1].append(foreign);
    expect(cleanupSublistLineNumbers(document)).toBe(0);
    expect(ceded.isConnected).toBe(true);
    expect(ceded.getAttribute('data-nsp-sublist-workbench-lines')).toBe('external-owner');
    expect(foreign.isConnected).toBe(true);
    expect(foreign.getAttribute('data-nsp-sublist-workbench-lines')).toBe('');
    expect(table.getAttribute('data-nsp-sublist-line-numbered')).toBe('external-owner');
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('cleans only the selected subtree and retains the remaining owned stylesheet', () => {
    document.body.innerHTML = `<section id="a">${sublist()}</section><section id="b">${sublist('expense')}</section>`;
    expect(attachSublistLineNumbers(document)).toHaveLength(2);
    expect(cleanupSublistLineNumbers(document.querySelector('#a')!)).toBe(1);
    expect(document.querySelector('#a ' + CELL)).toBeNull();
    expect(document.querySelectorAll('#b ' + CELL)).toHaveLength(2);
    expect(document.querySelector('#expense_splits')?.getAttribute('data-nsp-sublist-line-numbered')).toBe('1');
    expect(document.querySelector(STYLE)).not.toBeNull();
    expect(cleanupSublistLineNumbers(document.querySelector('#expense_splits')!)).toBe(1);
    expect(document.querySelector(STYLE)).toBeNull();
  });

  it('keeps shell and sibling document state outside embedded Classic cleanup', () => {
    document.body.innerHTML = sublist('shell');
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    const shellNodes = Array.from(document.querySelectorAll(CELL));
    document.body.dataset.pageTheme = 'next';
    document.body.insertAdjacentHTML('beforeend', '<iframe id="classicIframe"></iframe><iframe id="other"></iframe>');
    const content = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const sibling = document.querySelector<HTMLIFrameElement>('#other')!.contentDocument!;
    content.body.innerHTML = sublist();
    sibling.body.innerHTML = sublist('sibling');
    expect(attachSublistLineNumbers(document)).toHaveLength(1);
    expect(attachSublistLineNumbers(sibling)).toHaveLength(1);
    const siblingNodes = Array.from(sibling.querySelectorAll(CELL));
    expect(cleanupSublistLineNumbers(document)).toBe(1);
    expect(content.querySelector(CELL)).toBeNull();
    expect(content.querySelector(STYLE)).toBeNull();
    expect(shellNodes.every((node) => node.isConnected)).toBe(true);
    expect(siblingNodes.every((node) => node.isConnected)).toBe(true);
    expect(document.querySelector(STYLE)).not.toBeNull();
    expect(sibling.querySelector(STYLE)).not.toBeNull();
    cleanupSublistLineNumbers(sibling);
    delete document.body.dataset.pageTheme;
    document.querySelector('#classicIframe')!.remove();
    cleanupSublistLineNumbers(document);
  });
});
