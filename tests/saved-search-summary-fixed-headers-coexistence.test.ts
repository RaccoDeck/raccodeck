// @vitest-environment happy-dom
// Frozen218 reproduction: IO/native widgets below are synthetic. Production
// lifecycle/adapter, audit dispatcher/FIFO, evidence reader and row receiver run.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => {
  const state: Record<string, unknown> = {};
  const captured: { listener?: (message: any, sender: any, respond: (response: unknown) => void) => any } = {};
  const stop = Error('Stop unrelated startup after capturing actual dispatcher'), event = { addListener: vi.fn() };
  const io: { auditGate?: Promise<void>; release?: () => void; beforeSet?: (values: Record<string, unknown>) => Promise<void> | void;
    beforeRead?: () => Promise<void> | void; afterRowReply?: () => void } = {};
  return { state, captured, stop, io, auditReplies: [] as unknown[], rowRequests: [] as unknown[], reads: [] as string[], readStatuses: [] as string[], browser: {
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
import { entry, cleanupSummaryMassSetterToolbar, runAuditedSummaryPublicBatch } from '../src/modules/saved-search-summary-mass-setter/module.entry';
import headers from '../src/modules/fixed-sublist-headers/module.entry';
import { SUBLIST_PAINT_SAMPLING_ATTRIBUTE } from '../src/modules/fixed-sublist-headers/sublist-surfaces';
import { NATIVE_POPUP_DOCUMENT_ATTRIBUTE } from '../src/core/page-bridge/native-popup-evidence-contract';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import type { FeatureContext } from '../src/core/feature-contract';
import { captureSummaryPublicCohort, sameSummaryPublicReferences } from '../src/core/write/saved-search-summary-public-cohort';
import { HIGH_RISK_AUDIT_LOG_STORAGE_KEY } from '../src/core/storage/write-power-mode';
import { FEATURE_TOGGLES_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { isAuditStorageMutationEnvelope } from '../src/core/messaging/audit-storage-mutations';
import { getObserverBusDiagnostics, resetObserverBus } from '../src/core/observer/observer-bus';
import { installSublistPopupCoexistence } from '../src/modules/fixed-sublist-headers/sublist-popup-coexistence';
import { createNativeStyleBridge } from '../src/core/ui-kit/native-style-bridge';
import { registerOwnedAppearance, tryAcquireOwnedAppearance } from '../src/core/ui-kit/owned-appearance-coordination';

const scopes: LifecycleScope[] = [];
let headerContext: FeatureContext | undefined, sequence = 0;
let failureReadout: (() => Record<string, unknown>) | undefined;
type EventName = { target: 'BODY' | 'HTML'; attribute: string; operation: 'set' | 'remove'; witnessOpen: boolean };
const names: EventName[] = [];
const diagnostic = (toolbar: HTMLElement, key: string) => toolbar.getAttribute(`data-nsp-summary-${key}`);
const audits = () => engine.state[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string; resultPreview: string }[];
const idleTurn = () => new Promise<void>(resolve => setTimeout(resolve, 20));

beforeEach(async () => {
  failureReadout = undefined;
  vi.clearAllMocks(); names.length = 0; engine.reads.length = 0; engine.readStatuses.length = 0; engine.auditReplies.length = 0; engine.rowRequests.length = 0;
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
      if (message.command === 'nativePopupEvidence') engine.readStatuses.push(String((response as any)?.result?.data?.status ?? 'invalid'));
      resolve(response);
    };
    const returned = engine.captured.listener!(message, { id: engine.browser.runtime.id, frameId: 0,
      documentId: 'summary-headers-document', tab: { id: 219, url: location.href }, url: location.href }, respond);
    // Audit must answer by the actual callback+true route. The separate
    // synthetic browser IO supports the existing row/read Promise transports.
    if (returned !== true) {
      if (!isAuditStorageMutationEnvelope(message) && returned instanceof Promise) returned.then((response: unknown) => {
        if (message.operation?.kind === 'savedSearchSummaryPublicRowApply') engine.io.afterRowReply?.();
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
  if (headerContext) await headers.onDisable?.(headerContext);
  cleanupSummaryMassSetterToolbar(document);
}
afterEach(async ({ task }) => {
  // Read before fixture disposal; onTestFailed runs after afterEach in Vitest4.
  // No polling, new deadline, recovery action or change to the assertions.
  if (task.result?.state === 'fail' && failureReadout) {
    try { console.info('Summary coexistence failure context', JSON.stringify(failureReadout())); }
    catch { console.info('Summary coexistence failure context unavailable'); }
  }
  failureReadout = undefined;
  await disposeAll(); resetObserverBus();
  for (const key of ['returnfields_machine', 'machines', 'dropdowns']) Reflect.deleteProperty(window, key);
  document.body.replaceChildren(); document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks();
});

function fixture() {
  document.body.innerHTML = '<form id="returnfields_form"><div class="uir-machine-table-container"><table id="returnfields_splits" style="background-color:#ffffff"><thead><tr><th>Field</th><th>Summary</th></tr></thead><tbody></tbody></table></div></form>';
  const form = document.querySelector<HTMLFormElement>('form')!, table = document.querySelector<HTMLTableElement>('table')!;
  const labels = Array<string>(18).fill('');
  const hooks: { afterSet?: () => void } = {};
  let active: { line: number; selected: string; button: HTMLInputElement } | undefined;
  const opaque = (node: HTMLInputElement) => Object.defineProperty(node, 'value', { get() { throw Error('Forbidden opaque input read'); } });
  const owner = { doAddEdit: vi.fn(() => {
    const { line, selected, button } = active!; labels[line - 1] = selected; active = undefined; render(); button.remove();
  }) };
  function render() {
    table.tBodies[0].innerHTML = labels.map((label, i) => `<tr id="returnfields_row_${i + 1}" data-line-number="${i + 1}" data-line-id="00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}">
      <td><input type="checkbox"${i % 2 ? ' checked' : ''}></td><td data-field-name="rffield">Field ${i + 1}</td><td data-field-name="rfsummary">${label || '&nbsp;'}</td>
      ${['rfformula', 'rffunction', 'rfcustomlabel', 'rfsummarylabel', 'rfsortdir', 'rfwhenorderedby', 'rfextra'].map(key => `<td data-field-name="${key}">&nbsp;</td>`).join('')}</tr>`).join('')
      + '<tr data-testid="anonymous-add"><td colspan="10"><input id="inpt_rffield_14" name="inpt_rffield"><input type="hidden"></td></tr>';
    table.querySelectorAll<HTMLInputElement>('input').forEach(opaque);
    table.querySelectorAll<HTMLElement>('thead,tbody,tr,th,td').forEach(node => { node.style.backgroundColor = 'transparent'; });
  }
  const activate = vi.fn((line: number) => {
    render(); const row = document.getElementById(`returnfields_row_${line}`)!;
    const field = Object.assign(document.createElement('input'), { name: 'inpt_rffield' }); opaque(field);
    const input = Object.assign(document.createElement('input'), { id: 'inpt_rfsummary_1', name: 'inpt_rfsummary' }); opaque(input);
    row.querySelector('[data-field-name="rffield"]')!.replaceChildren(field); row.querySelector('[data-field-name="rfsummary"]')!.replaceChildren(input);
    const button = Object.assign(document.createElement('input'), { id: 'returnfields_addedit', type: 'button' });
    button.setAttribute('onclick', 'returnfields_machine.doAddEdit();return false;'); button.addEventListener('click', () => owner.doAddEdit()); form.append(button);
    active = { line, selected: labels[line - 1], button };
    const controller = { name: 'rfsummary', inpt: input, textArray: ['', 'Group'], bOpen: false,
      setAndClose: vi.fn((i: number) => { active!.selected = controller.textArray[i]; controller.bOpen = false; hooks.afterSet?.(); }) };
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
function holdAuditIO() {
  engine.io.auditGate = new Promise<void>(resolve => { engine.io.release = resolve; });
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

it('control without the producer commits all 18 actual row operations and final audit', async () => {
  const state = await mountSummary(fixture()); state.apply.click();
  await vi.waitFor(() => expect(audits()?.[0].status).toBe('success'), { timeout: 20000 });
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(state.activate).toHaveBeenCalledTimes(18);
  expect(state.owner.doAddEdit).toHaveBeenCalledTimes(18); expect(engine.rowRequests).toHaveLength(18);
  expect(engine.auditReplies).toHaveLength(2); expect(diagnostic(state.toolbar, 'phase')).toBe('complete');
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none'); expect(engine.reads).toHaveLength(0);
  await assertReleased();
});

it('established real Fixed Headers completes 18 Group then 18 None with dirty paint and final audit held', async () => {
  let checkpoint = 'mount';
  failureReadout = () => ({ checkpoint, requests: engine.rowRequests.length, auditReplies: engine.auditReplies.length });
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base);
  failureReadout = () => ({ checkpoint, phase: diagnostic(state.toolbar, 'phase'), witness: diagnostic(state.toolbar, 'witness-reason'),
    requests: engine.rowRequests.length, auditReplies: engine.auditReplies.length, auditStatuses: audits()?.map(entry => entry.status) ?? [],
    grouped: state.labels.filter(label => label === 'Group').length, empty: state.labels.filter(label => label === '').length });
  await idleTurn(); // Settle the real producer reaction to toolbar insertion.
  expect(state.table.querySelector('th')!.style.getPropertyValue('--nsp-fixed-sublist-surface')).toBe('rgb(255, 255, 255)');
  expect(state.initial.rows[0].cells[0].node.getAttribute('data-nsp-form-ergonomics-first-visible')).toBe('cell');
  let releaseFinal!: () => void, reachedFinal!: () => void;
  const finalWait = new Promise<void>(resolve => { releaseFinal = resolve; });
  const atFinal = new Promise<void>(resolve => { reachedFinal = resolve; });
  engine.io.beforeSet = values => {
    const entries = values[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[] | undefined;
    if (entries?.some(entry => entry.status === 'success')) { reachedFinal(); return finalWait; }
  };
  names.length = 0; state.apply.click();
  try {
    checkpoint = 'group-final-audit';
    await atFinal;
    checkpoint = 'group-held-paint';
    expect(engine.rowRequests).toHaveLength(18); expect(document.querySelector('[id^="nsp-summary-public-row-"]')).not.toBeNull();
    state.table.querySelector('th')!.dispatchEvent(new Event('pointerover', { bubbles: true }));
    window.dispatchEvent(new Event('resize')); await idleTurn();
    expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).not.toBeNull();
  } finally { releaseFinal(); engine.io.beforeSet = undefined; }
  checkpoint = 'group-completion';
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(engine.auditReplies).toHaveLength(2);
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  await idleTurn();
  expect(names.some(event => event.attribute === SUBLIST_PAINT_SAMPLING_ATTRIBUTE && !event.witnessOpen)).toBe(true);
  expect(names.some(event => event.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE && !event.witnessOpen)).toBe(true);
  state.table.style.backgroundColor = '#182430';
  checkpoint = 'paint-color';
  await vi.waitFor(() => expect(state.table.querySelector('th')!.style.getPropertyValue('--nsp-fixed-sublist-surface')).toBe('rgb(24, 36, 48)'));
  // The second (programmatic) activation uses a genuinely settled producer.
  // The separate pointer/timer regression covers the in-flight reader handoff.
  await vi.waitFor(() => expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false));
  await idleTurn();
  state.choice.value = ''; state.choice.dispatchEvent(new Event('change')); names.length = 0; state.apply.click();
  checkpoint = 'none-row-requests';
  await vi.waitFor(() => expect(engine.rowRequests).toHaveLength(36), { timeout: 20000 });
  checkpoint = 'none-completion';
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.auditReplies).toHaveLength(4); expect(state.activate).toHaveBeenCalledTimes(36); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(36);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  await assertReleased();
});

it('distinguishes a real late Fixed Headers mount from established interactive sampling', async () => {
  const state = await mountSummary(fixture()); names.length = 0;
  let mounting: Promise<void> | undefined;
  state.form.addEventListener('click', event => {
    if (event.target === state.apply) mounting = mountHeaders(state);
  });
  holdAuditIO(); state.apply.click();
  try { await mounting; } finally { engine.io.release?.(); engine.io.auditGate = undefined; }
  await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
  expect(names.some(event => event.attribute === 'data-nsp-fixed-sublist-headers' && event.operation === 'set' && event.witnessOpen)).toBe(true);
  expect(engine.reads.length).toBeGreaterThan(0); expect(engine.auditReplies).toHaveLength(2);
  expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row'); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
  expect(diagnostic(state.toolbar, 'witness-zone')).toBe('ancestor'); expect(diagnostic(state.toolbar, 'witness-attribute')).toBe('other');
  expect(engine.rowRequests).toHaveLength(0); expect(state.activate).not.toHaveBeenCalled();
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  await assertReleased();
});

it('completes all 18 rows with ordinary storage IO and freeze disabled', async () => {
  const base = fixture(); await mountHeaders(base, false); const state = await mountSummary(base); await idleTurn();
  names.length = 0; expect(engine.io.auditGate).toBeUndefined(); state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.auditReplies).toHaveLength(2); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
  expect(diagnostic(state.toolbar, 'row-request')).toBe('called'); expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(engine.rowRequests).toHaveLength(18); expect(state.activate).toHaveBeenCalledTimes(18); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(18);
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  const after = captureSummaryPublicCohort(document)!;
  expect(after.matrix.map(row => row[4].find(cell => cell[0] === 'rfsummary')?.[1])).toEqual(Array(18).fill('Group'));
  expect(state.apply.disabled).toBe(false); expect(state.apply.hasAttribute('aria-busy')).toBe(false);
  await assertReleased();
});

it('defers the actual isolated popup consumer across all 18 rows and resumes after witness disposal', async () => {
  const state = await mountSummary(fixture()), popupScope = new LifecycleScope(); scopes.push(popupScope);
  const context: FeatureContext = { scope: popupScope, url: location.href, uiAdapter: state.adapter };
  // This separate source-level control intentionally does not mount surface
  // sampling. It invokes the actual popup consumer, not a replacement reader.
  // Empty synthetic dropdowns means no appearance layer/geometry is invented.
  const bridge = createNativeStyleBridge({ document, moduleId: 'fixed-sublist-headers', css: '[data-nsp-fixed-sublist-headers] { color: inherit; }' });
  popupScope.add(() => bridge.destroy());
  const helper = installSublistPopupCoexistence({ context, document, bridge, isCurrent: () => !popupScope.disposed,
    ownsLayer: () => false, remember: () => {} });
  await vi.waitFor(() => expect(helper.status).toBe('complete'));
  state.form.addEventListener('click', event => { if (event.target === state.apply) helper.invalidate(); });
  names.length = 0; state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  await idleTurn();
  expect(names.some(event => event.target === 'HTML' && event.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE && event.operation === 'set' && !event.witnessOpen)).toBe(true);
  expect(names.some(event => event.target === 'HTML' && event.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE && event.operation === 'remove')).toBe(true);
  expect(names.some(event => event.attribute === SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(false);
  expect(engine.auditReplies).toHaveLength(2); expect(engine.browser.userScripts.execute).toHaveBeenCalled();
  expect(engine.reads.every(phase => phase === 'locate')).toBe(true); expect(engine.readStatuses).toContain('complete');
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed'); expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0); expect(engine.rowRequests).toHaveLength(18);
  expect(state.activate).toHaveBeenCalledTimes(18); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(18);
  const after = captureSummaryPublicCohort(document)!;
  expect(after.matrix.map(row => row[4].find(cell => cell[0] === 'rfsummary')?.[1])).toEqual(Array(18).fill('Group'));
  expect(state.apply.disabled).toBe(false); await assertReleased();
});

describe('meaningful drift still refuses with the real module boundary', () => {
  it.each(['structure-aba', 'form-owner', 'hidden', 'disabled', 'readonly', 'row-identity', 'cell-identity', 'check-identity'])(
    '%s cannot be accepted from an equal final matrix', async change => {
      const state = await mountSummary(fixture());
      state.form.addEventListener('click', event => {
        if (event.target !== state.apply) return;
        const row = state.initial.rows[0].node, cell = row.cells[0], check = cell.querySelector('input')!;
        if (change === 'structure-aba') { const parent = state.table.parentElement!; state.table.remove(); parent.append(state.table); }
        else if (change === 'form-owner') state.table.querySelector('[data-testid="anonymous-add"] input')!.setAttribute('form', 'foreign-form');
        else if (['hidden', 'disabled', 'readonly'].includes(change)) row.setAttribute(change, '');
        else if (change === 'row-identity') row.replaceWith(row.cloneNode(true));
        else if (change === 'cell-identity') cell.replaceWith(cell.cloneNode(true));
        else check.replaceWith(check.cloneNode(true));
      });
      state.apply.click(); await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
      expect(engine.auditReplies).toHaveLength(2); expect(diagnostic(state.toolbar, 'audit-ack')).toBe('observed');
      expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row'); expect(engine.rowRequests).toHaveLength(0);
      expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
      await assertReleased();
    });
});

it('declines at the admission deadline while an actual popup reader remains pending and ignores its late return', async () => {
  const base = fixture(), producerScope = new LifecycleScope(); scopes.push(producerScope);
  let releaseRead!: () => void;
  const readWait = new Promise<void>(resolve => { releaseRead = resolve; }); engine.io.beforeRead = () => readWait;
  headerContext = { scope: producerScope, url: location.href, uiAdapter: base.adapter, settings: { freezeFirstColumn: true } };
  await headers.onEnable?.(headerContext);
  await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(0));
  const state = await mountSummary(base);
  try {
    state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'), { timeout: 3000 });
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed');
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
  } finally { releaseRead(); engine.io.beforeRead = undefined; }
  await idleTurn(); expect(engine.rowRequests).toHaveLength(0); // No automatic retry on the late response.
  state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); // A new explicit gesture, after actual cleanup.
  await assertReleased();
});

it('declines foreign popup metadata before capture without overwriting it or recording an audit', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  document.documentElement.setAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE, 'foreign-fixture-evidence');
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'));
  expect(diagnostic(state.toolbar, 'capture-reason')).toBe('appearance-ownership');
  expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
  expect(document.documentElement.getAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe('foreign-fixture-evidence');
  await disposeAll(); expect(document.documentElement.getAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe('foreign-fixture-evidence');
  document.documentElement.removeAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE); // Synthetic fixture teardown only.
  await assertReleased();
});

it('keeps unknown results locked when a producer is disabled during the actual receiver operation', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  state.hooks.afterSet = () => { void headers.onDisable?.(headerContext!); };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'row-request')).toBe('called'));
  await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false));
  expect(diagnostic(state.toolbar, 'phase')).not.toBe('complete'); expect(state.apply.disabled).toBe(true);
  const requests = engine.rowRequests.length; state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(requests);
  expect(document.body.hasAttribute('data-nsp-fixed-sublist-headers')).toBe(false);
  await assertReleased();
});

