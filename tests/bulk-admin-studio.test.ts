// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BulkRecordOperationResult } from '../src/core/page-bridge/page-write-runner';
import { validateWriteOperation } from '../src/core/messaging/page-write-operations';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildBulkDeleteOperation,
  buildBulkExecutionManifest,
  buildBulkHighRiskAuditEntries,
  buildBulkSubmitFieldsOperation,
  completeBulkAudit,
  hashBulkExecutionManifest,
  parseBulkDeleteRows,
  parseBulkSubmitFieldsRows,
  renderBulkAdminStudioPanel,
  resetBulkExecutionLatchForDocument,
} from '../src/modules/bulk-admin-studio/module.entry';
import { bulkAdminStudioManifest } from '../src/modules/bulk-admin-studio/module.manifest';

const NETSUITE_URL = 'https://td3050000.app.netsuite.com/app/center/card.nl';
const TOO_MANY_BULK_FIELDS = Object.fromEntries(
  Array.from({ length: 101 }, (_, index) => [`custbody_bulk_field_${index}`, `value-${index}`]),
);
const FORGED_BULK_FIELD_MAP_CASES: Array<{
  afterValues: unknown;
  beforeValues: unknown;
  label: string;
}> = [
  { afterValues: {}, beforeValues: {}, label: 'empty maps' },
  {
    afterValues: { entity: 'After' },
    beforeValues: { memo: 'Before' },
    label: 'different field ids',
  },
  {
    afterValues: { 'bad-field': 'After' },
    beforeValues: { 'bad-field': 'Before' },
    label: 'invalid field ids',
  },
  {
    afterValues: { memo: 'After' },
    beforeValues: { memo: 42 },
    label: 'non-string values',
  },
  {
    afterValues: { memo: 'x'.repeat(10_001) },
    beforeValues: { memo: 'Before' },
    label: 'oversized values',
  },
  {
    afterValues: TOO_MANY_BULK_FIELDS,
    beforeValues: TOO_MANY_BULK_FIELDS,
    label: 'too many fields',
  },
  {
    afterValues: JSON.parse('{"__proto__":"After","memo":"After"}'),
    beforeValues: JSON.parse('{"__proto__":"Before","memo":"Before"}'),
    label: 'prototype-mutating field ids',
  },
];

function liveContext(container: HTMLElement): { scope: LifecycleScope; url: string } {
  if (!container.isConnected) document.body.append(container);
  return { scope: new LifecycleScope(), url: NETSUITE_URL };
}

