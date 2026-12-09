// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const io = vi.hoisted(() => {
  const state: Record<string, unknown> = {}, captured: { listener?: (...args: any[]) => any } = {};
  const event = { addListener: vi.fn() }, stop = Error('Stop unrelated startup after actual dispatcher');
  return { state, captured, stop, writes: 0, gateAt: 4, gate: undefined as undefined | (() => Promise<void>), dropReturn: false, raw: [] as any[], browser: {
    runtime: { id: 'related-diagnostic-fixture', onInstalled: event, sendMessage: vi.fn(), onMessage: { addListener: vi.fn((listener: any) => { captured.listener = listener; throw stop; }) } },
    tabs: { onUpdated: event, onRemoved: event, onActivated: event },
    scripting: { executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) => {
      const result = await injection.func(...injection.args); io.raw.push(result); return [{ frameId: 0, result }];
    }) },
    storage: { local: {
      get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => Object.fromEntries((Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state)).map(key => [key, structuredClone(state[key])]))),
      set: vi.fn(async (values: Record<string, unknown>) => { io.writes++; if (io.writes === io.gateAt) await io.gate?.(); Object.assign(state, structuredClone(values)); }),
    } },
  } };
});
vi.mock('wxt/browser', () => ({ browser: io.browser }));
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import * as service from '../src/core/write/saved-search-draft';
import inspector, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { isAuditStorageMutationEnvelope } from '../src/core/messaging/audit-storage-mutations';

// Same production boundaries as the18x10 order characterization. Native widgets
// here use two committed rows to focus callback/host failures; no authored receipt,
// ACK or probe, and no begin/runner/receiver replacement. Non-audit IO is Promise-capable.
let scope: LifecycleScope, sequence = 0;
beforeEach(async () => {
  vi.clearAllMocks(); Object.keys(io.state).forEach(key => delete io.state[key]); io.raw.length = 0;
  io.writes = 0; io.gateAt = 4; io.gate = undefined; io.dropReturn = false;
  (window as any).happyDOM.setURL(`https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T&fixture=${++sequence}`);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup); vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(io.stop);
  installLocalAuditStorageMutationExecutor(async () => undefined)();
  io.state[FEATURE_TOGGLES_STORAGE_KEY] = { 'field-option-inspector': true, 'saved-search-draft-editor': true };
  io.browser.runtime.sendMessage.mockImplementation((message: any) => new Promise(resolve => {
    let answered = false;
    const respond = (value: unknown) => { if (answered) return; answered = true;
      resolve(io.dropReturn && message.operation?.kind === 'savedSearchDraftApply' && message.operation.action === 'remove' ? undefined : value); };
    const returned = io.captured.listener!(message, { id: io.browser.runtime.id, frameId: 0, tab: { id: 41, url: location.href }, url: location.href }, respond);
    if (returned !== true) { if (!isAuditStorageMutationEnvelope(message) && returned instanceof Promise) returned.then(respond); else respond(undefined); }
  }));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, location.href, scope);
});
afterEach(async () => {
  await inspector.onDisable?.({ url: location.href }); await scope?.dispose();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); resetObserverBus();
  expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  ['machines', 'dropdowns', 'setRfType'].forEach(key => delete (window as any)[key]);
  document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});
