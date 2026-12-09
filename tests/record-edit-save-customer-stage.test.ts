import { describe, expect, it } from 'vitest';
import { sameRecordActionRoute } from '../src/core/netsuite/record-action-route';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { sha256Hex } from '../src/core/security/hash';
import { RecordEditSaveContinuationBroker, type RecordEditSaveContinuationInput } from '../src/core/write/record-edit-save-continuation';

const now = 1_792_000_000_000;
const view = 'https://1234.app.netsuite.com/app/common/entity/custjob.nl?id=777';
const edit = view + '&e=T&stage=Customer';
const identity = { accountId: '1234', roleId: '3', recordType: 'customer', recordId: '777' };
const originalRuntime = '00000000-0000-4000-8000-000000000001';
const freshRuntime = '00000000-0000-4000-8000-000000000002';

describe('narrow typed Customer route comparison', () => {
  it('recognizes only a candidate continuation with the bound Customer type and ID', () => {
    expect(sameRecordActionRoute(view, edit, identity)).toBe(true);
    expect(sameRecordActionRoute(view, edit)).toBe(false);
    expect(sameRecordActionRoute(view, edit, { ...identity, recordType: 'vendor' })).toBe(false);
    expect(sameRecordActionRoute(view, edit, { ...identity, recordId: '888' })).toBe(false);
  });
  it.each([
    [view + '&stage=Lead', edit], [view + '&stage=Prospect', edit], [view + '&stage=', edit],
    [view + '&stage=Customer&stage=Customer', edit],
    [view, edit.replace('stage=Customer', 'stage=Lead')],
    [view, edit.replace('stage=Customer', 'stage=Prospect')],
    [view, edit.replace('stage=Customer', 'stage=customer')],
    [view, edit.replace('stage=Customer', 'stage=')],
    [view, edit + '&stage=Customer'], [view, edit + '&stage=Lead'],
    [view + '&id=777', edit], [view, edit + '&id=777'],
    [view.replace('id=777', ''), edit], [view, edit.replace('777', '888')],
    [view, edit.replace('1234.app', '5678.app')],
    [view, edit + '#changed'], [view, edit + '&cf=42'],
    [view + '&e=T', edit], [view, edit.replace('&e=T', '')],
    [view.replace('custjob.nl', 'vendor.nl'), edit.replace('custjob.nl', 'vendor.nl')],
    [view, edit.replace('/entity/custjob.nl', '/entity/edit/custjob.nl')],
    [view.replace('/app/', '/next/app/'), edit.replace('/app/', '/next/app/')],
  ])('keeps the typed exception closed for %s -> %s', (before, after) => {
    expect(sameRecordActionRoute(before, after, identity)).toBe(false);
  });
  it('keeps existing strict equivalence for unchanged stage, ordering, return context and Next paths', () => {
    const next = view.replace('/app/', '/next/app/') + '&stage=Customer';
    expect(sameRecordActionRoute(view + '&stage=Customer', edit, identity)).toBe(true);
    expect(sameRecordActionRoute(view + '&stage=Customer', edit.replace('?id=777&e=T', '?e=T&id=777') + '&whence=return', identity)).toBe(true);
    expect(sameRecordActionRoute(next, next + '&e=T', identity)).toBe(true);
  });
});

function setup(sourceUrl = view, destinationUrl = edit) {
  let clock = now;
  const audit = createHighRiskAuditEntryV2({
    actionId: 'record-edit-and-save', featureId: 'save-and-edit-button', operation: 'recordEditAndSave',
    pageUrl: sourceUrl, targetUrl: sourceUrl, target: 'current-record', role: '3', riskLevel: 'write',
    status: 'delegation-authorized', timestamp: new Date(now).toISOString(), result: 'Synthetic Customer intent.',
    safeguards: { backup: { state: 'not-created', hash: 'not-applicable' }, dryRun: false,
      payload: { marker: 'record-edit-and-save',
        hash: `sha256:${sha256Hex('["https://1234.app.netsuite.com","1234","3","customer","777"]')}` } },
  });
  const broker = new RecordEditSaveContinuationBroker({ now: () => clock,
    readAuthority: async () => ({ enabled: true, intent: audit }) });
  const source: RecordEditSaveContinuationInput = { auditId: audit.id, binding: { ...identity }, pageUrl: sourceUrl,
    contentUrl: sourceUrl, tabId: 12, frameId: 0, registered: true, runtimeId: originalRuntime, documentId: 'customer-view' };
  const destination: RecordEditSaveContinuationInput = { ...source, binding: { ...identity }, pageUrl: destinationUrl,
    contentUrl: destinationUrl, runtimeId: freshRuntime, documentId: 'customer-edit' };
  async function beginEdit(lost = false) {
    const grant = (await broker.prepare(source))!;
    expect(grant).toBeDefined();
    expect(await broker.authorizeNative(grant.token, 'edit', source)).toBe(true);
    expect(broker.engageEdit(grant.token, source)).toBe(true);
    if (lost) broker.loseEditTransport(grant.token);
    else expect(await broker.acknowledgeEdit(grant.token, source)).toBe(true);
    return grant;
  }
  return { broker, source, destination, beginEdit, setClock: (value: number) => { clock = value; } };
}

