import { describe, expect, it } from 'vitest';
import { RecordEditSaveContinuationBroker, recordEditSaveBindingHash } from '../src/core/write/record-edit-save-continuation';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';

const now = 1_792_000_000_000;
const pageUrl = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const binding = { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777' };
const intent = createHighRiskAuditEntryV2({ actionId: 'record-edit-and-save', featureId: 'save-and-edit-button',
  operation: 'recordEditAndSave', pageUrl, targetUrl: pageUrl, target: 'current-record', role: '3', riskLevel: 'write',
  status: 'delegation-authorized', timestamp: new Date(now).toISOString(), result: 'Synthetic broker authority.',
  safeguards: { backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
    payload: { marker: 'record-edit-and-save', hash: recordEditSaveBindingHash(binding, pageUrl) } } });
const original = { auditId: intent.id, binding, pageUrl, tabId: 7, frameId: 0,
  documentId: 'old-document', runtimeId: 'old-private-generation', registered: true, contentUrl: pageUrl };
const fresh = { ...original, documentId: 'new-document', runtimeId: 'new-private-generation',
  pageUrl: pageUrl + '&e=T', contentUrl: pageUrl + '&e=T' };
function setup() { return new RecordEditSaveContinuationBroker({ now: () => now,
  readAuthority: async () => ({ enabled: true, intent }) }); }

describe('conditional native Edit transition authority', () => {
  it('does not authorize a native deadline beyond the original intent deadline', async () => {
    let time = now;
    const broker = new RecordEditSaveContinuationBroker({ now: () => time, readAuthority: async () => ({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original); broker.loseEditTransport(grant.token);
    time += 59_000;
    expect(await broker.authorizeNative(grant.token, 'save', { ...fresh, dispatchExpiresAt: now + 64_000 })).toBe(false);
  });
  it('cannot engage transport while Edit authority is still awaiting validation', async () => {
    let release!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let reads = 0;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => ++reads === 2
      ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    const authorizing = broker.authorizeNative(grant.token, 'edit', original);
    expect(broker.engageEdit(grant.token, original)).toBe(false);
    release({ enabled: true, intent }); expect(await authorizing).toBe(true);
    expect(broker.engageEdit(grant.token, original)).toBe(true);
  });
  it('separates reservation, engaged pending, transport loss and acknowledgement', async () => {
    const broker = setup(), grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original);
    expect(await broker.status(grant.token, original)).toBe('edit-not-engaged');
    broker.loseEditTransport(grant.token);
    expect(await broker.ready(grant.token, fresh)).toBe(false);
    expect(broker.engageEdit(grant.token, original)).toBe(true);
    expect(await broker.ready(grant.token, fresh)).toBe(false);
    broker.loseEditTransport(grant.token);
    expect(await broker.status(grant.token, fresh)).toBe('recovery-eligible');
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(true);
    expect(broker.consumedMode(grant.token)).toBe('native-edit-transition');
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    expect(await broker.acknowledgeEdit(grant.token, original)).toBe(false);
  });
  it.each([
    { documentId: original.documentId }, { runtimeId: original.runtimeId }, { registered: false },
    { documentId: undefined }, { runtimeId: undefined }, { contentUrl: pageUrl + '&e=T&iframe=T' },
    { pageUrl, contentUrl: pageUrl },
  ])('refuses unproved document recovery %j', async change => {
    const broker = setup(), grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original);
    broker.loseEditTransport(grant.token);
    expect(await broker.ready(grant.token, { ...fresh, ...change })).toBe(false);
    expect(await broker.authorizeNative(grant.token, 'save', { ...fresh, ...change })).toBe(false);
  });
  it('keeps known negative and revoked attempts closed', async () => {
    for (const revoke of [false, true]) {
      const broker = setup(), grant = (await broker.prepare(original))!;
      await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original);
      if (revoke) broker.revoke(); else broker.closeEdit(grant.token);
      broker.loseEditTransport(grant.token);
      expect(await broker.ready(grant.token, fresh)).toBe(false);
      expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    }
  });
  it('models absent browser IDs using distinct trusted private generations (broker input only)', async () => {
    const broker = setup(), old = { ...original, documentId: undefined }, next = { ...fresh, documentId: undefined };
    const grant = (await broker.prepare(old))!;
    await broker.authorizeNative(grant.token, 'edit', old); broker.engageEdit(grant.token, old);
    broker.loseEditTransport(grant.token);
    expect(await broker.authorizeNative(grant.token, 'save', next)).toBe(true);
  });
  it.each([
    { tabId: 8 }, { frameId: 1 }, { pageUrl: pageUrl + '&e=T&cf=42', contentUrl: pageUrl + '&e=T&cf=42' },
    { pageUrl: pageUrl + '&e=T#other', contentUrl: pageUrl + '&e=T#other' },
    { binding: { ...binding, recordId: '888' } }, { binding: { ...binding, roleId: '9' } },
    { binding: { ...binding, accountId: '5678' }, pageUrl: fresh.pageUrl.replace('1234.app', '5678.app'),
      contentUrl: fresh.pageUrl.replace('1234.app', '5678.app') }, { binding: { ...binding, recordType: 'customer' } },
  ])('does not expand the original recovery authority %j', async change => {
    const broker = setup(), grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original);
    broker.loseEditTransport(grant.token);
    expect(await broker.authorizeNative(grant.token, 'save', { ...fresh, ...change })).toBe(false);
    expect(broker.consumedMode(grant.token)).toBeUndefined();
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
  });
  it('rechecks revision after recovery authority await and consumes concurrent claims before await', async () => {
    let release!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let suspended = false;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => suspended
      ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original);
    broker.loseEditTransport(grant.token); suspended = true;
    const claiming = broker.authorizeNative(grant.token, 'save', fresh);
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    broker.revoke(); release({ enabled: true, intent });
    expect(await claiming).toBe(false); expect(broker.consumedMode(grant.token)).toBeUndefined();
  });
  it.each(['cancel', 'departure-return'] as const)('revokes an in-flight recovery claim during authority await: %s', async cause => {
    let release!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let suspended = false;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => suspended
      ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original); broker.loseEditTransport(grant.token);
    suspended = true;
    const claiming = broker.authorizeNative(grant.token, 'save', fresh);
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    if (cause === 'cancel') broker.cancel(grant.token, original);
    else { broker.observeNavigation(7, pageUrl.replace('777', '888')); broker.observeNavigation(7, fresh.pageUrl); }
    release({ enabled: true, intent });
    expect(await claiming).toBe(false); expect(broker.consumedMode(grant.token)).toBeUndefined();
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    expect(await broker.status(grant.token, fresh)).toBe('closed');
  });
  it('keeps a replacement owner when an old in-flight claim is cancelled and later returns', async () => {
    let release!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let suspended = false;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => suspended
      ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ enabled: true, intent }) });
    const old = (await broker.prepare(original))!;
    suspended = true; const claiming = broker.claim(old.token, original);
    suspended = false; const replacement = (await broker.prepare(original))!;
    broker.cancel(old.token, original); release({ enabled: true, intent });
    expect(await claiming).toBe(false);
    expect(await broker.claim(replacement.token, original)).toBe(true);
    expect(broker.cancel(old.token, original)).toBe(false);
  });
  it('rejects cancellation from another frame and never cancels a completed claim', async () => {
    let release!: (value: { enabled: boolean; intent: typeof intent }) => void;
    let suspended = false;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => suspended
      ? new Promise(resolve => { release = resolve; }) : Promise.resolve({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    suspended = true; const claiming = broker.claim(grant.token, original);
    expect(broker.cancel(grant.token, { ...original, frameId: 1 })).toBe(false);
    release({ enabled: true, intent }); expect(await claiming).toBe(true);
    expect(broker.cancel(grant.token, original)).toBe(false);
    expect(broker.consumedMode(grant.token)).toBe('ordinary');
  });
  it.each(['in-flight', 'authorized'] as const)('reconciles status across consumption during its authority await: %s', async phase => {
    const releases: Array<() => void> = [];
    let suspended = false;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: () => suspended
      ? new Promise(resolve => { releases.push(() => resolve({ enabled: true, intent })); }) : Promise.resolve({ enabled: true, intent }) });
    const grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original); broker.loseEditTransport(grant.token);
    suspended = true;
    const status = broker.status(grant.token, original);
    const claiming = broker.authorizeNative(grant.token, 'save', fresh);
    expect(releases).toHaveLength(2);
    if (phase === 'authorized') { releases[1](); expect(await claiming).toBe(true); }
    releases[0]();
    expect(await status).toBe('save-claimed-transition');
    if (phase === 'in-flight') { releases[1](); expect(await claiming).toBe(true); }
    expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
    expect(broker.cancel(grant.token, original)).toBe(false);
    expect(broker.consumedMode(grant.token)).toBe('native-edit-transition');
  });
  it.each(['cancel', 'departure-return', 'revoke', 'expiry', 'replacement-owner', 'denied-claim'] as const)(
    'keeps genuine closure during an overlapping status/claim: %s', async cause => {
      const releases: Array<() => void> = [];
      let suspended = false, time = now, enabled = true;
      const broker = new RecordEditSaveContinuationBroker({ now: () => time, readAuthority: () => suspended
        ? new Promise(resolve => { releases.push(() => resolve({ enabled, intent })); }) : Promise.resolve({ enabled, intent }) });
      const grant = (await broker.prepare(original))!;
      await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original); broker.loseEditTransport(grant.token);
      suspended = true;
      const status = broker.status(grant.token, original);
      const claiming = broker.authorizeNative(grant.token, 'save', fresh);
      let replacement: Awaited<ReturnType<typeof broker.prepare>>;
      if (cause === 'cancel') broker.cancel(grant.token, original);
      if (cause === 'departure-return') { broker.observeNavigation(7, pageUrl.replace('777', '888')); broker.observeNavigation(7, fresh.pageUrl); }
      if (cause === 'revoke') broker.revoke();
      if (cause === 'expiry') time += 60_000;
      if (cause === 'replacement-owner') { suspended = false; replacement = await broker.prepare(original); }
      if (cause === 'denied-claim') { enabled = false; releases[1](); expect(await claiming).toBe(false); }
      releases[0](); expect(await status).toBe('closed');
      if (cause !== 'denied-claim') { releases[1](); expect(await claiming).toBe(false); }
      expect(broker.consumedMode(grant.token)).toBeUndefined();
      expect(await broker.authorizeNative(grant.token, 'save', fresh)).toBe(false);
      if (replacement) expect(await broker.claim(replacement.token, original)).toBe(true);
    });
  it.each([
    { tabId: 8 }, { frameId: 1 }, { auditId: 'different-audit' },
    { binding: { ...binding, roleId: '9' } }, { binding: { ...binding, recordId: '888' } },
    { pageUrl: pageUrl + '&cf=42' },
  ])('does not disclose a consumed status to a different identity or route %j', async change => {
    const broker = setup(), grant = (await broker.prepare(original))!;
    expect(await broker.claim(grant.token, original)).toBe(true);
    expect(await broker.status(grant.token, { ...original, ...change })).toBe('closed');
    expect(await broker.status(grant.token, original)).toBe('save-claimed');
    expect(broker.cancel(grant.token, original)).toBe(false);
  });
  it('preserves completed-claim status when a replacement owner is prepared', async () => {
    const broker = setup(), grant = (await broker.prepare(original))!;
    expect(await broker.claim(grant.token, original)).toBe(true);
    const replacement = (await broker.prepare(original))!;
    expect(await broker.status(grant.token, original)).toBe('save-claimed');
    expect(broker.cancel(grant.token, original)).toBe(false);
    expect(await broker.claim(replacement.token, original)).toBe(true);
  });
  it.each(['expiry', 'terminal-audit', 'departure', 'cancel', 'restart'] as const)('does not recover after %s', async cause => {
    let time = now, audit = intent;
    const broker = new RecordEditSaveContinuationBroker({ now: () => time, readAuthority: async () => ({ enabled: true, intent: audit }) });
    const grant = (await broker.prepare(original))!;
    await broker.authorizeNative(grant.token, 'edit', original); broker.engageEdit(grant.token, original);
    broker.loseEditTransport(grant.token);
    if (cause === 'expiry') time += 60_001;
    if (cause === 'terminal-audit') audit = { ...intent, status: 'delegated-unobservable' };
    if (cause === 'departure') { broker.observeNavigation(7, pageUrl.replace('777', '888')); broker.observeNavigation(7, fresh.pageUrl); }
    if (cause === 'cancel') broker.cancel(grant.token, original);
    expect(await (cause === 'restart' ? setup() : broker).authorizeNative(grant.token, 'save', fresh)).toBe(false);
  });
  it('cannot engage another target, repeat Edit, or convert a known authorization failure to transport loss', async () => {
    let enabled = true;
    const broker = new RecordEditSaveContinuationBroker({ now: () => now, readAuthority: async () => ({ enabled, intent }) });
    const grant = (await broker.prepare(original))!;
    expect(await broker.authorizeNative(grant.token, 'edit', original)).toBe(true);
    expect(broker.engageEdit(grant.token, { ...original, binding: { ...binding, roleId: '9' } })).toBe(false);
    expect(await broker.authorizeNative(grant.token, 'edit', original)).toBe(false);
    broker.closeEdit(grant.token);
    const next = (await broker.prepare(original))!; enabled = false;
    expect(await broker.authorizeNative(next.token, 'edit', original)).toBe(false);
    enabled = true;
    expect(broker.engageEdit(next.token, original)).toBe(false);
    broker.loseEditTransport(next.token);
    expect(await broker.authorizeNative(next.token, 'save', fresh)).toBe(false);
  });
});
