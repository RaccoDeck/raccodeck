// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const captured: { listener?: (message: any, sender: any, respond: (response: any) => void) => any } = {};
  const stop = Error('Stop unrelated startup after capturing the real dispatcher');
  const event = { addListener: vi.fn() };
  return { state, captured, stop, replies: [] as unknown[], nativeResults: [] as any[], writes: 0,
    beforeWrite: undefined as undefined | (() => void), browser: {
      runtime: { id: 'related-removal-order', onInstalled: event, sendMessage: vi.fn(),
        onMessage: { addListener: vi.fn((listener: any) => { captured.listener = listener; throw stop; }) } },
      tabs: { onUpdated: event, onRemoved: event, onActivated: event },
      scripting: { executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) => {
        const result = await injection.func(...injection.args); engine.nativeResults.push(result);
        return [{ frameId: 0, result }];
      }) },
      storage: { local: {
        get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => Object.fromEntries(
          (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state))
            .map(key => [key, structuredClone(state[key])]))),
        set: vi.fn(async (values: Record<string, unknown>) => {
          engine.writes++; engine.beforeWrite?.(); Object.assign(state, structuredClone(values));
        }),
      } },
    } };
});
vi.mock('wxt/browser', () => ({ browser: engine.browser }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import * as draftService from '../src/core/write/saved-search-draft';
import inspector, { mountSavedSearchFieldFinderLauncher } from '../src/modules/field-option-inspector/module.entry';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { isAuditStorageMutationEnvelope } from '../src/core/messaging/audit-storage-mutations';

// Real Finder, service/witness, audit client/FIFO/dispatcher, runner and packaged
// receiver. Browser/storage IO and the native SDK/catalogue/rendering are explicit
// synthetic boundaries. No begin/helper/witness mock or authored ACK/receipt/probe.
// Non-audit messaging is modelled as Promise-capable, not browser qualification.
type Order = 'candidate-first' | 'survivor-first' | 'pre-finish-exit';
let scope: LifecycleScope, sequence = 0;
beforeEach(async () => {
  vi.clearAllMocks();
  for (const key of Object.keys(engine.state)) delete engine.state[key];
  engine.nativeResults.length = 0; engine.replies.length = 0; engine.writes = 0; engine.beforeWrite = undefined;
  (window as any).happyDOM.setURL(`https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T&case=${++sequence}`);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(engine.stop);
  installLocalAuditStorageMutationExecutor(async () => undefined)();
  engine.state[FEATURE_TOGGLES_STORAGE_KEY] = { 'field-option-inspector': true, 'saved-search-draft-editor': true };
  engine.browser.runtime.sendMessage.mockImplementation((message: any) => new Promise(resolve => {
    let answered = false;
    const respond = (response: unknown) => {
      if (answered) return; answered = true;
      if (isAuditStorageMutationEnvelope(message)) engine.replies.push(response);
      resolve(response);
    };
    const returned = engine.captured.listener!(message,
      { id: engine.browser.runtime.id, frameId: 0, tab: { id: 41, url: location.href }, url: location.href }, respond);
    if (returned !== true) {
      if (!isAuditStorageMutationEnvelope(message) && returned instanceof Promise) returned.then(respond);
      else respond(undefined);
    }
  }));
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, location.href, scope);
});
afterEach(async () => {
  engine.beforeWrite = undefined;
  await inspector.onDisable?.({ url: location.href }); await scope?.dispose();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0); resetObserverBus();
  expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  for (const key of ['machines', 'dropdowns', 'setRfType']) delete (window as any)[key];
  document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

function fixture(order: Order) {
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Customer"><input name="searchtitle" value="Custom Customer Search"></form>
    <form id="returnfields_form" name="returnfields_form"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"><input type="hidden" id="rffield_hidden" name="rffield" value="">
    <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN","text":"System Notes Fields..."},{"value":"date","text":"Date"}]'></div>
    <table id="returnfields_splits"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(target, 'offsetParent', { value: document.body });
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = Array.from({ length: 18 }, (_, i) => [`FIXTURE_CUSTOMER_${i + 1}`]);
  const trace: string[] = [];
  let deleted = false;
  const render = () => {
    const template = document.createElement('template');
    // Synthetic field tokens/row keys. The committed public shape has18x10
    // cells, plain Date and no convenient hidden per-row identity control.
    template.innerHTML = `<table><tbody>${lines.map(([field], i) => `<tr id="returnfields_row_${i + 1}" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}"><td></td><td data-field-name="rffield">${field === 'FIXTURE_SN_DATE' ? 'Date' : `Fixture field ${i + 1}`}</td>${'<td>&nbsp;</td>'.repeat(8)}</tr>`).join('')}</tbody></table>`;
    document.querySelector('#returnfields_splits tbody')!.replaceChildren(...template.content.querySelectorAll('tr'));
  };
  const machine = { name: 'returnfields', currentRowNum: 19,
    dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    insertdata: vi.fn((field: string, line: number) => { lines.splice(line - 1, 0, [field]); }),
    clearline: vi.fn(),
    buildtable: vi.fn(() => {
      render();
      if (deleted) {
        trace.push('survivors-redrawn');
        if (order === 'pre-finish-exit') { trace.push('native-build-threw'); throw Error('Synthetic post-delete build failure'); }
      }
    }),
    deleteline: vi.fn((line: number) => {
      deleted = true; lines.splice(line - 1, 1);
      if (order === 'survivor-first') {
        const survivor = document.getElementById('returnfields_row_1')!;
        survivor.replaceWith(survivor.cloneNode(true)); trace.push('survivor-cloned');
      }
      document.getElementById(`returnfields_row_${line}`)!.remove(); trace.push('candidate-detached');
    }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['SN', 'date'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); },
    setAndClose: (index: number) => { hidden.value = dropdown.valueArray[index]; } };
  hidden.machine = machine; Object.assign(window, { dropdowns: { rffield: dropdown }, machines: { returnfields: machine }, setRfType: vi.fn() }); render();
  const matrix = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('#returnfields_splits tr'),
    row => [row.id, ...Array.from(row.cells, cell => cell.textContent)]);
  return { matrix, lines, trace, machine };
}

