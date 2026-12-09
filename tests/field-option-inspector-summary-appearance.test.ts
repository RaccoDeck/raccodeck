// @vitest-environment happy-dom
// Summary222 real-boundary tests: IO/native widgets below are synthetic. Production
// lifecycle/adapter, audit dispatcher/FIFO, evidence reader and row receiver run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const engine = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const captured: { listener?: (message: any, sender: any, respond: (response: unknown) => void) => any } = {};
  const stop = Error('Stop unrelated startup after capturing actual dispatcher'), event = { addListener: vi.fn() };
  const io: { auditGate?: Promise<void>; release?: () => void; beforeSet?: (values: Record<string, unknown>) => Promise<void> | void;
    beforeRead?: () => Promise<void> | void; afterRowReply?: () => Promise<void> | void } = {};
  return { state, captured, stop, io, auditReplies: [] as unknown[], rowRequests: [] as unknown[], nativeOutcomes: [] as string[], reads: [] as string[], readStatuses: [] as string[], browser: {
    runtime: { id: 'summary-headers-repro', onInstalled: event, sendMessage: vi.fn(), getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })),
      onMessage: { addListener: vi.fn((listener: any) => { captured.listener = listener; throw stop; }) } },
    tabs: { onUpdated: event, onRemoved: event, onActivated: event },
    // Explicit synthetic MAIN executors evaluate the actual packaged source.
    // They never synthesize an operation result, audit ACK, notice or receipt.
    scripting: { executeScript: vi.fn(async (injection: { args: [string]; func: (source: string) => Promise<unknown> }) =>
      [{ documentId: 'summary-headers-document', frameId: 0, result: await injection.func(...injection.args) }]) },
    userScripts: { execute: vi.fn(async ({ js }: { js: [{ code: string }] }) => {
      await io.beforeRead?.();
      return [{ documentId: 'summary-headers-document', frameId: 0,
        result: await new Function('window', 'document', 'location', `return ${js[0].code}`)(window, document, window.location) }];
    }) },
    storage: { local: {
      get: vi.fn(async (keys?: string | string[] | Record<string, unknown>) => Object.fromEntries(
        (Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : keys ? Object.keys(keys) : Object.keys(state))
          .map(key => [key, structuredClone(state[key])]))),
      set: vi.fn(async (values: Record<string, unknown>) => { await io.beforeSet?.(values); await io.auditGate; Object.assign(state, structuredClone(values)); }),
    } },
  } };
});
vi.mock('wxt/browser', () => ({ browser: engine.browser }));
import { entry, cleanupSummaryMassSetterToolbar } from '../src/modules/saved-search-summary-mass-setter/module.entry';
import headers from '../src/modules/fixed-sublist-headers/module.entry';
import { SUBLIST_PAINT_SAMPLING_ATTRIBUTE } from '../src/modules/fixed-sublist-headers/sublist-surfaces';
import { NATIVE_POPUP_DOCUMENT_ATTRIBUTE } from '../src/core/page-bridge/native-popup-evidence-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import { captureSummaryPublicCohort } from '../src/core/write/saved-search-summary-public-cohort';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { isAuditStorageMutationEnvelope } from '../src/core/messaging/audit-storage-mutations';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import finder from '../src/modules/field-option-inspector/module.entry';
import * as draftFacade from '../src/core/write/saved-search-draft';
import * as draftTransport from '../src/core/page-bridge/page-write-runner';
import * as draftAudit from '../src/core/storage/write-power-mode';
import { registerSavedSearchDraftRuntime } from '../src/core/write/saved-search-draft-authorization';
import { tryAcquireOwnedAppearance as acquireAppearance, type OwnedAppearanceLease } from '../src/core/ui-kit/owned-appearance-coordination';
const leases: OwnedAppearanceLease[] = [];
function tryAcquireOwnedAppearance(doc: Document) {
  const lease = acquireAppearance(doc); if (lease) leases.push(lease); return lease;
}

const scopes: LifecycleScope[] = [];
let headerContext: FeatureContext | undefined, sequence = 0;
type EventName = { target: 'BODY' | 'HTML'; attribute: string; operation: 'set' | 'remove'; witnessOpen: boolean };
const names: EventName[] = [];
const diagnostic = (toolbar: HTMLElement, key: string) => toolbar.getAttribute(`data-nsp-summary-${key}`);
const audits = () => engine.state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string; resultPreview: string }[];
const idleTurn = () => new Promise<void>(resolve => setTimeout(resolve, 20));

