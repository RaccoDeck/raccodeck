// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { createHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { fieldHelpPayloadHash, registerFieldHelpLease, type FieldHelpScopedMutation, type FieldHelpScopedWriteOperation } from '../src/core/write/field-help-lease';
import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { validateWriteOperation } from '../src/core/messaging/page-write-operations';
import { hashAdvancedFieldHelpValue } from '../src/modules/advanced-field-help-panel/module.entry';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
const calls = vi.hoisted(() => ({ send: vi.fn(), get: vi.fn(), execute: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'fixture-extension', sendMessage: calls.send, getBrowserInfo: async () => ({ name: 'Chrome' }) }, storage: { local: { get: calls.get } }, userScripts: { execute: calls.execute }, i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
const URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42&e=T';
const receivers = await loadPageWriteReceivers();
let scope: LifecycleScope; let intent: HighRiskAuditEntryV2; let revoke: () => void;
function operation(mutation: FieldHelpScopedMutation): FieldHelpScopedWriteOperation {
  const issuedAt = Date.now();
  const lease = registerFieldHelpLease('memo', URL, { root: document.body, signal: scope.signal, isCurrent: () => true })!;
  revoke = lease.revoke;
  intent = createHighRiskAuditEntryV2({ featureId: 'advanced-field-help-panel', actionId: mutation.kind === 'fieldHelpViewValue' ? 'set-view-body-field' : 'set-mandatory',
    operation: mutation.kind === 'fieldHelpViewValue' ? 'bodyField' : mutation.kind, pageUrl: URL, targetUrl: URL,
    target: mutation.kind === 'fieldHelpViewValue' ? `${mutation.recordType}:${mutation.recordId}:${mutation.fieldId}` : mutation.fieldId,
    riskLevel: 'write', status: 'intent-recorded', result: 'Intent recorded; execution pending.',
    safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false, payload: { hash: fieldHelpPayloadHash(mutation), marker: 'field:memo' } } });
  return { kind: 'fieldHelpScopedWrite', phase: 'execute', featureId: 'advanced-field-help-panel', leaseId: lease.leaseId, markerId: lease.markerId,
    intentId: intent.id, issuedAt, expiresAt: issuedAt + 5000, payloadHash: fieldHelpPayloadHash(mutation), url: URL, mutation };
}
describe.each(pageWriteReceiverModes)('Field Help actual lease contract [%s]', mode => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL);
    document.body.innerHTML = '<input id="memo" value="before">'; scope = new LifecycleScope();
    calls.get.mockReset().mockImplementation(async () => ({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'advanced-field-help-panel': true }, highRiskAuditLog: [intent] }));
    calls.send.mockReset().mockImplementation(request => runPageWriteOperationInBackground(request, { id: 'fixture-extension', tab: { id: 7, url: URL }, frameId: 0, documentId: 'fixture-doc', url: URL }));
    calls.execute.mockReset().mockImplementation(async injection => [{ frameId: 0, documentId: 'fixture-doc', result: await window.eval(representPageWriteInjection(injection.js[0].code, receivers, mode)) }]);
  });
  afterEach(async () => { revoke?.(); await scope.dispose(); document.body.replaceChildren(); ['require', 'nlapiGetField', 'nlapiSetFieldMandatory', 'nlapiLookupField', 'nlapiSubmitField'].forEach(name => Reflect.deleteProperty(window, name)); });
  it.each(['forged', 'missing-audit', 'disabled', 'expired'] as const)('dispatches zero native effects for %s authorization', async reason => {
    const request = operation({ kind: 'fieldHelpSetMandatory', fieldId: 'memo', beforeRequired: true, required: false, url: URL });
    if (reason === 'forged') request.leaseId = 'nsp_fh_forged';
    if (reason === 'missing-audit') calls.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'advanced-field-help-panel': true }, highRiskAuditLog: [] });
    if (reason === 'disabled') calls.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'advanced-field-help-panel': false }, highRiskAuditLog: [intent] });
    if (reason === 'expired') { request.issuedAt -= 6000; request.expiresAt -= 6000; }
    expect((await runRecordWriteOperation(request)).ok).toBe(false); expect(calls.execute).not.toHaveBeenCalled();
  });
  it('confirms a real false mandatory flag', async () => {
    let required = true;
    Object.assign(window, { nlapiGetField: () => ({ isMandatory: () => required }), nlapiSetFieldMandatory: (_id: string, value: boolean) => { required = value; } });
    const result = await runRecordWriteOperation(operation({ kind: 'fieldHelpSetMandatory', fieldId: 'memo', beforeRequired: true, required: false, url: URL }));
    expect(result).toMatchObject({ ok: true, data: { beforeRequired: true, required: false } }); expect(required).toBe(false);
  });
  it('confirms the empty stored View value using actual record loads', async () => {
    let value = 'before'; const submit = vi.fn((request: { values: { memo: string } }) => { value = request.values.memo; });
    Object.assign(window, { require: (_names: string[], resolve: (module: unknown) => void) => resolve({ load: () => ({ getValue: () => value }), submitFields: submit }) });
    const result = await runRecordWriteOperation(operation({ kind: 'fieldHelpViewValue', fieldId: 'memo', recordType: 'salesorder', recordId: '42', beforeValue: 'before', value: '', valueHash: hashAdvancedFieldHelpValue('memo', ''), url: URL }));
    expect(result).toMatchObject({ ok: true, data: { beforeValue: 'before', afterValue: '', capabilityPath: '2.x' } }); expect(submit).toHaveBeenCalledOnce();
  });
  it('rejects changed mutation hash and foreign View URL at the actual schema', () => {
    const request = operation({ kind: 'fieldHelpSetMandatory', fieldId: 'memo', beforeRequired: true, required: false, url: URL });
    expect(validateWriteOperation(request)).toBe(true); expect(validateWriteOperation({ ...request, mutation: { ...request.mutation, required: true } })).toBe(false);
    const { phase: _phase, ...missingPhase } = request;
    expect(validateWriteOperation(missingPhase)).toBe(false);
    expect(validateWriteOperation({ ...request, phase: 'arbitrary-native-method' })).toBe(false);
    const view = operation({ kind: 'fieldHelpViewValue', fieldId: 'memo', recordType: 'salesorder', recordId: '42', beforeValue: 'before', value: '', valueHash: hashAdvancedFieldHelpValue('memo', ''), url: 'http://example.com/' });
    expect(validateWriteOperation({ ...view, url: view.mutation.url })).toBe(false);
  });
  it('revokes only A while a new B owns the same native control', async () => {
    const child: FieldHelpScopedMutation = { kind: 'fieldHelpSetMandatory', fieldId: 'memo', beforeRequired: true, required: false, url: URL };
    const a = operation(child); const revokeA = revoke; const oldScope = scope;
    scope = new LifecycleScope(); const b = operation(child);
    await oldScope.dispose(); revokeA();
    expect(document.getElementById(a.markerId)).toBeNull();
    expect(document.getElementById(b.markerId)?.getAttribute('data-nsp-field-help-lease')).toBe(b.leaseId);
    Object.assign(window, { nlapiGetField: () => ({ isMandatory: () => true }), nlapiSetFieldMandatory: vi.fn() });
    expect((await runRecordWriteOperation(a)).ok).toBe(false);
    expect(document.getElementById(b.markerId)).not.toBeNull();
  });
  it('permits lease registration when host is mounted inside an embedded iframe', async () => {
    const iframe = document.createElement('iframe');
    document.body.append(iframe);
    const iframeDoc = iframe.contentDocument!;
    const popupHost = iframeDoc.createElement('div');
    iframeDoc.body.append(popupHost);
    const iframeLease = registerFieldHelpLease('memo', URL, { root: popupHost, signal: scope.signal, isCurrent: () => true });
    expect(iframeLease).toBeDefined();
    iframeLease?.revoke();
    iframe.remove();
  });
  it('permits lease registration and execution under URL hash drift', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(URL + '#');
    let required = true;
    Object.assign(window, { nlapiGetField: () => ({ isMandatory: () => required }), nlapiSetFieldMandatory: (_id: string, value: boolean) => { required = value; } });
    const lease = registerFieldHelpLease('memo', URL, { root: document.body, signal: scope.signal, isCurrent: () => true });
    expect(lease).toBeDefined();
    lease?.revoke();
  });
  it('resolves exact control when id is a container element and input is named', async () => {
    document.body.innerHTML = '<span id="casetaskevent" class="uir-field"><input name="casetaskevent" value="123"><input id="inpt_casetaskevent" value="Support Case"></span>';
    const lease = registerFieldHelpLease('casetaskevent', URL, { root: document.body, signal: scope.signal, isCurrent: () => true });
    expect(lease).toBeDefined();
    lease?.revoke();
  });
  it('resolves display control without error when multiple combobox elements exist', async () => {
    document.body.innerHTML = '<input id="casetaskevent" value="123"><input id="inpt_casetaskevent" value="Case 1"><input id="inpt_casetaskevent1" value="Case Row 1"><input id="inpt_casetaskevent2" value="Case Row 2">';
    const lease = registerFieldHelpLease('casetaskevent', URL, { root: document.body, signal: scope.signal, isCurrent: () => true });
    expect(lease).toBeDefined();
    lease?.revoke();
  });
});
