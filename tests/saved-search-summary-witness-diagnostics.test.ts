// @vitest-environment happy-dom
// Summary222 real-boundary tests: IO/native widgets below are synthetic. Production
// lifecycle/adapter, audit dispatcher/FIFO, evidence reader and row receiver run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
import { createSummaryPublicCohortWitness } from '../src/core/write/saved-search-summary-public-witness';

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
  await disposeAll(); resetObserverBus();
  for (const key of ['returnfields_machine', 'machines', 'dropdowns']) Reflect.deleteProperty(window, key);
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

it('classifies the actual committed final successor by validated final refs while still refusing its style history', async () => {
  const state = await mountSummary(fixture());
  state.hooks.afterCommit = () => queueMicrotask(() => { state.table.querySelector<HTMLElement>('#returnfields_row_18')!.style.color = 'rgb(1,2,3)'; });
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  expect(engine.nativeOutcomes).toEqual(['committed-visible']); expect(engine.rowRequests).toHaveLength(1);
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('final');
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe('committed-row'); expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('style');
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expectedFirstOnly(state.initial)); expect(state.apply.disabled).toBe(true);
  await assertReleased();
});

it.each(['spacer', 'add'] as const)('keeps the final %s anonymous and refuses its style history', async target => {
  const state = await mountSummary(fixture()); postCommitStyle(state, 'microtask', target);
  state.apply.click(); await assertPartial(state); await assertReleased();
});

it('keeps a nested row outside the final committed cohort and refuses its style history', async () => {
  const state = await mountSummary(fixture());
  state.hooks.afterCommit = () => {
    const cell = state.table.querySelector<HTMLElement>('#returnfields_row_18 td')!;
    const nested = document.createElement('table'); nested.innerHTML = '<tbody><tr><td></td></tr></tbody>'; cell.append(nested);
    queueMicrotask(() => { nested.querySelector('tr')!.style.color = 'red'; });
  };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  expect(engine.rowRequests).toHaveLength(1); expect(engine.nativeOutcomes).toEqual(['committed-visible']);
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-zone')).toBe('ancestor');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('style'); expect(state.labels).toEqual(['Group', ...Array(17).fill('')]);
  await assertReleased();
});

it('classifies a baseline committed row before native entry and refuses the mutation', async () => {
  const state = await mountSummary(fixture());
  engine.io.beforeSet = () => { state.table.querySelector<HTMLElement>('#returnfields_row_18')!.style.color = 'red'; };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'));
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe('committed-row'); expect(engine.rowRequests).toHaveLength(0);
  expect(state.labels).toEqual(Array(18).fill('')); await assertReleased();
});

it.each(['style', 'other'] as const)('preserves unresolved feedback after one native visible effect and %s history, through later availability refresh', async attribute => {
  const state = await mountSummary(fixture());
  state.hooks.afterCommit = () => queueMicrotask(() => {
    const row = state.table.querySelector<HTMLElement>('[data-testid="anonymous-add"]')!;
    if (attribute === 'style') row.style.height = '3px';
    // Explicit synthetic unknown attribute; UAT224 exposes only the bounded
    // 'other' token, not its actual attribute name or mutation author.
    else row.setAttribute('data-synthetic-editor-state', 'idle');
  });
  state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false));
  await new Promise<void>(resolve => setTimeout(resolve, 3100)); // Actual feedback timer, no witness clock manipulation.
  expect(state.toolbar.querySelector('[data-testid="summary-mass-status"]')!.textContent)
    .toContain('Visible Summary change could not be completed. Review NetSuite before another action.');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history');
  expect(diagnostic(state.toolbar, 'witness-phase')).toBe('final');
  expect(diagnostic(state.toolbar, 'witness-type')).toBe('attributes');
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe('anonymous-row');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe(attribute);
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
  expect(diagnostic(state.toolbar, 'row-request')).toBe('called');
  expect(engine.nativeOutcomes).toEqual(['committed-visible']); expect(engine.rowRequests).toHaveLength(1);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expectedFirstOnly(state.initial));
  expect(state.apply.disabled).toBe(true); state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(1);
  await assertReleased();
});

