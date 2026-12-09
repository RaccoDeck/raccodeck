import { describe, expect, it, vi } from 'vitest';
const mock = vi.hoisted(() => ({
  get: vi.fn(), addListener: vi.fn(),
}));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'extension-fixture' },
  tabs: { onUpdated: { addListener: vi.fn() } },
  storage: { local: { get: mock.get }, onChanged: { addListener: mock.addListener } } } }));
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { sha256Hex } from '../src/core/security/hash';
import { RECORD_EDIT_SAVE_CONTINUATION, isRecordEditSaveContinuationRequest,
  isRecordEditSaveContinuationResponse } from '../src/core/messaging/record-edit-save-continuation';
import { runRecordEditSaveContinuationInBackground } from '../src/core/write/record-edit-save-continuation-background';
import { RecordEditSaveContinuationBroker } from '../src/core/write/record-edit-save-continuation';

const pageUrl = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const binding = { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777' };
const sender = { id: 'extension-fixture', url: pageUrl, tab: { id: 10 }, frameId: 0 };
const request = { type: RECORD_EDIT_SAVE_CONTINUATION, schemaVersion: 1, correlationId: 'synthetic-request',
  operation: 'prepare', pageUrl, auditId: 'synthetic-audit', binding };
function intent() {
  return createHighRiskAuditEntryV2({ id: request.auditId, actionId: 'record-edit-and-save',
    featureId: 'save-and-edit-button', operation: 'recordEditAndSave', pageUrl, targetUrl: pageUrl,
    target: 'current-record', role: '3', riskLevel: 'write', status: 'delegation-authorized',
    result: 'Synthetic test; no native action.', safeguards: {
      backup: { hash: 'not-applicable', state: 'not-created' }, dryRun: false,
      payload: { marker: 'record-edit-and-save',
        hash: `sha256:${sha256Hex('["https://1234.app.netsuite.com","1234","3","salesorder","777"]')}` },
    } });
}
function broker() { return new RecordEditSaveContinuationBroker({
  readAuthority: async () => ({ enabled: true, intent: intent() }),
}); }

describe('Edit/Save typed continuation endpoint', () => {
  it('binds a valid response to the request and actual sender frame', async () => {
    const owner = broker();
    const prepared = await runRecordEditSaveContinuationInBackground(request, sender, owner);
    expect(prepared.ok).toBe(true);
    expect(isRecordEditSaveContinuationResponse(prepared)).toBe(true);
    if (!prepared.ok) return;
    const claimed = await runRecordEditSaveContinuationInBackground({ ...request, operation: 'claim', token: prepared.token }, sender, owner);
    expect(claimed).toMatchObject({ ok: true, claimed: true, correlationId: 'synthetic-request' });
  });

  it.each([
    { id: 'another-extension' }, { frameId: undefined }, { frameId: -1 }, { tab: undefined },
    { url: 'https://example.com/' }, { url: pageUrl.replace('id=777', 'id=888') },
  ])('rejects missing or different sender authority: %j', async (change) => {
    expect((await runRecordEditSaveContinuationInBackground(request, { ...sender, ...change }, broker())).ok).toBe(false);
  });

  it.each([
    { tabId: 12 }, { frameId: 3 }, { operation: 'execute' }, { arbitraryScript: 'alert(1)' },
    { binding: { ...binding, roleId: 'unknown' } }, { token: 'unrequested' },
    { registered: true }, { runtimeId: 'page-chosen-generation' }, { documentId: 'page-chosen-document' },
    { mode: 'native-edit-transition' }, { operation: 'fallback-engage' }, { operation: 'status' },
  ])('rejects unknown fields, caller-selected scope and invalid operations: %j', (change) => {
    expect(isRecordEditSaveContinuationRequest({ ...request, ...change })).toBe(false);
  });

  it('does not allow another sender tab to consume an existing permission', async () => {
    const owner = broker();
    const prepared = await runRecordEditSaveContinuationInBackground(request, sender, owner);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const claimed = await runRecordEditSaveContinuationInBackground({ ...request, operation: 'claim', token: prepared.token },
      { ...sender, tab: { id: 11 } }, owner);
    expect(claimed).toMatchObject({ ok: true, claimed: false });
  });

  it('revokes default background permissions on a real off event even if on is observed later', async () => {
    mock.get.mockResolvedValue({ featureToggles: { 'save-and-edit-button': true }, highRiskAuditLog: [intent()] });
    const prepared = await runRecordEditSaveContinuationInBackground(request, sender);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    const listener = mock.addListener.mock.calls.at(-1)![0];
    listener({ featureToggles: { oldValue: { 'save-and-edit-button': true }, newValue: { 'save-and-edit-button': false } } }, 'local');
    listener({ featureToggles: { oldValue: { 'save-and-edit-button': false }, newValue: { 'save-and-edit-button': true } } }, 'local');
    const claimed = await runRecordEditSaveContinuationInBackground({ ...request, operation: 'claim', token: prepared.token }, sender);
    expect(claimed).toMatchObject({ ok: true, claimed: false });
  });
});
