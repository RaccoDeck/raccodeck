// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ run: vi.fn(), begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/page-bridge/page-write-runner', () => ({ runRecordWriteOperation: mocks.run }));
vi.mock('../src/core/storage/write-power-mode', () => ({ beginHighRiskAction: mocks.begin, completeHighRiskAction: mocks.complete }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn() } } } }));
import { runAuditedSavedSearchDraft, savedSearchDraftOutcomeMessage, type SavedSearchRemovalDiagnostic, type SavedSearchResultOccurrence } from '../src/core/write/saved-search-draft';
import { createSavedSearchRemovalTransition } from '../src/core/write/saved-search-removal-transition';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { sha256Hex } from '../src/core/security/hash';
import { validateWriteOperation, validatePageWriteOperationResult, validatePageWriteBridgeResult } from '../src/core/messaging/page-write-operations';

const hash = 'a'.repeat(64);
const request = { action: 'add' as const, dropdownName: 'rffield' as const, inputId: 'inpt_rffield_1', fieldValues: ['email'] };
const applied = { kind: 'savedSearchDraftApply', action: 'add', outcome: 'applied', affectedCount: 1, line: 1 };
const snapshot = { ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', hash } };
let writer: LifecycleScope;
function options() {
  return { request, target: document.getElementById(request.inputId) as HTMLInputElement, isCurrent: () => true };
}
beforeEach(() => {
  vi.resetAllMocks();
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T');
  document.body.innerHTML = '<form><input id="inpt_rffield_1"><input id="title" value="Private title"></form>';
  writer = new LifecycleScope();
  registerSavedSearchDraftRuntime(document, window.location.href, writer);
  mocks.run.mockResolvedValueOnce(snapshot).mockResolvedValue({ ok: true, data: applied });
  mocks.begin.mockResolvedValue({ id: 'audit', status: 'intent-recorded' });
  mocks.complete.mockResolvedValue({});
});
afterEach(async () => { await writer.dispose(); });

describe('CONTENT intent guard diagnostic', () => {
  it.each(['caller-current', 'document-continuity', 'target-form-continuity', 'native-evidence', 'runtime-lifetime'] as const)(
    'records only the first failed %s check without dispatching Apply', async failure => {
      const values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
      const state = options();
      const caller = vi.fn(() => true);
      const gesture = new AbortController();
      mocks.begin.mockImplementation(async () => {
        if (failure === 'caller-current') caller.mockReturnValue(false);
        if (failure === 'document-continuity') window.history.replaceState(null, '', '?id=43&e=T');
        if (failure === 'target-form-continuity') state.target.remove();
        if (failure === 'native-evidence') (document.getElementById('title') as HTMLInputElement).value = 'private-canary';
        if (failure === 'runtime-lifetime') gesture.abort();
        return { id: 'audit' };
      });
      // A later audit mutation must not overwrite the original failed guard.
      mocks.complete.mockImplementation(async () => { caller.mockReturnValue(false); state.target.remove(); });
      const result = await runAuditedSavedSearchDraft({ ...state, isCurrent: caller, signal: gesture.signal, onDiagnostic: value => values.push(value) });
      expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent', auditPending: false });
      expect(values.at(-1)).toMatchObject({ intentCheck: failure, audit: 'finalized', finish: 'not-observed', receiver: 'unknown', stage: 'final' });
      expect(caller).toHaveBeenCalledTimes(failure === 'runtime-lifetime' ? 2 : 3);
      expect(mocks.run).toHaveBeenCalledTimes(1);
      expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
      expect(JSON.stringify(values)).not.toContain('private-canary');
      expect(mocks.run.mock.calls[0][0]).not.toHaveProperty('intentCheck');
    },
  );

  function removal() {
    const table = document.createElement('table'); table.id = 'returnfields_splits';
    table.innerHTML = '<tbody><tr id="returnfields_row_1" data-line-number="1" data-line-id="00000000-0000-4000-8000-000000000001"><td>1</td><td>Date</td></tr></tbody>';
    options().target.form!.append(table);
    const transition = createSavedSearchRemovalTransition(table, table.querySelector('tr')!, sha256Hex, '00000000-0000-4000-8000-000000000002');
    const receipt = { fieldId: 'email', dropdownName: 'rffield' as const, line: 0, revision: hash };
    const current = vi.fn(() => true), begin = vi.fn(() => true), finish = vi.fn(() => false);
    const occurrence: SavedSearchResultOccurrence = {
      receipt, table, isCurrent: current, beginRemoval: begin, finishRemoval: finish,
      createRemovalTransition: () => transition, getRevocationReason: () => undefined,
      getRemovalRefusal: () => undefined, isRemovalCurrent: () => false, dispose: () => {},
    };
    mocks.run.mockReset().mockResolvedValue({ ok: true, data: { ...snapshot.data, action: 'remove' } });
    return { transition, occurrence, current, begin, finish, request: { action: 'remove' as const, dropdownName: 'rffield' as const, inputId: request.inputId, line: 0, expectedOccurrence: receipt } };
  }

  it.each(['occurrence-current', 'removal-begin', 'transition-start'] as const)(
    'distinguishes %s with the existing short circuits and live phase', async failure => {
      const state = removal(), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
      const start = vi.spyOn(state.transition, 'start');
      const reason = vi.spyOn(state.transition, 'getStartReason');
      mocks.begin.mockImplementation(async () => {
        if (failure === 'occurrence-current') state.current.mockReturnValue(false);
        if (failure === 'removal-begin') state.begin.mockReturnValue(false);
        if (failure === 'transition-start') start.mockReturnValue(false);
        return { id: 'audit' };
      });
      const caller = vi.fn(() => true);
      const result = await runAuditedSavedSearchDraft({ ...options(), request: state.request, occurrence: state.occurrence, isCurrent: caller, onDiagnostic: value => values.push(value) });
      expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent' });
      expect(values.at(-1)).toMatchObject({ intentCheck: failure, phase: 'live', finish: 'not-observed', audit: 'finalized', receiver: 'unknown' });
      expect(caller).toHaveBeenCalledTimes(3);
      expect(state.current).toHaveBeenCalledTimes(4); // Admission, then the three unchanged checks.
      expect(state.begin).toHaveBeenCalledTimes(failure === 'occurrence-current' ? 0 : 1);
      expect(start).toHaveBeenCalledTimes(failure === 'transition-start' ? 1 : 0);
      expect(reason).toHaveBeenCalledTimes(failure === 'transition-start' ? 1 : 0);
      expect(values.at(-1)?.transitionReason).toBe('not-observed');
      expect(mocks.run.mock.calls[0][0]).not.toHaveProperty('transitionReason');
      expect(state.finish).not.toHaveBeenCalled();
      expect(mocks.run).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['throw', 'invalid'] as const)('keeps a real start refusal blocked when its diagnostic getter is %s', async fault => {
    const state = removal(), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    const title = document.body.getAttribute('title');
    const start = vi.spyOn(state.transition, 'start');
    const getter = vi.spyOn(state.transition, 'getStartReason').mockImplementation(() => {
      if (fault === 'throw') throw Error('Private diagnostic getter failure');
      return 'private-token' as never;
    });
    mocks.begin.mockImplementation(async () => { document.body.title = 'Local strict history'; return { id: 'audit' }; });
    try {
      const result = await runAuditedSavedSearchDraft({ ...options(), request: state.request, occurrence: state.occurrence, onDiagnostic: value => values.push(value) });
      expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent' });
      expect(values.at(-1)).toMatchObject({ intentCheck: 'transition-start', transitionReason: 'unknown', audit: 'finalized' });
      expect(JSON.stringify(values)).not.toMatch(/Private|private-token/);
      expect(start).toHaveBeenCalledTimes(1); expect(getter).toHaveBeenCalledTimes(1);
      expect(mocks.run).toHaveBeenCalledTimes(1); expect(state.finish).not.toHaveBeenCalled();
    } finally { if (title === null) document.body.removeAttribute('title'); else document.body.setAttribute('title', title); }
  });

  it.each(['begin', 'start'] as const)('retains the first failed guard from a real reentrant probe during %s', async where => {
    const state = removal(), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    let callerCurrent = true;
    const caller = vi.fn(() => callerCurrent);
    let rejectedProbe: CustomEvent | undefined;
    let revokedMarker: Element | undefined;
    const reenter = () => {
      const marker = document.querySelector('[data-nsp-draft-lifetime]')!;
      expect(marker.isConnected).toBe(true);
      callerCurrent = false;
      rejectedProbe = new CustomEvent('nsp-saved-search-draft-current', { cancelable: true });
      marker.dispatchEvent(rejectedProbe); // The actual service listener revokes it.
      expect(rejectedProbe.defaultPrevented).toBe(false);
      expect(marker.isConnected).toBe(false);
      revokedMarker = marker;
      callerCurrent = true;
    };
    const realStart = state.transition.start.bind(state.transition);
    const start = vi.spyOn(state.transition, 'start').mockImplementation(() => {
      if (where === 'start') reenter();
      return realStart();
    });
    state.begin.mockImplementation(() => { if (where === 'begin') reenter(); return true; });
    // No positive receiver receipt is fabricated for the revoked marker.
    mocks.run.mockReset().mockResolvedValueOnce({ ok: true, data: { ...snapshot.data, action: 'remove' } })
      .mockRejectedValueOnce(Error('test transport unavailable'));
    const result = await runAuditedSavedSearchDraft({ ...options(), request: state.request, occurrence: state.occurrence, isCurrent: caller, onDiagnostic: value => values.push(value) });
    expect(rejectedProbe).toBeDefined();
    expect(revokedMarker?.isConnected).toBe(false);
    expect(values.find(value => value.stage === 'probe')).toMatchObject({ intentCheck: 'caller-current', phase: 'invalid', refusal: 'probe-rejected' });
    expect(values.find(value => value.stage === 'apply-call')).toHaveProperty('intentCheck', 'caller-current');
    expect(values.at(-1)).toMatchObject({ intentCheck: 'caller-current', receiver: 'unknown', audit: 'finalized' });
    expect(result).toMatchObject({ outcome: 'unknown', affectedCount: 0, diagnostic: 'content-apply-response' });
    expect(values.some(value => value.intentCheck === 'passed')).toBe(false);
    expect(state.begin).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(state.finish).not.toHaveBeenCalled();
    expect(caller).toHaveBeenCalledTimes(4); // Three unchanged checks plus the reentrant probe.
    expect(mocks.run).toHaveBeenCalledTimes(2);
  });

  it('publishes passed on existing callbacks without a transition or extra caller checks', async () => {
    const values: Readonly<SavedSearchRemovalDiagnostic>[] = [], caller = vi.fn(() => true);
    expect(await runAuditedSavedSearchDraft({ ...options(), isCurrent: caller, onDiagnostic: value => values.push(value) })).toMatchObject({ outcome: 'applied' });
    expect(values.find(value => value.stage === 'audit-intent' && value.audit === 'intent-observed')).toHaveProperty('intentCheck', 'not-observed');
    expect(values.find(value => value.stage === 'apply-call')).toHaveProperty('intentCheck', 'passed');
    expect(values.at(-1)).toHaveProperty('intentCheck', 'passed');
    expect(caller).toHaveBeenCalledTimes(4); // Three unchanged checks, then the receiver-return check.
    expect(values.map(value => value.stage)).toEqual(['start', 'snapshot', 'audit-intent', 'audit-intent', 'apply-call', 'receiver-return', 'audit-completion', 'audit-completion', 'final']);
    for (const [operation] of mocks.run.mock.calls) expect(operation).not.toHaveProperty('intentCheck');
  });

  it('keeps not-observed before intent, and does not swallow predicate exceptions', async () => {
    const before: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    await runAuditedSavedSearchDraft({ ...options(), isCurrent: () => false, onDiagnostic: value => before.push(value) });
    expect(before.at(-1)).toHaveProperty('intentCheck', 'not-observed');
    expect(mocks.begin).not.toHaveBeenCalled();
    const values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    let throwNow = false;
    mocks.begin.mockImplementation(async () => { throwNow = true; return { id: 'audit' }; });
    const result = await runAuditedSavedSearchDraft({ ...options(), isCurrent: () => { if (throwNow) throw Error('private-canary'); return true; }, onDiagnostic: value => values.push(value) });
    expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-audit-intent' });
    expect(values.at(-1)).toHaveProperty('intentCheck', 'not-observed');
    expect(JSON.stringify(values)).not.toContain('private-canary');
  });

  it('distinguishes native continuity from an unchanged value fingerprint', async () => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
    const form = options().target.form!; form.id = 'returnfields_form'; form.name = 'returnfields_form';
    document.body.insertAdjacentHTML('beforeend', '<form id="main_form" name="main_form"><input id="id" name="id" value=""><input id="searchtype" name="searchtype" value="Item"></form>');
    registerSavedSearchDraftRuntime(document, location.href, writer);
    mocks.begin.mockImplementation(async () => {
      const type = document.getElementById('searchtype')!; type.replaceWith(type.cloneNode(true));
      return { id: 'audit' };
    });
    const values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    expect(await runAuditedSavedSearchDraft({ ...options(), onDiagnostic: value => values.push(value) })).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent' });
    expect(values.at(-1)).toHaveProperty('intentCheck', 'native-continuity');
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });

  it('records frame ownership loss without revisiting earlier guards', async () => {
    const frame = document.createElement('iframe'); document.body.append(frame);
    Object.defineProperty(frame, 'contentDocument', { get: () => document, configurable: true });
    // happy-dom does not implement frameElement; supply its public DOM shape.
    const owner = Object.getOwnPropertyDescriptor(window, 'frameElement');
    Object.defineProperty(window, 'frameElement', { get: () => frame, configurable: true });
    const caller = vi.fn(() => true), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    try {
      mocks.begin.mockImplementation(async () => { frame.remove(); return { id: 'audit' }; });
      expect(await runAuditedSavedSearchDraft({ ...options(), isCurrent: caller, onDiagnostic: value => values.push(value) })).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent' });
      expect(values.at(-1)).toHaveProperty('intentCheck', 'frame-continuity');
      expect(caller).toHaveBeenCalledTimes(3);
      expect(mocks.run).toHaveBeenCalledTimes(1);
    } finally {
      if (owner) Object.defineProperty(window, 'frameElement', owner);
      else Reflect.deleteProperty(window, 'frameElement');
    }
  });

  it('keeps the original token when durable finalization fails and observers throw', async () => {
    const values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    mocks.begin.mockImplementation(async () => { (document.getElementById('title') as HTMLInputElement).value = 'private-canary'; return { id: 'audit' }; });
    mocks.complete.mockRejectedValue(Error('private-canary'));
    const result = await runAuditedSavedSearchDraft({ ...options(), onDiagnostic: value => { values.push(value); throw Error('private-canary'); } });
    expect(result).toMatchObject({ outcome: 'blocked', auditPending: true, diagnostic: 'content-finalization' });
    expect(values.at(-1)).toMatchObject({ intentCheck: 'native-evidence', audit: 'unresolved' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(values)).not.toContain('private-canary');
  });

  it.each(['begin', 'start'] as const)('keeps a thrown %s on the existing exception path without a false guard token', async where => {
    const state = removal(), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    const start = vi.spyOn(state.transition, 'start');
    if (where === 'begin') state.begin.mockImplementation(() => { throw Error('private-canary'); });
    else start.mockImplementation(() => { throw Error('private-canary'); });
    const result = await runAuditedSavedSearchDraft({ ...options(), request: state.request, occurrence: state.occurrence, onDiagnostic: value => values.push(value) });
    expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-audit-intent', auditPending: false });
    expect(values.at(-1)).toMatchObject({ intentCheck: 'not-observed', phase: 'live', audit: 'finalized' });
    expect(state.begin).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(where === 'begin' ? 0 : 1);
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(values)).not.toContain('private-canary');
  });

  it('publishes passed when both removal guards pass without implying receiver success', async () => {
    const state = removal(), values: Readonly<SavedSearchRemovalDiagnostic>[] = [];
    const start = vi.spyOn(state.transition, 'start');
    mocks.run.mockReset().mockResolvedValueOnce({ ok: true, data: { ...snapshot.data, action: 'remove' } })
      .mockResolvedValueOnce({ ok: true, data: { kind: 'savedSearchDraftApply', action: 'remove', outcome: 'blocked', affectedCount: 0 } });
    const result = await runAuditedSavedSearchDraft({ ...options(), request: state.request, occurrence: state.occurrence, onDiagnostic: value => values.push(value) });
    expect(result).toMatchObject({ outcome: 'blocked' });
    expect(values.find(value => value.stage === 'apply-call')).toMatchObject({ intentCheck: 'passed', phase: 'armed' });
    expect(values.at(-1)).toMatchObject({ intentCheck: 'passed', receiver: 'validated-blocked' });
    expect(state.begin).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
    expect(mocks.run).toHaveBeenCalledTimes(2);
    for (const [operation] of mocks.run.mock.calls) expect(operation).not.toHaveProperty('intentCheck');
  });
});

describe('Saved Search draft schema', () => {
  it('rejects malformed or inapplicable occurrence receipts', () => {
    const op = { ...request, kind: 'savedSearchDraftApply' as const, expectedHash: hash, auditId: 'audit', cancelMarkerId: 'nsp-draft-fixture', url: window.location.href };
    const receipt = { fieldId: 'email', dropdownName: 'rffield', line: 1, revision: hash };
    expect(validatePageWriteOperationResult(op, { ...applied, receipt })).toBe(true);
    for (const change of [{ fieldId: 'other' }, { line: 2 }, { dropdownName: 'dffield' }, { revision: 'bad' }, { extra: true }]) {
      expect(validatePageWriteOperationResult(op, { ...applied, receipt: { ...receipt, ...change } })).toBe(false);
    }
    expect(validatePageWriteOperationResult(op, { ...applied, outcome: 'unknown', receipt })).toBe(false);
    const remove = { kind: 'savedSearchDraftSnapshot', action: 'remove', dropdownName: 'rffield', inputId: request.inputId, url: window.location.href, line: 1, expectedOccurrence: receipt };
    expect(validateWriteOperation(remove)).toBe(true);
    expect(validateWriteOperation({ ...remove, line: 0 })).toBe(false);
    expect(validateWriteOperation({ ...op, expectedOccurrence: receipt })).toBe(false);
  });
  it('does not relax shared failure envelopes or accept diagnostics on applied results', () => {
    expect(validatePageWriteBridgeResult({ ok: false, error: 'stable', diagnostic: 'receiver-target' })).toBe(false);
    const op = { ...request, kind: 'savedSearchDraftApply' as const, expectedHash: hash, auditId: 'audit', cancelMarkerId: 'nsp-draft-fixture', url: window.location.href };
    for (const diagnostic of ['receiver-target', undefined, 'canary private text']) {
      expect(validatePageWriteOperationResult(op, { ...applied, diagnostic })).toBe(false);
    }
    expect(validatePageWriteOperationResult(op, { ...applied, outcome: 'unknown', diagnostic: 'receiver-mutation' })).toBe(true);
    expect(validatePageWriteOperationResult(op, { ...applied, outcome: 'unknown', diagnostic: 'canary private text' })).toBe(false);
  });
  it('accepts only a disjoint allowlisted rejected snapshot without a hash', () => {
    const op = { ...request, kind: 'savedSearchDraftSnapshot' as const, url: window.location.href };
    const rejection = { kind: op.kind, action: 'add', rejected: true, diagnostic: 'receiver-target' };
    expect(validatePageWriteOperationResult(op, rejection)).toBe(true);
    for (const change of [{ hash }, { diagnostic: 'private draft value' }, { rejected: false }, { extra: true }]) {
      expect(validatePageWriteOperationResult(op, { ...rejection, ...change })).toBe(false);
    }
    expect(validatePageWriteOperationResult(op, { ...snapshot.data, diagnostic: 'receiver-target' })).toBe(false);
  });
  it('requires bounded action arguments and a matching snapshot', () => {
    const op = { ...request, kind: 'savedSearchDraftApply' as const, expectedHash: hash, auditId: 'audit', cancelMarkerId: 'nsp-draft-fixture', url: window.location.href };
    expect(validateWriteOperation(op)).toBe(true);
    for (const change of [{ expectedHash: undefined }, { expectedHash: 'bad' }, { action: 'save' }, { fieldValues: [] }, { fieldValues: ['email', 'id'] }, { line: 0 }, { fieldLabel: 'forged' }, { dropdownName: 'unknown' }, { url: 'https://evil.example/search.nl' }, { unexpected: true }]) {
      expect(validateWriteOperation({ ...op, ...change }), JSON.stringify(change)).toBe(false);
    }
    expect(validatePageWriteOperationResult(op, applied)).toBe(true);
    expect(validatePageWriteOperationResult(op, { ...applied, action: 'remove' })).toBe(false);
    expect(validatePageWriteOperationResult(op, { ...applied, affectedCount: 501 })).toBe(false);
    expect(validatePageWriteOperationResult(op, { ...applied, rawDraft: 'secret' })).toBe(false);
    expect(validateWriteOperation({ ...op, action: ['add'] })).toBe(false);
    expect(validateWriteOperation({ ...op, cancelMarkerId: undefined })).toBe(false);
    expect(validatePageWriteOperationResult(op, { ...applied, line: 500 })).toBe(false);
  });
});

describe('confirmed insertion content witness', () => {
  const receipt = { fieldId: 'email', dropdownName: 'rffield', line: 1, revision: hash };
  function installRows() {
    const table = document.createElement('table');
    table.id = 'returnfields_splits';
    table.innerHTML = '<tbody><tr id="returnfields_row_1" data-line-number="1"><td></td><td>Name</td></tr></tbody>';
    document.querySelector('form')!.append(table);
    return table;
  }
  function appendRow(table: HTMLTableElement) {
    const row = document.createElement('tr');
    row.id = 'returnfields_row_2'; row.setAttribute('data-line-number', '2');
    row.setAttribute('data-line-id', '00000000-0000-4000-8000-000000000002');
    row.innerHTML = '<td></td><td>Date</td>';
    table.querySelector('tbody')!.append(row);
    return row;
  }
  async function add(effect?: (row: HTMLTableRowElement, table: HTMLTableElement) => void) {
    const table = installRows();
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockImplementationOnce(async () => {
      const row = appendRow(table);
      const nativeRow = { id: row.id, key: row.getAttribute('data-line-id')!, revision: sha256Hex(row.outerHTML) };
      effect?.(row, table);
      return { ok: true, data: { ...applied, receipt: { ...receipt, nativeRow } } };
    });
    const result = await runAuditedSavedSearchDraft(options());
    return { result, table };
  }
  it('reports unavailable native receipt stages without receipt data', async () => {
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ok: true, data: { ...applied, receipt } });
    const result = await runAuditedSavedSearchDraft(options());
    expect((result as { diagnostics?: unknown }).diagnostics).toEqual({ observer: 'missing-machine', rawReceipt: 'present', nativeRow: 'missing', confirmation: 'native-row-missing' });
  });
  it('reports zero candidate nodes without inventing an invalidation cause', async () => {
    installRows();
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ok: true, data: { ...applied,
      receipt: { ...receipt, nativeRow: { id: 'returnfields_row_2', key: '00000000-0000-4000-8000-000000000002', revision: hash } } } });
    const result = await runAuditedSavedSearchDraft(options());
    expect(result.occurrence).toBeUndefined();
    expect(result.diagnostics).toEqual({ observer: 'observing', rawReceipt: 'present', nativeRow: 'present',
      confirmation: 'candidate-count', candidateNodes: 'zero' });
  });
  it('retains a live exact row witness after audit and disposes it with the runtime', async () => {
    const additions = vi.spyOn(HTMLTableElement.prototype, 'addEventListener');
    const removals = vi.spyOn(HTMLTableElement.prototype, 'removeEventListener');
    const abortAdditions = vi.spyOn(AbortSignal.prototype, 'addEventListener');
    const abortRemovals = vi.spyOn(AbortSignal.prototype, 'removeEventListener');
    const { result } = await add();
    expect(result.occurrence?.isCurrent()).toBe(true);
    expect(result.occurrence?.receipt).toMatchObject(receipt);
    await writer.dispose();
    expect(result.occurrence?.isCurrent()).toBe(false);
    for (const type of ['input', 'change']) {
      const added = additions.mock.calls.find(([event]) => event === type)?.[1];
      expect(typeof added).toBe('function');
      expect(removals.mock.calls.some(([event, listener]) => event === type && listener === added)).toBe(true);
    }
    const abortHandler = abortAdditions.mock.calls.find(([event]) => event === 'abort')?.[1];
    expect(typeof abortHandler).toBe('function');
    expect(abortRemovals.mock.calls.some(([event, listener]) => event === 'abort' && listener === abortHandler)).toBe(true);
  });
  it('keeps scope-stale as the first reason when the current document URL changes', async () => {
    const { result } = await add();
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://12345.app.netsuite.com/app/common/search/search.nl?id=43&e=T');
    expect(result.occurrence?.isCurrent()).toBe(false);
    expect(result.occurrence?.getRevocationReason()).toBe('scope-stale');
  });
  it.each(['row clone', 'row reinsert', 'cell clone', 'cell edit revert', 'table clone', 'form clone', 'editable cell', 'second incarnation'])
  ('revokes %s before the service sees the response', async kind => {
    const { result } = await add((row, table) => {
      if (kind === 'row clone') row.replaceWith(row.cloneNode(true));
      if (kind === 'row reinsert') { row.remove(); table.querySelector('tbody')!.append(row); }
      if (kind === 'cell clone') row.cells[1].replaceWith(row.cells[1].cloneNode(true));
      if (kind === 'cell edit revert') { row.cells[1].textContent = 'Changed'; row.cells[1].textContent = 'Date'; }
      if (kind === 'table clone') table.replaceWith(table.cloneNode(true));
      if (kind === 'form clone') table.closest('form')!.replaceWith(table.closest('form')!.cloneNode(true));
      if (kind === 'editable cell') row.cells[1].innerHTML = '<input value="Date">';
      if (kind === 'second incarnation') { const extra = appendRow(table); extra.remove(); }
    });
    expect(result.outcome).toBe(kind === 'form clone' ? 'unknown' : 'applied');
    expect(result.occurrence).toBeUndefined();
  });
  it('revokes an edit during audit finalization and drains queued records before a same-turn use', async () => {
    let release!: () => void;
    mocks.complete.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve; }));
    const pending = add();
    await vi.waitFor(() => expect(release).toBeDefined());
    const cell = document.querySelector('#returnfields_row_2 td:nth-child(2)')!;
    cell.textContent = 'Other'; cell.textContent = 'Date';
    release();
    expect((await pending).result.occurrence).toBeUndefined();
  });
  it('fails closed on a replacement after success before observer delivery', async () => {
    const { result, table } = await add();
    expect(result.occurrence?.isCurrent()).toBe(true);
    const row = table.querySelector('#returnfields_row_2')!;
    row.replaceWith(row.cloneNode(true));
    expect(result.occurrence?.isCurrent()).toBe(false);
  });
  it('permits the native add to rebuild original rows in the same exact table', async () => {
    const { result, table } = await add((_row, table) => {
      const original = table.querySelector('#returnfields_row_1')!;
      original.replaceWith(original.cloneNode(true));
    });
    expect(result.occurrence?.isCurrent()).toBe(true);
    const baseline = table.querySelector('#returnfields_row_1')!;
    baseline.replaceWith(baseline.cloneNode(true));
    expect(result.occurrence?.isCurrent()).toBe(false);
  });
  it('rejects a second target incarnation even with a different UUID', async () => {
    const { result } = await add((row) => {
      const replacement = row.cloneNode(true) as HTMLElement;
      replacement.setAttribute('data-line-id', '00000000-0000-4000-8000-000000000099');
      row.replaceWith(replacement);
    });
    expect(result.occurrence).toBeUndefined();
  });
  it.each([
    ['candidate childlist', (row: HTMLTableRowElement) => row.cells[1].append(document.createElement('span')), ['candidate-childlist']],
    ['candidate attribute', (row: HTMLTableRowElement) => row.setAttribute('data-fixture-state', 'changed'), ['candidate-attribute']],
    ['candidate text', (row: HTMLTableRowElement) => { row.cells[1].firstChild!.textContent = 'Other'; row.cells[1].firstChild!.textContent = 'Date'; }, ['candidate-text']],
    ['native slot history', (row: HTMLTableRowElement) => { row.id = 'returnfields_row_3'; row.setAttribute('data-line-number', '3'); row.id = 'returnfields_row_2'; row.setAttribute('data-line-number', '2'); }, ['candidate-attribute', 'native-slot-history', 'rediscovery']],
    ['rediscovery', (row: HTMLTableRowElement, table: HTMLTableElement) => { row.remove(); table.querySelector('tbody')!.append(row); }, ['rediscovery', 'removal']],
  ] as const)('reports bounded %s history without restoring an occurrence', async (_kind, effect, invalidations) => {
    const { result } = await add(effect);
    expect(result.occurrence).toBeUndefined();
    expect(result.diagnostics).toMatchObject({ confirmation: 'candidate-count', candidateNodes: 'one', candidateInvalidations: invalidations });
  });
  it('does not lose a historical target slot when its first incarnation is renamed before observer delivery', async () => {
    const { result } = await add((row, table) => {
      const replacement = row.cloneNode(true) as HTMLTableRowElement;
      row.id = 'returnfields_row_3'; row.setAttribute('data-line-number', '3');
      row.remove(); table.querySelector('tbody')!.append(replacement);
    });
    expect(result.occurrence).toBeUndefined();
  });
  it.each(['nonnative ID', 'removed ID', 'mismatched line', 'removed line', 'nonnative ID + mismatched line', 'removed ID + removed line'])
  ('retains queued target history after %s before the first drain', async kind => {
    const { result } = await add((row, table) => {
      const replacement = row.cloneNode(true);
      if (kind.includes('nonnative ID')) row.id = 'retired-fixture-row';
      if (kind.includes('removed ID')) row.removeAttribute('id');
      if (kind.includes('mismatched line')) row.setAttribute('data-line-number', '99');
      if (kind.includes('removed line')) row.removeAttribute('data-line-number');
      row.remove(); table.querySelector('tbody')!.append(replacement);
    });
    expect(result.occurrence).toBeUndefined();
  });
  it.each(['nonnative ID', 'removed ID', 'mismatched line', 'removed line', 'nonnative ID + mismatched line', 'removed ID + removed line'])
  ('retains target history during audit finalization after %s', async kind => {
    mocks.complete.mockImplementationOnce(async () => {
      const row = document.getElementById('returnfields_row_2')!;
      const replacement = row.cloneNode(true);
      if (kind.includes('nonnative ID')) row.id = 'retired-fixture-row';
      if (kind.includes('removed ID')) row.removeAttribute('id');
      if (kind.includes('mismatched line')) row.setAttribute('data-line-number', '99');
      if (kind.includes('removed line')) row.removeAttribute('data-line-number');
      row.replaceWith(replacement);
    });
    expect((await add()).result.occurrence).toBeUndefined();
  });
  it.each(['target nonfield cell', 'baseline row', 'baseline cell'])
  ('arming retains prewrite continuity for %s and permits no delete', async kind => {
    const { result, table } = await add();
    const occurrence = result.occurrence!;
    expect(occurrence.beginRemoval()).toBe(true);
    const target = table.querySelector('#returnfields_row_2')!;
    const baseline = table.querySelector('#returnfields_row_1')!;
    if (kind === 'target nonfield cell') target.children[0].replaceWith(target.children[0].cloneNode(true));
    if (kind === 'baseline row') baseline.replaceWith(baseline.cloneNode(true));
    if (kind === 'baseline cell') baseline.children[0].replaceWith(baseline.children[0].cloneNode(true));
    expect(occurrence.isCurrent()).toBe(false);
  });
  it.each(['baseline cell clone', 'baseline cell edit revert', 'target edit revert', 'target move', 'foreign document'])
  ('permanently revokes sealed %s before a synchronous use', async kind => {
    const { result, table } = await add();
    expect(result.occurrence?.isCurrent()).toBe(true);
    const baseline = table.querySelector('#returnfields_row_1')!;
    const target = table.querySelector('#returnfields_row_2')!;
    if (kind === 'baseline cell clone') baseline.children[1].replaceWith(baseline.children[1].cloneNode(true));
    if (kind === 'baseline cell edit revert') { baseline.children[1].textContent = 'Other'; baseline.children[1].textContent = 'Name'; }
    if (kind === 'target edit revert') { target.children[1].textContent = 'Other'; target.children[1].textContent = 'Date'; }
    if (kind === 'target move') table.querySelector('tbody')!.prepend(target);
    if (kind === 'foreign document') document.implementation.createHTMLDocument().body.append(target);
    expect(result.occurrence?.isCurrent()).toBe(false);
    result.occurrence?.dispose();
  });
  it('expires its bounded observer and releases input/change listeners', async () => {
    vi.useFakeTimers();
    try {
      const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
      const { result, table } = await add();
      const removeListener = vi.spyOn(table, 'removeEventListener');
      expect(result.occurrence?.isCurrent()).toBe(true);
      await vi.advanceTimersByTimeAsync(300_001);
      expect(result.occurrence?.isCurrent()).toBe(false);
      expect(disconnect).toHaveBeenCalled();
      expect(removeListener.mock.calls.map(([name]) => name)).toEqual(['input', 'change']);
    } finally { vi.useRealTimers(); }
  });
  it('keeps at most one insertion observer per document and disconnects a failed successor', async () => {
    const { result } = await add();
    expect(result.occurrence?.isCurrent()).toBe(true);
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ok: true, data: { ...applied, outcome: 'unknown', affectedCount: 0 } });
    expect((await runAuditedSavedSearchDraft(options())).outcome).toBe('unknown');
    expect(result.occurrence?.isCurrent()).toBe(false);
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
  it('coexists with positively marked field badges and visual annotations without excluding native nsp-class text', async () => {
    const { result, table } = await add();
    const row = table.querySelector('#returnfields_row_2') as HTMLTableRowElement;
    const badge = document.createElement('span'); badge.setAttribute('data-nsp-field-id-badge', '1'); badge.textContent = 'Copy field ID';
    row.cells[1].append(badge);
    row.cells[1].setAttribute('data-nsp-field-highlight', '1'); row.cells[1].style.backgroundColor = 'yellow';
    row.classList.add('nsp-native-annotation');
    expect(result.occurrence?.isCurrent()).toBe(true);
    badge.textContent = 'Updated decoration'; badge.remove();
    expect(result.occurrence?.isCurrent()).toBe(true);
    const native = document.createElement('span'); native.className = 'nsp-native-text'; native.textContent = 'Changed native value';
    row.cells[1].append(native);
    expect(result.occurrence?.isCurrent()).toBe(false);
  });
  it.each(['success', 'post first', 'duplicate pre', 'bad correlation', 'foreign marker', 'default after spent', 'external detach before pre', 'object detail', 'malformed JSON', 'oversized detail'])
  ('keeps receipt removal phases one-shot: %s', async kind => {
    const { result, table } = await add();
    const occurrence = result.occurrence!;
    expect(occurrence.isCurrent()).toBe(true);
    const remove = { action: 'remove' as const, dropdownName: 'rffield' as const, inputId: request.inputId, line: 1, expectedOccurrence: occurrence.receipt };
    mocks.run.mockReset().mockResolvedValueOnce({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'remove', hash } }).mockImplementationOnce(async operation => {
      const marker = document.getElementById(operation.cancelMarkerId)!;
      const row = table.querySelector('#returnfields_row_2')!;
      const probe = (phase: string, revision = hash, target = marker) => target.dispatchEvent(new CustomEvent('nsp-saved-search-draft-current', { cancelable: true,
        detail: JSON.stringify({ phase, revision, line: 1, fieldId: 'email' }) }));
      if (kind === 'post first') { expect(probe('after-remove')).toBe(true); }
      else if (kind === 'bad correlation') { expect(probe('before-remove', 'b'.repeat(64))).toBe(true); }
      else if (kind === 'foreign marker') { expect(probe('before-remove', hash, marker.cloneNode(true) as HTMLElement)).toBe(true); }
      else if (kind === 'external detach before pre') { row.remove(); expect(probe('before-remove')).toBe(true); }
      else if (['object detail', 'malformed JSON', 'oversized detail'].includes(kind)) {
        const detail = kind === 'object detail' ? { phase: 'before-remove' } : kind === 'malformed JSON' ? '{' : 'x'.repeat(1025);
        expect(marker.dispatchEvent(new CustomEvent('nsp-saved-search-draft-current', { cancelable: true, detail }))).toBe(true);
      }
      else {
        expect(probe('before-remove')).toBe(false);
        if (kind === 'duplicate pre') expect(probe('before-remove')).toBe(true);
        else {
          row.remove();
          // Own native buildtable may reconstruct surviving original rows.
          const first = table.querySelector('#returnfields_row_1')!;
          first.replaceWith(first.cloneNode(true));
          expect(probe('after-remove')).toBe(false);
          if (kind === 'default after spent') expect(marker.dispatchEvent(new Event('nsp-saved-search-draft-current', { cancelable: true }))).toBe(true);
        }
      }
      return { ok: true, data: { kind: 'savedSearchDraftApply', action: 'remove', outcome: 'applied', affectedCount: 1 } };
    });
    const removed = await runAuditedSavedSearchDraft({ ...options(), request: remove, occurrence });
    expect(removed.outcome).toBe(kind === 'success' ? 'applied' : 'unknown');
    expect(occurrence.isCurrent()).toBe(false);
  });
});