it('refuses a visible native candidate without writing or closing it', async () => {
  const base = fixture(), popup = document.createElement('div'); popup.textContent = 'Synthetic native popup';
  base.table.querySelector('th')!.append(popup);
  vi.spyOn(popup, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList);
  Object.assign(window, { dropdowns: { native: { bOpen: true, div: popup } } });
  await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  expect(engine.reads).toContain('confirm'); expect(engine.readStatuses).toContain('complete');
  names.length = 0; state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'), { timeout: 3000 });
  expect(engine.rowRequests).toHaveLength(0); expect(engine.auditReplies).toHaveLength(0); expect(state.labels).toEqual(Array(18).fill(''));
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  expect(popup.isConnected).toBe(true); expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  await assertReleased();
});

it('releases every early admission path and reserves Summary before a producer prepare can reenter', async () => {
  const state = await mountSummary(fixture());
  let nested: ReturnType<typeof runAuditedSummaryPublicBatch> | undefined;
  const readNested = (): ReturnType<typeof runAuditedSummaryPublicBatch> | undefined => nested;
  let nestedReason: string | undefined;
  const resume = vi.fn();
  const participant = registerOwnedAppearance(document, { prepare: () => {
    nested = runAuditedSummaryPublicBatch('GROUP', document, location.href, {}, () => true, undefined,
      value => { nestedReason = value.captureReason; }); return true;
  }, isCurrent: () => true, resume });
  for (const mode of ['unsupported', 'missing', 'ineligible', 'unchanged', 'aborted'] as const) {
    nested = undefined; nestedReason = undefined;
    if (mode === 'missing') state.table.id = 'not-the-current-table';
    if (mode === 'ineligible') state.initial.rows.forEach(row => { row.node.setAttribute('disabled', ''); });
    const controller = new AbortController(); if (mode === 'aborted') controller.abort();
    const result = await runAuditedSummaryPublicBatch(mode === 'unsupported' ? 'SUM' : mode === 'unchanged' ? '' : 'GROUP', document,
      location.href, {}, () => true, controller.signal);
    expect(result.ok).toBe(mode === 'unchanged');
    // Invalid original capture is rejected before any producer callback.
    expect((await readNested())?.ok).toBe(mode === 'unchanged' ? false : undefined);
    expect(nestedReason).toBe(mode === 'unchanged' ? 'gesture-busy' : undefined);
    state.table.id = 'returnfields_splits'; state.initial.rows.forEach(row => { row.node.removeAttribute('disabled'); });
    expect(participant.held()).toBe(false);
  }
  expect(resume).toHaveBeenCalledTimes(4); expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
  participant.dispose(); const lease = tryAcquireOwnedAppearance(document)!; expect(lease.isCurrent()).toBe(true); lease.release();
  await assertReleased();
});

