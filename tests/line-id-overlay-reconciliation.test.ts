// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import entry from '../src/modules/line-id-overlay/module.entry';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

const bridge = vi.hoisted(() => ({ getLineIds: vi.fn() }));
vi.mock('../src/core/page-bridge/page-bridge', () => bridge);
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
const context = () => ({ url: location.href, settings: {} });
const badges = () => [...document.querySelectorAll<HTMLElement>('.nsp-line-id-badge')];
function nativeRow(label: string): HTMLTableRowElement {
  const row = document.createElement('tr'); row.className = 'uir-machine-row';
  const cell = document.createElement('td'); cell.textContent = label; row.append(cell); return row;
}

describe('line ID reconciliation through real observers', () => {
  afterEach(async () => { await entry.onDisable?.(context()); resetObserverBus(); vi.resetAllMocks(); document.body.innerHTML = ''; });
  it('marks only its created badge hosts as owned for native row readers', async () => {
    document.body.innerHTML = '<table id="item_splits" class="uir-machine-table"><tbody><tr class="uir-machine-row"><td>Native first</td></tr><tr class="uir-machine-row"><td>Native second</td></tr></tbody></table>';
    const cells = [...document.querySelectorAll('td')];
    bridge.getLineIds.mockResolvedValue({ ok: true, data: { item: ['101', 'new'] } });
    await entry.onEnable?.(context()); await settle();
    expect(badges()).toHaveLength(2);
    for (const badge of badges()) {
      expect(badge.getAttribute('data-nsp-injected')).toBe('line-id-overlay');
      expect(badge.shadowRoot).not.toBeNull();
    }
    expect([...document.querySelectorAll('td')]).toEqual(cells);
    expect(cells.map(cell => cell.textContent)).toEqual(['Native first', 'Native second']);
    expect(document.querySelector('table[data-nsp-injected], tr[data-nsp-injected], td[data-nsp-injected]')).toBeNull();
  });
  it('reconciles reorder, changed keys, new rows and tbody replacement, then settles', async () => {
    let keys = ['101', '102'];
    bridge.getLineIds.mockImplementation(async () => ({ ok: true, data: { item: keys } }));
    document.body.innerHTML = '<table id="item_splits" class="uir-machine-table"><tbody><tr class="uir-machine-row" id="a"><td>A</td></tr><tr class="uir-machine-row" id="b"><td>B</td></tr></tbody></table>';
    await entry.onEnable?.(context()); await settle();
    expect(badges().map(b => b.shadowRoot?.textContent)).toEqual([expect.stringContaining('key 101'), expect.stringContaining('key 102')]);
    const stableBadge = badges()[0];
    document.body.append(document.createElement('aside')); await settle();
    expect(badges()[0]).toBe(stableBadge);
    const tbody = document.querySelector('tbody')!;
    keys = ['102', '103', 'new'];
    tbody.prepend(document.getElementById('b')!);
    tbody.append(nativeRow('C'));
    expect(tbody.querySelectorAll('tr.uir-machine-row')).toHaveLength(3);
    expect(tbody.querySelectorAll('td:first-child')).toHaveLength(3);
    await settle();
    expect(badges().map(b => b.shadowRoot?.textContent)).toEqual([expect.stringContaining('key 102'), expect.stringContaining('key 103'), expect.stringContaining('new')]);
    keys = ['104'];
    const replacement = document.createElement('tbody'); replacement.append(nativeRow('Replacement')); tbody.replaceWith(replacement);
    await settle();
    expect(badges()).toHaveLength(1); expect(badges()[0].shadowRoot?.textContent).toContain('key 104');
    keys = ['105']; replacement.querySelector('tr')!.setAttribute('data-lineuniquekey', '105'); await settle();
    expect(badges()[0].shadowRoot?.textContent).toContain('key 105');
    const calls = bridge.getLineIds.mock.calls.length;
    const batches = getObserverBusDiagnostics().deliveryBatches;
    await settle();
    expect(bridge.getLineIds).toHaveBeenCalledTimes(calls);
    expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
  });
  it('drops a delayed old iframe response and cleans only the exact current owner', async () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const docA = frame.contentDocument!; docA.body.className = 'uir-classic';
    docA.body.innerHTML = '<table class="uir-machine-table" id="item_splits"><tbody><tr class="uir-machine-row"><td>A</td></tr></tbody></table>';
    const adapter = resolveNetSuiteUiAdapter(document); expect(adapter.contentDocument).toBe(docA);
    let resolve!: (response: { ok: true; data: Record<string, string[]> }) => void;
    bridge.getLineIds.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const oldScope = new LifecycleScope(); await entry.onEnable?.({ ...context(), uiAdapter: adapter, scope: oldScope });
    const newFrame = document.createElement('iframe'); newFrame.id = 'classicIframe'; frame.replaceWith(newFrame);
    const docB = newFrame.contentDocument!; docB.body.className = 'uir-classic';
    docB.body.innerHTML = '<table class="uir-machine-table" id="item_splits"><tbody><tr class="uir-machine-row"><td>B</td></tr></tbody></table>';
    expect(adapter.contentDocument).toBe(docB);
    resolve({ ok: true, data: { item: ['old'] } }); await settle(); expect(docA.querySelector('.nsp-line-id-badge')).toBeNull();
    bridge.getLineIds.mockResolvedValue({ ok: true, data: { item: ['current'] } });
    const newScope = new LifecycleScope(); await entry.onPageLoad?.({ ...context(), uiAdapter: adapter, scope: newScope }); await settle();
    await oldScope.dispose(); expect(docB.querySelector('.nsp-line-id-badge')).not.toBeNull();
    await newScope.dispose(); expect(docB.querySelector('.nsp-line-id-badge')).toBeNull();
  });
  it('invalidates pending responses on disable and keeps newer ownership after old scope disposal', async () => {
    const first = new LifecycleScope(); const second = new LifecycleScope();
    document.body.innerHTML = '<table id="item_splits" class="uir-machine-table"><tbody><tr class="uir-machine-row"><td>A</td></tr></tbody></table>';
    let resolve!: (response: { ok: true; data: Record<string, string[]> }) => void;
    bridge.getLineIds.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    await entry.onEnable?.({ ...context(), scope: first });
    await entry.onDisable?.(context());
    resolve({ ok: true, data: { item: ['old'] } }); await settle();
    expect(badges()).toHaveLength(0);
    bridge.getLineIds.mockResolvedValue({ ok: true, data: { item: ['current'] } });
    await entry.onEnable?.({ ...context(), scope: second }); await settle(); await first.dispose();
    expect(badges()).toHaveLength(1);
    await second.dispose(); expect(badges()).toHaveLength(0);
  });
});