it('preserves pending audit feedback through the actual timer and fresh availability observations', async () => {
  const state = await mountSummary(fixture());
  engine.io.beforeSet = values => {
    const entries = values[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[] | undefined;
    if (entries?.some(entry => entry.status === 'success')) throw Error('Synthetic final persistence failure');
  };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('audit-completion'));
  await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false));
  await new Promise<void>(resolve => setTimeout(resolve, 3100));
  document.body.append(document.createElement('aside')); await idleTurn();
  expect(state.toolbar.querySelector('[data-testid="summary-mass-status"]')!.textContent).toContain('Audit completion is pending.');
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(engine.rowRequests).toHaveLength(18);
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none'); await assertReleased();
});

it.each([
  ['class', 'presentation', 'class'], ['style', 'presentation', 'style'],
  ['disabled', 'availability', 'disabled'], ['aria-hidden', 'availability', 'aria-hidden'],
  ['id', 'identity', 'id'], ['data-field-name', 'identity', 'other'],
  ['aria-expanded', 'aria', 'other'], ['autocomplete', 'control-decoration', 'other'],
  ['onclick', 'event-handler', 'other'], ['data-nsp-private-business-field', 'extension-annotation', 'other'],
  ['data-private-business-field', 'data-other', 'other'], ['private-business-field', 'other', 'other'],
] as const)('reports bounded category for %s without changing initial history refusal', async (attribute, category, legacy) => {
  const base = fixture(), reports: unknown[] = [], target = base.table.querySelector<HTMLElement>('[data-testid="anonymous-add"]')!;
  const abort = new AbortController();
  const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
    markerId: 'nsp-summary-public-row-category', signal: abort.signal, isCurrent: () => true, onRevocation: detail => reports.push(detail),
  })!;
  try {
    target.setAttribute(attribute, 'private-value-must-never-appear');
    expect(witness.isCurrent()).toBe(false);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: 'history', phase: 'initial', type: 'attributes', zone: 'anonymous-row',
      attribute: legacy, attributeCategory: category, targetKind: 'row' });
    expect(Object.isFrozen(reports[0])).toBe(true);
    expect(Object.keys(reports[0] as object).sort()).toEqual(['attribute', 'attributeCategory', 'phase', 'reason', 'targetKind', 'technicalAttribute', 'type', 'zone']);
    expect(JSON.stringify(reports)).not.toContain('private-value');
    expect(JSON.stringify(reports)).not.toContain('private-business-field');
    expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0);
  } finally { witness.dispose(); abort.abort(); }
  await assertReleased();
});

it.each(['row', 'cell', 'input', 'select', 'textarea', 'button', 'other'] as const)('reports exact public target kind %s with sticky first refusal', async kind => {
  const base = fixture(), reports: unknown[] = [], row = base.table.querySelector<HTMLTableRowElement>('[data-testid="anonymous-add"]')!;
  const target = kind === 'row' ? row : kind === 'cell' ? row.cells[0]
    : kind === 'input' ? row.querySelector('input')! : document.createElement(kind === 'other' ? 'span' : kind);
  if (!target.isConnected) row.cells[0].append(target);
  if (['input', 'select', 'textarea'].includes(kind) && !Object.hasOwn(target, 'value')) {
    Object.defineProperty(target, 'value', { configurable: true, get() { throw Error('No control value reads for diagnostics'); } });
  }
  const abort = new AbortController();
  const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
    markerId: 'nsp-summary-public-row-target', signal: abort.signal, isCurrent: () => true, onRevocation: detail => reports.push(detail),
  })!;
  try {
    target.setAttribute('aria-expanded', 'private-value'); row.setAttribute('style', 'color:red');
    expect(witness.isCurrent()).toBe(false);
    abort.abort(); row.removeAttribute('style'); await idleTurn();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: 'history', type: 'attributes', zone: 'anonymous-row', attribute: 'other',
      attributeCategory: 'aria', targetKind: kind });
    expect(JSON.stringify(reports)).not.toContain('private-value');
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
    expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0);
  } finally { witness.dispose(); abort.abort(); }
  await assertReleased();
});

