import { describe, expect, it } from 'vitest';
import { validateRecordEditSaveNative, validateRecordEditSaveNativeResult, type RecordEditSaveNativeOperation } from '../src/core/page-bridge/record-edit-save-contract';
const url = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const operation: RecordEditSaveNativeOperation = {
  kind: 'recordEditSaveNative', mode: 'api', phase: 'execute', step: 'save', url,
  auditId: 'audit-123', token: '00000000-0000-4000-8000-000000000001', leaseId: '00000000-0000-4000-8000-000000000002',
  controlHash: 'a'.repeat(64), expiresAt: Date.now() + 30000,
  binding: { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777', contentUrl: url },
};
describe('typed backend resave contract', () => {
  it('permits only the known API Save phases on a record view', () => {
    for (const phase of ['prepare', 'execute', 'release']) expect(validateRecordEditSaveNative({ ...operation, phase })).toBe(true);
    for (const change of [{ phase: 'other' }, { phase: undefined }, { step: 'edit' }, { mode: 'other' }, { extra: true }, { binding: { ...operation.binding, contentUrl: url + '&e=T' } }]) expect(validateRecordEditSaveNative({ ...operation, ...change })).toBe(false);
  });
  it('requires an exact matching saved ID and phase-specific outcomes', () => {
    const saved = { kind: operation.kind, leaseId: operation.leaseId, step: 'save', phase: 'execute', outcome: 'saved', recordId: '777' };
    expect(validateRecordEditSaveNativeResult(operation, saved)).toBe(true);
    for (const change of [{ recordId: '888' }, { phase: 'prepare' }, { outcome: 'delegated-unobservable' }, { extra: true }]) expect(validateRecordEditSaveNativeResult(operation, { ...saved, ...change })).toBe(false);
    expect(validateRecordEditSaveNativeResult({ ...operation, phase: 'prepare' }, { kind: operation.kind, leaseId: operation.leaseId, step: 'save', phase: 'prepare', outcome: 'prepared' })).toBe(true);
  });
});