beforeEach(async () => {
  vi.clearAllMocks(); names.length = 0; engine.reads.length = 0; engine.readStatuses.length = 0; engine.auditReplies.length = 0; engine.rowRequests.length = 0;
  engine.nativeOutcomes.length = 0;
  engine.io.auditGate = undefined; engine.io.release = undefined; engine.io.beforeSet = undefined; engine.io.beforeRead = undefined; engine.io.afterRowReply = undefined; headerContext = undefined;
  for (const key of Object.keys(engine.state)) delete engine.state[key];
  (window as any).happyDOM.setURL(`https://123.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&case=coexistence-${++sequence}`);
  document.documentElement.innerHTML = '<head></head><body class="uir-classic"></body>';
  document.documentElement.removeAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE);
  vi.stubGlobal('defineBackground', (setup: () => void) => setup);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { default: setup } = await import('../entrypoints/background');
  expect(() => (setup as unknown as () => void)()).toThrow(engine.stop);
  // Explicitly retire the local executor shortcut: use real runtime audit route.
  installLocalAuditStorageMutationExecutor(async () => undefined)();
  engine.state[FEATURE_TOGGLES_STORAGE_KEY] = { 'saved-search-summary-mass-setter': true, 'fixed-sublist-headers': true };
  engine.browser.runtime.sendMessage.mockImplementation((message: any) => new Promise(resolve => {
    if (message.operation?.kind === 'savedSearchSummaryPublicRowApply') engine.rowRequests.push(message);
    if (message.command === 'nativePopupEvidence') engine.reads.push(String(message.payload.phase));
    let answered = false;
    const respond = (response: unknown) => {
      if (answered) return; answered = true;
      if (isAuditStorageMutationEnvelope(message)) engine.auditReplies.push(response);
      if (message.operation?.kind === 'savedSearchSummaryPublicRowApply') engine.nativeOutcomes.push(String((response as any)?.result?.data?.outcome ?? 'invalid'));
      if (message.command === 'nativePopupEvidence') engine.readStatuses.push(String((response as any)?.result?.data?.status ?? 'invalid'));
      resolve(response);
    };
    const returned = engine.captured.listener!(message, { id: engine.browser.runtime.id, frameId: 0,
      documentId: 'summary-headers-document', tab: { id: 219, url: location.href }, url: location.href }, respond);
    // Audit must answer by the actual callback+true route. The separate
    // synthetic browser IO supports the existing row/read Promise transports.
    if (returned !== true) {
      if (!isAuditStorageMutationEnvelope(message) && returned instanceof Promise) returned.then(async (response: unknown) => {
        if (message.operation?.kind === 'savedSearchSummaryPublicRowApply') await engine.io.afterRowReply?.();
        respond(response);
      });
      else respond(undefined);
    }
  }));
  for (const [node, target] of [[document.body, 'BODY'], [document.documentElement, 'HTML']] as const) {
    const set = node.setAttribute.bind(node), remove = node.removeAttribute.bind(node);
    const record = (attribute: string, operation: EventName['operation']) => {
      if (![SUBLIST_PAINT_SAMPLING_ATTRIBUTE, NATIVE_POPUP_DOCUMENT_ATTRIBUTE, 'data-nsp-fixed-sublist-headers'].includes(attribute)) return;
      names.push({ target, attribute, operation, witnessOpen: Boolean(document.querySelector('[id^="nsp-summary-public-row-"]')) });
    };
    vi.spyOn(node, 'setAttribute').mockImplementation((name, value) => { record(name, 'set'); set(name, value); });
    vi.spyOn(node, 'removeAttribute').mockImplementation(name => { record(name, 'remove'); remove(name); });
  }
});

