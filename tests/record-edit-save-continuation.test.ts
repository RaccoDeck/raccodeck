import { describe, expect, it } from 'vitest';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { sha256Hex } from '../src/core/security/hash';
import {
  RecordEditSaveContinuationBroker,
  type RecordEditSaveContinuationInput,
} from '../src/core/write/record-edit-save-continuation';

const now = 1_792_000_000_000;
const pageUrl = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const binding = { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777' };
// Hand-defined serialization of the protected binding. Changing the request's
// identity must not silently reuse this audit's authority.
const hash = `sha256:${sha256Hex('["https://1234.app.netsuite.com","1234","3","salesorder","777"]')}` as const;
const intent = createHighRiskAuditEntryV2({
  actionId: 'record-edit-and-save', featureId: 'save-and-edit-button', operation: 'recordEditAndSave',
  pageUrl, targetUrl: pageUrl, target: 'current-record', role: '3', riskLevel: 'write',
  status: 'delegation-authorized', timestamp: new Date(now).toISOString(),
  result: 'Synthetic intent; no business effect executed.',
  safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
    payload: { hash, marker: 'record-edit-and-save' } },
});
const input: RecordEditSaveContinuationInput = {
  auditId: intent.id, binding, pageUrl, tabId: 12, frameId: 0,
};
function setup() {
  let enabled = true;
  let audit = intent;
  const broker = new RecordEditSaveContinuationBroker({
    now: () => now,
    readAuthority: async () => ({ enabled, intent: audit }),
  });
  return { broker, disable: () => { enabled = false; broker.revoke(); },
    enable: () => { enabled = true; }, replaceAudit: (value: typeof intent) => { audit = value; } };
}

