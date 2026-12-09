// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import WindowBrowserContext from 'happy-dom/lib/window/WindowBrowserContext.js';
import type { BrowserWindow } from 'happy-dom';
import type { FeatureContext } from '../src/core/feature-contract';

const auditMocks = vi.hoisted(() => {
  const begin = vi.fn(async (input: any) => ({
    ...input,
    account: '3050000',
    environment: 'test-drive',
    id: 'intent-test',
    profile: 'production',
    resultPreview: input.result,
    schemaVersion: 2,
    status: 'intent-recorded',
    targetLabel: input.target,
    timestamp: '2026-07-31T12:00:00.000Z',
  }));
  const authorizeDefault = async (intent: any, authorization: any) => ({
    ...intent,
    resultPreview: authorization?.result ?? intent.resultPreview,
    status: 'delegation-authorized',
  });
  const authorize = vi.fn(authorizeDefault);
  const completeDefault = async (intent: any, outcome: any) => ({
    ...intent,
    resultPreview: outcome.result,
    status: outcome.status,
  });
  const complete = vi.fn(completeDefault);
  return { authorize, begin, complete, authorizeDefault, completeDefault };
});
const exposeConsoleModules = vi.hoisted(() => vi.fn(async () => ({ data: true, ok: true })));

vi.mock('../src/core/storage/write-power-mode', async (importOriginal) => ({
  ...await importOriginal<typeof import('../src/core/storage/write-power-mode')>(),
  authorizeHighRiskDelegation: auditMocks.authorize,
  beginHighRiskAction: auditMocks.begin,
  completeHighRiskAction: auditMocks.complete,
}));
vi.mock('../src/core/page-bridge/page-bridge', () => ({ exposeConsoleModules }));
// This file isolates producers from preference IO; keep the actual enabled
// predicate and model the explicit activation required before their hooks run.
vi.mock('../src/core/storage/feature-toggles', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/storage/feature-toggles')>(),
  getFeatureToggles: async () => ({ 'save-and-edit-button': true }),
}));

import saveAndEditButton from '../src/modules/save-and-edit-button/module.entry';
import { saveAndEditButtonManifest } from '../src/modules/save-and-edit-button/module.manifest';
import scriptAutoName from '../src/modules/script-auto-name/lifecycle-entry';
import consoleModuleLoader from '../src/modules/console-module-loader/module.entry';

const scopes: LifecycleScope[] = [];
function saveContext(extra: Partial<FeatureContext> = {}) { const scope = new LifecycleScope(); scopes.push(scope); return { ...extra, scope, url: SCRIPT_URL }; }
const SCRIPT_URL = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1208&e=T';

