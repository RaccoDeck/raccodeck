// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from '../src/core/security/hash';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import type { BridgeResult, RecordObjectSnapshot } from '../src/core/page-bridge/page-bridge';
import {
  buildRecordDeleteOperation,
  buildRecordValueTemplate,
  buildBodyFieldOperation,
  buildRecordCopyUrl,
  buildRecordCreateUrl,
  buildRecordEditModeUrl,
  buildSublistBatchOperations,
  buildSublistFieldOperation,
  buildTemplateOperations,
  formatRecordWriteDiff,
  parseRecordObjectDraft,
  buildRecordObjectDraft,
  parseRecordTemplateAssignments,
  parseSublistBatchEdits,
  renderRecordEditorPowerModePanel as renderActualRecordEditorPowerModePanel,
} from '../src/modules/record-editor-power-mode/module.entry';
import { recordEditorPowerModeManifest } from '../src/modules/record-editor-power-mode/module.manifest';
import { findDisposableMarkerEvidence } from '../src/core/write/disposable-uat';
import { detectFileCabinetUiWorkflow, formatFileCabinetUiWorkflowSummary } from '../src/core/write/file-cabinet-ui-workflow';
import {
  buildFileWriteAuditEntry,
  hashFileWriteContents,
  resetFileWriteRetryFingerprintsForTests,
} from '../src/core/write/file-write-audit';
import {
  buildDisposableTextFileContents,
  buildDisposableTextFileName,
  buildFileCreateOperation,
  buildFileDeleteOperation,
  buildFileUpdateOperation,
  renderFileCabinetWriteLabPanel,
} from '../src/modules/file-cabinet-write-lab/module.entry';
import {
  buildDisposableScriptContents,
  buildDisposableScriptName,
  buildScriptFileCreateOperation,
  buildScriptFileDeleteOperation,
  buildScriptFileUpdateOperation,
  renderScriptFileLabPanel,
} from '../src/modules/script-file-lab/module.entry';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { detectStaticWriteCapabilities } from '../src/core/write/write-capability-detector';

