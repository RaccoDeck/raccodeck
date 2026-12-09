// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSuiteRunnerAuditEntry,
  buildSuiteRunnerOperation,
  buildSuiteRunnerModuleLoadSource,
  buildSuiteRunnerRecordLoadSource,
  buildSuiteRunnerResultExport,
  detectSuiteRunnerApis,
  detectSuiteRunnerMutationApis,
  hashSuiteRunnerSource,
  normalizeSuiteRunnerModuleId,
  normalizeSuiteRunnerRecordFieldIds,
  normalizeSuiteRunnerRecordId,
  normalizeSuiteRunnerSublistFields,
  normalizeSuiteRunnerRecordType,
  renderSuiteRunnerGatedPanel,
  renderSuiteRunnerTabShell,
} from '../src/modules/suite-runner-gated/module.entry';
import { createHighRiskAuditEntryV2, getHighRiskAuditLog, type BeginHighRiskActionInput } from '../src/core/storage/write-power-mode';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { suiteRunnerGatedManifest } from '../src/modules/suite-runner-gated/module.manifest';
import type { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { disposeLocaleRuntime, setTestLocale, t } from '../src/ui/i18n';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/center/card.nl';

function liveContext(container: HTMLElement): { scope: LifecycleScope; url: string } {
  if (!container.isConnected) document.body.append(container);
  return { scope: new LifecycleScope(), url: NETSUITE_URL };
}

const downloadTextFile = vi.hoisted(() => vi.fn());

const browserMock = vi.hoisted(() => ({
  i18n: { getMessage: vi.fn((_key: string) => '') },
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
  },
}));

vi.mock('../src/core/export/download', () => ({ downloadTextFile }));
vi.mock('wxt/browser', () => ({ browser: browserMock }));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

let installedPublicWriteRunnerSource: string | undefined;

function installPublicWriteRunner(): void {
  installedPublicWriteRunnerSource = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
}