it('releases the complete appearance hold when actual audit persistence rejects', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  engine.browser.storage.local.set.mockRejectedValueOnce(Error('Synthetic IO unavailable'));
  names.length = 0; state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('audit-intent'));
  expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed'); expect(engine.rowRequests).toHaveLength(0);
  await idleTurn(); expect(names.some(event => event.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE && !event.witnessOpen)).toBe(true);
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  await assertReleased();
});

it('does not erase a foreign owned paint priority while the initial audit is waiting', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  const cell = state.initial.rows[0].cells[0].node;
  engine.io.beforeSet = () => { cell.style.setProperty('--nsp-fixed-sublist-surface', 'rgb(9, 8, 7)', 'important'); };
  state.apply.click(); await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
  expect(engine.rowRequests).toHaveLength(0); expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row');
  await disposeAll();
  expect(cell.style.getPropertyValue('--nsp-fixed-sublist-surface')).toBe('rgb(9, 8, 7)');
  expect(cell.style.getPropertyPriority('--nsp-fixed-sublist-surface')).toBe('important'); await assertReleased();
});

it('keeps the final witness strict when real ancestor state changes during final audit persistence', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  engine.io.beforeSet = values => {
    const entries = values[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[] | undefined;
    if (entries?.some(entry => entry.status === 'success')) state.form.setAttribute('data-native-state', 'changed');
  };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('audit-completion'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); expect(state.labels).toEqual(Array(18).fill('Group'));
  expect(diagnostic(state.toolbar, 'witness-reason')).toBe('history'); expect(state.apply.disabled).toBe(true);
  state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(18); await assertReleased();
});

