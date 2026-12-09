// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { captureSummaryPublicCohort, type SummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { createSummaryPublicCohortWitness, SUMMARY_PUBLIC_ROW_EVENT } from '../src/core/write/saved-search-summary-public-witness';
import { savedSearchSummaryPublicRowRequestHash, type SavedSearchSummaryPublicRowApply } from '../src/core/page-bridge/saved-search-summary-native-contract';

// Protocol-layer tests: public redraw is explicitly supplied by the fixture.
// These notices/receipts are NOT a simulated successful production receiver.
const disposals: (() => void)[] = [];
let sequence = 0;
function mount() {
  document.body.innerHTML = `<form id="returnfields_form"><table id="returnfields_splits"><tbody>${[1, 2, 3].map(line => `
    <tr id="returnfields_row_${line}" data-line-number="${line}" data-line-id="00000000-0000-4000-8000-${String(line).padStart(12, '0')}">
    <td data-field-name="rffield">Field ${line}</td><td data-field-name="rfsummary">&nbsp;</td>
    <td data-field-name="rfformula">Formula ${line}</td><td data-field-name="marker"><input type="checkbox" checked></td></tr>`).join('')}</tbody></table></form>`;
}
function open(cohort = captureSummaryPublicCohort(document)!, current = () => true) {
  expect(cohort).toBeDefined(); const abort = new AbortController(), markerId = `nsp-summary-public-row-${++sequence}`;
  const witness = createSummaryPublicCohortWitness(cohort, { signal: abort.signal, markerId, isCurrent: current });
  expect(witness).toBeDefined(); disposals.push(() => witness?.dispose());
  return { witness: witness!, abort, markerId, cohort };
}
function request(state: ReturnType<typeof open>, index = 0): SavedSearchSummaryPublicRowApply {
  const row = state.cohort.rows[index], issuedAt = Date.now();
  return { kind: 'savedSearchSummaryPublicRowApply', featureId: 'saved-search-summary-mass-setter', selection: 'group', formId: 'returnfields_form',
    tableId: 'returnfields_splits', rowId: row.id, rowLine: row.line, rowKey: row.key, baselineFingerprint: state.cohort.fingerprint,
    cohortFingerprint: state.cohort.cohortFingerprint, batchFingerprint: state.cohort.fingerprint, auditPayloadHash: 'd'.repeat(64),
    auditId: 'witness-audit', markerId: state.markerId, nonce: `nsp-summary-row-${sequence}`, issuedAt, expiresAt: issuedAt + 5000, url: state.cohort.url };
}
function notice(marker: HTMLElement, detail: unknown) {
  const event = new CustomEvent(SUMMARY_PUBLIC_ROW_EVENT, { cancelable: true, detail: JSON.stringify(detail) });
  marker.dispatchEvent(event); return event.defaultPrevented;
}
function before(state: ReturnType<typeof open>, operation: SavedSearchSummaryPublicRowApply) {
  return notice(state.witness.marker, { phase: 'before-activate', requestHash: savedSearchSummaryPublicRowRequestHash(operation) });
}
function redraw(state: ReturnType<typeof open>, operation: SavedSearchSummaryPublicRowApply) {
  state.cohort.table.tBodies[0].replaceChildren(...state.cohort.rows.map(row => row.node.cloneNode(true)));
  document.querySelector(`#${operation.rowId} td[data-field-name="rfsummary"]`)!.textContent = operation.selection === 'group' ? 'Group' : '\u00a0';
}
function result(state: ReturnType<typeof open>, operation: SavedSearchSummaryPublicRowApply) {
  const final = captureSummaryPublicCohort(document)!; expect(final).toBeDefined();
  return { kind: operation.kind, selection: operation.selection, outcome: 'committed-visible', affectedCount: 1,
    displayLabel: operation.selection === 'group' ? 'Group' : '', receipt: { auditId: operation.auditId, nonce: operation.nonce,
      markerId: operation.markerId, requestHash: savedSearchSummaryPublicRowRequestHash(operation), rowKey: operation.rowKey,
      beforeFingerprint: state.cohort.fingerprint, cohortFingerprint: state.cohort.cohortFingerprint, finalFingerprint: final.fingerprint } };
}
describe('Summary content whole-cohort reference witness', () => {
  beforeEach(() => { (window as any).happyDOM.setURL('https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F'); mount(); });
  afterEach(() => { disposals.splice(0).forEach(dispose => dispose()); });
  it('confirms a full redraw only after original-ref entry and an exact returned receipt', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true);
    expect(before(state, operation)).toBe(true); redraw(state, operation); const value = result(state, operation);
    expect(notice(state.witness.marker, { phase: 'final', receipt: value.receipt })).toBe(true);
    const successor = state.witness.confirm(value); expect(successor?.fingerprint).toBe(value.receipt.finalFingerprint);
    expect(successor?.rows[1].node).not.toBe(state.cohort.rows[1].node);
    expect(state.witness.isCurrent()).toBe(true); expect(state.witness.confirm(value)).toBeUndefined();
  });
  it('revokes same-object row removal/reinsertion during the audit before binding', () => {
    const state = open(), row = state.cohort.rows[1].node, parent = row.parentNode!;
    row.remove(); parent.append(row); parent.insertBefore(row, state.cohort.rows[2].node);
    expect(state.witness.bind(request(state))).toBe(false);
  });
  it('refuses same-content clone before activation rather than adopting matching keys', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true);
    const row = state.cohort.rows[1].node; row.replaceWith(row.cloneNode(true));
    expect(before(state, operation)).toBe(false); expect(state.witness.isCurrent()).toBe(false);
  });
  it('does not attest a changed neighbor or check during the owned transition', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    redraw(state, operation); document.querySelector('#returnfields_row_2 td[data-field-name="rfformula"]')!.textContent = 'Changed neighbor';
    const value = result(state, operation); expect(notice(state.witness.marker, { phase: 'final', receipt: value.receipt })).toBe(false);
    expect(state.witness.confirm(value)).toBeUndefined();
  });
  it('rejects row ABA after the final notice even if the final references are restored', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    redraw(state, operation); const value = result(state, operation); expect(notice(state.witness.marker, { phase: 'final', receipt: value.receipt })).toBe(true);
    const row = document.querySelector('#returnfields_row_2')!, clone = row.cloneNode(true); row.replaceWith(clone); clone.parentNode!.replaceChild(row, clone);
    expect(state.witness.confirm(value)).toBeUndefined();
  });
  it('revokes owner ancestry ABA during native work', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    const form = state.cohort.form; form.remove(); document.body.append(form);
    expect(state.witness.isCurrent()).toBe(false); expect(state.witness.marker.isConnected).toBe(false);
  });
  it('rejects a forged returned receipt and duplicate phases', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    redraw(state, operation); const value = result(state, operation); expect(notice(state.witness.marker, { phase: 'final', receipt: value.receipt })).toBe(true);
    expect(state.witness.confirm({ ...value, receipt: { ...value.receipt, nonce: 'nsp-summary-row-forged' } })).toBeUndefined();
  });
  it('cleans marker/listeners on lifecycle abort and does not bind a stale scope', () => {
    let current = true; const state = open(undefined, () => current); current = false;
    expect(state.witness.bind(request(state))).toBe(false); expect(document.getElementById(state.markerId)).toBeNull();
    const second = open(); second.abort.abort(); expect(second.witness.isCurrent()).toBe(false);
    expect(document.getElementById(second.markerId)).toBeNull();
  });
  it('starts the next row from the certified successor references', () => {
    const state = open(), operation = request(state); expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    redraw(state, operation); const value = result(state, operation); expect(notice(state.witness.marker, { phase: 'final', receipt: value.receipt })).toBe(true);
    const successor = state.witness.confirm(value)!; expect(successor).toBeDefined(); state.witness.dispose();
    const next = open(successor), nextRequest = request(next, 1); expect(next.witness.bind(nextRequest)).toBe(true);
    expect(before(next, nextRequest)).toBe(true);
  });
  it('rechecks scope between native activation and inline confirmation', () => {
    let current = true; const state = open(undefined, () => current), operation = request(state);
    expect(state.witness.bind(operation)).toBe(true); expect(before(state, operation)).toBe(true);
    const detail = { phase: 'continue', requestHash: savedSearchSummaryPublicRowRequestHash(operation) };
    expect(notice(state.witness.marker, detail)).toBe(true);
    current = false; expect(notice(state.witness.marker, detail)).toBe(false);
    expect(state.witness.isCurrent()).toBe(false);
  });
});
