// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import inspector, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';
import * as draftService from '../src/core/write/saved-search-draft';

const io = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: io.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: io.begin, completeHighRiskAction: io.complete }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));

// Production Finder, service/witness, observer bus and raw MAIN receiver.
// Only transport/audit IO, catalogue and native SDK/rendering are synthetic.
// Receipts and both removal probes come exclusively from the real receiver.
// Explicitly authored row keys/fields are not account evidence or native UAT.
const receiver = readFileSync('public/page-write-runner.js', 'utf8');
const url = 'https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T&whence=';
const page = window as unknown as Record<string, any>;
let scope: LifecycleScope;
const settleTableReader = () => new Promise<void>(resolve => setTimeout(resolve, 100));

beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, url, scope);
  io.begin.mockResolvedValue({ id: 'fixture-related-retirement-audit' }); io.complete.mockResolvedValue({});
  io.run.mockImplementation(async operation => {
    const envelope = { correlationId: 'nsp_write_related_retirement', expiresAt: Date.now() + 5000, operation,
      pageUrl: url, source: 'netsuite-powertoys-background' };
    return await window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${receiver}\n}())`);
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
});
afterEach(async () => {
  await inspector.onDisable?.({ url }); await scope.dispose(); resetObserverBus();
  document.body.replaceChildren(); delete page.dropdowns; delete page.machines; delete page.setRfType;
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function fixture() {
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Customer"><input name="searchtitle" value="Custom Customer Search"></form>
    <form id="returnfields_form" name="returnfields_form"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"><input type="hidden" id="rffield_hidden" name="rffield" value="">
    <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN","text":"System Notes Fields..."},{"value":"date","text":"Date"}]'></div>
    <table id="returnfields_splits" class="uir-machine-table"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(target, 'offsetParent', { value: document.body });
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = Array.from({ length: 18 }, (_, i) => [`FIXTURE_CUSTOMER_${i + 1}`]);
  const render = () => {
    const template = document.createElement('template');
    template.innerHTML = `<table><tbody>${lines.map(([field], i) => `<tr id="returnfields_row_${i + 1}" class="uir-machine-row" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}"><td></td><td data-field-name="rffield">${field === 'FIXTURE_SN_DATE' ? 'Date' : `Fixture field ${i + 1}`}</td>${'<td>&nbsp;</td>'.repeat(8)}</tr>`).join('')}</tbody></table>`;
    document.querySelector('#returnfields_splits tbody')!.replaceChildren(...template.content.querySelectorAll('tr'));
  };
  const machine = { name: 'returnfields', currentRowNum: 19, dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), buildtable: vi.fn(render),
    insertdata: vi.fn((field: string, line: number) => { lines.splice(line - 1, 0, [field]); }),
    deleteline: vi.fn((line: number) => { lines.splice(line - 1, 1); document.getElementById(`returnfields_row_${line}`)!.remove(); }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['SN', 'date'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); },
    setAndClose: (index: number) => { hidden.value = dropdown.valueArray[index]; } };
  hidden.machine = machine; page.dropdowns = { rffield: dropdown }; page.machines = { returnfields: machine }; page.setRfType = vi.fn(); render();
  const matrix = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('#returnfields_splits tr'), row => [row.id, ...Array.from(row.cells, cell => cell.textContent)]);
  return { lines, machine, matrix };
}

async function addAndReopen() {
  const native = fixture();
  const before = native.matrix();
  const service = vi.spyOn(draftService, 'runAuditedSavedSearchDraft');
  mountSavedSearchFieldFinderLauncher({ url, scope });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
  launcher.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
  const root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(service).toHaveBeenCalledOnce());
  const added = await service.mock.results[0].value;
  expect(added, JSON.stringify(added)).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await vi.waitFor(() => expect(host.hidden).toBe(true));
  expect(added.occurrence?.isCurrent()).toBe(true);
  expect(native.matrix().slice(0, 18)).toEqual(before);
  launcher.click();
  const remove = root.querySelector<HTMLButtonElement>('[aria-label="Remove Results row 19"]')!;
  expect(remove).not.toBeNull();
  return { ...native, before, service, root, host, launcher, remove, added };
}

it.each(['immediate', 'delayed'] as const)('preserves the verified removal outcome after %s audit and Finder resync', async timing => {
  const state = await addAndReopen();
  let finishAudit: (() => void) | undefined;
  if (timing === 'delayed') io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
  state.remove.click();
  await vi.waitFor(() => expect(io.run).toHaveBeenCalledTimes(4));
  const raw = await io.run.mock.results[3].value;
  expect(raw.data).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  if (timing === 'delayed') {
    await vi.waitFor(() => expect(finishAudit).toBeDefined());
    state.remove.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await settleTableReader(); // Deliver the real table reader's 50ms resync while audit is held.
    expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
    expect(state.added.occurrence?.isCurrent()).toBe(false);
    finishAudit!();
  }
  const removed = await state.service.mock.results[1].value;
  expect(removed).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  expect(state.added.occurrence?.isRemovalCurrent()).toBe(true);
  await settleTableReader();
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
  state.launcher.click();
  expect(state.matrix()).toEqual(state.before);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(state.root.querySelector('[aria-label="Remove Results row 19"]')).toBeNull();
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('The draft change was verified');
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('revocation=');
});

it.each(['audit rejection', 'lost return'] as const)('does not turn a consumed certificate into success after %s', async failure => {
  const state = await addAndReopen();
  let rejectAudit: ((error: Error) => void) | undefined;
  if (failure === 'audit rejection') {
    io.complete.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectAudit = reject; }));
  } else {
    const actualTransport = io.run.getMockImplementation()!;
    io.run.mockImplementation(async operation => {
      const response = await actualTransport(operation);
      if (operation.kind === 'savedSearchDraftApply' && operation.action === 'remove') {
        await settleTableReader();
        return { ok: false, error: 'Synthetic lost transport return after actual receiver execution' };
      }
      return response;
    });
  }
  state.remove.click();
  if (failure === 'audit rejection') {
    await vi.waitFor(() => expect(rejectAudit).toBeDefined());
    await settleTableReader();
    rejectAudit!(new Error('Synthetic audit persistence failure'));
  } else await vi.waitFor(() => expect(io.run).toHaveBeenCalledTimes(4));
  const result = await state.service.mock.results[1].value;
  expect(result).toMatchObject(failure === 'audit rejection'
    ? { outcome: 'applied', affectedCount: 1, auditPending: true }
    : { outcome: 'unknown', affectedCount: 0, auditPending: false });
  await settleTableReader();
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); state.launcher.click();
  expect(state.matrix()).toEqual(state.before);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(state.root.querySelector('[aria-label="Remove Results row 19"]')).toBeNull();
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('revocation=');
});

it('keeps genuine pre-target native history invalid even when the public matrix is restored', async () => {
  const state = await addAndReopen();
  state.machine.deleteline.mockImplementation((line: number) => {
    state.lines.splice(line - 1, 1);
    const first = document.getElementById('returnfields_row_1')!;
    first.replaceWith(first.cloneNode(true)); // Survivor changed before the expected target removal.
    document.getElementById(`returnfields_row_${line}`)!.remove();
  });
  state.remove.click();
  await vi.waitFor(() => expect(io.run).toHaveBeenCalledTimes(4));
  const result = await state.service.mock.results[1].value;
  expect(['partial', 'unknown']).toContain(result.outcome);
  expect(state.added.occurrence?.getRevocationReason()).toBe('candidate-history');
  await settleTableReader();
  expect(state.matrix()).toEqual(state.before);
  expect(state.machine.deleteline).toHaveBeenCalledOnce();
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
});

it('preserves a different table-owner diagnostic observed during the consumed removal audit', async () => {
  const state = await addAndReopen();
  let finishAudit: (() => void) | undefined;
  io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
  state.remove.click();
  await vi.waitFor(() => expect(finishAudit).toBeDefined());
  const table = document.getElementById('returnfields_splits')!;
  table.replaceWith(table.cloneNode(true));
  await settleTableReader();
  finishAudit!();
  expect(await state.service.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await settleTableReader();
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); state.launcher.click();
  expect(state.matrix()).toEqual(state.before);
  expect(state.machine.deleteline).toHaveBeenCalledOnce();
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('finder=pruned-table-owner');
});

it.each(['immediate release', 'after another reader interval'] as const)('refuses verified feedback when the table is replaced after pruning and audit has %s', async timing => {
  const state = await addAndReopen();
  let finishAudit: (() => void) | undefined;
  io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
  state.remove.click();
  await vi.waitFor(() => expect(finishAudit).toBeDefined());
  await settleTableReader();
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('finder=pruned-stale');
  const oldTable = document.getElementById('returnfields_splits')!;
  oldTable.replaceWith(oldTable.cloneNode(true));
  if (timing === 'after another reader interval') await settleTableReader();
  finishAudit!();
  await state.service.mock.results[1].value;
  await settleTableReader();
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); state.launcher.click();
  expect(oldTable.isConnected).toBe(false);
  expect(state.added.occurrence?.isRemovalCurrent()).toBe(false);
  expect(state.matrix()).toEqual(state.before);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(state.added.occurrence?.isCurrent()).toBe(false);
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('revocation=');
});

it.each(['survivor row clone', 'survivor cell clone', 'survivor value drift', 'ancestor reparent', 'ancestor replacement', 'field owner change'] as const)(
  'refuses terminal feedback after post-pruning %s without replaying removal', async change => {
    const state = await addAndReopen();
    let finishAudit: (() => void) | undefined;
    io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
    state.remove.click();
    await vi.waitFor(() => expect(finishAudit).toBeDefined());
    await settleTableReader();
    expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('finder=pruned-stale');
    const row = document.getElementById('returnfields_row_1')!;
    if (change === 'survivor row clone') row.replaceWith(row.cloneNode(true));
    else if (change === 'survivor cell clone') row.children[1].replaceWith(row.children[1].cloneNode(true));
    else if (change === 'survivor value drift') row.children[1].textContent = 'Changed after receipt';
    else if (change === 'ancestor reparent') {
      const table = document.getElementById('returnfields_splits')!, wrapper = document.createElement('div');
      table.before(wrapper); wrapper.append(table);
    } else if (change === 'ancestor replacement') {
      const form = document.getElementById('returnfields_form')!; form.replaceWith(form.cloneNode(true));
    } else document.getElementById('inpt_rffield_15')!.setAttribute('form', 'detached-fixture-owner');
    finishAudit!();
    expect(await state.service.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
    await settleTableReader();
    expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
    expect(state.added.occurrence?.isRemovalCurrent()).toBe(false);
    expect(state.added.occurrence?.isCurrent()).toBe(false);
    expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
    expect(state.root.querySelector('[aria-label="Remove Results row 19"]')).toBeNull();
  });

it.each(['same-markup row clone', 'table replacement', 'ancestor replacement'] as const)('refuses a retained remove control after %s before resync', async change => {
  const state = await addAndReopen();
  const node = document.getElementById(change === 'same-markup row clone' ? 'returnfields_row_19'
    : change === 'table replacement' ? 'returnfields_splits' : 'returnfields_form')!;
  node.replaceWith(node.cloneNode(true));
  state.remove.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await settleTableReader();
  expect(state.machine.deleteline).not.toHaveBeenCalled();
  expect(state.service).toHaveBeenCalledOnce(); // Addition only; removal rejected at real Finder read.
  expect(state.added.occurrence?.isCurrent()).toBe(false);
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
});

it('retains verified feedback with owned decoration after pruning on the unchanged native table', async () => {
  const state = await addAndReopen();
  let finishAudit: (() => void) | undefined;
  io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
  state.remove.click();
  await vi.waitFor(() => expect(finishAudit).toBeDefined());
  await settleTableReader();
  const badge = document.createElement('span'); badge.dataset.nspInjected = 'line-id-overlay';
  document.querySelector('#returnfields_row_1 td')!.append(badge);
  finishAudit!();
  await state.service.mock.results[1].value;
  await settleTableReader();
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); state.launcher.click();
  expect(state.matrix()).toEqual(state.before);
  expect(state.added.occurrence?.isRemovalCurrent()).toBe(true);
  expect(state.added.occurrence?.isCurrent()).toBe(false);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('The draft change was verified');
});

it('releases the Finder owner during pending removal audit without reviving a control or replaying deletion', async () => {
  const state = await addAndReopen();
  let finishAudit: (() => void) | undefined;
  io.complete.mockImplementationOnce(() => new Promise<void>(resolve => { finishAudit = resolve; }));
  state.remove.click();
  await vi.waitFor(() => expect(finishAudit).toBeDefined());
  await settleTableReader();
  await inspector.onDisable?.({ url });
  expect(state.host.isConnected).toBe(false);
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  state.remove.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  finishAudit!();
  await state.service.mock.results[1].value;
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(state.matrix()).toEqual(state.before);
  expect(state.added.occurrence?.isCurrent()).toBe(false);
  expect(document.querySelector('[data-nsp-field-finder-palette="1"]')).toBeNull();
  expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  mountSavedSearchFieldFinderLauncher({ url, scope });
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
  const replacement = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!.shadowRoot!;
  expect(replacement.querySelector('[aria-label="Remove Results row 19"]')).toBeNull();
  expect(replacement.querySelector('[aria-busy="true"]')).toBeNull();
  expect(replacement.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('revocation=');
});