describe('audited draft gesture service (transport mocked separately from production receiver tests)', () => {
  it.each([
    ['partial', 'Only part of the draft action was verified.', 'Processing stopped'],
    ['unknown', 'Do not repeat the action without checking NetSuite.', 'could not be verified'],
    ['delegated', 'Continue in its native dialog', 'Selection handed to NetSuite'],
  ] as const)('preserves authoritative %s wording when appending a diagnostic stage', (outcome, first, second) => {
    const message = savedSearchDraftOutcomeMessage({ outcome, affectedCount: 0, auditPending: false, diagnostic: 'receiver-continuity' });
    expect(message).toContain(first); expect(message).toContain(second); expect(message).toContain('[receiver-continuity]');
  });
  it('ignores a diagnostic on an applied local result and rejects an array-shaped snapshot before intent', async () => {
    expect(savedSearchDraftOutcomeMessage({ outcome: 'applied', affectedCount: 1, auditPending: false, diagnostic: 'receiver-target' })).not.toContain('[receiver-target]');
    const malformed = Object.assign([], snapshot.data);
    mocks.run.mockReset().mockResolvedValue({ ok: true, data: malformed });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', diagnostic: 'content-snapshot-invalid' });
    expect(mocks.begin).not.toHaveBeenCalled(); expect(mocks.run).toHaveBeenCalledTimes(1);
  });
  it.each([null, 'private-canary', {}, { kind: 'savedSearchDraftSnapshot', action: 'remove', hash },
    { kind: 'savedSearchDraftSnapshot', action: 'add', rejected: true, diagnostic: 'private-canary' },
    { kind: 'savedSearchDraftSnapshot', action: 'add', rejected: true, diagnostic: 'receiver-target', hash }])
  ('rejects malformed snapshot data before intent or Apply: %j', async (data) => {
    mocks.run.mockReset().mockResolvedValue({ ok: true, data });
    const result = await runAuditedSavedSearchDraft(options());
    expect(result).toMatchObject({ outcome: 'blocked', affectedCount: 0, diagnostic: 'content-snapshot-invalid' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.begin).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private-canary');
  });
  it.each(['target', 'runtime', 'evidence', 'stale-before-snapshot'])('identifies content %s denial without dispatch', async (stage) => {
    const input = options();
    if (stage === 'target') input.target.remove();
    if (stage === 'runtime') await writer.dispose();
    if (stage === 'evidence') { const inputs = Array.from({ length: 2001 }, () => document.createElement('input')); document.body.append(...inputs); }
    if (stage === 'stale-before-snapshot') input.isCurrent = () => false;
    expect(await runAuditedSavedSearchDraft(input)).toMatchObject({ outcome: 'blocked', diagnostic: `content-${stage}` });
    expect(mocks.run).not.toHaveBeenCalled();
    expect(mocks.begin).not.toHaveBeenCalled();
  });
  it('distinguishes transport refusal from receiver rejection without echoing a browser exception', async () => {
    mocks.run.mockReset().mockResolvedValue({ ok: false, error: 'private-canary native URL and value' });
    const result = await runAuditedSavedSearchDraft(options());
    expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-snapshot-transport' });
    expect(savedSearchDraftOutcomeMessage(result)).toContain('[content-snapshot-transport]');
    expect(JSON.stringify(result) + savedSearchDraftOutcomeMessage(result)).not.toContain('private-canary');
    expect(mocks.begin).not.toHaveBeenCalled();
  });
  it('identifies content becoming stale after a delivered snapshot', async () => {
    mocks.run.mockReset().mockImplementation(async () => { (document.getElementById('title') as HTMLInputElement).value = 'changed'; return snapshot; });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-snapshot' });
    expect(mocks.begin).not.toHaveBeenCalled();
  });
  it('identifies a failed audit intent without echoing its exception or dispatching Apply', async () => {
    mocks.begin.mockRejectedValue(new Error('private-canary storage'));
    const result = await runAuditedSavedSearchDraft(options());
    expect(result).toMatchObject({ outcome: 'blocked', diagnostic: 'content-audit-intent' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toContain('private-canary');
  });
  it('identifies content becoming stale during intent and still finalizes the blocked audit', async () => {
    mocks.begin.mockImplementation(async () => { (document.getElementById('title') as HTMLInputElement).value = 'changed'; return { id: 'audit' }; });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', diagnostic: 'content-stale-after-intent' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
  it.each([null, { ...applied, diagnostic: 'receiver-target' }, { ...applied, outcome: 'unknown', diagnostic: 'private-canary' }])
  ('keeps malformed Apply data unknown after dispatch, never safe to retry: %j', async (data) => {
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValue({ ok: true, data });
    const result = await runAuditedSavedSearchDraft(options());
    expect(result).toMatchObject({ outcome: 'unknown', affectedCount: 0, diagnostic: 'content-apply-response' });
    expect(mocks.run).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain('private-canary');
  });
  it('keeps auditPending precedence and does not echo unvalidated local diagnostic values', () => {
    expect(savedSearchDraftOutcomeMessage({ outcome: 'blocked', affectedCount: 0, auditPending: true, diagnostic: 'receiver-target' })).not.toContain('[receiver-target]');
    expect(savedSearchDraftOutcomeMessage({ outcome: 'blocked', affectedCount: 0, auditPending: false, diagnostic: 'private-canary' as any })).not.toContain('private-canary');
  });
  it('reports a rejected snapshot stage without treating transport delivery as authority for intent or Apply', async () => {
    mocks.run.mockReset().mockResolvedValue({ ok: true, data: { kind: 'savedSearchDraftSnapshot', action: 'add', rejected: true, diagnostic: 'receiver-target' } });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', affectedCount: 0, auditPending: false, diagnostic: 'receiver-target' });
    expect(mocks.begin).not.toHaveBeenCalled();
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
  });
  it('records intent before dispatch and never stores native draft values', async () => {
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
    expect(mocks.run).toHaveBeenNthCalledWith(1, { ...request, kind: 'savedSearchDraftSnapshot', url: window.location.href }, 5000);
    expect(mocks.begin.mock.invocationCallOrder[0]).toBeLessThan(mocks.run.mock.invocationCallOrder[1]);
    expect(mocks.run).toHaveBeenNthCalledWith(2, { ...request, kind: 'savedSearchDraftApply', expectedHash: hash, auditId: 'audit', cancelMarkerId: expect.stringMatching(/^nsp-draft-/), url: window.location.href }, 5000);
    expect(document.querySelector('[data-nsp-draft-lifetime]')).toBeNull();
    expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(JSON.stringify(mocks.begin.mock.calls)).not.toContain('Private title');
    expect(JSON.stringify(mocks.begin.mock.calls)).not.toContain('email');
  });
  it('refuses any write when durable intent fails', async () => {
    mocks.begin.mockRejectedValue(new Error('storage unavailable'));
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
  });
  it('does not start without an active writer runtime', async () => {
    await writer.dispose();
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked' });
    expect(mocks.run).not.toHaveBeenCalled();
  });
  it.each(['finder', 'writer'])('revokes a pending Apply synchronously when %s closes', async (owner) => {
    const finder = new AbortController();
    let finish!: (value: unknown) => void;
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const pending = runAuditedSavedSearchDraft({ ...options(), signal: finder.signal });
    await vi.waitFor(() => expect(mocks.run).toHaveBeenCalledTimes(2));
    const marker = document.querySelector('[data-nsp-draft-lifetime]');
    expect(marker?.isConnected).toBe(true);
    if (owner === 'finder') finder.abort(); else void writer.dispose();
    expect(marker?.isConnected).toBe(false);
    finish({ ok: true, data: { ...applied, outcome: 'blocked', affectedCount: 0 } });
    expect(await pending).toMatchObject({ outcome: 'blocked' });
  });
  it.each(['value', 'replacement', 'route', 'abort'])('rejects %s changing during intent persistence', async (change) => {
    const controller = new AbortController();
    mocks.begin.mockImplementation(async () => {
      if (change === 'value') (document.getElementById('title') as HTMLInputElement).value = 'changed';
      if (change === 'replacement') options().target.replaceWith(options().target.cloneNode(true));
      if (change === 'route') window.history.replaceState(null, '', '/app/common/search/search.nl?id=43&e=T');
      if (change === 'abort') controller.abort();
      return { id: 'audit', status: 'intent-recorded' };
    });
    expect(await runAuditedSavedSearchDraft({ ...options(), signal: controller.signal })).toMatchObject({ outcome: 'blocked' });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
  it('blocks a stale native draft before recording intent', async () => {
    mocks.run.mockReset().mockImplementation(async () => {
      (document.getElementById('title') as HTMLInputElement).value = 'changed';
      return snapshot;
    });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked' });
    expect(mocks.begin).not.toHaveBeenCalled();
  });
  it.each(['snapshot', 'intent'] as const)('retains actual form identity during the %s wait', async (wait) => {
    const initial = options().target.form!;
    const replace = () => {
      const successor = initial.cloneNode(false) as HTMLFormElement;
      successor.append(...Array.from(initial.childNodes));
      initial.replaceWith(successor);
    };
    if (wait === 'snapshot') mocks.run.mockReset().mockImplementation(async () => { replace(); return snapshot; });
    else mocks.begin.mockImplementation(async () => { replace(); return { id: 'audit', status: 'intent-recorded' }; });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', affectedCount: 0 });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    if (wait === 'snapshot') expect(mocks.begin).not.toHaveBeenCalled();
    else expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
  it.each(['snapshot', 'intent'].flatMap(wait => ['main', 'type', 'identity'].map(part => [wait, part])))
  ('retains certified new-draft %s/%s incarnation even when replacement markup/values are identical', async (wait, part) => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
    const results = options().target.form!;
    results.id = 'returnfields_form'; results.name = 'returnfields_form';
    document.body.insertAdjacentHTML('beforeend', '<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Item"></form>');
    registerSavedSearchDraftRuntime(document, location.href, writer);
    const replace = () => {
      const node = document.getElementById(part === 'main' ? 'main_form' : part === 'type' ? 'searchtype' : 'id')!;
      if (part === 'main') {
        const clone = node.cloneNode(false) as HTMLElement; clone.append(...Array.from(node.childNodes)); node.replaceWith(clone);
      } else node.replaceWith(node.cloneNode(true));
    };
    if (wait === 'snapshot') mocks.run.mockReset().mockImplementation(async () => { replace(); return snapshot; });
    else mocks.begin.mockImplementation(async () => { replace(); return { id: 'audit', status: 'intent-recorded' }; });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked', affectedCount: 0, diagnostic: `content-stale-after-${wait}` });
    expect(mocks.run).toHaveBeenCalledTimes(1);
    if (wait === 'snapshot') expect(mocks.begin).not.toHaveBeenCalled();
    else expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });
  it.each(['partial', 'unknown', 'delegated'])('keeps %s truthful and never retries', async (outcome) => {
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValue({ ok: true, data: { ...applied, outcome } });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome });
    expect(mocks.run).toHaveBeenCalledTimes(2);
    expect(mocks.complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: outcome === 'partial' ? 'error' : 'delegated-unobservable' }));
  });
  it('reports lost dispatch responses as unknown, not failure safe to retry', async () => {
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockRejectedValue(new Error('timeout'));
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'unknown' });
    expect(mocks.run).toHaveBeenCalledTimes(2);
  });
  it('retains the audit warning and mutex until finalization completes', async () => {
    let finish!: (value: unknown) => void;
    mocks.complete.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const first = runAuditedSavedSearchDraft(options());
    await vi.waitFor(() => expect(mocks.complete).toHaveBeenCalled());
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'blocked' });
    finish({});
    await first;
    mocks.complete.mockRejectedValue(new Error('offline'));
    mocks.run.mockReset().mockResolvedValueOnce(snapshot).mockResolvedValue({ ok: true, data: applied });
    expect(await runAuditedSavedSearchDraft(options())).toMatchObject({ outcome: 'applied', auditPending: true });
  });
});
