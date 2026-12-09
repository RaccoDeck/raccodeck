// @vitest-environment happy-dom
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), send: vi.fn(), execute: vi.fn(), scripting: vi.fn(), browserInfo: vi.fn() }));
const api = vi.hoisted(() => ({ runtime: { id: 'fixture-extension', sendMessage: mocks.send, getBrowserInfo: mocks.browserInfo },
  storage: { local: { get: mocks.get } }, userScripts: { execute: mocks.execute as typeof mocks.execute | undefined },
  scripting: { executeScript: mocks.scripting } }));
vi.mock('wxt/browser', () => ({ browser: api }));
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { bundleDropdownHash, validateBundleDropdownOperation, type BundleDropdownOperation } from '../src/core/page-bridge/bundle-dropdown-contract';
import { runBundleDropdownOperation } from '../src/core/page-bridge/page-write-runner';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { buildPageWriteMainWorldSource } from '../src/core/page-bridge/page-write-main-world';
import { getBundleDropdownRuntimeError, registerBundleDropdownRuntime, reserveBundleDropdownSnapshot } from '../src/core/write/bundle-dropdown-authorization';
import { FEATURE_TOGGLES_STORAGE_KEY, FEATURE_SETTINGS_STORAGE_KEY } from '../src/core/storage/feature-storage-keys';
import { getObserverBusDiagnostics } from '../src/core/observer/observer-bus';
import { validatePageWriteOperationResult } from '../src/core/messaging/page-write-operations';