it('projects finite final refusal diagnostics from the actual row receiver without changing the one-effect stop', async () => {
  const state = await mountSummary(fixture());
  expect(diagnostic(state.toolbar, 'witness-attribute-category')).toBe('none');
  expect(diagnostic(state.toolbar, 'witness-target-kind')).toBe('none');
  state.hooks.afterCommit = () => queueMicrotask(() => {
    const input = state.table.querySelector<HTMLInputElement>('[data-testid="anonymous-add"] input')!;
    input.setAttribute('data-nsp-private-business-field', 'private-value');
    state.table.querySelector<HTMLElement>('[data-testid="anonymous-spacer"]')!.setAttribute('aria-expanded', 'later-value');
  });
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false));
  expect(diagnostic(state.toolbar, 'witness-attribute-category')).toBe('extension-annotation');
  expect(diagnostic(state.toolbar, 'witness-target-kind')).toBe('input');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('other');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('final');
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe('anonymous-row');
  expect(engine.nativeOutcomes).toEqual(['committed-visible']); expect(engine.rowRequests).toHaveLength(1);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expectedFirstOnly(state.initial));
  expect(state.apply.disabled).toBe(true); state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(1);
  expect(JSON.stringify(Array.from(state.toolbar.attributes, attr => [attr.name, attr.value]))).not.toMatch(/private-business|private-value|later-value/);
  state.choice.dispatchEvent(new Event('change'));
  expect(diagnostic(state.toolbar, 'witness-attribute-category')).toBe('none');
  expect(diagnostic(state.toolbar, 'witness-target-kind')).toBe('none');
  expect(engine.rowRequests).toHaveLength(1); expect(state.apply.disabled).toBe(true);
  await assertReleased();
});

it('keeps no-refusal projection empty through an actual complete batch', async () => {
  const state = await mountSummary(fixture()); state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); expect(engine.nativeOutcomes).toEqual(Array(18).fill('committed-visible'));
  expect(state.labels).toEqual(Array(18).fill('Group'));
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(diagnostic(state.toolbar, 'witness-attribute-category')).toBe('none');
  expect(diagnostic(state.toolbar, 'witness-target-kind')).toBe('none'); await assertReleased();
});

it('uses none/other for non-attribute text history without exposing its text', async () => {
  const base = fixture(), reports: unknown[] = [], abort = new AbortController();
  const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
    markerId: 'nsp-summary-public-row-text', signal: abort.signal, isCurrent: () => true, onRevocation: detail => reports.push(detail),
  })!;
  try {
    base.table.querySelector('#returnfields_row_1 [data-field-name="rffield"]')!.firstChild!.nodeValue = 'private-business-text';
    expect(witness.isCurrent()).toBe(false); expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: 'history', type: 'characterData', attribute: 'none', attributeCategory: 'none', targetKind: 'other' });
    expect(JSON.stringify(reports)).not.toContain('private-business-text');
  } finally { witness.dispose(); abort.abort(); }
  await assertReleased();
});

it('cleans the witness before fallible target classification and callback, without altering refusal', async () => {
  const base = fixture(), reports: unknown[] = [], abort = new AbortController();
  const target = document.createElement('span'); base.table.querySelector('[data-testid="anonymous-add"] td')!.append(target);
  const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
    markerId: 'nsp-summary-public-row-reader-fault', signal: abort.signal, isCurrent: () => true,
    onRevocation: detail => { reports.push(detail); throw Error('Synthetic diagnostic callback failure'); },
  })!;
  Object.defineProperty(target, 'tagName', { configurable: true, get() { throw Error('Synthetic target reader failure'); } });
  try {
    target.setAttribute('aria-expanded', 'private-value');
    expect(() => expect(witness.isCurrent()).toBe(false)).not.toThrow();
    abort.abort(); expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ reason: 'history', attributeCategory: 'aria', targetKind: 'other' });
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
  } finally { Reflect.deleteProperty(target, 'tagName'); witness.dispose(); abort.abort(); }
  await assertReleased();
});