const browserMock = vi.hoisted(() => ({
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

vi.mock('wxt/browser', () => ({ browser: browserMock }));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

let installedPublicWriteRunnerSource: string | undefined;

function installPublicWriteRunner(): void {
  installedPublicWriteRunnerSource = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
}

function requestPublicWriteRunner(operation: Record<string, unknown>): Promise<any> {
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

describe('bulk admin studio parity surface', () => {
  beforeEach(() => {
    resetBulkExecutionLatchForDocument(document);
    document.documentElement.innerHTML = '<head></head><body></body>';
    window.history.replaceState(null, '', '/app/center/card.nl');
    vi.unstubAllGlobals();
    delete (window as any).require;
    delete (window as any).nlapiLookupField;
    delete (window as any).nlapiSubmitField;
    delete (window as any).nlapiDeleteRecord;
    browserMock.storage.local.get.mockReset();
    browserMock.storage.local.set.mockReset();
    browserMock.storage.local.get.mockResolvedValue({});
    browserMock.storage.local.set.mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => undefined) },
    });
  });

  it('parses submit-field and marker-scoped delete rows and hashes execution manifests', () => {
    expect(bulkAdminStudioManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(bulkAdminStudioManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);
    const submitRows = parseBulkSubmitFieldsRows('123,memo,Before,After\n123,entity,456,789');
    const deleteRows = parseBulkDeleteRows('123,memo,NSP-UAT-20260523-bulk', 'memo', 'NSP-UAT-20260523-bulk');
    const submit = buildBulkSubmitFieldsOperation('salesorder', submitRows);
    const deletion = buildBulkDeleteOperation('salesorder', 'NSP-UAT-20260523-bulk', deleteRows);

    expect(submitRows).toEqual([{
      afterValues: { entity: '789', memo: 'After' },
      beforeValues: { entity: '456', memo: 'Before' },
      recordId: '123',
    }]);
    expect(deleteRows).toEqual([{ markerFieldId: 'memo', markerValue: 'NSP-UAT-20260523-bulk', recordId: '123' }]);
    expect(hashBulkExecutionManifest(submit.backupExport!)).toBe(submit.backupHash);
    expect(deletion.rows).toEqual(deleteRows);
    expect(submit).not.toHaveProperty('confirmation');
    expect(deletion).not.toHaveProperty('liveOverride');
  });

  it('renders in the owning panel document and derives audit role from embedded Classic', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<span id="spn_cRR_d1">Embedded Administrator</span>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const operation = buildBulkSubmitFieldsOperation(
      'salesorder',
      parseBulkSubmitFieldsRows('123,memo,Before,After'),
      { url: NETSUITE_URL },
    );

    const scope = new LifecycleScope();
    renderBulkAdminStudioPanel(container, {
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: NETSUITE_URL,
    }, { bulkAdminEnabled: true });

    expect(container.querySelector('[data-testid="bulk-admin-rows"]')?.ownerDocument)
      .toBe(panelDocument);
    expect(document.querySelector('[data-testid="bulk-admin-rows"]')).toBeNull();
    expect(buildBulkHighRiskAuditEntries(
      operation,
      'intent-recorded',
      NETSUITE_URL,
      undefined,
      undefined,
      contentDocument,
    )[0]?.role).toBe('Embedded Administrator');
    await scope.dispose();
  });

  it('rejects a dangerous CSV field id before a partially parsed batch can execute', async () => {
    const poisonedRows = '123,memo,Before memo,After memo\n123,__proto__,Before poison,After poison';
    expect(() => parseBulkSubmitFieldsRows(poisonedRows))
      .toThrow('valid NetSuite field internal id');

    const container = document.createElement('div');
    const beginAudit = vi.fn();
    const runOperation = vi.fn();
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: vi.fn(),
      onRunOperation: runOperation,
    });
    const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rows.value = poisonedRows;
    rows.dispatchEvent(new Event('input', { bubbles: true }));
    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;

    expect(execute.disabled).toBe(true);
    expect(container.textContent).toContain('valid NetSuite field internal id');
    execute.click();
    await flush();
    expect(beginAudit).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();
  });

  it('builds stable versioned manifests whose hashes distinguish dry-run from write', () => {
    const firstRows = [{
      afterValues: { memo: 'After', entity: '789' },
      beforeValues: { memo: 'Before', entity: '456' },
      recordId: '123',
    }];
    const reorderedRows = [{
      recordId: '123',
      beforeValues: { entity: '456', memo: 'Before' },
      afterValues: { entity: '789', memo: 'After' },
    }];
    const write = buildBulkSubmitFieldsOperation('salesorder', firstRows);
    const dryRun = buildBulkSubmitFieldsOperation('salesorder', reorderedRows, { dryRun: true });

    expect(buildBulkExecutionManifest(write)).toBe(buildBulkExecutionManifest({
      ...write,
      rows: reorderedRows,
    }));
    expect(JSON.parse(write.backupExport!)).toMatchObject({
      artifact: 'netsuite-powertoys-bulk-execution-manifest',
      dryRun: false,
      kind: 'bulkRecordSubmitFields',
      version: 1,
    });
    expect(JSON.parse(dryRun.backupExport!)).toMatchObject({ dryRun: true, version: 1 });
    expect(write.backupHash).not.toBe(dryRun.backupHash);
  });

  it('requires a canonical manifest for typed Bulk writes while allowing legacy dry-runs without one', () => {
    const rows = parseBulkSubmitFieldsRows('123,memo,Before,After');
    const write = buildBulkSubmitFieldsOperation('salesorder', rows, { url: NETSUITE_URL });
    const missingWriteManifest = { ...write } as Record<string, unknown>;
    delete missingWriteManifest.backupExport;
    delete missingWriteManifest.backupHash;
    expect(validateWriteOperation(missingWriteManifest)).toBe(false);

    const dryRun = buildBulkSubmitFieldsOperation('salesorder', rows, { dryRun: true, url: NETSUITE_URL });
    const legacyDryRun = { ...dryRun } as Record<string, unknown>;
    delete legacyDryRun.backupExport;
    delete legacyDryRun.backupHash;
    expect(validateWriteOperation(legacyDryRun)).toBe(true);
    const partialDryRunManifest = { ...dryRun } as Record<string, unknown>;
    delete partialDryRunManifest.backupHash;
    expect(validateWriteOperation(partialDryRunManifest)).toBe(false);

    expect(validateWriteOperation({ ...dryRun, dryRun: false })).toBe(false);
    const arbitraryManifest = JSON.stringify({ artifact: 'attacker-controlled' });
    expect(validateWriteOperation({
      ...write,
      backupExport: arbitraryManifest,
      backupHash: hashBulkExecutionManifest(arbitraryManifest),
    })).toBe(false);
  });

  it('rejects duplicate record ids in parsed deletes, both builders, and the typed bridge schema', () => {
    const duplicateDeleteRows = [
      { markerFieldId: 'memo', markerValue: 'NSP-UAT-bulk', recordId: '123' },
      { markerFieldId: 'memo', markerValue: 'NSP-UAT-bulk', recordId: '123' },
    ];
    const duplicateSubmitRows = [
      { afterValues: { memo: 'After 1' }, beforeValues: { memo: 'Before 1' }, recordId: '123' },
      { afterValues: { memo: 'After 2' }, beforeValues: { memo: 'Before 2' }, recordId: '123' },
    ];
    expect(() => parseBulkDeleteRows('123,memo,NSP-UAT-bulk\n123,memo,NSP-UAT-bulk'))
      .toThrow('Duplicate record id 123');
    expect(() => buildBulkDeleteOperation('customrecord_nsp_uat', 'NSP-UAT-bulk', duplicateDeleteRows))
      .toThrow('Duplicate record id 123');
    expect(() => buildBulkSubmitFieldsOperation('customrecord_nsp_uat', duplicateSubmitRows))
      .toThrow('Duplicate record id 123');
    expect(validateWriteOperation({
      dryRun: false,
      kind: 'bulkRecordDelete',
      recordType: 'customrecord_nsp_uat',
      rows: duplicateDeleteRows,
      stopOnError: true,
      url: NETSUITE_URL,
    })).toBe(false);
  });

  it.each(FORGED_BULK_FIELD_MAP_CASES)(
    'rejects bulk submitFields $label in the typed bridge schema',
    ({ afterValues, beforeValues }) => {
      expect(validateWriteOperation({
        dryRun: false,
        kind: 'bulkRecordSubmitFields',
        recordType: 'customrecord_nsp_uat',
        rows: [{ afterValues, beforeValues, recordId: '123' }],
        stopOnError: true,
        url: NETSUITE_URL,
      })).toBe(false);
    },
  );

  it('disables Bulk execution before audit when delete input repeats a record id', () => {
    const container = document.createElement('div');
    const beginAudit = vi.fn();
    const runOperation = vi.fn();
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: vi.fn(),
      onRunOperation: runOperation,
    });
    const mode = container.querySelector<HTMLSelectElement>('[data-testid="bulk-admin-mode"]')!;
    mode.value = 'delete';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rows.value = '123,memo,NSP-UAT-bulk\n123,memo,NSP-UAT-bulk';
    rows.dispatchEvent(new Event('input', { bubbles: true }));

    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(execute.disabled).toBe(true);
    expect(container.textContent).toContain('Duplicate record id 123');
    execute.click();
    expect(beginAudit).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();
  });

  it.each([
    {
      configure(container: HTMLElement) {
        const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
        rows.value = 'not-numeric,memo,Before,After';
        rows.dispatchEvent(new Event('input', { bubbles: true }));
      },
      label: 'non-numeric record id',
    },
    {
      configure(container: HTMLElement) {
        const recordType = container.querySelector<HTMLInputElement>('[data-testid="bulk-admin-record-type"]')!;
        recordType.value = '../salesorder';
        recordType.dispatchEvent(new Event('input', { bubbles: true }));
      },
      label: 'invalid record type',
    },
    {
      configure(container: HTMLElement) {
        const mode = container.querySelector<HTMLSelectElement>('[data-testid="bulk-admin-mode"]')!;
        mode.value = 'delete';
        mode.dispatchEvent(new Event('change', { bubbles: true }));
        const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
        rows.value = '123,bad-field,NSP-UAT-marker';
        rows.dispatchEvent(new Event('input', { bubbles: true }));
      },
      label: 'invalid delete marker field id',
    },
    {
      configure(container: HTMLElement) {
        const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
        rows.value = Array.from(
          { length: 101 },
          (_, index) => `${index + 1},memo,Before ${index + 1},After ${index + 1}`,
        ).join('\n');
        rows.dispatchEvent(new Event('input', { bubbles: true }));
      },
      label: 'more than 100 rows',
    },
    {
      configure(container: HTMLElement) {
        const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
        rows.value = `123,memo,Before,${'x'.repeat(10_001)}`;
        rows.dispatchEvent(new Event('input', { bubbles: true }));
      },
      label: 'oversized field value',
    },
  ])('blocks a locally invalid Bulk payload with $label before audit or runner dispatch', async ({ configure }) => {
    const container = document.createElement('div');
    const beginAudit = vi.fn();
    const runOperation = vi.fn();
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: vi.fn(),
      onRunOperation: runOperation,
    });

    configure(container);
    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    const dryRun = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!;
    expect(execute.disabled).toBe(true);
    expect(dryRun.disabled).toBe(true);
    expect(container.textContent).toContain('local typed operation contract');
    execute.click();
    dryRun.click();
    await flush();
    expect(beginAudit).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();

    const mode = container.querySelector<HTMLSelectElement>('[data-testid="bulk-admin-mode"]')!;
    mode.value = 'submitFields';
    mode.dispatchEvent(new Event('change', { bubbles: true }));
    const recordType = container.querySelector<HTMLInputElement>('[data-testid="bulk-admin-record-type"]')!;
    recordType.value = 'customrecord_nsp_uat';
    recordType.dispatchEvent(new Event('input', { bubbles: true }));
    const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rows.value = '123,memo,Before memo,After memo';
    rows.dispatchEvent(new Event('input', { bubbles: true }));
    expect(execute.disabled).toBe(false);
    expect(dryRun.disabled).toBe(false);
    expect(beginAudit).not.toHaveBeenCalled();
    expect(runOperation).not.toHaveBeenCalled();
  });

  it('respects an explicit module disable without exposing a legacy Power Mode gate', () => {
    const container = document.createElement('div');

    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
    });

    expect(container.querySelector('[data-testid="bulk-admin-execute"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Power Mode required');

    renderBulkAdminStudioPanel(container, liveContext(container), { bulkAdminEnabled: false });
    expect(container.textContent).toContain('Bulk Admin Studio module disabled');
    expect(container.querySelector('[data-testid="bulk-admin-execute"]')).toBeNull();
  });

  it('executes directly with internal continuity while dry-run and manifest export remain optional', async () => {
    const container = document.createElement('div');
    const events: string[] = [];
    const runOperation = vi.fn(async (operation: any) => {
      events.push('run');
      return ({
      ok: true as const,
      data: {
        backupHash: operation.backupHash,
        dryRun: operation.dryRun,
        errorCount: 0,
        kind: operation.kind,
        recordType: operation.recordType,
        rowCount: 1,
        rows: [{
          afterValues: { memo: 'After memo' },
          beforeValues: { memo: 'Before memo' },
          capabilityPath: '2.x' as const,
          recordId: '123',
          status: operation.dryRun ? 'dryRun' as const : 'success' as const,
        }],
        stoppedOnError: false,
        successCount: 1,
        unknownCount: 0,
      } satisfies BulkRecordOperationResult,
      });
    });
    const beginAudit = vi.fn(async () => {
      events.push('begin');
      return [{ id: 'bulk-intent', status: 'intent-recorded' } as any];
    });
    const completeAudit = vi.fn(async () => {
      events.push('complete');
    });

    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: completeAudit,
      onRunOperation: runOperation,
    });

    const dryRun = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!;
    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(container.querySelector('[data-testid="bulk-admin-confirmation"]')).toBeNull();
    expect(container.querySelector('[data-testid="bulk-admin-backup-ack"]')).toBeNull();
    expect(dryRun.disabled).toBe(false);
    expect(execute.disabled).toBe(false);

    execute.click();
    await flush();
    await flush();

    expect(runOperation).toHaveBeenCalledTimes(1);
    expect(runOperation.mock.calls[0][0]).toMatchObject({ dryRun: false, kind: 'bulkRecordSubmitFields' });
    expect(runOperation.mock.calls[0][0]).not.toHaveProperty('confirmation');
    expect(beginAudit).toHaveBeenCalledTimes(1);
    expect(completeAudit).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['begin', 'run', 'complete']);
    expect(execute.disabled).toBe(false);

    dryRun.click();
    await flush();
    await flush();
    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-copy-backup"]')!.click();
    await flush();
    expect(execute.disabled).toBe(false);
    expect(runOperation).toHaveBeenCalledTimes(2);
    expect(runOperation.mock.calls[1][0]).toMatchObject({ dryRun: true, kind: 'bulkRecordSubmitFields' });
    expect(beginAudit).toHaveBeenCalledTimes(2);
    expect(completeAudit).toHaveBeenCalledTimes(2);
    expect(events).toEqual(['begin', 'run', 'complete', 'begin', 'run', 'complete']);
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining('netsuite-powertoys-bulk-execution-manifest'));
  });

  it('keeps optional dry-run and export without a phrase or legacy mode', async () => {
    const container = document.createElement('div');
    const runOperation = vi.fn(async (operation: any) => ({
      ok: true as const,
      data: {
        backupHash: operation.backupHash,
        dryRun: operation.dryRun,
        errorCount: 0,
        kind: operation.kind,
        recordType: operation.recordType,
        rowCount: 1,
        rows: [{
          afterValues: { memo: 'After memo' },
          beforeValues: { memo: 'Before memo' },
          capabilityPath: '2.x' as const,
          recordId: '123',
          status: operation.dryRun ? 'dryRun' as const : 'success' as const,
        }],
        stoppedOnError: false,
        successCount: 1,
        unknownCount: 0,
      } satisfies BulkRecordOperationResult,
    }));
    const beginAudit = vi.fn(async () => [{ id: 'bulk-intent', status: 'intent-recorded' } as any]);
    const completeAudit = vi.fn(async () => undefined);

    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: completeAudit,
      onRunOperation: runOperation,
    });

    const dryRun = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!;
    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(container.querySelector('[data-testid="bulk-admin-confirmation"]')).toBeNull();
    expect(dryRun.disabled).toBe(false);
    expect(execute.disabled).toBe(false);

    dryRun.click();
    await flush();
    await flush();

    expect(runOperation).toHaveBeenCalledWith(expect.objectContaining({
      dryRun: true,
      kind: 'bulkRecordSubmitFields',
    }), 15000);
    expect(runOperation).toHaveBeenCalledWith(expect.not.objectContaining({ confirmation: expect.anything() }), 15000);

    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-copy-backup"]')!.click();
    await flush();
    expect(execute.disabled).toBe(false);

    execute.click();
    await flush();
    await flush();

    expect(runOperation).toHaveBeenCalledWith(expect.objectContaining({
      dryRun: false,
      kind: 'bulkRecordSubmitFields',
    }), 20000);
    expect(beginAudit).toHaveBeenCalledTimes(2);
    expect(completeAudit).toHaveBeenCalledTimes(2);
  });

  it('does not start a bulk dry-run when its durable intents cannot be stored', async () => {
    const container = document.createElement('div');
    const runOperation = vi.fn();
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(async () => { throw new Error('audit unavailable'); }),
      onCompleteAuditEntries: vi.fn(async () => undefined),
      onRunOperation: runOperation,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!.click();
    await flush();

    expect(runOperation).not.toHaveBeenCalled();
    expect(container.textContent).toContain('audit intent could not be recorded');
  });

  it('cancels a dry-run when rows change while intent storage is pending', async () => {
    const container = document.createElement('div');
    const runOperation = vi.fn();
    let releaseIntent: (() => void) | undefined;
    const completeAudit = vi.fn(async () => undefined);
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(() => new Promise<any[]>((resolve) => {
        releaseIntent = () => resolve([{ id: 'bulk-intent', status: 'intent-recorded' }]);
      })),
      onCompleteAuditEntries: completeAudit,
      onRunOperation: runOperation,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!.click();
    await vi.waitFor(() => expect(releaseIntent).toEqual(expect.any(Function)));
    const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rows.value = '456,memo,Before,After';
    rows.dispatchEvent(new Event('input', { bubbles: true }));
    releaseIntent!();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

    expect(runOperation).not.toHaveBeenCalled();
    expect((completeAudit.mock.calls as unknown as any[][])[0]?.[5]).toBe('cancelled');
    expect(container.textContent).toContain('Dry-run cancelled');
  });

  it.each(['metadata', 'record IDs', 'counters'] as const)(
    'rejects a bulk response with mismatched %s before success audit or rendering',
    async (mismatch) => {
      const container = document.createElement('div');
      const completeAudit = vi.fn(async () => undefined);
      const runOperation = vi.fn(async (operation: any) => {
        const data: BulkRecordOperationResult = {
          backupHash: mismatch === 'metadata' ? 'tampered-backup-hash' : operation.backupHash,
          dryRun: operation.dryRun,
          errorCount: 0,
          kind: operation.kind,
          recordType: operation.recordType,
          rowCount: 1,
          rows: [{
            afterValues: { memo: 'After memo' },
            beforeValues: { memo: 'Before memo' },
            capabilityPath: '2.x',
            recordId: mismatch === 'record IDs' ? '999' : '123',
            status: 'dryRun',
          }],
          stoppedOnError: false,
          successCount: mismatch === 'counters' ? 0 : 1,
          unknownCount: 0,
        };
        return { data, ok: true as const };
      });

      renderBulkAdminStudioPanel(container, liveContext(container), {
        bulkAdminEnabled: true,
        onBeginAuditEntries: vi.fn(async () => [{ id: 'bulk-intent', status: 'intent-recorded' } as any]),
        onCompleteAuditEntries: completeAudit,
        onRunOperation: runOperation,
      });

      container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!.click();
      await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

      expect(completeAudit).toHaveBeenCalledWith(
        expect.any(Array),
        expect.objectContaining({ dryRun: true }),
        expect.any(String),
        undefined,
        'Unexpected bulk dry-run result.',
        'error',
      );
      expect(container.textContent).not.toContain('Dry-run result');
    },
  );

  it.each([
    {
      expectedStatus: 'error',
      label: 'missing response',
      result: undefined,
    },
    {
      expectedStatus: 'timeout',
      label: 'timeout response',
      result: { error: 'Page write operation timed out after 15000ms.', ok: false as const },
    },
  ])(
    'keeps a dry-run $label effect-free without an unknown-outcome latch',
    async ({ expectedStatus, result }) => {
      const container = document.createElement('div');
      const completeAudit = vi.fn(async () => undefined);
      const runOperation = vi.fn(async () => result);
      renderBulkAdminStudioPanel(container, liveContext(container), {
        bulkAdminEnabled: true,
        onBeginAuditEntries: vi.fn(async () => [{ id: 'bulk-intent', status: 'intent-recorded' } as any]),
        onCompleteAuditEntries: completeAudit,
        onRunOperation: runOperation as any,
      });

      container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!.click();
      await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());

      expect((completeAudit.mock.calls as unknown as any[][])[0]?.[5]).toBe(expectedStatus);
      expect((completeAudit.mock.calls as unknown as any[][])[0]?.[5]).not.toBe('delegated-unobservable');
      expect(container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.disabled).toBe(false);
    },
  );

  it.each([
    {
      expectedStatus: 'delegated-unobservable',
      label: 'missing bridge envelope',
      result: undefined,
    },
    {
      expectedStatus: 'timeout',
      label: 'bridge timeout',
      result: { error: 'Page write operation timed out after 20000ms.', ok: false as const },
    },
    {
      expectedStatus: 'delegated-unobservable',
      label: 'unexpected bridge response',
      result: { data: {}, ok: true as const },
    },
  ])(
    'latches a non-dry-run $label and prevents a blind second execution',
    async ({ expectedStatus, result }) => {
      const container = document.createElement('div');
      const beginAudit = vi.fn(async () => [{ id: 'bulk-intent', status: 'intent-recorded' } as any]);
      const completeAudit = vi.fn(async () => undefined);
      const runOperation = vi.fn(async () => result);
      renderBulkAdminStudioPanel(container, liveContext(container), {
        bulkAdminEnabled: true,
        onBeginAuditEntries: beginAudit,
        onCompleteAuditEntries: completeAudit,
        onRunOperation: runOperation as any,
      });

      const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
      const dryRun = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!;
      const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
      const originalRows = rows.value;
      execute.click();
      await vi.waitFor(() => expect(container.textContent).toContain('outcome is unknown'));

      expect(runOperation).toHaveBeenCalledTimes(1);
      expect(beginAudit).toHaveBeenCalledTimes(1);
      expect((completeAudit.mock.calls as unknown as any[][])[0]?.[5]).toBe(expectedStatus);
      expect(execute.disabled).toBe(true);
      expect(dryRun.disabled).toBe(false);

      execute.click();
      await flush();
      expect(runOperation).toHaveBeenCalledTimes(1);
      expect(beginAudit).toHaveBeenCalledTimes(1);

      rows.value = '456,memo,Before,After';
      rows.dispatchEvent(new Event('input', { bubbles: true }));
      expect(execute.disabled).toBe(false);

      rows.value = originalRows;
      rows.dispatchEvent(new Event('input', { bubbles: true }));
      expect(execute.disabled).toBe(true);
      execute.click();
      await flush();
      expect(runOperation).toHaveBeenCalledTimes(1);
      expect(beginAudit).toHaveBeenCalledTimes(1);
    },
  );

  it('latches a valid typed unknown execution result and does not present it as a failed row', async () => {
    const container = document.createElement('div');
    const completeAudit = vi.fn(async () => undefined);
    const runOperation = vi.fn(async (operation: any) => ({
      data: {
        backupHash: operation.backupHash,
        dryRun: false,
        errorCount: 0,
        kind: operation.kind,
        recordType: operation.recordType,
        rowCount: operation.rows.length,
        rows: [{
          afterValues: operation.rows[0].afterValues,
          beforeValues: operation.rows[0].beforeValues,
          capabilityPath: '2.x' as const,
          recordId: operation.rows[0].recordId,
          status: 'unknown' as const,
        }],
        stoppedOnError: false,
        successCount: 0,
        unknownCount: 1,
      } satisfies BulkRecordOperationResult,
      ok: true as const,
    }));
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(async () => [
        { id: 'bulk-intent-123', status: 'intent-recorded' } as any,
        { id: 'bulk-intent-456', status: 'intent-recorded' } as any,
      ]),
      onCompleteAuditEntries: completeAudit,
      onRunOperation: runOperation,
    });
    const rows = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rows.value = '123,memo,Before 123,After 123\n456,memo,Before 456,After 456';
    rows.dispatchEvent(new Event('input', { bubbles: true }));
    const stopOnError = container.querySelector<HTMLInputElement>('[data-testid="bulk-admin-stop-on-error"]')!;
    stopOnError.checked = false;
    stopOnError.dispatchEvent(new Event('change', { bubbles: true }));
    const execute = container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;

    execute.click();
    await vi.waitFor(() => expect(container.textContent).toContain('outcome is unknown'));

    expect(runOperation).toHaveBeenCalledOnce();
    expect((completeAudit.mock.calls as unknown as any[][])[0]?.[5]).toBe('delegated-unobservable');
    expect(container.textContent).toContain('1 unknown outcome(s)');
    expect(container.textContent).not.toContain('Bulk row failed');
    expect(execute.disabled).toBe(true);
    execute.click();
    await flush();
    expect(runOperation).toHaveBeenCalledOnce();
  });

  it('keeps unresolved execution fingerprints across panel close and reopen in the same document', async () => {
    const runOperation = vi.fn(async (operation: any) => {
      const firstRow = operation.rows[0];
      const unknown = firstRow.recordId === '123';
      return {
        data: {
          backupHash: operation.backupHash,
          dryRun: false,
          errorCount: 0,
          kind: operation.kind,
          recordType: operation.recordType,
          rowCount: operation.rows.length,
          rows: operation.rows.map((row: any, index: number) => ({
            afterValues: row.afterValues,
            beforeValues: row.beforeValues,
            capabilityPath: '2.x' as const,
            recordId: row.recordId,
            status: unknown && index === 0 ? 'unknown' as const : 'success' as const,
          })).slice(0, unknown ? 1 : operation.rows.length),
          stoppedOnError: false,
          successCount: unknown ? 0 : operation.rows.length,
          unknownCount: unknown ? 1 : 0,
        } satisfies BulkRecordOperationResult,
        ok: true as const,
      };
    });
    const panelOptions = {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(async (operation: any) => operation.rows.map((row: any) => ({
        id: `bulk-intent-${row.recordId}`,
        status: 'intent-recorded',
      } as any))),
      onCompleteAuditEntries: vi.fn(async () => undefined),
      onRunOperation: runOperation,
    };

    const containerA = document.createElement('div');
    renderBulkAdminStudioPanel(containerA, liveContext(containerA), panelOptions);
    containerA.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.click();
    await vi.waitFor(() => expect(containerA.textContent).toContain('outcome is unknown'));
    expect(runOperation).toHaveBeenCalledTimes(1);
    containerA.remove();

    const containerB = document.createElement('div');
    renderBulkAdminStudioPanel(containerB, liveContext(containerB), panelOptions);
    const rowsB = containerB.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rowsB.value = '456,memo,Before memo,After memo';
    rowsB.dispatchEvent(new Event('input', { bubbles: true }));
    const executeB = containerB.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(executeB.disabled).toBe(false);
    executeB.click();
    await vi.waitFor(() => expect(containerB.textContent).toContain('Execution result'));
    expect(runOperation).toHaveBeenCalledTimes(2);
    containerB.remove();

    const containerAReopened = document.createElement('div');
    renderBulkAdminStudioPanel(containerAReopened, liveContext(containerAReopened), panelOptions);
    const executeAReopened = containerAReopened.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(executeAReopened.disabled).toBe(true);
    expect(containerAReopened.textContent).toContain('previous execution outcome is unknown');
    executeAReopened.click();
    await flush();
    expect(runOperation).toHaveBeenCalledTimes(2);
  });

  it('atomically reserves an executing fingerprint across panel remounts and releases it after a known outcome', async () => {
    let releaseRunner: (() => void) | undefined;
    let dispatchedOperation: any;
    const runOperation = vi.fn((operation: any) => new Promise<any>((resolve) => {
      dispatchedOperation = operation;
      releaseRunner = () => resolve({
        data: {
          backupHash: operation.backupHash,
          dryRun: false,
          errorCount: 0,
          kind: operation.kind,
          recordType: operation.recordType,
          rowCount: 1,
          rows: [{
            afterValues: operation.rows[0].afterValues,
            beforeValues: operation.rows[0].beforeValues,
            capabilityPath: '2.x',
            recordId: operation.rows[0].recordId,
            status: 'success',
          }],
          stoppedOnError: false,
          successCount: 1,
          unknownCount: 0,
        },
        ok: true,
      });
    }));
    const beginAudit = vi.fn(async () => [{ id: 'bulk-intent-123', status: 'intent-recorded' } as any]);
    const completeAudit = vi.fn(async () => undefined);
    const panelOptions = {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: completeAudit,
      onRunOperation: runOperation,
    };

    const firstPanel = document.createElement('div');
    renderBulkAdminStudioPanel(firstPanel, liveContext(firstPanel), panelOptions);
    firstPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.click();
    await vi.waitFor(() => expect(runOperation).toHaveBeenCalledOnce());
    expect(dispatchedOperation.rows[0].recordId).toBe('123');
    firstPanel.remove();

    const duplicatePanel = document.createElement('div');
    renderBulkAdminStudioPanel(duplicatePanel, liveContext(duplicatePanel), panelOptions);
    const duplicateExecute = duplicatePanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(duplicateExecute.disabled).toBe(true);
    expect(duplicatePanel.textContent).toContain('already executing in another panel');
    duplicateExecute.click();
    await flush();
    expect(beginAudit).toHaveBeenCalledOnce();
    expect(runOperation).toHaveBeenCalledOnce();

    const differentPanel = document.createElement('div');
    renderBulkAdminStudioPanel(differentPanel, liveContext(differentPanel), panelOptions);
    const differentRows = differentPanel.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    differentRows.value = '456,memo,Before memo,After memo';
    differentRows.dispatchEvent(new Event('input', { bubbles: true }));
    expect(differentPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.disabled).toBe(false);

    releaseRunner!();
    await vi.waitFor(() => expect(completeAudit).toHaveBeenCalledOnce());
    const releasedPanel = document.createElement('div');
    renderBulkAdminStudioPanel(releasedPanel, liveContext(releasedPanel), panelOptions);
    expect(releasedPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.disabled).toBe(false);
  });

  it('releases a shared execution reservation when audit intent creation fails before dispatch', async () => {
    const beginAudit = vi.fn()
      .mockRejectedValueOnce(new Error('audit storage unavailable'))
      .mockResolvedValueOnce([{ id: 'bulk-intent-123', status: 'intent-recorded' } as any]);
    const runOperation = vi.fn(async (operation: any) => ({
      data: {
        backupHash: operation.backupHash,
        dryRun: false,
        errorCount: 0,
        kind: operation.kind,
        recordType: operation.recordType,
        rowCount: 1,
        rows: [{
          afterValues: operation.rows[0].afterValues,
          beforeValues: operation.rows[0].beforeValues,
          capabilityPath: '2.x' as const,
          recordId: operation.rows[0].recordId,
          status: 'success' as const,
        }],
        stoppedOnError: false,
        successCount: 1,
        unknownCount: 0,
      },
      ok: true as const,
    }));
    const panelOptions = {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: vi.fn(async () => undefined),
      onRunOperation: runOperation,
    };

    const failedPanel = document.createElement('div');
    renderBulkAdminStudioPanel(failedPanel, liveContext(failedPanel), panelOptions);
    failedPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.click();
    await vi.waitFor(() => expect(failedPanel.textContent).toContain('local audit intent could not be recorded'));
    expect(runOperation).not.toHaveBeenCalled();
    failedPanel.remove();

    const retryPanel = document.createElement('div');
    renderBulkAdminStudioPanel(retryPanel, liveContext(retryPanel), panelOptions);
    const retryExecute = retryPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(retryExecute.disabled).toBe(false);
    retryExecute.click();
    await vi.waitFor(() => expect(runOperation).toHaveBeenCalledOnce());
    expect(beginAudit).toHaveBeenCalledTimes(2);
  });

  it('fails closed when the per-document execution registry reaches its bound', async () => {
    const runOperation = vi.fn(() => new Promise<any>(() => undefined));
    const beginAudit = vi.fn(async (operation: any) => [{
      id: `bulk-intent-${operation.rows[0].recordId}`,
      status: 'intent-recorded',
    } as any]);
    const panelOptions = {
      bulkAdminEnabled: true,
      onBeginAuditEntries: beginAudit,
      onCompleteAuditEntries: vi.fn(async () => undefined),
      onRunOperation: runOperation,
    };

    for (let index = 0; index < 32; index += 1) {
      const panel = document.createElement('div');
      renderBulkAdminStudioPanel(panel, liveContext(panel), panelOptions);
      const rows = panel.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
      rows.value = `${1000 + index},memo,Before,After`;
      rows.dispatchEvent(new Event('input', { bubbles: true }));
      panel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.click();
      await vi.waitFor(() => expect(runOperation).toHaveBeenCalledTimes(index + 1));
      panel.remove();
    }

    const overflowPanel = document.createElement('div');
    renderBulkAdminStudioPanel(overflowPanel, liveContext(overflowPanel), panelOptions);
    const overflowRows = overflowPanel.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    overflowRows.value = '2000,memo,Before,After';
    overflowRows.dispatchEvent(new Event('input', { bubbles: true }));
    const overflowExecute = overflowPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!;
    expect(overflowExecute.disabled).toBe(false);
    overflowExecute.click();
    await flush();

    expect(beginAudit).toHaveBeenCalledTimes(32);
    expect(runOperation).toHaveBeenCalledTimes(32);
    expect(overflowExecute.disabled).toBe(true);
    expect(overflowPanel.textContent).toContain('previous execution outcome is unknown');

    const failClosedPanel = document.createElement('div');
    renderBulkAdminStudioPanel(failClosedPanel, liveContext(failClosedPanel), panelOptions);
    expect(failClosedPanel.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.disabled).toBe(true);
  });

  it('reports an optional manifest-copy failure without blocking execution', async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValueOnce(new Error('clipboard denied'));
    const container = document.createElement('div');
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(),
      onCompleteAuditEntries: vi.fn(),
      onRunOperation: vi.fn(),
    });

    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-copy-backup"]')!.click();
    await flush();

    expect(container.querySelector('[data-testid="bulk-admin-backup-ack"]')).toBeNull();
    expect(container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-execute"]')!.disabled).toBe(false);
    expect(container.textContent).toContain('was not copied');
  });

  it('builds one high-risk audit entry per bulk row', () => {
    const rows = parseBulkSubmitFieldsRows('123,memo,Before,After\n456,memo,Old,New');
    const operation = buildBulkSubmitFieldsOperation('salesorder', rows);
    const result: BulkRecordOperationResult = {
      backupHash: operation.backupHash ?? '',
      dryRun: false,
      errorCount: 1,
      kind: 'bulkRecordSubmitFields',
      recordType: 'salesorder',
      rowCount: 2,
      rows: [
        { afterValues: { memo: 'After' }, beforeValues: { memo: 'Before' }, capabilityPath: '2.x', recordId: '123', status: 'success' },
        { afterValues: { memo: 'New' }, beforeValues: { memo: 'Old' }, capabilityPath: '2.x', error: 'stale', recordId: '456', status: 'error' },
      ],
      stoppedOnError: false,
      successCount: 1,
      unknownCount: 0,
    };

    const entries = buildBulkHighRiskAuditEntries(operation, 'success', NETSUITE_URL, result);

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      actionId: 'bulkRecordSubmitFields.row',
      featureId: 'bulk-admin-studio',
      operation: 'bulkRecordSubmitFields',
      riskLevel: 'write',
      safeguards: {
        backup: { hash: 'not-applicable', state: 'not-created' },
        dryRun: false,
        payload: { marker: expect.stringMatching(/^bulk-row:/) },
      },
      status: 'success',
      target: expect.stringMatching(/^bulk-row:[a-f0-9]{32}$/),
      targetUrl: NETSUITE_URL,
    });
    expect(entries[0].safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(entries[0]).not.toHaveProperty('confirmationPhrase');
    expect(entries[1]).toMatchObject({
      result: expect.stringMatching(/^Bulk row failed; errorHash=sha256:[a-f0-9]{64}$/),
      status: 'error',
      target: expect.stringMatching(/^bulk-row:[a-f0-9]{32}$/),
    });
    expect(JSON.stringify(entries)).not.toContain('stale');

    const unobservableEntries = buildBulkHighRiskAuditEntries(
      operation,
      'delegated-unobservable',
      NETSUITE_URL,
      undefined,
      'transport disconnected after dispatch',
    );
    expect(unobservableEntries.map((entry) => entry.status)).toEqual([
      'delegated-unobservable',
      'delegated-unobservable',
    ]);
    expect(unobservableEntries.every((entry) =>
      entry.result?.includes('runner outcome is unobservable'),
    )).toBe(true);
    expect(JSON.stringify(unobservableEntries)).not.toContain('Bulk row failed');

    const timeoutEntries = buildBulkHighRiskAuditEntries(
      operation,
      'timeout',
      NETSUITE_URL,
      undefined,
      'Page write operation timed out after 20000ms.',
    );
    expect(timeoutEntries.map((entry) => entry.status)).toEqual(['timeout', 'timeout']);
    expect(timeoutEntries.every((entry) =>
      entry.result?.includes('runner outcome is unobservable'),
    )).toBe(true);
    expect(JSON.stringify(timeoutEntries)).not.toContain('Bulk row failed');

    const typedUnknownResult: BulkRecordOperationResult = {
      ...result,
      errorCount: 0,
      rows: [{
        afterValues: { memo: 'After' },
        beforeValues: { memo: 'Before' },
        capabilityPath: '2.x',
        recordId: '123',
        status: 'unknown',
      }],
      stoppedOnError: false,
      successCount: 0,
      unknownCount: 1,
    };
    const typedUnknownEntries = buildBulkHighRiskAuditEntries(
      operation,
      'delegated-unobservable',
      NETSUITE_URL,
      typedUnknownResult,
    );
    expect(typedUnknownEntries.map((entry) => entry.status)).toEqual([
      'delegated-unobservable',
      'cancelled',
    ]);
    expect(typedUnknownEntries[0]?.result).toContain('runner outcome is unobservable');
    expect(typedUnknownEntries[1]?.result).toContain('unknown outcome');
    expect(JSON.stringify(typedUnknownEntries)).not.toContain('Bulk row failed');

    const dryRunErrorEntries = buildBulkHighRiskAuditEntries(
      { ...operation, dryRun: true },
      'error',
      NETSUITE_URL,
      undefined,
      'Unexpected bulk dry-run result.',
    );
    expect(dryRunErrorEntries.map((entry) => entry.status)).toEqual(['error', 'error']);
    expect(JSON.stringify(dryRunErrorEntries)).not.toContain('delegated-unobservable');

    expect(buildBulkHighRiskAuditEntries(
      { ...operation, dryRun: true },
      'success',
      NETSUITE_URL,
      { ...result, dryRun: true, rows: result.rows.map((row) => ({ ...row, status: row.status === 'success' ? 'dryRun' : row.status })) },
    )[0]?.safeguards.backup).toEqual({ hash: 'not-applicable', state: 'not-created' });
  });

  it('attempts every Bulk audit completion before surfacing an aggregate failure', async () => {
    const operation = buildBulkSubmitFieldsOperation(
      'salesorder',
      parseBulkSubmitFieldsRows([
        '123,memo,Before 123,After 123',
        '456,memo,Before 456,After 456',
        '789,memo,Before 789,After 789',
      ].join('\n')),
    );
    const result: BulkRecordOperationResult = {
      backupHash: operation.backupHash ?? '',
      dryRun: false,
      errorCount: 0,
      kind: 'bulkRecordSubmitFields',
      recordType: 'salesorder',
      rowCount: 3,
      rows: operation.rows.map((row) => ({
        afterValues: 'afterValues' in row ? row.afterValues : {},
        beforeValues: 'beforeValues' in row ? row.beforeValues : {},
        capabilityPath: '2.x' as const,
        recordId: row.recordId,
        status: 'success' as const,
      })),
      stoppedOnError: false,
      successCount: 3,
      unknownCount: 0,
    };
    const intents = operation.rows.map((row) => ({
      id: `bulk-intent-${row.recordId}`,
      status: 'intent-recorded',
    } as any));
    const completeAction = vi.fn(async (intent: any) => {
      if (intent.id === 'bulk-intent-456') throw new Error('middle ledger write failed');
      return { ...intent, status: 'success' };
    });

    await expect(completeBulkAudit(
      intents,
      operation,
      NETSUITE_URL,
      result,
      undefined,
      undefined,
      completeAction as any,
    )).rejects.toThrow('Bulk audit completion failed for 1 of 3 row(s).');

    expect(completeAction).toHaveBeenCalledTimes(3);
    expect(completeAction.mock.calls.map(([intent]) => intent.id)).toEqual([
      'bulk-intent-123',
      'bulk-intent-456',
      'bulk-intent-789',
    ]);
  });

  it('accepts a real ordered stop-on-error prefix and cancels unexecuted row intents', async () => {
    const recordModule = {
      load: vi.fn(() => ({ getValue: vi.fn(() => 'Changed before value') })),
      submitFields: vi.fn(),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const rowsText = '123,memo,Before 123,After 123\n456,memo,Before 456,After 456';
    const operation = buildBulkSubmitFieldsOperation(
      'customrecord_nsp_uat',
      parseBulkSubmitFieldsRows(rowsText),
      { dryRun: true, stopOnError: true, url: NETSUITE_URL },
    );
    const bridgeResult = await requestPublicWriteRunner(operation as any);

    expect(bridgeResult.ok).toBe(true);
    expect(bridgeResult.data).toMatchObject({
      errorCount: 1,
      rowCount: 2,
      stoppedOnError: true,
      successCount: 0,
    });
    expect(bridgeResult.data.rows).toHaveLength(1);
    const auditEntries = buildBulkHighRiskAuditEntries(operation, 'success', NETSUITE_URL, bridgeResult.data);
    expect(auditEntries.map((entry) => entry.status)).toEqual(['error', 'cancelled']);
    expect(auditEntries[1]?.result).toContain('not executed after stop-on-error');

    const container = document.createElement('div');
    const completeAudit = vi.fn(async () => undefined);
    renderBulkAdminStudioPanel(container, liveContext(container), {
      bulkAdminEnabled: true,
      onBeginAuditEntries: vi.fn(async () => [
        { id: 'bulk-intent-123', status: 'intent-recorded' } as any,
        { id: 'bulk-intent-456', status: 'intent-recorded' } as any,
      ]),
      onCompleteAuditEntries: completeAudit,
      onRunOperation: vi.fn(async () => bridgeResult),
    });
    const rowsInput = container.querySelector<HTMLTextAreaElement>('[data-testid="bulk-admin-rows"]')!;
    rowsInput.value = rowsText;
    rowsInput.dispatchEvent(new Event('input', { bubbles: true }));
    container.querySelector<HTMLButtonElement>('[data-testid="bulk-admin-dry-run"]')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain('Dry-run result'));
    expect(completeAudit).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ dryRun: true, rows: expect.arrayContaining([expect.objectContaining({ recordId: '456' })]) }),
      NETSUITE_URL,
      expect.objectContaining({ stoppedOnError: true }),
      undefined,
    );
  });

  it('dry-runs and executes bulk submitFields through N/record with stale-value protection', async () => {
    const loadedRecord = {
      getValue: vi.fn(({ fieldId }: { fieldId: string }) => fieldId === 'memo' ? 'Before memo' : ''),
    };
    const recordModule = {
      load: vi.fn(() => loadedRecord),
      submitFields: vi.fn(),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();

    const draft = buildBulkSubmitFieldsOperation('salesorder', parseBulkSubmitFieldsRows('123,memo,Before memo,After memo'), { dryRun: true });
    const dryRun = await requestPublicWriteRunner(draft as any);

    expect(dryRun.ok).toBe(true);
    expect(dryRun.data.rows[0].status).toBe('dryRun');
    expect(recordModule.submitFields).not.toHaveBeenCalled();

    installPublicWriteRunner();
    const execute = buildBulkSubmitFieldsOperation('salesorder', parseBulkSubmitFieldsRows('123,memo,Before memo,After memo'));
    const result = await requestPublicWriteRunner(execute as any);

    expect(result.ok).toBe(true);
    expect(result.data.rows[0].status).toBe('success');
    expect(recordModule.submitFields).toHaveBeenCalledWith({
      id: '123',
      options: {
        enableSourcing: false,
        ignoreMandatoryFields: true,
      },
      type: 'salesorder',
      values: { memo: 'After memo' },
    });

    installPublicWriteRunner();
    (loadedRecord.getValue as any).mockReturnValue('Changed memo');
    const stale = buildBulkSubmitFieldsOperation('salesorder', parseBulkSubmitFieldsRows('123,memo,Before memo,After memo'));
    const staleResult = await requestPublicWriteRunner(stale as any);

    expect(staleResult.ok).toBe(true);
    expect(staleResult.data.rows[0]).toMatchObject({
      error: expect.stringContaining('Current field value changed'),
      status: 'error',
    });
  });

  it('stops with a terminal unknown row when N/record submitFields may have applied before throwing', async () => {
    const appliedIds: string[] = [];
    const recordModule = {
      load: vi.fn(() => ({ getValue: vi.fn(() => 'Before memo') })),
      submitFields: vi.fn(({ id }: { id: string }) => {
        appliedIds.push(id);
        throw new Error('response lost after submitFields');
      }),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const operation = buildBulkSubmitFieldsOperation(
      'salesorder',
      parseBulkSubmitFieldsRows('123,memo,Before memo,After 123\n456,memo,Before memo,After 456'),
      { stopOnError: false },
    );

    const result = await requestPublicWriteRunner(operation as any);

    expect(result).toMatchObject({
      data: {
        errorCount: 0,
        stoppedOnError: false,
        successCount: 0,
        unknownCount: 1,
      },
      ok: true,
    });
    expect(result.data.rows).toEqual([expect.objectContaining({
      capabilityPath: '2.x',
      recordId: '123',
      status: 'unknown',
    })]);
    expect(result.data.rows[0]).not.toHaveProperty('error');
    expect(appliedIds).toEqual(['123']);
    expect(recordModule.load).toHaveBeenCalledOnce();
    expect(recordModule.submitFields).toHaveBeenCalledOnce();
  });

  it('stops with a terminal unknown row when N/record delete may have applied before throwing', async () => {
    const marker = 'NSP-UAT-unknown-delete';
    const deletedIds: string[] = [];
    const recordModule = {
      delete: vi.fn(({ id }: { id: string }) => {
        deletedIds.push(id);
        throw new Error('response lost after delete');
      }),
      load: vi.fn(() => ({ getValue: vi.fn(() => marker) })),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();
    const operation = buildBulkDeleteOperation(
      'customrecord_nsp_uat',
      marker,
      parseBulkDeleteRows(`123,memo,${marker}\n456,memo,${marker}`),
      { stopOnError: false },
    );

    const result = await requestPublicWriteRunner(operation as any);

    expect(result).toMatchObject({
      data: {
        errorCount: 0,
        stoppedOnError: false,
        successCount: 0,
        unknownCount: 1,
      },
      ok: true,
    });
    expect(result.data.rows).toEqual([expect.objectContaining({
      capabilityPath: '2.x',
      recordId: '123',
      status: 'unknown',
    })]);
    expect(result.data.rows[0]).not.toHaveProperty('error');
    expect(deletedIds).toEqual(['123']);
    expect(recordModule.load).toHaveBeenCalledTimes(2);
    expect(recordModule.delete).toHaveBeenCalledOnce();
  });

  it('uses the same terminal unknown contract for SuiteScript 1.0 submit and delete calls', async () => {
    (window as any).require = (_names: string[], _resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      reject(new Error('N/record unavailable'));
    };
    (window as any).nlapiLookupField = vi.fn(() => 'Before memo');
    const submittedIds: string[] = [];
    (window as any).nlapiSubmitField = vi.fn((_type: string, id: string) => {
      submittedIds.push(id);
      throw new Error('response lost after nlapiSubmitField');
    });
    installPublicWriteRunner();
    const submitOperation = buildBulkSubmitFieldsOperation(
      'salesorder',
      parseBulkSubmitFieldsRows('123,memo,Before memo,After 123\n456,memo,Before memo,After 456'),
      { stopOnError: false },
    );

    const submitResult = await requestPublicWriteRunner(submitOperation as any);

    expect(submitResult.data).toMatchObject({ unknownCount: 1, stoppedOnError: false });
    expect(submitResult.data.rows).toEqual([expect.objectContaining({
      capabilityPath: '1.0',
      recordId: '123',
      status: 'unknown',
    })]);
    expect(submittedIds).toEqual(['123']);

    const marker = 'NSP-UAT-unknown-delete';
    (window as any).nlapiLookupField = vi.fn(() => marker);
    const deletedIds: string[] = [];
    (window as any).nlapiDeleteRecord = vi.fn((_type: string, id: string) => {
      deletedIds.push(id);
      throw new Error('response lost after nlapiDeleteRecord');
    });
    installPublicWriteRunner();
    const deleteOperation = buildBulkDeleteOperation(
      'customrecord_nsp_uat',
      marker,
      parseBulkDeleteRows(`123,memo,${marker}\n456,memo,${marker}`),
      { stopOnError: false },
    );

    const deleteResult = await requestPublicWriteRunner(deleteOperation as any);

    expect(deleteResult.data).toMatchObject({ unknownCount: 1, stoppedOnError: false });
    expect(deleteResult.data.rows).toEqual([expect.objectContaining({
      capabilityPath: '1.0',
      recordId: '123',
      status: 'unknown',
    })]);
    expect(deletedIds).toEqual(['123']);
    expect((window as any).nlapiLookupField).toHaveBeenCalledTimes(2);
  });

  it('requires marker-scoped delete rows in the UI builder without sending override or confirmation fields', async () => {
    const loadedRecord = {
      getValue: vi.fn(() => 'NSP-UAT-20260523-bulk'),
    };
    const recordModule = {
      delete: vi.fn(),
      load: vi.fn(() => loadedRecord),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();

    expect(() => buildBulkDeleteOperation(
      'customrecord_nsp_uat',
      '',
      parseBulkDeleteRows('123,memo,NSP-UAT-20260523-bulk'),
    )).toThrow('delete marker');
    const deletion = buildBulkDeleteOperation('customrecord_nsp_uat', 'NSP-UAT-20260523-bulk', parseBulkDeleteRows('123,memo,NSP-UAT-20260523-bulk'));
    expect(deletion).not.toHaveProperty('confirmation');
    expect(deletion).not.toHaveProperty('liveOverride');
    expect(deletion.rows[0]).toMatchObject({ markerFieldId: 'memo', markerValue: 'NSP-UAT-20260523-bulk' });
    const deleted = await requestPublicWriteRunner(deletion as any);

    expect(deleted.ok).toBe(true);
    expect(recordModule.delete).toHaveBeenCalledWith({ id: '123', type: 'customrecord_nsp_uat' });
    expect(recordModule.load).toHaveBeenCalledTimes(2);
  });

  it('rejects forged duplicate or malformed Bulk targets in the public runner before loading N/record', async () => {
    const requirePageModule = vi.fn();
    (window as any).require = requirePageModule;
    installPublicWriteRunner();
    const duplicate = await requestPublicWriteRunner({
      dryRun: false,
      kind: 'bulkRecordDelete',
      recordType: 'customrecord_nsp_uat',
      rows: [
        { markerFieldId: 'memo', markerValue: 'NSP-UAT-bulk', recordId: '123' },
        { markerFieldId: 'memo', markerValue: 'NSP-UAT-bulk', recordId: '123' },
      ],
      stopOnError: true,
      url: NETSUITE_URL,
    });
    expect(duplicate).toMatchObject({ ok: false, error: expect.stringContaining('Duplicate record id 123') });
    expect(requirePageModule).not.toHaveBeenCalled();

    installPublicWriteRunner();
    const malformed = await requestPublicWriteRunner({
      dryRun: false,
      kind: 'bulkRecordSubmitFields',
      recordType: '../salesorder',
      rows: [{ afterValues: { memo: 'After' }, beforeValues: { memo: 'Before' }, recordId: 'not-numeric' }],
      stopOnError: true,
      url: NETSUITE_URL,
    });
    expect(malformed).toMatchObject({ ok: false, error: expect.stringContaining('record type internal id') });
    expect(requirePageModule).not.toHaveBeenCalled();
  });

  it.each([
    {
      expectedError: 'stopOnError must be a boolean',
      label: 'non-boolean stopOnError',
      operation: {
        dryRun: true,
        kind: 'bulkRecordSubmitFields',
        recordType: 'customrecord_nsp_uat',
        rows: [{ afterValues: { memo: 'After' }, beforeValues: { memo: 'Before' }, recordId: '123' }],
        stopOnError: 'false',
        url: NETSUITE_URL,
      },
    },
    ...['__proto__', 'constructor'].map((recordType) => ({
      expectedError: 'record type internal id',
      label: `dangerous recordType ${recordType}`,
      operation: {
        dryRun: true,
        kind: 'bulkRecordDelete',
        recordType,
        rows: [{ markerFieldId: 'memo', markerValue: 'NSP-UAT-bulk', recordId: '123' }],
        stopOnError: true,
        url: NETSUITE_URL,
      },
    })),
    ...['__proto__', 'constructor'].map((markerFieldId) => ({
      expectedError: 'valid marker field id',
      label: `dangerous markerFieldId ${markerFieldId}`,
      operation: {
        dryRun: true,
        kind: 'bulkRecordDelete',
        recordType: 'customrecord_nsp_uat',
        rows: [{ markerFieldId, markerValue: 'NSP-UAT-bulk', recordId: '123' }],
        stopOnError: true,
        url: NETSUITE_URL,
      },
    })),
  ])('rejects $label in the direct public runner before loading N/*', async ({ expectedError, operation }) => {
    const requirePageModule = vi.fn();
    (window as any).require = requirePageModule;
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner(operation);

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining(expectedError) });
    expect(requirePageModule).not.toHaveBeenCalled();
  });

  it.each(FORGED_BULK_FIELD_MAP_CASES)(
    'rejects forged bulk submitFields $label before loading N/record',
    async ({ afterValues, beforeValues }) => {
      const requirePageModule = vi.fn((
        _names: string[],
        _resolve: (module: unknown) => void,
        reject: (error: Error) => void,
      ) => reject(new Error('N/record must not load for an invalid Bulk payload')));
      (window as any).require = requirePageModule;
      installPublicWriteRunner();

      const result = await requestPublicWriteRunner({
        dryRun: false,
        kind: 'bulkRecordSubmitFields',
        recordType: 'customrecord_nsp_uat',
        rows: [{ afterValues, beforeValues, recordId: '123' }],
        stopOnError: true,
        url: NETSUITE_URL,
      });

      expect(result).toMatchObject({ ok: false });
      expect(requirePageModule).not.toHaveBeenCalled();
    },
  );

  it('rejects missing, requalified, or self-hashed arbitrary write manifests before loading N/record', async () => {
    const rows = parseBulkSubmitFieldsRows('123,memo,Before,After');
    const write = buildBulkSubmitFieldsOperation('salesorder', rows);
    const dryRun = buildBulkSubmitFieldsOperation('salesorder', rows, { dryRun: true });
    const missingManifest = { ...write } as Record<string, unknown>;
    delete missingManifest.backupExport;
    delete missingManifest.backupHash;
    const partialDryRunManifest = { ...dryRun } as Record<string, unknown>;
    delete partialDryRunManifest.backupHash;
    const arbitraryManifest = JSON.stringify({ artifact: 'attacker-controlled' });
    const forgedOperations = [
      missingManifest,
      partialDryRunManifest,
      { ...dryRun, dryRun: false },
      {
        ...write,
        backupExport: arbitraryManifest,
        backupHash: hashBulkExecutionManifest(arbitraryManifest),
      },
    ];
    const requirePageModule = vi.fn((
      _names: string[],
      _resolve: (module: unknown) => void,
      reject: (error: Error) => void,
    ) => reject(new Error('N/record must not load for an invalid Bulk manifest')));
    (window as any).require = requirePageModule;

    for (const operation of forgedOperations) {
      installPublicWriteRunner();
      const result = await requestPublicWriteRunner(operation);
      expect(result).toMatchObject({ ok: false });
    }
    expect(requirePageModule).not.toHaveBeenCalled();
  });

  it('allows a legacy dry-run without a manifest while keeping it effect-free', async () => {
    const recordModule = {
      load: vi.fn(() => ({ getValue: vi.fn(() => 'Before') })),
      submitFields: vi.fn(),
    };
    (window as any).require = (
      names: string[],
      resolve: (module: unknown) => void,
      reject: (error: Error) => void,
    ) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    const operation = {
      ...buildBulkSubmitFieldsOperation(
        'salesorder',
        parseBulkSubmitFieldsRows('123,memo,Before,After'),
        { dryRun: true },
      ),
    } as Record<string, unknown>;
    delete operation.backupExport;
    delete operation.backupHash;
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner(operation);

    expect(result).toMatchObject({
      data: {
        dryRun: true,
        rows: [expect.objectContaining({ status: 'dryRun' })],
      },
      ok: true,
    });
    expect(recordModule.load).toHaveBeenCalledOnce();
    expect(recordModule.submitFields).not.toHaveBeenCalled();
  });

  it('reads marker fields in dry-run and blocks deletion when the marker mismatches or changes before the effect', async () => {
    const marker = 'NSP-UAT-20260523-bulk';
    const markerRecord = (value: string) => ({
      getValue: vi.fn(() => value),
    });
    const recordModule = {
      delete: vi.fn(),
      load: vi.fn(),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };

    recordModule.load.mockReturnValue(markerRecord('not-the-marker'));
    installPublicWriteRunner();
    const mismatch = await requestPublicWriteRunner(buildBulkDeleteOperation(
      'customrecord_nsp_uat',
      marker,
      parseBulkDeleteRows(`123,memo,${marker}`),
      { dryRun: true },
    ) as any);

    expect(mismatch.ok).toBe(true);
    expect(mismatch.data.rows[0]).toMatchObject({
      error: expect.stringContaining('marker mismatch'),
      status: 'error',
    });
    expect(recordModule.load).toHaveBeenCalledTimes(1);
    expect(recordModule.delete).not.toHaveBeenCalled();

    recordModule.load.mockReset();
    recordModule.load
      .mockReturnValueOnce(markerRecord(marker))
      .mockReturnValueOnce(markerRecord('changed-before-delete'));
    installPublicWriteRunner();
    const changed = await requestPublicWriteRunner(buildBulkDeleteOperation(
      'customrecord_nsp_uat',
      marker,
      parseBulkDeleteRows(`123,memo,${marker}`),
    ) as any);

    expect(changed.ok).toBe(true);
    expect(changed.data.rows[0]).toMatchObject({
      error: expect.stringContaining('changed immediately before deletion'),
      status: 'error',
    });
    expect(recordModule.load).toHaveBeenCalledTimes(2);
    expect(recordModule.delete).not.toHaveBeenCalled();
  });
});
