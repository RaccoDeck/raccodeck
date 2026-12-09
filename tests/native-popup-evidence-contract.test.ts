// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { validatePageReadPayload, validatePageReadBridgeResult, PAGE_READ_MAIN_WORLD_SOURCE } from '../src/core/messaging/page-read-operations';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';

const URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';
const token = 'a'.repeat(32);
const payload = () => ({ phase: 'locate', target: 'host', contentUrl: URL, documentToken: token });
async function read(overrides: Record<string, unknown> = {}) {
  const source = buildPageReadMainWorldSource({ command: 'nativePopupEvidence', correlationId: 'nsp_read_fixture', expiresAt: Date.now() + 10000, pageUrl: URL, payload: { ...payload(), ...overrides }, source: PAGE_READ_MAIN_WORLD_SOURCE });
  return await new Function('window', 'document', 'location', `return ${source}`)(window, document, window.location);
}
describe('native popup evidence production wire and packaged reader', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(URL);
    document.documentElement.innerHTML = '<head></head><body><div id="popup"></div></body>';
    document.documentElement.setAttribute('data-nsp-native-popup-document', token);
    Reflect.deleteProperty(window, 'dropdowns');
  });
  it('accepts only the bounded typed payload', () => {
    expect(validatePageReadPayload('nativePopupEvidence', payload())).toBe(true);
    expect(validatePageReadPayload('nativePopupEvidence', { ...payload(), selector: 'iframe' })).toBe(false);
    expect(validatePageReadPayload('nativePopupEvidence', { ...payload(), documentToken: token.toUpperCase() })).toBe(false);
    expect(validatePageReadPayload('nativePopupEvidence', { ...payload(), phase: 'confirm', candidates: [{ token }, { token }] })).toBe(false);
  });
  it('keeps missing registry unknown and closed registry known', async () => {
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'unavailable', items: [] } } });
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { closed: { bOpen: false } } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'complete', items: [] } } });
  });
  it('locates an anonymous portal by bounded DOM path without getters or native calls', async () => {
    const popup = document.getElementById('popup')!;
    popup.removeAttribute('id');
    let calls = 0;
    const controller = { div: popup, bOpen: true, getDropdown: () => { calls++; }, build: () => { calls++; } };
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: controller } });
    Object.defineProperty(controller, 'options', { get() { calls++; throw Error('must not read'); } });
    const result = await read();
    expect(result).toMatchObject({ result: { ok: true, data: { status: 'complete', items: [{ path: [1, 0] }], source: 'native-registry-data-descriptors' } } });
    expect(calls).toBe(0);
    expect(validatePageReadBridgeResult('nativePopupEvidence', result.result, payload())).toBe(true);
    expect(validatePageReadBridgeResult('nativePopupEvidence', result.result, { ...payload(), contentUrl: URL + '&changed=1' })).toBe(false);
  });
  it.each(['window', 'entry', 'div', 'bOpen'])('never invokes an accessor at %s and reports missing evidence', async slot => {
    let calls = 0;
    const getter = () => { calls++; throw Error('must not invoke'); };
    const controller: Record<string, unknown> = { div: document.getElementById('popup'), bOpen: true };
    const registry = { one: controller };
    if (slot === 'entry') Object.defineProperty(registry, 'one', { get: getter });
    if (slot === 'div' || slot === 'bOpen') Object.defineProperty(controller, slot, { get: getter });
    Object.defineProperty(window, 'dropdowns', slot === 'window'
      ? { configurable: true, get: getter } : { configurable: true, value: registry });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: slot === 'window' ? 'unavailable' : 'incomplete', items: [] } } });
    expect(calls).toBe(0);
  });
  it('reports ambiguous native owners rather than deduplicating them into success', async () => {
    const popup = document.getElementById('popup');
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: popup, bOpen: true }, two: { div: popup, bOpen: true } } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [] } } });
  });
  it('retains known partial evidence beside an unsupported entry', async () => {
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: document.getElementById('popup'), bOpen: true }, unsupported: {} } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [{ path: [1, 0] }] } } });
  });
  it('does not silently treat a registry beyond 256 own keys as empty complete', async () => {
    const registry = Object.fromEntries(Array.from({ length: 257 }, (_, index) => [String(index), { bOpen: false }]));
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: registry });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [] } } });
  });
  it('bounds popup candidates to 64 while preserving incomplete state', async () => {
    const registry: Record<string, unknown> = {};
    for (let index = 0; index < 65; index++) {
      const node = document.createElement('div'); document.body.append(node);
      registry[index] = { bOpen: true, div: node };
    }
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: registry });
    const result = await read();
    expect(result.result.data.status).toBe('incomplete'); expect(result.result.data.items).toHaveLength(64);
  });
  it('reports a DOM path beyond 128 levels as incomplete', async () => {
    const node = document.getElementById('popup')!;
    let parent: Element = document.body;
    for (let index = 0; index < 128; index++) { const wrapper = document.createElement('div'); parent.append(wrapper); parent = wrapper; }
    parent.append(node);
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: node, bOpen: true } } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [] } } });
  });
  it('reports a DOM child index beyond 10000 as incomplete', async () => {
    const node = document.getElementById('popup')!;
    const fragment = document.createDocumentFragment();
    for (let index = 0; index < 10001; index++) fragment.append(document.createElement('div'));
    node.before(fragment);
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: node, bOpen: true } } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [] } } });
  });
  it('does not invoke inherited descriptors or accept detached and foreign-document divs', async () => {
    const inherited = Object.create({ div: document.getElementById('popup'), bOpen: true });
    const otherDoc = document.implementation.createHTMLDocument();
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { inherited, detached: { div: document.createElement('div'), bOpen: true }, foreign: { div: otherDoc.body, bOpen: true } } });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'incomplete', items: [] } } });
  });
  it('reports reflection failures explicitly without claiming proxy reflection is pure', async () => {
    let traps = 0;
    const proxy = new Proxy({}, { ownKeys() { traps++; throw Error('reflection unavailable'); } });
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: proxy });
    expect(await read()).toMatchObject({ result: { ok: true, data: { status: 'unavailable', items: [] } } }); expect(traps).toBe(1);
  });
  it.each(['extra', 'path-depth', 'path-index', 'duplicate-path', 'time', 'source', 'phase', 'target', 'token', 'url', 'unavailable-items'])('rejects invalid %s result at the real schema', async corruption => {
    Object.defineProperty(window, 'dropdowns', { configurable: true, value: { one: { div: document.getElementById('popup'), bOpen: true } } });
    const result = await read(); const data = result.result.data;
    if (corruption === 'extra') data.code = 'doSomething';
    if (corruption === 'path-depth') data.items[0].path = Array(129).fill(0);
    if (corruption === 'path-index') data.items[0].path = [10001];
    if (corruption === 'duplicate-path') data.items.push(data.items[0]);
    if (corruption === 'time') data.capturedAt = NaN;
    if (corruption === 'source') data.source = 'untrusted';
    if (corruption === 'phase') data.phase = 'confirm';
    if (corruption === 'target') data.target = 'classicIframe';
    if (corruption === 'token') data.documentToken = 'b'.repeat(32);
    if (corruption === 'url') data.contentUrl += '&changed=1';
    if (corruption === 'unavailable-items') data.status = 'unavailable';
    expect(validatePageReadBridgeResult('nativePopupEvidence', result.result, payload())).toBe(false);
  });
  it('does not embed the conditional reader into unrelated commands', () => {
    const source = buildPageReadMainWorldSource({ command: 'currentRecordSnapshot', correlationId: 'nsp_read_fixture', expiresAt: Date.now() + 10000, pageUrl: URL, payload: {}, source: PAGE_READ_MAIN_WORLD_SOURCE });
    expect(source).not.toContain('const __NSP_NATIVE_POPUP_EVIDENCE__ =');
  });
});
