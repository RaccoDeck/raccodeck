// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPageWriteMainWorldSource } from '../src/core/page-bridge/page-write-main-world';
import type { SavedSearchSummaryPublicRowApply } from '../src/core/page-bridge/saved-search-summary-native-contract';
import { captureSummaryPublicCohort, type SummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { createSummaryPublicCohortWitness, SUMMARY_PUBLIC_ROW_EVENT } from '../src/core/write/saved-search-summary-public-witness';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';

// Actual MAIN source plus actual content confirmation. Native widget callbacks
// and durable/background authorization are fixture boundaries, not NetSuite proof.
const receivers = await loadPageWriteReceivers();
const url = 'https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F';
const disposals: (() => void)[] = [];
let sequence = 0;
function mount() {
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody></tbody></table></form>';
  const form = document.querySelector<HTMLFormElement>('form')!, table = document.querySelector<HTMLTableElement>('table')!;
  const labels = ['', '', '', '', ''];
  let active: { line: number; selected: string; button: HTMLInputElement } | undefined;
  const hooks: { afterSet?: () => void } = {};
  const owner = { doAddEdit: vi.fn(() => {
    if (!active) throw Error('No active row'); labels[active.line - 1] = active.selected;
    const button = active.button; active = undefined; render(); button.remove();
  }) };
  const masked = (input: HTMLInputElement) => Object.defineProperty(input, 'value', { get() { throw Error('Masked native value read'); } });
  function render() {
    table.tBodies[0].innerHTML = labels.map((label, index) => `<tr id="returnfields_row_${index + 1}" data-line-number="${index + 1}" data-line-id="00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}">
      <td data-field-name="rffield">Field ${index + 1}</td><td data-field-name="rfsummary">${label || '&nbsp;'}</td>
      <td data-field-name="rfformula">Formula ${index + 1}<input type="hidden" value="private"></td><td data-field-name="rffunction">Function ${index + 1}</td>
      <td data-field-name="marker"><input type="checkbox" ${index % 2 === 0 ? 'checked' : ''}></td></tr>`).join('');
    table.querySelectorAll<HTMLInputElement>('input[type="hidden"]').forEach(masked);
  }
  const activate = vi.fn((line: number) => {
    render(); const row = document.getElementById(`returnfields_row_${line}`)!;
    const field = Object.assign(document.createElement('input'), { name: 'inpt_rffield', type: 'text' }); masked(field);
    const summary = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', name: 'inpt_rfsummary', type: 'text' }); masked(summary);
    row.querySelector('[data-field-name="rffield"]')!.replaceChildren(field); row.querySelector('[data-field-name="rfsummary"]')!.replaceChildren(summary);
    const formula = Object.assign(document.createElement('textarea'), { name: 'rfformula' });
    const fn = Object.assign(document.createElement('select'), { name: 'rffunction' });
    Object.defineProperty(formula, 'value', { get() { throw Error('No active formula read'); } });
    Object.defineProperty(fn, 'value', { get() { throw Error('No active function read'); } });
    row.querySelector('[data-field-name="rfformula"]')!.replaceChildren(formula); row.querySelector('[data-field-name="rffunction"]')!.replaceChildren(fn);
    const button = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
    button.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;'); button.addEventListener('click', () => owner.doAddEdit()); form.append(button);
    active = { line, selected: labels[line - 1], button };
    const controller = { name: 'rfsummary', inpt: summary, textArray: ['', 'Group', 'Count'], setAndClose: vi.fn((index: number) => {
      active!.selected = controller.textArray[index]; hooks.afterSet?.();
    }) };
    Object.defineProperty(controller, 'valueArray', { get() { throw Error('No native option codes'); } });
    Object.assign(window, { dropdowns: { rfsummary: controller } });
  });
  table.addEventListener('click', event => {
    const cell = (event.target as Element).closest('td[data-field-name="rfsummary"]');
    if (cell && !active && cell.closest('table') === table) activate(Number(cell.closest('tr')!.getAttribute('data-line-number')));
  });
  render(); Object.assign(window, { returnfields_machine: owner, machines: { returnfields: owner }, dropdowns: {} });
  return { form, table, labels, owner, activate, hooks };
}
function open(selection: 'group' | 'none' = 'group', index = 0, baseline = captureSummaryPublicCohort(document)!, current = () => true, batch = baseline.fingerprint) {
  expect(baseline).toBeDefined(); const row = baseline.rows[index], issuedAt = Date.now(), markerId = `nsp-summary-public-row-${++sequence}`;
  const witness = createSummaryPublicCohortWitness(baseline, { signal: new AbortController().signal, markerId, isCurrent: current });
  expect(witness).toBeDefined(); disposals.push(() => witness?.dispose());
  const operation: SavedSearchSummaryPublicRowApply = { kind: 'savedSearchSummaryPublicRowApply', featureId: 'saved-search-summary-mass-setter',
    selection, formId: 'returnfields_form', tableId: 'returnfields_splits', rowId: row.id, rowLine: row.line, rowKey: row.key,
    baselineFingerprint: baseline.fingerprint, cohortFingerprint: baseline.cohortFingerprint, batchFingerprint: batch, auditPayloadHash: 'd'.repeat(64),
    auditId: 'public-row-audit', markerId, nonce: `nsp-summary-row-${sequence}`, issuedAt, expiresAt: issuedAt + 5000, url };
  expect(witness!.bind(operation)).toBe(true); return { operation, witness: witness! };
}
async function execute(operation: SavedSearchSummaryPublicRowApply, mode: typeof pageWriteReceiverModes[number]) {
  // Sender/runtime/audit checks are exercised separately in composition tests.
  const source = buildPageWriteMainWorldSource({ correlationId: 'nsp_write_public_summary_receiver', expiresAt: operation.expiresAt,
    operation, pageUrl: url, source: 'netsuite-powertoys-background' });
  return window.eval(representPageWriteInjection(source, receivers, mode));
}
describe.each(pageWriteReceiverModes)('public Summary activation/commit receiver (%s)', mode => {
  beforeEach(() => { (window as any).happyDOM.setURL(url); });
  afterEach(() => {
    disposals.splice(0).forEach(dispose => dispose());
    for (const key of ['returnfields_machine', 'machines', 'dropdowns']) delete (window as any)[key];
  });
  it('commits five-row Group then None through full redraws, exact neighbors and actual content confirmation', async () => {
    const native = mount(), initial = captureSummaryPublicCohort(document)!;
    let certified: SummaryPublicCohort = initial;
    for (const selection of ['group', 'none'] as const) {
      const batch = certified.fingerprint;
      for (let index = 0; index < 5; index++) {
        const state = open(selection, index, certified, () => true, batch), outcome = await execute(state.operation, mode);
        expect(outcome).toMatchObject({ ok: true, data: { outcome: 'committed-visible', affectedCount: 1 } });
        const next = state.witness.confirm(outcome.data); expect(next).toBeDefined(); certified = next!; state.witness.dispose();
      }
    }
    expect(certified.matrix).toEqual(initial.matrix); expect(native.activate).toHaveBeenCalledTimes(10); expect(native.owner.doAddEdit).toHaveBeenCalledTimes(10);
  });
  it('blocks a pre-dispatch clone even with an identical public fingerprint', async () => {
    const native = mount(), state = open(); const row = document.querySelector('#returnfields_row_2')!; row.replaceWith(row.cloneNode(true));
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } });
    expect(native.activate).not.toHaveBeenCalled();
  });
  it('stops before OK after a scope change inside setAndClose', async () => {
    const native = mount(); let current = true; const state = open('group', 0, undefined, () => current);
    native.hooks.afterSet = () => { current = false; };
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
  });
  it('does not click OK after another public column changes', async () => {
    const native = mount(), state = open(); native.hooks.afterSet = () => { document.querySelector('#returnfields_row_2 td[data-field-name="rfformula"]')!.textContent = 'Changed'; };
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
  });
  it('rejects clone ABA after final notification instead of certifying a substituted cohort', async () => {
    const native = mount(), state = open(); state.witness.marker.addEventListener(SUMMARY_PUBLIC_ROW_EVENT, event => {
      if (JSON.parse((event as CustomEvent<string>).detail).phase !== 'final') return;
      const row = document.querySelector('#returnfields_row_2')!, clone = row.cloneNode(true); row.replaceWith(clone); clone.parentNode!.replaceChild(row, clone);
    });
    const outcome = await execute(state.operation, mode);
    expect(outcome).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } }); expect(state.witness.confirm(outcome.data)).toBeUndefined();
    expect(native.owner.doAddEdit).toHaveBeenCalledOnce();
  });
  it('blocks conflicting known native owner aliases before activation', async () => {
    const native = mount(), state = open(); Object.assign(window, { machines: { returnfields: {} } });
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'blocked', affectedCount: 0 } }); expect(native.activate).not.toHaveBeenCalled();
  });
  it('stops before OK after a same-registry replacement of the bound controller', async () => {
    const native = mount(), state = open(); native.hooks.afterSet = () => {
      const registry = (window as any).dropdowns; registry.rfsummary = { ...registry.rfsummary };
    };
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
  });
  it('stops before OK after a duplicate native editor id is introduced', async () => {
    const native = mount(), state = open(); native.hooks.afterSet = () => {
      const duplicate = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', type: 'hidden' }); native.form.append(duplicate);
    };
    expect(await execute(state.operation, mode)).toMatchObject({ ok: true, data: { outcome: 'unknown', affectedCount: 0 } });
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
  });
});
