// @vitest-environment happy-dom
// Actual entry/services/observer; audit storage and native replies are synthetic.
import { readFileSync } from 'node:fs';
import { scriptNoteFixtureRows } from './fixtures/script-note-range-rows';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(), authorizeHighRiskDelegation: vi.fn(), completeHighRiskAction: vi.fn(),
}));
import { beginHighRiskAction, authorizeHighRiskDelegation, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { SublistPaginationEnhancerEntry } from '../src/modules/sublist-pagination-enhancer/module.entry';
import live from '../src/modules/script-log-live-mode/module.entry';

const fixture = readFileSync('tests/fixtures/script-note-range.html', 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9001';
const intent = { id: 'filter-intent', status: 'intent-recorded' } as const;
const authorized = { id: 'filter-intent', status: 'delegation-authorized' } as const;
let entry: SublistPaginationEnhancerEntry | undefined;
const form = () => document.querySelector<HTMLFormElement>('#scriptnote_main_form')!;
const rangeInput = () => document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!;
const button = () => document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]');
function addDate(value = '19/10/2026') {
  const field = document.createElement('input'); field.id = field.name = 'ScriptNote_DATEfrom'; field.value = value;
  form().append(field); return field;
}
async function mount() { await live.onEnable({ url }); entry = new SublistPaginationEnhancerEntry(); entry.onEnable({ url, settings: { autoExpand: false } }); }
function nextData() {
  rangeInput().value = '26 to 50 of 50';
  document.querySelector<HTMLTableElement>('#scriptnote__tab')!.tBodies[0].innerHTML = scriptNoteFixtureRows(2026);
}
function nativeReply() { rangeInput().addEventListener('keydown', event => { if (event.key === 'Enter') nextData(); }); }
async function expectBlocked(keys: ReturnType<typeof vi.fn>, expected: typeof intent | typeof authorized = intent) {
  await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expected, expect.objectContaining({ status: 'blocked' })));
  expect(completeHighRiskAction).toHaveBeenCalledOnce(); expect(keys).not.toHaveBeenCalled();
  expect(button()?.disabled).toBe(true); button()?.click(); expect(beginHighRiskAction).toHaveBeenCalledOnce();
}
beforeEach(() => {
  vi.resetAllMocks(); vi.mocked(beginHighRiskAction).mockResolvedValue(intent as never);
  vi.mocked(authorizeHighRiskDelegation).mockResolvedValue(authorized as never);
  vi.mocked(completeHighRiskAction).mockResolvedValue(undefined as never);
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
  document.body.innerHTML = fixture;
});
afterEach(async () => { entry?.onDisable(); entry = undefined; await live.onDisable(); document.body.replaceChildren(); });