type Mode = 'candidate-first' | 'survivor-first' | 'pre-finish-exit';
async function mount(mode: Mode = 'candidate-first', baselineCount = 2, editorInside = false) {
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Customer"><input name="searchtitle" value="Custom Customer Search"></form>
  <form id="returnfields_form" name="returnfields_form"><input type="text" id="inpt_rffield_15" name="inpt_rffield" placeholder="Filter by Name or ID"><input type="hidden" id="rffield_hidden" name="rffield"><div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN","text":"System Notes Fields..."}]'></div><table id="returnfields_splits"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(target, 'offsetParent', { value: document.body });
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  if (editorInside) {
    const editor = document.createElement('tbody');
    const cell = editor.insertRow().insertCell();
    cell.append(target, hidden, document.querySelector('.ns-dropdown')!);
    document.getElementById('returnfields_splits')!.append(editor);
  }
  const lines = Array.from({ length: baselineCount }, (_, i) => [i === 0 ? 'FIXTURE_FIRST' : i === 1 ? 'FIXTURE_SECOND' : `FIXTURE_${i + 1}`]); let deleted = false;
  const render = () => { const template = document.createElement('template');
    template.innerHTML = `<table><tbody>${lines.map(([field], i) => `<tr id="returnfields_row_${i + 1}" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}"><td></td><td>${field === 'FIXTURE_SN_DATE' ? 'Date' : `Fixture ${i + 1}`}</td>${'<td>&nbsp;</td>'.repeat(8)}</tr>`).join('')}</tbody></table>`;
    document.querySelector('#returnfields_splits tbody')!.replaceChildren(...template.content.querySelectorAll('tr'));
  };
  const machine = { name: 'returnfields', currentRowNum: baselineCount + 1, dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), insertdata: vi.fn((value: string, line: number) => { lines.splice(line - 1, 0, [value]); }),
    buildtable: vi.fn(() => { render(); if (deleted && mode === 'pre-finish-exit') throw Error('Synthetic private build error'); }),
    deleteline: vi.fn((line: number) => { deleted = true; lines.splice(line - 1, 1);
      if (mode === 'survivor-first') { const row = document.getElementById('returnfields_row_1')!; row.replaceWith(row.cloneNode(true)); }
      document.getElementById(`returnfields_row_${line}`)!.remove(); }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['SN'], getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); },
    setAndClose: (index: number) => { hidden.value = dropdown.valueArray[index]; } };
  hidden.machine = machine; Object.assign(window, { machines: { returnfields: machine }, dropdowns: { rffield: dropdown }, setRfType: vi.fn() }); render();
  const actual = service.runAuditedSavedSearchDraft, calls = vi.spyOn(service, 'runAuditedSavedSearchDraft');
  mountSavedSearchFieldFinderLauncher({ url: location.href, scope });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!; launcher.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!, root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')).not.toBeNull());
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(host.hidden).toBe(true));
  const added = await calls.mock.results[0].value; expect(added.occurrence?.isCurrent()).toBe(true); launcher.click();
  const remove = root.querySelector<HTMLButtonElement>(`[aria-label="Remove Results row ${baselineCount + 1}"]`)!;
  return { actual, calls, added, launcher, host, root, remove, lines, machine };
}
const attr = (host: Element, key: string) => host.getAttribute(`data-nsp-related-remove-${key}`);

it.each([false, true])('reports real transition history after the actual intent IO settles, preserving all nineteen rows without Apply (setter fault=%s)', async setterFault => {
  const state = await mount('candidate-first', 18, true);
  let projectionFailures = 0;
  const set = state.host.setAttribute.bind(state.host);
  if (setterFault) vi.spyOn(state.host, 'setAttribute').mockImplementation((name, value) => {
    if (name === 'data-nsp-related-remove-transition-reason') { projectionFailures++; throw Error('Private transition projection failure'); }
    set(name, value);
  });
  const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('tr[id^="returnfields_row_"]')]
    .map(row => ({ id: row.id, key: row.getAttribute('data-line-id'), cells: [...row.cells].map(cell => cell.textContent) }));
  const original = rows(); expect(original).toHaveLength(19);
  const callsBefore = io.browser.scripting.executeScript.mock.calls.length;
  let release!: () => void, entered!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const started = new Promise<void>(resolve => { entered = resolve; });
  io.gateAt = io.writes + 1;
  io.gate = () => { entered(); return pending; };
  const title = document.body.getAttribute('title');
  try {
    state.remove.click();
    await started;
    // A real public ancestor record is invisible to the cells/evidence matrix,
    // yet belongs to the transition's strict history. No guard/result is mocked.
    document.body.setAttribute('title', 'Local transition history');
    release();
    await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
    expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'blocked', affectedCount: 0, auditPending: false, diagnostic: 'content-stale-after-intent' });
    await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
    expect(attr(state.host, 'intent-check')).toBe('transition-start');
    expect(attr(state.host, 'transition-reason')).toBe(setterFault ? 'not-observed' : 'history');
    if (setterFault) expect(projectionFailures).toBeGreaterThan(0);
    expect(attr(state.host, 'finish')).toBe('not-observed');
    expect(attr(state.host, 'receiver')).toBe('unknown');
    expect(attr(state.host, 'audit')).toBe('finalized');
    expect(io.browser.scripting.executeScript).toHaveBeenCalledTimes(callsBefore + 1); // Snapshot only.
    expect(state.machine.deleteline).not.toHaveBeenCalled();
    expect(rows()).toEqual(original);
    expect(state.root.querySelector('[aria-label="Remove Results row 19"]')).toBeNull();
  } finally {
    release(); io.gate = undefined;
    if (title === null) document.body.removeAttribute('title'); else document.body.setAttribute('title', title);
  }
});