describe('extension-owned Edit/Save continuation authority', () => {
  it('preserves the expected edit navigation, ignores another tab and revokes a departure irreversibly', async () => {
    const { broker } = setup(), grant = (await broker.prepare(input))!;
    await broker.authorizeNative(grant.token, 'edit', input); await broker.acknowledgeEdit(grant.token, input);
    const edit = { ...input, pageUrl: pageUrl + '&e=T' };
    broker.observeNavigation(input.tabId + 1, pageUrl.replace('777', '888'));
    broker.observeNavigation(input.tabId, edit.pageUrl);
    expect(await broker.ready(grant.token, edit)).toBe(true);
    broker.observeNavigation(input.tabId, pageUrl.replace('777', '888'));
    broker.observeNavigation(input.tabId, edit.pageUrl);
    expect(await broker.ready(grant.token, edit)).toBe(false);
  });
  it('revokes a return to view after entering edit, including a claim before a navigation notification', async () => {
    const { broker } = setup(), grant = (await broker.prepare(input))!;
    await broker.authorizeNative(grant.token, 'edit', input); await broker.acknowledgeEdit(grant.token, input);
    broker.observeNavigation(input.tabId, pageUrl + '&e=T');
    expect(await broker.claim(grant.token, input)).toBe(false);
    expect(await broker.claim(grant.token, { ...input, pageUrl: pageUrl + '&e=T' })).toBe(false);
  });
  it.each([pageUrl.replace('777', '888'), pageUrl + '&cf=42', pageUrl + '#other-context'])('retires a valid token when verification observes another route %s, without a browser event', async otherRoute => {
    const { broker } = setup(), grant = (await broker.prepare(input))!;
    expect(await broker.verify(grant.token, { ...input, pageUrl: otherRoute })).toBe(false);
    expect(await broker.verify(grant.token, input)).toBe(false);
  });
  it('requires a real Edit acknowledgement before making its Save continuation ready', async () => {
    const { broker } = setup(); const grant = (await broker.prepare(input))!;
    expect(await broker.authorizeNative(grant.token, 'edit', input)).toBe(true);
    expect(await broker.authorizeNative(grant.token, 'edit', input)).toBe(false);
    expect(await broker.ready(grant.token, input)).toBe(false);
    expect(await broker.claim(grant.token, input)).toBe(false);
    expect(await broker.acknowledgeEdit(grant.token, input)).toBe(true);
    expect(await broker.ready(grant.token, input)).toBe(true);
    expect(await broker.authorizeNative(grant.token, 'save', input)).toBe(true);
    expect(await broker.authorizeNative(grant.token, 'save', input)).toBe(false);
  });
  it('never acknowledges an undispatched or revoked Edit', async () => {
    const { broker, disable, enable } = setup(); const grant = (await broker.prepare(input))!;
    expect(await broker.acknowledgeEdit(grant.token, input)).toBe(false);
    expect(await broker.authorizeNative(grant.token, 'edit', input)).toBe(true);
    disable(); enable();
    expect(await broker.acknowledgeEdit(grant.token, input)).toBe(false);
    expect(await broker.ready(grant.token, input)).toBe(false);
  });
  it('checks the initial permission without consuming the cross-navigation continuation', async () => {
    const { broker } = setup();
    const grant = await broker.prepare(input);
    expect(grant).toBeDefined();
    expect(await broker.verify(grant!.token, input)).toBe(true);
    expect(await broker.claim(grant!.token, input)).toBe(true);
  });
  it('requires durable delegation before either native action', async () => {
    const { broker, replaceAudit } = setup();
    replaceAudit({ ...intent, status: 'intent-recorded' });
    const grant = await broker.prepare(input);
    expect(grant).toBeDefined();
    expect(await broker.verify(grant!.token, input)).toBe(false);
    expect(await broker.claim(grant!.token, input)).toBe(false);
  });
  it('does not let a caller mutate identity across the authority await', async () => {
    let release: Function = () => undefined;
    const mutable = structuredClone(input);
    const broker = new RecordEditSaveContinuationBroker({ now: () => now,
      readAuthority: () => new Promise(resolve => { release = resolve; }) });
    const pending = broker.prepare(mutable);
    mutable.binding.recordId = '888';
    release({ enabled: true, intent });
    const grant = await pending;
    expect(grant).toBeDefined();
  });
  it('admits an audited continuation once in the same tab/frame/account/role/record', async () => {
    const { broker } = setup();
    const grant = await broker.prepare(input);
    expect(grant?.token).toMatch(/^[a-f0-9-]{36}$/);
    expect(await broker.claim(grant!.token, input)).toBe(true);
    expect(await broker.claim(grant!.token, input)).toBe(false);
  });

  it.each([
    { tabId: 13 }, { frameId: 2 },
    { binding: { ...binding, roleId: '9' } },
    { binding: { ...binding, accountId: 'other' } },
    { binding: { ...binding, recordType: 'customer' } },
    { binding: { ...binding, recordId: '888' } },
    { pageUrl: 'https://other.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777' },
  ])('rejects another continuation scope: %j', async (change) => {
    const { broker } = setup();
    const grant = await broker.prepare(input);
    expect(grant).toBeDefined();
    expect(await broker.claim(grant!.token, { ...input, ...change })).toBe(false);
  });

  it('does not revive old authority after disable then re-enable', async () => {
    const { broker, disable, enable } = setup();
    const grant = await broker.prepare(input);
    disable(); enable();
    expect(await broker.claim(grant!.token, input)).toBe(false);
  });

  it('does not revive a page marker after a background restart', async () => {
    const { broker } = setup();
    const grant = await broker.prepare(input);
    const restarted = setup().broker;
    expect(await restarted.claim(grant!.token, input)).toBe(false);
  });

  it('rejects a disabled owner before preparing', async () => {
    const { broker, disable } = setup(); disable();
    expect(await broker.prepare(input)).toBeUndefined();
  });

  it.each(['unknown', '', 'custom-role'])('rejects unknown or non-runtime role identity %j', async (roleId) => {
    expect(await setup().broker.prepare({ ...input, binding: { ...binding, roleId } })).toBeUndefined();
  });

  it('requires the exact durable intent, not an arbitrary existing audit entry', async () => {
    const { broker, replaceAudit } = setup();
    replaceAudit({ ...intent, operation: 'recordSaveAndEdit' });
    expect(await broker.prepare(input)).toBeUndefined();
  });

  it('requires a matching payload hash and nonterminal intent', async () => {
    const { broker, replaceAudit } = setup();
    replaceAudit({ ...intent, status: 'success' });
    expect(await broker.prepare(input)).toBeUndefined();
    replaceAudit({ ...intent, safeguards: { ...intent.safeguards,
      payload: { ...intent.safeguards.payload, hash: `sha256:${'0'.repeat(64)}` } } });
    expect(await broker.prepare(input)).toBeUndefined();
  });

  it('revokes a prepare still waiting on authority when disable/re-enable occurs', async () => {
    let resolve!: (value: { enabled: boolean; intent: typeof intent }) => void;
    const authority = new Promise<{ enabled: boolean; intent: typeof intent }>(done => { resolve = done; });
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => authority });
    const preparing = broker.prepare(input);
    broker.revoke();
    resolve({ enabled: true, intent });
    expect(await preparing).toBeUndefined();
  });

  it('revokes a claim waiting on a fresh audit read', async () => {
    let resolve!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let reads = 0;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => {
      if (++reads === 1) return Promise.resolve({ enabled: true, intent });
      return new Promise(done => { resolve = done; });
    } });
    const grant = await broker.prepare(input);
    const claiming = broker.claim(grant!.token, input);
    broker.revoke(); resolve({ enabled: true, intent });
    expect(await claiming).toBe(false);
  });

  it('bounds authority by the original intent time rather than extending it at claim', async () => {
    let time = now;
    const broker = new RecordEditSaveContinuationBroker({ now: () => time,
      readAuthority: async () => ({ enabled: true, intent }) });
    const grant = await broker.prepare(input);
    time += 60_001;
    expect(await broker.claim(grant!.token, input)).toBe(false);
  });

  it('retains only the newest explicit flow for a given frame', async () => {
    const { broker } = setup();
    const first = await broker.prepare(input), second = await broker.prepare(input);
    expect(await broker.claim(first!.token, input)).toBe(false);
    expect(await broker.claim(second!.token, input)).toBe(true);
  });
});