async function disposeAll() {
  engine.io.release?.(); engine.io.auditGate = undefined;
  for (const scope of scopes.splice(0).reverse()) await scope.dispose();
  await finder.onDisable?.({ url: location.href });
  if (headerContext) await headers.onDisable?.(headerContext);
  cleanupSummaryMassSetterToolbar(document);
}
afterEach(async () => {
  for (const lease of leases.splice(0)) lease.release();
  await disposeAll(); resetObserverBus();
  for (const key of ['returnfields_machine', 'machines', 'dropdowns', 'setRfType']) Reflect.deleteProperty(window, key);
  document.body.replaceChildren(); document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

function fixture(options: { preserveAnonymous?: boolean } = {}) {
  document.body.innerHTML = '<form id="returnfields_form"><div class="uir-machine-table-container"><table id="returnfields_splits" style="background-color:#ffffff"><thead><tr><th>Field</th><th>Summary</th></tr></thead><tbody></tbody></table></div></form>';
  const form = document.querySelector<HTMLFormElement>('form')!, table = document.querySelector<HTMLTableElement>('table')!;
  const labels = Array<string>(18).fill('');
  const hooks: { afterSet?: () => void; afterCommit?: () => void; focusAfterCommit?: boolean } = {};
  let active: { line: number; selected: string; button: HTMLInputElement } | undefined;
  const opaque = (node: HTMLInputElement) => {
    if (!Object.hasOwn(node, 'value')) Object.defineProperty(node, 'value', { get() { throw Error('Forbidden opaque input read'); } });
  };
  const owner = { doAddEdit: vi.fn(() => {
    const { line, selected, button } = active!; labels[line - 1] = selected; active = undefined; render(); button.remove();
    if (hooks.focusAfterCommit) table.querySelector<HTMLInputElement>('[data-testid="anonymous-add"] input')!.focus();
    hooks.afterCommit?.();
  }) };
  function render() {
    const retained = options.preserveAnonymous ? Array.from(table.querySelectorAll<HTMLElement>('[data-testid="anonymous-add"],[data-testid="anonymous-spacer"]')) : [];
    retained.forEach(node => node.remove());
    table.tBodies[0].innerHTML = labels.map((label, i) => `<tr id="returnfields_row_${i + 1}" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}">
      <td><input type="checkbox"${i % 2 ? ' checked' : ''}></td><td data-field-name="rffield">Field ${i + 1}</td><td data-field-name="rfsummary">${label || '&nbsp;'}</td>
      ${['rfformula', 'rffunction', 'rfcustomlabel', 'rfsummarylabel', 'rfsortdir', 'rfwhenorderedby', 'rfextra'].map(key => `<td data-field-name="${key}">&nbsp;</td>`).join('')}</tr>`).join('')
      + '<tr data-testid="anonymous-add"><td></td><td><span class="nldropdown"><input type="text" id="inpt_rffield_14" name="inpt_rffield" placeholder="Filter by Name or ID"><span class="ns-dropdown" data-name="rffield" data-options="[]"></span></span></td>'
      + '<td></td>'.repeat(8) + '</tr>';
    const spacer = document.createElement('tr'); spacer.dataset.testid = 'anonymous-spacer'; spacer.innerHTML = '<td></td>'.repeat(10);
    table.tBodies[0].append(spacer);
    if (retained.length) {
      table.querySelectorAll('[data-testid="anonymous-add"],[data-testid="anonymous-spacer"]').forEach(node => node.remove());
      table.tBodies[0].append(...retained);
    }
    table.querySelectorAll<HTMLInputElement>('input').forEach(opaque);
    table.querySelectorAll<HTMLElement>('thead,tbody,tr,th,td').forEach(node => { node.style.backgroundColor = 'transparent'; });
  }
  const activate = vi.fn((line: number) => {
    render(); const row = document.getElementById(`returnfields_row_${line}`)!;
    const field = Object.assign(document.createElement('input'), { id: 'inpt_rffield_13', name: 'inpt_rffield' }); opaque(field);
    const input = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', name: 'inpt_rfsummary' }); opaque(input);
    row.querySelector('[data-field-name="rffield"]')!.replaceChildren(field); row.querySelector('[data-field-name="rfsummary"]')!.replaceChildren(input);
    const button = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
    button.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;'); button.addEventListener('click', () => owner.doAddEdit()); form.append(button);
    active = { line, selected: labels[line - 1], button };
    const controller = { name: 'rfsummary', inpt: input, textArray: ['', 'Group'],
      setAndClose: vi.fn((i: number) => { active!.selected = controller.textArray[i]; hooks.afterSet?.(); }) };
    Object.defineProperty(controller, 'valueArray', { get() { throw Error('Forbidden native option read'); } });
    Object.assign(window, { dropdowns: { summary: controller } });
  });
  table.addEventListener('click', event => {
    const cell = (event.target as Element).closest('td[data-field-name="rfsummary"]');
    if (cell && !active) activate(Number(cell.closest('tr')!.getAttribute('data-line-number')));
  });
  render(); Object.assign(window, { returnfields_machine: owner, machines: { returnfields: owner }, dropdowns: {} });
  const adapter = resolveNetSuiteUiAdapter(document);
  expect(adapter.hostDocument).toBe(document); expect(adapter.contentDocument).toBe(document);
  return { form, table, labels, activate, owner, adapter, hooks };
}
async function mountSummary(state: ReturnType<typeof fixture>) {
  const scope = new LifecycleScope(); scopes.push(scope);
  await entry.onEnable?.({ scope, url: location.href, uiAdapter: state.adapter });
  const toolbar = document.querySelector<HTMLElement>('[data-testid="summary-mass-toolbar"]')!;
  const choice = toolbar.querySelector<HTMLSelectElement>('select')!, apply = toolbar.querySelector<HTMLButtonElement>('button')!;
  choice.value = 'GROUP'; choice.dispatchEvent(new Event('change'));
  const initial = captureSummaryPublicCohort(document)!;
  expect(initial.rows).toHaveLength(18); expect(initial.rows.every(row => row.cells.length === 10)).toBe(true);
  return { ...state, toolbar, choice, apply, initial };
}
async function mountHeaders(state: ReturnType<typeof fixture>, freeze = true) {
  const scope = new LifecycleScope(); scopes.push(scope);
  headerContext = { scope, url: location.href, uiAdapter: state.adapter, settings: { freezeFirstColumn: freeze } };
  await headers.onEnable?.(headerContext);
  // Real popup capture must run, including MAIN packaged reader; wait on facts,
  // not a guessed sleep that moves the Summary witness or grants continuity.
  await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(0));
  await vi.waitFor(() => expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false));
  expect(engine.readStatuses).toContain('complete'); // Actual empty-registry result, not a fabricated receipt.
  await idleTurn();
}
async function assertReleased() {
  await disposeAll();
  expect(getObserverBusDiagnostics().activeSubscriptions).toBe(0);
  expect(document.querySelector('[id^="nsp-summary-public-row-"],[data-testid="summary-mass-toolbar"],style[data-nsp-native-bridge="fixed-sublist-headers"]')).toBeNull();
  expect(document.body.hasAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(false);
  expect(document.body.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false);
  expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false);
  expect(document.querySelector('[data-nsp-overlay-owner="field-option-inspector"],[data-nsp-native-bridge="field-option-inspector"]')).toBeNull();
  const writes = names.length, reads = engine.reads.length;
  document.body.click(); await idleTurn();
  expect(names).toHaveLength(writes); expect(engine.reads).toHaveLength(reads);
}