it('closes unknown transition diagnostic input without changing the real removal result', async () => {
  const state = await mount();
  state.calls.mockImplementation(options => state.actual({ ...options, onDiagnostic: value => options.onDiagnostic?.(
    Object.freeze({ ...value, transitionReason: 'private-diagnostic-token' as never }),
  ) }));
  state.remove.click();
  await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
  expect(attr(state.host, 'transition-reason')).toBe('unknown');
  expect(state.host.outerHTML).not.toContain('private-diagnostic-token');
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(3, true);
});

it('records the actual pre-click refusal without inventing a receiver or audit return', async () => {
  const state = await mount(), row = document.getElementById('returnfields_row_3')!;
  row.replaceWith(row.cloneNode(true)); state.remove.click();
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('pre-click'));
  expect(state.calls).toHaveBeenCalledOnce(); expect(state.machine.deleteline).not.toHaveBeenCalled();
  expect(attr(state.host, 'refusal')).toBe('content-target'); expect(attr(state.host, 'receiver')).toBe('unknown');
  expect(attr(state.host, 'audit')).toBe('unknown');
});

it.each(['candidate-first', 'survivor-first', 'pre-finish-exit'] as const)('isolates a throwing diagnostic callback on the real %s path', async mode => {
  const state = await mount(mode); let observed = 0; const frozen: boolean[] = [];
  // Missing or stale intent diagnostics would make the next native refusal
  // indistinguishable from its initialization state at the public Finder host.
  expect(attr(state.host, 'intent-check')).toBe('not-observed');
  state.calls.mockImplementation(input => state.actual({ ...input, onDiagnostic: value => {
    observed++; frozen.push(Object.isFrozen(value)); input.onDiagnostic?.(value); throw Error('Private diagnostic callback error');
  } }));
  state.remove.click(); await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
  const removed = await state.calls.mock.results[1].value;
  expect(removed).toMatchObject({ outcome: mode === 'candidate-first' ? 'applied' : 'unknown', auditPending: false });
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
  expect(attr(state.host, 'intent-check')).toBe('passed');
  expect(observed).toBeGreaterThan(0); expect(observed).toBeLessThan(30);
  expect(frozen.every(Boolean)).toBe(true);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(3, true); expect(state.lines).toEqual([['FIXTURE_FIRST'], ['FIXTURE_SECOND']]);
  expect(attr(state.host, 'phase')).toBe(mode === 'candidate-first' ? 'spent' : mode === 'survivor-first' ? 'invalid' : 'armed');
  expect(attr(state.host, 'refusal')).toBe(mode === 'candidate-first' ? 'none' : mode === 'survivor-first' ? 'history-before-target' : 'receiver-mutation');
  const tokens = state.host.getAttributeNames().filter(name => name.startsWith('data-nsp-related-remove-')).map(name => state.host.getAttribute(name)).join('|');
  expect(tokens).not.toMatch(/Private|FIXTURE|https|returnfields|SN_DATE|Customer|error/);
});

it('isolates failing host diagnostic setters from the real removal and cleanup', async () => {
  const state = await mount(), set = state.host.setAttribute.bind(state.host); let failures = 0;
  vi.spyOn(state.host, 'setAttribute').mockImplementation((name, value) => {
    if (name.startsWith('data-nsp-related-remove-')) { failures++; throw Error('Private setter error'); }
    set(name, value);
  });
  state.remove.click(); await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await vi.waitFor(() => expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('The draft change was verified'));
  expect(failures).toBeGreaterThan(0); expect(state.machine.deleteline).toHaveBeenCalledOnce();
});

it('distinguishes an unobserved return from a validated unknown without claiming a native non-call', async () => {
  const state = await mount(); io.dropReturn = true; state.remove.click();
  await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'unknown', affectedCount: 0, auditPending: false });
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
  expect(attr(state.host, 'receiver')).toBe('unknown'); expect(attr(state.host, 'finish')).toBe('accepted');
  expect(attr(state.host, 'phase')).toBe('spent'); expect(state.machine.deleteline).toHaveBeenCalledOnce();
});