describe('Customer stage route continuity with the real grant broker', () => {
  it('keeps the untyped route comparison strict', () => {
    expect(sameRecordActionRoute(view, edit)).toBe(false);
    expect(sameRecordActionRoute(view + '&stage=Customer', edit)).toBe(true);
  });
  it('preserves an acknowledged Customer grant across the known stage addition and consumes Save once', async () => {
    const { broker, destination, beginEdit } = setup();
    const grant = await beginEdit();
    broker.observeNavigation(destination.tabId, destination.pageUrl);
    expect(await broker.ready(grant.token, destination)).toBe(true);
    expect(await broker.verify(grant.token, destination)).toBe(true);
    expect(await broker.claim(grant.token, destination)).toBe(true);
    expect(await broker.status(grant.token, destination)).toBe('save-claimed');
    expect(await broker.claim(grant.token, destination)).toBe(false);
    expect(grant.expiresAt).toBe(now + 60_000);
  });
  it('recovers a lost Edit reply only in the newly registered Customer Document', async () => {
    const { broker, source, destination, beginEdit } = setup();
    const grant = await beginEdit(true);
    broker.observeNavigation(destination.tabId, destination.pageUrl);
    expect(await broker.ready(grant.token, { ...destination, runtimeId: source.runtimeId, documentId: source.documentId })).toBe(false);
    expect(await broker.ready(grant.token, { ...destination, registered: false })).toBe(false);
    expect(await broker.ready(grant.token, destination)).toBe(true);
    expect(await broker.claim(grant.token, destination)).toBe(true);
    expect(await broker.status(grant.token, destination)).toBe('save-claimed-transition');
    expect(await broker.claim(grant.token, destination)).toBe(false);
  });
  it('does not extend the Customer stage exception to an unobserved Next route', async () => {
    const { broker, destination, beginEdit } = setup(view.replace('/app/', '/next/app/'), edit.replace('/app/', '/next/app/'));
    const grant = await beginEdit();
    broker.observeNavigation(destination.tabId, destination.pageUrl);
    expect(await broker.ready(grant.token, destination)).toBe(false);
    expect(await broker.claim(grant.token, destination)).toBe(false);
  });
  it.each(['Lead', 'Prospect', '', 'Customer&stage=Customer'])(
    'does not replace an existing or ambiguous source stage %s with Customer', async stage => {
      const { broker, destination, beginEdit } = setup(view + '&stage=' + stage);
      const grant = await beginEdit();
      broker.observeNavigation(destination.tabId, destination.pageUrl);
      expect(await broker.ready(grant.token, destination)).toBe(false);
      expect(await broker.claim(grant.token, destination)).toBe(false);
    },
  );
  it.each(['expiry', 'revocation', 'restart', 'returned-view'] as const)('never revives Customer authority after %s', async change => {
    const { broker, source, destination, beginEdit, setClock } = setup();
    const grant = await beginEdit();
    broker.observeNavigation(destination.tabId, destination.pageUrl);
    if (change === 'expiry') setClock(grant.expiresAt);
    if (change === 'revocation') broker.revoke();
    if (change === 'returned-view') broker.observeNavigation(source.tabId, view);
    const owner = change === 'restart' ? setup().broker : broker;
    expect(await owner.ready(grant.token, destination)).toBe(false);
    expect(await owner.claim(grant.token, destination)).toBe(false);
  });
  it.each([
    { tabId: 13 }, { frameId: 1 },
    { binding: { ...identity, roleId: '9' } },
    { binding: { ...identity, recordType: 'vendor' } },
    { binding: { ...identity, recordId: '888' }, pageUrl: edit.replace('777', '888') },
    { binding: { ...identity, accountId: '5678' }, pageUrl: edit.replace('1234.app', '5678.app') },
  ])('refuses a different identity or sender scope %j', async change => {
    const { broker, destination, beginEdit } = setup();
    const grant = await beginEdit();
    broker.observeNavigation(destination.tabId, destination.pageUrl);
    const other = { ...destination, ...change };
    expect(await broker.ready(grant.token, other)).toBe(false);
    expect(await broker.claim(grant.token, other)).toBe(false);
  });
  it.each([
    edit.replace('stage=Customer', 'stage=Lead'), edit.replace('stage=Customer', 'stage=Prospect'),
    edit.replace('stage=Customer', 'stage='), edit.replace('stage=Customer', 'stage=customer'),
    edit + '&stage=Customer', edit + '&id=777', edit.replace('id=777', ''),
    edit + '&cf=42', edit + '#different', edit.replace('custjob.nl', 'vendor.nl'),
    edit.replace('&e=T', ''),
  ])('irreversibly retires the grant for an unexpected stage or route %s', async pageUrl => {
    const { broker, destination, beginEdit } = setup();
    const grant = await beginEdit();
    broker.observeNavigation(destination.tabId, pageUrl);
    broker.observeNavigation(destination.tabId, edit);
    expect(await broker.ready(grant.token, destination)).toBe(false);
    expect(await broker.claim(grant.token, destination)).toBe(false);
  });
});