const palette = () => document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]');
async function mountFinder(state: ReturnType<typeof fixture>) {
  const scope = new LifecycleScope(); scopes.push(scope);
  await finder.onEnable?.({ scope, url: location.href, uiAdapter: state.adapter });
  expect(palette()).not.toBeNull(); expect(palette()!.hidden).toBe(true);
}
function postCommitStyle(state: Awaited<ReturnType<typeof mountSummary>>, timing: 'microtask' | 'synchronous' | 'macrotask', target: 'spacer' | 'add' = 'spacer') {
  const phases: string[] = [], mutations: string[] = [], witnessAtMutation: boolean[] = [];
  state.form.addEventListener('nsp-saved-search-summary-public-row', event => {
    const phase = JSON.parse((event as CustomEvent<string>).detail).phase;
    if (typeof phase === 'string') phases.push(phase);
  }, true);
  state.hooks.afterCommit = () => {
    const write = () => {
      mutations.push(phases[phases.length - 1]);
      witnessAtMutation.push(Boolean(document.querySelector('[id^="nsp-summary-public-row-"]')));
      const row = state.table.querySelector<HTMLElement>(`[data-testid="anonymous-${target}"]`)!;
      row.style.height = '3px'; row.style.visibility = 'hidden';
    };
    if (timing === 'microtask') queueMicrotask(write); else if (timing === 'macrotask') setTimeout(write, 0); else write();
  };
  return { phases, mutations, witnessAtMutation };
}
function expectedFirstOnly(initial: NonNullable<ReturnType<typeof captureSummaryPublicCohort>>) {
  const matrix = JSON.parse(JSON.stringify(initial.matrix));
  matrix[0][4].find((cell: unknown[]) => cell[0] === 'rfsummary')[1] = 'Group';
  return matrix;
}
async function assertPartial(state: Awaited<ReturnType<typeof mountSummary>>, cause: 'style' | 'finder-childlist' = 'style') {
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  expect(engine.auditReplies).toHaveLength(2); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
  expect(engine.rowRequests).toHaveLength(1); expect(engine.nativeOutcomes).toEqual(['committed-visible']);
  expect(state.activate).toHaveBeenCalledTimes(1); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(1);
  expect(state.labels).toEqual(['Group', ...Array(17).fill('')]);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expectedFirstOnly(state.initial));
  expect(diagnostic(state.toolbar, 'row-request')).toBe('called');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('final');
  expect(diagnostic(state.toolbar, 'witness-type')).toBe(cause === 'style' ? 'attributes' : 'childList');
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe(cause === 'style' ? 'anonymous-row' : 'ancestor');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe(cause === 'style' ? 'style' : 'none');
  expect(state.apply.disabled).toBe(true); expect(state.apply.hasAttribute('aria-busy')).toBe(false);
}

it('completes 18 real Group operations with recreated/focused editors while Finder stays hidden through every witness', async () => {
  const base = fixture(); await mountHeaders(base); await mountFinder(base); const state = await mountSummary(base); await idleTurn();
  state.hooks.focusAfterCommit = true;
  let opensDuringWitness = 0;
  const hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden')!;
  vi.spyOn(HTMLElement.prototype, 'hidden', 'set').mockImplementation(function (this: HTMLElement, value) {
    if (!value && this.matches('[data-nsp-field-finder-palette]') && document.querySelector('[id^="nsp-summary-public-row-"]')) opensDuringWitness++;
    hidden.set!.call(this, value);
  });
  state.apply.click();
  await vi.waitFor(() => expect(['complete', 'row-confirm', 'row-request', 'capture'].includes(diagnostic(state.toolbar, 'phase')!)).toBe(true), { timeout: 20000 });
  expect(diagnostic(state.toolbar, 'phase')).toBe('complete'); expect(engine.rowRequests).toHaveLength(18);
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(engine.auditReplies).toHaveLength(2);
  const expected = JSON.parse(JSON.stringify(state.initial.matrix));
  for (const row of expected) row[4].find((cell: unknown[]) => cell[0] === 'rfsummary')[1] = 'Group';
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expected);
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none'); expect(opensDuringWitness).toBe(0);
  await idleTurn(); expect(palette()?.hidden).toBe(true); // No stale focus/autopen replay.
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher]')).toHaveLength(1);
  await assertReleased(); expect(palette()).toBeNull();
});

it('refuses visible preparation before audit/native dispatch, then admits after an explicit close', async () => {
  const base = fixture(); await mountFinder(base); const state = await mountSummary(base);
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!.click();
  expect(palette()!.hidden).toBe(false); expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  state.apply.click(); await idleTurn();
  expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0);
  palette()!.shadowRoot!.querySelector<HTMLButtonElement>('[aria-label="Close Field Finder"]')!.click();
  expect(palette()!.hidden).toBe(true);
  const lease = tryAcquireOwnedAppearance(document); expect(lease?.isCurrent()).toBe(true); lease!.release();
  await assertReleased();
});

it('invalidates an existing hold before an explicit launcher opens the palette', async () => {
  const base = fixture(); await mountFinder(base); const lease = tryAcquireOwnedAppearance(document)!;
  expect(lease.isCurrent()).toBe(true);
  const hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'hidden')!;
  let currentAtOpen: boolean | undefined;
  vi.spyOn(HTMLElement.prototype, 'hidden', 'set').mockImplementation(function (this: HTMLElement, value) {
    if (!value && this.matches('[data-nsp-field-finder-palette]')) currentAtOpen = lease.isCurrent();
    hidden.set!.call(this, value);
  });
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!.click();
  expect(currentAtOpen).toBe(false); expect(palette()!.hidden).toBe(false); lease.release();
  await assertReleased();
});