it.each(['candidate-first', 'survivor-first'] as const)('preserves the first %s observation across a real audit rejection', async mode => {
  const state = await mount(mode); io.gate = async () => { throw Error('Private audit storage failure'); };
  state.remove.click(); await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2));
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: mode === 'candidate-first' ? 'applied' : 'unknown', auditPending: true });
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
  expect(attr(state.host, 'audit')).toBe('unresolved');
  expect(attr(state.host, 'refusal')).toBe(mode === 'candidate-first' ? 'content-finalization' : 'history-before-target');
  expect(state.machine.deleteline).toHaveBeenCalledOnce();
});

it('does not rewrite identical diagnostic attributes during real probe publication', async () => {
  const state = await mount(), previous = new Map(state.host.getAttributeNames().map(name => [name, state.host.getAttribute(name)]));
  const setters = vi.spyOn(state.host, 'setAttribute'); state.remove.click();
  await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(2)); await state.calls.mock.results[1].value;
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('final'));
  const writes = setters.mock.calls.filter(([name]) => name.startsWith('data-nsp-related-remove-'));
  expect(writes.length).toBeGreaterThan(0); expect(writes.length).toBeLessThan(40);
  for (const [name, value] of writes) { expect(previous.get(name)).not.toBe(value); previous.set(name, value); }
});

it('records the existing terminal DOM refusal separately from the successful receiver and audit', async () => {
  const state = await mount(); let release!: () => void;
  io.gate = () => new Promise<void>(resolve => { release = resolve; }); state.remove.click();
  await vi.waitFor(() => expect(release).toBeDefined());
  const table = document.getElementById('returnfields_splits')!; table.replaceWith(table.cloneNode(true)); release();
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await vi.waitFor(() => expect(attr(state.host, 'stage')).toBe('terminal-return'));
  expect(attr(state.host, 'refusal')).toBe('terminal-continuity'); expect(attr(state.host, 'phase')).toBe('spent');
  expect(attr(state.host, 'receiver')).toBe('validated-applied'); expect(attr(state.host, 'audit')).toBe('finalized');
  expect(state.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
  expect(state.machine.deleteline).toHaveBeenCalledOnce();
});

it('does not publish terminal DOM refusal after closing the Finder while final audit is held', async () => {
  const state = await mount(); let release!: () => void;
  io.gate = () => new Promise<void>(resolve => { release = resolve; });
  const setters = vi.spyOn(state.host, 'setAttribute'); state.remove.click();
  await vi.waitFor(() => expect(release).toBeDefined());
  state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
  expect(state.host.hidden).toBe(true);
  const table = document.getElementById('returnfields_splits')!; table.replaceWith(table.cloneNode(true));
  expect(document.getElementById('inpt_rffield_15')!.isConnected).toBe(true);
  const count = () => setters.mock.calls.filter(([name]) => name.startsWith('data-nsp-related-remove-')).length;
  const before = count(); release();
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(state.added.occurrence?.isRemovalCurrent()).toBe(false);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(3, true);
  expect(count()).toBe(before);
});

it.each(['close', 'remove'] as const)('suppresses updates after host %s and resets before a second gesture', async action => {
  const state = await mount(); let release!: () => void;
  io.gate = () => new Promise<void>(resolve => { release = resolve; });
  const setters = vi.spyOn(state.host, 'setAttribute'); state.remove.click();
  await vi.waitFor(() => expect(release).toBeDefined());
  expect(attr(state.host, 'audit')).toBe('completion-pending');
  if (action === 'close') state.root.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click(); else state.host.remove();
  const count = () => setters.mock.calls.filter(([name]) => name.startsWith('data-nsp-related-remove-')).length;
  const before = count(); release();
  expect(await state.calls.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  await new Promise(resolve => setTimeout(resolve, 0)); expect(count()).toBe(before);
  mountSavedSearchFieldFinderLauncher({ url: location.href, scope });
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!, root = host.shadowRoot!;
  if (!root.querySelector('.nsp-field-finder-related-child')) { root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click(); }
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')).not.toBeNull());
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(state.calls).toHaveBeenCalledTimes(3));
  expect(await state.calls.mock.results[2].value).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  expect(attr(host, 'stage')).toBe('unknown'); expect(attr(host, 'refusal')).toBe('unknown');
  expect(attr(host, 'intent-check')).toBe('not-observed');
  expect(state.machine.deleteline).toHaveBeenCalledOnce();
});
