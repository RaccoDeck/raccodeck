// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
const io = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: io.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: io.begin, completeHighRiskAction: io.complete }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { runAuditedSavedSearchDraft } from '../src/core/write/saved-search-draft';

// Real runtime grant + audited content service + production MAIN receiver.
// IO and the native SDK are synthetic: not browser engines, NetSuite or Save.
const source = readFileSync('public/page-write-runner.js', 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/search/search.nl?searchtype=Account&rectype=-1&cu=T&e=F';
const page = window as unknown as Record<string, any>;
let scope: LifecycleScope;
function fixture({ replaceCandidateDuringBuild = false }: { replaceCandidateDuringBuild?: boolean } = {}) {
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Account"><input id="searchtitle" value="Synthetic Account Search"><input id="sort1" name="sort1" value="Account_NAME"></form><form id="returnfields_form" name="returnfields_form"><input id="inpt_rffield_14" name="inpt_rffield" value=""><input type="hidden" id="rffield_hidden" name="rffield" value=""><table id="returnfields_splits"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_14') as HTMLInputElement;
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = [['Account_NAME'], ['Account_DISPLAYNAME'], ['Account_TYPE'], ['Account_DESCRIPTION'], ['Account_BALANCE'], ['CUSTOM_GL_MATCHING']];
  const renderNativeRows = () => {
    const body = document.querySelector('#returnfields_splits tbody')!;
    const rows = lines.map(([field], index) => {
      const row = document.createElement('tr'); row.id = `returnfields_row_${index + 1}`;
      row.setAttribute('data-line-number', String(index + 1));
      row.setAttribute('data-line-id', `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`);
      row.innerHTML = `<td></td><td>${field}</td>`;
      return row;
    });
    body.replaceChildren(...rows);
    if (replaceCandidateDuringBuild) {
      const candidate = document.getElementById(`returnfields_row_${lines.length}`)!;
      candidate.replaceWith(candidate.cloneNode(true));
    }
  };
  renderNativeRows();
  const machine = { name: 'returnfields', currentRowNum: 7,
    dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), buildtable: vi.fn(renderNativeRows), deleteline: vi.fn(),
    insertdata: vi.fn((value: string, line: number) => { lines.splice(line - 1, 0, [value]); }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['Account_NAME', 'SN'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, at: number) => { dropdown.valueArray.splice(at, 0, value); },
    setAndClose: (at: number) => { hidden.value = dropdown.valueArray[at]; },
  };
  hidden.machine = machine; page.dropdowns = { rffield: dropdown }; page.machines = { returnfields: machine }; page.setRfType = vi.fn();
  return { machine, lines, input: { target, isCurrent: () => true,
    request: { action: 'add' as const, dropdownName: 'rffield' as const, inputId: target.id, fieldValues: ['SN_SystemNote_DATE'], joinId: 'SN', fieldLabel: 'System Notes: Date' },
  } };
}
beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(value: string): void } }).happyDOM.setURL(url);
  scope = new LifecycleScope(); registerSavedSearchDraftRuntime(document, url, scope);
  io.begin.mockResolvedValue({ id: 'related-integration-audit', status: 'intent-recorded' }); io.complete.mockResolvedValue({});
  io.run.mockImplementation(async (operation) => {
    const envelope = { correlationId: 'nsp_write_related_diagnostics', expiresAt: Date.now() + 5000, operation, pageUrl: window.location.href, source: 'netsuite-powertoys-background' };
    return await window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`);
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN_SystemNote_DATE","text":"System Notes: Date"}]'></div>`)));
});
afterEach(async () => { await scope.dispose(); document.body.replaceChildren(); delete page.dropdowns; delete page.machines; delete page.setRfType; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
describe('Related new-e=F diagnostic integration across real service and receiver', () => {
  it('adds exactly one synthetic Related column with audit ordering and exact original six rows retained', async () => {
    const { input, lines } = fixture();
    const auxiliary = document.createElement('form'); auxiliary.id = 'audittrailmach_main_form';
    const auxiliaryIdentity = document.createElement('input'); auxiliaryIdentity.type = 'hidden'; auxiliaryIdentity.id = 'hddn_searchid_39';
    auxiliaryIdentity.name = 'searchid'; auxiliaryIdentity.value = 'synthetic-auxiliary-search';
    auxiliary.append(auxiliaryIdentity); document.body.append(auxiliary);
    const before = structuredClone(lines);
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 6, auditPending: false });
    expect(lines.slice(0, 6)).toEqual(before); expect(lines[6]).toEqual(['SN_SystemNote_DATE']); expect(lines).toHaveLength(7);
    expect((document.getElementById('searchtitle') as HTMLInputElement).value).toBe('Synthetic Account Search');
    expect((document.getElementById('searchtype') as HTMLInputElement).value).toBe('Account');
    expect((document.getElementById('id') as HTMLInputElement).value).toBe('');
    expect((document.getElementById('sort1') as HTMLInputElement).value).toBe('Account_NAME');
    expect(auxiliaryIdentity.form).toBe(auxiliary); expect(auxiliaryIdentity.value).toBe('synthetic-auxiliary-search');
    expect(io.run).toHaveBeenCalledTimes(2); expect(fetch).toHaveBeenCalledTimes(2);
    expect(io.begin.mock.invocationCallOrder[0]).toBeLessThan(io.run.mock.invocationCallOrder[1]);
    expect(io.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  });
  it('correlates the exact final MAIN-certified row after a legitimate native buildtable redraw', async () => {
    const { input, lines } = fixture({ replaceCandidateDuringBuild: true });
    const result = await runAuditedSavedSearchDraft(input);
    expect(result.outcome).toBe('applied');
    expect(lines).toHaveLength(7);
    expect(result.occurrence, 'A final receiver certificate must identify the surviving redraw incarnation').toBeDefined();
    expect(result.occurrence?.isCurrent()).toBe(true);
    const row = document.getElementById('returnfields_row_7')!;
    row.replaceWith(row.cloneNode(true));
    expect(result.occurrence?.isCurrent(), 'A same-markup clone after certification must revoke').toBe(false);
  });
  it('uses the final correlation and transport receipt for one exact removal with all original rows restored', async () => {
    const { input, lines, machine } = fixture({ replaceCandidateDuringBuild: true });
    const before = structuredClone(lines);
    machine.deleteline.mockImplementation((line: number) => {
      lines.splice(line - 1, 1);
      document.getElementById(`returnfields_row_${line}`)!.remove();
    });
    const added = await runAuditedSavedSearchDraft(input);
    expect(added.occurrence).toBeDefined();
    const removed = await runAuditedSavedSearchDraft({ target: input.target, isCurrent: () => true,
      request: { action: 'remove', dropdownName: 'rffield', inputId: input.target.id, line: 6,
        expectedOccurrence: added.occurrence!.receipt }, occurrence: added.occurrence });
    expect(removed).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
    expect(machine.deleteline).toHaveBeenCalledTimes(1);
    expect(lines).toEqual(before);
    expect(io.run).toHaveBeenCalledTimes(4);
  });
  it.each(['duplicate', 'wrong marker', 'malformed', 'wrong target'] as const)('does not derive authority from a %s page event', async kind => {
    let tampered = false;
    const tamper = (event: Event) => {
      if (tampered) return;
      tampered = true;
      const original = JSON.parse((event as CustomEvent<string>).detail);
      const target = kind === 'wrong target' ? document.getElementById('returnfields_row_1')! : event.target as Element;
      target.dispatchEvent(new CustomEvent(event.type, { detail: kind === 'malformed' ? '{' : JSON.stringify({ ...original,
        ...(kind === 'wrong marker' ? { markerId: 'nsp-draft-foreign' } : {}) }) }));
    };
    document.addEventListener('nsp-saved-search-draft-inserted', tamper, true);
    try {
      const { input, machine } = fixture({ replaceCandidateDuringBuild: true });
      const result = await runAuditedSavedSearchDraft(input);
      expect(result.occurrence).toBeUndefined();
      expect(machine.deleteline).not.toHaveBeenCalled();
    } finally { document.removeEventListener('nsp-saved-search-draft-inserted', tamper, true); }
  });
  it('revokes a final-row clone while the durable completion response is pending', async () => {
    const { input } = fixture({ replaceCandidateDuringBuild: true });
    io.complete.mockImplementationOnce(async () => {
      const row = document.getElementById('returnfields_row_7')!;
      row.replaceWith(row.cloneNode(true));
      return {};
    });
    const result = await runAuditedSavedSearchDraft(input);
    expect(result.occurrence).toBeUndefined();
  });
  it('does not accept a forged clone notice when a page listener suppresses the genuine final notice', async () => {
    let replaced = false;
    const substitute = (event: Event) => {
      if (replaced) return;
      replaced = true;
      event.stopImmediatePropagation();
      const row = event.target as Element, clone = row.cloneNode(true) as Element;
      row.replaceWith(clone);
      clone.dispatchEvent(new CustomEvent(event.type, { detail: (event as CustomEvent<string>).detail }));
    };
    document.addEventListener('nsp-saved-search-draft-inserted', substitute, true);
    try {
      const { input } = fixture({ replaceCandidateDuringBuild: true });
      const result = await runAuditedSavedSearchDraft(input);
      expect(result.occurrence, 'A forged correlation must not replace the receiver-held exact row reference').toBeUndefined();
    } finally { document.removeEventListener('nsp-saved-search-draft-inserted', substitute, true); }
  });
  it('requires exact equality of the transport receipt and the page-visible correlation', async () => {
    const { input } = fixture({ replaceCandidateDuringBuild: true });
    const run = io.run.getMockImplementation()!;
    io.run.mockImplementation(async operation => {
      const result = await run(operation);
      if (result.data?.receipt) result.data.receipt.revision = 'a'.repeat(64);
      return result;
    });
    const result = await runAuditedSavedSearchDraft(input);
    expect(result.occurrence).toBeUndefined();
    expect(result.diagnostics?.confirmation).toBe('candidate-count');
  });
  it.each(['transport failure', 'runtime retirement'] as const)('retires the marker and insertion listener after %s', async kind => {
    const addListener = vi.spyOn(document, 'addEventListener');
    const removeListener = vi.spyOn(document, 'removeEventListener');
    const { input } = fixture({ replaceCandidateDuringBuild: true });
    if (kind === 'transport failure') {
      const run = io.run.getMockImplementation()!;
      io.run.mockImplementation(async operation => {
        const result = await run(operation);
        return operation.kind === 'savedSearchDraftApply' ? { ok: false, error: 'transport-timeout' } : result;
      });
    } else io.complete.mockImplementationOnce(async () => { await scope.dispose(); return {}; });
    const result = await runAuditedSavedSearchDraft(input);
    expect(result.occurrence).toBeUndefined();
    expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
    const registration = addListener.mock.calls.find(([name]) => name === 'nsp-saved-search-draft-inserted');
    expect(registration).toBeDefined();
    expect(removeListener).toHaveBeenCalledWith('nsp-saved-search-draft-inserted', registration![1], true);
    document.getElementById('returnfields_row_7')!.dispatchEvent(new CustomEvent('nsp-saved-search-draft-inserted', { detail: '{}' }));
    expect(result.occurrence).toBeUndefined();
  });
  it('keeps candidate-count fail-closed without a final-row correlation event', async () => {
    const suppress = (event: Event) => event.stopImmediatePropagation();
    document.addEventListener('nsp-saved-search-draft-inserted', suppress, true);
    const { input, lines, machine } = fixture({ replaceCandidateDuringBuild: true });
    let result;
    try { result = await runAuditedSavedSearchDraft(input); }
    finally { document.removeEventListener('nsp-saved-search-draft-inserted', suppress, true); }
    expect(result).toMatchObject({ outcome: 'applied', affectedCount: 1, line: 6, auditPending: false,
      diagnostics: { observer: 'observing', rawReceipt: 'present', nativeRow: 'present', confirmation: 'candidate-count',
        candidateNodes: 'two-plus', candidateInvalidations: ['removal'] } });
    expect(result.occurrence).toBeUndefined();
    expect(lines).toHaveLength(7);
    expect(machine.buildtable).toHaveBeenCalledTimes(1);
    expect(io.run).toHaveBeenCalledTimes(2);
  });
  it.each(['native-api', 'new-draft', 'catalogue'])('carries the real %s rejection without intent, Apply or a native mutation', async (stage) => {
    const { input, machine, lines } = fixture(); const before = structuredClone(lines);
    if (stage === 'native-api') Object.defineProperty(machine, 'dataManager', { get() { throw new Error('private-canary'); } });
    if (stage === 'new-draft') (document.getElementById('id') as HTMLInputElement).value = '42';
    if (stage === 'catalogue') vi.mocked(fetch).mockRejectedValue(new Error('private-canary'));
    const result = await runAuditedSavedSearchDraft(input);
    expect(result).toMatchObject({ outcome: 'blocked', affectedCount: 0, diagnostic: `receiver-${stage}` });
    expect(io.begin).not.toHaveBeenCalled(); expect(io.run).toHaveBeenCalledTimes(1); expect(machine.insertdata).not.toHaveBeenCalled();
    expect(lines).toEqual(before); expect(JSON.stringify(result)).not.toContain('private-canary');
    expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  });
});
