import { describe, expect, it } from 'vitest';
import { validateWriteOperation } from '../src/core/messaging/page-write-operations';
import { sha256AuditHash } from '../src/core/security/hash';
import { fsmMutationPayloadHash, validateFsmMutationResult, type FsmMutationOperation } from '../src/core/page-bridge/fsm-mutation-contract';

export const fsmTestOperation = () => { const issuedAt = Date.now(); return ({
  kind: 'fsmConfigurationUpdateWithBackup', operationId: '12345678-1234-4123-8123-123456789abc',
  context: { accountId: '12345', roleId: '3' }, url: 'https://12345.app.netsuite.com/app/center/card.nl',
  expected: { id: '7', name: 'Base', externalId: 'customer-original', isInactive: false, sourceHash: sha256AuditHash('{"old":true}') },
  beforeSource: '{"old":true}', source: '{"new":true}',
  backup: { name: 'Base — sauvegarde — 2026-09-15', externalId: 'raccodeck:fsm:v1:7:backup:12345678-1234-4123-8123-123456789abc:source:7' },
  audit: { intentId: 'intent-recorded-1', payloadHash: 'sha256:' + 'a'.repeat(64) },
  native: { phase: 'execute' as const, leaseId: 'nsp_fsm_' + 'a'.repeat(32), issuedAt, expiresAt: issuedAt + 30_000 },
}); };

describe('FSM mutation contract', () => {
  it('bounds shadow mounting to the one literal Workbench host while retaining direct mounts', () => {
    const operation = fsmTestOperation();
    expect(validateWriteOperation(operation)).toBe(true);
    expect(validateWriteOperation({ ...operation, native: { ...operation.native, ownerHostId: 'nsp-command-center' } })).toBe(true);
    for (const ownerHostId of [undefined, null, '', '#nsp-command-center', 'foreign-host', { id: 'nsp-command-center' }]) expect(validateWriteOperation({ ...operation, native: { ...operation.native, ownerHostId } })).toBe(false);
    expect(validateWriteOperation({ ...operation, native: { ...operation.native, ownerHostId: 'nsp-command-center', selector: 'body' } })).toBe(false);
  });
  it('separates semantic recovery identity from native lifetime and rejects legacy wire writes', () => {
    const scoped = fsmTestOperation() as FsmMutationOperation;
    const { native: _native, ...semantic } = scoped;
    expect(validateWriteOperation(semantic)).toBe(false);
    expect(fsmMutationPayloadHash({ ...scoped, native: { ...scoped.native!, phase: 'capture', leaseId: 'nsp_fsm_' + 'b'.repeat(32) } })).toBe(fsmMutationPayloadHash(semantic));
  });
  it('accepts only bounded failure diagnostics and rejects raw or forged details',()=>{
    const op=fsmTestOperation() as FsmMutationOperation,base={kind:op.kind,operationId:op.operationId,recordId:'7',status:'partial',outcome:'unknown',observed:[],message:'Verification incomplete',diagnostic:{stage:'verify-copy',reason:'source-mismatch',recordId:'20'}};
    expect(validateFsmMutationResult(op,base)).toBe(true);
    for(const diagnostic of [{...base.diagnostic,raw:'private'},{...base.diagnostic,reason:'<script>'},{...base.diagnostic,stage:'unknown'},{...base.diagnostic,recordId:'abc'}])expect(validateFsmMutationResult(op,{...base,diagnostic})).toBe(false);
  });
  it.each(['{"a":1,"a":2}', '{"a":{"k":1,"\\u006b":2}}', 'null', '[]', '{"x":undefined}'])('rejects invalid structural source %s', (source) => { expect(validateWriteOperation({ ...fsmTestOperation(), source })).toBe(false); });
  it('retains unknown values and escaped strings as inert data', () => { expect(validateWriteOperation({ ...fsmTestOperation(), source: '{"__proto__":{"polluted":true},"html":"</script>","expression":"window.alert(1)","x":[{"a":1},{"a":2}]}' })).toBe(true); });
  it('supports exact invalid original backups and refuses oversized old sources', () => { const beforeSource = '{incomplete'; expect(validateWriteOperation({ ...fsmTestOperation(), beforeSource, expected: { ...fsmTestOperation().expected, sourceHash: sha256AuditHash(beforeSource) } })).toBe(true); expect(validateWriteOperation({ ...fsmTestOperation(), beforeSource: 'x'.repeat(1_000_001) })).toBe(false); });
  it('hashes review data independently of audit and recovery while preserving all source bytes', () => { const operation = fsmTestOperation() as FsmMutationOperation; const hash = fsmMutationPayloadHash(operation); expect(fsmMutationPayloadHash({ ...operation, recoverOnly: true, audit: { intentId: 'different', payloadHash: hash } })).toBe(hash); expect(fsmMutationPayloadHash({ ...operation, source: '{ "new":true}' } as FsmMutationOperation)).not.toBe(hash); });
  it('uses independent families for malformed reserved metadata', () => { expect(validateWriteOperation({ ...fsmTestOperation(), expected: { ...fsmTestOperation().expected, externalId: 'raccodeck:fsm:v1:6:version:02:source:5' } })).toBe(true); });
  it('rejects a success response without a verified inactive backup', () => { const op = fsmTestOperation() as FsmMutationOperation; expect(validateFsmMutationResult(op, { kind: op.kind, operationId: op.operationId, recordId: '7', status: 'success', outcome: 'updated', observed: [{ ...op.expected, sourceHash: sha256AuditHash('{"new":true}') }], message: 'Done' })).toBe(false); });
  it('accepts a fixed backup-and-update command without changing generic body-field constraints', () => {
    expect(validateWriteOperation(fsmTestOperation())).toBe(true);
    expect(validateWriteOperation({ kind: 'bodyField', recordType: 'customrecord_other', recordId: '7', fieldId: 'custrecord_x', beforeValue: '', afterValue: 'x'.repeat(1_000_001), url: fsmTestOperation().url })).toBe(false);
  });
});
