// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import entry from '../src/modules/line-id-overlay/module.entry';
import numbering from '../src/modules/sublist-line-numbers/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { PAGE_READ_MAIN_WORLD_SOURCE } from '../src/core/messaging/page-read-operations';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';

// Only the external browser transport/executor is controlled. The real typed
// reader, broker validation, source generation, observers and modules run here.
const runtime = vi.hoisted(() => ({ id: 'fixture-extension', sendMessage: vi.fn() }));
const userScripts = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime, userScripts } }));
interface Pending {
  request: { command: string; correlationId: string; payload: { sublists: string[] } };
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}
const pending: Pending[] = [];
const scopes: LifecycleScope[] = [];
const nextTurn = globalThis.setTimeout.bind(globalThis);
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => nextTurn(resolve, 0)); };
const badges = (doc = document) => [...doc.querySelectorAll<HTMLElement>('.nsp-line-id-badge')];
const rows = (doc = document) => [...doc.querySelectorAll<HTMLTableRowElement>('tr.uir-machine-row')];
const scope = () => { const value = new LifecycleScope(); scopes.push(value); return value; };
const context = () => ({ url: location.href, settings: {}, scope: scope(), uiAdapter: resolveNetSuiteUiAdapter(document) });
function row(index: number, doc = document) {
  const result = doc.createElement('tr'); result.className = 'uir-machine-row';
  result.innerHTML = `<td><input value="native-${index}"><span class="peer">peer-${index}</span></td>`;
  return result;
}
function fixture(count = 20, doc = document) {
  doc.body.innerHTML = '<div class="uir-machine-table-container"><table class="uir-machine-table" id="item_splits"><tbody><tr class="uir-machine-headerrow"><td class="listheadertd">Item</td></tr></tbody></table></div>';
  for (let i = 0; i < count; i++) doc.querySelector('tbody')!.append(row(i, doc));
}
function respond(item: Pending, count: number, prefix = 'key-') {
  item.resolve([{ documentId: 'fixture-document', frameId: 0, result: {
    source: PAGE_READ_MAIN_WORLD_SOURCE, command: item.request.command, correlationId: item.request.correlationId,
    result: { ok: true, data: { item: Array.from({ length: count }, (_, i) => prefix + i) } },
  } }]);
}
beforeEach(() => {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1');
  document.documentElement.className = 'uif2 uif13 uif10'; document.body.dataset.pageTheme = 'refreshed';
  userScripts.execute.mockImplementation((injection: { js: [{ code: string }] }) => {
    const serialized = injection.js[0].code.match(/const __NSP_DIRECT_PAGE_READ__ = Object\.freeze\((\{[^\n]+\})\);/)?.[1];
    if (!serialized) throw new Error('Missing real generated executor envelope');
    const request = JSON.parse(serialized) as Pending['request'];
    expect(request.command).toBe('getLineIds'); expect(request.payload.sublists).toEqual(['item']);
    return new Promise((resolve, reject) => pending.push({ request, resolve, reject }));
  });
  runtime.sendMessage.mockImplementation(message => runPageReadOperationInBackground(message, {
    id: runtime.id, frameId: 0, tab: { id: 1, url: location.href }, url: location.href,
  }));
});
afterEach(async () => {
  vi.useRealTimers();
  await entry.onDisable?.({ url: location.href }); await numbering.onDisable();
  for (const value of scopes.splice(0)) await value.dispose();
  for (const item of pending) respond(item, 0);
  await settle(); pending.length = 0;
  resetObserverBus(); document.body.innerHTML = ''; vi.resetAllMocks();
});