async function requestPublicWriteRunner(operation: Record<string, unknown>): Promise<any> {
  const source = installedPublicWriteRunnerSource;
  installedPublicWriteRunnerSource = undefined;
  if (!source) throw new Error('Public write runner was not installed for this request.');
  const envelope = {
    correlationId: `nsp_write_test_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    expiresAt: Date.now() + 5_000,
    operation,
    pageUrl: window.location.href,
    source: 'netsuite-powertoys-background',
  };
  return Promise.resolve(window.eval(
    `(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`,
  ));
}

describe('gated SuiteRunner parity surface', () => {
  afterEach(() => { disposeLocaleRuntime(); vi.useRealTimers(); });
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    window.history.replaceState(null, '', '/app/center/card.nl');
    vi.unstubAllGlobals();
    delete (window as any).require;
    delete (window as any).__nspRequire;
    browserMock.storage.local.get.mockReset();
    browserMock.i18n.getMessage.mockReset();
    browserMock.i18n.getMessage.mockReturnValue('');
    browserMock.storage.local.set.mockReset();
    browserMock.storage.local.get.mockResolvedValue({});
    browserMock.storage.local.set.mockResolvedValue(undefined);
    window.localStorage.removeItem('nspSuiteConsoleTabs');
  });

  it('shows observed account and role, leaving absent observations unknown', async () => {
    const container = document.createElement('div');
    const context = { ...liveContext(container), url: 'https://example.test/app/center/card.nl' };
    renderSuiteRunnerGatedPanel(container, context, { suiteRunnerEnabled: false });
    expect(container.querySelector('[data-testid="suite-runner-context"]')?.textContent).toContain('Account: Unknown');
    expect(container.querySelector('[data-testid="suite-runner-context"]')?.textContent).toContain('Role: Unknown');
    expect(container.textContent).not.toContain('ACCOUNT');
    await context.scope.dispose();
    document.body.innerHTML = '<span data-role-name="<img src=x> Observed role"></span>';
    const observed = document.createElement('div');
    const observedContext = liveContext(observed);
    renderSuiteRunnerGatedPanel(observed, observedContext, { suiteRunnerEnabled: false });
    expect(observed.querySelector('[data-testid="suite-runner-context"]')?.textContent).toContain('TD3050000');
    expect(observed.textContent).toContain('<img src=x> Observed role');
    expect(observed.querySelector('img')).toBeNull();
    await observedContext.scope.dispose();
  });

  it.each([0, 9])('labels displayed and matching received audit counts for %s entries and intention times', async (count) => {
    const container = document.createElement('div');
    const context = liveContext(container);
    const operation = buildSuiteRunnerOperation('suiteql', 'SELECT id FROM item', NETSUITE_URL);
    const intent = createHighRiskAuditEntryV2(buildSuiteRunnerAuditEntry(operation, 'intent-recorded', NETSUITE_URL));
    const entries = Array.from({ length: count }, (_, index) => ({ ...intent, id: 'intent-' + index }));
    renderSuiteRunnerGatedPanel(container, context, { suiteRunnerEnabled: false, auditEntries: entries });
    expect(container.querySelector('[data-testid="suite-runner-audit-count"]')?.textContent).toContain(`${Math.min(8, count)} / ${count}`);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(Math.min(8, count));
    if (count) {
      expect(container.textContent).toContain('Intent recorded at');
      expect(container.querySelectorAll('th[scope="col"]')).toHaveLength(5);
      expect(container.querySelector('caption')).not.toBeNull();
      expect(entries[0].timestamp).toBe(intent.timestamp);
    }
    await context.scope.dispose();
  });

  it('keeps legacy audit time distinct and invalid date unknown', async () => {
    const container = document.createElement('div'); const context = liveContext(container);
    renderSuiteRunnerGatedPanel(container, context, { suiteRunnerEnabled: false, auditEntries: [{
      id: 'legacy', operation: 'suiteqlExecute', riskLevel: 'debug', status: 'success', timestamp: 'invalid-date',
      resultPreview: '<svg onload=bad> literal',
    }] });
    expect(container.textContent).toContain('Local entry time: Unknown');
    expect(container.textContent).not.toContain('Intent recorded at');
    expect(container.textContent).toContain('<svg onload=bad> literal');
    expect(container.querySelector('[onload]')).toBeNull();
    await context.scope.dispose();
  });

  it.each([0, 26, 'missing'] as const)('shows bounded received row counts and unchanged JSON for %s', async (count) => {
    const container = document.createElement('div'); const context = liveContext(container);
    const rows = count === 'missing' ? undefined : Array.from({ length: count }, (_, index) => ({ id: index === 0 ? -5 : index }));
    let exported: ReturnType<typeof buildSuiteRunnerResultExport> | undefined;
    renderSuiteRunnerGatedPanel(container, context, {
      suiteRunnerEnabled: true,
      onBeginAuditEntry: async input => createHighRiskAuditEntryV2({ ...input, result: 'Fixture intent', status: 'intent-recorded' }),
      onCompleteAuditEntry: async () => undefined,
      onRunOperation: async operation => {
        if (operation.kind !== 'suiteRunner') throw new Error('Unexpected fixture operation');
        const result = { kind: 'suiteRunner' as const, codeHash: operation.codeHash, executionType: operation.executionType,
          detectedApis: count === 'missing' ? [] : ['N/query'], elapsedMs: 3, mutationDetected: false,
          resultPreview: '<img src=x> literal', ...(count === 'missing' ? { value: 0 } : { rows: rows!, columns: ['id'] }) };
        exported = buildSuiteRunnerResultExport(result); return { ok: true as const, data: result };
      },
    });
    if (count === 'missing') {
      const type = container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
      type.value = 'suitescript1'; type.dispatchEvent(new Event('change'));
      const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
      source.value = 'return 0;'; source.dispatchEvent(new Event('input'));
    }
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="suite-runner-row-count"]')).not.toBeNull());
    expect(container.querySelector('[data-testid="suite-runner-row-count"]')?.textContent).toContain(count === 'missing' ? 'Unknown' : `${Math.min(25, count)} / ${count}`);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(count === 'missing' ? 0 : Math.min(25, count));
    expect(container.textContent).toContain('Response received');
    expect(container.querySelector('[data-testid="suite-runner-received-at"] time')?.getAttribute('datetime')).toMatch(/^\d{4}-/);
    if (count === 26) { expect(container.querySelector('tbody')?.textContent).toContain('-5'); expect(container.querySelector('th')?.getAttribute('scope')).toBe('col'); }
    downloadTextFile.mockClear();
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-download-result"]')!.click();
    expect(downloadTextFile).toHaveBeenCalledWith(exported!.filename, exported!.content, exported!.mimeType, document);
    expect(container.querySelector('img')).toBeNull();
    await context.scope.dispose();
  });

  it('links unique keyboard tabs and refreshes locale without replacing editing nodes or caret', async () => {
    setTestLocale('en');
    const container = document.createElement('div'); const context = liveContext(container);
    renderSuiteRunnerTabShell(container, context, { suiteRunnerEnabled: true });
    const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    source.value = ' SELECT id FROM item '; source.focus(); source.setSelectionRange(2, 7);
    const firstTab = container.querySelector<HTMLButtonElement>('[role="tab"]')!;
    const panel = container.querySelector<HTMLElement>('[role="tabpanel"]')!;
    expect(firstTab.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('aria-labelledby')).toBe(firstTab.id);
    setTestLocale('fr');
    expect(firstTab.textContent).toBe(t('suiteRunnerConsoleTab', 'Console tab') + ' 1');
    expect(container.querySelector('[data-testid="suite-runner-source"]')).toBe(source);
    expect(source.value).toBe(' SELECT id FROM item ');
    expect(source.selectionStart).toBe(2); expect(source.selectionEnd).toBe(7); expect(document.activeElement).toBe(source);
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    tabs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    expect(tabs[0].getAttribute('aria-selected')).toBe('true'); expect(document.activeElement).toBe(tabs[0]);
    tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(new Set([...tabs].map(tab => tab.id)).size).toBe(2);
    await context.scope.dispose();
  });

  it('translates disabled and operator/readiness labels through the browser locale contract without changing technical values or decisions', async () => {
    browserMock.i18n.getMessage.mockImplementation((key: string) => `localized:${key}`);
    const locked = document.createElement('div'); const lockedContext = liveContext(locked);
    renderSuiteRunnerGatedPanel(locked, lockedContext, { suiteRunnerEnabled: false });
    for (const key of ['suiteRunnerDisabledHeading', 'suiteRunnerEnableHint', 'suiteRunnerExplicitRunHint', 'suiteRunnerOperatorWarning']) {
      expect(locked.textContent).toContain(`localized:${key}`);
    }
    expect(locked.querySelector('[data-testid="suite-runner-run"]')).toBeNull();
    const container = document.createElement('div'); const context = liveContext(container);
    const runOperation = vi.fn();
    renderSuiteRunnerGatedPanel(container, context, { suiteRunnerEnabled: true, onRunOperation: runOperation });
    for (const key of ['suiteRunnerEditorHeading', 'suiteRunnerExecutionTypeLabel', 'suiteRunnerTimeoutLabel',
      'suiteRunnerSourceLabel', 'suiteRunnerRunSnippet', 'suiteRunnerCodeHashLabel', 'suiteRunnerDetectedApisLabel',
      'suiteRunnerMutationApisLabel', 'suiteRunnerStaticDetectionHint', 'suiteRunnerReady']) {
      expect(container.textContent).toContain(`localized:${key}`);
    }
    const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    const run = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!;
    expect(run.disabled).toBe(false);
    source.value = ''; source.dispatchEvent(new Event('input'));
    expect(run.disabled).toBe(true); expect(container.textContent).toContain('localized:suiteRunnerEnterSource');
    source.value = 'DELETE FROM item'; source.dispatchEvent(new Event('input'));
    expect(run.disabled).toBe(true); expect(container.textContent).toContain('localized:suiteRunnerSuiteQlBlocked');
    const type = container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
    type.value = 'suitescript2'; type.dispatchEvent(new Event('change'));
    expect(container.textContent).toContain('localized:suiteRunnerRequireUnavailable');
    source.value = 'return record.submitFields({type:"customer", id:42, values:{memo:"x"}});';
    source.dispatchEvent(new Event('input'));
    expect(container.textContent).toContain('N/record');
    expect(container.textContent).toContain('localized:suiteRunnerReadyMutationHome');
    expect(run.disabled).toBe(false); expect(runOperation).not.toHaveBeenCalled();
    expect(type.value).toBe('suitescript2');
    expect(source.value).toContain('record.submitFields');
    await context.scope.dispose(); await lockedContext.scope.dispose();
  });

  it('keeps timeout outcome unknown and never adds a successful receipt time', async () => {
    const container = document.createElement('div'); const context = liveContext(container);
    renderSuiteRunnerGatedPanel(container, context, {
      suiteRunnerEnabled: true,
      onBeginAuditEntry: async input => createHighRiskAuditEntryV2({ ...input, result: 'Fixture intent', status: 'intent-recorded' }),
      onCompleteAuditEntry: async () => undefined,
      onRunOperation: async () => ({ ok: false as const, error: 'SuiteRunner timed out' }),
    });
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain('execution outcome is unknown'));
    expect(container.querySelector('[data-testid="suite-runner-received-at"]')).toBeNull();
    expect(container.querySelector('[data-testid="suite-runner-download-result"]')).toBeNull();
    await context.scope.dispose();
  });

  it('keeps the same tab editors, helper fields, timeout and source per execution type', async () => {
    const container = document.createElement('div');
    const context = liveContext(container);
    renderSuiteRunnerTabShell(container, context, { suiteRunnerEnabled: true, auditEntries: [] });
    const panel = container.querySelector<HTMLElement>('[data-tab-id="tab-0"]')!;
    const source = panel.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    const type = panel.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
    const timeout = panel.querySelector<HTMLInputElement>('[data-testid="suite-runner-timeout"]')!;
    source.value = ' SELECT id FROM item ';
    timeout.value = '17000';
    panel.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-id"]')!.value = '42';
    type.value = 'suitescript1'; type.dispatchEvent(new Event('change'));
    source.value = 'return "retained";';
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
    expect(panel.hidden).toBe(true);
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-tab"]')!.click();
    expect(container.querySelector('[data-tab-id="tab-0"]')).toBe(panel);
    expect(panel.querySelector('[data-testid="suite-runner-source"]')).toBe(source);
    expect(source.value).toBe('return "retained";');
    expect(timeout.value).toBe('17000');
    expect(panel.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-id"]')!.value).toBe('42');
    type.value = 'suiteql'; type.dispatchEvent(new Event('change'));
    expect(source.value).toBe(' SELECT id FROM item ');
    expect(window.localStorage.getItem('nspSuiteConsoleTabs')).toBe('2');
    await context.scope.dispose();
  });

  it.each(['hide-and-return', 'dispose', 'route', 'iframe-replaced'] as const)('invalidates intent before launch on %s using the real audit intent schema', async (change) => {
    document.body.innerHTML = '<div data-page-theme="next"><iframe id="classicIframe"></iframe></div>';
    const frame = document.querySelector<HTMLIFrameElement>('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new URL('/app/crm/support/case.nl?id=42', NETSUITE_URL) });
    content.body.innerHTML = '<span data-role-name="Fixture Role"></span>';
    const container = document.createElement('div');
    document.body.append(container);
    const scope = new LifecycleScope();
    const context = { scope, url: NETSUITE_URL, uiAdapter: resolveNetSuiteUiAdapter(document) };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const begin = vi.fn(async (input: BeginHighRiskActionInput) => {
      // Real schema factory, injected intent boundary only; this does not claim a durable background write.
      const intent = createHighRiskAuditEntryV2({ ...input, result: input.result ?? 'Fixture intent', status: 'intent-recorded' });
      await gate;
      return intent;
    });
    const complete = vi.fn(async () => undefined);
    const run = vi.fn(async () => ({ ok: false as const, error: 'fixture must not launch' }));
    renderSuiteRunnerTabShell(container, context, { suiteRunnerEnabled: true, auditEntries: [], onBeginAuditEntry: begin, onCompleteAuditEntry: complete, onRunOperation: run });
    const runButton = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!;
    runButton.dispatchEvent(new Event('click')); runButton.dispatchEvent(new Event('click'));
    await vi.waitFor(() => expect(begin).toHaveBeenCalledOnce());
    if (change === 'hide-and-return') {
      container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
      container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-tab"]')!.click();
    } else if (change === 'dispose') await scope.dispose();
    else if (change === 'route') Object.defineProperty(content, 'location', { configurable: true, value: new URL('/app/crm/support/case.nl?id=43', NETSUITE_URL) });
    else frame.remove();
    release();
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(run).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ status: 'intent-recorded' }), expect.objectContaining({ status: 'cancelled' }));
    await scope.dispose();
  });

  it('bounds malformed stored tab counts without changing their preference', async () => {
    window.localStorage.setItem('nspSuiteConsoleTabs', 'Infinity');
    const container = document.createElement('div');
    const context = liveContext(container);
    renderSuiteRunnerTabShell(container, context, { suiteRunnerEnabled: false, auditEntries: [] });
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(1);
    expect(window.localStorage.getItem('nspSuiteConsoleTabs')).toBe('Infinity');
    await context.scope.dispose();
  });

  it('finalizes an already launched operation without painting its late result after hiding the tab', async () => {
    const container = document.createElement('div');
    const context = liveContext(container);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const complete = vi.fn(async () => undefined);
    const run = vi.fn(async (operation: Parameters<typeof runRecordWriteOperation>[0]) => {
      if (operation.kind !== 'suiteRunner') throw new Error('Unexpected fixture operation');
      await gate;
      return { ok: true as const, data: {
        kind: 'suiteRunner' as const, codeHash: operation.codeHash, executionType: operation.executionType,
        detectedApis: ['N/query'], elapsedMs: 1, mutationDetected: false,
        resultPreview: '[{"id":"42"}]', columns: ['id'], rows: [{ id: '42' }],
      } };
    });
    renderSuiteRunnerTabShell(container, context, {
      suiteRunnerEnabled: true, auditEntries: [],
      onBeginAuditEntry: async (input) => createHighRiskAuditEntryV2({ ...input, result: 'Fixture intent', status: 'intent-recorded' }),
      onCompleteAuditEntry: complete, onRunOperation: run,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-add-tab"]')!.click();
    const activeText = container.querySelector('[data-tab-id="tab-1"]')!.textContent;
    release();
    await vi.waitFor(() => expect(complete).toHaveBeenCalledOnce());
    expect(complete).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'success' }));
    expect(container.querySelector('[data-tab-id="tab-1"]')!.textContent).toBe(activeText);
    expect(container.querySelector('[data-testid="suite-runner-download-result"]')).toBeNull();
    await context.scope.dispose();
  });

  it('builds a typed SuiteRunner operation with a source-bound technical hash', () => {
    expect(suiteRunnerGatedManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(suiteRunnerGatedManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);
    const source = 'return { ok: true };';
    const codeHash = hashSuiteRunnerSource(`suitescript2\n${source}`);
    const runOperation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const mutateOperation = buildSuiteRunnerOperation('suitescript2', 'record.submitFields({});', NETSUITE_URL);

    expect(codeHash).toMatch(/^[a-f0-9]{16}$/);
    expect(runOperation.codeHash).toBe(codeHash);
    expect(runOperation).toMatchObject({ executionType: 'suitescript2', kind: 'suiteRunner', source, url: NETSUITE_URL });
    expect(runOperation).not.toHaveProperty('confirmation');
    expect(mutateOperation).not.toHaveProperty('allowMutation');
    expect(detectSuiteRunnerApis('require(["N/query"], function(query) { return query.runSuiteQL({ query: "SELECT 1" }); });')).toContain('N/query');
    expect(detectSuiteRunnerMutationApis('record.submitFields({ type: "salesorder", id: 1, values: {} });')).toContain('N/record mutation');
  });

  it('documents that mutation detection is a static hint with known limitations', () => {
    expect(detectSuiteRunnerMutationApis('record.submitFields({ type: "salesorder", id: 1, values: {} });')).toEqual(['N/record mutation']);
    expect(detectSuiteRunnerMutationApis('record["submit" + "Fields"]({ type: "salesorder", id: 1, values: {} });')).toEqual([]);

    const container = document.createElement('div');
    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      auditEntries: [],
      suiteRunnerEnabled: true,
    });

    expect(container.textContent).toContain('Mutation detection is a static hint');
    expect(container.textContent).toContain('Static detection can miss obfuscated or indirect mutation calls.');
  });

  it('respects an explicit module disable without exposing a legacy Power Mode gate', () => {
    const container = document.createElement('div');

    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      suiteRunnerEnabled: true,
    });

    expect(container.querySelector('[data-testid="suite-runner-run"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Power Mode required');

    renderSuiteRunnerGatedPanel(container, liveContext(container), { suiteRunnerEnabled: false });
    expect(container.textContent).toContain('SuiteRunner module disabled');
    expect(container.querySelector('[data-testid="suite-runner-run"]')).toBeNull();
  });

  it('renders in its owning panel document while reading role context from embedded Classic', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    Object.defineProperty(contentDocument, 'location', { configurable: true, value: new URL('/app/crm/support/case.nl?id=42', NETSUITE_URL) });
    contentDocument.body.innerHTML = '<span id="spn_cRR_d1">Embedded Administrator</span>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const scope = new LifecycleScope();
    const beginAudit = vi.fn(async () => { throw new Error('stop before execution'); });

    renderSuiteRunnerGatedPanel(container, {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NETSUITE_URL,
    }, {
      onBeginAuditEntry: beginAudit,
      suiteRunnerEnabled: true,
    });

    expect(container.querySelector('[data-testid="suite-runner-source"]')?.ownerDocument)
      .toBe(panelDocument);
    expect(document.querySelector('[data-testid="suite-runner-source"]')).toBeNull();
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')?.click();
    await flush(); await flush();
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({ role: 'Embedded Administrator' }));
    await scope.dispose();
  });

  it('runs through the injected page runner without a per-run confirmation', async () => {
    document.body.innerHTML = '<span id="spn_cRR_d1">Original Role</span>';
    const container = document.createElement('div');
    const events: string[] = [];
    const runOperation = vi.fn(async (operation: any) => {
      events.push('run');
      document.querySelector('#spn_cRR_d1')!.textContent = 'Changed Role';
      return ({
      ok: true as const,
      data: {
        codeHash: operation.codeHash,
        columns: ['id'],
        detectedApis: ['N/query'],
        elapsedMs: 3,
        executionType: 'suiteql' as const,
        kind: 'suiteRunner' as const,
        mutationDetected: false,
        resultPreview: '[{"id":"1"}]',
        rows: [{ id: '1' }],
      },
      });
    });
    const beginAudit = vi.fn(async (input) => {
      events.push('begin');
      return { ...input, id: 'suite-runner-intent', status: 'intent-recorded' } as any;
    });
    const completeAudit = vi.fn(async () => {
      events.push('complete');
    });

    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      onBeginAuditEntry: beginAudit,
      onCompleteAuditEntry: completeAudit,
      onRunOperation: runOperation,
      suiteRunnerEnabled: true,
    });

    const run = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!;
    expect(run.disabled).toBe(false);
    expect(container.querySelector('[data-testid="suite-runner-confirmation"]')).toBeNull();
    run.click();
    await flush();
    await flush();

    expect(runOperation).toHaveBeenCalledWith(expect.objectContaining({
      executionType: 'suiteql',
      kind: 'suiteRunner',
    }), 10000);
    expect(runOperation).toHaveBeenCalledWith(expect.not.objectContaining({ confirmation: expect.anything() }), 10000);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'suiteql.execute',
      featureId: 'suite-runner-gated',
      operation: 'suiteqlExecute',
      riskLevel: 'debug',
      role: 'Original Role',
      safeguards: expect.objectContaining({
        dryRun: false,
        payload: expect.objectContaining({
          hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
          marker: expect.stringMatching(/^suite-runner:suiteql:/),
        }),
      }),
    }));
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suite-runner-intent', status: 'intent-recorded' }),
      expect.objectContaining({ status: 'success' }),
    );
    expect(events).toEqual(['begin', 'run', 'complete']);
    expect(container.textContent).toContain('operation outcome belongs to the original audit entry');
    expect(container.querySelector('[data-testid="suite-runner-download-result"]')).toBeNull();
  });

  it.each(['hash', 'type'] as const)(
    'rejects a SuiteRunner response with a mismatched %s correlation',
    async (mismatch) => {
      const container = document.createElement('div');
      const completeAudit = vi.fn(async () => undefined);
      const runOperation = vi.fn(async (operation: any) => ({
        ok: true as const,
        data: {
          codeHash: mismatch === 'hash' ? `${operation.codeHash}-tampered` : operation.codeHash,
          detectedApis: ['N/query'],
          elapsedMs: 3,
          executionType: mismatch === 'type' ? 'suitescript2' as const : operation.executionType,
          kind: 'suiteRunner' as const,
          mutationDetected: false,
          resultPreview: '[{"id":"1"}]',
          rows: [{ id: '1' }],
        },
      }));

      renderSuiteRunnerGatedPanel(container, liveContext(container), {
        onBeginAuditEntry: vi.fn(async (input) => ({ ...input, id: 'suite-runner-intent', status: 'intent-recorded' } as any)),
        onCompleteAuditEntry: completeAudit,
        onRunOperation: runOperation,
        suiteRunnerEnabled: true,
      });

      container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
      await vi.waitFor(() => expect(container.textContent).toContain('Unexpected SuiteRunner result.'));

      expect(completeAudit).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'suite-runner-intent' }),
        expect.objectContaining({ status: 'error' }),
      );
      expect(container.querySelector('[data-testid="suite-runner-download-result"]')).toBeNull();
    },
  );

  it('allows a mutation-capable SuiteScript snippet without a separate mutation gate', async () => {
    const container = document.createElement('div');
    const runOperation = vi.fn(async (operation: any) => ({
      ok: true as const,
      data: {
        codeHash: operation.codeHash,
        detectedApis: ['N/record'],
        elapsedMs: 3,
        executionType: 'suitescript2' as const,
        kind: 'suiteRunner' as const,
        mutationDetected: true,
        resultPreview: '1',
        value: 1,
      },
    }));
    const beginAudit = vi.fn(async (input) => ({ ...input, id: 'suite-runner-intent', status: 'intent-recorded' } as any));
    const completeAudit = vi.fn(async () => undefined);

    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      onBeginAuditEntry: beginAudit,
      onCompleteAuditEntry: completeAudit,
      onRunOperation: runOperation,
      suiteRunnerEnabled: true,
    });

    const type = container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
    type.value = 'suitescript2';
    type.dispatchEvent(new Event('change', { bubbles: true }));
    const source = container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')!;
    source.value = 'return record.submitFields({ type: "salesorder", id: 1, values: { memo: "x" } });';
    source.dispatchEvent(new Event('input', { bubbles: true }));
    const run = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!;
    expect(run.disabled).toBe(false);
    expect(container.textContent).toContain('mutation-capable APIs');

    run.click();
    await flush();
    await flush();

    expect(runOperation).toHaveBeenCalledWith(expect.objectContaining({
      executionType: 'suitescript2',
      kind: 'suiteRunner',
    }), 10000);
    expect(runOperation).toHaveBeenCalledWith(expect.not.objectContaining({ allowMutation: expect.anything(), confirmation: expect.anything() }), 10000);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'suitescript2Execute',
      safeguards: expect.objectContaining({
        backup: { hash: 'not-applicable', state: 'not-created' },
      }),
    }));
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suite-runner-intent' }),
      expect.objectContaining({ status: 'success' }),
    );
  });

  it('blocks execution when intent storage fails and keeps completion failure separate from a successful run', async () => {
    const failedContainer = document.createElement('div');
    const blockedRun = vi.fn();
    renderSuiteRunnerGatedPanel(failedContainer, liveContext(failedContainer), {
      onBeginAuditEntry: vi.fn(async () => { throw new Error('audit unavailable'); }),
      onCompleteAuditEntry: vi.fn(async () => undefined),
      onRunOperation: blockedRun,
      suiteRunnerEnabled: true,
    });

    failedContainer.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await flush();
    expect(blockedRun).not.toHaveBeenCalled();
    expect(failedContainer.textContent).toContain('audit intent could not be recorded');

    const completedContainer = document.createElement('div');
    const successfulRun = vi.fn(async (operation: any) => ({
      ok: true as const,
      data: {
        codeHash: operation.codeHash,
        columns: ['id'],
        detectedApis: ['N/query'],
        elapsedMs: 2,
        executionType: 'suiteql' as const,
        kind: 'suiteRunner' as const,
        mutationDetected: false,
        resultPreview: '[{"id":"1"}]',
        rows: [{ id: '1' }],
      },
    }));
    renderSuiteRunnerGatedPanel(completedContainer, liveContext(completedContainer), {
      onBeginAuditEntry: vi.fn(async (input) => ({ ...input, id: 'suite-runner-intent', status: 'intent-recorded' } as any)),
      onCompleteAuditEntry: vi.fn(async () => { throw new Error('completion unavailable'); }),
      onRunOperation: successfulRun,
      suiteRunnerEnabled: true,
    });

    completedContainer.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await vi.waitFor(() => expect(completedContainer.textContent).toContain('durable audit outcome remains pending'));
    expect(successfulRun).toHaveBeenCalledOnce();
    expect(completedContainer.textContent).toContain('id');
    expect(completedContainer.textContent).not.toContain('completion unavailable');
  });

  it('cancels execution when the visible role changes during the intent write', async () => {
    document.body.innerHTML = '<span id="spn_cRR_d1">Original Role</span>';
    const container = document.createElement('div');
    let releaseIntent: () => void = () => undefined;
    const completeAudit = vi.fn(async () => undefined);
    const runOperation = vi.fn();
    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      onBeginAuditEntry: vi.fn((input) => new Promise<any>((resolve) => {
        releaseIntent = () => resolve({ ...input, id: 'suite-runner-intent', status: 'intent-recorded' });
      })),
      onCompleteAuditEntry: completeAudit,
      onRunOperation: runOperation,
      suiteRunnerEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    document.querySelector('#spn_cRR_d1')!.textContent = 'Changed Role';
    releaseIntent();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

    expect(runOperation).not.toHaveBeenCalled();
    expect(completeAudit).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'suite-runner-intent' }),
      expect.objectContaining({ status: 'cancelled' }),
    );
  });

  it('executes gated SuiteQL with N/query and rejects non-read statements', async () => {
    const queryModule = {
      runSuiteQL: vi.fn(() => ({
        asMappedResults: () => [{ id: '1', scriptid: 'customscript_demo' }],
      })),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/query') resolve(queryModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();

    const operation = buildSuiteRunnerOperation('suiteql', 'SELECT id, scriptid FROM script', NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(result.data.kind).toBe('suiteRunner');
    expect(result.data.rows).toEqual([{ id: '1', scriptid: 'customscript_demo' }]);
    expect(queryModule.runSuiteQL).toHaveBeenCalledWith({ query: 'SELECT id, scriptid FROM script' });

    installPublicWriteRunner();
    const blocked = buildSuiteRunnerOperation('suiteql', 'DELETE FROM transaction WHERE id = 1', NETSUITE_URL);
    const blockedResult = await requestPublicWriteRunner(blocked as any);

    expect(blockedResult.ok).toBe(false);
    expect(blockedResult.error).toContain('SELECT/WITH');
  });

  it('exposes only the one-shot direct envelope and no generic DOM request listener', async () => {
    const queryModule = {
      runSuiteQL: vi.fn(() => ({
        asMappedResults: () => [{ id: '1' }],
      })),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/query') resolve(queryModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const first = buildSuiteRunnerOperation('suiteql', 'SELECT id FROM script', NETSUITE_URL);
    const source = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
    expect(source).not.toContain('document.currentScript');
    expect(source).not.toContain('nsp-record-write-request');
    expect(source).not.toContain('nsp-page-write-response');
    expect(source).not.toContain('data-nsp-write-nonce');
    await requestPublicWriteRunner(first as any);

    expect(queryModule.runSuiteQL).toHaveBeenCalledTimes(1);
    expect(queryModule.runSuiteQL).toHaveBeenCalledWith({ query: 'SELECT id FROM script' });
  });

  it('executes mutation-capable SuiteScript without a separate mode or confirmation field', async () => {
    const record = { submitFields: vi.fn(() => 1) };
    (window as any).record = record;
    installPublicWriteRunner();
    const source = 'return record.submitFields({ type: "salesorder", id: 1, values: { memo: "x" } });';
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(result.data.mutationDetected).toBe(true);
    expect(record.submitFields).toHaveBeenCalledOnce();
    expect(operation).not.toHaveProperty('confirmation');
    expect(operation).not.toHaveProperty('allowMutation');

    installPublicWriteRunner();
    const allowed = buildSuiteRunnerOperation('suitescript2', 'return { preview: true };', NETSUITE_URL);
    const allowedResult = await requestPublicWriteRunner(allowed as any);

    expect(allowedResult.ok).toBe(true);
    expect(allowedResult.data.value).toEqual({ preview: true });
  });

  it('fails with a clear descriptive error when SuiteScript 2.x requires RequireJS but it is missing', async () => {
    delete (window as any).require;
    installPublicWriteRunner();

    const source = 'require(["N/runtime"], function (runtime) { return runtime.envType; });';
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('NetSuite require() is not available on this page');
    expect(result.error).toContain('dashboards/home do not load SuiteScript 2.x');
  });

  it('executes SuiteScript 2.x using fallback window.__nspRequire when window.require is not present on the page', async () => {
    delete (window as any).require;
    (window as any).__nspRequire = (names: string[], callback: Function) => {
      callback({ envType: 'SANDBOX' });
    };
    installPublicWriteRunner();

    const source = 'return new Promise((resolve) => { require(["N/runtime"], (runtime) => resolve(runtime.envType)); });';
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(result.data.value).toBe('SANDBOX');
  });

  it('falls back to REST SuiteQL fetch when RequireJS is missing on dashboard pages', async () => {
    delete (window as any).require;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        items: [{ id: '42', name: 'Test Item' }],
      }),
    });
    (window as any).fetch = fetchMock;
    installPublicWriteRunner();

    const operation = buildSuiteRunnerOperation('suiteql', 'SELECT id, name FROM item', NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(result.data.rows).toEqual([{ id: '42', name: 'Test Item' }]);
    expect(fetchMock).toHaveBeenCalledWith('/services/rest/query/v1/suiteql', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ q: 'SELECT id, name FROM item' }),
    }));
  });

  it('renders a warning notice and contextual hints when opened on a NetSuite Home dashboard page', () => {
    const container = document.createElement('div');
    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      suiteRunnerEnabled: true,
    });

    const homeWarning = Array.from(container.querySelectorAll('p.warning')).find((p) =>
      p.textContent?.includes('RequireJS is not loaded on NetSuite Home/Dashboard pages')
    );
    expect(homeWarning).toBeTruthy();

    const typeSelect = container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')!;
    typeSelect.value = 'suitescript2';
    typeSelect.dispatchEvent(new Event('change'));

    expect(container.textContent).toContain('SuiteScript 2.x is not available on NetSuite Home/Dashboard pages');

    const prepareModule = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-prepare-module"]')!;
    prepareModule.click();
    expect(container.textContent).toContain('Note: SuiteScript 2.x is not loaded on Home/Dashboard pages');
  });

  it('projects legacy write audit entries into the high-risk audit ledger', async () => {
    const timestamp = new Date().toISOString();
    browserMock.storage.local.get.mockResolvedValue({
      writeAuditLog: [
        {
          fieldId: 'memo',
          operation: 'bodyField',
          recordId: '123',
          recordType: 'salesorder',
          status: 'success',
          timestamp,
        },
      ],
    });

    const entries = await getHighRiskAuditLog();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      fieldId: 'memo',
      legacyWriteAuditKey: expect.stringContaining('bodyField'),
      operation: 'bodyField',
      recordId: '123',
      riskLevel: 'write',
      status: 'success',
    });
  });

  it('builds debug V2 audit inputs with a full payload hash and bounded execution summary', () => {
    const operation = buildSuiteRunnerOperation('suitescript2', 'return record.load({ type: "salesorder", id: 1 });', NETSUITE_URL);
    const entry = buildSuiteRunnerAuditEntry(operation, 'success', NETSUITE_URL, {
      codeHash: operation.codeHash,
      detectedApis: ['N/record'],
      elapsedMs: 4,
      executionType: 'suitescript2',
      kind: 'suiteRunner',
      mutationDetected: false,
      resultPreview: '{"id":"1"}',
      value: { id: '1' },
    });

    expect(entry).toMatchObject({
      actionId: 'suitescript2.execute',
      featureId: 'suite-runner-gated',
      operation: 'suitescript2Execute',
      result: expect.stringContaining('APIs=N/record'),
      riskLevel: 'debug',
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-created' },
        dryRun: false,
        payload: {
          hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/),
          marker: `suite-runner:suitescript2:${operation.codeHash}`,
        },
      },
      status: 'success',
      target: `suitescript2:${operation.codeHash}`,
      targetUrl: NETSUITE_URL,
    });
    const failedEntry = buildSuiteRunnerAuditEntry(
      operation,
      'error',
      `${NETSUITE_URL}?email=alice%40example.com`,
      undefined,
      'Customer alice@example.com failed',
    );
    expect(failedEntry.pageUrl).toBe(NETSUITE_URL);
    expect(failedEntry.result).toMatch(/errorHash=sha256:[a-f0-9]{64}/);
    expect(JSON.stringify(failedEntry)).not.toContain('alice');
  });
  it('prepares and executes a bounded read-only N/record console', async () => {
    expect(normalizeSuiteRunnerRecordType(' Customer ')).toBe('customer');
    expect(normalizeSuiteRunnerRecordType('customer; delete')).toBeUndefined();
    expect(normalizeSuiteRunnerRecordId(' 42 ')).toBe('42');
    expect(normalizeSuiteRunnerRecordId('0')).toBeUndefined();
    expect(() => buildSuiteRunnerRecordLoadSource('customer', '0')).toThrow('positive internal ID');

    const source = buildSuiteRunnerRecordLoadSource('customer', '42');
    expect(source).toContain("require(['N/record']");
    expect(source).toContain('fields.slice(0, 100)');
    expect(source).toContain('sublists.slice(0, 50)');

    const recordModule = {
      load: vi.fn(() => ({
        getFields: () => ['email', 'entityid'],
        getLineCount: ({ sublistId }: { sublistId: string }) => sublistId === 'item' ? 2 : 0,
        getSublists: () => ['item', 'addressbook'],
      })),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(recordModule.load).toHaveBeenCalledWith({ type: 'customer', id: 42, isDynamic: false });
    expect(result.data.value).toEqual({
      recordType: 'customer',
      recordId: 42,
      fieldCount: 2,
      fields: ['email', 'entityid'],
      requestedSublistValues: {},
      requestedValues: {},
      sublists: [{ id: 'addressbook', lineCount: 0 }, { id: 'item', lineCount: 2 }],
    });

    const container = document.createElement('div');
    const runOperation = vi.fn();
    renderSuiteRunnerGatedPanel(container, liveContext(container), { onRunOperation: runOperation, suiteRunnerEnabled: true });
    const recordType = container.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-type"]')!;
    const recordId = container.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-id"]')!;
    const prepare = container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-prepare-record"]')!;
    recordType.value = 'customer; delete';
    recordId.value = '0';
    prepare.click();
    expect(container.textContent).toContain('up to 25 valid field IDs');
    recordType.value = 'customer';
    recordId.value = '42';
    prepare.click();
    expect(container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')?.value).toBe('suitescript2');
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')?.value).toContain("require(['N/record']");
    expect(runOperation).not.toHaveBeenCalled();
  });  it('prepares an N module load without running it and rejects unsafe module IDs', () => {
    expect(normalizeSuiteRunnerModuleId(' N/query ')).toBe('N/query');
    expect(normalizeSuiteRunnerModuleId('require("N/query")')).toBeUndefined();
    expect(() => buildSuiteRunnerModuleLoadSource('N/query; delete')).toThrow('N/<module>');
    expect(buildSuiteRunnerModuleLoadSource('N/query')).toContain('require(["N/query"]');

    const runOperation = vi.fn();
    const container = document.createElement('div');
    renderSuiteRunnerGatedPanel(container, liveContext(container), { onRunOperation: runOperation, suiteRunnerEnabled: true });
    const moduleId = container.querySelector<HTMLInputElement>('[data-testid="suite-runner-module-id"]')!;
    moduleId.value = 'N/query';
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-prepare-module"]')!.click();

    expect(container.querySelector<HTMLSelectElement>('[data-testid="suite-runner-type"]')?.value).toBe('suitescript2');
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')?.value).toContain('require(["N/query"]');
    expect(runOperation).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Module-load snippet prepared');
  });
  it('runs a prepared N module load through the typed page bridge', async () => {
    const runtimeModule = {
      getCurrentScript: vi.fn(),
      version: '2026.2',
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/runtime') resolve(runtimeModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();

    const source = buildSuiteRunnerModuleLoadSource('N/runtime');
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(result.data).toMatchObject({
      detectedApis: [],
      executionType: 'suitescript2',
      kind: 'suiteRunner',
      mutationDetected: false,
      value: {
        exportKeys: ['getCurrentScript', 'version'],
        moduleId: 'N/runtime',
      },
    });
  });  it('loads only explicitly requested bounded record field values', async () => {
    expect(normalizeSuiteRunnerRecordFieldIds('entityid, email entityid')).toEqual(['entityid', 'email']);
    expect(normalizeSuiteRunnerSublistFields('item:quantity, item:amount item:quantity')).toEqual([{ sublistId: 'item', fieldId: 'quantity' }, { sublistId: 'item', fieldId: 'amount' }]);
    expect(normalizeSuiteRunnerSublistFields('item; delete')).toBeUndefined();
    expect(normalizeSuiteRunnerRecordFieldIds('entityid; delete')).toBeUndefined();
    expect(normalizeSuiteRunnerRecordFieldIds(Array.from({ length: 26 }, (_value, index) => `custfield_${index}`).join(','))).toBeUndefined();
    expect(() => buildSuiteRunnerRecordLoadSource('customer', '42', 'entityid; delete')).toThrow('field IDs');

    const recordModule = {
      load: vi.fn(() => ({
        getFields: () => ['email', 'entityid'],
        getLineCount: ({ sublistId }: { sublistId: string }) => sublistId === 'item' ? 21 : 0,
        getSublists: () => [],
        getSublistText: vi.fn(({ line }: { line: number }) => line === 0 ? '2 Units' : 'y'.repeat(501)),
        getSublistValue: vi.fn(({ line }: { line: number }) => line === 0 ? 2 : 3),
        getText: vi.fn(({ fieldId }: { fieldId: string }) => fieldId === 'entityid' ? 'Acme Corporation' : 'y'.repeat(501)),
        getValue: vi.fn(({ fieldId }: { fieldId: string }) => fieldId === 'entityid' ? 'Acme' : 'x'.repeat(501)),
      })),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const source = buildSuiteRunnerRecordLoadSource('customer', '42', 'entityid,email', 'item:quantity');
    const operation = buildSuiteRunnerOperation('suitescript2', source, NETSUITE_URL);
    const result = await requestPublicWriteRunner(operation as any);

    expect(result.ok).toBe(true);
    expect(recordModule.load).toHaveBeenCalledWith({ type: 'customer', id: 42, isDynamic: false });
    expect(recordModule.load.mock.results[0].value.getValue).toHaveBeenCalledTimes(2);
    expect(recordModule.load.mock.results[0].value.getText).toHaveBeenCalledTimes(2);
    expect(recordModule.load.mock.results[0].value.getSublistValue).toHaveBeenCalledTimes(20);
    expect(recordModule.load.mock.results[0].value.getSublistText).toHaveBeenCalledTimes(20);
    const sublistRead = result.data.value.requestedSublistValues['item.quantity'];
    expect(sublistRead).toMatchObject({ lineCount: 21, truncated: true });
    expect(sublistRead.values).toHaveLength(20);
    expect(sublistRead.values[0]).toEqual({ line: 1, value: 2, text: '2 Units', textTruncated: false, truncated: false });
    expect(sublistRead.values[1]).toEqual({ line: 2, value: 3, text: 'y'.repeat(500), textTruncated: true, truncated: false });
    expect(result.data.value.requestedValues).toEqual({
      entityid: { value: 'Acme', text: 'Acme Corporation', textTruncated: false, truncated: false },
      email: { value: 'x'.repeat(500), text: 'y'.repeat(500), textTruncated: true, truncated: true },
    });

    const container = document.createElement('div');
    renderSuiteRunnerGatedPanel(container, liveContext(container), { suiteRunnerEnabled: true });
    const fields = container.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-fields"]')!;
    fields.value = 'entityid,email';
    container.querySelector<HTMLInputElement>('[data-testid="suite-runner-record-id"]')!.value = '42';
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-prepare-record"]')!.click();
    expect(container.querySelector<HTMLTextAreaElement>('[data-testid="suite-runner-source"]')?.value).toContain('entityid');
  });  it('exports a completed SuiteRunner result locally without another runner operation', async () => {
    const runnerResult = {
      codeHash: buildSuiteRunnerOperation('suiteql', 'SELECT id, scriptid FROM script FETCH FIRST 10 ROWS ONLY', NETSUITE_URL).codeHash,
      columns: ['id'],
      detectedApis: ['N/query'],
      elapsedMs: 3,
      executionType: 'suiteql' as const,
      kind: 'suiteRunner' as const,
      mutationDetected: false,
      resultPreview: '[{"id":"1"}]',
      rows: [{ id: '1' }],
    };
    const exportData = buildSuiteRunnerResultExport(runnerResult);
    expect(exportData).toMatchObject({
      content: expect.stringContaining('"id": "1"'),
      filename: expect.stringContaining(`suite-runner-suiteql-${runnerResult.codeHash}`),
      mimeType: 'application/json;charset=utf-8',
    });
    const runOperation = vi.fn(async () => ({ ok: true as const, data: runnerResult }));
    const container = document.createElement('div');
    renderSuiteRunnerGatedPanel(container, liveContext(container), {
      onBeginAuditEntry: vi.fn(async (input) => ({ ...input, id: 'suite-runner-intent', status: 'intent-recorded' } as any)),
      onCompleteAuditEntry: vi.fn(async () => undefined),
      onRunOperation: runOperation,
      suiteRunnerEnabled: true,
    });
    expect(container.querySelector('[data-testid="suite-runner-confirmation"]')).toBeNull();
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-run"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-testid="suite-runner-download-result"]')).not.toBeNull());
    container.querySelector<HTMLButtonElement>('[data-testid="suite-runner-download-result"]')!.click();
    expect(downloadTextFile).toHaveBeenCalledWith(
      exportData.filename,
      exportData.content,
      exportData.mimeType,
      document,
    );
    expect(runOperation).toHaveBeenCalledOnce();
  });
});
