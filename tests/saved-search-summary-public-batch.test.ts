// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const transport = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  return {
    runtime: { id: 'summary-public-batch', sendMessage: vi.fn() },
    scripting: { executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) => [
      { frameId: 0, result: await injection.func(...injection.args) },
    ]) },
    storage: { local: {
      clear: vi.fn(async () => { Object.keys(state).forEach(key => delete state[key]); }),
      get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => Object.fromEntries(
        (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state)).map(key => [key, state[key]]))),
      set: vi.fn(async (next: Record<string, unknown>) => { Object.assign(state, next); }),
    } },
  };
});
vi.mock('wxt/browser', () => ({ browser: transport }));
import { entry, cleanupSummaryMassSetterToolbar, mountSummaryMassSetterToolbar, runAuditedSummaryPublicBatch } from '../src/modules/saved-search-summary-mass-setter/module.entry';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { isAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY, beginHighRiskAction, completeHighRiskAction } from '../src/core/storage/write-power-mode';
import { captureSummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { SUMMARY_PUBLIC_ROW_EVENT } from '../src/core/write/saved-search-summary-public-witness';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';

// Native widget callbacks/extension storage are doubles; the module, transport,
// background authorization, packaged MAIN receiver and witness are real.
function fixture(excluded: Record<number, string> = {}) {
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody></tbody></table></form>';
  const form = document.querySelector<HTMLFormElement>('form')!, table = document.querySelector<HTMLTableElement>('table')!;
  const labels = ['', '', '', '', ''];
  let active: { line: number; selected: string; button: HTMLInputElement } | undefined;
  const hooks: { afterSet?: (line: number) => void; afterCommit?: (line: number) => void } = {};
  const masked = (input: HTMLInputElement) => Object.defineProperty(input, 'value', { get() { throw Error('Masked value read'); } });
  function render() {
    table.tBodies[0].innerHTML = labels.map((label, index) => `<tr ${excluded[index + 1] ?? ''} id="returnfields_row_${index + 1}" data-line-number="${index + 1}" data-line-id="00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}">
      <td data-field-name="rffield">Field ${index + 1}</td><td data-field-name="rfsummary">${label || '&nbsp;'}</td>
      <td data-field-name="rfformula">Formula ${index + 1}<input type="hidden"></td><td data-field-name="rffunction">Function ${index + 1}</td>
      <td data-field-name="rfcustomlabel">Label ${index + 1}</td><td data-field-name="marker"><input type="checkbox" ${index % 2 === 0 ? 'checked' : ''}></td></tr>`).join('');
    table.querySelectorAll<HTMLInputElement>('input[type="hidden"]').forEach(masked);
  }
  const owner = { doAddEdit: vi.fn(() => {
    if (!active) throw Error('Missing editor');
    const { line, selected, button } = active; labels[line - 1] = selected; active = undefined; render(); button.remove(); hooks.afterCommit?.(line);
  }) };
  const activate = vi.fn((line: number) => {
    render(); const row = document.getElementById(`returnfields_row_${line}`)!;
    const field = Object.assign(document.createElement('input'), { name: 'inpt_rffield' }); masked(field);
    const summary = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', name: 'inpt_rfsummary' }); masked(summary);
    row.querySelector('[data-field-name="rffield"]')!.replaceChildren(field);
    row.querySelector('[data-field-name="rfsummary"]')!.replaceChildren(summary);
    const button = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
    button.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;'); button.addEventListener('click', () => owner.doAddEdit()); form.append(button);
    active = { line, selected: labels[line - 1], button };
    const controller = { name: 'rfsummary', inpt: summary, textArray: ['', 'Group', 'Count'], setAndClose: vi.fn((index: number) => {
      active!.selected = controller.textArray[index]; hooks.afterSet?.(line);
    }) };
    Object.defineProperty(controller, 'valueArray', { get() { throw Error('Masked option read'); } });
    Object.assign(window, { dropdowns: { summary: controller } });
  });
  table.addEventListener('click', event => {
    const cell = (event.target as Element).closest('td[data-field-name="rfsummary"]');
    if (cell && !active && cell.closest('table') === table) activate(Number(cell.closest('tr')!.getAttribute('data-line-number')));
  });
  render(); Object.assign(window, { returnfields_machine: owner, machines: { returnfields: owner }, dropdowns: {} });
  return { labels, table, owner, activate, hooks, render };
}
let scope: LifecycleScope;
let sequence = 0;
async function enable() {
  scope = new LifecycleScope();
  await entry.onEnable?.({ scope, url: location.href } as never);
  return document.querySelector<HTMLElement>('[data-testid="summary-mass-toolbar"]')!;
}
const choose = (toolbar: HTMLElement, value: string) => {
  const select = toolbar.querySelector<HTMLSelectElement>('[data-testid="summary-mass-select"]')!;
  select.value = value; select.dispatchEvent(new Event('change'));
  return toolbar.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!;
};
const status = (toolbar: HTMLElement) => toolbar.querySelector('[data-testid="summary-mass-status"]')!.textContent;
describe('public Summary module batch with actual receiver and confirmation', () => {
  beforeEach(async () => {
    (window as any).happyDOM.setURL(`https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&test=${++sequence}`);
    await transport.storage.local.clear();
    await transport.storage.local.set({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': true } });
    transport.runtime.sendMessage.mockImplementation((message: unknown) => isAuditStorageMutationRequest(message)
      ? runAuditStorageMutationInBackground(message, { id: transport.runtime.id })
      : runPageWriteOperationInBackground(message, { frameId: 0, id: transport.runtime.id, tab: { id: 41, url: location.href }, url: location.href }));
    transport.scripting.executeScript.mockClear();
  });
  afterEach(async () => {
    await scope?.dispose(); cleanupSummaryMassSetterToolbar(document); resetObserverBus();
    for (const key of ['returnfields_machine', 'machines', 'dropdowns']) delete (window as any)[key];
    document.body.replaceChildren();
  });
  it('enables from committed rows and applies Group then None with complete redraw and exact restoration', async () => {
    const native = fixture(), before = captureSummaryPublicCohort(document)!;
    const toolbar = await enable(), group = choose(toolbar, 'GROUP');
    expect(group.disabled).toBe(false); expect(native.activate).not.toHaveBeenCalled();
    group.click();
    await vi.waitFor(() => expect(status(toolbar)).toContain('Applied to 5'));
    expect(native.labels).toEqual(['Group', 'Group', 'Group', 'Group', 'Group']);
    const none = choose(toolbar, ''); expect(none.disabled).toBe(false); none.click();
    await vi.waitFor(() => expect(captureSummaryPublicCohort(document)?.matrix).toEqual(before.matrix));
    await vi.waitFor(() => expect(status(toolbar)).toContain('Applied to 5'));
    expect(native.owner.doAddEdit).toHaveBeenCalledTimes(10);
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
    const audits = (await transport.storage.local.get(HIGH_RISK_AUDIT_LOG_STORAGE_KEY))[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[];
    expect(audits.slice(0, 2).map(audit => audit.status)).toEqual(['success', 'success']);
  });
  it('reports a real unchanged no-op, refuses zero eligible rows and refuses an active editor', async () => {
    const native = fixture(), toolbar = await enable();
    choose(toolbar, '').click();
    await vi.waitFor(() => expect(status(toolbar)).toContain('already have'));
    expect(transport.scripting.executeScript).not.toHaveBeenCalled();
    for (const row of document.querySelectorAll('tr')) row.setAttribute('aria-disabled', 'true');
    expect(choose(toolbar, 'GROUP').disabled).toBe(true);
    for (const row of document.querySelectorAll('tr')) row.removeAttribute('aria-disabled');
    native.activate(1); expect(choose(toolbar, 'GROUP').disabled).toBe(true);
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
  });
  it('locks after an unknown second row and never retries an already committed prefix', async () => {
    const native = fixture(), toolbar = await enable();
    native.hooks.afterSet = line => { if (line === 2) (window as any).dropdowns = {}; };
    choose(toolbar, 'GROUP').click();
    await vi.waitFor(() => expect(status(toolbar)).toContain('could not be completed'));
    expect(native.owner.doAddEdit).toHaveBeenCalledOnce(); expect(native.labels).toEqual(['Group', '', '', '', '']);
    expect(choose(toolbar, 'GROUP').disabled).toBe(true);
    choose(toolbar, 'GROUP').click(); expect(native.owner.doAddEdit).toHaveBeenCalledOnce();
  });
  it('OFF during a native callback prevents OK and removes marker, toolbar and observers', async () => {
    const native = fixture(), toolbar = await enable();
    const baseline = getObserverBusDiagnostics().activeSubscriptions;
    native.hooks.afterSet = () => { void scope.dispose(); };
    choose(toolbar, 'GROUP').click();
    await vi.waitFor(() => expect(toolbar.isConnected).toBe(false));
    expect(native.owner.doAddEdit).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBeLessThan(baseline);
  });
  it('accounts for unchanged rows while preserving initial batch fingerprint across fresh row requests', async () => {
    const native = fixture(); native.labels[0] = 'Group'; native.render();
    const initial = captureSummaryPublicCohort(document)!; await enable();
    const before = transport.runtime.sendMessage.mock.calls.length;
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: true, count: 4, unchangedCount: 1 });
    const operations = transport.runtime.sendMessage.mock.calls.slice(before).map(([message]) => (message as any).operation)
      .filter(operation => operation?.kind === 'savedSearchSummaryPublicRowApply');
    expect(operations).toHaveLength(4);
    expect(operations.every(operation => operation.batchFingerprint === initial.fingerprint)).toBe(true);
    expect(new Set(operations.map(operation => operation.baselineFingerprint)).size).toBe(4);
    expect(new Set(operations.map(operation => operation.nonce)).size).toBe(4);
    expect(native.owner.doAddEdit).toHaveBeenCalledTimes(4);
  });
  it('changes only eligible rows and preserves disabled and hidden neighbors across redraws', async () => {
    const native = fixture({ 2: 'aria-disabled="true"', 4: 'hidden' }); await enable();
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: true, count: 3 });
    expect(native.labels).toEqual(['Group', '', 'Group', '', 'Group']);
    expect(native.activate.mock.calls.map(([line]) => line)).toEqual([1, 3, 5]);
  });
  it('blocks same-node ABA during audit before any native effect and removes its pre-audit witness', async () => {
    const native = fixture(); await enable();
    let release!: () => void, started!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
    const begin = async (...args: Parameters<typeof beginHighRiskAction>) => { const intent = await beginHighRiskAction(...args); started(); await pending; return intent; };
    const result = runAuditedSummaryPublicBatch('GROUP', document, location.href, { begin });
    await ready;
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(1);
    const row = document.querySelector('tr')!, parent = row.parentNode!, next = row.nextSibling;
    row.remove(); parent.insertBefore(row, next); release();
    await expect(result).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.activate).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
  });
  it('keeps the last certified witness through audit completion and rejects post-commit ABA', async () => {
    const native = fixture(); await enable();
    let release!: () => void, started!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
    const complete = async (...args: Parameters<typeof completeHighRiskAction>) => { started(); await pending; return completeHighRiskAction(...args); };
    const result = runAuditedSummaryPublicBatch('GROUP', document, location.href, { complete });
    await ready;
    expect(native.owner.doAddEdit).toHaveBeenCalledTimes(5);
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(1);
    const row = document.querySelector('tr')!, clone = row.cloneNode(true) as Element; row.replaceWith(clone); clone.replaceWith(row);
    release(); await expect(result).resolves.toMatchObject({ ok: false, count: 5 });
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
    expect(document.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!.disabled).toBe(true);
  });
  it('loses no prefix accounting when a fresh policy check disables the next dispatch', async () => {
    const native = fixture(); await enable();
    const route = transport.runtime.sendMessage.getMockImplementation()!;
    let rows = 0;
    transport.runtime.sendMessage.mockImplementation(async (message: unknown) => {
      if ((message as any)?.operation?.kind === 'savedSearchSummaryPublicRowApply' && ++rows === 2)
        await transport.storage.local.set({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'saved-search-summary-mass-setter': false } });
      return route(message);
    });
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: false, count: 1 });
    expect(native.activate).toHaveBeenCalledOnce(); expect(native.labels).toEqual(['Group', '', '', '', '']);
  });
  it('does not accept the notice without the actual returned receipt or retry an uncertain first commit', async () => {
    const native = fixture(), toolbar = await enable();
    transport.scripting.executeScript.mockImplementationOnce(async injection => { await injection.func(...injection.args); throw Error('Lost native result'); });
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.owner.doAddEdit).toHaveBeenCalledOnce(); expect(native.labels[0]).toBe('Group');
    expect(choose(toolbar, 'GROUP').disabled).toBe(true);
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.activate).toHaveBeenCalledOnce();
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
  });
  it('refuses a post-notice clone ABA with zero accepted receipts and no following activation', async () => {
    const native = fixture(); await enable();
    document.addEventListener(SUMMARY_PUBLIC_ROW_EVENT, function tamper(event) {
      if (JSON.parse((event as CustomEvent<string>).detail).phase !== 'final') return;
      document.removeEventListener(SUMMARY_PUBLIC_ROW_EVENT, tamper, true);
      const row = document.querySelector('tr')!, clone = row.cloneNode(true) as Element; row.replaceWith(clone); clone.replaceWith(row);
    }, true);
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.activate).toHaveBeenCalledOnce(); expect(native.owner.doAddEdit).toHaveBeenCalledOnce();
  });
  it('creates its observer before audit, rejects a concurrent batch and aborts without effects while audit is held', async () => {
    const native = fixture(); await enable();
    let release!: () => void, started!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
    const begin = async (...args: Parameters<typeof beginHighRiskAction>) => { const intent = await beginHighRiskAction(...args); started(); await pending; return intent; };
    const result = runAuditedSummaryPublicBatch('GROUP', document, location.href, { begin }, () => !scope.signal.aborted, scope.signal);
    await ready;
    const marker = document.querySelector('[id^="nsp-summary-public-row-"]'); expect(marker).not.toBeNull();
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: false, count: 0 });
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBe(marker);
    await scope.dispose(); expect(marker!.isConnected).toBe(false);
    release(); await expect(result).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.activate).not.toHaveBeenCalled();
  });
  it('does not mutate when audit intent storage fails, and releases its witness for a new action', async () => {
    const native = fixture(); await enable();
    const begin = vi.fn(async () => { throw Error('Storage unavailable'); });
    await expect(runAuditedSummaryPublicBatch('GROUP', document, location.href, { begin })).resolves.toMatchObject({ ok: false, count: 0 });
    expect(native.activate).not.toHaveBeenCalled();
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
    await expect(runAuditedSummaryPublicBatch('GROUP', document)).resolves.toMatchObject({ ok: true, count: 5 });
  });
  it('reports pending audit finalization without discarding five confirmed changes or leaking resources', async () => {
    const native = fixture(); await enable();
    const complete = vi.fn(async () => { throw Error('Finalization unavailable'); });
    await expect(runAuditedSummaryPublicBatch('GROUP', document, location.href, { complete })).resolves.toMatchObject({ ok: true, count: 5, auditPending: true });
    expect(native.owner.doAddEdit).toHaveBeenCalledTimes(5);
    expect(document.querySelectorAll('[id^="nsp-summary-public-row-"]')).toHaveLength(0);
  });
  it('aborts a detached toolbar transaction without disposing its synchronous replacement', async () => {
    const native = fixture(); await enable(); cleanupSummaryMassSetterToolbar(document);
    let release!: () => void, started!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; }), ready = new Promise<void>(resolve => { started = resolve; });
    const begin = async (...args: Parameters<typeof beginHighRiskAction>) => { const intent = await beginHighRiskAction(...args); started(); await pending; return intent; };
    const old = mountSummaryMassSetterToolbar(document, { begin }, location.href, { scope, url: location.href })!;
    choose(old, 'GROUP').click(); await ready;
    const marker = document.querySelector('[id^="nsp-summary-public-row-"]')!;
    old.remove();
    const replacement = mountSummaryMassSetterToolbar(document, {}, location.href, { scope, url: location.href })!;
    try {
      await vi.waitFor(() => expect(marker.isConnected).toBe(false));
      expect(replacement.isConnected).toBe(true);
      expect(native.activate).not.toHaveBeenCalled();
    } finally { release(); }
    await vi.waitFor(async () => {
      const audits = (await transport.storage.local.get(HIGH_RISK_AUDIT_LOG_STORAGE_KEY))[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[];
      expect(audits[0].status).toBe('blocked');
    });
    expect(native.activate).not.toHaveBeenCalled();
    expect(replacement.isConnected).toBe(true);
    await vi.waitFor(() => expect(replacement.querySelector<HTMLButtonElement>('[data-testid="summary-mass-apply-btn"]')!.disabled).toBe(false));
  });
});