it('invalidates a preexisting hold on late mount without joining it', async () => {
  const base = fixture(); const lease = tryAcquireOwnedAppearance(document)!;
  expect(lease.isCurrent()).toBe(true); await mountFinder(base); expect(lease.isCurrent()).toBe(false);
  lease.release(); await assertReleased();
});

it('defers a replaced focused editor, then reconciles fresh without replaying focus', async () => {
  const base = fixture(); await mountFinder(base); const oldPalette = palette()!;
  const lease = tryAcquireOwnedAppearance(document)!;
  const oldFilter = document.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  const replacement = oldFilter.cloneNode(true) as HTMLInputElement;
  oldFilter.replaceWith(replacement); replacement.focus(); await idleTurn();
  expect(lease.isCurrent()).toBe(true); expect(palette()).toBe(oldPalette); expect(oldPalette.hidden).toBe(true);
  lease.release(); await idleTurn();
  expect(palette()).not.toBe(oldPalette); expect(palette()!.hidden).toBe(true);
  expect(document.activeElement).toBe(replacement);
  expect(document.querySelectorAll('[data-nsp-field-finder-launcher]')).toHaveLength(1);
  await assertReleased();
});

it.each(['table', 'form', 'body', 'role', 'role-aba', 'table-aba', 'navigation', 'off'] as const)('retires the logical owner on %s without silently adopting it', async kind => {
  const base = fixture(); document.body.setAttribute('data-role-name', 'Administrator'); await mountFinder(base);
  const lease = tryAcquireOwnedAppearance(document)!; expect(lease.isCurrent()).toBe(true);
  if (kind === 'table') base.table.replaceWith(base.table.cloneNode(true));
  else if (kind === 'form') base.form.replaceWith(base.form.cloneNode(true));
  else if (kind === 'body') document.body.replaceWith(document.body.cloneNode(true));
  else if (kind === 'role' || kind === 'role-aba') { document.body.setAttribute('data-role-name', 'Other'); if (kind === 'role-aba') document.body.setAttribute('data-role-name', 'Administrator'); }
  else if (kind === 'table-aba') { const parent = base.table.parentNode!; base.table.remove(); parent.append(base.table); }
  else if (kind === 'navigation') { (window as any).happyDOM.setURL(`${location.href}&changed=T`); document.body.append(document.createElement('main')); }
  else await finder.onDisable?.({ url: location.href });
  await idleTurn(); expect(lease.isCurrent()).toBe(false); lease.release(); await idleTurn();
  expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBeNull(); expect(palette()).toBeNull();
  await assertReleased();
});

it('rolls back a one-shot palette construction setter failure without orphan resources', async () => {
  const base = fixture(); const set = Element.prototype.setAttribute;
  let failed = false;
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
    if (!failed && name === 'data-nsp-field-finder-palette') { failed = true; throw Error('fixture setter failure'); }
    set.call(this, name, value);
  });
  await expect(mountFinder(base)).rejects.toThrow('fixture setter failure'); await idleTurn();
  expect(failed).toBe(true); expect(palette()).toBeNull(); expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBeNull();
  await assertReleased();
});

it('refuses hidden preparation while a Finder action is pending, before Summary audit/native dispatch', async () => {
  const base = fixture();
  const bar = document.createElement('table'); bar.innerHTML = '<tbody><tr><td><input id="returnfields_tobottom" type="button" value="Move To Bottom" class="pgBntG"></td></tr></tbody>';
  base.form.append(bar); await mountFinder(base); const state = await mountSummary(base);
  // This readiness-only negative case defers the Finder facade and returns blocked.
  // Summary's real dispatcher/receiver remains untouched; no positive receipt is fabricated.
  let finish!: (value: draftFacade.SavedSearchDraftExecution) => void;
  const pending = new Promise<draftFacade.SavedSearchDraftExecution>(resolve => { finish = resolve; });
  const run = vi.spyOn(draftFacade, 'runAuditedSavedSearchDraft').mockReturnValueOnce(pending);
  vi.stubGlobal('confirm', vi.fn(() => true));
  document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!.click();
  try {
    expect(run).toHaveBeenCalledOnce(); expect(palette()!.hidden).toBe(true);
    expect(tryAcquireOwnedAppearance(document)).toBeUndefined(); state.apply.click(); await idleTurn();
    expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0);
  } finally { finish({ outcome: 'blocked', affectedCount: 0, auditPending: false }); }
  await idleTurn(); const lease = tryAcquireOwnedAppearance(document); expect(lease?.isCurrent()).toBe(true); lease!.release();
  await assertReleased();
});

it('rolls back previously registered listeners when later construction registration throws', async () => {
  const base = fixture(); const add = window.addEventListener.bind(window);
  let failed = false;
  vi.spyOn(window, 'addEventListener').mockImplementation(function (type, listener, options) {
    if (!failed && type === 'resize') { failed = true; throw Error('fixture listener failure'); }
    add(type, listener, options);
  });
  await expect(mountFinder(base)).rejects.toThrow('fixture listener failure'); await idleTurn();
  expect(failed).toBe(true); expect(palette()).toBeNull();
  window.dispatchEvent(new Event('resize')); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await assertReleased();
});