async function removeThroughFinder(order: Order) {
  const state = fixture(order), before = state.matrix();
  const beforeLines = state.lines.map(line => [...line]);
  const service = vi.spyOn(draftService, 'runAuditedSavedSearchDraft');
  mountSavedSearchFieldFinderLauncher({ url: location.href, scope });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
  launcher.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!, root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(service).toHaveBeenCalledOnce());
  const added = await service.mock.results[0].value;
  expect(added, JSON.stringify(added)).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  expect(added.occurrence?.isCurrent()).toBe(true);
  expect(added.diagnostics?.confirmation).toBe('confirmed');
  expect(state.matrix().slice(0, 18)).toEqual(before);
  await vi.waitFor(() => expect(host.hidden).toBe(true)); launcher.click();
  const occurrence = added.occurrence!;
  const begin = vi.spyOn(occurrence, 'beginRemoval');
  const finishEntryReasons: (string | undefined)[] = [];
  const actualFinish = occurrence.finishRemoval;
  const finish = vi.spyOn(occurrence, 'finishRemoval').mockImplementation(() => {
    finishEntryReasons.push(occurrence.getRevocationReason());
    return actualFinish.call(occurrence); // Forward the real implementation; never author its result.
  });
  const atFinalAudit: (string | undefined)[] = [];
  engine.beforeWrite = () => { if (engine.writes === 4) atFinalAudit.push(occurrence.getRevocationReason()); };
  root.querySelector<HTMLButtonElement>('[aria-label="Remove Results row 19"]')!.click();
  await vi.waitFor(() => expect(service).toHaveBeenCalledTimes(2));
  const removed = await service.mock.results[1].value;
  await vi.waitFor(() => expect(root.querySelector('[aria-label="Remove Results row 19"]')).toBeNull());
  expect(state.matrix()).toEqual(before);
  expect(state.lines).toEqual(beforeLines);
  expect(state.machine.deleteline).toHaveBeenCalledExactlyOnceWith(19, true);
  expect(begin).toHaveReturnedWith(true);
  expect(occurrence.isCurrent()).toBe(false);
  expect(occurrence.beginRemoval()).toBe(false); // No spent/refused certificate can authorize a second deletion.
  expect(engine.replies).toHaveLength(4); // Real audit begin/complete for add and removal.
  const raw = engine.nativeResults.findLast(result => result?.data?.kind === 'savedSearchDraftApply' && result.data.action === 'remove');
  expect(raw, JSON.stringify(engine.nativeResults)).toBeDefined();
  process.stdout.write(`SS05 order observation ${JSON.stringify({ order, trace: state.trace,
    receiver: { outcome: raw.data.outcome, affectedCount: raw.data.affectedCount, diagnostic: raw.data.diagnostic ?? 'none' },
    service: { outcome: removed.outcome, affectedCount: removed.affectedCount, auditPending: removed.auditPending, diagnostic: removed.diagnostic ?? 'none' },
    finishEntryReasons: finishEntryReasons.map(reason => reason ?? 'none'),
    finishResults: finish.mock.results.map(result => result.type === 'return' ? result.value : 'threw'),
    atFinalAudit: atFinalAudit.map(reason => reason ?? 'none'), finalReason: occurrence.getRevocationReason(),
    auditReplies: engine.replies.length, deletes: state.machine.deleteline.mock.calls.length,
  })}\n`);
  return { ...state, raw: raw.data, removed, occurrence, finish, finishEntryReasons, atFinalAudit, root };
}