describe('P1 central high-risk producers', () => {
  beforeEach(() => {
    document.body.innerHTML = ''; document.body.dataset.pageTheme = 'classic';
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SCRIPT_URL);
    auditMocks.begin.mockReset().mockImplementation(async (input: any) => createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: input.result ?? 'Intent recorded.' }));
    auditMocks.authorize.mockReset().mockImplementation(auditMocks.authorizeDefault);
    auditMocks.complete.mockReset().mockImplementation(auditMocks.completeDefault);
    exposeConsoleModules.mockReset();
    exposeConsoleModules.mockResolvedValue({ data: true, ok: true });
  });

  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    await saveAndEditButton.onDisable?.({ url: SCRIPT_URL });
    await scriptAutoName.onDisable?.({ url: SCRIPT_URL });
    vi.restoreAllMocks();
  });

  it('mounts Save & Edit in embedded content with a conservative UI contract', async () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const browserFrame = new WindowBrowserContext(contentDocument.defaultView as unknown as BrowserWindow).getBrowserFrame();
    if (!browserFrame) throw Error('Missing actual HappyDOM frame'); browserFrame.url = SCRIPT_URL;
    contentDocument.body.dataset.pageTheme = 'classic';
    contentDocument.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const uiAdapter = resolveNetSuiteUiAdapter(document);

    await saveAndEditButton.onEnable?.(saveContext({ uiAdapter }));

    expect(contentDocument.querySelector('.pt-save-and-edit-btn')).not.toBeNull();
    expect(document.querySelector('.pt-save-and-edit-btn')).toBeNull();
    expect(saveAndEditButtonManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(saveAndEditButtonManifest.requiredUiCapabilities).toEqual(['content-document']);
  });

  it('persists and revalidates native Save & Edit before delegation', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    const events: string[] = [];
    auditMocks.begin.mockImplementationOnce(async (input: any) => {
      events.push('begin');
      return createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: input.result });
    });
    auditMocks.authorize.mockImplementationOnce(async (intent: any) => {
      events.push('authorize');
      return { ...intent, status: 'delegation-authorized' };
    });
    auditMocks.complete.mockImplementationOnce(async (intent: any, outcome: any) => {
      events.push('complete');
      return { ...intent, status: outcome.status };
    });
    native.addEventListener('click', () => {
      events.push('click');
      nativeClick();
    });

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();

    await vi.waitFor(() => expect(nativeClick).toHaveBeenCalledOnce());
    expect(auditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'delegate-save-and-edit',
      featureId: 'save-and-edit-button',
      operation: 'recordSaveAndEdit',
    }));
    expect(auditMocks.begin.mock.calls[0][0].safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: { marker: 'native-save-and-edit' },
    });
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(events).toEqual(['begin', 'authorize', 'click', 'complete']);
  });

  it('does not delegate native Save & Edit when intent persistence fails', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    auditMocks.begin.mockRejectedValueOnce(new Error('storage unavailable'));

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());

    expect(nativeClick).not.toHaveBeenCalled();
    expect(auditMocks.authorize).not.toHaveBeenCalled();
    expect(auditMocks.complete).not.toHaveBeenCalled();
  });

  it('does not delegate native Save & Edit when authorization persistence fails', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    auditMocks.authorize.mockRejectedValueOnce(new Error('storage unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('blocks native Save & Edit when the same control changes during intent storage', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const form = document.querySelector<HTMLFormElement>('form')!;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    let resolveIntent!: (value: any) => void;
    auditMocks.begin.mockImplementationOnce(() => new Promise((resolve) => {
      resolveIntent = resolve;
    }));

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());
    const input = auditMocks.begin.mock.calls[0][0];
    form.action = '/app/common/scripting/other.nl';
    resolveIntent(createHighRiskAuditEntryV2({ ...input, status: 'intent-recorded', result: input.result }));

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: input.id }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeClick).not.toHaveBeenCalled();
    expect(auditMocks.authorize).not.toHaveBeenCalled();
  });

  it('blocks native Save & Edit when the target changes during authorization', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const form = document.querySelector<HTMLFormElement>('form')!;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    let resolveAuthorization!: (value: any) => void;
    auditMocks.authorize.mockImplementationOnce(() => new Promise((resolve) => {
      resolveAuthorization = resolve;
    }));

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();
    await vi.waitFor(() => expect(auditMocks.authorize).toHaveBeenCalledOnce());
    const intent = auditMocks.authorize.mock.calls[0][0];
    form.action = '/app/common/scripting/other.nl';
    expect(nativeClick).not.toHaveBeenCalled();
    resolveAuthorization({ ...intent, status: 'delegation-authorized' });

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(nativeClick).not.toHaveBeenCalled();
  });

  it('records one error terminal when the authorized native Save & Edit click throws', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    vi.spyOn(native, 'click').mockImplementation(() => {
      throw new Error('native click failed');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'error' }),
    ));
    expect(auditMocks.complete).toHaveBeenCalledTimes(1);
  });

  it('keeps the native Save & Edit effect when terminal audit persistence fails', async () => {
    window.history.replaceState({}, '', `${window.location.origin}/app/common/scripting/script.nl?e=T`);
    document.body.innerHTML = `
      <div class="uir-page-title-buttons"></div>
      <form action="/app/common/scripting/script.nl"><input id="btn_multibutton_submitter" type="button"></form>`;
    const native = document.querySelector<HTMLInputElement>('#btn_multibutton_submitter')!;
    const nativeClick = vi.fn();
    native.addEventListener('click', nativeClick);
    auditMocks.complete.mockRejectedValueOnce(new Error('storage unavailable'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await saveAndEditButton.onEnable?.(saveContext());
    document.querySelector<HTMLInputElement>('.pt-save-and-edit-btn')!.click();

    await vi.waitFor(() => expect(nativeClick).toHaveBeenCalledOnce());
    expect(auditMocks.complete).toHaveBeenCalledTimes(1);
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
  });

  it('audits Script Auto-Name with before/after hashes but no field values', async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    document.body.innerHTML = `
      <table><tr><td><input id="name" value="Old Name"></td></tr></table>
      <input id="scriptid" value="customscript_old">
      <input id="scriptfile_display" value="UE_my_script.js">`;

    await scriptAutoName.onPageLoad?.({ scope, url: SCRIPT_URL });
    document.querySelector<HTMLButtonElement>('#nsp-script-auto-name-button')!.click();

    await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>('#name')!.value).toBe('User Event - My Script'));
    expect(document.querySelector<HTMLInputElement>('#scriptid')!.value).toBe('customscript_user_event_my_script');
    expect(auditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'apply-generated-script-names',
      featureId: 'script-auto-name',
      operation: 'recordTemplateApply',
    }));
    const audit = auditMocks.begin.mock.calls[0][0];
    expect(audit.safeguards.backup).toMatchObject({ state: 'not-created' });
    expect(audit.safeguards.payload).toMatchObject({ marker: 'script-fields:name-scriptid' });
    expect(audit.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(audit)).not.toContain('Old Name');
    expect(JSON.stringify(audit)).not.toContain('User Event - My Script');
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ status: 'success' }),
    );
    await scope.dispose();
  });

  it('does not change Script Auto-Name fields when durable intent storage fails', async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    document.body.innerHTML = `
      <table><tr><td><input id="name" value="Old Name"></td></tr></table>
      <input id="scriptid" value="customscript_old">
      <input id="scriptfile_display" value="UE_my_script.js">`;
    auditMocks.begin.mockRejectedValueOnce(new Error('storage unavailable'));

    await scriptAutoName.onPageLoad?.({ scope, url: SCRIPT_URL });
    document.querySelector<HTMLButtonElement>('#nsp-script-auto-name-button')!.click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());

    expect(document.querySelector<HTMLInputElement>('#name')!.value).toBe('Old Name');
    expect(document.querySelector<HTMLInputElement>('#scriptid')!.value).toBe('customscript_old');
    expect(auditMocks.complete).not.toHaveBeenCalled();
    await scope.dispose();
  });

  it('blocks Script Auto-Name when the selected file changes during intent storage', async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    document.body.innerHTML = `
      <table><tr><td><input id="name" value="Old Name"></td></tr></table>
      <input id="scriptid" value="customscript_old">
      <input id="scriptfile_display" value="UE_my_script.js">`;
    let resolveIntent!: (value: any) => void;
    auditMocks.begin.mockImplementationOnce(() => new Promise((resolve) => {
      resolveIntent = resolve;
    }));

    await scriptAutoName.onPageLoad?.({ scope, url: SCRIPT_URL });
    document.querySelector<HTMLButtonElement>('#nsp-script-auto-name-button')!.click();
    await vi.waitFor(() => expect(auditMocks.begin).toHaveBeenCalledOnce());
    const input = auditMocks.begin.mock.calls[0][0];
    document.querySelector<HTMLInputElement>('#scriptfile_display')!.value = 'CS_other.js';
    resolveIntent({
      ...input,
      id: 'auto-name-stale-file',
      resultPreview: input.result,
      status: 'intent-recorded',
      targetLabel: input.target,
      timestamp: '2026-07-31T12:00:00.000Z',
    });

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'auto-name-stale-file' }),
      expect.objectContaining({ status: 'blocked' }),
    ));
    expect(document.querySelector<HTMLInputElement>('#name')!.value).toBe('Old Name');
    expect(document.querySelector<HTMLInputElement>('#scriptid')!.value).toBe('customscript_old');
    await scope.dispose();
  });

  it('stops Script Auto-Name if native field events change the file context', async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    document.body.innerHTML = `
      <table><tr><td><input id="name" value="Old Name"></td></tr></table>
      <input id="scriptid" value="customscript_old">
      <input id="scriptfile_display" value="UE_my_script.js">`;
    const name = document.querySelector<HTMLInputElement>('#name')!;
    const scriptId = document.querySelector<HTMLInputElement>('#scriptid')!;
    name.addEventListener('input', () => {
      document.querySelector<HTMLInputElement>('#scriptfile_display')!.value = 'CS_other.js';
    }, { once: true });

    await scriptAutoName.onPageLoad?.({ scope, url: SCRIPT_URL });
    document.querySelector<HTMLButtonElement>('#nsp-script-auto-name-button')!.click();

    await vi.waitFor(() => expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ status: 'error' }),
    ));
    expect(name.value).toBe('User Event - My Script');
    expect(scriptId.value).toBe('customscript_old');
    await scope.dispose();
  });

  it('audits the observable Console module exposure result', async () => {
    await consoleModuleLoader.onAction?.({ url: SCRIPT_URL });

    expect(exposeConsoleModules).toHaveBeenCalledOnce();
    expect(auditMocks.begin).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'expose-console-modules',
      featureId: 'console-module-loader',
      operation: 'consoleModulesExpose',
      riskLevel: 'debug',
      target: 'window.console.N',
      targetUrl: SCRIPT_URL,
    }));
    expect(auditMocks.begin.mock.calls[0][0].safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-applicable' },
      dryRun: 'not-applicable',
      payload: { marker: 'console-modules:currentrecord-record' },
    });
    expect(auditMocks.begin.mock.invocationCallOrder[0]).toBeLessThan(
      exposeConsoleModules.mock.invocationCallOrder[0],
    );
    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({ result: 'Console modules exposed.', status: 'success' }),
    );
  });

  it('does not persist a raw Console bridge error in the V2 result', async () => {
    exposeConsoleModules.mockResolvedValueOnce({
      error: 'PRIVATE CUSTOMER VALUE: bridge exploded',
      ok: false,
    } as any);

    await consoleModuleLoader.onAction?.({ url: SCRIPT_URL });

    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({
        result: 'Console module exposure failed.',
        status: 'error',
      }),
    );
    expect(JSON.stringify(auditMocks.complete.mock.calls)).not.toContain('PRIVATE CUSTOMER VALUE');
  });

  it('does not treat an ok bridge envelope with data false as Console success', async () => {
    exposeConsoleModules.mockResolvedValueOnce({ data: false, ok: true });

    await consoleModuleLoader.onAction?.({ url: SCRIPT_URL });

    expect(auditMocks.complete).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'intent-recorded' }),
      expect.objectContaining({
        result: 'Console module exposure failed.',
        status: 'error',
      }),
    );
  });

  it('does not expose Console modules when durable intent storage fails', async () => {
    auditMocks.begin.mockRejectedValueOnce(new Error('storage unavailable'));

    await consoleModuleLoader.onAction?.({ url: SCRIPT_URL });

    expect(exposeConsoleModules).not.toHaveBeenCalled();
    expect(auditMocks.complete).not.toHaveBeenCalled();
  });
});