const receivers = await loadPageWriteReceivers();
let receiver = receivers.original;
let representation: typeof pageWriteReceiverModes[number] = 'original';
const evaluateInjection = (code: string) => window.eval(representPageWriteInjection(code, receivers, representation));
const PAGE = 'https://12345.app.netsuite.com/app/common/scripting/scriptlist.nl';
const generation = 'nsp_bundle_fixture_generation', markerId = 'nsp_bundle_fixture_marker';
const scopes: LifecycleScope[] = [];
let native: any;
function operation(extra: Partial<BundleDropdownOperation> = {}): BundleDropdownOperation {
  const issuedAt = Date.now(); return { kind: 'bundleDropdown', featureId: 'bundle-dropdown-enhancer', dropdownName: 'bundlefilter',
    phase: 'snapshot', generation, cancelMarkerId: markerId, issuedAt, expiresAt: issuedAt + 5000, url: PAGE, ...extra };
}
function execute(op: BundleDropdownOperation, extra: Record<string, unknown> = {}): Promise<any> {
  const envelope = { source: 'netsuite-powertoys-background', correlationId: 'nsp_write_bundle_fixture',
    expiresAt: op.expiresAt, operation: op, pageUrl: PAGE, ...extra };
  return window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${receiver}\n}())`);
}
function fixture(stage?: string) {
  document.body.innerHTML = '<form><div class="ns-dropdown" data-name="bundlefilter"><input name="inpt_bundlefilter"><input id="hddn_bundlefilter" type="hidden" value=""><div class="dropdownDiv"></div></div></form>';
  const input = document.querySelector<HTMLInputElement>('[name="inpt_bundlefilter"]')!, hidden = document.querySelector<HTMLInputElement>('#hddn_bundlefilter')!;
  const popup = document.querySelector<HTMLElement>('.dropdownDiv')!;
  const marker = document.createElement('span'); marker.id = markerId; marker.setAttribute('data-nsp-bundle-lifetime', generation); document.body.appendChild(marker);
  const fail = (at: string) => { if (stage === at) { hidden.value = 'unexpected'; throw new Error(at); } };
  native = { name: 'bundlefilter', inpt: input, hddn: hidden, div: popup, bOpen: true,
    valueArray: ['200', '', '100'], textArray: ['200', '- All -', '100'],
    getValue: vi.fn(() => { fail('getValue'); return hidden.value; }),
    deleteAllOptions: vi.fn(() => { fail('deleteAllOptions'); native.valueArray = []; native.textArray = []; }),
    addOption: vi.fn((text: string, value: string) => { fail('addOption'); native.valueArray.push(value); native.textArray.push(text); }),
    initializeElements: vi.fn(() => { fail('initializeElements'); popup.replaceChildren(); native.textArray.forEach((text: string) => {
      // Deliberate counterexample: this plausible native sink interprets HTML.
      // The receiver must NEVER send a newly enriched label into this API.
      const row = document.createElement('div'); row.innerHTML = text; popup.appendChild(row);
    }); }),
    getIndexForValue: vi.fn((value: string) => { fail('getIndexForValue'); return native.valueArray.indexOf(value); }),
    setValue: vi.fn((value: string) => { fail('setValue'); hidden.value = value; }),
    open: vi.fn(), close: vi.fn(), onBlur: vi.fn(),
  };
  native.divArray = native.textArray.map((text: string) => { const row = document.createElement('div'); row.textContent = text; popup.append(row); return row; });
  (window as any).getDropdown = (candidate: HTMLInputElement) => candidate === input ? native : null;
  return { input, hidden, popup, marker };
}
async function snapshot() { const result = await execute(operation()); expect(result.ok).toBe(true); return result.data; }
function reorder(snapshot: any): BundleDropdownOperation { return operation({ phase: 'open', controllerId: snapshot.controllerId }); }
function request(op: BundleDropdownOperation) { return { type: 'nsp:page-write-operation', source: 'netsuite-powertoys-content',
  correlationId: 'nsp_write_bundle_fixture', operation: op, pageUrl: PAGE, timeoutMs: 5000 }; }
const sender = { id: 'fixture-extension', frameId: 0, documentId: 'fixture-doc', tab: { id: 7, url: PAGE }, url: PAGE };
function grant(): LifecycleScope { const scope = new LifecycleScope(); scopes.push(scope); expect(registerBundleDropdownRuntime(document, PAGE, scope, generation)).toBe(true); return scope; }
function actualTransport() {
  mocks.execute.mockImplementation(async (injection: any) => [{ frameId: 0, documentId: 'fixture-doc', result: await evaluateInjection(injection.js[0].code) }]);
  mocks.send.mockImplementation((req: any) => runPageWriteOperationInBackground(req, sender));
}

describe.each(pageWriteReceiverModes)('bundle dropdown actual typed boundary [%s]', mode => {
  beforeEach(() => { representation = mode; receiver = receivers[mode]; });
  it.each(['missing', 'throwing'])('releases only metadata through the real client/broker/receiver when the native catalogue is %s', async catalogue => {
    const scope = grant(); actualTransport();
    const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
    const controllerId = first.data.controllerId;
    const rows = native.divArray.slice(), popup = native.div;
    const methods = [native.getValue, native.open, native.close, native.setValue];
    const calls = methods.map(method => method.mock.calls.length);
    const selection = native.hddn.value;
    const valueDescriptor = Object.getOwnPropertyDescriptor(native, 'valueArray')!, textDescriptor = Object.getOwnPropertyDescriptor(native, 'textArray')!;
    if (catalogue === 'missing') { native.valueArray = null; native.textArray = null; }
    else {
      Object.defineProperty(native, 'valueArray', { configurable: true, get() { throw new Error('Native catalogue getter unavailable.'); } });
      Object.defineProperty(native, 'textArray', { configurable: true, get() { throw new Error('Native text getter unavailable.'); } });
    }
    await scope.dispose(); document.getElementById(markerId)!.setAttribute('data-nsp-bundle-revoked', '1');
    mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': false } });
    const released = await runBundleDropdownOperation(operation({ phase: 'release', controllerId }));
    expect(released).toEqual({ ok: true, data: { kind: 'bundleDropdown', phase: 'release', generation, controllerId, outcome: 'released' } });
    expect(methods.map(method => method.mock.calls.length)).toEqual(calls); expect(native.hddn.value).toBe(selection);
    expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false);
    expect(popup.hasAttribute('data-nsp-bundle-controller')).toBe(false);
    rows.forEach((row: HTMLElement) => expect(row.hasAttribute('data-nsp-bundle-option')).toBe(false));
    Object.defineProperty(native, 'valueArray', valueDescriptor); Object.defineProperty(native, 'textArray', textDescriptor);
    mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    document.getElementById(markerId)!.removeAttribute('data-nsp-bundle-revoked'); grant();
    expect((await runBundleDropdownOperation(operation())).ok).toBe(true);
  });

  it('promptly removes repeated real no-input registrations when their scopes abort', async () => {
    document.querySelector('form')!.remove();
    const originalSet = Map.prototype.set;
    let generationMap: Map<string, unknown> | undefined;
    let activeScope: LifecycleScope | undefined;
    const setSpy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: any) {
      if (value?.scope === activeScope && typeof key === 'string') generationMap = this as Map<string, unknown>;
      return originalSet.call(this, key, value);
    });
    try {
      for (let index = 0; index < 30; index++) {
        activeScope = new LifecycleScope(); scopes.push(activeScope);
        const id = `nsp_bundle_empty_${index}`;
        expect(registerBundleDropdownRuntime(document, PAGE, activeScope, id)).toBe(true);
        expect(generationMap?.has(id)).toBe(true);
        await activeScope.dispose();
        expect(generationMap?.has(id)).toBe(false);
      }
    } finally { setSpy.mockRestore(); }
  });

  it('expires a real pending receipt within five seconds even without a later grant lookup', async () => {
    vi.useFakeTimers(); const scope = new LifecycleScope(); scopes.push(scope);
    const originalSet = Map.prototype.set;
    let generationMap: Map<string, unknown> | undefined;
    const setSpy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: any) {
      if (value?.scope === scope) generationMap = this as Map<string, unknown>;
      return originalSet.call(this, key, value);
    });
    try {
      expect(registerBundleDropdownRuntime(document, PAGE, scope, generation)).toBe(true);
      expect(reserveBundleDropdownSnapshot(operation({ controllerId: 'nsp_bundle_pending_controller' }))).toBe(true);
      await scope.dispose();
      expect(generationMap?.has(generation)).toBe(true);
      await vi.advanceTimersByTimeAsync(4_999); expect(generationMap?.has(generation)).toBe(true);
      await vi.advanceTimersByTimeAsync(1); expect(generationMap?.has(generation)).toBe(false);
    } finally { setSpy.mockRestore(); }
  });

  it('prunes expired retained grants on a new registration without a lookup', async () => {
    vi.useFakeTimers(); const oldScope = new LifecycleScope(), freshScope = new LifecycleScope(); scopes.push(oldScope, freshScope);
    const originalSet = Map.prototype.set;
    let generationMap: Map<string, unknown> | undefined;
    const setSpy = vi.spyOn(Map.prototype, 'set').mockImplementation(function (this: Map<unknown, unknown>, key: unknown, value: any) {
      if (value?.scope === oldScope) generationMap = this as Map<string, unknown>;
      return originalSet.call(this, key, value);
    });
    try {
      registerBundleDropdownRuntime(document, PAGE, oldScope, generation);
      reserveBundleDropdownSnapshot(operation({ controllerId: 'nsp_bundle_pending_controller' }));
      await oldScope.dispose();
      expect(vi.getTimerCount()).toBe(1);
      vi.setSystemTime(Date.now() + 5_001);
      const freshGeneration = 'nsp_bundle_fresh_registration';
      expect(registerBundleDropdownRuntime(document, PAGE, freshScope, freshGeneration)).toBe(true);
      expect(generationMap?.has(generation)).toBe(false); expect(vi.getTimerCount()).toBe(0);
      expect(generationMap?.has(freshGeneration)).toBe(true);
      await oldScope.dispose(); expect(generationMap?.has(freshGeneration)).toBe(true);
      await freshScope.dispose(); expect(generationMap?.has(freshGeneration)).toBe(false);
    } finally { setSpy.mockRestore(); }
  });

  it('cancels an older receipt timer without deleting a newer lifetime registered under the same generation', async () => {
    vi.useFakeTimers(); const oldScope = grant();
    expect(reserveBundleDropdownSnapshot(operation({ controllerId: 'nsp_bundle_pending_controller' }))).toBe(true);
    await oldScope.dispose(); expect(vi.getTimerCount()).toBe(1);
    const freshScope = grant(); expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(5_001);
    expect(getBundleDropdownRuntimeError(operation())).toBeUndefined();
    await freshScope.dispose(); expect(getBundleDropdownRuntimeError(operation())).toContain('lifetime');
  });

  it('cancels the owned receipt timer on release and preserves foreign metadata', async () => {
    vi.useFakeTimers(); const scope = grant(); actualTransport();
    const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
    native.divArray[0].setAttribute('data-nsp-bundle-option', 'nsp_bundle_foreign_0');
    native.div.setAttribute('data-nsp-bundle-controller', 'nsp_bundle_foreign');
    await scope.dispose(); expect(vi.getTimerCount()).toBe(1);
    document.getElementById(markerId)!.setAttribute('data-nsp-bundle-revoked', '1');
    const releaseOperation = operation({ phase: 'release', controllerId: first.data.controllerId });
    const result = await runBundleDropdownOperation(releaseOperation);
    expect(result.ok).toBe(true); expect(vi.getTimerCount()).toBe(0);
    expect(native.div.getAttribute('data-nsp-bundle-controller')).toBe('nsp_bundle_foreign');
    expect(native.divArray[0].getAttribute('data-nsp-bundle-option')).toBe('nsp_bundle_foreign_0');
    expect(getBundleDropdownRuntimeError(releaseOperation)).toContain('lifetime');
  });

  it.each(['receipt', 'controller', 'revocation', 'expired', 'frame'])('rejects release with an invalid %s without native interaction or metadata deletion', async invalid => {
    const scope = grant(); actualTransport(); const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
    await scope.dispose(); const marker = document.getElementById(markerId)!; marker.setAttribute('data-nsp-bundle-revoked', '1');
    const releaseOperation = operation({ phase: 'release', controllerId: first.data.controllerId });
    const methods = [native.getValue, native.open, native.close, native.setValue], calls = methods.map(method => method.mock.calls.length);
    if (invalid === 'receipt') releaseOperation.controllerId = 'nsp_bundle_not_owned';
    if (invalid === 'controller') Object.defineProperty(native, '__raccodeckBundleDropdownInstance', { value: 'nsp_bundle_later_owner', configurable: true });
    if (invalid === 'revocation') marker.removeAttribute('data-nsp-bundle-revoked');
    if (invalid === 'expired') { releaseOperation.issuedAt -= 6_000; releaseOperation.expiresAt -= 6_000; }
    if (invalid === 'frame') mocks.send.mockImplementation((req: any) => runPageWriteOperationInBackground(req, { ...sender, frameId: -1 }));
    const result = await runBundleDropdownOperation(releaseOperation); expect(result.ok).toBe(false);
    expect(methods.map(method => method.mock.calls.length)).toEqual(calls);
    expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(true);
  });

  it('requires actual revocation in the serialized receiver and rejects fabricated release business state', async () => {
    const first = await snapshot(); const releaseOperation = operation({ phase: 'release', controllerId: first.controllerId });
    expect((await execute(releaseOperation)).ok).toBe(false);
    document.getElementById(markerId)!.setAttribute('data-nsp-bundle-revoked', '1');
    const result = await execute(releaseOperation); expect(result.ok).toBe(true);
    expect(validatePageWriteOperationResult(releaseOperation, result.data)).toBe(true);
    for (const extra of [{ options: [] }, { selection: '' }, { catalogueHash: bundleDropdownHash([]) }, { isOpen: false }]) {
      expect(validatePageWriteOperationResult(releaseOperation, { ...result.data, ...extra })).toBe(false);
    }
    expect(validatePageWriteOperationResult(operation({ phase: 'probe', controllerId: first.controllerId }), result.data)).toBe(false);
  });
  it.each(['hash', 'selection'])('refuses a select with a changed %s before clicking the actual row', async changed => {
    const state = await snapshot(), clicked = vi.fn(); native.divArray[2].addEventListener('click', clicked);
    if (changed === 'selection') native.hddn.value = '200';
    const result = await execute(operation({ phase: 'select', controllerId: state.controllerId, catalogueHash: changed === 'hash' ? 'a'.repeat(64) : state.catalogueHash,
      selectedValue: state.selection, rowToken: state.controllerId + '_2', index: 2, value: '100' }));
    expect(result.ok).toBe(false); expect(clicked).not.toHaveBeenCalled();
  });
  it('confirms actual native row selection and exactly restores transient native flags', async () => {
    const state = await snapshot(); native.noslaving = 'native'; native.hddn.noslaving = false; native.hddn.setAttribute('onchange', '');
    native.divArray[2].addEventListener('click', () => { native.noslaving = 'changed'; native.hddn.noslaving = true; native.hddn.removeAttribute('onchange'); native.hddn.value = '100'; native.bOpen = false; });
    const result = await execute(operation({ phase: 'select', controllerId: state.controllerId, catalogueHash: state.catalogueHash, selectedValue: state.selection,
      rowToken: state.controllerId + '_2', index: 2, value: '100' }));
    expect(result).toMatchObject({ ok: true, data: { outcome: 'selected', selection: '100' } });
    expect(native.noslaving).toBe('native'); expect(native.hddn.noslaving).toBe(false); expect(native.hddn.getAttribute('onchange')).toBe('');
  });
  it('rejects foreign handler attributes in a prepared view before moving any row nodes', async () => {
    const state = await snapshot(), marker = document.getElementById(markerId)!, viewId = 'nsp_bundle_view_fixture';
    marker.setAttribute('data-nsp-bundle-view', viewId); const holder = document.createElement('span'); holder.id = viewId; holder.setAttribute('data-nsp-bundle-view-controller', state.controllerId); marker.append(holder);
    const originals = native.divArray.map((row: HTMLElement) => row.firstChild);
    state.options.forEach((option: any, index: number) => { const prepared = document.createElement('span'); prepared.setAttribute('data-nsp-bundle-view-row', state.controllerId + '_' + index); prepared.textContent = option.text; holder.append(prepared); });
    const foreign = document.createElement('mark'); foreign.className = 'nsp-bundle-match'; foreign.setAttribute('onclick', 'window.executed=true'); foreign.textContent = state.options[0].text; holder.children[0].replaceChildren(foreign);
    const result = await execute(operation({ phase: 'view', controllerId: state.controllerId, catalogueHash: state.catalogueHash, selectedValue: state.selection,
      view: { viewId, labels: state.options.map((option: any) => option.text), order: [0, 1, 2], query: '', activeIndex: null } }));
    expect(result.ok).toBe(false); native.divArray.forEach((row: HTMLElement, index: number) => expect(row.firstChild).toBe(originals[index])); expect((window as any).executed).not.toBe(true);
  });
  it('accepts the actual serialized snapshot result contract', async () => {
    const op = operation(), result = await execute(op);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(validatePageWriteOperationResult(op, result.data), JSON.stringify(result.data)).toBe(true);
  });
  it('opens and closes a lazy native popup through fixed typed interactions without rebuilding', async () => {
    grant(); actualTransport(); native.bOpen = false;
    native.open.mockImplementation(() => { native.bOpen = true; }); native.close.mockImplementation(() => { native.bOpen = false; });
    const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
    const opened = await runBundleDropdownOperation(operation({ phase: 'open' as any, controllerId: first.data.controllerId }));
    expect(opened).toMatchObject({ ok: true, data: { isOpen: true } });
    const closed = await runBundleDropdownOperation(operation({ phase: 'close' as any, controllerId: first.data.controllerId }));
    expect(closed).toMatchObject({ ok: true, data: { isOpen: false } }); expect(native.deleteAllOptions).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    (window as any).happyDOM.setURL(PAGE); vi.useRealTimers(); mocks.get.mockReset(); mocks.send.mockReset(); mocks.execute.mockReset(); mocks.scripting.mockReset();
    api.userScripts.execute = mocks.execute;
    mocks.browserInfo.mockReset(); mocks.browserInfo.mockResolvedValue({ name: 'Chrome' });
    mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    delete (window as any).wrappedJSObject; fixture();
  });
  afterEach(async () => { for (const scope of scopes.splice(0)) await scope.dispose(); document.body.replaceChildren(); delete (window as any).getDropdown; vi.useRealTimers(); });

  it('uses the production serializer/receiver and installs only bounded primitive provenance', async () => {
    const scope = grant(); actualTransport();
    const originalOpen = native.open, originalClose = native.close, originalBlur = native.onBlur;
    const response = await runBundleDropdownOperation(operation()); expect(response.ok, JSON.stringify(response)).toBe(true);
    if (!response.ok) return;
    expect(response.data.phase).toBe('snapshot');
    if (response.data.phase === 'release') throw new Error('Snapshot returned a release result.');
    expect(response.data.count).toBe(3); expect(response.data.selection).toBe('');
    expect(validatePageWriteOperationResult(operation(), response.data)).toBe(true);
    const descriptor = Object.getOwnPropertyDescriptor(native, '__raccodeckBundleDropdownInstance')!;
    expect(descriptor).toMatchObject({ value: response.data.controllerId, configurable: true, enumerable: false, writable: false });
    expect(native.open).toBe(originalOpen); expect(native.close).toBe(originalClose); expect(native.onBlur).toBe(originalBlur);
    expect(Object.keys(native)).not.toContain('__raccodeckBundleDropdownInstance');
    expect(mocks.scripting).not.toHaveBeenCalled(); expect(mocks.execute.mock.calls[0][0].target).toEqual({ tabId: 7, documentIds: ['fixture-doc'] });
    await scope.dispose();
  });

  it.each(['getValue', 'open', 'close'])('restores exact same native flags and selection when %s throws', async stage => {
    const first = await snapshot(); const target = native, hidden = native.hddn; target.noslaving = true; hidden.noslaving = false; hidden.setAttribute('onchange', '');
    target[stage] = vi.fn(() => { hidden.value = 'unexpected'; target.noslaving = false; hidden.removeAttribute('onchange'); throw new Error(stage); });
    const result = await execute(operation({ phase: stage === 'getValue' ? 'probe' : stage as 'open' | 'close', controllerId: first.controllerId }));
    expect(result.ok).toBe(false); expect(hidden.value).toBe(''); expect(target.noslaving).toBe(true); expect(hidden.noslaving).toBe(false); expect(hidden.getAttribute('onchange')).toBe('');
  });
  it.each(['options-extra-key', 'extra-command', 'overflow', 'wrong-target'])('rejects %s at schema and production receiver', async (caseName) => {
    const first = await snapshot(); const proposal: any = reorder(first);
    if (caseName === 'options-extra-key') proposal.options = [{ value: '100', text: '<img>' }];
    if (caseName === 'extra-command') proposal.method = 'open';
    if (caseName === 'overflow') proposal.controllerId = 'nsp_bundle_' + 'x'.repeat(100);
    if (caseName === 'wrong-target') proposal.dropdownName = 'foreign';
    expect(validateBundleDropdownOperation(proposal)).toBe(false); expect((await execute(proposal)).ok).toBe(false); expect(native.deleteAllOptions).not.toHaveBeenCalled();
  });

  it.each(['expired', 'future', 'missing-marker', 'replaced-controller', 'changed-provenance'])('rejects %s before native mutation', async (change) => {
    const first = await snapshot(); const proposal = reorder(first), original = native;
    if (change === 'expired') { proposal.issuedAt = Date.now() - 6000; proposal.expiresAt = Date.now() - 1000; }
    if (change === 'future') { proposal.issuedAt = Date.now() + 1000; proposal.expiresAt = proposal.issuedAt + 5000; }
    if (change === 'missing-marker') document.getElementById(markerId)!.remove();
    if (change === 'replaced-controller') native = { ...native }; // normal clones do not inherit the nonenumerable nonce
    if (change === 'changed-provenance') Object.defineProperty(native, '__raccodeckBundleDropdownInstance', { value: 'foreign', configurable: true });
    expect((await execute(proposal)).ok).toBe(false); expect(original.deleteAllOptions).not.toHaveBeenCalled();
  });

  it.each(['own', 'inherited', 'frozen'])('refuses %s foreign controller metadata', async (kind) => {
    if (kind === 'own') native.__raccodeckBundleDropdownInstance = 'foreign';
    if (kind === 'inherited') Object.setPrototypeOf(native, { __raccodeckBundleDropdownInstance: 'foreign' });
    if (kind === 'frozen') Object.preventExtensions(native);
    expect((await execute(operation())).ok).toBe(false); expect(native.deleteAllOptions).not.toHaveBeenCalled();
  });

  it('releases ownership after disable preserving the untouched native catalogue and current selection', async () => {
    const scope = grant(); actualTransport(); const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
    native.valueArray.push('300'); native.textArray.push('300'); native.hddn.value = '300'; await scope.dispose();
    document.getElementById(markerId)!.setAttribute('data-nsp-bundle-revoked', '1');
    const released = await runBundleDropdownOperation(operation({ phase: 'release', controllerId: first.data.controllerId }));
    expect(released).toMatchObject({ ok: true, data: { phase: 'release', outcome: 'released' } });
    expect(native.hddn.value).toBe('300'); expect(native.valueArray).toEqual(['200', '', '100', '300']);
    expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false); expect(native.deleteAllOptions).not.toHaveBeenCalled();
  });
  it('rejects a disabled preference and denied storage without MAIN dispatch', async () => {
    grant(); actualTransport(); mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': false } });
    expect((await runBundleDropdownOperation(operation())).ok).toBe(false); expect(mocks.execute).not.toHaveBeenCalled();
    mocks.get.mockRejectedValue(new Error('denied')); expect((await runBundleDropdownOperation(operation())).ok).toBe(false); expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('checks lifetime after a real pending storage await', async () => {
    const scope = grant(); actualTransport(); let release!: (value: any) => void;
    mocks.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const task = runBundleDropdownOperation(operation()); await scope.dispose();
    release({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    expect((await task).ok).toBe(false); expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('checks route replacement after a pending storage await before sending', async () => {
    grant(); actualTransport(); let release!: (value: any) => void;
    mocks.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const task = runBundleDropdownOperation(operation()); (window as any).happyDOM.setURL(PAGE + '?changed=1');
    release({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    expect((await task).ok).toBe(false); expect(mocks.send).not.toHaveBeenCalled(); expect(mocks.execute).not.toHaveBeenCalled();
  });

  const pendingPoints = [
    { name: 'client authorization', storageRead: 1 },
    { name: 'background authorization', storageRead: 2 },
    { name: 'MAIN result', nativeResult: true },
    { name: 'background result authorization', storageRead: 3, alreadyDispatched: true },
    { name: 'client result authorization', storageRead: 4, alreadyDispatched: true },
    { name: 'Firefox background identification', browserRead: 1, firefox: true },
    { name: 'Firefox background authorization', storageRead: 3, firefox: true },
    { name: 'Firefox client response authorization', storageRead: 4, firefox: true },
    { name: 'Firefox fallback identification', browserRead: 2, firefox: true },
    { name: 'Firefox fallback authorization', storageRead: 5, firefox: true },
    { name: 'Firefox fallback result authorization', storageRead: 6, firefox: true, alreadyDispatched: true },
  ];
  it.each(pendingPoints.flatMap(point => ['disable', 'off', 'all-off', 'role', 'route', 'root'].map(invalidation => ({ ...point, invalidation }))))(
    'rejects $invalidation during $name without further stale interaction or success', async point => {
      const role = document.createElement('span'); role.setAttribute('data-role-name', 'Administrator'); document.body.append(role);
      const scope = grant(); actualTransport();
      const first = await runBundleDropdownOperation(operation()); expect(first.ok).toBe(true); if (!first.ok) return;
      native.bOpen = false;
      native.open.mockImplementation(() => { native.bOpen = true; });
      const subscriptionsBefore = getObserverBusDiagnostics().activeSubscriptions;
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let held = false, storageRead = 0, browserRead = 0;
      let toggles: Record<string, boolean> = { 'bundle-dropdown-enhancer': true };
      mocks.get.mockImplementation(async () => {
        if (++storageRead === point.storageRead) { held = true; await gate; }
        return { [FEATURE_TOGGLES_STORAGE_KEY]: { ...toggles } };
      });
      mocks.browserInfo.mockImplementation(async () => {
        if (++browserRead === point.browserRead) { held = true; await gate; }
        return { name: point.firefox ? 'Firefox' : 'Chrome' };
      });
      if (point.firefox) { api.userScripts.execute = undefined; (window as any).wrappedJSObject = { Function }; }
      if (point.nativeResult) mocks.execute.mockImplementation(async (injection: any) => {
        const result = await evaluateInjection(injection.js[0].code);
        held = true; await gate;
        return [{ frameId: 0, documentId: 'fixture-doc', result }];
      });
      const pending = runBundleDropdownOperation(operation({ phase: 'open', controllerId: first.data.controllerId }));
      await vi.waitFor(() => expect(held).toBe(true));
      const alreadyDispatched = Boolean(point.alreadyDispatched || point.nativeResult);
      if (alreadyDispatched) expect(native.open).toHaveBeenCalledOnce();
      if (point.invalidation === 'disable') {
        // Production cleanup revokes this real receiver marker synchronously.
        document.getElementById(markerId)!.setAttribute('data-nsp-bundle-revoked', '1');
        await scope.dispose();
      }
      if (point.invalidation === 'off') toggles = { 'bundle-dropdown-enhancer': false };
      if (point.invalidation === 'all-off') toggles = {};
      if (point.invalidation === 'role') role.setAttribute('data-role-name', 'Viewer');
      if (point.invalidation === 'route') (window as any).happyDOM.setURL(PAGE + '?replaced=1');
      if (point.invalidation === 'root') {
        const replacement = document.documentElement.cloneNode(true);
        document.documentElement.remove(); document.appendChild(replacement);
      }
      release();
      expect((await pending).ok).toBe(false);
      expect(native.open).toHaveBeenCalledTimes(alreadyDispatched ? 1 : 0);
      expect(native.deleteAllOptions).not.toHaveBeenCalled(); expect(mocks.scripting).not.toHaveBeenCalled();
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptionsBefore);
    },
  );

  it.each(['success', 'synchronous-send-error', 'scope-abort', 'deadline'])('releases pending-operation resources after %s and does not revoke a foreign generation', async outcome => {
    const subscriptionsBefore = getObserverBusDiagnostics().activeSubscriptions;
    grant(); actualTransport();
    const foreignMarker = document.createElement('span');
    foreignMarker.id = 'nsp_bundle_foreign_marker'; foreignMarker.setAttribute('data-nsp-bundle-lifetime', 'nsp_bundle_foreign_generation'); document.body.append(foreignMarker);
    const op = operation();
    if (outcome === 'success') expect((await runBundleDropdownOperation(op)).ok).toBe(true);
    else if (outcome === 'synchronous-send-error') {
      mocks.send.mockImplementation(() => { throw new Error('transport unavailable'); });
      expect((await runBundleDropdownOperation(op)).ok).toBe(false);
    } else {
      vi.useFakeTimers();
      let release!: (value: unknown) => void;
      mocks.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
      const pending = runBundleDropdownOperation(op);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptionsBefore + 1);
      if (outcome === 'scope-abort') {
        await scopes[scopes.length - 1].dispose();
        expect(document.getElementById(markerId)?.getAttribute('data-nsp-bundle-revoked')).toBe('1');
      } else await vi.advanceTimersByTimeAsync(5_001);
      expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptionsBefore);
      release({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
      expect((await pending).ok).toBe(false); expect(mocks.send).not.toHaveBeenCalled();
    }
    expect(foreignMarker.hasAttribute('data-nsp-bundle-revoked')).toBe(false);
    expect(getObserverBusDiagnostics().activeSubscriptions).toBe(subscriptionsBefore);
  });

  it.each(['account', 'unknown-role', 'invalid'])('refuses %s exclusions before dispatch or Firefox fallback', async (kind) => {
    grant(); actualTransport(); api.userScripts.execute = undefined; mocks.browserInfo.mockResolvedValue({ name: 'Firefox' });
    const policyJson = kind === 'invalid' ? '{' : JSON.stringify({ rules: [{ featureIds: ['bundle-dropdown-enhancer'], accountIds: ['12345'],
      ...(kind === 'unknown-role' ? { roles: ['Administrator'] } : {}) }] });
    mocks.get.mockResolvedValue({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true, 'role-account-feature-exclusions': true },
      [FEATURE_SETTINGS_STORAGE_KEY]: { 'role-account-feature-exclusions': { policyJson } } });
    expect((await runBundleDropdownOperation(operation())).ok).toBe(false); expect(mocks.send).not.toHaveBeenCalled();
    const response = await runPageWriteOperationInBackground(request(operation()), sender);
    expect(response).toMatchObject({ result: { ok: false } }); expect(response?.fallback).toBeUndefined();
    expect(mocks.execute).not.toHaveBeenCalled(); expect(mocks.scripting).not.toHaveBeenCalled();
  });

  it('does not renew an absolute deadline across background storage waits', async () => {
    vi.useFakeTimers(); const requestOperation = operation(); let release!: (value: any) => void;
    mocks.get.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const task = runPageWriteOperationInBackground(request(requestOperation), sender);
    vi.setSystemTime(requestOperation.expiresAt + 1); release({ [FEATURE_TOGGLES_STORAGE_KEY]: { 'bundle-dropdown-enhancer': true } });
    expect(await task).toMatchObject({ result: { ok: false } }); expect(mocks.execute).not.toHaveBeenCalled();
  });

  it.each(['extension', 'host', 'frame', 'document'])('rejects the wrong %s boundary', async (boundary) => {
    actualTransport(); const altered: any = { ...sender };
    if (boundary === 'extension') altered.id = 'foreign';
    if (boundary === 'host') altered.url = 'https://attacker.example/app/common/scripting/scriptlist.nl';
    if (boundary === 'frame') mocks.execute.mockImplementation(async (injection: any) => [{ frameId: 9, documentId: 'fixture-doc', result: await evaluateInjection(injection.js[0].code) }]);
    if (boundary === 'document') mocks.execute.mockImplementation(async (injection: any) => [{ frameId: 0, documentId: 'replacement-doc', result: await evaluateInjection(injection.js[0].code) }]);
    expect(await runPageWriteOperationInBackground(request(operation()), altered)).toMatchObject({ result: { ok: false } });
    if (boundary === 'extension' || boundary === 'host') expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('never uses generic scripting for this family and executes the actual validated Firefox fallback', async () => {
    grant(); actualTransport(); api.userScripts.execute = undefined;
    mocks.browserInfo.mockResolvedValue({ name: 'Firefox' });
    (window as any).wrappedJSObject = { Function };
    const result = await runBundleDropdownOperation(operation()); expect(result.ok).toBe(true);
    expect(mocks.scripting).not.toHaveBeenCalled(); expect(mocks.execute).not.toHaveBeenCalled();
  });

  it('rejects Chrome without userScripts even with generic scripting and a forged wrapped window', async () => {
    grant(); actualTransport(); api.userScripts.execute = undefined; (window as any).wrappedJSObject = { Function };
    const response = await runPageWriteOperationInBackground(request(operation()), sender);
    expect(response).toMatchObject({ result: { ok: false } }); expect(response?.fallback).toBeUndefined();
    expect((await runBundleDropdownOperation(operation())).ok).toBe(false);
    expect(mocks.execute).not.toHaveBeenCalled(); expect(mocks.scripting).not.toHaveBeenCalled();
    const op = operation(); mocks.send.mockImplementation(async (req: any) => ({ source: 'nsp:page-write-operation-response', correlationId: req.correlationId,
      fallback: 'firefox-main', result: { ok: false, error: 'unavailable' } }));
    expect((await runBundleDropdownOperation(op)).ok).toBe(false); expect(Object.hasOwn(native, '__raccodeckBundleDropdownInstance')).toBe(false);
  });

  it('does not renew the deadline across actual browser identification awaits', async () => {
    vi.useFakeTimers(); api.userScripts.execute = undefined; const op = operation(); let release!: (value: any) => void;
    mocks.browserInfo.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
    const task = runPageWriteOperationInBackground(request(op), sender);
    await vi.waitFor(() => expect(mocks.browserInfo).toHaveBeenCalled());
    vi.setSystemTime(op.expiresAt + 1); release({ name: 'Firefox' });
    const response = await task; expect(response).toMatchObject({ result: { ok: false } }); expect(response?.fallback).toBeUndefined();
    expect(mocks.execute).not.toHaveBeenCalled(); expect(mocks.scripting).not.toHaveBeenCalled();
  });

  it.each(['<img src=x onerror="globalThis.payloadExecuted=true">', 'R&D', 'a<b', '&lt;safe&gt;'])('observes literal native text %s without any catalogue reconstruction', async text => {
    native.textArray[0] = text; native.divArray[0].textContent = text; const row = native.divArray[0]; const first = await snapshot();
    expect((await execute(operation({ phase: 'probe', controllerId: first.controllerId }))).ok).toBe(true);
    expect(native.deleteAllOptions).not.toHaveBeenCalled(); expect(native.addOption).not.toHaveBeenCalled(); expect(native.initializeElements).not.toHaveBeenCalled();
    expect(row.textContent).toBe(text); expect(row.querySelector('img')).toBeNull();
  });
  it.each(['replace', 'expire'])('rechecks the target and deadline after the native getter can %s', async (change) => {
    const op = operation(), original = native;
    native.getValue = vi.fn(() => { if (change === 'replace') native = { ...original }; else { vi.useFakeTimers(); vi.setSystemTime(op.expiresAt + 1); } return ''; });
    expect((await execute(op)).ok).toBe(false); expect(Object.hasOwn(original, '__raccodeckBundleDropdownInstance')).toBe(false);
    expect(original.deleteAllOptions).not.toHaveBeenCalled();
  });

  it('rejects a correlated result with a changed catalogue or invalid native state claim', async () => {
    const first = await snapshot(), op = operation({ phase: 'probe', controllerId: first.controllerId }); const result = await execute(op);
    expect(validatePageWriteOperationResult(op, result.data)).toBe(true);
    expect(validatePageWriteOperationResult(op, { ...result.data, beforeHash: '0'.repeat(64) })).toBe(false);
    expect(validatePageWriteOperationResult(op, { ...result.data, rows: [{ token: 'foreign', index: 0 }] })).toBe(false);
    expect(validatePageWriteOperationResult(operation({ phase: 'open', controllerId: first.controllerId }), { ...result.data, phase: 'open', outcome: 'opened', isOpen: false })).toBe(false);
  });
  it('rejects foreign adapter Documents and mismatched result correlation', async () => {
    const foreign = document.implementation.createHTMLDocument('foreign'), scope = new LifecycleScope(); scopes.push(scope);
    expect(registerBundleDropdownRuntime(foreign, PAGE, scope, generation)).toBe(false);
    grant(); mocks.send.mockResolvedValue({ source: 'nsp:page-write-operation-response', correlationId: 'foreign', result: { ok: false, error: 'forged' } });
    expect((await runBundleDropdownOperation(operation())).ok).toBe(false); expect(mocks.execute).not.toHaveBeenCalled();
  });
});