describe('Line ID mount read coalescing through the actual broker', () => {
  it.each([true, false])('holds one unsettled dispatch across 12 native batches (numbering=%s)', async numbered => {
    fixture(); const ctx = context();
    if (numbered) { await numbering.onPageLoad(ctx); await settle(); }
    const nativeInputs = [...document.querySelectorAll('input')];
    const peers = [...document.querySelectorAll('.peer')]; nativeInputs[0].focus(); nativeInputs[0].value = 'edited native value';
    await entry.onEnable?.(ctx); await settle();
    for (let i = 20; i < 32; i++) { document.querySelector('tbody')!.append(row(i)); await settle(); }
    // Production regression: previously 25 dispatches with numbering, 13 without.
    expect(pending, 'one unsettled module dispatch despite separated native mutations').toHaveLength(1);
    expect(badges()).toHaveLength(0);
    respond(pending[0], 20, 'obsolete-'); await settle();
    expect(badges(), 'dirty snapshot must never attach before latest replay').toHaveLength(0);
    expect(pending).toHaveLength(2); respond(pending[1], 32); await settle();
    expect(badges()).toHaveLength(32);
    expect(badges().map(b => b.shadowRoot!.textContent)).toEqual(Array.from({ length: 32 }, (_, i) => expect.stringContaining(`key key-${i}`)));
    expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(numbered ? 32 : 0);
    if (numbered) expect([...document.querySelectorAll('.pt-line-number-cell')].map(cell => cell.firstChild?.textContent)).toEqual(Array.from({ length: 32 }, (_, i) => String(i + 1)));
    expect([...document.querySelectorAll('input')].slice(0, 20)).toEqual(nativeInputs);
    expect([...document.querySelectorAll('.peer')].slice(0, 20)).toEqual(peers);
    expect(document.activeElement).toBe(nativeInputs[0]); expect(nativeInputs[0].value).toBe('edited native value');
    const batches = getObserverBusDiagnostics().deliveryBatches; await settle();
    expect(pending).toHaveLength(2); expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
    await entry.onDisable?.(ctx); expect(badges()).toHaveLength(0);
    document.querySelector('tbody')!.append(row(32)); await settle();
    expect(pending).toHaveLength(2);
    expect(document.querySelectorAll('.pt-line-number-cell')).toHaveLength(numbered ? 33 : 0);
    expect([...document.querySelectorAll('input')].slice(0, 20)).toEqual(nativeInputs);
    expect([...document.querySelectorAll('.peer')].slice(0, 20)).toEqual(peers);
    expect(document.activeElement).toBe(nativeInputs[0]); expect(nativeInputs[0].value).toBe('edited native value');
  });

  it('invalidates immediately on a relevant class change even with identical row/key identities', async () => {
    fixture(2); await entry.onEnable?.(context()); await settle();
    rows()[0].classList.add('native-selected'); await settle();
    expect(pending).toHaveLength(1);
    respond(pending[0], 2, 'obsolete-'); await settle();
    expect(badges()).toHaveLength(0); expect(pending).toHaveLength(2);
    respond(pending[1], 2, 'current-'); await settle();
    expect(badges()[0].shadowRoot!.textContent).toContain('current-0');
    expect(pending).toHaveLength(2);
  });

  it('coalesces continued churn during a current replay and then settles without a fourth dispatch', async () => {
    fixture(2); await entry.onEnable?.(context()); await settle();
    rows()[0].classList.add('native-selected'); await settle();
    respond(pending[0], 2, 'obsolete-initial-'); await settle();
    expect(pending).toHaveLength(2); expect(badges()).toHaveLength(0);
    for (let i = 0; i < 4; i++) {
      rows()[0].classList.add(`native-change-${i}`); await settle();
      expect(pending).toHaveLength(2);
    }
    respond(pending[1], 2, 'obsolete-replay-'); await settle();
    expect(pending).toHaveLength(3); expect(badges()).toHaveLength(0);
    respond(pending[2], 2, 'latest-'); await settle();
    expect(badges().map(b => b.shadowRoot!.textContent)).toEqual([
      expect.stringContaining('latest-0'), expect.stringContaining('latest-1'),
    ]);
    const stable = badges(); const batches = getObserverBusDiagnostics().deliveryBatches;
    await settle(); expect(pending).toHaveLength(3);
    expect(badges()).toEqual(stable); expect(getObserverBusDiagnostics().deliveryBatches).toBe(batches);
  });

  it.each(['key', 'reorder', 'tbody', 'table'] as const)('replays the latest %s snapshot once', async mutation => {
    fixture(2); await entry.onEnable?.(context()); await settle();
    const originals = rows();
    if (mutation === 'key') originals[0].setAttribute('data-lineuniquekey', 'changed');
    if (mutation === 'reorder') document.querySelector('tbody')!.prepend(originals[1]);
    if (mutation === 'tbody') {
      const body = document.createElement('tbody'); body.append(row(50), row(51)); document.querySelector('tbody')!.replaceWith(body);
    }
    if (mutation === 'table') {
      const table = document.createElement('table'); table.id = 'item_splits'; table.className = 'uir-machine-table';
      const body = document.createElement('tbody'); body.append(row(60), row(61)); table.append(body); document.querySelector('table')!.replaceWith(table);
    }
    await settle(); expect(pending).toHaveLength(1);
    respond(pending[0], 2, 'obsolete-'); await settle(); expect(badges()).toHaveLength(0);
    expect(pending).toHaveLength(2); respond(pending[1], 2, 'latest-'); await settle();
    expect(badges().map(b => b.shadowRoot!.textContent)).toEqual([expect.stringContaining('latest-0'), expect.stringContaining('latest-1')]);
    if (mutation === 'reorder') expect(rows()).toEqual([originals[1], originals[0]]);
    await settle(); expect(pending).toHaveLength(2);
  });

  it('reconciles badges into and out of numbering first cells and preserves native peers', async () => {
    fixture(2); const ctx = context(); const inputs = [...document.querySelectorAll('input')];
    await entry.onEnable?.(ctx); await settle(); respond(pending[0], 2); await settle();
    const initialBadge = badges()[0]; expect(initialBadge.parentElement).toBe(inputs[0].parentElement);
    await numbering.onPageLoad(ctx); await settle(); expect(pending).toHaveLength(2);
    respond(pending[1], 2); await settle();
    const numberedBadge = badges()[0]; expect(numberedBadge.parentElement?.classList.contains('pt-line-number-cell')).toBe(true);
    expect(initialBadge.isConnected).toBe(false);
    await numbering.onDisable(); await settle(); expect(numberedBadge.isConnected).toBe(false);
    expect(pending).toHaveLength(3); respond(pending[2], 2); await settle();
    expect(badges()).toHaveLength(2); expect(badges()[0].parentElement).toBe(inputs[0].parentElement);
    expect([...document.querySelectorAll('input')]).toEqual(inputs); expect(document.querySelectorAll('.peer')).toHaveLength(2);
    await settle(); expect(pending).toHaveLength(3);
  });

  it('replays one dirty read after executor rejection, and allows a later native retry', async () => {
    fixture(1); await entry.onEnable?.(context()); await settle();
    rows()[0].classList.add('native-selected'); await settle();
    pending[0].reject(new Error('fixture executor failure')); await settle();
    expect(pending).toHaveLength(2); expect(badges()).toHaveLength(0);
    pending[1].reject(new Error('fixture replay failure')); await settle();
    expect(pending).toHaveLength(2);
    rows()[0].setAttribute('data-lineuniquekey', 'retry'); await settle(); expect(pending).toHaveLength(3);
    respond(pending[2], 1, 'retry-'); await settle(); expect(badges()[0].shadowRoot!.textContent).toContain('retry-0');
  });

  it('releases the module promise after the unchanged 4s request plus broker allowance without canceling execution', async () => {
    vi.useFakeTimers();
    fixture(1); await entry.onEnable?.(context()); await settle();
    rows()[0].classList.add('native-selected'); await settle(); expect(pending).toHaveLength(1);
    expect(runtime.sendMessage.mock.calls[0][0].timeoutMs).toBe(4000);
    await vi.advanceTimersByTimeAsync(4000); expect(pending).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(250);
    // Executor 0 is still physically pending. Only the typed module promise settled.
    expect(pending).toHaveLength(2); expect(badges()).toHaveLength(0);
    respond(pending[1], 1, 'after-timeout-'); await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers(); await settle(); expect(badges()[0].shadowRoot!.textContent).toContain('after-timeout-0');
    respond(pending[0], 1, 'late-executor-'); await settle();
    expect(badges()[0].shadowRoot!.textContent).toContain('after-timeout-0'); expect(pending).toHaveLength(2);
  });

  it.each((['disable', 'scope', 'url', 'frame'] as const).flatMap(retirement => [
    { retirement, replay: false }, { retirement, replay: true },
  ]))('retires dirty intent on $retirement before completion (replay=$replay)', async ({ retirement, replay }) => {
    if (retirement === 'frame') {
      document.documentElement.className = ''; delete document.body.dataset.pageTheme;
      document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
      const frameDoc = document.querySelector('iframe')!.contentDocument!; frameDoc.body.className = 'uir-classic'; fixture(1, frameDoc);
    } else fixture(1);
    const ctx = context(); const oldDoc = ctx.uiAdapter.contentDocument;
    await entry.onEnable?.(ctx); await settle(); rows(oldDoc)[0].classList.add('native-selected'); await settle();
    expect(pending).toHaveLength(1);
    if (replay) {
      respond(pending[0], 1, 'obsolete-'); await settle(); expect(pending).toHaveLength(2);
      expect(badges(oldDoc)).toHaveLength(0);
      rows(oldDoc)[0].classList.add('native-selected-again'); await settle();
    }
    if (retirement === 'disable') await entry.onDisable?.(ctx);
    if (retirement === 'scope') await ctx.scope.dispose();
    if (retirement === 'url') (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(location.href.replace('id=1', 'id=2'));
    if (retirement === 'frame') {
      const replacement = document.createElement('iframe'); replacement.id = 'classicIframe'; document.querySelector('iframe')!.replaceWith(replacement);
      replacement.contentDocument!.body.className = 'uir-classic'; fixture(1, replacement.contentDocument!);
      expect(ctx.uiAdapter.contentDocument).not.toBe(oldDoc);
    }
    respond(pending.at(-1)!, 1, 'retired-'); await settle();
    expect(badges(oldDoc)).toHaveLength(0); expect(badges(ctx.uiAdapter.contentDocument)).toHaveLength(0); expect(pending).toHaveLength(replay ? 2 : 1);
  });

  it('keeps new mount ownership when the old executor and old scope finish later', async () => {
    fixture(1); const old = context(); await entry.onEnable?.(old); await settle();
    rows()[0].classList.add('native-selected'); await settle();
    const current = context(); await entry.onPageLoad?.(current); await settle(); expect(pending).toHaveLength(2);
    respond(pending[1], 1, 'current-'); await settle(); const currentBadge = badges()[0];
    await old.scope.dispose(); respond(pending[0], 1, 'retired-'); await settle();
    expect(badges()).toEqual([currentBadge]); expect(currentBadge.shadowRoot!.textContent).toContain('current-0'); expect(pending).toHaveLength(2);
    await current.scope.dispose(); expect(badges()).toHaveLength(0);
  });
});