it('declines reentrant admission while initial Finder UI setters are running', async () => {
  const base = fixture(); const set = Element.prototype.setAttribute;
  let attempted = false;
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
    if (!attempted && name === 'data-nsp-field-finder-palette') {
      attempted = true; expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
    }
    set.call(this, name, value);
  });
  await mountFinder(base); expect(attempted).toBe(true);
  const lease = tryAcquireOwnedAppearance(document)!; expect(lease.isCurrent()).toBe(true); lease.release(); await assertReleased();
});

it('rolls back a fresh release reconciliation when its palette setter throws', async () => {
  const base = fixture(); await mountFinder(base); const lease = tryAcquireOwnedAppearance(document)!;
  const filter = document.querySelector('#inpt_rffield_14')!; filter.replaceWith(filter.cloneNode(true)); await idleTurn();
  const set = Element.prototype.setAttribute; let failed = false;
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (this: Element, name, value) {
    if (!failed && name === 'data-nsp-field-finder-palette') { failed = true; throw Error('fixture resume failure'); }
    set.call(this, name, value);
  });
  lease.release(); await idleTurn(); expect(failed).toBe(true); expect(palette()).toBeNull(); await assertReleased();
});

it.each(['role', 'form', 'body'] as const)('cleans a visible palette immediately when its outer %s owner retires', async kind => {
  const base = fixture(); document.body.setAttribute('data-role-name', 'Administrator'); await mountFinder(base);
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!.click(); expect(palette()!.hidden).toBe(false);
  if (kind === 'role') document.body.setAttribute('data-role-name', 'Other');
  else if (kind === 'form') base.form.replaceWith(base.form.cloneNode(true));
  else document.body.replaceWith(document.body.cloneNode(true));
  await idleTurn(); expect(palette()).toBeNull(); expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBeNull(); await assertReleased();
});

function outsideTableFinderFixture() {
  const base = fixture();
  const filter = document.querySelector<HTMLInputElement>('#inpt_rffield_14')!;
  base.form.prepend(filter.closest('.nldropdown')!);
  document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = JSON.stringify([{ value: 'email', text: 'Email' }]);
  const bar = document.createElement('table'); bar.innerHTML = '<tbody><tr><td><input id="returnfields_tobottom" type="button" value="Move To Bottom" class="pgBntG"></td></tr></tbody>';
  base.form.append(bar); return base;
}

it.each(['add', 'removeBelow'] as const)('retires a visible idle table owner with its filter outside TABLE and refuses old %s controls', async action => {
  const base = outsideTableFinderFixture(); await mountFinder(base);
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!.click();
  const host = palette()!, row = host.shadowRoot!.querySelector<HTMLElement>('.nsp-field-finder-row')!;
  const below = document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!;
  expect(host.hidden).toBe(false); expect(row).not.toBeNull();
  const run = vi.spyOn(draftFacade, 'runAuditedSavedSearchDraft').mockResolvedValue({ outcome: 'blocked', affectedCount: 0, auditPending: false });
  vi.stubGlobal('confirm', vi.fn(() => true));
  base.table.replaceWith(base.table.cloneNode(true)); await idleTurn();
  if (action === 'add') row.click(); else { below.disabled = false; below.click(); }
  await idleTurn(); expect(run).not.toHaveBeenCalled(); expect(engine.rowRequests).toHaveLength(0);
  expect(palette()).toBeNull(); await assertReleased();
});

// Reuses the existing explicit synthetic native widget shape; production service/receiver run.
function correlatedNativeFixture() {
  const page = window as unknown as Record<string, any>;
  document.body.innerHTML = `<form id="main_form" name="main_form"><input type="hidden" id="id" name="id" value=""><input type="hidden" id="searchtype" name="searchtype" value="Customer"><input name="searchtitle" value="Custom Customer Search"></form>
    <form id="returnfields_form" name="returnfields_form"><input id="inpt_rffield_15" name="inpt_rffield" type="text" placeholder="Filter by Name or ID"><input type="hidden" id="rffield_hidden" name="rffield" value="">
    <div class="ns-dropdown" data-name="rffield" data-options='[{"value":"SN","text":"System Notes Fields..."},{"value":"date","text":"Date"}]'></div>
    <table id="returnfields_splits" class="uir-machine-table"><tbody></tbody></table></form>`;
  const target = document.getElementById('inpt_rffield_15') as HTMLInputElement;
  Object.defineProperty(target, 'offsetParent', { value: document.body });
  const hidden = document.getElementById('rffield_hidden') as HTMLInputElement & { machine?: unknown };
  const lines = Array.from({ length: 18 }, (_, i) => [`FIXTURE_CUSTOMER_${i + 1}`]);
  const render = () => {
    const template = document.createElement('template');
    template.innerHTML = `<table><tbody>${lines.map(([field], i) => `<tr id="returnfields_row_${i + 1}" class="uir-machine-row" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}"><td></td><td data-field-name="rffield">${field === 'FIXTURE_SN_DATE' ? 'Date' : `Fixture field ${i + 1}`}</td>${'<td>&nbsp;</td>'.repeat(8)}</tr>`).join('')}</tbody></table>`;
    document.querySelector('#returnfields_splits tbody')!.replaceChildren(...template.content.querySelectorAll('tr'));
  };
  const machine = { name: 'returnfields', currentRowNum: 19, dataManager: { getLineArray: () => lines }, getLineCount: () => lines.length,
    clearline: vi.fn(), buildtable: vi.fn(render),
    insertdata: vi.fn((field: string, line: number) => { lines.splice(line - 1, 0, [field]); }),
    deleteline: vi.fn((line: number) => { lines.splice(line - 1, 1); document.getElementById(`returnfields_row_${line}`)!.remove(); }),
  };
  const dropdown = { name: 'rffield', inpt: target, hddn: hidden, valueArray: ['SN', 'date'],
    getIndexForValue: (value: string) => dropdown.valueArray.indexOf(value),
    addOption: (_label: string, value: string, index: number) => { dropdown.valueArray.splice(index, 0, value); },
    setAndClose: (index: number) => { hidden.value = dropdown.valueArray[index]; } };
  hidden.machine = machine; page.dropdowns = { rffield: dropdown }; page.machines = { returnfields: machine }; page.setRfType = vi.fn(); render();
  const matrix = () => Array.from(document.querySelectorAll<HTMLTableRowElement>('#returnfields_splits tr'), row => [row.id, ...Array.from(row.cells, cell => cell.textContent)]);
  return { lines, machine, matrix };
}