const browserMock = vi.hoisted(() => ({
  runtime: {
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
    sendMessage: vi.fn(async (_message: unknown): Promise<unknown> => undefined),
  },
  storage: {
    local: {
      get: vi.fn(async () => ({})),
      set: vi.fn(async () => undefined),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

const auditStorageExecutor = new AuditStorageMutationExecutor(browserMock.storage.local);
installLocalAuditStorageMutationExecutor((mutation) => auditStorageExecutor.execute(mutation));

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

// Real action handlers require a mounted panel; keep the original assertions
// while giving their fixture the same document ownership as production.
function renderRecordEditorPowerModePanel(...args: Parameters<typeof renderActualRecordEditorPowerModePanel>): void {
  if (!args[0].isConnected) args[0].ownerDocument.body.append(args[0]);
  renderActualRecordEditorPowerModePanel(...args);
}

function makeRecordAuditSeams() {
  const intent = { id: 'test-intent', status: 'intent-recorded' } as any;
  return {
    beginHighRiskAction: vi.fn(async () => intent),
    completeHighRiskAction: vi.fn(async () => ({} as any)),
  };
}

function makeSnapshot(): BridgeResult<RecordObjectSnapshot> {
  return {
    ok: true,
    data: {
      id: '123',
      type: 'salesorder',
      fields: [
        { id: 'memo', text: '', value: 'Before memo' },
        { id: 'entity', text: 'Acme', value: '456' },
      ],
      metadata: { source: 'xml', suiteScript1Enriched: true, usedEditMode: false },
      sublists: [
        {
          id: 'item',
          fieldLimit: 40,
          fields: ['item', 'quantity'],
          lineCount: 1,
          lineLimit: 100,
          rows: [
            {
              line: 0,
              values: {
                item: { text: 'Consulting', value: '789' },
                quantity: { text: '', value: '2' },
              },
            },
          ],
          source: 'xml+suiteScript1',
          truncated: false,
          warnings: [],
        },
      ],
      warnings: [],
    },
  };
}

function makeDisposableSnapshot(marker = 'NSP-UAT-20260522-1535-edit'): BridgeResult<RecordObjectSnapshot> {
  const snapshot = makeSnapshot();
  if (snapshot.ok) snapshot.data.fields[0].value = `Before memo ${marker}`;
  return snapshot;
}

let installedPublicWriteRunnerSource: string | undefined;

function installPublicWriteRunner(): void {
  installedPublicWriteRunnerSource = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
}

function installInjectedPublicWriteRunner(): typeof browserMock.runtime.sendMessage {
  browserMock.runtime.sendMessage.mockImplementation(async (message: any) => {
    installPublicWriteRunner();
    const result = await requestPublicWriteRunner(message.operation);
    return {
      correlationId: message.correlationId,
      result,
      source: 'nsp:page-write-operation-response',
    };
  });
  return browserMock.runtime.sendMessage;
}

function installMalformedFileDeleteRunner(): typeof browserMock.runtime.sendMessage {
  browserMock.runtime.sendMessage.mockImplementation(async (message: any) => ({
    correlationId: message.correlationId,
    result: {
      data: { kind: 'fileDelete' },
      ok: true,
    },
    source: 'nsp:page-write-operation-response',
  }));
  return browserMock.runtime.sendMessage;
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

function findButton(container: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button'))
    .find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`Button not found: ${label}`);
  return button;
}

describe('record editor power mode', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123');
    document.documentElement.innerHTML = '<head></head><body></body>';
    resetFileWriteRetryFingerprintsForTests(document);
    window.history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=123');
    browserMock.runtime.sendMessage.mockReset();
    vi.unstubAllGlobals();
    delete (window as any).nlapiGetRecordId;
    delete (window as any).nlapiGetRecordType;
    delete (window as any).nlapiLookupField;
    delete (window as any).nlapiLoadRecord;
    delete (window as any).nlapiSubmitField;
    delete (window as any).nlapiSubmitRecord;
    delete (window as any).nlapiDeleteRecord;
    delete (window as any).require;
  });

  it('declares its cross-shell UI contract and renders against an embedded Classic record', async () => {
    expect(recordEditorPowerModeManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(recordEditorPowerModeManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);

    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<span id="spn_cRR_d1">Embedded Administrator</span><button id="native-print">Print</button><button id="native-delete">Delete</button>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);
    const beginHighRiskAction = vi.fn(async () => ({ id: 'embedded-intent', status: 'intent-recorded' } as any));
    const authorizeHighRiskDelegation = vi.fn(async (intent) => ({ ...intent, status: 'delegation-authorized' } as any));
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const nativeDelete = vi.fn();
    contentDocument.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeDelete);
    window.history.replaceState(null, '', '/next/sales-order/123');
    const nextUrl = location.href;

    renderRecordEditorPowerModePanel(container, makeSnapshot(), {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: nextUrl,
    }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      authorizeHighRiskDelegation,
      beginHighRiskAction,
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    expect(container.querySelector('[data-testid="record-editor-apply"]')?.ownerDocument).toBe(panelDocument);
    expect(document.querySelector('[data-testid="record-editor-apply"]')).toBeNull();
    expect(container.textContent).toContain('Delegate native Print');
    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(beginHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({
      pageUrl: nextUrl,
      role: 'Embedded Administrator',
    }));
    expect(authorizeHighRiskDelegation).toHaveBeenCalledOnce();
    expect(nativeDelete).toHaveBeenCalledOnce();
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
  });

  it('keeps the real New Value input, selection and composition while updating draft without writes', () => {
    const container = document.createElement('div'); document.body.append(container);
    const run = vi.fn();
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, { onRunOperation: run });
    const input = container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')!;
    input.focus(); input.value = 'After memo'; input.setSelectionRange(3, 7);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: 'memo', inputType: 'insertText' }));
    expect(container.querySelector('[data-testid="record-editor-after-value"]')).toBe(input);
    expect(document.activeElement).toBe(input); expect(input.selectionStart).toBe(3); expect(input.selectionEnd).toBe(7);
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input.value = 'Après 漢'; input.dispatchEvent(new InputEvent('input', { bubbles: true, data: '漢', isComposing: true }));
    expect(container.querySelector('[data-testid="record-editor-after-value"]')).toBe(input);
    expect(container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.disabled).toBe(true);
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '漢' }));
    expect(container.querySelector('[data-testid="record-editor-after-value"]')).toBe(input);
    expect(container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.disabled).toBe(false);
    expect(container.textContent).toContain('Après 漢'); expect(run).not.toHaveBeenCalled();
  });

  it('blocks real Apply after its audit await crosses a route change', async () => {
    const container = document.createElement('div'); const seams = makeRecordAuditSeams();
    let release!: (intent: Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>) => void;
    const run: NonNullable<Parameters<typeof renderActualRecordEditorPowerModePanel>[4]>['onRunOperation'] = vi.fn(async () => ({ ok: false as const, error: 'must not run' }));
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, { afterValue: 'Reviewed', bodyFieldId: 'memo' }, {
      ...seams, beginHighRiskAction: vi.fn(() => new Promise<Awaited<ReturnType<typeof import('../src/core/storage/write-power-mode').beginHighRiskAction>>>(resolve => { release = resolve; })), onRunOperation: run,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.click();
    window.history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=456');
    release(await seams.beginHighRiskAction()); await flush();
    expect(run).not.toHaveBeenCalled(); expect(container.textContent).toBe('');
    expect(seams.completeHighRiskAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'blocked' }));
  });

  it.each(['operation', 'refresh'] as const)('preserves the actual newer draft and caret while the captured %s waits', async stage => {
    const container = document.createElement('div'); const snapshot = makeSnapshot();
    let release!: () => void; const held = new Promise<void>(resolve => { release = resolve; });
    const run: NonNullable<Parameters<typeof renderActualRecordEditorPowerModePanel>[4]>['onRunOperation'] = vi.fn(async () => {
      if (stage === 'operation') await held;
      return { ok: true as const, data: { kind: 'bodyField' as const, fieldId: 'memo', recordType: 'salesorder', recordId: '123', beforeValue: 'Before memo', afterValue: 'Reviewed', capabilityPath: '2.x' as const } };
    });
    const refresh = vi.fn(async () => { if (stage === 'refresh') await held; return snapshot; });
    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, { afterValue: 'Reviewed', bodyFieldId: 'memo' }, {
      ...makeRecordAuditSeams(), onRunOperation: run, onSnapshotRefresh: refresh,
    });
    container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.click();
    await vi.waitFor(() => expect(stage === 'operation' ? run : refresh).toHaveBeenCalledOnce());
    const input = container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')!;
    input.value = 'Newest draft'; input.focus(); input.setSelectionRange(2, 5); input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    release(); await flush(); await flush();
    expect(container.querySelector('[data-testid="record-editor-after-value"]')).toBe(input);
    expect(input.value).toBe('Newest draft'); expect(input.selectionStart).toBe(2); expect(input.selectionEnd).toBe(5);
    expect(container.querySelector('[aria-busy="true"]')).toBeNull();
    if (stage === 'operation') expect(refresh).not.toHaveBeenCalled();
  });

  it('builds typed body and sublist diffs without operation confirmation fields', () => {
    const snapshot = makeSnapshot();
    if (!snapshot.ok) throw new Error('bad fixture');

    const body = buildBodyFieldOperation(snapshot.data, 'memo', 'After memo');
    const sublist = buildSublistFieldOperation(snapshot.data, 'item', 0, 'quantity', '3');

    expect(formatRecordWriteDiff(body)).toBe('salesorder 123 memo: "Before memo" -> "After memo"');
    expect(formatRecordWriteDiff(sublist)).toBe('salesorder 123 item[1].quantity: "2" -> "3"');
    expect(body).not.toHaveProperty('confirmation');
    expect(body).not.toHaveProperty('liveOverride');
    expect(sublist).not.toHaveProperty('confirmation');
    expect(sublist).not.toHaveProperty('liveOverride');
  });

  it('builds local record templates and disposable delete operations from marker evidence', () => {
    const snapshot = makeSnapshot();
    if (!snapshot.ok) throw new Error('bad fixture');
    const marker = 'NSP-UAT-20260522-1535-abc';
    snapshot.data.fields[0].value = `Disposable memo ${marker}`;
    const evidence = findDisposableMarkerEvidence(snapshot.data.fields);
    if (!evidence) throw new Error('expected marker evidence');

    const template = buildRecordValueTemplate(snapshot.data, ['memo'], 'Memo template', { memo: `Updated ${marker}` }, marker);
    const operations = buildTemplateOperations(snapshot.data, template, location.href);
    const deletion = buildRecordDeleteOperation(snapshot.data, evidence, location.href);

    expect(template).toMatchObject({
      marker,
      name: 'Memo template',
      recordType: 'salesorder',
    });
    expect(template.fields).toEqual([{ afterValue: `Updated ${marker}`, fieldId: 'memo' }]);
    expect(operations).toHaveLength(1);
    expect(operations[0]).toMatchObject({
      afterValue: `Updated ${marker}`,
      beforeValue: `Disposable memo ${marker}`,
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
    });
    expect(formatRecordWriteDiff(deletion)).toBe('salesorder 123 delete record');
    expect(deletion).not.toHaveProperty('confirmation');
    expect(deletion).not.toHaveProperty('marker');
    expect(deletion).not.toHaveProperty('markerFieldId');
  });

  it('builds typed multi-field templates, sublist batches, and native navigation helper URLs', () => {
    const snapshot = makeSnapshot();
    if (!snapshot.ok) throw new Error('bad fixture');

    const assignments = parseRecordTemplateAssignments('memo=After memo\nentity=999\ninvalid');
    const template = buildRecordValueTemplate(snapshot.data, Object.keys(assignments), 'Multi field template', assignments);
    expect(template.fields).toEqual([
      { afterValue: 'After memo', fieldId: 'memo' },
      { afterValue: '999', fieldId: 'entity' },
    ]);
    expect(buildTemplateOperations(snapshot.data, template, location.href)).toEqual([
      expect.objectContaining({ afterValue: 'After memo', fieldId: 'memo' }),
      expect.objectContaining({ afterValue: '999', fieldId: 'entity' }),
    ]);

    const edits = parseSublistBatchEdits('1=3\n1.item=888\n1,quantity,4', 'quantity');
    expect(edits).toEqual([
      { afterValue: '3', fieldId: 'quantity', line: 0 },
      { afterValue: '888', fieldId: 'item', line: 0 },
      { afterValue: '4', fieldId: 'quantity', line: 0 },
    ]);
    expect(buildSublistBatchOperations(snapshot.data, 'item', edits, location.href)).toEqual([
      expect.objectContaining({ afterValue: '3', fieldId: 'quantity', kind: 'sublistField' }),
      expect.objectContaining({ afterValue: '888', fieldId: 'item', kind: 'sublistField' }),
      expect.objectContaining({ afterValue: '4', fieldId: 'quantity', kind: 'sublistField' }),
    ]);
    expect(buildTemplateOperations(snapshot.data, template, location.href)[0]).not.toHaveProperty('liveOverride');
    expect(buildSublistBatchOperations(snapshot.data, 'item', edits, location.href)[0]).not.toHaveProperty('liveOverride');
    expect(buildRecordEditModeUrl('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123')).toBe('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&e=T');
    expect(buildRecordCreateUrl('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&cp=T')).toBe('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?e=T');
    expect(buildRecordCopyUrl('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123')).toBe('https://acct.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&e=T&cp=T');
  });

  it('ignores legacy Power Mode state while respecting an explicit module disable', () => {
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      recordEditorEnabled: false,
    });

    expect(container.textContent).toContain('Record Editor module disabled');
    expect(container.textContent).not.toContain('Power Mode required');
    expect(container.querySelector('[data-testid="record-editor-apply"]')).toBeNull();
  });

  it('reviews and applies a Record Object JSON diff with refresh', async () => {
    const container = document.createElement('div');
    const run = vi.fn(async () => ({ ok: true as const, data: { capabilityPath: '2.x' } }));
    const refresh = vi.fn(async () => makeSnapshot());
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      onRunOperation: run as any,
      onSnapshotRefresh: refresh,
      ...makeRecordAuditSeams(),
    });
    const json = container.querySelector<HTMLTextAreaElement>('[data-testid="record-object-json"]')!;
    json.value = JSON.stringify({ fields: { memo: 'After memo', entity: '456' } }); json.dispatchEvent(new Event('input'));
    container.querySelector<HTMLButtonElement>('[data-testid="record-object-review"]')!.click();
    expect(container.textContent).toContain('Before memo'); expect(container.textContent).toContain('After memo');
    expect(container.querySelector('[data-testid="record-object-confirmation"]')).toBeNull();
    container.querySelector<HTMLButtonElement>('[data-testid="record-object-apply"]')!.click();
    await flush(); await flush();
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ fieldId: 'memo', afterValue: 'After memo' }), 12000);
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('confirmation');
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('liveOverride');
    expect(refresh).toHaveBeenCalledOnce();
  });
  it('preselects a body field when launched from advanced field help', () => {
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), {
      settings: {
        initialAfterValue: '456',
        initialFieldId: 'entity',
      },
      url: location.href,
    }, {}, { recordEditorEnabled: true });

    expect(container.querySelector<HTMLSelectElement>('[data-testid="record-editor-body-field"]')?.value).toBe('entity');
    expect(container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')?.value).toBe('456');
    expect(container.textContent).toContain('salesorder 123 entity: "456" -> "456"');
  });

  it('applies one body-field mutation with busy protection and audit', async () => {
    const container = document.createElement('div');
    const snapshot = makeDisposableSnapshot();
    const run = vi.fn(async (_operation: unknown, _timeoutMs?: number) => ({
      ok: true as const,
      data: {
        afterValue: 'After memo',
        beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
        fieldId: 'memo',
        kind: 'bodyField' as const,
        recordId: '123',
        recordType: 'salesorder',
      },
    }));
    const appendAudit = vi.fn(async () => undefined);
    const refresh = vi.fn(async () => snapshot);

    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      appendAuditEntry: appendAudit,
      onRunOperation: run,
      onSnapshotRefresh: refresh,
      ...makeRecordAuditSeams(),
      recordEditorEnabled: true,
    });

    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    apply.click();
    await flush();

    expect(apply.disabled).toBe(true);
    expect(apply.getAttribute('aria-busy')).toBe('true');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toMatchObject({
      afterValue: 'After memo',
      beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
      recordType: 'salesorder',
    });

    await flush();
    await flush();
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'memo',
      operation: 'bodyField',
      recordId: '123',
      status: 'success',
    }));
    expect(container.textContent).toContain('Change applied. Snapshot refreshed.');
    expect(container.textContent).toContain('Audit');
    expect(container.textContent).toContain('success');
    expect(container.textContent).toContain('salesorder 123');
    expect(container.textContent).toContain('memo');
  });

  it('does not start a record write when its durable audit intent cannot be stored', async () => {
    const container = document.createElement('div');
    const run = vi.fn();
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      beginHighRiskAction: vi.fn(async () => { throw new Error('storage unavailable'); }),
      completeHighRiskAction: vi.fn(async () => ({} as any)),
      onRunOperation: run as any,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.click();
    await flush();

    expect(run).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Change not started');
    expect(container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')?.disabled).toBe(false);
  });

  it('keeps the successful record result visible when audit finalization fails', async () => {
    const container = document.createElement('div');
    const snapshot = makeSnapshot();
    const refresh = vi.fn(async () => snapshot);
    const run = vi.fn(async () => ({ ok: true as const, data: { capabilityPath: '2.x' as const } }));
    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      appendAuditEntry: vi.fn(async () => { throw new Error('legacy storage unavailable'); }),
      beginHighRiskAction: vi.fn(async () => ({ id: 'intent', status: 'intent-recorded' } as any)),
      completeHighRiskAction: vi.fn(async () => { throw new Error('finalization unavailable'); }),
      onRunOperation: run as any,
      onSnapshotRefresh: refresh,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!.click();
    await flush();
    await flush();
    await flush();

    expect(run).toHaveBeenCalledTimes(1);
    expect(refresh).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Change applied.');
    expect(container.textContent).toContain('audit pending');
    expect(container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')?.value).toBe('After memo');
  });

  it('writes a marker-scoped body field without a Power mode or operation confirmation', async () => {
    const container = document.createElement('div');
    const snapshot = makeDisposableSnapshot();
    const run = vi.fn(async () => ({
      ok: true as const,
      data: {
        afterValue: 'After memo',
        beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
        capabilityPath: '2.x' as const,
        fieldId: 'memo',
        kind: 'bodyField' as const,
        recordId: '123',
        recordType: 'salesorder',
      },
    }));
    const appendAudit = vi.fn(async () => undefined);
    const intent = { id: 'body-intent', status: 'intent-recorded' } as any;
    const beginHighRisk = vi.fn(async () => intent);
    const completeHighRisk = vi.fn(async () => ({} as any));
    const refresh = vi.fn(async () => snapshot);

    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      appendAuditEntry: appendAudit,
      beginHighRiskAction: beginHighRisk,
      completeHighRiskAction: completeHighRisk,
      onRunOperation: run,
      onSnapshotRefresh: refresh,
      recordEditorEnabled: true,
    });

    expect(container.textContent).not.toContain('Power User mode active');
    expect(container.querySelector('[data-testid="record-editor-confirmation"]')).toBeNull();
    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await flush();
    await flush();

    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      afterValue: 'After memo',
      beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
    }), 12000);
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('confirmation');
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('liveOverride');
    expect(beginHighRisk).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'apply-body-field',
      featureId: 'record-editor-power-mode',
      legacyWriteAuditKey: expect.stringContaining('write:'),
      operation: 'bodyField',
      riskLevel: 'write',
    }));
    expect(completeHighRisk).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'success' }));
    expect(beginHighRisk.mock.invocationCallOrder[0]).toBeLessThan(run.mock.invocationCallOrder[0]);
    const highRiskInput = (beginHighRisk.mock.calls as unknown[][])[0]?.[0] as any;
    expect(highRiskInput.safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: { hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) },
    });
    expect(JSON.stringify(highRiskInput)).not.toContain('After memo');
    expect(highRiskInput).not.toHaveProperty('confirmationPhrase');
    const legacyEntry = (appendAudit.mock.calls as unknown[][])[0]?.[0] as any;
    expect(legacyEntry.beforePreview).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(legacyEntry.afterPreview).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(legacyEntry)).not.toContain('After memo');
  });

  it('applies a local record template without a per-operation confirmation', async () => {
    const container = document.createElement('div');
    const snapshot = makeDisposableSnapshot();
    if (!snapshot.ok) throw new Error('bad fixture');
    const template = buildRecordValueTemplate(snapshot.data, ['memo'], 'Memo template', { memo: 'Template memo value' }, 'NSP-UAT-20260522-1535-edit');
    const run = vi.fn(async () => ({
      ok: true as const,
      data: {
        afterValue: 'Template memo value',
        beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
        capabilityPath: '2.x' as const,
        fieldId: 'memo',
        kind: 'bodyField' as const,
        recordId: '123',
        recordType: 'salesorder',
      },
    }));
    const appendAudit = vi.fn(async () => undefined);
    const refresh = vi.fn(async () => snapshot);

    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {
      selectedTemplateId: template.id,
    }, {
      appendAuditEntry: appendAudit,
      onRunOperation: run,
      onSnapshotRefresh: refresh,
      ...makeRecordAuditSeams(),
      recordEditorEnabled: true,
      templates: [template],
    });

    expect(container.querySelector('[data-testid="record-template-confirmation"]')).toBeNull();
    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-template-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    apply.click();
    await flush();

    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      afterValue: 'Template memo value',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
    }), 12000);

    await flush();
    await flush();
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'memo',
      operation: 'recordTemplateApply',
      recordId: '123',
      recordType: 'salesorder',
      status: 'success',
    }));
    expect(container.textContent).toContain('Template applied. Snapshot refreshed.');
  });

  it('runs sublist batch edits sequentially, stops on errors, and audits the batch', async () => {
    const container = document.createElement('div');
    const snapshot = makeDisposableSnapshot();
    const run = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        data: {
          afterValue: '3',
          beforeValue: '2',
          capabilityPath: '1.0',
          fieldId: 'quantity',
          kind: 'sublistField',
          line: 0,
          recordId: '123',
          recordType: 'salesorder',
          sublistId: 'item',
        },
      })
      .mockResolvedValueOnce({ ok: false, error: 'Current sublist value changed before submit.' });
    const appendAudit = vi.fn(async () => undefined);
    const intent = { id: 'batch-intent', status: 'intent-recorded' } as any;
    const beginHighRisk = vi.fn(async () => intent);
    const completeHighRisk = vi.fn(async () => ({} as any));

    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {
      batchFieldId: 'quantity',
      batchLinesText: '1=3\n1.item=999',
      batchSublistId: 'item',
    }, {
      appendAuditEntry: appendAudit,
      beginHighRiskAction: beginHighRisk,
      completeHighRiskAction: completeHighRisk,
      onRunOperation: run,
      recordEditorEnabled: true,
    });

    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-batch-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await flush();
    await flush();

    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[0][0]).toMatchObject({
      afterValue: '3',
      beforeValue: '2',
      fieldId: 'quantity',
      kind: 'sublistField',
      line: 0,
      recordId: '123',
      sublistId: 'item',
    });
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'recordSublistBatchApply',
      status: 'error',
      sublistId: 'item',
    }));
    expect(beginHighRisk).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'apply-sublist-batch',
      featureId: 'record-editor-power-mode',
      operation: 'recordSublistBatchApply',
      riskLevel: 'write',
    }));
    expect(completeHighRisk).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'error' }));
    expect((beginHighRisk.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('confirmationPhrase');
    expect(container.textContent).toContain('Stopped after 1/2');
  });

  it('preserves the pending new value across rerender before direct apply', async () => {
    const container = document.createElement('div');
    const snapshot = makeDisposableSnapshot();
    const run = vi.fn(async () => ({
      ok: true as const,
      data: {
        afterValue: 'After typed value',
        beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
        capabilityPath: '2.x' as const,
        fieldId: 'memo',
        kind: 'bodyField' as const,
        recordId: '123',
        recordType: 'salesorder',
      },
    }));
    const appendAudit = vi.fn(async () => undefined);
    const refresh = vi.fn(async () => snapshot);

    renderRecordEditorPowerModePanel(container, snapshot, { url: location.href }, {}, {
      appendAuditEntry: appendAudit,
      onRunOperation: run,
      onSnapshotRefresh: refresh,
      ...makeRecordAuditSeams(),
      recordEditorEnabled: true,
    });

    const after = container.querySelector<HTMLInputElement>('[data-testid="record-editor-after-value"]')!;
    after.value = 'After typed value';
    after.dispatchEvent(new Event('input', { bubbles: true }));
    await flush();

    expect(container.querySelector('[data-testid="record-editor-confirmation"]')).toBeNull();
    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await flush();

    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      afterValue: 'After typed value',
      beforeValue: 'Before memo NSP-UAT-20260522-1535-edit',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
    }), 12000);
  });

  it('allows a scoped direct record write when no disposable marker is visible', () => {
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, { recordEditorEnabled: true });

    expect(container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')?.disabled).toBe(false);
    expect(container.querySelector('[data-testid="record-editor-confirmation"]')).toBeNull();
  });

  it('runs a direct non-marker write without live override and records high-risk audit metadata', async () => {
    const container = document.createElement('div');
    const run = vi.fn(async () => ({
      ok: true as const,
      data: {
        afterValue: 'After memo',
        beforeValue: 'Before memo',
        capabilityPath: '2.x' as const,
        fieldId: 'memo',
        kind: 'bodyField' as const,
        recordId: '123',
        recordType: 'salesorder',
      },
    }));
    const appendAudit = vi.fn(async () => undefined);
    const intent = { id: 'plain-intent', status: 'intent-recorded' } as any;
    const beginHighRisk = vi.fn(async () => intent);
    const completeHighRisk = vi.fn(async () => ({} as any));
    const refresh = vi.fn(async () => makeSnapshot());

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      appendAuditEntry: appendAudit,
      beginHighRiskAction: beginHighRisk,
      completeHighRiskAction: completeHighRisk,
      onRunOperation: run,
      onSnapshotRefresh: refresh,
      recordEditorEnabled: true,
    });

    const apply = container.querySelector<HTMLButtonElement>('[data-testid="record-editor-apply"]')!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await flush();

    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
    }), 12000);
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('confirmation');
    expect((run.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('liveOverride');
    await flush();
    await flush();
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'bodyField',
      status: 'success',
    }));
    expect(beginHighRisk).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'bodyField',
      riskLevel: 'write',
    }));
    expect(completeHighRisk).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'success' }));
    expect((beginHighRisk.mock.calls as unknown[][])[0]?.[0]).not.toHaveProperty('confirmationPhrase');
  });

  it('keeps marker-less disposable cleanup unavailable without legacy Power or God overrides', () => {
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      recordEditorEnabled: true,
    });

    expect(container.textContent).toContain('No disposable UAT marker was found');
    expect(container.textContent).not.toContain('Power User mode');
    expect(container.textContent).not.toContain('God User mode');
    expect(container.querySelector('[data-testid="record-delete-confirmation"]')).toBeNull();
    expect(container.querySelector('[data-testid="record-delete-apply"]')).toBeNull();
  });

  it('audits draft cancellation without executing a write', async () => {
    const container = document.createElement('div');
    const run = vi.fn();
    const appendAudit = vi.fn(async () => undefined);
    const intent = { id: 'cancel-intent', status: 'intent-recorded' } as any;
    const beginHighRisk = vi.fn(async () => intent);
    const completeHighRisk = vi.fn(async () => ({} as any));

    renderRecordEditorPowerModePanel(container, makeDisposableSnapshot(), { url: location.href }, {
      afterValue: 'After memo',
      bodyFieldId: 'memo',
      draftMode: 'bodyField',
    }, {
      appendAuditEntry: appendAudit,
      beginHighRiskAction: beginHighRisk,
      completeHighRiskAction: completeHighRisk,
      onRunOperation: run,
      recordEditorEnabled: true,
    });

    const cancel = container.querySelector<HTMLButtonElement>('[data-testid="record-editor-cancel"]')!;
    expect(cancel.disabled).toBe(false);
    cancel.click();
    await flush();

    expect(run).not.toHaveBeenCalled();
    expect(appendAudit).toHaveBeenCalledWith(expect.objectContaining({
      operation: 'bodyField',
      status: 'blocked',
    }));
    expect(beginHighRisk).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'cancel-body-field',
      featureId: 'record-editor-power-mode',
      operation: 'bodyField',
    }));
    expect(completeHighRisk).toHaveBeenCalledWith(intent, expect.objectContaining({ status: 'cancelled' }));
    expect(((beginHighRisk.mock.calls as unknown[][])[0]?.[0] as any).safeguards.dryRun).toBe(true);
    expect(container.textContent).toContain('Draft cancelled locally.');
  });

  it('runs body field mutations through nlapiSubmitField only after rereading the before value', async () => {
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nlapiLookupField = vi.fn(() => 'Before memo');
    (window as any).nlapiSubmitField = vi.fn();
    (window as any).nlapiSubmitRecord = vi.fn();
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({
      afterValue: 'After memo',
      beforeValue: 'Before memo',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
      recordType: 'salesorder',
      url: location.href,
    });

    expect(result.ok).toBe(true);
    expect((window as any).nlapiSubmitField).toHaveBeenCalledWith('salesorder', '123', 'memo', 'After memo', false);
    expect((window as any).nlapiSubmitRecord).not.toHaveBeenCalled();
  });

  it('prefers standalone SuiteScript 2.x N/record for body field mutations when available', async () => {
    const loadedRecord = {
      getValue: vi.fn(() => 'Before memo'),
    };
    const recordModule = {
      load: vi.fn(() => loadedRecord),
      submitFields: vi.fn(),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve(recordModule);
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    (window as any).nlapiSubmitField = vi.fn();
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({
      afterValue: 'After memo',
      beforeValue: 'Before memo',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
      recordType: 'salesorder',
      url: location.href,
    });

    expect(result.ok).toBe(true);
    expect(result.data.capabilityPath).toBe('2.x');
    expect(recordModule.load).toHaveBeenCalledWith({ id: '123', isDynamic: false, type: 'salesorder' });
    expect(recordModule.submitFields).toHaveBeenCalledWith({
      id: '123',
      options: {
        enableSourcing: false,
        ignoreMandatoryFields: true,
      },
      type: 'salesorder',
      values: { memo: 'After memo' },
    });
    expect((window as any).nlapiSubmitField).not.toHaveBeenCalled();
  });

  it('runs sublist mutations with nlapiLoadRecord, setLineItemValue, and nlapiSubmitRecord', async () => {
    const setLineItemValue = vi.fn();
    const record = {
      getLineItemCount: vi.fn(() => 1),
      getLineItemValue: vi.fn(() => '2'),
      setLineItemValue,
    };
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nlapiLoadRecord = vi.fn(() => record);
    (window as any).nlapiSubmitRecord = vi.fn(() => '123');
    (window as any).nlapiSubmitField = vi.fn();
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({
      afterValue: '3',
      beforeValue: '2',
      fieldId: 'quantity',
      kind: 'sublistField',
      line: 0,
      recordId: '123',
      recordType: 'salesorder',
      sublistId: 'item',
      url: location.href,
    });

    expect(result.ok).toBe(true);
    expect((window as any).nlapiLoadRecord).toHaveBeenCalledWith('salesorder', '123');
    expect(setLineItemValue).toHaveBeenCalledWith('item', 'quantity', 1, '3');
    expect((window as any).nlapiSubmitRecord).toHaveBeenCalledWith(record, false, true);
    expect((window as any).nlapiSubmitField).not.toHaveBeenCalled();
  });

  it('rejects record or before-value mismatches before submitting', async () => {
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nlapiLookupField = vi.fn(() => 'Changed');
    (window as any).nlapiSubmitField = vi.fn();
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({
      afterValue: 'After memo',
      beforeValue: 'Before memo',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '123',
      recordType: 'salesorder',
      url: location.href,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toContain('Current field value changed');
    expect((window as any).nlapiSubmitField).not.toHaveBeenCalled();
  });

  it('deletes the validated current record with a typed recordDelete operation', async () => {
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nlapiDeleteRecord = vi.fn();
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({
      kind: 'recordDelete',
      recordId: '123',
      recordType: 'salesorder',
      url: location.href,
    });

    expect(result.ok).toBe(true);
    expect((window as any).nlapiDeleteRecord).toHaveBeenCalledWith('salesorder', '123');
  });

  it('rejects a recordDelete operation whose target is not the current record', async () => {
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nlapiDeleteRecord = vi.fn();
    installPublicWriteRunner();

    const blocked = await requestPublicWriteRunner({
      kind: 'recordDelete',
      recordId: '999',
      recordType: 'salesorder',
      url: location.href,
    });

    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('Current record id no longer matches');
    expect((window as any).nlapiDeleteRecord).not.toHaveBeenCalled();
  });

  it('can probe page write capabilities and reports 2.x, 1.0, and DOM-assisted availability', async () => {
    document.body.innerHTML = '<form><input name="name"><input type="submit" value="Save"></form>';
    window.history.replaceState(null, '', '/app/common/media/mediaitem.nl?id=55');
    (window as any).nlapiGetRecordId = vi.fn(() => '55');
    (window as any).nlapiGetRecordType = vi.fn(() => 'file');
    (window as any).nlapiSubmitField = vi.fn();
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/record') resolve({ load: vi.fn(), submitFields: vi.fn() });
      else reject(new Error(`Unsupported module ${names[0]}`));
    };
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({ kind: 'capabilityProbe' });

    expect(result.ok).toBe(true);
    expect(result.data.suiteScript2.hasRequire).toBe(true);
    expect(result.data.suiteScript2.modules.record).toBe(true);
    expect(result.data.suiteScript1.submitField).toBe(true);
    expect(result.data.domNative.fileCabinetPage).toBe(true);
    expect(result.data.recommendedRecordPath).toBe('2.x');
  });

  it('builds disposable cleanup from marker evidence without a typed phrase', () => {
    const snapshot = makeDisposableSnapshot();
    if (!snapshot.ok) throw new Error('bad fixture');
    const evidence = findDisposableMarkerEvidence(snapshot.data.fields);
    if (!evidence) throw new Error('expected marker evidence');

    expect(buildRecordDeleteOperation(snapshot.data, evidence, location.href)).toMatchObject({
      kind: 'recordDelete',
      recordId: '123',
    });
  });

  it('builds marker-prefixed disposable File Cabinet and Script File lab operations', () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    const fileArtifact = { fileId: '9001', fileName: buildDisposableTextFileName(marker), folderId: '42', marker };
    const scriptArtifact = { fileId: '9002', fileName: buildDisposableScriptName(marker), folderId: '43', marker };

    expect(buildDisposableTextFileName(marker)).toBe(`${marker}-file-cabinet-lab.txt`);
    expect(buildDisposableTextFileContents(marker)).toContain(marker);
    expect(buildFileCreateOperation(marker, '42')).toMatchObject({
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      kind: 'fileCreate',
    });
    expect(buildFileUpdateOperation(fileArtifact)).toMatchObject({
      fileId: '9001',
      kind: 'fileUpdate',
    });
    expect(buildFileDeleteOperation(fileArtifact)).toMatchObject({
      fileId: '9001',
      kind: 'fileDelete',
    });
    expect(buildFileDeleteOperation(fileArtifact)).not.toHaveProperty('confirmation');

    expect(buildDisposableScriptName(marker)).toBe(`${marker}-script-file-lab.js`);
    expect(buildDisposableScriptContents(marker)).toContain('This file is not deployed or executed.');
    expect(buildScriptFileCreateOperation(marker, '43')).toMatchObject({
      fileName: `${marker}-script-file-lab.js`,
      fileType: 'JAVASCRIPT',
      folderId: '43',
      kind: 'fileCreate',
    });
    expect(buildScriptFileUpdateOperation(scriptArtifact)).toMatchObject({
      fileId: '9002',
      kind: 'fileUpdate',
    });
    expect(buildScriptFileDeleteOperation(scriptArtifact)).toMatchObject({
      fileId: '9002',
      kind: 'fileDelete',
    });
    expect(buildScriptFileDeleteOperation(scriptArtifact)).not.toHaveProperty('confirmation');

    expect(buildFileWriteAuditEntry(buildFileCreateOperation(marker, '42'), 'success', 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl', undefined, '2.x', {
      fileId: '8001',
      fileName: buildDisposableTextFileName(marker),
      folderId: '42',
      kind: 'fileCreate',
    })).toMatchObject({
      capabilityPath: '2.x',
      fieldId: 'folder',
      operation: 'fileCreate',
      recordId: expect.stringMatching(/^file-id-sha256:[a-f0-9]{64}$/),
      recordType: 'file',
      status: 'success',
    });
    const updateOperation = buildFileUpdateOperation(fileArtifact);
    const updateAudit = buildFileWriteAuditEntry(
      updateOperation,
      'error',
      'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl',
      undefined,
      '2.x',
      {
        fileId: '9003',
        fileName: fileArtifact.fileName,
        folderId: fileArtifact.folderId,
        kind: 'fileUpdate',
        outcome: 'unknown',
        replacedFileId: fileArtifact.fileId,
      },
    );
    const expectedOriginalTarget = `file-id-sha256:${sha256Hex(fileArtifact.fileId)}`;
    expect(updateAudit.recordId).toBe(expectedOriginalTarget);
    expect(updateAudit.beforePreview).toBe(`${expectedOriginalTarget.slice(0, 64)}...`);
    const minimizedScriptAudit = buildFileWriteAuditEntry(buildScriptFileCreateOperation(marker, '43'), 'error', 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl', 'blocked-no-client-api');
    expect(minimizedScriptAudit).toMatchObject({
      error: expect.stringMatching(/^error-sha256:[a-f0-9]+\.\.\.$/),
      fieldId: 'folder',
      operation: 'fileCreate',
      recordId: expect.stringMatching(/^folder-id-sha256:[a-f0-9]{64}$/),
      recordType: 'script-file',
      status: 'error',
    });
    expect(JSON.stringify(minimizedScriptAudit)).not.toContain('blocked-no-client-api');
  });

  it('keeps disposable file write labs available without global Power Mode', () => {
    const fileContainer = document.createElement('div');
    const scriptContainer = document.createElement('div');

    renderFileCabinetWriteLabPanel(fileContainer, { url: location.href });
    renderScriptFileLabPanel(scriptContainer, { url: location.href });

    expect(fileContainer.querySelector('[data-testid="file-write-preview"]')).not.toBeNull();
    expect(fileContainer.querySelector('button')).not.toBeNull();
    expect(scriptContainer.querySelector('[data-testid="script-file-write-preview"]')).not.toBeNull();
    expect(scriptContainer.querySelector('button')).not.toBeNull();
  });

  it('gives Script File Lab sole ownership of the exact Script upload assistant', () => {
    const scriptUploadUrl = [
      'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl',
      '?folder=42',
      '&restrictfolder=42',
      '&uploadrectype=script',
      '&target=scripts:scriptfile',
      '&restricttype=JAVASCRIPT',
    ].join('');
    document.head.innerHTML = '<base href="https://td3050000.app.netsuite.com/">';
    document.body.innerHTML = `
      <form action="${scriptUploadUrl}" method="post" enctype="multipart/form-data">
        <label for="scriptfile_upload">Script File</label>
        <input id="scriptfile_upload" name="mediafile" type="file">
        <button type="submit">Add File</button>
      </form>
    `;
    const fileContainer = document.createElement('div');
    const scriptContainer = document.createElement('div');
    document.body.append(fileContainer, scriptContainer);

    renderFileCabinetWriteLabPanel(fileContainer, { url: scriptUploadUrl }, true, true, 'off');
    renderScriptFileLabPanel(scriptContainer, { url: scriptUploadUrl }, true, true, 'off');

    expect(fileContainer.querySelector('[data-testid="native-file-upload-assistant"]')).toBeNull();
    expect(scriptContainer.querySelectorAll('[data-testid="native-file-upload-assistant"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-testid="native-file-upload-assistant"]')).toHaveLength(1);

    const scriptRecordContainer = document.createElement('div');
    renderScriptFileLabPanel(scriptRecordContainer, {
      url: 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1208',
    }, true, true, 'off');
    expect(scriptRecordContainer.querySelector('[data-testid="native-file-upload-assistant"]')).toBeNull();
  });

  it('keeps disposable file write labs locked until their destructive module toggles are enabled', () => {
    const fileContainer = document.createElement('div');
    const scriptContainer = document.createElement('div');

    renderFileCabinetWriteLabPanel(fileContainer, { url: location.href }, true, false);
    renderScriptFileLabPanel(scriptContainer, { url: location.href }, true, false);

    expect(fileContainer.textContent).toContain('Module disabled');
    expect(fileContainer.querySelector('button')).toBeNull();
    expect(scriptContainer.textContent).toContain('Module disabled');
    expect(scriptContainer.querySelector('button')).toBeNull();

    renderFileCabinetWriteLabPanel(fileContainer, { url: location.href }, true, true);
    renderScriptFileLabPanel(scriptContainer, { url: location.href }, true, true);

    expect(fileContainer.querySelector('[data-testid="file-write-preview"]')).not.toBeNull();
    expect(scriptContainer.querySelector('[data-testid="script-file-write-preview"]')).not.toBeNull();
  });

  it('creates a disposable File Cabinet file without an operation confirmation', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const fakeFile = {
      Type: { PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn((options: { contents: string; folder: string; name: string }) => ({
        save: vi.fn(() => {
          expect(options.name).toContain('-file-cabinet-lab.txt');
          expect(options.contents).toContain('RaccoDeck disposable File Cabinet Write Lab created file.');
          return '8101';
        }),
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderFileCabinetWriteLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=42' },
        true,
        true,
        'power-user',
      );

      expect(container.textContent).not.toContain('Power User mode active');
      expect(container.querySelector('[data-testid="file-write-confirmation"]')).toBeNull();
      container.querySelector<HTMLInputElement>('[data-testid="file-write-folder"]')!.value = '99';
      findButton(container, 'Create disposable file').click();
      await flush();
      await flush();

      expect(fakeFile.create).toHaveBeenCalledTimes(1);
      expect(fakeFile.create).toHaveBeenCalledWith(expect.objectContaining({ folder: '99' }));
      expect(container.textContent).toContain('File internal id');
      expect(container.textContent).toContain('Created disposable file 8101.');
      expect(container.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')?.value).toBe('8101');
      expect(container.textContent).not.toContain('Power User mode active');
      renderFileCabinetWriteLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=99' },
        true,
        true,
        'power-user',
      );
      expect(container.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')?.value).toBe('');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('creates a disposable Script File without an operation confirmation', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const fakeFile = {
      Type: { JAVASCRIPT: 'JAVASCRIPT' },
      create: vi.fn((options: { contents: string; folder: string; name: string }) => ({
        save: vi.fn(() => {
          expect(options.name).toContain('-script-file-lab.js');
          expect(options.contents).toContain('This file is not deployed or executed.');
          return '8201';
        }),
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderScriptFileLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=43' },
        true,
        true,
        'power-user',
      );

      expect(container.textContent).not.toContain('Power User mode active');
      expect(container.querySelector('[data-testid="script-file-write-confirmation"]')).toBeNull();
      container.querySelector<HTMLInputElement>('[data-testid="script-file-folder"]')!.value = '98';
      findButton(container, 'Create disposable script file').click();
      await flush();
      await flush();

      expect(fakeFile.create).toHaveBeenCalledTimes(1);
      expect(fakeFile.create).toHaveBeenCalledWith(expect.objectContaining({ folder: '98' }));
      expect(container.textContent).toContain('Script file internal id');
      expect(container.textContent).toContain('Created disposable script file 8201.');
      expect(container.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')?.value).toBe('8201');
      expect(container.textContent).not.toContain('Power User mode active');
      renderScriptFileLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=98' },
        true,
        true,
        'power-user',
      );
      expect(container.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')?.value).toBe('');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('deletes a disposable File Cabinet file without an operation confirmation', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const savedFiles: Record<string, { contents: string; folder: string; name: string }> = {};
    const fakeFile = {
      Type: { PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn((options: { contents: string; folder: string; name: string }) => ({
        save: vi.fn(() => {
          savedFiles['8301'] = { contents: options.contents, folder: options.folder, name: options.name };
          return '8301';
        }),
      })),
      delete: vi.fn(({ id }: { id: string }) => {
        delete savedFiles[id];
      }),
      load: vi.fn(({ id }: { id: string }) => ({
        folder: savedFiles[id]?.folder,
        getContents: () => savedFiles[id]?.contents ?? '',
        name: savedFiles[id]?.name,
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderFileCabinetWriteLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=44' },
        true,
        true,
        'power-user',
      );

      findButton(container, 'Create disposable file').click();
      await flush();
      await flush();

      expect(container.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')?.value).toBe('8301');
      expect(container.querySelector('[data-testid="file-delete-confirmation"]')).toBeNull();
      findButton(container, 'Delete disposable file').click();
      await flush();
      await flush();

      expect(fakeFile.delete).toHaveBeenCalledWith({ id: '8301' });
      expect(savedFiles['8301']).toBeUndefined();
      expect(container.textContent).toContain('Deleted disposable file 8301.');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('deletes a disposable Script File without an operation confirmation', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const savedFiles: Record<string, { contents: string; folder: string; name: string }> = {};
    const fakeFile = {
      Type: { JAVASCRIPT: 'JAVASCRIPT' },
      create: vi.fn((options: { contents: string; folder: string; name: string }) => ({
        save: vi.fn(() => {
          savedFiles['8401'] = { contents: options.contents, folder: options.folder, name: options.name };
          return '8401';
        }),
      })),
      delete: vi.fn(({ id }: { id: string }) => {
        delete savedFiles[id];
      }),
      load: vi.fn(({ id }: { id: string }) => ({
        folder: savedFiles[id]?.folder,
        getContents: () => savedFiles[id]?.contents ?? '',
        name: savedFiles[id]?.name,
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderScriptFileLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=45' },
        true,
        true,
        'power-user',
      );

      findButton(container, 'Create disposable script file').click();
      await flush();
      await flush();

      expect(container.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')?.value).toBe('8401');
      expect(container.querySelector('[data-testid="script-file-delete-confirmation"]')).toBeNull();
      findButton(container, 'Delete disposable script file').click();
      await flush();
      await flush();

      expect(fakeFile.delete).toHaveBeenCalledWith({ id: '8401' });
      expect(savedFiles['8401']).toBeUndefined();
      expect(container.textContent).toContain('Deleted disposable script file 8401.');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('unlocks File Cabinet delete controls when a disposable id is entered', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const marker = 'NSP-UAT-20260610-manual-file';
    const savedFiles: Record<string, { contents: string; folder: string; name: string }> = {
      8501: {
        contents: buildDisposableTextFileContents(marker),
        folder: '46',
        name: buildDisposableTextFileName(marker),
      },
    };
    const fakeFile = {
      delete: vi.fn(({ id }: { id: string }) => {
        delete savedFiles[id];
      }),
      load: vi.fn(({ id }: { id: string }) => ({
        folder: savedFiles[id]?.folder,
        getContents: () => savedFiles[id]?.contents ?? '',
        name: savedFiles[id]?.name,
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderFileCabinetWriteLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=46' },
        true,
        true,
        'power-user',
      );

      const markerInput = container.querySelector<HTMLInputElement>('[data-testid="file-write-marker"]')!;
      const artifactInput = container.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
      const deleteButton = findButton(container, 'Delete disposable file');
      artifactInput.value = '';
      artifactInput.dispatchEvent(new Event('input'));
      expect(deleteButton.disabled).toBe(true);
      expect(container.querySelector('[data-testid="file-delete-confirmation"]')).toBeNull();

      markerInput.value = marker;
      artifactInput.value = '8501';
      artifactInput.dispatchEvent(new Event('input'));

      expect(deleteButton.disabled).toBe(false);
      deleteButton.click();
      await flush();
      await flush();

      expect(fakeFile.delete).toHaveBeenCalledWith({ id: '8501' });
      expect(savedFiles['8501']).toBeUndefined();
      expect(container.textContent).toContain('Deleted disposable file 8501.');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('unlocks Script File replace/delete controls when a disposable id is entered', async () => {
    const container = document.createElement('div');
    const appendSpy = installInjectedPublicWriteRunner();
    const marker = 'NSP-UAT-20260610-manual-script';
    const savedFiles: Record<string, { contents: string; folder: string; name: string }> = {
      8601: {
        contents: buildDisposableScriptContents(marker),
        folder: '47',
        name: buildDisposableScriptName(marker),
      },
    };
    const fakeFile = {
      delete: vi.fn(({ id }: { id: string }) => {
        delete savedFiles[id];
      }),
      load: vi.fn(({ id }: { id: string }) => ({
        folder: savedFiles[id]?.folder,
        getContents: () => savedFiles[id]?.contents ?? '',
        name: savedFiles[id]?.name,
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);

    try {
      renderScriptFileLabPanel(
        container,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=47' },
        true,
        true,
        'power-user',
      );

      const markerInput = container.querySelector<HTMLInputElement>('[data-testid="script-file-marker"]')!;
      const artifactInput = container.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')!;
      const replaceButton = findButton(container, 'Replace disposable script file');
      const deleteButton = findButton(container, 'Delete disposable script file');
      artifactInput.value = '';
      artifactInput.dispatchEvent(new Event('input'));
      expect(replaceButton.disabled).toBe(true);
      expect(deleteButton.disabled).toBe(true);
      expect(container.querySelector('[data-testid="script-file-delete-confirmation"]')).toBeNull();

      markerInput.value = marker;
      artifactInput.value = '8601';
      artifactInput.dispatchEvent(new Event('input'));

      expect(replaceButton.disabled).toBe(false);
      expect(deleteButton.disabled).toBe(false);
      deleteButton.click();
      await flush();
      await flush();

      expect(fakeFile.delete).toHaveBeenCalledWith({ id: '8601' });
      expect(savedFiles['8601']).toBeUndefined();
      expect(container.textContent).toContain('Deleted disposable script file 8601.');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('enables manually entered file-lab delete ids without mode-specific confirmation UI', () => {
    const fileContainer = document.createElement('div');
    renderFileCabinetWriteLabPanel(
      fileContainer,
      { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=48' },
      true,
      true,
      'off',
    );
    const fileArtifactInput = fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
    const fileDelete = findButton(fileContainer, 'Delete disposable file');
    fileArtifactInput.value = '';
    fileArtifactInput.dispatchEvent(new Event('input'));
    expect(fileDelete.disabled).toBe(true);
    fileArtifactInput.value = '8701';
    fileArtifactInput.dispatchEvent(new Event('input'));
    expect(fileDelete.disabled).toBe(false);
    expect(fileContainer.querySelector('[data-testid="file-delete-confirmation"]')).toBeNull();

    const scriptContainer = document.createElement('div');
    renderScriptFileLabPanel(
      scriptContainer,
      { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=49' },
      true,
      true,
      'off',
    );
    const scriptArtifactInput = scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')!;
    const scriptDelete = findButton(scriptContainer, 'Delete disposable script file');
    scriptArtifactInput.value = '';
    scriptArtifactInput.dispatchEvent(new Event('input'));
    expect(scriptDelete.disabled).toBe(true);
    scriptArtifactInput.value = '8801';
    scriptArtifactInput.dispatchEvent(new Event('input'));
    expect(scriptDelete.disabled).toBe(false);
    expect(scriptContainer.querySelector('[data-testid="script-file-delete-confirmation"]')).toBeNull();
  });

  it('canonicalizes the File Cabinet root folder to zero for both write labs', () => {
    const rootUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl';
    const fileContainer = document.createElement('div');
    const scriptContainer = document.createElement('div');
    renderFileCabinetWriteLabPanel(fileContainer, { url: rootUrl }, true, true, 'off');
    renderScriptFileLabPanel(scriptContainer, { url: rootUrl }, true, true, 'off');
    expect(fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-folder"]')?.value).toBe('0');
    expect(scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-folder"]')?.value).toBe('0');
  });

  it('probes file-lab standalone capability without running file mutations', async () => {
    window.history.replaceState(null, '', '/app/common/media/mediaitem.nl?id=55');
    document.body.innerHTML = '<form><textarea id="mediaitemtxt" name="mediaitemtxt">NSP-UAT-20260610-probe</textarea><input type="submit" value="Save"><input type="button" value="Delete"></form>';
    const appendSpy = installInjectedPublicWriteRunner();
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const fakeFile = {
      create: vi.fn(),
      delete: vi.fn(),
      load: vi.fn(),
    };
    (window as any).require = (names: string[], resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      if (names[0] === 'N/file') resolve(fakeFile);
      else if (names[0] === 'N/record') resolve({ load: vi.fn(), submitFields: vi.fn() });
      else reject(new Error(`Unsupported module ${names[0]}`));
    };

    try {
      const fileContainer = document.createElement('div');
      renderFileCabinetWriteLabPanel(
        fileContainer,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=55' },
        true,
        true,
        'power-user',
      );

      expect(findButton(fileContainer, 'Copy capability JSON').disabled).toBe(true);
      findButton(fileContainer, 'Probe file capability').click();
      await flush();
      await flush();
      await flush();

      expect(fileContainer.textContent).toContain('File path: 2.x');
      expect(fileContainer.textContent).toContain('N/file: available');
      const fileCopy = findButton(fileContainer, 'Copy capability JSON');
      expect(fileCopy.disabled).toBe(false);
      fileCopy.click();
      await flush();
      expect(writeText).toHaveBeenCalledTimes(1);
      const filePayload = JSON.parse(writeText.mock.calls[0][0]);
      expect(filePayload).toMatchObject({
        featureId: 'file-cabinet-write-lab',
        page: {
          id: '55',
          origin: 'https://td3050000.app.netsuite.com',
          pathname: '/app/common/media/mediaitem.nl',
        },
        report: {
          recommendedFilePath: '2.x',
        },
      });
      expect(writeText.mock.calls[0][0]).not.toContain('?id=55');

      const scriptContainer = document.createElement('div');
      renderScriptFileLabPanel(
        scriptContainer,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=55' },
        true,
        true,
        'power-user',
      );

      findButton(scriptContainer, 'Probe script file capability').click();
      await flush();
      await flush();
      await flush();

      expect(scriptContainer.textContent).toContain('File path: 2.x');
      expect(scriptContainer.textContent).toContain('N/file: available');
      findButton(scriptContainer, 'Copy capability JSON').click();
      await flush();
      expect(writeText).toHaveBeenCalledTimes(2);
      expect(JSON.parse(writeText.mock.calls[1][0])).toMatchObject({
        featureId: 'script-file-lab',
        page: {
          id: '55',
          pathname: '/app/common/media/mediaitem.nl',
        },
        report: {
          recommendedFilePath: '2.x',
        },
      });
      expect(fakeFile.create).not.toHaveBeenCalled();
      expect(fakeFile.delete).not.toHaveBeenCalled();
      expect(fakeFile.load).not.toHaveBeenCalled();
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('treats malformed file-lab delete runner success as an error', async () => {
    const fileContainer = document.createElement('div');
    let appendSpy = installMalformedFileDeleteRunner();
    try {
      renderFileCabinetWriteLabPanel(
        fileContainer,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50' },
        true,
        true,
        'off',
      );
      fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-marker"]')!.value = 'NSP-UAT-20260610-malformed-file';
      const fileArtifact = fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
      fileArtifact.value = '8901';
      fileArtifact.dispatchEvent(new Event('input'));

      findButton(fileContainer, 'Delete disposable file').click();
      await flush();
      await flush();

      expect(fileContainer.textContent).toContain('Page operation result did not match the requested operation.');
      expect(fileContainer.textContent).not.toContain('Deleted disposable file 8901.');
      expect(appendSpy).toHaveBeenCalledOnce();

      fileArtifact.value = '8902';
      fileArtifact.dispatchEvent(new Event('input'));
      findButton(fileContainer, 'Delete disposable file').click();
      await flush();
      await flush();
      expect(appendSpy).toHaveBeenCalledTimes(2);

      const reopened = document.createElement('div');
      renderFileCabinetWriteLabPanel(
        reopened,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50' },
        true,
        true,
        'off',
      );
      const reopenedArtifact = reopened.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
      reopenedArtifact.value = '8901';
      reopenedArtifact.dispatchEvent(new Event('input'));
      findButton(reopened, 'Delete disposable file').click();
      await flush();
      expect(appendSpy).toHaveBeenCalledTimes(2);
      expect(reopened.textContent).toContain('unresolved prior outcome');
    } finally {
      appendSpy.mockRestore();
    }

    const scriptContainer = document.createElement('div');
    appendSpy = installMalformedFileDeleteRunner();
    try {
      renderScriptFileLabPanel(
        scriptContainer,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=51' },
        true,
        true,
        'off',
      );
      scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-marker"]')!.value = 'NSP-UAT-20260610-malformed-script';
      const scriptArtifact = scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')!;
      scriptArtifact.value = '9001';
      scriptArtifact.dispatchEvent(new Event('input'));

      findButton(scriptContainer, 'Delete disposable script file').click();
      await flush();
      await flush();

      expect(scriptContainer.textContent).toContain('Page operation result did not match the requested operation.');
      expect(scriptContainer.textContent).not.toContain('Deleted disposable script file 9001.');
      expect(appendSpy).toHaveBeenCalledOnce();

      scriptArtifact.value = '9002';
      scriptArtifact.dispatchEvent(new Event('input'));
      findButton(scriptContainer, 'Delete disposable script file').click();
      await flush();
      await flush();
      expect(appendSpy).toHaveBeenCalledTimes(2);

      const reopened = document.createElement('div');
      renderScriptFileLabPanel(
        reopened,
        { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=51' },
        true,
        true,
        'off',
      );
      const reopenedArtifact = reopened.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')!;
      reopenedArtifact.value = '9001';
      reopenedArtifact.dispatchEvent(new Event('input'));
      findButton(reopened, 'Delete disposable script file').click();
      await flush();
      expect(appendSpy).toHaveBeenCalledTimes(2);
      expect(reopened.textContent).toContain('unresolved prior outcome');
    } finally {
      appendSpy.mockRestore();
    }
  });

  it('prevents a second File Lab dispatch after remount while the first is still in flight', async () => {
    let releaseRunner: ((value: unknown) => void) | undefined;
    const runner = vi.fn((_message: unknown) => new Promise((resolve) => {
      releaseRunner = resolve;
    }));
    browserMock.runtime.sendMessage.mockImplementation(runner);
    const url = 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50';
    const first = document.createElement('div');
    renderFileCabinetWriteLabPanel(first, { url }, true, true, 'off');
    const firstArtifact = first.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
    firstArtifact.value = '8910';
    firstArtifact.dispatchEvent(new Event('input'));
    findButton(first, 'Delete disposable file').click();
    await vi.waitFor(() => expect(runner).toHaveBeenCalledOnce());

    const reopened = document.createElement('div');
    renderFileCabinetWriteLabPanel(reopened, { url }, true, true, 'off');
    const reopenedArtifact = reopened.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
    reopenedArtifact.value = '8910';
    reopenedArtifact.dispatchEvent(new Event('input'));
    findButton(reopened, 'Delete disposable file').click();
    await flush();

    expect(runner).toHaveBeenCalledOnce();
    expect(reopened.textContent).toContain('already in progress');
    const firstRequest = runner.mock.calls[0]?.[0] as { correlationId?: unknown } | undefined;
    if (typeof firstRequest?.correlationId !== 'string') throw new Error('Missing runner correlation id.');
    releaseRunner?.({
      correlationId: firstRequest.correlationId,
      result: {
        data: {
          capabilityPath: '2.x',
          fileId: '8910',
          fileName: 'safe.txt',
          folderId: '50',
          kind: 'fileDelete',
        },
        ok: true,
      },
      source: 'nsp:page-write-operation-response',
    });
    await flush();
  });

  it('releases the File Lab reservation after a locally invalid payload is blocked', async () => {
    const runner = vi.fn();
    browserMock.runtime.sendMessage.mockImplementation(runner);
    const container = document.createElement('div');
    renderFileCabinetWriteLabPanel(
      container,
      { url: 'https://td3050000.app.netsuite.com/app/common/media/mediaitemfolders.nl?folder=50' },
      true,
      true,
      'off',
    );
    container.querySelector<HTMLInputElement>('[data-testid="file-write-marker"]')!.value = '../unsafe';
    const create = findButton(container, 'Create disposable file');
    create.click();
    await flush();
    await flush();
    expect(container.textContent).toContain('local payload is invalid');
    create.click();
    await flush();
    await flush();
    expect(container.textContent).toContain('local payload is invalid');
    expect(container.textContent).not.toContain('already in progress');
    expect(runner).not.toHaveBeenCalled();
  });

  it('creates, replaces, and deletes explicit file ids without treating the naming marker as authorization', async () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    const savedFiles: Record<string, { contents: string; folder: string; name: string }> = {};
    let nextId = 8000;
    const fakeFile = {
      Type: { JAVASCRIPT: 'JAVASCRIPT', PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn((options: { contents: string; folder: string; name: string }) => ({
        save: vi.fn(() => {
          const id = String(++nextId);
          savedFiles[id] = { contents: options.contents, folder: options.folder, name: options.name };
          return id;
        }),
      })),
      delete: vi.fn(({ id }: { id: string }) => {
        delete savedFiles[id];
      }),
      load: vi.fn(({ id }: { id: string }) => ({
        folder: savedFiles[id]?.folder,
        getContents: () => savedFiles[id]?.contents ?? '',
        name: savedFiles[id]?.name,
      })),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);
    installPublicWriteRunner();

    const createDraft = buildFileCreateOperation(marker, '42');
    const create = await requestPublicWriteRunner(createDraft as any);
    expect(create.ok).toBe(true);
    expect(create.data.fileId).toBe('8001');
    expect(savedFiles['8001'].name).toContain(marker);

    installPublicWriteRunner();
    const updateDraft = buildFileUpdateOperation({
      fileId: '8001',
      fileName: buildDisposableTextFileName(marker),
      folderId: '42',
      marker,
    });
    const update = await requestPublicWriteRunner(updateDraft as any);
    expect(update.ok).toBe(true);
    expect(update.data.replacedFileId).toBe('8001');
    expect(savedFiles['8001']).toBeUndefined();
    expect(savedFiles['8002'].contents).toContain('updated');

    installPublicWriteRunner();
    const deletion = await requestPublicWriteRunner(buildFileDeleteOperation({
      fileId: '8002',
      fileName: buildDisposableTextFileName(marker),
      folderId: '42',
      marker,
    }) as any);
    expect(deletion.ok).toBe(true);
    expect(fakeFile.delete).toHaveBeenCalledWith({ id: '8002' });
  });

  it('returns an unobservable create outcome when save throws or returns an invalid id', async () => {
    const marker = 'NSP-UAT-20260522-create-unknown';
    for (const save of [
      vi.fn(() => { throw new Error('applied then disconnected'); }),
      vi.fn(() => ''),
    ]) {
      const fakeFile = {
        Type: { PLAINTEXT: 'PLAINTEXT' },
        create: vi.fn(() => ({ save })),
        delete: vi.fn(),
        load: vi.fn(),
      };
      (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);
      installPublicWriteRunner();

      const result = await requestPublicWriteRunner(buildFileCreateOperation(marker, '42') as any);

      expect(result).toMatchObject({
        data: {
          cleanup: { step: 'verify-created-file' },
          kind: 'fileCreate',
          outcome: 'unknown',
        },
        ok: true,
      });
      expect(result.data).not.toHaveProperty('fileId');
      expect(fakeFile.delete).not.toHaveBeenCalled();
    }
  });

  it('never deletes the original when replacement save is unobservable or returns the original id', async () => {
    const marker = 'NSP-UAT-20260522-update-unknown';
    const operation = buildFileUpdateOperation({
      fileId: '8001',
      fileName: buildDisposableTextFileName(marker),
      folderId: '42',
      marker,
    });
    if (operation.kind !== 'fileUpdate') throw new Error('Expected a file update fixture.');
    const saveBehaviors = [
      () => { throw new Error('applied then disconnected'); },
      () => '',
      () => '8001',
    ];
    for (const saveBehavior of saveBehaviors) {
      const fakeFile = {
        Type: { PLAINTEXT: 'PLAINTEXT' },
        create: vi.fn(() => ({ save: vi.fn(saveBehavior) })),
        delete: vi.fn(),
        load: vi.fn(() => ({ folder: '42', name: operation.fileName })),
      };
      (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);
      installPublicWriteRunner();

      const result = await requestPublicWriteRunner(operation as any);

      expect(result).toMatchObject({
        data: {
          cleanup: { originalFileId: '8001', step: 'verify-created-file' },
          kind: 'fileUpdate',
          outcome: 'unknown',
        },
        ok: true,
      });
      expect(result.data).not.toHaveProperty('fileId');
      expect(fakeFile.delete).not.toHaveBeenCalled();
    }
  });

  it('reports original deletion as unknown when replacement delete applies then throws', async () => {
    const marker = 'NSP-UAT-20260522-update-delete-unknown';
    const operation = buildFileUpdateOperation({
      fileId: '8001',
      fileName: buildDisposableTextFileName(marker),
      folderId: '42',
      marker,
    });
    if (operation.kind !== 'fileUpdate') throw new Error('Expected a file update fixture.');
    let originalPresent = true;
    const fakeFile = {
      Type: { PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn(() => ({ save: vi.fn(() => '8002') })),
      delete: vi.fn(() => {
        originalPresent = false;
        throw new Error('applied then disconnected');
      }),
      load: vi.fn(() => ({ folder: '42', name: operation.fileName })),
    };
    (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner(operation as any);

    expect(originalPresent).toBe(false);
    expect(result).toMatchObject({
      data: {
        cleanup: {
          createdFileId: '8002',
          originalFileId: '8001',
          step: 'verify-original-file',
        },
        fileId: '8002',
        kind: 'fileUpdate',
        outcome: 'unknown',
        replacedFileId: '8001',
      },
      ok: true,
    });
    expect(result.data.cleanup.guidance).not.toContain('original remains');
    expect(fakeFile.delete).toHaveBeenCalledOnce();
  });

  it('matches TextEncoder hashes for astral text and isolated UTF-16 surrogates', async () => {
    const savedContents: string[] = [];
    const fakeFile = {
      Type: { PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn(({ contents }: { contents: string }) => ({
        save: vi.fn(() => {
          savedContents.push(contents);
          return String(8100 + savedContents.length);
        }),
      })),
    };
    (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);

    for (const [index, contents] of ['astral 🚀', 'isolated \ud800 surrogate'].entries()) {
      installPublicWriteRunner();
      const result = await requestPublicWriteRunner({
        contentHash: hashFileWriteContents(contents),
        contents,
        fileName: `utf8-${index}.txt`,
        fileType: 'PLAINTEXT',
        folderId: '42',
        kind: 'fileCreate',
      });
      expect(result.ok).toBe(true);
    }
    expect(savedContents).toEqual(['astral 🚀', 'isolated \ud800 surrogate']);
  });

  it('snapshots delete metadata before the effect and never reads the deleted object afterwards', async () => {
    let deleted = false;
    const nameReads = vi.fn(() => {
      if (deleted) throw new Error('post-delete name read');
      return 'safe-file.txt';
    });
    const folderReads = vi.fn(() => {
      if (deleted) throw new Error('post-delete folder read');
      return '42';
    });
    const existing = Object.defineProperties({}, {
      folder: { get: folderReads },
      name: { get: nameReads },
    });
    const deleteFile = vi.fn(() => { deleted = true; });
    const fakeFile = {
      delete: deleteFile,
      load: vi.fn(() => existing),
    };
    (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({ fileId: '8002', kind: 'fileDelete' });

    expect(result).toMatchObject({
      data: {
        fileId: '8002',
        fileName: 'safe-file.txt',
        folderId: '42',
        kind: 'fileDelete',
      },
      ok: true,
    });
    expect(nameReads).toHaveBeenCalledOnce();
    expect(folderReads).toHaveBeenCalledOnce();
    expect(deleteFile).toHaveBeenCalledOnce();
  });

  it('returns an unobservable delete outcome when the native delete throws after invocation', async () => {
    const fakeFile = {
      delete: vi.fn(() => { throw new Error('applied then disconnected'); }),
      load: vi.fn(() => ({ folder: '42', name: 'safe-file.txt' })),
    };
    (window as any).require = (_names: string[], resolve: (module: unknown) => void) => resolve(fakeFile);
    installPublicWriteRunner();

    const result = await requestPublicWriteRunner({ fileId: '8002', kind: 'fileDelete' });

    expect(result).toMatchObject({
      data: {
        cleanup: { step: 'verify-deleted-file' },
        fileId: '8002',
        fileName: 'safe-file.txt',
        folderId: '42',
        kind: 'fileDelete',
        outcome: 'unknown',
      },
      ok: true,
    });
    expect(fakeFile.delete).toHaveBeenCalledOnce();
  });

  it('blocks file create/update before N/file when the technical content hash does not match', async () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    const fakeFile = {
      Type: { PLAINTEXT: 'PLAINTEXT' },
      create: vi.fn(),
    };
    (window as any).require = (_names: string[], resolve: (fileModule: unknown) => void) => resolve(fakeFile);
    installPublicWriteRunner();

    const draft = buildFileCreateOperation(marker, '42');
    const wrongHash = await requestPublicWriteRunner({
      ...draft,
      contentHash: '00000000',
    } as any);

    expect(wrongHash.ok).toBe(false);
    expect(wrongHash.error).toContain('File write content hash did not match');
    expect(fakeFile.create).not.toHaveBeenCalled();
  });

  it('blocks disposable file writes with a clear standalone capability error when N/file is unavailable', async () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    (window as any).require = (_names: string[], _resolve: (module: unknown) => void, reject: (error: Error) => void) => {
      reject(new Error('Invalid module dependency: N/file'));
    };
    installPublicWriteRunner();

    const draft = buildFileCreateOperation(marker, '42');
    const result = await requestPublicWriteRunner(draft as any);

    expect(result.ok).toBe(false);
    expect(result.error).toContain('blocked-no-client-api');
    expect(result.error).toContain('N/file is not available');
  });

  it('detects static standalone write capability hints from visible DOM and globals', () => {
    document.body.innerHTML = '<form><textarea id="mediaitemtxt" name="mediaitemtxt"></textarea><input type="submit" value="Save"></form>';
    const report = detectStaticWriteCapabilities({
      nlapiGetRecordId: () => '123',
      nlapiGetRecordType: () => 'salesorder',
      nlapiSubmitField: () => undefined,
      require: () => undefined,
    }, document, '/app/common/media/mediaitem.nl?id=55');

    expect(report.suiteScript2.hasRequire).toBe(true);
    expect(report.suiteScript1.submitField).toBe(true);
    expect(report.domNative.fileCabinetPage).toBe(true);
    expect(report.domNative.saveControl).toBe(true);
    expect(report.recommendedRecordPath).toBe('2.x');
  });

  it('classifies UI-assisted File Cabinet targets and keeps unsafe actions blocked', () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    document.body.innerHTML = `
      <form>
        <input name="name" value="${marker}-file-cabinet-lab.txt">
        <textarea id="mediaitemtxt" name="mediaitemtxt">${marker}\noriginal contents</textarea>
        <input type="submit" value="Save">
        <input type="button" value="Delete">
      </form>
    `;
    const report = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitem.nl?id=8001', {
      fileId: '8001',
      fileName: `${marker}-file-cabinet-lab.txt`,
      marker,
    });

    expect(report.fileCabinetPage).toBe(true);
    expect(report.pageKind).toBe('text-editor');
    expect(report.markerVisible).toBe(true);
    expect(report.actions.update.ready).toBe(true);
    expect(report.actions.delete.ready).toBe(true);
    expect(report.actions.create.ready).toBe(false);
    expect(report.actions.create.blockers).toContain('A visible or typed target folder id is required.');
    expect(report.actions.create.blockers).toContain('Open a File Cabinet folder or new-file form, not an existing item page.');
    expect(formatFileCabinetUiWorkflowSummary(report).join('\n')).toContain('Ready actions: update, delete');
  });

  it('requires visible disposable marker evidence before UI-assisted File Cabinet create is ready', () => {
    const marker = 'NSP-UAT-20260612-create-file';
    document.body.innerHTML = `
      <form>
        <input id="mediafile" name="mediafile" type="file">
        <input type="submit" value="Add File">
      </form>
    `;
    const genericUpload = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitemfolders.nl?folder=42', {
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });

    expect(genericUpload.actions.create.ready).toBe(false);
    expect(genericUpload.actions.create.blockers).toContain('No visible native text/source editor was found.');

    document.body.innerHTML = `
      <form>
        <input id="filename" name="filename" value="${marker}-file-cabinet-lab.txt">
        <input id="mediafile" name="mediafile" type="file">
        <input type="submit" value="Add File">
      </form>
    `;
    const markerOnlyUpload = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitemfolders.nl?folder=42', {
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });

    expect(markerOnlyUpload.markerVisible).toBe(true);
    expect(markerOnlyUpload.actions.create.ready).toBe(false);
    expect(markerOnlyUpload.actions.create.blockers).toContain('No visible native text/source editor was found.');

    document.body.innerHTML = `
      <form>
        <input id="mediafile" name="mediafile" type="file">
        <textarea id="description" name="description">${marker}</textarea>
        <input type="submit" value="Save">
      </form>
    `;
    const descriptionOnlyUpload = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitem.nl?folder=42', {
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });

    expect(descriptionOnlyUpload.markerVisible).toBe(true);
    expect(descriptionOnlyUpload.hasTextEditor).toBe(false);
    expect(descriptionOnlyUpload.actions.create.ready).toBe(false);
    expect(descriptionOnlyUpload.actions.create.blockers).toContain('No visible native text/source editor was found.');

    document.body.innerHTML = `
      <form>
        <input id="filename" name="filename" value="${marker}-file-cabinet-lab.txt">
        <textarea id="mediaitemtxt" name="mediaitemtxt">${marker}\ncreated contents</textarea>
        <input type="submit" value="Add File">
      </form>
    `;
    const markedNewFile = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitem.nl?folder=42', {
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });

    expect(markedNewFile.fileId).toBe('');
    expect(markedNewFile.markerVisible).toBe(true);
    expect(markedNewFile.actions.create.ready).toBe(true);
  });

  it('ignores disabled native File Cabinet controls when recommending DOM-assisted writes', () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    document.body.innerHTML = `
      <form>
        <input id="folder" name="folder" type="hidden" value="42">
        <input id="mediafile" name="mediafile" type="file" disabled>
        <button id="mediafile_b" type="button" disabled>Add File</button>
        <button id="deleteaction" type="button">Delete Files</button>
      </form>
    `;
    const report = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitemfolders.nl?folder=42', {
      fileId: '8001',
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });
    const capabilities = detectStaticWriteCapabilities({}, document, '/app/common/media/mediaitemfolders.nl?folder=42');

    expect(report.hasFileInput).toBe(false);
    expect(report.hasSaveControl).toBe(false);
    expect(report.actions.create.ready).toBe(false);
    expect(report.actions.update.blockers).toContain('Open the disposable File Cabinet item page with its id in the URL.');
    expect(report.actions.delete.blockers).toContain('Open the disposable File Cabinet item page with its id in the URL.');
    expect(capabilities.domNative.fileInput).toBe(false);
    expect(capabilities.recommendedFilePath).toBe('none');
  });

  it('ignores hidden native File Cabinet controls when recommending DOM-assisted writes', () => {
    const marker = 'NSP-UAT-20260612-hidden-file';
    document.body.innerHTML = `
      <form style="display: none">
        <input id="mediafile" name="mediafile" type="file">
        <textarea>${marker}</textarea>
        <input type="submit" value="Save">
        <input type="button" value="Delete">
      </form>
      <div id="nsp-command-center">
        <input id="nsp-upload" type="file">
        <textarea>${marker}</textarea>
        <button>Save</button>
        <button>Delete</button>
      </div>
    `;
    const report = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitemfolders.nl?folder=42', {
      fileId: '9101',
      fileName: `${marker}-file-cabinet-lab.txt`,
      folderId: '42',
      marker,
    });
    const capabilities = detectStaticWriteCapabilities({}, document, '/app/common/media/mediaitemfolders.nl?folder=42');

    expect(report.hasFileInput).toBe(false);
    expect(report.hasTextEditor).toBe(false);
    expect(report.hasSaveControl).toBe(false);
    expect(report.hasDeleteControl).toBe(false);
    expect(report.markerVisible).toBe(false);
    expect(capabilities.domNative.fileInput).toBe(false);
    expect(capabilities.domNative.textEditor).toBe(false);
    expect(capabilities.domNative.saveControl).toBe(false);
    expect(capabilities.domNative.deleteControl).toBe(false);
    expect(capabilities.recommendedFilePath).toBe('none');
  });

  it('reports clear UI-assisted blockers for wrong disposable file targets', () => {
    const marker = 'NSP-UAT-20260522-1535-file';
    document.body.innerHTML = '<form><textarea id="mediaitemtxt" name="mediaitemtxt">seed contents</textarea><input type="submit" value="Save"></form>';
    const report = detectFileCabinetUiWorkflow(document, '/app/common/media/mediaitem.nl?id=8001', {
      fileId: '9999',
      fileName: 'seed-file.txt',
      marker,
    });

    expect(report.actions.update.ready).toBe(false);
    expect(report.actions.update.blockers).toContain('Current File Cabinet item id does not match the disposable file id.');
    expect(report.actions.delete.blockers).toContain('No visible native Delete control was found.');
  });

  it('copies marker-aware UI-assisted file target evidence without URL secrets', async () => {
    const marker = 'NSP-UAT-20260610-ui-target';
    const targetUrl = 'https://td3050000.app.netsuite.com/app/common/media/mediaitem.nl?id=8001&folder=42&h=secret';
    window.history.replaceState(null, '', '/app/common/media/mediaitem.nl?id=8001&folder=42&h=secret');
    document.body.innerHTML = `
      <form>
        <input name="name" value="${marker}-file-cabinet-lab.txt">
        <textarea id="mediaitemtxt" name="mediaitemtxt">${marker}\noriginal contents</textarea>
        <input type="submit" value="Save">
        <input type="button" value="Delete">
      </form>
      <div id="nsp-command-center"><textarea>NSP-UAT-contaminant</textarea></div>
    `;
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const contaminant = detectFileCabinetUiWorkflow(document, targetUrl, {
      fileId: '8001',
      fileName: 'seed-file.txt',
      marker: 'NSP-UAT-contaminant',
    });
    expect(contaminant.markerVisible).toBe(false);

    const fileContainer = document.createElement('div');
    renderFileCabinetWriteLabPanel(fileContainer, { url: targetUrl }, true, true, 'off');
    fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-marker"]')!.value = marker;
    fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-folder"]')!.value = '42';
    const fileArtifact = fileContainer.querySelector<HTMLInputElement>('[data-testid="file-write-artifact"]')!;
    fileArtifact.value = '8001';
    fileArtifact.dispatchEvent(new Event('input'));

    findButton(fileContainer, 'Copy UI target JSON').click();
    await flush();

    expect(writeText).toHaveBeenCalledTimes(1);
    const filePayload = JSON.parse(writeText.mock.calls[0][0]);
    expect(filePayload).toMatchObject({
      featureId: 'file-cabinet-write-lab',
      page: {
        folderId: '42',
        id: '8001',
        origin: 'https://td3050000.app.netsuite.com',
        pathname: '/app/common/media/mediaitem.nl',
      },
      report: {
        actions: {
          delete: { ready: true },
          update: { ready: true },
        },
        markerVisible: true,
      },
      target: {
        fileId: '8001',
        fileName: `${marker}-file-cabinet-lab.txt`,
        folderId: '42',
        marker,
      },
    });
    expect(filePayload.target.confirmation).toBeUndefined();
    expect(writeText.mock.calls[0][0]).not.toContain('h=secret');
    expect(writeText.mock.calls[0][0]).not.toContain('DELETE 8001');
    expect(writeText.mock.calls[0][0]).not.toContain('?');

    const scriptContainer = document.createElement('div');
    renderScriptFileLabPanel(scriptContainer, { url: targetUrl }, true, true, 'off');
    scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-marker"]')!.value = marker;
    scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-folder"]')!.value = '42';
    const scriptArtifact = scriptContainer.querySelector<HTMLInputElement>('[data-testid="script-file-artifact"]')!;
    scriptArtifact.value = '8001';
    scriptArtifact.dispatchEvent(new Event('input'));

    findButton(scriptContainer, 'Copy UI target JSON').click();
    await flush();

    expect(writeText).toHaveBeenCalledTimes(2);
    expect(JSON.parse(writeText.mock.calls[1][0])).toMatchObject({
      featureId: 'script-file-lab',
      report: {
        actions: {
          delete: { ready: true },
          update: { ready: true },
        },
        markerVisible: true,
      },
      target: {
        fileName: `${marker}-script-file-lab.js`,
        marker,
      },
    });
  });
  it('audits before delegating only the visible native Delete control', async () => {
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span><button id="native-delete">Delete</button><button id="hidden-delete" hidden>Delete</button>';
    const events: string[] = [];
    const nativeDelete = document.querySelector<HTMLButtonElement>('#native-delete')!;
    const publicIntent = vi.fn();
    nativeDelete.addEventListener('nsp:native-record-action-intent', publicIntent);
    nativeDelete.addEventListener('click', () => events.push('click'));
    const intent = { id: 'native-delete-intent', status: 'intent-recorded' } as any;
    const authorized = { ...intent, status: 'delegation-authorized' } as any;
    const beginAudit = vi.fn(async () => { events.push('begin'); return intent; });
    const authorizeAudit = vi.fn(async () => { events.push('authorize'); return authorized; });
    const completeAudit = vi.fn(async () => { events.push('complete'); return {} as any; });
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation: authorizeAudit,
      beginHighRiskAction: beginAudit,
      completeHighRiskAction: completeAudit,
      recordEditorEnabled: true,
    });

    const button = container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!;

    button.click();

    await flush();

    expect(events).toEqual(['begin', 'authorize', 'click', 'complete']);
    expect(beginAudit).toHaveBeenCalledWith(expect.objectContaining({
      actionId: 'delegate-native-delete',
      featureId: 'record-editor-power-mode',
      operation: 'recordDelete',
      role: 'Administrator',
      riskLevel: 'destructive',
      targetUrl: location.href,
    }));
    expect(authorizeAudit).toHaveBeenCalledWith(intent, expect.objectContaining({
      result: expect.stringContaining('authorized'),
    }));
    expect(completeAudit).toHaveBeenCalledWith(authorized, expect.objectContaining({
      status: 'delegated-unobservable',
    }));
    expect(completeAudit).toHaveBeenCalledTimes(1);
    expect(publicIntent).not.toHaveBeenCalled();
    const nativeDeleteAudit = (beginAudit.mock.calls as unknown[][])[0]?.[0] as any;
    expect(nativeDeleteAudit.safeguards).toMatchObject({
      backup: { hash: 'not-applicable', state: 'not-created' },
      dryRun: false,
      payload: { hash: expect.stringMatching(/^sha256:[a-f0-9]{64}$/) },
    });
  });
  it('blocks native Delete delegation when intent audit cannot be stored', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123');
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123' }, {}, {
      authorizeHighRiskDelegation: vi.fn(async (intent) => ({ ...intent, status: 'delegation-authorized' } as any)),
      beginHighRiskAction: vi.fn(async () => { throw new Error('storage unavailable'); }),
      completeHighRiskAction: vi.fn(async () => ({} as any)),
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(container.textContent).toContain('could not be recorded');
  });
  it('blocks native Delete when delegation authorization persistence fails', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation: vi.fn(async () => { throw new Error('storage unavailable'); }),
      beginHighRiskAction: vi.fn(async () => ({ id: 'intent', status: 'intent-recorded' } as any)),
      completeHighRiskAction: vi.fn(async () => ({} as any)),
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(container.textContent).toContain('authorization could not be recorded');
  });
  it('keeps the native Delete effect when terminal audit persistence fails after the click', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const intent = { id: 'intent', status: 'intent-recorded' } as any;
    const authorized = { ...intent, status: 'delegation-authorized' } as any;
    const completeHighRiskAction = vi.fn(async () => { throw new Error('storage unavailable'); });
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation: vi.fn(async () => authorized),
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(nativeClick).toHaveBeenCalledOnce();
    expect(completeHighRiskAction).toHaveBeenCalledTimes(1);
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      authorized,
      expect.objectContaining({ status: 'delegated-unobservable' }),
    );
    expect(container.textContent).toContain('terminal audit could not be recorded');
  });
  it('blocks native Delete when its DOM control becomes stale while intent storage is pending', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeDelete = document.querySelector<HTMLButtonElement>('#native-delete')!;
    const nativeClick = vi.fn();
    nativeDelete.addEventListener('click', nativeClick);
    let resolveIntent!: (value: any) => void;
    const beginHighRiskAction = vi.fn(() => new Promise<any>((resolve) => { resolveIntent = resolve; }));
    const authorizeHighRiskDelegation = vi.fn(async (intent) => ({ ...intent, status: 'delegation-authorized' } as any));
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const container = document.createElement('div');
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation,
      beginHighRiskAction,
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    nativeDelete.remove();
    resolveIntent({ id: 'intent', status: 'intent-recorded' });
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(authorizeHighRiskDelegation).not.toHaveBeenCalled();
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'intent' }),
      expect.objectContaining({ status: 'blocked' }),
    );
  });
  it('revalidates navigation and record identity immediately after authorization', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const intent = { id: 'intent', status: 'intent-recorded' } as any;
    const authorized = { ...intent, status: 'delegation-authorized' } as any;
    const authorizeHighRiskDelegation = vi.fn(async () => {
      window.history.replaceState(null, '', '/app/accounting/transactions/salesord.nl?id=999');
      return authorized;
    });
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const container = document.createElement('div');
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation,
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(completeHighRiskAction).toHaveBeenCalledTimes(1);
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      authorized,
      expect.objectContaining({ status: 'blocked' }),
    );
  });
  it('blocks native Delete when the visible role changes during authorization', async () => {
    document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span><button id="native-delete">Delete</button>';
    const role = document.querySelector<HTMLElement>('#spn_cRR_d1')!;
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const intent = { id: 'intent', status: 'intent-recorded' } as any;
    const authorized = { ...intent, status: 'delegation-authorized' } as any;
    let resolveAuthorization!: (value: any) => void;
    const authorizeHighRiskDelegation = vi.fn(() => new Promise<any>((resolve) => {
      resolveAuthorization = resolve;
    }));
    const beginHighRiskAction = vi.fn(async () => intent);
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const container = document.createElement('div');
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation,
      beginHighRiskAction,
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await vi.waitFor(() => expect(authorizeHighRiskDelegation).toHaveBeenCalledOnce());
    expect(beginHighRiskAction).toHaveBeenCalledWith(expect.objectContaining({ role: 'Administrator' }));
    role.textContent = 'Custom Role';
    resolveAuthorization(authorized);
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(completeHighRiskAction).toHaveBeenCalledTimes(1);
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      authorized,
      expect.objectContaining({ status: 'blocked' }),
    );
  });
  it('blocks native Delete when its owning panel is disposed during authorization', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeClick = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-delete')!.addEventListener('click', nativeClick);
    const intent = { id: 'intent', status: 'intent-recorded' } as any;
    let resolveAuthorization!: (value: any) => void;
    const authorizeHighRiskDelegation = vi.fn(() => new Promise<any>((resolve) => {
      resolveAuthorization = resolve;
    }));
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const container = document.createElement('div');
    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation,
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await vi.waitFor(() => expect(authorizeHighRiskDelegation).toHaveBeenCalledOnce());
    container.textContent = '';
    resolveAuthorization({ ...intent, status: 'delegation-authorized' });
    await flush();

    expect(nativeClick).not.toHaveBeenCalled();
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'delegation-authorized' }),
      expect.objectContaining({ status: 'blocked' }),
    );
  });
  it('records one error terminal when the authorized native Delete click throws', async () => {
    document.body.innerHTML = '<button id="native-delete">Delete</button>';
    const nativeDelete = document.querySelector<HTMLButtonElement>('#native-delete')!;
    vi.spyOn(nativeDelete, 'click').mockImplementation(() => {
      throw new Error('native click failed');
    });
    const intent = { id: 'intent', status: 'intent-recorded' } as any;
    const authorized = { ...intent, status: 'delegation-authorized' } as any;
    const completeHighRiskAction = vi.fn(async () => ({} as any));
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: location.href }, {}, {
      authorizeHighRiskDelegation: vi.fn(async () => authorized),
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction,
      recordEditorEnabled: true,
    });

    container.querySelector<HTMLButtonElement>('[data-testid="record-native-delete"]')!.click();
    await flush();

    expect(completeHighRiskAction).toHaveBeenCalledTimes(1);
    expect(completeHighRiskAction).toHaveBeenCalledWith(
      authorized,
      expect.objectContaining({ status: 'error' }),
    );
    expect(container.textContent).toContain('native control failed');
  });
  it('renders and delegates only the visible native Print action', () => {
    document.body.innerHTML = '<button id="native-print">Print</button><button id="print-history">Print History</button>';
    const nativePrint = vi.fn();
    document.querySelector<HTMLButtonElement>('#native-print')!.addEventListener('click', nativePrint);
    const container = document.createElement('div');

    renderRecordEditorPowerModePanel(container, makeSnapshot(), { url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123' }, {}, {
      recordEditorEnabled: true,
    });
    findButton(container, 'Delegate native Print').click();

    expect(nativePrint).toHaveBeenCalledOnce();
  });
});