it.each(['visibility', 'check-identity', 'ancestry-aba'] as const)('preserves a verified prefix and locks on mid-batch %s drift', async change => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  engine.io.afterRowReply = () => {
    if (engine.rowRequests.length !== 2) return;
    if (change === 'visibility') document.getElementById('returnfields_row_18')!.setAttribute('hidden', '');
    else if (change === 'check-identity') { const check = state.table.querySelector('tr[id] input')!; check.replaceWith(check.cloneNode(true)); }
    else { const parent = state.table.parentElement!; state.table.remove(); parent.append(state.table); }
  };
  state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('row-confirm'), { timeout: 10000 });
  expect(engine.rowRequests).toHaveLength(2); expect(state.apply.disabled).toBe(true);
  expect(audits()[0].resultPreview).toContain('1 verified changes');
  expect(diagnostic(state.toolbar, 'witness-reason')).not.toBe('none');
  state.apply.click(); await idleTurn(); expect(engine.rowRequests).toHaveLength(2); await assertReleased();
});

it('declines an unverified popup cleanup fault rather than treating absent work as ready', async () => {
  const state = await mountSummary(fixture()), popupScope = new LifecycleScope(); scopes.push(popupScope);
  const context: FeatureContext = { scope: popupScope, url: location.href, uiAdapter: state.adapter };
  const bridge = createNativeStyleBridge({ document, moduleId: 'fixed-sublist-headers', css: '[data-nsp-fixed-sublist-headers] { color: inherit; }' });
  popupScope.add(() => bridge.destroy());
  const remove = document.documentElement.removeAttribute.bind(document.documentElement);
  const fault = vi.spyOn(document.documentElement, 'removeAttribute').mockImplementation(name => {
    if (name === NATIVE_POPUP_DOCUMENT_ATTRIBUTE) throw Error('Synthetic cleanup refused');
    remove(name);
  });
  const helper = installSublistPopupCoexistence({ context, document, bridge, isCurrent: () => !popupScope.disposed,
    ownsLayer: () => false, remember: () => {} });
  try {
    await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(0)); await idleTurn();
    expect(helper.status).toBe('unavailable'); expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(true);
    state.apply.click(); await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'));
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    await disposeAll();
  } finally {
    fault.mockRestore(); document.documentElement.removeAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE); // Failed DOM setter fixture teardown, not product recovery.
  }
  await assertReleased();
});