it('reports only the twelve observed technical attribute names without reading their values or changing categories', async () => {
  for (const [attribute, category] of [
    ['focusedrowcell', 'other'], ['contenteditable', 'other'], ['value', 'other'], ['autocomplete', 'control-decoration'],
    ['role', 'other'], ['aria-labelledby', 'aria'], ['onkeypress', 'other'], ['data-field-type', 'data-other'],
    ['data-fieldtype', 'data-other'], ['data-helperbutton-count', 'data-other'], ['data-input-id', 'data-other'], ['data-ui-role', 'data-other'],
  ] as const) {
    const base = fixture(), abort = new AbortController(), reports: unknown[] = [];
    const input = document.createElement('input');
    base.table.querySelector('[data-testid="anonymous-add"] td')!.append(input);
    const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
      markerId: 'nsp-summary-public-row-technical-name', signal: abort.signal, isCurrent: () => true, onRevocation: detail => reports.push(detail),
    })!;
    try {
      // happy-dom reads value internally when setting value=. Protect the
      // diagnostic drain AFTER that native setup, rather than fabricating a record.
      input.setAttribute(attribute, 'private-value-or-handler-body');
      Object.defineProperty(input, 'value', { configurable: true, get() { throw Error('No value reads during diagnostic classification'); } });
      expect(witness.isCurrent()).toBe(false); expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ reason: 'history', phase: 'initial', type: 'attributes', attribute: 'other',
        attributeCategory: category, targetKind: 'input', technicalAttribute: attribute });
      expect(JSON.stringify(reports)).not.toContain('private-value-or-handler-body');
      expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0);
    } finally { Reflect.deleteProperty(input, 'value'); witness.dispose(); abort.abort(); }
  }
  await assertReleased();
});

it('uses other/none technical fallbacks without emitting arbitrary names, values or private text', async () => {
  for (const kind of ['unknown', 'abort'] as const) {
    const base = fixture(), abort = new AbortController(), reports: unknown[] = [];
    const witness = createSummaryPublicCohortWitness(captureSummaryPublicCohort(document)!, {
      markerId: 'nsp-summary-public-row-technical-fallback', signal: abort.signal, isCurrent: () => true, onRevocation: detail => reports.push(detail),
    })!;
    try {
      if (kind === 'unknown') base.table.querySelector('[data-testid="anonymous-add"]')!.setAttribute('data-private-business-field', 'private-value');
      else abort.abort();
      expect(witness.isCurrent()).toBe(false); expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ technicalAttribute: kind === 'unknown' ? 'other' : 'none' });
      expect(JSON.stringify(reports)).not.toMatch(/private-business-field|private-value/);
    } finally { witness.dispose(); abort.abort(); }
  }
  await assertReleased();
});

it('projects the sticky first allowlisted name after one real native effect and resets it only explicitly', async () => {
  const state = await mountSummary(fixture()); expect(diagnostic(state.toolbar, 'witness-technical-attribute')).toBe('none');
  state.hooks.afterCommit = () => queueMicrotask(() => {
    const input = state.table.querySelector('[data-testid="anonymous-add"] input')!;
    input.setAttribute('focusedrowcell', 'private-id-value'); input.setAttribute('autocomplete', 'later-private-value');
  });
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'));
  await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false));
  expect(diagnostic(state.toolbar, 'witness-technical-attribute')).toBe('focusedrowcell');
  expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('other');
  expect(diagnostic(state.toolbar, 'witness-attribute-category')).toBe('other');
  expect(diagnostic(state.toolbar, 'witness-target-kind')).toBe('input');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(diagnostic(state.toolbar, 'witness-phase')).toBe('final');
  expect(engine.rowRequests).toHaveLength(1); expect(engine.nativeOutcomes).toEqual(['committed-visible']);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(expectedFirstOnly(state.initial));
  expect(state.apply.disabled).toBe(true); state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(1);
  expect(JSON.stringify(Array.from(state.toolbar.attributes, attr => [attr.name, attr.value]))).not.toMatch(/private-id-value|later-private-value/);
  state.choice.dispatchEvent(new Event('change')); expect(diagnostic(state.toolbar, 'witness-technical-attribute')).toBe('none');
  expect(state.apply.disabled).toBe(true); await assertReleased();
});