describe('Script range probe native selection continuity', () => {
  it.each(['intent', 'delegation'] as const)('blocks a changed present date during deferred %s', async phase => {
    const date = addDate(); let release!: (value: never) => void;
    if (phase === 'intent') vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    else vi.mocked(authorizeHighRiskDelegation).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mount(); const keys = vi.fn(); rangeInput().addEventListener('keydown', keys); button()!.click();
    await vi.waitFor(() => expect(phase === 'intent' ? beginHighRiskAction : authorizeHighRiskDelegation).toHaveBeenCalledOnce());
    date.value = '25/10/2026'; release((phase === 'intent' ? intent : authorized) as never);
    await expectBlocked(keys, phase === 'intent' ? intent : authorized);
  });
  it.each(['remove', 'replace', 'duplicate', 'rename'] as const)('rejects %s of a captured date before delegation', async mutation => {
    const date = addDate(); let release!: (value: never) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mount(); const keys = vi.fn(); rangeInput().addEventListener('keydown', keys); button()!.click();
    await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce());
    if (mutation === 'remove') date.remove();
    if (mutation === 'replace') date.replaceWith(date.cloneNode(true));
    if (mutation === 'duplicate') form().append(date.cloneNode(true));
    if (mutation === 'rename') date.name = 'foreign-selection';
    release(intent as never); await expectBlocked(keys);
  });
  it('never accepts otherwise coherent new rows after date drift following dispatch', async () => {
    const date = addDate(); await mount(); const keys = vi.fn(); rangeInput().addEventListener('keydown', keys); button()!.click();
    await vi.waitFor(() => expect(keys).toHaveBeenCalledTimes(2));
    date.value = '25/10/2026'; nextData();
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'blocked' })));
    expect(completeHighRiskAction).toHaveBeenCalledOnce();
    expect(completeHighRiskAction).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(button()?.disabled).toBe(true); button()?.click(); expect(keys).toHaveBeenCalledTimes(2);
  });
  it('accepts an unchanged supported date and binds its value only through the audit hash', async () => {
    addDate(); await mount(); nativeReply(); button()!.click();
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'success' })));
    const first = vi.mocked(beginHighRiskAction).mock.calls[0][0];
    const firstHash = first.safeguards?.payload.hash;
    expect(firstHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(first)).not.toContain('19/10/2026');
    entry!.onDisable(); await live.onDisable(); document.body.innerHTML = fixture;
    addDate('25/10/2026'); await mount(); nativeReply(); button()!.click();
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledTimes(2));
    expect(vi.mocked(beginHighRiskAction).mock.calls[1][0].safeguards?.payload.hash).not.toBe(firstHash);
  });
  it.each(['hidden', 'password', 'owned', 'foreign', 'malformed'] as const)('does not read a %s date before refusing its eligibility', async kind => {
    const date = addDate();
    if (kind === 'hidden') date.hidden = true;
    if (kind === 'password') date.type = 'password';
    if (kind === 'owned') { const host = document.createElement('div'); host.id = 'nsp-peer'; form().append(host); host.append(date); }
    if (kind === 'foreign') { date.setAttribute('form', 'scriptnote_main_form'); document.body.append(date); }
    if (kind === 'malformed') date.name = 'foreign-selection';
    const read = vi.fn(() => 'do-not-read'); Object.defineProperty(date, 'value', { configurable: true, get: read });
    await mount(); expect(read).not.toHaveBeenCalled(); expect(button()).toBeNull();
  });
  it('refuses a non-input alias of a supported date identifier', async () => {
    const alias = document.createElement('span'); alias.id = 'ScriptNote_DATEfrom'; form().append(alias);
    await mount(); expect(button()).toBeNull();
  });
  it.each(['inpt_searchid_1', 'inpt_ScriptNote_TYPE_2', 'inpt_scriptnoterange_3'])('does not read an ineligible fixed control %s', async id => {
    const field = document.getElementById(id) as HTMLInputElement;
    field.type = id === 'inpt_scriptnoterange_3' ? 'hidden' : 'password';
    const read = vi.fn(() => 'do-not-read'); Object.defineProperty(field, 'value', { configurable: true, get: read });
    await mount(); expect(read).not.toHaveBeenCalled(); expect(button()).toBeNull();
  });
  it('ignores hidden transport data without reading it', async () => {
    const transport = document.createElement('input'); transport.type = 'hidden'; transport.name = 'transport-state';
    const read = vi.fn(() => 'do-not-read'); Object.defineProperty(transport, 'value', { configurable: true, get: read }); form().append(transport);
    await mount(); expect(button()).not.toBeNull(); nativeReply(); button()!.click();
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'success' })));
    expect(read).not.toHaveBeenCalled();
  });
  it.each(['intent', 'after-dispatch'] as const)('does not read a fixed control changed to private during %s', async phase => {
    let release!: (value: never) => void;
    if (phase === 'intent') vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mount(); const keys = vi.fn(); rangeInput().addEventListener('keydown', keys); button()!.click();
    await vi.waitFor(() => phase === 'intent' ? expect(beginHighRiskAction).toHaveBeenCalledOnce() : expect(keys).toHaveBeenCalledTimes(2));
    const view = document.getElementById('inpt_searchid_1') as HTMLInputElement; view.type = 'password';
    const read = vi.fn(() => 'do-not-read'); Object.defineProperty(view, 'value', { configurable: true, get: read });
    if (phase === 'intent') release(intent as never); else nextData();
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(phase === 'intent' ? intent : authorized, expect.objectContaining({ status: 'blocked' })));
    expect(read).not.toHaveBeenCalled(); expect(completeHighRiskAction).toHaveBeenCalledOnce();
  });
  it('refuses an unsupported visible native SELECT without reading it', async () => {
    const extra = document.createElement('select'); extra.name = 'additional-native-filter'; form().append(extra);
    const read = vi.fn(() => 'do-not-read'); Object.defineProperty(extra, 'value', { configurable: true, get: read });
    await mount(); expect(button()).toBeNull(); expect(read).not.toHaveBeenCalled();
  });
  it('invalidates when an unsupported public native filter is added during intent', async () => {
    let release!: (value: never) => void; vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    await mount(); const keys = vi.fn(); rangeInput().addEventListener('keydown', keys); button()!.click();
    await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce());
    const extra = document.createElement('select'); extra.name = 'additional-native-filter'; form().append(extra);
    release(intent as never); await expectBlocked(keys);
  });
  it('ignores changed RaccoDeck peer controls inside the real shared controls host', async () => {
    await mount(); const host = document.querySelector('[data-nsp-script-log-controls]')!;
    const peer = document.createElement('input'); peer.type = 'number'; host.append(peer); peer.value = '2';
    nativeReply(); button()!.click(); peer.value = '3';
    await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'success' })));
  });
  it('does not acknowledge new IDs in a malformed native row schema', async () => {
    vi.useFakeTimers();
    try {
      await mount(); rangeInput().addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        nextData(); document.querySelector('#scriptnote__tab tbody tr.uir-list-row-tr td:last-child')!.remove();
      });
      button()!.click(); await vi.advanceTimersByTimeAsync(10_000);
      expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'timeout' }));
      expect(completeHighRiskAction).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    } finally { vi.useRealTimers(); }
  });
});