it('admits a fresh explicit Apply after settled real pointer/focus/keyboard producer work', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  for (const type of ['pointerover', 'pointerdown', 'focusin', 'keydown', 'pointerup']) {
    const reads = engine.reads.length; state.apply.dispatchEvent(new Event(type, { bubbles: true }));
    await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false));
    await idleTurn();
  }
  names.length = 0; state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); expect(names.filter(event => event.witnessOpen)).toHaveLength(0); await assertReleased();
});

it('does not treat a real producer remount during the initial audit as established coexistence', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  let remounted = false;
  engine.io.beforeSet = () => { if (!remounted) { remounted = true; void headers.onPageLoad?.(headerContext!); } };
  state.apply.click(); await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
  expect(diagnostic(state.toolbar, 'phase')).toBe('pre-row'); expect(engine.rowRequests).toHaveLength(0);
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix); await assertReleased();
});

it('retains a pending completion audit honestly and releases appearance after the last witness', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  engine.io.beforeSet = values => {
    const entries = values[HIGH_RISK_AUDIT_LOG_STORAGE_KEY] as { status: string }[] | undefined;
    if (entries?.some(entry => entry.status === 'success')) throw Error('Synthetic completion IO rejected');
  };
  names.length = 0; state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('audit-completion'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); expect(state.labels).toEqual(Array(18).fill('Group'));
  expect(audits()[0].status).toBe('intent-recorded'); expect(diagnostic(state.toolbar, 'witness-reason')).toBe('none');
  expect(names.filter(event => event.witnessOpen)).toHaveLength(0); await idleTurn();
  expect(names.some(event => event.attribute === NATIVE_POPUP_DOCUMENT_ATTRIBUTE && !event.witnessOpen)).toBe(true);
  await assertReleased();
});

