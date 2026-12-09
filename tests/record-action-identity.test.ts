// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';
import { PAGE_READ_MAIN_WORLD_SOURCE, validatePageReadData, validatePageReadPayload } from '../src/core/messaging/page-read-operations';

const url = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777';
const identity = { accountId: '1234', roleId: '3', recordType: 'salesorder', recordId: '777', contentUrl: url };
const command = 'recordActionIdentity';
async function read() {
  const source = buildPageReadMainWorldSource({ command, correlationId: 'identity-test', expiresAt: Date.now() + 2000,
    pageUrl: url, payload: { contentUrl: url }, source: PAGE_READ_MAIN_WORLD_SOURCE });
  return await new Function('window', 'document', 'location', `return ${source}`)(window, document, window.location);
}
describe('actual one-shot record action identity', () => {
  beforeEach(() => { (window as any).happyDOM.setURL(url); document.body.innerHTML = '<input id="submitter" type="submit" value="Save">'; });
  afterEach(() => { delete (window as any).require; vi.restoreAllMocks(); });
  it('admits only the narrow read payload and strict positive result', () => {
    expect(validatePageReadPayload(command, { contentUrl: url })).toBe(true);
    expect(validatePageReadPayload(command, { contentUrl: url, code: 'arbitrary' })).toBe(false);
    expect(validatePageReadData(command, identity)).toBe(true);
    expect(validatePageReadData(command, { ...identity, roleId: 'unknown' })).toBe(false);
    expect(validatePageReadData(command, { ...identity, recordId: '' })).toBe(false);
  });
  it('reads the actual runtime/currentRecord modules, without inferring from a label or URL', async () => {
    (window as any).require = vi.fn((names, done) => {
      expect(names).toEqual(['N/runtime', 'N/currentRecord']);
      done({ accountId: '1234', getCurrentUser: () => ({ role: 3 }) }, { get: () => ({ type: 'salesorder', id: 777 }) });
    });
    expect(await read()).toMatchObject({ result: { ok: true, data: identity } });
  });
  it('rejects a missing actual record identity despite an id in the URL', async () => {
    (window as any).require = (_names: string[], done: Function) => done({ accountId: '1234', getCurrentUser: () => ({ role: 3 }) }, { get: () => ({ type: 'salesorder', id: '' }) });
    expect(await read()).toMatchObject({ result: { ok: false } });
  });
  it('rejects navigation or document replacement while AMD is pending', async () => {
    let complete: Function = () => undefined;
    (window as any).require = (_names: string[], done: Function) => { complete = done; };
    const pending = read();
    await Promise.resolve();
    document.body.innerHTML = '<div>Replacement</div>';
    (window as any).happyDOM.setURL(url.replace('777', '888'));
    complete({ accountId: '1234', getCurrentUser: () => ({ role: 3 }) }, { get: () => ({ type: 'salesorder', id: 888 }) });
    expect(await pending).toMatchObject({ result: { ok: false } });
  });
});
