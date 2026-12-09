import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fsmMutationPayloadHash, type FsmMutationOperation } from '../src/core/page-bridge/fsm-mutation-contract';
import { sha256AuditHash } from '../src/core/security/hash';
const state = vi.hoisted(() => ({ session: {} as Record<string, unknown>, durable: {} as Record<string, unknown>, acknowledgements: {} as Record<string, unknown>, denied: undefined as string | undefined }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn(async () => ({ ...state.durable, ...state.acknowledgements })), set: vi.fn(async (value: object) => Object.assign(state.durable, value)), remove: vi.fn(async (keys: string | string[]) => { (Array.isArray(keys) ? keys : [keys]).forEach((key) => { delete state.durable[key]; delete state.acknowledgements[key]; }); }) }, session: { get: vi.fn(async (key: string) => ({ [key]: state.session[key] })), set: vi.fn(async (value: object) => Object.assign(state.session, value)), remove: vi.fn(async (key: string) => { delete state.session[key]; }) } } } }));
vi.mock('../src/core/page-bridge/fsm-mutation-authorization', () => ({ getFsmMutationAuthorizationError: vi.fn(async () => state.denied) }));
import { noteFsmMutationCompletion, runSerializedFsmMutation } from '../src/core/page-bridge/fsm-mutation-queue';
import { acknowledgeFsmMutationRecovery } from '../src/core/page-bridge/fsm-mutation-recovery';
function op(operationId = '12345678-1234-4123-8123-123456789abc'): FsmMutationOperation {
  const value: FsmMutationOperation = { kind: 'fsmConfigurationCreateVersion', operationId, context: { accountId: '12345', roleId: '3' }, url: 'https://12345.app.netsuite.com/app/center/card.nl', expected: { id: '7', name: 'Base', externalId: '', isInactive: false, sourceHash: sha256AuditHash('{}') }, source: '{}', version: { name: 'v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7' }, audit: { intentId: 'intent', payloadHash: '' } };
  value.audit.payloadHash = fsmMutationPayloadHash(value); return value;
}
beforeEach(() => { state.session = {}; state.durable = {}; state.acknowledgements = {}; state.denied = undefined; });
describe('FSM per-account background lock', () => {
  function result(operation: FsmMutationOperation, status = 'success', outcome = 'version-created') {
    return { ok: true as const, data: { kind: operation.kind, operationId: operation.operationId, recordId: '7', status, outcome, versionId: '20', observed: [operation.expected, { ...operation.expected, id: '20', name: 'v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7', isInactive: true }], message: 'Verified' } };
  }
  it('does not create an orphan acknowledgement for a preflight-only failure', async () => { await acknowledgeFsmMutationRecovery(op()); expect(Object.keys(state.durable)).toHaveLength(0); });
  it('acknowledges only a matching durable completed receipt', async () => { const operation = op(); await runSerializedFsmMutation(operation, async () => result(operation)); await acknowledgeFsmMutationRecovery(operation); expect(state.durable[`fsmMutationAcknowledgementV1:${operation.operationId}`]).toMatchObject({ operationId: operation.operationId, payloadHash: operation.audit.payloadHash }); });
  async function restartBackground() {
    state.session = {}; vi.resetModules();
    return (await import('../src/core/page-bridge/fsm-mutation-queue')).runSerializedFsmMutation;
  }
  it('retains an uncertain operation across a browser restart and only permits its read-only reconciliation', async () => {
    const operation = op(); await runSerializedFsmMutation(operation, async () => ({ ok: false, error: 'timeout' }));
    const restarted = await restartBackground(); const write = vi.fn();
    await restarted(op('22345678-1234-4123-8123-123456789abc'), write); expect(write).not.toHaveBeenCalled();
    const readOnly = vi.fn(async () => result(operation, 'recovered'));
    expect(await restarted({ ...operation, recoverOnly: true }, readOnly)).toMatchObject({ ok: true, data: { status: 'recovered', outcome: 'version-created' } }); expect(readOnly).toHaveBeenCalledOnce();
  });
  it('retains completed receipts across browser restart when host audit finalization still needs recovery', async () => {
    const operation = op(); await runSerializedFsmMutation(operation, async () => result(operation));
    const restarted = await restartBackground();
    expect(await restarted({ ...operation, recoverOnly: true }, async () => result(operation, 'recovered'))).toMatchObject({ ok: true, data: { status: 'recovered' } });
  });
  it('keeps unchanged uncertain state unknown after browser restart', async () => {
    const operation = op(); await runSerializedFsmMutation(operation, async () => ({ ok: false, error: 'timeout' }));
    const restarted = await restartBackground();
    expect(await restarted({ ...operation, recoverOnly: true }, async () => result(operation, 'recovered', 'unchanged'))).toMatchObject({ ok: true, data: { status: 'unknown', outcome: 'unknown' } });
  });
  it('allows read-only recovery from its bounded completion receipt after successful dispatch', async () => { const operation = op(); await runSerializedFsmMutation(operation, async () => result(operation)); expect(Object.keys(state.durable)).toEqual(['fsmMutationReceiptsV1:12345']); const recovery = vi.fn(async () => result(operation, 'recovered')); expect((await runSerializedFsmMutation({ ...operation, recoverOnly: true }, recovery)).ok).toBe(true); expect(recovery).toHaveBeenCalledOnce(); });
  it('retains A recovery when another tab completes B for the same account', async () => { const first = op(); const second = op('22345678-1234-4123-8123-123456789abc'); await runSerializedFsmMutation(first, async () => result(first)); await runSerializedFsmMutation(second, async () => result(second)); const recovery = vi.fn(async () => result(first, 'recovered')); await runSerializedFsmMutation({ ...first, recoverOnly: true }, recovery); expect(recovery).toHaveBeenCalledOnce(); expect(state.durable['fsmMutationReceiptsV1:12345']).toHaveLength(2); });
  it('consumes matching acknowledgements without releasing an active unknown lock', async () => { const first = op(); await runSerializedFsmMutation(first, async () => result(first)); state.acknowledgements[`fsmMutationAcknowledgementV1:${first.operationId}`] = { operationId: first.operationId, payloadHash: first.audit.payloadHash, intentId: first.audit.intentId, accountId: '12345' }; const second = op('22345678-1234-4123-8123-123456789abc'); await runSerializedFsmMutation(second, async () => ({ ok: false, error: 'timeout' })); expect(state.durable['fsmMutationReceiptsV1:12345']).toHaveLength(0); expect(Object.keys(state.acknowledgements)).toHaveLength(0); state.acknowledgements[`fsmMutationAcknowledgementV1:${second.operationId}`] = { operationId: second.operationId, payloadHash: second.audit.payloadHash, intentId: second.audit.intentId, accountId: '12345' }; const run = vi.fn(); await runSerializedFsmMutation(first, run); expect(run).not.toHaveBeenCalled(); expect(state.durable['fsmMutationLockV1:12345']).toBeDefined(); });
  it('keeps unknown transport locked when recovery only observes the old value', async () => { const operation = op(); await runSerializedFsmMutation(operation, async () => ({ ok: false, error: 'timeout' })); const recovered = await runSerializedFsmMutation({ ...operation, recoverOnly: true }, async () => result(operation, 'recovered', 'unchanged')); expect(recovered).toMatchObject({ ok: true, data: { status: 'unknown' } }); expect(Object.keys(state.durable)).toContain('fsmMutationLockV1:12345'); });
  it('can resolve unchanged state after a structured completed partial outcome', async () => { const operation = op(); await runSerializedFsmMutation(operation, async () => result(operation, 'partial', 'unknown')); const recovered = await runSerializedFsmMutation({ ...operation, recoverOnly: true }, async () => result(operation, 'recovered', 'unchanged')); expect(recovered).toMatchObject({ ok: true, data: { status: 'recovered', outcome: 'unchanged' } }); expect(Object.keys(state.durable)).not.toContain('fsmMutationLockV1:12345'); });
  it('allows reconciliation after a late validated response proves the timed-out execution finished', async () => { const operation = op(); await runSerializedFsmMutation(operation, async () => ({ ok: false, error: 'timeout' })); await noteFsmMutationCompletion(operation, result(operation, 'partial', 'unknown')); const recovered = await runSerializedFsmMutation({ ...operation, recoverOnly: true }, async () => result(operation, 'recovered', 'unchanged')); expect(recovered).toMatchObject({ ok: true, data: { status: 'recovered', outcome: 'unchanged' } }); });
  it('holds an unknown outcome across tabs and allows only matching read-only recovery', async () => {
    const first = op(); const run = vi.fn(async () => ({ ok: false as const, error: 'transport timeout' })); await runSerializedFsmMutation(first, run);
    expect(Object.keys(state.durable)).toHaveLength(1);
    expect(await runSerializedFsmMutation(op('22345678-1234-4123-8123-123456789abc'), run)).toMatchObject({ ok: true, data: { status: 'blocked', outcome: 'unchanged' } }); expect(run).toHaveBeenCalledTimes(1);
    await runSerializedFsmMutation({ ...first, recoverOnly: true }, run); expect(run).toHaveBeenCalledTimes(2);
  });
  it('serializes concurrent requests for the same account', async () => {
    let finish!: (value: any) => void; const first = runSerializedFsmMutation(op(), () => new Promise((resolve) => { finish = resolve; }));
    await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
    const secondRun = vi.fn(async () => ({ ok: false as const, error: 'should not execute' })); const second = runSerializedFsmMutation(op('22345678-1234-4123-8123-123456789abc'), secondRun);
    expect(secondRun).not.toHaveBeenCalled(); finish({ ok: false, error: 'timeout' }); await first; await second; expect(secondRun).not.toHaveBeenCalled();
  });
  it('blocks unaudited work before persisting or executing', async () => { state.denied = 'audit unavailable'; const run = vi.fn(); expect(await runSerializedFsmMutation(op(), run)).toMatchObject({ ok: true, data: { status: 'blocked', outcome: 'unchanged' } }); expect(run).not.toHaveBeenCalled(); expect(Object.keys(state.durable)).toHaveLength(0); });
  it('rejects recovery without a retained matching operation', async () => { const run = vi.fn(); expect((await runSerializedFsmMutation({ ...op(), recoverOnly: true }, run)).ok).toBe(false); expect(run).not.toHaveBeenCalled(); });
});
