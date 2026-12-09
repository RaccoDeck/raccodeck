// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as FixtureWindow } from 'happy-dom';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { executeRecordBackendResave, executeRecordEditAndSave, EDIT_AND_SAVE_STORAGE_KEY } from '../src/core/netsuite/record-edit-and-save';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { AuditStorageMutationExecutor, runAuditStorageMutationInBackground } from '../src/core/storage/audit-storage-background';
import { isAuditStorageMutationRequest } from '../src/core/messaging/audit-storage-mutations';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { isPageReadOperationRequest } from '../src/core/messaging/page-read-operations';
import { runRecordEditSaveContinuationInBackground } from '../src/core/write/record-edit-save-continuation-background';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { isPageWriteOperationRequest } from '../src/core/messaging/page-write-operations';
import { isHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import type { FeatureContext } from '../src/core/feature-contract';
import { registerRecordEditSaveRuntime, registerRecordEditSaveDocument } from '../src/core/write/record-edit-save-lifetime';
import { loadPageWriteReceivers, representPageWriteInjection } from './helpers/page-write-receiver-modes';
import writeEntry from '../src/modules/save-and-edit-button/module.entry';
const receivers = await loadPageWriteReceivers();
const api = vi.hoisted(() => ({ send: vi.fn(), get: vi.fn(), set: vi.fn(), execute: vi.fn(), change: vi.fn(), navigation: vi.fn(), firefox: false }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'fixture-extension', sendMessage: api.send, getBrowserInfo: async () => ({ name: api.firefox ? 'Firefox' : 'Chrome' }) },
  storage: { local: { get: api.get, set: api.set }, onChanged: { addListener: api.change, removeListener: vi.fn() } },
  tabs: { onUpdated: { addListener: api.navigation } },
  get userScripts() { return api.firefox ? undefined : { execute: api.execute }; }, i18n: { getMessage: () => '', getUILanguage: () => 'en-US' } } }));