it('candidate-first native deletion and survivor redraw restore18x10 with actual confirmed retirement', async () => {
  const result = await removeThroughFinder('candidate-first');
  expect(result.trace).toEqual(['candidate-detached', 'survivors-redrawn']);
  expect(result.raw).toMatchObject({ outcome: 'applied', affectedCount: 1 });
  expect(result.removed).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  expect(result.finish).toHaveReturnedWith(true);
  expect(result.finishEntryReasons).toEqual([undefined]);
  expect(result.occurrence.getRevocationReason()).toBe('removal-consumed');
  expect(result.atFinalAudit).toEqual(['removal-consumed']);
  expect(result.root.querySelector('.nsp-field-finder-status')?.textContent).toContain('The draft change was verified');
  const host = result.root.host;
  expect(host.getAttribute('data-nsp-related-remove-stage')).toBe('final');
  expect(host.getAttribute('data-nsp-related-remove-phase')).toBe('spent');
  expect(host.getAttribute('data-nsp-related-remove-finish')).toBe('accepted');
  expect(host.getAttribute('data-nsp-related-remove-refusal')).toBe('none');
  expect(host.getAttribute('data-nsp-related-remove-receiver')).toBe('validated-applied');
  expect(host.getAttribute('data-nsp-related-remove-audit')).toBe('finalized');
});

it('survivor-first native redraw has the same restored18x10 but is refused by real certificate history', async () => {
  const result = await removeThroughFinder('survivor-first');
  expect(result.trace).toEqual(['survivor-cloned', 'candidate-detached', 'survivors-redrawn']);
  expect(result.finish).toHaveReturnedWith(false);
  expect(result.finishEntryReasons).toEqual([undefined]);
  expect(result.raw).toMatchObject({ outcome: 'unknown', affectedCount: 0, diagnostic: 'receiver-mutation' });
  expect(result.removed).toMatchObject({ outcome: 'unknown', affectedCount: 0, auditPending: false });
  expect(result.occurrence.getRevocationReason()).toBe('candidate-history');
  expect(result.atFinalAudit).toEqual(['candidate-history']);
  expect(result.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
  expect(result.root.host.getAttribute('data-nsp-related-remove-phase')).toBe('invalid');
  expect(result.root.host.getAttribute('data-nsp-related-remove-finish')).toBe('refused');
  expect(result.root.host.getAttribute('data-nsp-related-remove-refusal')).toBe('history-before-target');
  expect(result.root.host.getAttribute('data-nsp-related-remove-receiver')).toBe('validated-unknown');
  expect(result.root.host.getAttribute('data-nsp-related-remove-audit')).toBe('finalized');
});

it('a real native callback exit before finish distinguishes unconsumed cleanup from failed finish with the same18x10', async () => {
  const result = await removeThroughFinder('pre-finish-exit');
  expect(result.trace).toEqual(['candidate-detached', 'survivors-redrawn', 'native-build-threw']);
  expect(result.finish).not.toHaveBeenCalled();
  expect(result.raw).toMatchObject({ outcome: 'partial', affectedCount: 1, diagnostic: 'receiver-mutation' });
  expect(result.removed).toMatchObject({ outcome: 'unknown', affectedCount: 0, auditPending: false });
  expect(result.atFinalAudit).toEqual([undefined]);
  expect(result.occurrence.getRevocationReason()).toBe('candidate-history');
  expect(result.root.querySelector('.nsp-field-finder-status')?.textContent).not.toContain('The draft change was verified');
  expect(result.root.host.getAttribute('data-nsp-related-remove-phase')).toBe('armed');
  expect(result.root.host.getAttribute('data-nsp-related-remove-finish')).toBe('not-observed');
  expect(result.root.host.getAttribute('data-nsp-related-remove-refusal')).toBe('receiver-mutation');
  expect(result.root.host.getAttribute('data-nsp-related-remove-receiver')).toBe('validated-partial');
  expect(result.root.host.getAttribute('data-nsp-related-remove-audit')).toBe('finalized');
});