it('releases on consumer lifecycle abort before pending audit returns, without releasing a replacement holder later', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  const summaryScope = scopes[scopes.length - 1]; holdAuditIO(); state.apply.click();
  let replacement: ReturnType<typeof tryAcquireOwnedAppearance>;
  try {
    await vi.waitFor(() => expect(engine.browser.storage.local.set).toHaveBeenCalled());
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).not.toBeNull();
    await summaryScope.dispose();
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
    replacement = tryAcquireOwnedAppearance(document);
    expect(replacement, 'Consumer OFF must not retain appearance while old audit IO waits').toBeDefined();
    engine.io.release?.(); engine.io.auditGate = undefined;
    await vi.waitFor(() => expect(audits()?.[0].status).toBe('blocked'));
    expect(replacement?.isCurrent()).toBe(true); expect(engine.rowRequests).toHaveLength(0);
  } finally { replacement?.release(); engine.io.release?.(); engine.io.auditGate = undefined; }
  await assertReleased();
});

it('declines reentrant admission while a real surface flush is committing native decorations', async () => {
  const state = await mountSummary(fixture()), cell = state.initial.rows[0].cells[0].node;
  const set = cell.setAttribute.bind(cell); let probed = false, admitted = false;
  vi.spyOn(cell, 'setAttribute').mockImplementation((name, value) => {
    set(name, value);
    if (name === 'data-nsp-form-ergonomics-first-visible' && !probed) {
      probed = true; const lease = tryAcquireOwnedAppearance(document); admitted = Boolean(lease); lease?.release();
    }
  });
  await mountHeaders(state);
  expect(probed).toBe(true); expect(admitted, 'An active producer write cannot be admitted as synchronously ready').toBe(false);
  expect(engine.rowRequests).toHaveLength(0); await assertReleased();
});

it('declines reentrant admission while actual popup appearance ownership is retiring', async () => {
  const state = await mountSummary(fixture()), popupScope = new LifecycleScope(); scopes.push(popupScope);
  const header = state.table.querySelector<HTMLElement>('th')!, popup = document.createElement('div'); header.append(popup);
  header.style.setProperty('z-index', '3', 'important');
  vi.spyOn(popup, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList);
  Object.assign(window, { dropdowns: { native: { bOpen: true, div: popup } } });
  const bridge = createNativeStyleBridge({ document, moduleId: 'fixed-sublist-headers', css: '[data-nsp-fixed-sublist-headers] { color: inherit; }' });
  popupScope.add(() => bridge.destroy());
  const helper = installSublistPopupCoexistence({ context: { scope: popupScope, url: location.href, uiAdapter: state.adapter },
    document, bridge, isCurrent: () => !popupScope.disposed, ownsLayer: node => node === header, remember: () => {} });
  await vi.waitFor(() => expect(helper.status).toBe('complete')); expect(header.style.zIndex).toBe('10');
  const set = header.style.setProperty.bind(header.style); let probed = false, admitted = false;
  vi.spyOn(header.style, 'setProperty').mockImplementation((name, value, priority) => {
    set(name, value, priority);
    if (name === 'z-index' && value === '3' && !probed) {
      probed = true; const lease = tryAcquireOwnedAppearance(document); admitted = Boolean(lease); lease?.release();
    }
  });
  popup.hidden = true; helper.invalidate();
  expect(probed).toBe(true); expect(admitted).toBe(false); expect(header.style.zIndex).toBe('3');
  expect(header.style.getPropertyPriority('z-index')).toBe('important'); await assertReleased();
});

