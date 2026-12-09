// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { expectedFromSnapshot, fsmMutationPayloadHash, type FsmMutationOperation } from '../src/core/page-bridge/fsm-mutation-contract';
import { loadPageWriteReceivers, pageWriteReceiverModes } from './helpers/page-write-receiver-modes';
const receivers = await loadPageWriteReceivers();
let receiver = receivers.original;
const exactReader = readFileSync('src/core/page-bridge/fsm-exact-source.js', 'utf8');
const page = window as unknown as Record<string, any>;
type Row = { id: string; name: string; externalid: string; isinactive: boolean; custrecord_nx_json: string; metadata: string };
let rows: Map<string, Row>; let record: any; let runtime: any; let nextId: number; let fetchXml: Mock<typeof fetch>;
function fixture(): FsmMutationOperation {
  const row = rows.get('7')!;
  const operation: FsmMutationOperation = { kind: 'fsmConfigurationUpdateWithBackup', operationId: '12345678-1234-4123-8123-123456789abc', context: { accountId: '12345', roleId: '3' }, url: window.location.href,
    expected: expectedFromSnapshot({ id: row.id, name: row.name, externalId: row.externalid, isInactive: row.isinactive, source: row.custrecord_nx_json }), beforeSource: row.custrecord_nx_json, source: '{"new":true}',
    backup: { name: 'Base backup', externalId: 'raccodeck:fsm:v1:7:backup:12345678-1234-4123-8123-123456789abc:source:7' }, audit: { intentId: 'fixture-audit', payloadHash: '' } };
  operation.audit.payloadHash = fsmMutationPayloadHash(operation); return operation;
}
async function execute(operation: FsmMutationOperation, expiresAt = Date.now() + 30_000, withExactReader = true): Promise<any> {
  const native = { phase: 'capture' as const, leaseId: 'nsp_fsm_' + crypto.randomUUID().replaceAll('-', ''), issuedAt: Math.min(Date.now(), expiresAt - 1), expiresAt };
  const root = document.documentElement, attribute = 'data-nsp-fsm-owner-' + native.leaseId;
  const marker = document.createElement('span'); marker.id = native.leaseId; marker.setAttribute('data-nsp-fsm-owner', native.leaseId); document.body.append(marker);
  root.setAttribute(attribute, native.leaseId);
  const dispatch = (phase: 'capture' | 'execute' | 'release') => {
    const envelope = { correlationId: 'nsp_write_fsm_fixture', expiresAt, operation: { ...operation, native: { ...native, phase } }, pageUrl: window.location.href, source: 'netsuite-powertoys-background' };
    return window.eval(`(function(){${withExactReader ? `const __NSP_FSM_EXACT_SOURCE__=${exactReader};` : ''}const __NSP_DIRECT_PAGE_WRITE__=${JSON.stringify(envelope)};return ${receiver}\n}())`);
  };
  try { const captured = await dispatch('capture'); if (!captured.ok) return captured; return await dispatch('execute'); }
  finally { root.removeAttribute(attribute); await dispatch('release'); marker.remove(); }
}
beforeEach(() => {
  window.history.replaceState(null, '', '/app/center/card.nl'); nextId = 20;
  rows = new Map([['7', { id: '7', name: 'Base', externalid: 'customer-original', isinactive: false, custrecord_nx_json: ' {"old":true}\n', metadata: 'keep-me' }]]);
  runtime = { accountId: '12345', getCurrentUser: () => ({ role: 3 }) };
  const loaded = (row: Row, copy: boolean) => ({ id: row.id, type: 'customrecord_nx_configuration', getValue: ({ fieldId }: any) => fieldId === 'custrecord_nx_json' ? row.custrecord_nx_json.replace(/<br>/g, '\n') : row[fieldId as keyof Row], setValue: ({ fieldId, value }: any) => { (row as any)[fieldId] = value; }, save: vi.fn(() => { if (copy) row.id = String(nextId++); rows.set(row.id, { ...row }); return row.id; }) });
  record = { load: vi.fn(({ id }: any) => { const row = rows.get(String(id)); if (!row) throw Error('missing'); return loaded({ ...row }, false); }), copy: vi.fn(({ id }: any) => loaded({ ...rows.get(String(id))! }, true)), submitFields: vi.fn(({ id, values }: any) => { Object.assign(rows.get(String(id))!, values); return id; }) };
  const search = { create: vi.fn(({ filters }: any) => ({ run: () => ({ getRange: ({ start, end }: any) => Array.from(rows.values()).filter((row) => filters[0][0] === 'isinactive' ? !row.isinactive : filters[0][1] === 'startswith' ? row.externalid.toLowerCase().startsWith(String(filters[0][2]).toLowerCase()) : row.externalid.toLowerCase() === String(filters[0][2]).toLowerCase()).slice(start, end).map((row) => ({ id: row.id, getValue: () => row.id })) }) })) };
  const urlModule = { resolveRecord: vi.fn(({ recordId }: { recordId: string }) => `/app/common/custom/custrecordentry.nl?rectype=842&id=${recordId}`) };
  fetchXml = vi.fn<typeof fetch>(async input => {
    const url = typeof input === 'object' && 'url' in input ? input.url : String(input);
    const row = rows.get(new URL(url, window.location.href).searchParams.get('id')!)!;
    const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const xml = `<nsResponse><record id="${row.id}" recordType="customrecord_nx_configuration"><name>${escape(row.name)}</name><externalid>${escape(row.externalid)}</externalid><isinactive>${row.isinactive ? 'T' : 'F'}</isinactive><custrecord_nx_json>${escape(row.custrecord_nx_json)}</custrecord_nx_json></record></nsResponse>`;
    const response = new Response(xml, { status: 200, headers: { 'content-type': 'text/xml;charset=utf-8' } });
    Object.defineProperty(response, 'url', { value: new URL(url, window.location.href).href }); return response;
  });
  vi.spyOn(window, 'fetch').mockImplementation(fetchXml);
  page.require = (_names: string[], callback: (...args: any[]) => void) => callback(record, search, runtime, urlModule);
});
afterEach(() => { vi.restoreAllMocks(); delete page.require; });
describe.each(pageWriteReceiverModes)('FSM production mutation receiver [%s]', mode => {
  beforeEach(() => { receiver = receivers[mode]; });
  it('backs up and verifies exact HTML strings and line endings despite lossy client getValue', async () => {
    const before = '{\r\n "template":"first<br>second &lt;br&gt; </script>",\r "number":9007199254740993\n}';
    rows.get('7')!.custrecord_nx_json = before; const op = fixture();
    if (op.kind !== 'fsmConfigurationUpdateWithBackup') throw Error();
    op.source = '{\r\n "template":"changed<br>next", "escaped":"\\n"\r\n}'; op.audit.payloadHash = fsmMutationPayloadHash(op);
    expect((await execute(op)).data).toMatchObject({ status: 'success', outcome: 'updated' });
    expect(rows.get('20')!.custrecord_nx_json).toBe(before); expect(rows.get('7')!.custrecord_nx_json).toBe(op.source);
    record.copy.mockClear(); record.submitFields.mockClear();
    expect((await execute({ ...op, recoverOnly: true })).data).toMatchObject({ status: 'recovered', outcome: 'updated' });
    expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled();
  });
  it('rejects a mismatched N/record identity before any backup or XML request', async () => {
    const original = record.load.getMockImplementation(); record.load.mockImplementation((args: any) => ({ ...original(args), id: '999' }));
    expect((await execute(fixture())).data).toMatchObject({ status: 'blocked', outcome: 'unchanged' });
    expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled(); expect(fetchXml).not.toHaveBeenCalled();
  });

  it('fails closed without the exact-source helper even when getValue contains valid JSON', async () => {
    expect((await execute(fixture(), Date.now() + 30_000, false)).data).toMatchObject({ status: 'blocked', outcome: 'unchanged' });
    expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled(); expect(fetchXml).not.toHaveBeenCalled();
  });
  it('rejects a loaded record of another type before any backup or XML request', async () => {
    const original = record.load.getMockImplementation(); record.load.mockImplementation((args: any) => ({ ...original(args), type: 'customrecord_other' }));
    expect((await execute(fixture())).data.status).toBe('blocked'); expect(record.copy).not.toHaveBeenCalled(); expect(fetchXml).not.toHaveBeenCalled();
  });
  it.each(['account', 'role', 'page', 'expiry'])('stops before writing when %s changes while XML is awaited', async change => {
    const originalFetch = fetchXml.getMockImplementation()!, expires = Date.now() + 1000, op = fixture();
    fetchXml.mockImplementationOnce(async input => {
      const response = await originalFetch(input);
      if (change === 'account') runtime.accountId = 'OTHER';
      else if (change === 'role') runtime.getCurrentUser = () => ({ role: 99 });
      else if (change === 'page') window.history.replaceState(null, '', '/app/center/card.nl?changed=T');
      else vi.spyOn(Date, 'now').mockReturnValue(expires + 1);
      return response;
    });
    expect((await execute(op, expires)).data).toMatchObject({ status: 'blocked', outcome: 'unchanged' });
    expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled(); expect(rows.size).toBe(1);
  });
  it('retains the exact backup and concurrent original when the source changes during its XML verification', async () => {
    const op = fixture(), originalFetch = fetchXml.getMockImplementation()!;
    fetchXml.mockImplementation(async input => {
      const response = await originalFetch(input);
      const url = typeof input === 'object' && 'url' in input ? input.url : String(input);
      if (new URL(url).searchParams.get('id') === '20') rows.get('7')!.custrecord_nx_json = '{"concurrent":"<br>"}';
      return response;
    });
    expect((await execute(op)).data.status).toBe('partial'); expect(record.submitFields).not.toHaveBeenCalled();
    expect(rows.get('7')!.custrecord_nx_json).toBe('{"concurrent":"<br>"}'); expect(rows.get('20')!.custrecord_nx_json).toBe(' {"old":true}\n');
  });
  it('keeps an unverified recovery unknown without retrying a write or accepting native form data', async () => {
    const op = fixture(); await execute(op); record.copy.mockClear(); record.submitFields.mockClear();
    document.body.innerHTML = '<textarea id="custrecord_nx_json">{"new":true}</textarea>';
    fetchXml.mockRejectedValue(Error('XML unavailable'));
    expect((await execute({ ...op, recoverOnly: true })).data).toMatchObject({ status: 'unknown', outcome: 'unknown' });
    expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled(); document.body.replaceChildren();
  });
  function versionOperation(): FsmMutationOperation {
    const base = fixture(); const operation: FsmMutationOperation = { kind: 'fsmConfigurationCreateVersion', operationId: base.operationId, context: base.context, url: base.url, expected: base.expected, source: '{"version":2}', version: { name: 'Base — v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7' }, audit: base.audit }; operation.audit.payloadHash = fsmMutationPayloadHash(operation); return operation;
  }
  it('rejects an occupied family ordinal even when its source record differs', async () => { const op = versionOperation(); rows.set('19', { ...rows.get('7')!, id: '19', externalid: 'raccodeck:fsm:v1:7:version:2:source:18', isinactive: true }); expect((await execute(op)).data).toMatchObject({ status: 'collision', outcome: 'unchanged' }); expect(record.copy).not.toHaveBeenCalled(); });
  it('reports a concurrent ordinal duplicate after save while preserving both inactive copies', async () => { const op = versionOperation(); const copy = record.copy.getMockImplementation(); record.copy.mockImplementation((args: any) => { const value = copy(args); const save = value.save.getMockImplementation(); value.save.mockImplementation(() => { const id = save(); rows.set('21', { ...rows.get('20')!, id: '21', externalid: 'raccodeck:fsm:v1:7:version:2:source:18' }); return id; }); return value; }); expect((await execute(op)).data).toMatchObject({ status: 'collision', outcome: 'version-created', versionId: '20' }); expect(rows.get('20')!.isinactive).toBe(true); expect(rows.get('21')!.isinactive).toBe(true); record.copy.mockClear(); expect((await execute({ ...op, recoverOnly: true })).data).toMatchObject({ status: 'collision', outcome: 'version-created' }); expect(record.copy).not.toHaveBeenCalled(); });
  function activation(): FsmMutationOperation {
    const base = fixture(); rows.set('8', { ...rows.get('7')!, id: '8', name: 'Selected v2', isinactive: true });
    const value: FsmMutationOperation = { kind: 'fsmConfigurationActivate', operationId: base.operationId, context: base.context, url: base.url, audit: base.audit,
      expected: { ...base.expected, id: '8', name: 'Selected v2', isInactive: true }, expectedActive: [base.expected] };
    value.audit.payloadHash = fsmMutationPayloadHash(value); return value;
  }
  it('rejects duplicate keys in a new draft at the privileged receiver', async () => { const op = fixture(); if (op.kind !== 'fsmConfigurationUpdateWithBackup') throw Error(); op.source = '{"a":1,"a":2}'; op.audit.payloadHash = fsmMutationPayloadHash(op); expect((await execute(op)).ok).toBe(false); expect(record.copy).not.toHaveBeenCalled(); });
  it('activates the target after deactivating and rereading every reviewed active record', async () => { const op = activation(); expect((await execute(op)).data).toMatchObject({ status: 'success', outcome: 'activated' }); expect(record.submitFields.mock.calls.map(([arg]: any[]) => [arg.id, arg.values.isinactive])).toEqual([['7', true], ['8', false]]); });
  it('blocks activation when another active record appears', async () => { const op = activation(); rows.set('9', { ...rows.get('7')!, id: '9' }); expect((await execute(op)).data.status).toBe('blocked'); expect(record.submitFields).not.toHaveBeenCalled(); });
  it('compensates only a failed activation whose previous states remain unchanged', async () => { const op = activation(); const submit = record.submitFields.getMockImplementation(); record.submitFields.mockImplementation((args: any) => { if (args.id === '8') throw Error('save failed'); return submit(args); }); expect((await execute(op)).data).toMatchObject({ status: 'recovered', outcome: 'compensated' }); expect(rows.get('7')!.isinactive).toBe(false); expect(rows.get('8')!.isinactive).toBe(true); });
  it('does not compensate over a concurrent edit', async () => { const op = activation(); const submit = record.submitFields.getMockImplementation(); record.submitFields.mockImplementation((args: any) => { if (args.id === '8') { rows.get('7')!.name = 'Concurrent edit'; throw Error('save failed'); } return submit(args); }); expect((await execute(op)).data.status).toBe('partial'); expect(record.submitFields).toHaveBeenCalledTimes(2); expect(rows.get('7')!.name).toBe('Concurrent edit'); });
  it('backs up an invalid old source exactly when the reviewed draft corrects it', async () => { rows.get('7')!.custrecord_nx_json = '{broken'; expect((await execute(fixture())).data).toMatchObject({ status: 'success', outcome: 'updated' }); expect(rows.get('20')!.custrecord_nx_json).toBe('{broken'); });
  it('stops before updating the original when expiration follows backup save', async () => { const op = fixture(); const expires = Date.now() + 1000; const originalCopy = record.copy.getMockImplementation(); record.copy.mockImplementation((args: any) => { const copy = originalCopy(args); const save = copy.save.getMockImplementation(); copy.save.mockImplementation(() => { const id = save(); vi.spyOn(Date, 'now').mockReturnValue(expires + 1); return id; }); return copy; }); expect((await execute(op, expires)).data.status).toBe('partial'); expect(record.submitFields).not.toHaveBeenCalled(); expect(rows.get('7')!.custrecord_nx_json).toBe(' {"old":true}\n'); });
  it('leaves the inactive backup when the original update fails', async () => { const op = fixture(); record.submitFields.mockImplementation(() => { throw Error('write denied'); }); expect((await execute(op)).data.status).toBe('partial'); expect(rows.get('20')!.isinactive).toBe(true); expect(rows.get('7')!.custrecord_nx_json).toBe(' {"old":true}\n'); });
  it('treats mismatched exact reread as partial with no corrective overwrite', async () => { const op = fixture(); record.submitFields.mockImplementation(() => { rows.get('7')!.custrecord_nx_json = '{"concurrent":true}'; return '7'; }); expect((await execute(op)).data.status).toBe('partial'); expect(record.submitFields).toHaveBeenCalledOnce(); });
  it('refuses a failed deactivation whose write outcome is uncertain', async () => { const op = activation(); record.submitFields.mockImplementation((args: any) => { rows.get(String(args.id))!.isinactive = true; throw Error('lost response'); }); expect((await execute(op)).data.status).toBe('unknown'); expect(record.submitFields).toHaveBeenCalledOnce(); expect(rows.get('8')!.isinactive).toBe(true); });
  it('verifies an inactive exact backup before preserving original identity on update', async () => {
    const op = fixture(); const result = await execute(op);
    expect(result).toMatchObject({ ok: true, data: { status: 'success', outcome: 'updated', backupId: '20' } });
    expect(rows.get('7')).toMatchObject({ name: 'Base', externalid: 'customer-original', isinactive: false, custrecord_nx_json: '{"new":true}' });
    expect(rows.get('20')).toMatchObject({ isinactive: true, custrecord_nx_json: op.kind === 'fsmConfigurationUpdateWithBackup' ? op.beforeSource : '', metadata: 'keep-me' });
  });
  it('blocks stale source and forged payload hashes without mutation', async () => {
    const op = fixture(); rows.get('7')!.name = 'Concurrent'; expect((await execute(op)).data.status).toBe('blocked'); expect(record.copy).not.toHaveBeenCalled();
    op.audit.payloadHash = 'sha256:' + '0'.repeat(64); expect((await execute(op)).ok).toBe(false);
  });
  it('does not update when backup verification fails', async () => {
    const originalCopy = record.copy.getMockImplementation(); record.copy.mockImplementation((args: any) => { const copy = originalCopy(args); copy.save.mockImplementation(() => { rows.set('20', { ...rows.get('7')!, id: '20', isinactive: true }); return '20'; }); return copy; });
    const result = await execute(fixture()); expect(result.data.status).toBe('partial'); expect(record.submitFields).not.toHaveBeenCalled();
  });
  it('rejects duplicate external IDs without creating and recovery never creates', async () => {
    const op = fixture(); if (op.kind !== 'fsmConfigurationUpdateWithBackup') throw Error();
    rows.set('19', { ...rows.get('7')!, id: '19', externalid: op.backup.externalId }); expect((await execute(op)).data.status).toBe('collision'); expect(record.copy).not.toHaveBeenCalled();
    rows.delete('19'); expect((await execute({ ...op, recoverOnly: true })).data).toMatchObject({ status: 'recovered', outcome: 'unchanged' }); expect(record.copy).not.toHaveBeenCalled();
  });
  it('recovers a verified update without another mutation', async () => { const op = fixture(); await execute(op); record.copy.mockClear(); record.submitFields.mockClear(); expect((await execute({ ...op, recoverOnly: true })).data).toMatchObject({ status: 'recovered', outcome: 'updated' }); expect(record.copy).not.toHaveBeenCalled(); expect(record.submitFields).not.toHaveBeenCalled(); });
  it('waits for submitFields.promise and prevents another write after a context change',async()=>{
    const op=activation(),submit=record.submitFields.getMockImplementation();let release!:()=>void;
    record.submitFields.promise=vi.fn((args:any)=>new Promise(resolve=>{release=()=>{submit(args);runtime.getCurrentUser=()=>({role:99});resolve(args.id);};}));
    const pending=execute(op);for(let i=0;i<500&&!release;i++)await Promise.resolve();expect(release).toBeTypeOf('function');expect(record.submitFields).not.toHaveBeenCalled();expect(rows.get('8')!.isinactive).toBe(true);
    release();expect((await pending).data.status).toBe('unknown');expect(record.submitFields.promise).toHaveBeenCalledOnce();expect(rows.get('8')!.isinactive).toBe(true);
  });
  it('never retries a rejected asynchronous save even if NetSuite created the copy',async()=>{
    const copy=record.copy.getMockImplementation();record.copy.promise=vi.fn(async(args:any)=>{const made=copy(args),save=made.save.getMockImplementation();made.save.promise=vi.fn(async()=>{save();throw Error('Lost response');});return made;});
    const op=versionOperation();expect((await execute(op)).data.status).toBe('unknown');expect(record.copy.promise).toHaveBeenCalledOnce();expect(record.copy).not.toHaveBeenCalled();expect(rows.size).toBe(2);
    expect((await execute({...op,recoverOnly:true})).data).toMatchObject({status:'recovered',versionId:'20'});expect(record.copy.promise).toHaveBeenCalledOnce();
  });
  it('does not save a copied record if context changes while asynchronous copy is pending',async()=>{
    const copy=record.copy.getMockImplementation();let made:any;record.copy.promise=vi.fn(async(args:any)=>{made=copy(args);runtime.getCurrentUser=()=>({role:99});return made;});
    expect((await execute(versionOperation())).data).toMatchObject({status:'blocked',diagnostic:{reason:'context-changed'}});expect(made.save).not.toHaveBeenCalled();expect(rows.size).toBe(1);
  });
  it('keeps the returned copy ID and reports timeout after an asynchronous save completes late',async()=>{
    const expires=Date.now()+1000,copy=record.copy.getMockImplementation();record.copy.promise=vi.fn(async(args:any)=>{const made=copy(args),save=made.save.getMockImplementation();made.save.promise=vi.fn(async()=>{const id=save();vi.spyOn(Date,'now').mockReturnValue(expires+1);return id;});return made;});
    expect((await execute(versionOperation(),expires)).data).toMatchObject({status:'partial',versionId:'20',diagnostic:{stage:'verify-copy',reason:'timeout',recordId:'20'}});expect(record.copy).not.toHaveBeenCalled();expect(rows.size).toBe(2);expect(record.submitFields).not.toHaveBeenCalled();
  });
  it('identifies a divergent copy JSON without hiding the created ID or retrying', async () => {
    const op = versionOperation(), copy = record.copy.getMockImplementation();
    record.copy.mockImplementation((args:any)=>{const value=copy(args),save=value.save.getMockImplementation();value.save.mockImplementation(()=>{const id=save();rows.get(id)!.custrecord_nx_json=rows.get('7')!.custrecord_nx_json;return id;});return value;});
    const response=await execute(op);expect(response.data).toMatchObject({status:'partial',versionId:'20',diagnostic:{stage:'verify-copy',reason:'source-mismatch',recordId:'20'}});expect(record.copy).toHaveBeenCalledOnce();expect(record.submitFields).not.toHaveBeenCalled();
  });
  it('prefers the asynchronous NetSuite APIs and never retries their rejection synchronously', async () => {
    const load=record.load.getMockImplementation(),copy=record.copy.getMockImplementation();record.load.promise=vi.fn(async(args:any)=>load(args));record.copy.promise=vi.fn(async(args:any)=>{const result=copy(args),save=result.save.getMockImplementation();result.save.promise=vi.fn(async()=>save());result.save.mockImplementation(()=>{throw Error('sync save called');});return result;});
    const op=versionOperation();expect((await execute(op)).data.status).toBe('success');expect(record.load).not.toHaveBeenCalled();expect(record.copy).not.toHaveBeenCalled();
    record.copy.promise.mockRejectedValueOnce(Error('async copy failed'));const fresh=versionOperation();if(fresh.kind!=='fsmConfigurationCreateVersion')throw Error();fresh.version.externalId='raccodeck:fsm:v1:7:version:3:source:7';fresh.audit.payloadHash=fsmMutationPayloadHash(fresh);expect((await execute(fresh)).data.status).toBe('blocked');expect(record.copy).not.toHaveBeenCalled();
  });
  it('creates an inactive version preserving metadata and selected original', async () => {
    const base = fixture(); const op: FsmMutationOperation = { kind: 'fsmConfigurationCreateVersion', operationId: base.operationId, context: base.context, url: base.url, expected: base.expected, source: '{"version":2}', version: { name: 'Base — v2', externalId: 'raccodeck:fsm:v1:7:version:2:source:7' }, audit: base.audit }; op.audit.payloadHash = fsmMutationPayloadHash(op);
    expect((await execute(op)).data).toMatchObject({ status: 'success', versionId: '20' }); expect(rows.get('20')).toMatchObject({ isinactive: true, metadata: 'keep-me', custrecord_nx_json: op.source }); expect(rows.get('7')!.custrecord_nx_json).toBe(' {"old":true}\n');
  });
  it('checks context before writing', async () => { const op = fixture(); runtime.accountId = 'different'; expect((await execute(op)).data.status).toBe('blocked'); expect(record.copy).not.toHaveBeenCalled(); });
  it('fails unavailable page-local AMD without reopening the page in a hidden iframe', async () => { window.history.replaceState(null, '', '/app/site/hosting/scriptlet.nl?id=7'); const op = fixture(); delete page.require; const response = execute(op); await Promise.resolve(); await Promise.resolve(); expect(document.querySelector('iframe')).toBeNull(); expect((await response).data.status).toBe('blocked'); });
});
