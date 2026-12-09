// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Window as FixtureWindow } from 'happy-dom';

const storage = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('wxt/browser', () => ({ browser: { storage: { local: storage } } }));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import type { AuditStorageMutation } from '../src/core/messaging/audit-storage-mutations';
import type { HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { registerSavedSearchNativeRuntime } from '../src/core/write/saved-search-native-authorization';
import { buildFeatureExclusionContext } from '../src/core/storage/feature-exclusions';
import {
  canDelegateSavedSearchNativeAction,
  runSavedSearchNativeAction,
} from '../src/modules/saved-search-native-actions/native-action-executor';
import {
  captureNativeSavedSearchControl,
  captureNativeSavedSearchFormEvidence,
  isNativeSavedSearchControlSnapshotCurrent,
} from '../src/modules/saved-search-native-actions/native-control-snapshot';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=42&e=T&private_fixture=query-value';
const WRITER = 'saved-search-native-actions';
const scopes: LifecycleScope[] = [];
type Request = Parameters<typeof runSavedSearchNativeAction>[0];
let persisted: Record<string, unknown>;
let uninstallAudit: (() => void) | undefined;
let mutations: AuditStorageMutation[];
let storageSteps: Array<'read' | 'write'>;
let afterStorage: ((step: number, kind: 'read' | 'write') => void | Promise<void>) | undefined;
let interceptAudit: ((mutation: AuditStorageMutation, execute: () => Promise<void>) => Promise<void>) | undefined;
let fixtureWindow: FixtureWindow;

function scope(): LifecycleScope {
  const value = new LifecycleScope(); scopes.push(value); return value;
}
function grant(): LifecycleScope {
  const value = scope(); registerSavedSearchNativeRuntime(document, PAGE_URL, value); return value;
}
function entries(): HighRiskAuditEntryV2[] {
  return (persisted.highRiskAuditLog ?? []) as HighRiskAuditEntryV2[];
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}
function request(kind: Request['kind'] = 'savePreview', panel = scope()): Request & { dispatch: ReturnType<typeof vi.fn> } {
  const control = document.querySelector<HTMLButtonElement>(kind === 'savePreview' ? '#save_preview' : kind === 'create' ? '#native_create' : '#native_preview')!;
  const form = captureNativeSavedSearchFormEvidence(control.form)!;
  const snapshot = captureNativeSavedSearchControl(control);
  const role = buildFeatureExclusionContext(PAGE_URL, document).role;
  return {
    kind, document, pageUrl: PAGE_URL, signal: panel.signal, controlHash: form.hash,
    isCurrent: () => form.isCurrent() && (kind === 'results' || isNativeSavedSearchControlSnapshotCurrent(
      snapshot, kind, PAGE_URL, role, document, () => document.location.href,
    )),
    dispatch: vi.fn(() => {
      if (kind === 'results') {
        // Executor-level fixture for a local results-frame insertion; actual
        // same-origin URL discovery/loading belongs to the panel tests.
        const frame = document.createElement('iframe'); frame.title = 'Synthetic results'; document.body.append(frame);
      } else control.click();
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  // A dispatched Document intentionally cannot be rearmed by opening a panel
  // or toggling a feature. Each scenario therefore owns a new document, not a
  // production reset hook or a body-only replacement.
  fixtureWindow = new FixtureWindow({ url: PAGE_URL, settings: {
    navigation: { disableChildFrameNavigation: true, disableChildPageNavigation: true, disableMainFrameNavigation: true },
  } });
  vi.stubGlobal('window', fixtureWindow);
  vi.stubGlobal('document', fixtureWindow.document);
  vi.stubGlobal('location', fixtureWindow.location);
  document.body.innerHTML = `
    <form id="main_form" name="main_form" method="post" action="/app/common/search/search.nl?id=42&e=T">
      <input name="title" value="PRIVATE_DUMMY_TITLE">
      <textarea name="description">PRIVATE_DUMMY_DESCRIPTION</textarea>
      <select name="searchtype"><option value="transaction" selected>Transaction</option></select>
      <button type="button" id="save_preview">Save &amp; Preview</button>
      <button type="button" id="native_preview">Preview</button>
      <button type="button" id="native_create">New Search</button>
    </form>`;
  persisted = { featureToggles: { [WRITER]: true, 'command-palette': true } };
  mutations = []; storageSteps = []; afterStorage = undefined; interceptAudit = undefined;
  storage.get.mockImplementation(async (keys?: string | string[]) => {
    const result = Array.isArray(keys) ? Object.fromEntries(keys.map((key) => [key, persisted[key]]))
      : typeof keys === 'string' ? { [keys]: persisted[keys] } : { ...persisted };
    storageSteps.push('read');
    await afterStorage?.(storageSteps.length, 'read');
    return structuredClone(result);
  });
  storage.set.mockImplementation(async (values: Record<string, unknown>) => {
    Object.assign(persisted, structuredClone(values));
    storageSteps.push('write');
    await afterStorage?.(storageSteps.length, 'write');
  });
  const executor = new AuditStorageMutationExecutor(storage);
  uninstallAudit = installLocalAuditStorageMutationExecutor(async (mutation) => {
    mutations.push(structuredClone(mutation));
    const execute = () => executor.execute(mutation);
    if (interceptAudit) await interceptAudit(mutation, execute);
    else await execute();
  });
});
afterEach(async () => {
  await Promise.all(scopes.splice(0).map((value) => value.dispose()));
  uninstallAudit?.(); uninstallAudit = undefined;
  vi.restoreAllMocks(); await fixtureWindow.happyDOM.close(); vi.unstubAllGlobals();
});

describe('native executor activation and current target', () => {
  it('refuses a missing runtime grant even with saved explicit preferences', async () => {
    const input = request();
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(storage.get).not.toHaveBeenCalled();
    expect(mutations).toEqual([]);
  });

  it.each([
    { 'command-palette': true, 'saved-search-exporter': true },
    { 'command-palette': true, 'saved-search-draft-editor': true, 'field-option-inspector': true },
    { [WRITER]: true, 'command-palette': false },
  ])('does not inherit another feature activation: %j', async (toggles) => {
    grant(); persisted.featureToggles = toggles; const input = request();
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(mutations).toEqual([]);
  });

  it('refuses an active account exclusion before audit or native dispatch', async () => {
    grant(); persisted.featureToggles = { [WRITER]: true, 'command-palette': true, 'role-account-feature-exclusions': true };
    persisted.featureSettings = { 'role-account-feature-exclusions': { policyJson: JSON.stringify({ rules: [{ featureIds: [WRITER], accountIds: ['12345'] }] }) } };
    const input = request();
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(mutations).toEqual([]);
  });

  it.each(['runtime', 'panel'] as const)('stops after %s lifetime cancellation during a pending read', async (owner) => {
    const runtime = grant(); const panel = scope(); const input = request('savePreview', panel);
    afterStorage = async (step) => { if (step === 1) await (owner === 'runtime' ? runtime : panel).dispose(); };
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(mutations).toEqual([]);
  });

  it('fails closed on unreadable preferences without disclosing storage details', async () => {
    grant(); const input = request(); storage.get.mockRejectedValue(new Error('PRIVATE_DUMMY_STORAGE_ERROR'));
    const result = await runSavedSearchNativeAction(input);
    expect(result).toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(mutations).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('PRIVATE_DUMMY');
  });

  it('treats an inaccessible currentness callback as blocked, not an unhandled rejection', async () => {
    grant(); const input = request();
    input.isCurrent = () => { throw new DOMException('Document unavailable', 'SecurityError'); };
    await expect(runSavedSearchNativeAction(input)).resolves.toEqual({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(mutations).toEqual([]);
  });

  it.each([
    [1, 'initial preference read'], [2, 'intent read'], [3, 'intent write'],
    [4, 'post-intent preference read'], [5, 'authorization audit read'],
    [6, 'authorization audit write'], [7, 'final preference read'],
  ] as const)('rejects changed DOM form evidence after storage await %i (%s)', async (step, _description) => {
    grant(); const input = request(); let changed = false;
    afterStorage = (current) => {
      if (current === step) { document.querySelector<HTMLInputElement>('[name="title"]')!.value = 'NEW_DUMMY_TITLE'; changed = true; }
    };
    expect(await runSavedSearchNativeAction(input)).toMatchObject({ state: 'blocked' });
    expect(changed).toBe(true); expect(input.dispatch).not.toHaveBeenCalled();
    expect(entries().map((entry) => entry.status)).toEqual(step === 1 ? [] : ['cancelled']);
  });

  it.each([4, 7])('rechecks activation at preference await %i before native dispatch', async (step) => {
    grant(); const input = request();
    // Replace preferences before this read starts; post-await currentness alone
    // cannot detect a changed extension preference.
    afterStorage = (current) => {
      if (current === step - 1) persisted.featureToggles = { 'command-palette': true, [WRITER]: false };
    };
    expect(await runSavedSearchNativeAction(input)).toMatchObject({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(entries()[0]?.status).toBe('cancelled');
  });

  it('rejects a replaced exact native control during authorization', async () => {
    grant(); const input = request();
    afterStorage = (step) => {
      if (step === 4) { const button = document.querySelector('#save_preview')!; button.replaceWith(button.cloneNode(true)); }
    };
    expect(await runSavedSearchNativeAction(input)).toMatchObject({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(entries()[0]?.status).toBe('cancelled');
  });
});

describe('native dispatch serialization and audit outcomes', () => {
  it('persists intent, authorization, and unobservable delegation around a real synthetic native click', async () => {
    grant(); const input = request(); const observedStatus: string[] = [];
    document.querySelector('#save_preview')!.addEventListener('click', () => observedStatus.push(entries()[0]?.status ?? 'missing'));
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'delegated' });
    expect(input.dispatch).toHaveBeenCalledOnce(); expect(observedStatus).toEqual(['delegation-authorized']);
    expect(mutations.map((mutation) => 'entry' in mutation ? mutation.entry.status : mutation.type)).toEqual([
      'intent-recorded', 'delegation-authorized', 'delegated-unobservable',
    ]);
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({
      featureId: WRITER, actionId: 'save-preview.delegate', operation: 'savedSearchSavePreview',
      riskLevel: 'write', status: 'delegated-unobservable',
      safeguards: { payload: { hash: `sha256:${input.controlHash}`, marker: 'saved-search-native:control-evidence' } },
    });
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
  });

  it('stores hashes and query-free audit URLs, not original form values or query parameters', async () => {
    grant(); const input = request(); await runSavedSearchNativeAction(input);
    const audit = entries()[0]; const serialized = JSON.stringify(audit);
    expect(audit.pageUrl).toBe('https://12345.app.netsuite.com/app/common/search/search.nl');
    expect(audit.targetUrl).toBe(audit.pageUrl);
    expect(audit.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(audit.targetLabel).toMatch(/^saved-search:[a-f0-9]{32}$/);
    expect(serialized).not.toMatch(/PRIVATE_DUMMY|private_fixture|query-value|id=42/);
  });

  it('serializes competing controls/panels for one document and forbids a second dispatch', async () => {
    grant(); const entered = deferred(); const release = deferred();
    afterStorage = async (step) => { if (step === 1) { entered.resolve(); await release.promise; } };
    const first = request(); const competing = request('preview');
    const running = runSavedSearchNativeAction(first); await entered.promise;
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
    expect(await runSavedSearchNativeAction(competing)).toEqual({ state: 'blocked' });
    expect(competing.dispatch).not.toHaveBeenCalled();
    release.resolve(); expect(await running).toEqual({ state: 'delegated' });
    const newlyOpenedPanel = request();
    expect(await runSavedSearchNativeAction(newlyOpenedPanel)).toEqual({ state: 'blocked' });
    expect(first.dispatch).toHaveBeenCalledOnce(); expect(newlyOpenedPanel.dispatch).not.toHaveBeenCalled();
    expect(entries()).toHaveLength(1);
  });

  it('latches a thrown dispatch as unknown, even if its handler already acted and a new panel opens', async () => {
    grant(); const panel = scope(); const input = request('savePreview', panel); const native = vi.fn();
    document.querySelector('#save_preview')!.addEventListener('click', native);
    input.dispatch.mockImplementation(() => {
      document.querySelector<HTMLButtonElement>('#save_preview')!.click();
      throw new Error('PRIVATE_DUMMY_NATIVE_ERROR');
    });
    const result = await runSavedSearchNativeAction(input);
    expect(result).toEqual({ state: 'unknown' }); expect(native).toHaveBeenCalledOnce();
    expect(entries()[0]?.status).toBe('delegated-unobservable');
    expect(JSON.stringify(entries())).not.toContain('PRIVATE_DUMMY_NATIVE_ERROR');
    await panel.dispose(); const replacement = request();
    expect(await runSavedSearchNativeAction(replacement)).toEqual({ state: 'blocked' });
    expect(replacement.dispatch).not.toHaveBeenCalled();
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
  });

  it('does not rearm the same document by pausing or disabling and enabling the runtime', async () => {
    const firstRuntime = grant(); const first = request();
    expect(await runSavedSearchNativeAction(first)).toEqual({ state: 'delegated' });
    await firstRuntime.dispose(); grant();
    const newPanel = request();
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
    expect(await runSavedSearchNativeAction(newPanel)).toEqual({ state: 'blocked' });
    expect(newPanel.dispatch).not.toHaveBeenCalled(); expect(entries()).toHaveLength(1);
  });

  it('retains the uncertain latch if final audit persistence fails', async () => {
    grant(); const input = request();
    interceptAudit = async (mutation, execute) => {
      if (mutation.type === 'audit.transition-high-risk-v2' && mutation.entry.status === 'delegated-unobservable') throw new Error('Disk unavailable');
      await execute();
    };
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'delegated', auditPending: true });
    expect(input.dispatch).toHaveBeenCalledOnce(); expect(entries()[0]?.status).toBe('delegation-authorized');
    const replacement = request(); expect(await runSavedSearchNativeAction(replacement)).toEqual({ state: 'blocked' });
    expect(replacement.dispatch).not.toHaveBeenCalled();
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
  });

  it.each(['begin', 'authorize'] as const)('never dispatches after a failed %s audit transition', async (stage) => {
    grant(); const input = request();
    interceptAudit = async (mutation, execute) => {
      if ((stage === 'begin' && mutation.type === 'audit.append-high-risk-v2')
        || (stage === 'authorize' && mutation.type === 'audit.transition-high-risk-v2' && mutation.entry.status === 'delegation-authorized')) {
        throw new Error('Audit service rejected mutation');
      }
      await execute();
    };
    expect(await runSavedSearchNativeAction(input)).toMatchObject({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled();
    if (stage === 'begin') expect(entries()).toEqual([]);
    else expect(entries()[0]?.status).toBe('cancelled');
  });

  it('does not retry when the initial durable intent was stored but its acknowledgement was lost', async () => {
    grant(); const input = request();
    interceptAudit = async (mutation, execute) => {
      await execute();
      if (mutation.type === 'audit.append-high-risk-v2') throw new Error('Acknowledgement lost after durable write');
    };
    expect(await runSavedSearchNativeAction(input)).toMatchObject({ state: 'blocked' });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(entries()[0]?.status).toBe('intent-recorded');
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
    const replacement = request(); expect(await runSavedSearchNativeAction(replacement)).toEqual({ state: 'blocked' });
    expect(entries()).toHaveLength(1); expect(replacement.dispatch).not.toHaveBeenCalled();
  });

  it('keeps an unresolved authorization audit latched when its acknowledgement was lost', async () => {
    grant(); const input = request();
    interceptAudit = async (mutation, execute) => {
      await execute();
      if (mutation.type === 'audit.transition-high-risk-v2' && mutation.entry.status === 'delegation-authorized') {
        throw new Error('Acknowledgement lost after authorization');
      }
    };
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'blocked', auditPending: true });
    expect(input.dispatch).not.toHaveBeenCalled(); expect(entries()[0]?.status).toBe('delegation-authorized');
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
  });

  it.each(['preview', 'create', 'results'] as const)('gates and latches explicit %s without fabricating a Save audit', async (kind) => {
    grant(); const input = request(kind);
    expect(await runSavedSearchNativeAction(input)).toEqual({ state: 'delegated' });
    expect(input.dispatch).toHaveBeenCalledOnce(); expect(mutations).toEqual([]);
    expect(canDelegateSavedSearchNativeAction(document, PAGE_URL)).toBe(false);
  });
});