it.each(['pointer', 'keyboard'] as const)('admits the real %s interactive sequence and onclick without an await before activation', async activation => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  names.length = 0;
  if (activation === 'pointer') {
    state.apply.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    state.apply.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' }));
  } else {
    state.apply.focus();
    state.apply.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', code: 'Enter' }));
  }
  // happy-dom does not supply a browser keyboard/mouse default-action engine.
  // This explicit synthetic default click still invokes the actual mounted
  // onclick, after the actual document capture handlers, with no preparation wait.
  state.apply.click();
  await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('complete'), { timeout: 20000 });
  expect(engine.rowRequests).toHaveLength(18); expect(engine.auditReplies).toHaveLength(2);
  expect(state.labels).toEqual(Array(18).fill('Group')); expect(names.filter(event => event.witnessOpen)).toHaveLength(0);
  await assertReleased();
});

it('retains a bounded deadline refusal when a prior pointer reader cannot settle within the admission budget', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  let releaseRead!: () => void, readerEntered!: () => void;
  const pendingRead = new Promise<void>(resolve => { releaseRead = resolve; });
  const entered = new Promise<void>(resolve => { readerEntered = resolve; });
  engine.io.beforeRead = () => { readerEntered(); return pendingRead; };
  const readCount = engine.reads.length;
  try {
    expect(state.apply.disabled).toBe(false);
    state.apply.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    // Yield to the producer's actual timer and wait until its real bridge read
    // reaches synthetic transport IO. No holder/prepare/receipt is fabricated.
    await entered;
    expect(engine.reads.length).toBeGreaterThan(readCount);
    expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(true);
    state.apply.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' }));
    // Abort retires DOM evidence synchronously; pending transport cleanup is
    // still owned until the actual read returns. This gap is not DOM-visible.
    expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false);
    expect(state.apply.disabled).toBe(false);
    expect(sameSummaryPublicReferences(state.initial, captureSummaryPublicCohort(document))).toBe(true);
    state.apply.click(); // The only explicit Summary activation in this case.
    await vi.waitFor(() => expect(diagnostic(state.toolbar, 'phase')).toBe('capture'), { timeout: 3000 });
    expect(diagnostic(state.toolbar, 'capture-reason')).toBe('appearance-lifecycle');
    expect(state.apply.hasAttribute('aria-busy')).toBe(false);
    expect(diagnostic(state.toolbar, 'audit-ack')).toBe('not-observed');
    expect(diagnostic(state.toolbar, 'row-request')).toBe('not-called');
    for (const key of ['reason', 'phase', 'type', 'zone', 'attribute', 'attribute-category', 'target-kind', 'technical-attribute']) {
      expect(diagnostic(state.toolbar, `witness-${key}`)).toBe('none');
    }
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(audits()).toBeUndefined(); expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
    expect(document.querySelector('[id^="nsp-summary-public-row-"]')).toBeNull();
    expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false);
    expect(document.querySelectorAll('[data-nsp-native-popup-evidence]')).toHaveLength(0);
    expect(document.body.getAttribute('data-nsp-fixed-sublist-headers')).toBe('');
    expect(document.body.hasAttribute(SUBLIST_PAINT_SAMPLING_ATTRIBUTE)).toBe(false);
    expect(state.labels).toEqual(Array(18).fill(''));
    expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
    expect(state.toolbar.querySelector('[role="status"]')!.textContent)
      .toBe('Visible Summary change could not be completed. Review NetSuite before another action.');
  } finally { releaseRead(); engine.io.beforeRead = undefined; }
  await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(readCount + 1));
  await vi.waitFor(() => expect(document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE)).toBe(false));
  await idleTurn();
  expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
  expect(state.labels).toEqual(Array(18).fill(''));
  expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  expect(diagnostic(state.toolbar, 'phase')).toBe('capture'); // No automatic retry after reader completion.
  await new Promise(resolve => setTimeout(resolve, 3100));
  expect(diagnostic(state.toolbar, 'capture-reason')).toBe('appearance-lifecycle');
  expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
  state.choice.dispatchEvent(new Event('change'));
  expect(diagnostic(state.toolbar, 'capture-reason')).toBe('none');
  await assertReleased();
});

it('drains a real pointer timer reader and applies one gesture to the original eighteen rows', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  failureReadout = () => ({ phase: diagnostic(state.toolbar, 'phase'), reason: diagnostic(state.toolbar, 'capture-reason'), reads: engine.reads,
    readStatuses: engine.readStatuses, names, bodyMarker: document.body.getAttribute('data-nsp-fixed-sublist-headers'), popupMarker: document.documentElement.hasAttribute(NATIVE_POPUP_DOCUMENT_ATTRIBUTE) });
  let releaseRead!: () => void, readerEntered!: () => void;
  const pending = new Promise<void>(resolve => { releaseRead = resolve; });
  const entered = new Promise<void>(resolve => { readerEntered = resolve; });
  engine.io.beforeRead = () => { readerEntered(); return pending; };
  try {
    state.apply.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }));
    await entered;
    state.apply.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' }));
    expect(sameSummaryPublicReferences(state.initial, captureSummaryPublicCohort(document))).toBe(true);
    state.apply.click();
    engine.io.beforeRead = undefined; releaseRead();
    await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false), { timeout: 20000 });
    expect(engine.rowRequests, JSON.stringify(failureReadout())).toHaveLength(18);
    await vi.waitFor(() => expect(audits()?.[0].status).toBe('success'));
    expect(state.labels).toEqual(Array(18).fill('Group')); expect(state.owner.doAddEdit).toHaveBeenCalledTimes(18);
    expect(new Set(engine.rowRequests.map((request: any) => request.operation.rowKey))).toEqual(new Set(state.initial.rows.map(row => row.key)));
    expect(engine.auditReplies).toHaveLength(2); expect(diagnostic(state.toolbar, 'phase')).toBe('complete');
  } finally { engine.io.beforeRead = undefined; releaseRead(); }
  await assertReleased();
});