const url = 'https://1234.app.netsuite.com/app/accounting/transactions/salesord.nl?id=777&e=T';
let state: Record<string, unknown>, scope: LifecycleScope, context: FeatureContext, unregisterRuntime: () => void;
let atMessage: ((request: any) => void | Promise<void>) | undefined;
function audits(): HighRiskAuditEntryV2[] { return (state.highRiskAuditLog as unknown[]).filter(isHighRiskAuditEntryV2); }
function control() { return document.querySelector<HTMLButtonElement>('#submitter')!; }
describe.each(['original', 'compact', 'firefox'] as const)('actual audited native Edit/Save action boundary [%s]', mode => {
  beforeEach(() => {
    (window as any).happyDOM.setURL(url); document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
    sessionStorage.clear(); scope = new LifecycleScope(); atMessage = undefined;
    api.firefox = mode === 'firefox';
    if (api.firefox) (window as any).wrappedJSObject = { Function };
    state = { featureToggles: { 'save-and-edit-button': true }, highRiskAuditLog: [] };
    api.get.mockReset().mockImplementation(async () => structuredClone(state));
    api.set.mockReset().mockImplementation(async update => { Object.assign(state, structuredClone(update)); });
    const executor = new AuditStorageMutationExecutor({ get: api.get, set: api.set });
    api.send.mockReset().mockImplementation(async request => {
      await atMessage?.(request);
      const sender = { id: 'fixture-extension', frameId: 0, documentId: 'fixture-document', tab: { id: 7 }, url: window.location.href };
      if (isAuditStorageMutationRequest(request)) return runAuditStorageMutationInBackground(request, sender, executor);
      if (isPageReadOperationRequest(request)) return runPageReadOperationInBackground(request, sender);
      if (isPageWriteOperationRequest(request)) return runPageWriteOperationInBackground(request, sender);
      return runRecordEditSaveContinuationInBackground(request, sender);
    });
    api.execute.mockReset().mockImplementation(async injection => {
      const code = mode === 'compact' && injection.js[0].code.includes('__NSP_DIRECT_PAGE_WRITE__')
        ? representPageWriteInjection(injection.js[0].code, receivers, mode) : injection.js[0].code;
      return [{ frameId: 0, documentId: 'fixture-document',
        result: await new Function('window', 'document', 'location', `return ${code}`)(window, document, window.location) }];
    });
    (window as any).require = (_names: string[], done: Function) => done({ accountId: '1234', getCurrentUser: () => ({ role: 3 }) }, { get: () => ({ type: 'salesorder', id: 777 }) });
    context = { url, scope, manifest: { id: 'save-and-edit-button' } as any, uiAdapter: resolveNetSuiteUiAdapter(document) };
    unregisterRuntime = registerRecordEditSaveRuntime(context);
  });
  afterEach(async () => { await scope.dispose(); delete (window as any).require; delete (window as any).wrappedJSObject; vi.useRealTimers(); vi.restoreAllMocks(); });
  function installBackend() {
    const viewUrl = url.replace('&e=T', '');
    (window as any).happyDOM.setURL(viewUrl);
    document.body.innerHTML = '<button type="button" id="edit">Edit</button>';
    context = { ...context, url: viewUrl, uiAdapter: resolveNetSuiteUiAdapter(document) };
    const save = vi.fn(async () => 777), load = vi.fn(async () => ({ id: 777, type: 'salesorder', save: { promise: save } }));
    (window as any).require = (names: string[], done: Function) => done(...names.map(name => ({
      'N/runtime': { accountId: '1234', getCurrentUser: () => ({ role: 3 }) },
      'N/currentRecord': { get: () => ({ type: 'salesorder', id: 777 }) },
      'N/record': { load: { promise: load } },
    }[name])));
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined);
    const edit = vi.spyOn(document.querySelector<HTMLButtonElement>('#edit')!, 'click');
    return { save, load, reload, edit };
  }
  it('resaves through the API and refreshes only after matching acknowledgement and audit', async () => {
    const { save, load, reload, edit } = installBackend();
    reload.mockImplementation(() => { expect(audits().map(a => a.status)).toEqual(['success']); });
    const result = await executeRecordBackendResave(context);
    expect(result).toMatchObject({ ok: true, phase: 'saved' });
    expect(load).toHaveBeenCalledExactlyOnceWith({ type: 'salesorder', id: '777', isDynamic: false });
    expect(save).toHaveBeenCalledExactlyOnceWith({ enableSourcing: false, ignoreMandatoryFields: false });
    expect(edit).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
  });
  it('refuses backend resave from an edit page', async () => {
    const { load, reload } = installBackend();
    (window as any).happyDOM.setURL(url);
    document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
    context = { ...context, url, uiAdapter: resolveNetSuiteUiAdapter(document) };
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(load).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });
  it('never refreshes or retries when the save response has another record ID', async () => {
    const { save, reload } = installBackend(); save.mockResolvedValue(888);
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).toHaveBeenCalledOnce(); expect(reload).not.toHaveBeenCalled();
  });
  it('does not save after navigation while the API record is loading', async () => {
    const { load, save, reload } = installBackend();
    load.mockImplementation(async () => {
      (window as any).happyDOM.setURL(url.replace('777', '888'));
      return { id: 777, type: 'salesorder', save: { promise: save } };
    });
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });

  it('does not retry or refresh after an unacknowledged API save', async () => {
    const { save, reload, edit } = installBackend();
    save.mockRejectedValue(new Error('Save transport response lost'));
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).toHaveBeenCalledOnce(); expect(edit).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
    expect(audits().map(a => a.status)).toEqual(['delegated-unobservable']);
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
  });
  it('rejects a concurrent backend command while loading the record', async () => {
    const { load, save, reload } = installBackend();
    let release: (value: any) => void = () => undefined;
    load.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const first = executeRecordBackendResave(context);
    await vi.waitFor(() => expect(load).toHaveBeenCalledOnce());
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    release({ id: 777, type: 'salesorder', save: { promise: save } });
    expect((await first).ok).toBe(true);
    expect(save).toHaveBeenCalledOnce(); expect(reload).toHaveBeenCalledOnce();
  });
  it('does not save after write-owner disposal during API load', async () => {
    const { load, save, reload } = installBackend();
    load.mockImplementation(async () => {
      await scope.dispose();
      return { id: 777, type: 'salesorder', save: { promise: save } };
    });
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });
  it('records an acknowledged save without refreshing a different page', async () => {
    const { save, reload } = installBackend();
    save.mockImplementation(async () => { (window as any).happyDOM.setURL(url.replace('777', '888')); return 777; });
    expect((await executeRecordBackendResave(context)).ok).toBe(true);
    expect(save).toHaveBeenCalledOnce(); expect(reload).not.toHaveBeenCalled();
    expect(audits().map(a => a.status)).toEqual(['success']);
  });

  it('blocks launcher reentry while the API save is pending', async () => {
    const { save, reload } = installBackend();
    const releases: Array<(id: number) => void> = [];
    save.mockImplementation(() => new Promise(resolve => { releases.push(resolve); }));
    const commandContext = { ...context, panelInput: { nativeRecordAction: 'edit-and-save' } };
    const first = Promise.resolve(writeEntry.onAction?.(commandContext));
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    const second = Promise.resolve(writeEntry.onAction?.(commandContext)).catch(error => error);
    try {
      await new Promise(resolve => setTimeout(resolve, 60));
      expect(save).toHaveBeenCalledOnce();
    } finally { releases.forEach(release => release(777)); }
    const results = await Promise.all([first, second]);
    expect(results[1]).toBeInstanceOf(Error);
    expect(reload).toHaveBeenCalledOnce();
  });
  it.each(['disable', 'policy'])('does not save after background %s revocation during API load', async kind => {
    const { load, save, reload } = installBackend();
    load.mockImplementation(async () => {
      const changes = kind === 'disable' ? { featureToggles: { newValue: {} } } : {
        featureSettings: { oldValue: { 'role-account-feature-exclusions': {} }, newValue: { 'role-account-feature-exclusions': { changed: true } } },
      };
      for (const [listener] of api.change.mock.calls) listener(changes, 'local');
      return { id: 777, type: 'salesorder', save: { promise: save } };
    });
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
    expect(Object.getOwnPropertyNames(window).filter(key => key.startsWith('__nspRecordResave_'))).toEqual([]);
  });

  it('cannot replay a consumed API execute request', async () => {
    const { save } = installBackend();
    expect((await executeRecordBackendResave(context)).ok).toBe(true);
    const request = api.send.mock.calls.map(([request]) => request).find(request =>
      isPageWriteOperationRequest(request) && request.operation.kind === 'recordEditSaveNative' && request.operation.mode === 'api' && request.operation.phase === 'execute');
    expect(request).toBeDefined();
    const replay = await runPageWriteOperationInBackground(request, { id: 'fixture-extension', frameId: 0, documentId: 'fixture-document', tab: { id: 7 }, url: window.location.href });
    expect(replay?.result.ok).toBe(false); expect(save).toHaveBeenCalledOnce();
  });

  it.each(['body', 'handler'])('does not save when the prepared owner %s changes at execute dispatch', async kind => {
    const { save, reload } = installBackend();
    atMessage = request => {
      if (!isPageWriteOperationRequest(request) || request.operation.kind !== 'recordEditSaveNative' || request.operation.mode !== 'api' || request.operation.phase !== 'execute') return;
      const edit = document.querySelector<HTMLButtonElement>('#edit')!;
      if (kind === 'body') {
        const replacement = document.createElement('body'); replacement.append(edit); document.body.replaceWith(replacement);
      } else edit.onclick = () => undefined;
    };
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });

  it('records a blocked Save when API load fails before execute', async () => {
    const { load, save, reload } = installBackend(); load.mockRejectedValue(new Error('Read permission denied'));
    expect((await executeRecordBackendResave(context)).ok).toBe(false);
    expect(save).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
    expect(audits().map(a => a.status)).toEqual(['blocked']);
  });
  it('bounds release-only waiting after an acknowledged API save', async () => {
    vi.useFakeTimers(); const { save, reload } = installBackend();
    const send = api.send.getMockImplementation()!;
    api.send.mockImplementation(request => request.operation?.kind === 'recordEditSaveNative' && request.operation.phase === 'release'
      ? new Promise(() => undefined) : send(request));
    const pending = executeRecordBackendResave(context);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(1600);
    expect((await pending).ok).toBe(true); expect(reload).toHaveBeenCalledOnce();
  });
  it('reports an acknowledged save accurately when success audit persistence fails', async () => {
    const { save, reload } = installBackend();
    api.set.mockImplementation(async update => {
      if (Array.isArray(update.highRiskAuditLog) && update.highRiskAuditLog.some((entry: any) => entry.status === 'success')) throw new Error('Audit storage unavailable');
      Object.assign(state, structuredClone(update));
    });
    const result = await executeRecordBackendResave(context);
    expect(result.ok).toBe(false); expect(result.message).toContain('Record saved, but audit completion');
    expect(save).toHaveBeenCalledOnce(); expect(reload).not.toHaveBeenCalled();
  });

  it('refuses a caller without the live write owner, even with a native Save button', async () => {
    const click = vi.spyOn(control(), 'click');
    expect((await executeRecordEditAndSave({ url }, document)).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
  it('bounds a Document registration whose background channel never returns', async () => {
    vi.useFakeTimers(); api.send.mockImplementation(() => new Promise(() => undefined));
    let observed: boolean | undefined;
    const pending = registerRecordEditSaveDocument(document).then(value => { observed = value; });
    await vi.advanceTimersByTimeAsync(3001); expect(observed).toBe(false); await pending;
  });
  it('does not treat a matching manifest and an unregistered scope as live authority', async () => {
    const otherScope = new LifecycleScope(), click = vi.spyOn(control(), 'click');
    expect((await executeRecordEditAndSave({ ...context, scope: otherScope })).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
    await otherScope.dispose();
  });
  it.each(['edit-mode', 'view-mode'])('releases a retired operation without blocking or clearing its replacement in %s', async mode => {
    if (mode === 'view-mode') {
      (window as any).happyDOM.setURL(url.replace('&e=T', ''));
      document.body.innerHTML = '<button type="button" id="edit">Edit</button>';
      context = { ...context, url: window.location.href, uiAdapter: resolveNetSuiteUiAdapter(document) };
    }
    let reached = false, release: () => void = () => undefined;
    atMessage = request => { if (request.operation !== 'verify' || reached) return;
      reached = true; return new Promise<void>(resolve => { release = resolve; }); };
    const retired = executeRecordEditAndSave(context);
    await vi.waitFor(() => expect(reached).toBe(true));
    await scope.dispose();
    scope = new LifecycleScope(); context = { ...context, scope };
    unregisterRuntime = registerRecordEditSaveRuntime(context);
    let replacement: Awaited<ReturnType<typeof executeRecordEditAndSave>>;
    try { replacement = await executeRecordEditAndSave(context); }
    finally { release(); }
    expect((await retired).ok).toBe(false);
    expect(replacement!.ok).toBe(true);
    if (mode === 'view-mode') expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).not.toBeNull();
  });
  it('bounds a continuation authority request that never answers', async () => {
    vi.useFakeTimers(); let reached = false, release: () => void = () => undefined;
    atMessage = request => { if (request.operation !== 'verify') return;
      reached = true; return new Promise<void>(resolve => { release = resolve; }); };
    const pending = executeRecordEditAndSave(context);
    await vi.waitFor(() => expect(reached).toBe(true));
    await vi.advanceTimersByTimeAsync(3001);
    expect((await pending).ok).toBe(false);
    release();
    expect(document.querySelector('[data-nsp-record-action-lease]')).toBeNull();
  });
  it('persists intent and authorization before dispatch, and records only an unobservable delegation', async () => {
    let atClick: string[] = [];
    control().addEventListener('click', () => { atClick = audits().map(a => a.status); });
    const result = await executeRecordEditAndSave(context, document);
    expect(result.ok).toBe(true);
    expect(result.phase).toBe('save-delegated');
    expect(atClick).toEqual(['delegation-authorized']);
    expect(audits().map(a => a.status)).toEqual(['delegated-unobservable']);
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
  });
  it.each(['disable', 'navigation', 'replacement'])('does not dispatch after %s during authority verification', async kind => {
    const click = vi.spyOn(control(), 'click');
    atMessage = request => { if (request.operation !== 'verify') return;
      if (kind === 'disable') { for (const [listener] of api.change.mock.calls) listener({ featureToggles: { newValue: {} } }, 'local'); void scope.dispose(); }
      if (kind === 'navigation') (window as any).happyDOM.setURL(url.replace('777', '888'));
      if (kind === 'replacement') control().replaceWith(control().cloneNode(true));
    };
    expect((await executeRecordEditAndSave(context, document)).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
  it('does not dispatch when the real durable audit write fails', async () => {
    const click = vi.spyOn(control(), 'click'); api.set.mockRejectedValue(new Error('fixture quota failure'));
    expect((await executeRecordEditAndSave(context, document)).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
  it('continues only the acknowledged Edit into exactly one audited Save on the same actual record', async () => {
    const viewUrl = url.replace('&e=T', '');
    (window as any).happyDOM.setURL(viewUrl);
    document.body.innerHTML = '<div class="uir-page-title-buttons"><button type="button" id="edit">Edit</button></div>';
    context = { ...context, url: viewUrl, uiAdapter: resolveNetSuiteUiAdapter(document) };
    let saves = 0;
    document.querySelector('#edit')!.addEventListener('click', () => {
      (window as any).happyDOM.setURL(url);
      for (const [listener] of api.navigation.mock.calls) listener(7, { url });
      document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
      control().addEventListener('click', () => { saves++; });
    });
    expect((await executeRecordEditAndSave(context)).phase).toBe('navigating-to-edit');
    await vi.waitFor(() => expect(saves).toBe(1));
    await vi.waitFor(() => expect(audits().map(a => a.status)).toEqual(['delegated-unobservable']));
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    expect(document.querySelector('[data-nsp-record-action-lease]')).toBeNull();
  });
  it.each(['hash', 'record-id'])('does not resume a stale child record after a different host %s route', async change => {
    const viewUrl = url.replace('&e=T', '');
    (window as any).happyDOM.setURL(viewUrl);
    document.body.innerHTML = '<button type="button" id="edit">Edit</button>';
    context = { ...context, url: viewUrl, uiAdapter: resolveNetSuiteUiAdapter(document) };
    const save = vi.fn();
    document.querySelector('#edit')!.addEventListener('click', () => {
      (window as any).happyDOM.setURL(change === 'hash' ? url + '#/record/888' : url.replace('777', '888'));
      document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
      control().addEventListener('click', save);
    });
    await executeRecordEditAndSave(context);
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(save).not.toHaveBeenCalled();
  });
  it.each(['page-hook', 'background-navigation', 'scope-retirement', 'return-to-view'])('retires an abandoned A → B → A continuation through %s', async observation => {
    const viewUrl = url.replace('&e=T', '');
    (window as any).happyDOM.setURL(viewUrl);
    document.body.innerHTML = '<button type="button" id="edit">Edit</button>';
    context = { ...context, url: viewUrl, uiAdapter: resolveNetSuiteUiAdapter(document) };
    document.querySelector('button')!.addEventListener('click', () => {
      (window as any).happyDOM.setURL(url); document.body.innerHTML = '<p>Loading edit form A…</p>';
    });
    expect((await executeRecordEditAndSave(context)).phase).toBe('navigating-to-edit');
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).not.toBeNull();
    const otherUrl = observation === 'return-to-view' ? viewUrl : viewUrl.replace('777', '888');
    (window as any).happyDOM.setURL(otherUrl); document.body.innerHTML = '<p>View B: no Save control</p>';
    if (observation === 'page-hook' || observation === 'return-to-view') {
      await writeEntry.onPageLoad?.({ ...context, url: otherUrl, uiAdapter: resolveNetSuiteUiAdapter(document) });
      await new Promise(resolve => setTimeout(resolve, 250));
    } else if (observation === 'scope-retirement') {
      await scope.dispose(); scope = new LifecycleScope(); context = { ...context, scope };
    } else {
      for (const [listener] of api.navigation.mock.calls) listener(7, { url: otherUrl });
    }
    (window as any).happyDOM.setURL(url); document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
    const save = vi.spyOn(control(), 'click');
    await writeEntry.onPageLoad?.({ ...context, url, uiAdapter: resolveNetSuiteUiAdapter(document) });
    await new Promise(resolve => setTimeout(resolve, 350));
    expect(save).not.toHaveBeenCalled();
    expect(sessionStorage.getItem(EDIT_AND_SAVE_STORAGE_KEY)).toBeNull();
    await writeEntry.onDisable?.({ ...context, url });
  });
  it.each(['role', 'type', 'id', 'abort', 'owner-disable', 'button-replacement'])('checks %s again inside MAIN after the runtime await', async kind => {
    const click = vi.spyOn(control(), 'click'); let reads = 0;
    (window as any).require = (_names: string[], done: Function) => {
      reads++;
      if (reads === 2 && kind === 'abort') void scope.dispose();
      if (reads === 2 && kind === 'owner-disable') unregisterRuntime();
      if (reads === 2 && kind === 'button-replacement') control().replaceWith(control().cloneNode(true));
      done({ accountId: '1234', getCurrentUser: () => ({ role: reads === 2 && kind === 'role' ? 9 : 3 }) },
        { get: () => ({ type: reads === 2 && kind === 'type' ? 'customer' : 'salesorder', id: reads === 2 && kind === 'id' ? 888 : 777 }) });
    };
    expect((await executeRecordEditAndSave(context)).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector('[data-nsp-record-action-lease]')).toBeNull();
  });
  it.each([false, true])('uses the bound Classic document inside Next and rejects replacement=%s', async replace => {
    const child = new FixtureWindow({ url });
    try {
      (window as any).happyDOM.setURL(url.replace('/app/', '/next/app/'));
      document.body.innerHTML = '<main data-page-theme="next"><iframe id="classicIframe"></iframe></main>';
      const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
      // Explicit browser transport fixture: a real separate document/realm,
      // no network navigation and no fabricated application receiver.
      child.document.body.className = 'uir-classic';
      child.document.body.innerHTML = '<button type="button" id="submitter">Save</button>';
      Object.defineProperties(frame, { contentDocument: { configurable: true, value: child.document },
        contentWindow: { configurable: true, value: child }, src: { configurable: true, value: url } });
      const getAttribute = frame.getAttribute.bind(frame);
      vi.spyOn(frame, 'getAttribute').mockImplementation(name => name === 'src' ? url : getAttribute(name));
      let reads = 0;
      (child as any).require = (_names: string[], done: Function) => {
        if (++reads === 2 && replace) frame.replaceWith(frame.cloneNode());
        done({ accountId: '1234', getCurrentUser: () => ({ role: 3 }) }, { get: () => ({ type: 'salesorder', id: 777 }) });
      };
      const click = vi.spyOn(child.document.querySelector('button')!, 'click');
      context = { ...context, url: window.location.href, uiAdapter: resolveNetSuiteUiAdapter(document) };
      expect((await executeRecordEditAndSave(context)).ok).toBe(!replace);
      expect(click).toHaveBeenCalledTimes(replace ? 0 : 1);
      expect(child.document.querySelector('[data-nsp-record-action-lease]')).toBeNull();
    } finally { await child.happyDOM.close(); }
  });
  it('fails closed for a relevant role policy whose display name is unverifiable', async () => {
    state.featureToggles = { 'save-and-edit-button': true, 'role-account-feature-exclusions': true };
    state.featureSettings = { 'role-account-feature-exclusions': { policyJson: JSON.stringify({ rules: [{
      featureIds: ['save-and-edit-button'], roles: ['Administrator'] }] }) } };
    const click = vi.spyOn(control(), 'click');
    expect((await executeRecordEditAndSave(context)).ok).toBe(false);
    expect(click).not.toHaveBeenCalled();
  });
  it('retains an unknown audit outcome when a native click throws', async () => {
    vi.spyOn(control(), 'click').mockImplementation(() => { throw new Error('Native fixture exception'); });
    expect((await executeRecordEditAndSave(context)).ok).toBe(false);
    expect(audits().map(a => a.status)).toEqual(['delegated-unobservable']);
  });
  it('cleans only its own temporary lease and preserves another module', async () => {
    const other = document.createElement('aside');
    other.setAttribute('data-nsp-injected', 'other-module'); other.setAttribute('data-nsp-record-action-lease', 'other-lease');
    document.body.append(other);
    expect((await executeRecordEditAndSave(context)).ok).toBe(true);
    unregisterRuntime();
    expect(other.isConnected).toBe(true);
    expect(other.getAttribute('data-nsp-record-action-lease')).toBe('other-lease');
    expect(control().hasAttribute('data-nsp-record-action-lease')).toBe(false);
  });
});
