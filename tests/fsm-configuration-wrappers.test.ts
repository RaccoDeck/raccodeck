// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PAGE_READ_OPERATION_RESPONSE } from '../src/core/messaging/page-read-operations';
import { listFsmConfigurations, readFsmConfiguration } from '../src/core/page-bridge/page-bridge';

const { sendMessage } = vi.hoisted(() => ({ sendMessage: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'test', sendMessage } } }));
const context = { accountId: 'TEST_SB1', roleId: '1042' };
const item = { id: '12', name: 'Same', isInactive: false, externalId: '', version: null };
function respond(data: unknown) {
  sendMessage.mockImplementation(async (request) => ({ command: request.command, correlationId: request.correlationId, source: PAGE_READ_OPERATION_RESPONSE, result: { ok: true, data } }));
}
beforeEach(() => {
  sendMessage.mockReset();
  (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/center/card.nl');
});

describe('FSM read wrappers', () => {
  it('uses the typed one-shot transport for paginated metadata reads', async () => {
    respond({ status: 'complete', items: [item], nextCursor: null, context });
    expect(await listFsmConfigurations({ cursor: '10', pageSize: 30 })).toMatchObject({ ok: true, data: { items: [item] } });
    expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({ command: 'listFsmConfigurations', payload: { cursor: '10', pageSize: 30 } }));
  });
  it('rejects impossible next pages before sending or accepting a mismatched record', async () => {
    expect(await listFsmConfigurations({ pageSize: 101 })).toMatchObject({ ok: false });
    expect(sendMessage).not.toHaveBeenCalled();
    respond({ status: 'complete', snapshot: { ...item, source: '{}', context }, context });
    expect(await readFsmConfiguration({ id: '20', context })).toMatchObject({ ok: false });
  });
  it('binds the selected exact source to its account and role', async () => {
    const source = '{\r\n "x" : 1e2\r\n}';
    respond({ status: 'complete', snapshot: { ...item, source, context }, context });
    expect(await readFsmConfiguration({ id: '12', context })).toMatchObject({ ok: true, data: { snapshot: { source } } });
    expect(await readFsmConfiguration({ id: '12', context: { ...context, roleId: '3' } })).toMatchObject({ ok: false });
  });
  it('rejects a reply after the originating page changes', async () => {
    sendMessage.mockImplementation(async (request) => {
      (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/center/card.nl?new=T');
      return { command: request.command, correlationId: request.correlationId, source: PAGE_READ_OPERATION_RESPONSE, result: { ok: true, data: { status: 'complete', items: [item], nextCursor: null, context } } };
    });
    expect(await listFsmConfigurations()).toMatchObject({ ok: false, error: 'Page read target changed before completion.' });
  });
});