async function correlatedAddAndReopen(scope: LifecycleScope, url: string) {
  const native = correlatedNativeFixture();
  const bar = document.createElement('table'); bar.innerHTML = '<tbody><tr><td><input id="returnfields_tobottom" type="button" value="Move To Bottom" class="pgBntG"></td></tr></tbody>';
  document.getElementById('returnfields_form')!.append(bar);
  const before = native.matrix();
  const service = vi.spyOn(draftFacade, 'runAuditedSavedSearchDraft');
  await finder.onEnable?.({ url, scope });
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher="1"]')!;
  launcher.click();
  const host = document.querySelector<HTMLElement>('[data-nsp-field-finder-palette="1"]')!;
  const root = host.shadowRoot!;
  root.querySelector<HTMLButtonElement>('[aria-label="Expand System Notes"]')!.click();
  await vi.waitFor(() => expect(root.querySelector('.nsp-field-finder-related-child')?.textContent).toContain('System Notes: Date'));
  root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!.click();
  await vi.waitFor(() => expect(service).toHaveBeenCalledOnce());
  const added = await service.mock.results[0].value;
  expect(added, JSON.stringify(added)).toMatchObject({ outcome: 'applied', affectedCount: 1, auditPending: false });
  await vi.waitFor(() => expect(host.hidden).toBe(true));
  expect(added.occurrence?.isCurrent()).toBe(true);
  expect(native.matrix().slice(0, 18)).toEqual(before);
  launcher.click();
  const remove = root.querySelector<HTMLButtonElement>('[aria-label="Remove Results row 19"]')!;
  expect(remove).not.toBeNull();
  return { ...native, before, service, root, host, launcher, remove, added };
}