it('keeps the fresh admission reader veto after consumer OFF until its own local finally settles', async () => {
  const base = fixture(); await mountHeaders(base); const state = await mountSummary(base); await idleTurn();
  const consumerScope = scopes[scopes.length - 1];
  const reads = engine.reads.length; let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }); engine.io.beforeRead = () => gate;
  try {
    state.apply.click(); await vi.waitFor(() => expect(engine.reads.length).toBe(reads + 1));
    // Abort before the client read timeout. A held remote gate alone cannot
    // prove a local job is pending after that timeout has already settled it.
    await consumerScope.dispose();
    await idleTurn();
    expect(engine.reads).toHaveLength(reads + 1); // No replacement reader while the admission job is still owned.
    expect(tryAcquireOwnedAppearance(document)).toBeUndefined();
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(state.labels).toEqual(Array(18).fill(''));
  } finally { engine.io.beforeRead = undefined; release(); }
  await idleTurn(); await assertReleased();
});

it.each(['release', 'remember'] as const)('retains cleanup uncertainty after a real partial popup rollback %s fault and a later complete empty read', async fault => {
  const base = fixture(), producerScope = new LifecycleScope(); scopes.push(producerScope);
  const header = base.table.querySelector<HTMLElement>('th')!, head = base.table.tHead!;
  const popup = document.createElement('div'); popup.textContent = 'Synthetic native popup'; header.append(popup);
  vi.spyOn(popup, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 100, 100)] as unknown as DOMRectList);
  Object.assign(window, { dropdowns: { native: { bOpen: true, div: popup } } });
  const bridge = createNativeStyleBridge({ document, moduleId: 'fixed-sublist-headers', css: '[data-nsp-fixed-sublist-headers] { color: inherit; }' });
  producerScope.add(() => bridge.destroy());
  const trace: string[] = [], remembers = new Map<HTMLElement, number>();
  const releaseFaults: Array<{ mockRestore(): void }> = [];
  const acquire = bridge.acquireInlineProperty.bind(bridge);
  const acquired: HTMLElement[] = [];
  const acquisition = vi.spyOn(bridge, 'acquireInlineProperty').mockImplementation((node, property, options) => {
    const lease = acquire(node, property, options); // Real bridge acquisition and real lease, never a fabricated result.
    if (lease && property === 'z-index') {
      acquired.push(node); const release = lease.release.bind(lease);
      releaseFaults.push(vi.spyOn(lease, 'release').mockImplementation(() => {
        trace.push(node === header ? 'release-header' : 'release-head');
        if (fault === 'release' && node === header) throw Error('Declared partial rollback release failure');
        release();
      }));
    }
    return lease;
  });
  const helper = installSublistPopupCoexistence({ context: { scope: producerScope, url: location.href, uiAdapter: base.adapter },
    document, bridge, isCurrent: () => !producerScope.disposed, ownsLayer: node => node === header || node === head,
    remember(node) {
      trace.push(node === header ? 'remember-header' : 'remember-head');
      const count = (remembers.get(node) ?? 0) + 1; remembers.set(node, count);
      if (node === head && count === 1) throw Error('Declared later acquisition-stage remember failure');
      if (fault === 'remember' && node === header && count === 2) throw Error('Declared partial rollback remember failure');
    } });
  try {
    await vi.waitFor(() => expect(trace).toHaveLength(6));
    expect(helper.status).toBe('unavailable');
    expect(acquired).toEqual([header, head]);
    expect(trace).toEqual(['remember-header', 'remember-head', 'release-header', 'remember-header', 'release-head', 'remember-head']);
    expect(head.style.zIndex).toBe(''); // A failed sibling does not prevent the later real lease release.
    popup.remove(); Object.assign(window, { dropdowns: {} });
    const reads = engine.reads.length; helper.invalidate();
    await vi.waitFor(() => expect(engine.reads.length).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(helper.status).toBe('complete'));
    expect(engine.reads.at(-1)).toBe('locate'); expect(engine.readStatuses.at(-1)).toBe('complete');
    await idleTurn();
    const state = await mountSummary(base); expect(state.apply.disabled).toBe(false);
    state.apply.click();
    await vi.waitFor(() => expect(state.apply.hasAttribute('aria-busy')).toBe(false), { timeout: 20000 });
    expect(diagnostic(state.toolbar, 'phase')).toBe('capture');
    expect(diagnostic(state.toolbar, 'capture-reason')).toBe('appearance-blocked');
    expect(engine.auditReplies).toHaveLength(0); expect(engine.rowRequests).toHaveLength(0);
    expect(state.activate).not.toHaveBeenCalled(); expect(state.owner.doAddEdit).not.toHaveBeenCalled();
    expect(state.labels).toEqual(Array(18).fill(''));
    expect(captureSummaryPublicCohort(document)?.matrix).toEqual(state.initial.matrix);
  } finally { releaseFaults.forEach(spy => spy.mockRestore()); acquisition.mockRestore(); }
  await assertReleased();
});
