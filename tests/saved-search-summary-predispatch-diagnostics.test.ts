// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const engine = vi.hoisted(() => {
  const state: Record<string, unknown> = {}, captured: { listener?: (message: any, sender: any, respond: (response: any) => void) => any } = {};
  const stop = Error('Stop unrelated startup after capturing actual dispatcher'), event = { addListener: vi.fn() };
  return { state, captured, stop, auditReplies: [] as unknown[], rowRequests: [] as unknown[], browser: {
    runtime: { id: 'summary-predispatch', onInstalled: event, sendMessage: vi.fn(), onMessage: { addListener: vi.fn((listener: any) => { captured.listener = listener; throw stop; }) } },
    tabs: { onUpdated: event, onRemoved: event, onActivated: event },
    scripting: { executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) => [{ frameId: 0, result: await injection.func(...injection.args) }]) },
    storage: { local: { get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => Object.fromEntries(
      (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state)).map(key => [key, structuredClone(state[key])]))),
      set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(state, structuredClone(values)); }) } },
  } };
});
vi.mock('wxt/browser', () => ({ browser: engine.browser }));
import { entry, cleanupSummaryMassSetterToolbar, runAuditedSummaryPublicBatch } from '../src/modules/saved-search-summary-mass-setter/module.entry';
import { registerOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { captureSummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { isAuditStorageMutationEnvelope } from '../src/core/messaging/audit-storage-mutations';
import { resetObserverBus } from '../src/core/observer/observer-bus';

let scope: LifecycleScope, sequence = 0;
beforeEach(async () => {
  vi.clearAllMocks(); for (const key of Object.keys(engine.state)) delete engine.state[key];
  engine.auditReplies.length = 0; engine.rowRequests.length = 0;
  (window as any).happyDOM.setURL(`https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&case=${++sequence}`);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(engine.stop);
  installLocalAuditStorageMutationExecutor(async () => undefined)();
  engine.state[FEATURE_TOGGLES_STORAGE_KEY] = { 'saved-search-summary-mass-setter': true };
  engine.browser.runtime.sendMessage.mockImplementation((message: any) => new Promise(resolve => {
    if (message.operation?.kind === 'savedSearchSummaryPublicRowApply') engine.rowRequests.push(message);
    let answered = false;
    const respond = (response: unknown) => { if (!answered) { answered = true; if (isAuditStorageMutationEnvelope(message)) engine.auditReplies.push(response); resolve(response); } };
    const returned = engine.captured.listener!(message, { id: engine.browser.runtime.id, frameId: 0, tab: { id: 41, url: location.href }, url: location.href }, respond);
    // Audit218 must really reply through callback+true. The separately modelled
    // row transport supports native Promise replies; do not fabricate any ACK.
    if (returned !== true) {
      if (!isAuditStorageMutationEnvelope(message) && returned instanceof Promise) returned.then(respond);
      else respond(undefined);
    }
  }));
});
afterEach(async () => {
  await scope?.dispose(); cleanupSummaryMassSetterToolbar(document); resetObserverBus();
  for (const key of ['returnfields_machine', 'machines', 'dropdowns']) delete (window as any)[key];
  document.body.replaceChildren(); document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

async function mount(count = 18) {
  document.head.innerHTML = '<style>[data-testid="anonymous-add"].synthetic-native-focus { color: rgb(1, 2, 3); }</style>';
  document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody></tbody></table></form>';
  const form = document.querySelector<HTMLFormElement>('form')!, table = document.querySelector<HTMLTableElement>('table')!;
  const labels = Array<string>(count).fill('');
  let active: { line: number; selected: string; button: HTMLInputElement } | undefined;
  const hooks: { afterSet?: () => void } = {};
  const opaque = (node: HTMLInputElement) => Object.defineProperty(node, 'value', { get() { throw Error('Forbidden opaque value read'); } });
  const owner = { doAddEdit: vi.fn(() => {
    const { line, selected, button } = active!; labels[line - 1] = selected; active = undefined; render(); button.remove();
  }) };
  function render() {
    table.tBodies[0].innerHTML = labels.map((label, i) => `<tr id="returnfields_row_${i + 1}" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}">
      <td>&nbsp;</td><td data-field-name="rffield">Field ${i + 1}</td><td data-field-name="rfsummary">${label || '&nbsp;'}</td>
      ${['rfformula', 'rffunction', 'rfcustomlabel', 'rfsummarylabel', 'rfsortdir', 'rfwhenorderedby', 'rfextra'].map(key => `<td data-field-name="${key}">&nbsp;</td>`).join('')}</tr>`).join('')
      + '<tr data-testid="anonymous-add"><td colspan="10"><input id="inpt_rffield_14" name="inpt_rffield"><input type="hidden"></td></tr>';
    table.querySelectorAll<HTMLInputElement>('input').forEach(opaque);
  }
  const activate = vi.fn((line: number) => {
    render(); const row = document.getElementById(`returnfields_row_${line}`)!;
    const field = Object.assign(document.createElement('input'), { name: 'inpt_rffield' }); opaque(field);
    const input = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', name: 'inpt_rfsummary' }); opaque(input);
    row.querySelector('[data-field-name="rffield"]')!.replaceChildren(field); row.querySelector('[data-field-name="rfsummary"]')!.replaceChildren(input);
    const button = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
    button.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;'); button.addEventListener('click', () => owner.doAddEdit()); form.append(button);
    active = { line, selected: labels[line - 1], button };
    const controller = { name: 'rfsummary', inpt: input, textArray: ['', 'Group'], setAndClose: vi.fn((i: number) => { active!.selected = controller.textArray[i]; hooks.afterSet?.(); }) };
    Object.defineProperty(controller, 'valueArray', { get() { throw Error('Forbidden native option read'); } });
    Object.assign(window, { dropdowns: { summary: controller } });
  });
  table.addEventListener('click', event => { const cell = (event.target as Element).closest('td[data-field-name="rfsummary"]');
    if (cell && !active) activate(Number(cell.closest('tr')!.getAttribute('data-line-number'))); });
  render(); Object.assign(window, { returnfields_machine: owner, machines: { returnfields: owner }, dropdowns: {} });
  scope = new LifecycleScope(); await entry.onEnable?.({ scope, url: location.href } as never);
  const toolbar = document.querySelector<HTMLElement>('[data-testid="summary-mass-toolbar"]')!;
  const choice = toolbar.querySelector<HTMLSelectElement>('select')!, apply = toolbar.querySelector<HTMLButtonElement>('button')!;
  choice.value = 'GROUP'; choice.dispatchEvent(new Event('change'));
  return { form, table, toolbar, choice, apply, labels, activate, owner, hooks, initial: captureSummaryPublicCohort(document)! };
}
const diagnostic = (toolbar: HTMLElement, key: string) => toolbar.getAttribute(`data-nsp-summary-${key}`);
const audits = () => engine.state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string; resultPreview: string }[];

it.each(['busy', 'ownership', 'blocked', 'error', 'lifecycle'] as const)('projects bounded %s from the real acquisition without preparing for availability', async mode => {
  const prepare = vi.fn(() => {
    if (mode === 'error') throw Error('https://private.invalid/?secret=opaque');
    return mode === 'busy' ? 'busy' as const : mode === 'ownership' ? 'ownership' as const : false;
  });
  const resume = vi.fn();
  const participant = registerOwnedAppearance(document, { prepare, isCurrent: () => mode !== 'lifecycle', resume });
  try {
    const state = await mount(2);
    expect(state.apply.disabled).toBe(false); expect(prepare).not.toHaveBeenCalled(); expect(resume).not.toHaveBeenCalled();
    state.apply.click();
    await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'));
    expect(diagnostic(state.toolbar, 'capture-reason')).toBe(`appearance-${mode === 'error' ? 'blocked' : mode}`);
    expect(prepare).toHaveBeenCalledTimes(mode === 'lifecycle' ? 0 : 1);
    expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
    expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
    expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
    const tokens = state.toolbar.getAttributeNames().filter(name => name.startsWith('data-nsp-summary-')).map(name => state.toolbar.getAttribute(name));
    expect(tokens.join('|')).not.toMatch(/private|opaque|https|secret/);
    state.choice.dispatchEvent(new Event('change')); expect(diagnostic(state.toolbar, 'capture-reason')).toBe('none');
  } finally { participant.dispose(); }
});

it.each(['selection', 'page', 'cohort', 'eligible'] as const)('distinguishes %s capture refusal without auditing or changing the original cohort', async mode => {
  const state = await mount(2); let captureReason: string | undefined;
  if (mode === 'cohort') state.table.id = 'not-the-current-table';
  if (mode === 'eligible') state.initial.rows.forEach(row => row.node.setAttribute('disabled', ''));
  const result = await runAuditedSummaryPublicBatch(mode === 'selection' ? 'SUM' : 'GROUP', document,
    mode === 'page' ? `${location.href}#changed` : location.href, {}, () => true, undefined, value => { captureReason = value.captureReason; });
  expect(result).toMatchObject({ ok: false, count: 0 });
  expect(captureReason).toBe(mode === 'selection' || mode === 'page' ? 'page-or-selection' : mode === 'cohort' ? 'cohort-unavailable' : 'no-eligible-rows');
  expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
});

it('retains the first lifecycle refusal when the real postcapture participant check changes the route', async () => {
  const state = await mount(2), pageUrl = location.href;
  const trace: string[] = []; let armed = false, retired = false, captureReason: string | undefined;
  const participant = registerOwnedAppearance(document, {
    prepare: () => { trace.push('prepare'); return true; },
    isCurrent: () => {
      if (retired) { trace.push('retired'); return false; }
      if (armed) {
        trace.push('postcapture-route-change'); retired = true;
        window.history.replaceState(null, '', `${pageUrl}#changed-by-participant`);
        return false;
      }
      trace.push('current'); return true;
    },
    resume: () => { trace.push('resume'); },
  });
  try {
    const result = await runAuditedSummaryPublicBatch('GROUP', document, pageUrl, {}, () => true, undefined, value => {
      if (value.phase === 'none') { trace.push('acquired'); armed = true; }
      if (value.phase === 'capture') { trace.push('refused'); captureReason = value.captureReason; }
    });
    expect(location.href).toBe(`${pageUrl}#changed-by-participant`);
    expect(result).toMatchObject({ ok: false, count: 0 });
    expect(captureReason).toBe('appearance-lifecycle');
    expect(trace).toEqual(['current', 'prepare', 'current', 'current', 'acquired', 'postcapture-route-change', 'refused', 'retired']);
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
    expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  } finally { participant.dispose(); window.history.replaceState(null, '', pageUrl); }
});

it('records valid audit ACK and anonymous cosmetic revocation before row request; persists the first diagnostic beyond feedback timeout', async () => {
  const state = await mount(); let sawMarker = false;
  state.form.addEventListener('click', event => {
    if (event.target !== state.apply) return;
    sawMarker = Boolean(state.form.querySelector('[id^="nsp-summary-public-row-"]'));
    state.table.querySelector('[data-testid="anonymous-add"]')!.classList.add('synthetic-native-focus');
  });
  state.apply.click();
  await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
  expect(sawMarker).toBe(true); expect(engine.auditReplies).toHaveLength(2);
  expect(audits()[0].resultPreview).toContain('0 verified changes');
  expect(engine.rowRequests).toHaveLength(0); expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  expect(state.apply.disabled).toBe(false);
  expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row');
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('initial');
  expect(diagnostic(state.toolbar, 'witness-type')).toBe('attributes'); expect(diagnostic(state.toolbar, 'witness-zone')).toBe('anonymous-row');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('class');
  expect(diagnostic(state.toolbar, 'capture-reason')).toBe('none');
  const status = state.toolbar.querySelector('[role="status"]')!;
  const refusalMessage = 'Visible Summary change could not be completed. Review NetSuite before another action.';
  expect(status.textContent).toBe(refusalMessage);
  await new Promise(resolve => setTimeout(resolve, 3100));
  expect(status.textContent).toBe(refusalMessage);
  expect(audits()[0].status).toBe('blocked'); expect(audits()[0].resultPreview).toContain('0 verified changes');
  expect(engine.rowRequests).toHaveLength(0); expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row');
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('initial');
  expect(diagnostic(state.toolbar, 'witness-type')).toBe('attributes'); expect(diagnostic(state.toolbar, 'witness-zone')).toBe('anonymous-row');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('class');
  state.choice.dispatchEvent(new Event('change')); expect(diagnostic(state.toolbar, 'phase')).toBe('none');
  expect(status.textContent).toBe('');
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
  for (const key of ['reason', 'phase', 'type', 'zone', 'attribute', 'attribute-category', 'target-kind', 'technical-attribute']) {
    expect(diagnostic(state.toolbar, `witness-${key}`)).toBe('none');
  }
});

it('runs the unchanged 18x10 control through actual dispatcher, audit, receiver and confirmation without a fabricated notice', async () => {
  const state = await mount(); state.apply.click();
  await vi.waitFor(() => expect(audits()?.[0].status).toBe('success'), { timeout: 20000 });
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(18);
  expect(engine.rowRequests).toHaveLength(18); expect(diagnostic(state.toolbar, 'phase')).toBe('complete');
  expect(diagnostic(state.toolbar, 'row-request')).toBe('called'); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(diagnostic(state.toolbar, 'capture-reason')).toBe('none');
});

it('keeps correctly owned badge churn excluded while still traversing the real row boundary', async () => {
  const state = await mount(2);
  state.form.addEventListener('click', event => { if (event.target !== state.apply) return;
    const badge = document.createElement('span'); badge.dataset.nspInjected = 'line-id-overlay';
    state.table.querySelector('td')!.append(badge); badge.classList.add('nsp-line-id-badge-new'); });
  state.apply.click(); await vi.waitFor(() => expect(audits()?.[0].status).toBe('success'), { timeout: 10000 });
  expect(state.owner.doAddEdit).toHaveBeenCalledTimes(2); expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
});

describe('meaningful pre-audit drift remains refused', () => {
  it.each(['replace', 'owner', 'hidden', 'disabled', 'readonly', 'input', 'change', 'input-classifier-fault', 'committed', 'ancestor', 'private-attribute'])(
    '%s produces bounded first revocation without native work', async change => {
      const state = await mount(2);
      state.form.addEventListener('click', event => { if (event.target !== state.apply) return;
        const row = state.table.querySelector('[data-testid="anonymous-add"]')!, input = row.querySelector('input')!;
        if (change === 'replace') input.replaceWith(input.cloneNode(true));
        else if (change === 'owner') input.setAttribute('form', 'foreign-private-id');
        else if (['hidden', 'disabled', 'readonly'].includes(change)) input.setAttribute(change, '');
        else if (change === 'input-classifier-fault') { input.closest = () => { throw Error('Private diagnostic classifier failure'); }; input.dispatchEvent(new Event('input', { bubbles: true })); }
        else if (change === 'input' || change === 'change') input.dispatchEvent(new Event(change, { bubbles: true }));
        else if (change === 'committed') state.table.querySelector('tr[id] td')!.textContent = 'Changed neighbor';
        else if (change === 'ancestor') state.form.classList.add('changed-ancestor');
        else row.setAttribute('data-private-native-detail', 'https://private.invalid/?secret=opaque');
      });
      state.apply.click(); await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
      expect(state.activate).not.toHaveBeenCalled(); expect(engine.rowRequests).toHaveLength(0);
      expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row'); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
      const attributes = state.toolbar.getAttributeNames().filter(name => name.startsWith('data-nsp-summary-')).map(name => state.toolbar.getAttribute(name));
      expect(attributes.join('|')).not.toMatch(/private|opaque|https|secret|returnfields|foreign/);
      expect(diagnostic(state.toolbar, 'witness-attribute')).toBe(change === 'private-attribute' ? 'other' : ['owner', 'hidden', 'disabled', 'readonly', 'ancestor'].includes(change)
        ? ({ owner: 'form', ancestor: 'class' } as Record<string, string>)[change] ?? change : 'none');
      await scope.dispose(); expect(document.querySelector('[data-testid="summary-mass-toolbar"]')).toBeNull();
      expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
    });
});

it('distinguishes a real rejected audit from an observed intent ACK without overriding begin', async () => {
  const state = await mount(2); engine.browser.storage.local.set.mockRejectedValueOnce(Error('Private storage detail'));
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('audit-intent'));
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none'); expect(state.activate).not.toHaveBeenCalled();
});

it('calls an unresolved row request without calling it a native dispatch or inventing cleanup revocation', async () => {
  const state = await mount(2); state.hooks.afterSet = () => { Object.assign(window, { dropdowns: {} }); };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-request'));
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed'); expect(diagnostic(state.toolbar, 'row-request')).toBe('called');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none'); expect(state.apply.disabled).toBe(true);
  expect(state.owner.doAddEdit).not.toHaveBeenCalled();
});
