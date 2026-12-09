// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { scriptNoteFixtureRows } from './fixtures/script-note-range-rows';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../src/core/storage/write-power-mode', () => ({
  beginHighRiskAction: vi.fn(async () => ({ id: 'intent', status: 'intent-recorded' })),
  authorizeHighRiskDelegation: vi.fn(async () => ({ id: 'intent', status: 'delegation-authorized' })),
  completeHighRiskAction: vi.fn(async () => undefined),
}));
import { SublistPaginationEnhancerEntry } from '../src/modules/sublist-pagination-enhancer/module.entry';
import { authorizeHighRiskDelegation, beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import live from '../src/modules/script-log-live-mode/module.entry';
const fixture = readFileSync(resolve(__dirname, 'fixtures/script-note-range.html'), 'utf8');
const url = 'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9001';
describe('script-note range probe entry', () => {
  afterEach(async () => { vi.mocked(beginHighRiskAction).mockClear(); vi.mocked(authorizeHighRiskDelegation).mockReset(); vi.mocked(authorizeHighRiskDelegation).mockResolvedValue({ id: 'intent', status: 'delegation-authorized' } as never); vi.mocked(completeHighRiskAction).mockReset(); vi.mocked(completeHighRiskAction).mockResolvedValue(undefined as never); await live.onDisable(); document.body.innerHTML = ''; });
  it('mounts one explicit probe after the native data sibling, never in the form or table', async () => {
    document.body.innerHTML = fixture;
    (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry();
    try {
      entry.onEnable({ url, settings: { autoExpand: false } });
      const probe = document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]');
      expect(probe?.type).toBe('button');
      expect(document.querySelector('#scriptnote_main_form [data-testid="script-note-range-probe"]')).toBeNull();
      expect(document.querySelector('#scriptnote__tab [data-nsp-injected]')).toBeNull();
    } finally { entry.onDisable(); }
  });
  it('accepts only new coherent native rows after the one fixed key sequence', async () => {
    document.body.innerHTML = fixture;
    (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry();
    const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!;
    const table = document.querySelector<HTMLTableElement>('#scriptnote__tab')!;
    input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') input.value = '26 to 50 of 50';
      if (event.key === 'Enter') table.tBodies[0].innerHTML = scriptNoteFixtureRows(1026);
    });
    try {
      entry.onEnable({ url, settings: { autoExpand: false } });
      document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click();
      await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' })));
    } finally { entry.onDisable(); }
  });
  it('refuses unknown and active Live Mode ownership', async () => {
    document.body.innerHTML = fixture;
    (window as any).happyDOM.setURL(url);
    const unknown = new SublistPaginationEnhancerEntry();
    unknown.onEnable({ url, settings: { autoExpand: false } });
    expect(document.querySelector('[data-testid="script-note-range-probe"]')).toBeNull();
    unknown.onDisable();
    await live.onEnable({ url });
    const toggle = document.querySelector<HTMLInputElement>('#nsp-script-log-live-mode input[type="checkbox"]')!;
    toggle.checked = true; toggle.dispatchEvent(new Event('change'));
    const active = new SublistPaginationEnhancerEntry();
    try {
      active.onEnable({ url, settings: { autoExpand: false } });
      expect(document.querySelector('[data-testid="script-note-range-probe"]')).toBeNull();
    } finally { active.onDisable(); }
  });
  it('keeps the probe locked until a deferred audit completion settles', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    let release!: () => void; vi.mocked(completeHighRiskAction).mockImplementation(() => new Promise(resolve => { release = () => resolve(undefined as never); }));
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const table = document.querySelector<HTMLTableElement>('#scriptnote__tab')!;
    input.addEventListener('keydown', event => { if (event.key === 'ArrowDown') input.value = '26 to 50 of 50'; if (event.key === 'Enter') table.tBodies[0].innerHTML = scriptNoteFixtureRows(2026); });
    try { entry.onEnable({ url, settings: { autoExpand: false } }); const button = document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!; button.click(); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledOnce()); expect(button.disabled).toBe(true); button.click(); expect(beginHighRiskAction).toHaveBeenCalledOnce(); release(); await vi.waitFor(() => expect(button.getAttribute('aria-busy')).toBe('false')); expect(button.disabled).toBe(true); } finally { entry.onDisable(); }
  });
  it('keeps an unresolved audit locked after completion rejects', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    vi.mocked(completeHighRiskAction).mockRejectedValue(new Error('storage failed'));
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const table = document.querySelector<HTMLTableElement>('#scriptnote__tab')!;
    input.addEventListener('keydown', event => { if (event.key === 'ArrowDown') input.value = '26 to 50 of 50'; if (event.key === 'Enter') table.tBodies[0].innerHTML = scriptNoteFixtureRows(3026); });
    try { entry.onEnable({ url, settings: { autoExpand: false } }); const button = document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!; button.click(); await vi.waitFor(() => expect(button.textContent).toContain('Probe')); expect(button.disabled).toBe(true); button.click(); expect(beginHighRiskAction).toHaveBeenCalledOnce(); } finally { entry.onDisable(); }
  });
  it('does not dispatch when disabled while audit intent is deferred', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce()); entry.onDisable(); release({ id: 'intent', status: 'intent-recorded' }); await Promise.resolve(); await Promise.resolve(); expect(keys).not.toHaveBeenCalled();
  });
  it('does not acknowledge a label-only transition and records timeout', async () => {
    vi.useFakeTimers(); document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!;
    input.addEventListener('keydown', event => { if (event.key === 'ArrowDown') input.value = '26 to 50 of 50'; });
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.advanceTimersByTimeAsync(10_000); expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'timeout' })); } finally { entry.onDisable(); vi.useRealTimers(); }
  });
  it('does not retry after a timeout with unchanged native label and rows', async () => {
    vi.useFakeTimers(); document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); const button = document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!; button.click(); await vi.advanceTimersByTimeAsync(10_000); expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'timeout' })); expect(button.disabled).toBe(true); expect(button.getAttribute('aria-busy')).toBe('false'); button.click(); expect(beginHighRiskAction).toHaveBeenCalledOnce(); expect(keys).toHaveBeenCalledTimes(2); } finally { entry.onDisable(); vi.useRealTimers(); }
  });
  it('blocks dispatch when a duplicate range input appears during deferred intent', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce()); const duplicate = input.cloneNode() as HTMLInputElement; document.body.append(duplicate); release({ id: 'intent', status: 'intent-recorded' }); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }))); expect(keys).not.toHaveBeenCalled(); } finally { entry.onDisable(); }
  });
  it('blocks dispatch when an optional native date filter is added during deferred intent', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce()); const date = document.createElement('input'); date.id = 'ScriptNote_DATEfrom'; date.name = 'ScriptNote_DATEfrom'; date.value = '01/01/2026'; document.getElementById('scriptnote_main_form')!.append(date); release({ id: 'intent', status: 'intent-recorded' }); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }))); expect(keys).not.toHaveBeenCalled(); } finally { entry.onDisable(); }
  });
  it('does not read a hidden known date value while refusing the profile', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); const hidden = document.createElement('input'); hidden.id = 'ScriptNote_DATEfrom'; hidden.name = 'ScriptNote_DATEfrom'; hidden.type = 'text'; hidden.hidden = true; const read = vi.fn(() => 'private'); Object.defineProperty(hidden, 'value', { get: read }); document.getElementById('scriptnote_main_form')!.append(hidden); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry(); try { entry.onEnable({ url, settings: { autoExpand: false } }); expect(read).not.toHaveBeenCalled(); expect(document.querySelector('[data-testid="script-note-range-probe"]')).toBeNull(); } finally { entry.onDisable(); }
  });
  it('blocks a present date value drift after dispatch instead of reporting success', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); const date = document.createElement('input'); date.id = 'ScriptNote_DATEfrom'; date.name = 'ScriptNote_DATEfrom'; date.value = '01/01/2026'; document.getElementById('scriptnote_main_form')!.append(date); await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const table = document.querySelector<HTMLTableElement>('#scriptnote__tab')!;
    input.addEventListener('keydown', event => { if (event.key === 'ArrowDown') input.value = '26 to 50 of 50'; if (event.key === 'Enter') { date.value = '02/01/2026'; table.tBodies[0].innerHTML = scriptNoteFixtureRows(6026); } });
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }))); expect(completeHighRiskAction).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' })); } finally { entry.onDisable(); }
  });
  it('blocks key dispatch when the same pathname changes record during deferred intent', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce()); (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9002'); release({ id: 'intent', status: 'intent-recorded' }); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }))); expect(keys).not.toHaveBeenCalled(); } finally { entry.onDisable(); }
  });
  it('finalizes the authorized audit when the target changes during deferred authorization', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(authorizeHighRiskDelegation).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(authorizeHighRiskDelegation).toHaveBeenCalledOnce()); (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/scripting/script.nl?id=9002'); const authorized = { id: 'authorized', status: 'delegation-authorized' }; release(authorized); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(authorized, expect.objectContaining({ status: 'blocked' }))); expect(keys).not.toHaveBeenCalled(); } finally { entry.onDisable(); }
  });
  it('blocks dispatch when the captured public role trigger text changes during intent', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); await live.onEnable({ url }); let release!: (value: any) => void;
    vi.mocked(beginHighRiskAction).mockImplementationOnce(() => new Promise(resolve => { release = resolve; }) as any);
    const entry = new SublistPaginationEnhancerEntry(); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; const keys = vi.fn(); input.addEventListener('keydown', keys);
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(beginHighRiskAction).toHaveBeenCalledOnce()); document.querySelector<HTMLButtonElement>('button[aria-label="Change Role"]')!.innerText = 'Changed context'; release({ id: 'intent', status: 'intent-recorded' }); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }))); expect(keys).not.toHaveBeenCalled(); } finally { entry.onDisable(); }
  });
  it('acknowledges the supported five-row final tail for a total of 30', async () => {
    document.body.innerHTML = fixture; (window as any).happyDOM.setURL(url); const input = document.querySelector<HTMLInputElement>('#inpt_scriptnoterange_3')!; input.value = '1 to 25 of 30'; await live.onEnable({ url });
    const entry = new SublistPaginationEnhancerEntry(); const table = document.querySelector<HTMLTableElement>('#scriptnote__tab')!;
    input.addEventListener('keydown', event => { if (event.key === 'ArrowDown') input.value = '26 to 30 of 30'; if (event.key === 'Enter') table.tBodies[0].innerHTML = scriptNoteFixtureRows(4026, 5); });
    try { entry.onEnable({ url, settings: { autoExpand: false } }); document.querySelector<HTMLButtonElement>('[data-testid="script-note-range-probe"]')!.click(); await vi.waitFor(() => expect(completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }))); } finally { entry.onDisable(); }
  });
});