async function pendingCorrelatedRemoval() {
  vi.stubGlobal('confirm', vi.fn(() => true));
  (window as any).happyDOM.setURL('https://fixture.app.netsuite.com/app/common/search/search.nl?cu=T&e=F&reload=T&whence=');
  const scope = new LifecycleScope(); scopes.push(scope); const url = location.href;
  registerSavedSearchDraftRuntime(document, url, scope);
  const receiver = readFileSync('public/page-write-runner.js', 'utf8');
  const transport = vi.spyOn(draftTransport, 'runRecordWriteOperation').mockImplementation(async operation => {
    const envelope = { correlationId: 'nsp_write_related_retirement', expiresAt: Date.now() + 5000, operation,
      pageUrl: url, source: 'netsuite-powertoys-background' };
    return await window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${receiver}\n}())`);
  });
  // Only transport/audit IO and native widgets are synthetic here. The real
  // facade publishes apply-call and the raw receiver creates every receipt.
  vi.spyOn(draftAudit, 'beginHighRiskAction').mockResolvedValue({ id: 'fixture-correlated-readout-audit' } as Awaited<ReturnType<typeof draftAudit.beginHighRiskAction>>);
  const complete = vi.spyOn(draftAudit, 'completeHighRiskAction').mockImplementation(async current => current);
  vi.stubGlobal('fetch', vi.fn(async () => new Response(`<div class="ns-dropdown" data-name="rffield" data-options='[{"value":"FIXTURE_SN_DATE","text":"Date"}]'></div>`)));
  const state = await correlatedAddAndReopen(scope, url);
  let finish!: () => void;
  complete.mockImplementationOnce(current => new Promise(resolve => { finish = () => resolve(current); }));
  state.remove.click(); await vi.waitFor(() => expect(finish).toBeDefined());
  expect(transport).toHaveBeenCalledTimes(4); expect(state.machine.deleteline).toHaveBeenCalledOnce();
  expect(state.service).toHaveBeenCalledTimes(2);
  return { ...state, transport, finish };
}

it('retains only the real dispatched action readout and refuses all later gestures before and after terminal return', async () => {
  const state = await pendingCorrelatedRemoval();
  const table = document.getElementById('returnfields_splits')!; table.replaceWith(table.cloneNode(true)); await idleTurn();
  expect(palette()).toBe(state.host); expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  const add = state.root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!;
  const below = document.querySelector<HTMLButtonElement>('[data-nsp-remove-results-below]')!;
  expect(add?.isConnected).toBe(true); expect(state.remove.isConnected).toBe(true); expect(below.isConnected).toBe(true);
  add.click(); state.remove.disabled = false; state.remove.click(); below.click(); await idleTurn();
  expect(state.service).toHaveBeenCalledTimes(2); expect(state.transport).toHaveBeenCalledTimes(4);
  state.finish(); expect(await state.service.mock.results[1].value).toMatchObject({ outcome: 'applied', affectedCount: 1 }); await idleTurn();
  expect(state.remove.isConnected).toBe(true); expect(below.isConnected).toBe(true);
  add.click(); state.remove.disabled = false; state.remove.click(); below.click(); await idleTurn();
  expect(state.service).toHaveBeenCalledTimes(2); expect(state.transport).toHaveBeenCalledTimes(4);
  expect(state.machine.deleteline).toHaveBeenCalledOnce(); expect(state.matrix()).toEqual(state.before);
  expect(tryAcquireOwnedAppearance(document)).toBeUndefined(); await assertReleased();
});

it.each(['role-aba', 'form-aba', 'role-aba-same-turn', 'form-aba-same-turn'] as const)('makes outer %s during a dispatched readout sticky even after final values return', async kind => {
  document.body.setAttribute('data-role-name', 'Administrator');
  const state = await pendingCorrelatedRemoval(); const table = document.getElementById('returnfields_splits')!;
  table.replaceWith(table.cloneNode(true));
  if (!kind.endsWith('same-turn')) { await idleTurn(); expect(palette()).toBe(state.host); }
  const add = state.root.querySelector<HTMLElement>('.nsp-field-finder-related-child')!;
  if (kind.startsWith('role-aba')) { document.body.setAttribute('data-role-name', 'Other'); document.body.setAttribute('data-role-name', 'Administrator'); }
  else { const form = document.getElementById('returnfields_form')!, parent = form.parentNode!; form.remove(); parent.append(form); }
  await idleTurn(); expect(palette()).toBeNull();
  state.finish(); await state.service.mock.results[1].value; await idleTurn();
  add.click(); state.remove.disabled = false; state.remove.click(); await idleTurn();
  expect(palette()).toBeNull(); expect(state.service).toHaveBeenCalledTimes(2); expect(state.transport).toHaveBeenCalledTimes(4);
  expect(state.machine.deleteline).toHaveBeenCalledOnce(); await assertReleased();
});

it('does not treat busy before dispatch or a page apply-call event as terminal readout entitlement', async () => {
  const base = outsideTableFinderFixture(); await mountFinder(base);
  document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!.click();
  const host = palette()!, add = host.shadowRoot!.querySelector<HTMLElement>('.nsp-field-finder-row')!;
  let finish!: (value: draftFacade.SavedSearchDraftExecution) => void;
  const pending = new Promise<draftFacade.SavedSearchDraftExecution>(resolve => { finish = resolve; });
  const service = vi.spyOn(draftFacade, 'runAuditedSavedSearchDraft').mockReturnValueOnce(pending);
  add.click(); expect(service).toHaveBeenCalledOnce();
  host.dispatchEvent(new CustomEvent('apply-call', { detail: { stage: 'apply-call' } }));
  base.table.replaceWith(base.table.cloneNode(true)); await idleTurn(); expect(palette()).toBeNull();
  finish({ outcome: 'blocked', affectedCount: 0, auditPending: false }); await pending; await idleTurn();
  add.click(); expect(service).toHaveBeenCalledOnce(); expect(engine.rowRequests).toHaveLength(0); await assertReleased();
});

it.each(['outside', 'different-form'] as const)('keeps stable legacy %s table geometry alive without admitting Summary quiescence', async layout => {
  const base = outsideTableFinderFixture();
  if (layout === 'outside') document.body.append(base.table);
  else { const other = document.createElement('form'); other.id = 'legacy-table-owner'; document.body.append(other); other.append(base.table); }
  expect(document.querySelector<HTMLInputElement>('#inpt_rffield_14')!.form).toBe(base.form);
  await mountFinder(base);
  expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  const launcher = document.querySelector<HTMLButtonElement>('[data-nsp-field-finder-launcher]')!; expect(launcher).not.toBeNull();
  launcher.click(); expect(palette()!.hidden).toBe(false); await idleTurn(); expect(launcher.isConnected).toBe(true);
  await assertReleased();
});

it.each(['move-inside', 'relation-aba', 'other-form-aba'] as const)('retires legacy geometry on %s instead of adopting a changed association', async change => {
  const base = outsideTableFinderFixture(); const other = document.createElement('form'); document.body.append(other); other.append(base.table);
  await mountFinder(base); expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
  if (change === 'move-inside') base.form.append(base.table);
  else if (change === 'relation-aba') { base.form.append(base.table); other.append(base.table); }
  else { other.remove(); document.body.append(other); }
  await idleTurn(); expect(palette()).toBeNull(); expect(document.querySelector('[data-nsp-field-finder-launcher]')).toBeNull(); await assertReleased();
});
