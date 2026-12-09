// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  buildFileHighRiskAuditEntry,
  buildFileHighRiskAuditIntent,
  buildFileWriteAuditEntry,
  isFileWriteResult,
  readFileWriteRetryFingerprints,
  releaseFileWriteRetryFingerprint,
  reserveFileWriteRetryFingerprint,
  resetFileWriteRetryFingerprintsForTests,
  runAuditedFileWriteOperation,
  shouldLatchFileWriteRetry,
  storeFileWriteRetryFingerprints,
  type FileWriteAuditRuntime,
} from '../src/core/write/file-write-audit';
import { createHighRiskAuditEntryV2 } from '../src/core/storage/write-power-mode';
import { detectFileCabinetUiWorkflow } from '../src/core/write/file-cabinet-ui-workflow';
import {
  buildDisposableTextFileContents,
  buildDisposableTextFileName,
  buildFileCreateOperation,
  buildFileDeleteOperation,
  buildFileUpdateOperation,
  renderFileCabinetWriteLabPanel,
} from '../src/modules/file-cabinet-write-lab/module.entry';
import { fileCabinetWriteLabManifest } from '../src/modules/file-cabinet-write-lab/module.manifest';
import {
  buildDisposableScriptContents,
  buildDisposableScriptName,
  buildScriptFileCreateOperation,
  buildScriptFileDeleteOperation,
  buildScriptFileUpdateOperation,
  renderScriptFileLabPanel,
} from '../src/modules/script-file-lab/module.entry';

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

const FILE_PAGE_URL = 'https://123.app.netsuite.com/app/common/media/mediaitem.nl?id=42';

beforeEach(() => {
  document.body.textContent = '';
  resetFileWriteRetryFingerprintsForTests(document);
  vi.clearAllMocks();
});

describe('typed file operations without per-operation confirmation', () => {
  it('declares a conservative cross-shell capability contract', () => {
    expect(fileCabinetWriteLabManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(fileCabinetWriteLabManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
    ]);
  });

  it('keeps the unresolved-operation Set outside the hostile page DOM with strict bounds', () => {
    const validA = `sha256:${'a'.repeat(64)}`;
    const validB = `sha256:${'b'.repeat(64)}`;
    expect(storeFileWriteRetryFingerprints(document, new Set([validA, validB]))).toBe(true);
    document.documentElement.dataset.nspUnresolvedFileWrites = '{hostile-page-value';
    expect(readFileWriteRetryFingerprints(document)).toEqual(new Set([validA, validB]));
    expect(storeFileWriteRetryFingerprints(document, new Set(['not-a-hash']))).toBe(false);
    expect(storeFileWriteRetryFingerprints(
      document,
      new Set(Array.from({ length: 101 }, (_, index) => `sha256:${index.toString(16).padStart(64, '0')}`)),
    )).toBe(false);
    expect(readFileWriteRetryFingerprints(document)).toEqual(new Set([validA, validB]));
  });

  it('atomically reserves in-flight file operations across surfaces', () => {
    const fingerprint = `sha256:${'c'.repeat(64)}`;
    expect(reserveFileWriteRetryFingerprint(document, fingerprint)).toBe('reserved');
    expect(reserveFileWriteRetryFingerprint(document, fingerprint)).toBe('duplicate');
    releaseFileWriteRetryFingerprint(document, fingerprint);
    expect(reserveFileWriteRetryFingerprint(document, fingerprint)).toBe('reserved');
  });

  it('omits confirmation, marker, and live override fields from file and script payloads', () => {
    const fileArtifact = {
      fileId: '42',
      fileName: 'nsp-file.txt',
      folderId: '7',
      marker: 'NSP-UAT',
    };
    const scriptArtifact = {
      fileId: '43',
      fileName: 'nsp-script.js',
      folderId: '7',
      marker: 'NSP-UAT',
    };
    const operations = [
      buildFileCreateOperation(fileArtifact.marker, fileArtifact.folderId),
      buildFileUpdateOperation(fileArtifact),
      buildFileDeleteOperation(fileArtifact),
      buildScriptFileCreateOperation(scriptArtifact.marker, scriptArtifact.folderId),
      buildScriptFileUpdateOperation(scriptArtifact),
      buildScriptFileDeleteOperation(scriptArtifact),
    ];

    for (const operation of operations) {
      expect(operation).not.toHaveProperty('confirmation');
      expect(operation).not.toHaveProperty('marker');
      expect(operation).not.toHaveProperty('liveOverride');
    }
  });


  it('treats the UAT marker as optional naming metadata for explicit file operations', () => {
    expect(buildDisposableTextFileName('')).toBe('raccodeck-file-cabinet-lab.txt');
    expect(buildDisposableTextFileContents('')).toContain('RaccoDeck generated UAT file');
    expect(buildFileCreateOperation('', '-15')).toMatchObject({
      fileName: 'raccodeck-file-cabinet-lab.txt',
      folderId: '-15',
      kind: 'fileCreate',
    });
    expect(buildFileDeleteOperation({ fileId: '42', fileName: 'ordinary.txt', folderId: '-15', marker: '' }))
      .toEqual({ fileId: '42', kind: 'fileDelete' });
    expect(buildDisposableScriptName('')).toBe('raccodeck-script-file-lab.js');
    expect(buildDisposableScriptContents('')).toContain('RaccoDeck disposable Script File Lab generated file');
    expect(buildScriptFileCreateOperation('', '0')).toMatchObject({
      fileName: 'raccodeck-script-file-lab.js',
      folderId: '0',
      kind: 'fileCreate',
    });
    expect(buildScriptFileDeleteOperation({ fileId: '43', fileName: 'ordinary.js', folderId: '0', marker: '' }))
      .toEqual({ fileId: '43', kind: 'fileDelete' });
  });

  it('encodes hostile marker text only inside the generated JavaScript string literal', () => {
    const marker = 'private */ </script>\u2028next\u2029line';
    const contents = buildDisposableScriptContents(marker);
    expect(contents).not.toContain(`marker: "${marker}"`);
    expect(contents).not.toContain('\u2028');
    expect(contents).not.toContain('\u2029');
    expect(contents).toContain('\\u2028');
    expect(contents).toContain('\\u2029');
    expect(contents.split('\n').slice(0, 6).join('\n')).not.toContain(marker);
    expect(contents).toContain(JSON.stringify(marker).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'));
  });

  it('does not write a confirmation phrase into new audit entries', () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const audit = buildFileWriteAuditEntry(operation, 'success', FILE_PAGE_URL);
    const highRiskAudit = buildFileHighRiskAuditEntry(operation, audit, FILE_PAGE_URL, {
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
      marker: 'NSP-UAT',
    });

    expect(highRiskAudit).not.toHaveProperty('confirmationPhrase');
    expect(highRiskAudit).toMatchObject({
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
      operation: 'fileCreate',
      safeguards: {
        dryRun: false,
      },
      status: 'success',
    });
    expect(highRiskAudit.safeguards.payload.hash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(highRiskAudit.safeguards.payload.marker).toMatch(/^marker-sha256:[a-f0-9]{64}$/);
    expect(JSON.stringify(highRiskAudit)).not.toContain('NSP-UAT');
    expect(JSON.stringify(highRiskAudit)).not.toContain(
      'contents' in operation ? operation.contents : '',
    );
  });

  it('minimizes legacy file audit fields instead of retaining names or raw errors', () => {
    const operation = buildFileCreateOperation('PRIVATE-MARKER', '7');
    const audit = buildFileWriteAuditEntry(
      operation,
      'error',
      FILE_PAGE_URL,
      'private backend failure with customer data',
    );
    const serialized = JSON.stringify(audit);
    const fileName = 'fileName' in operation ? operation.fileName : '';

    expect(audit.beforePreview).toMatch(/^folder-id-sha256:[a-f0-9]+\.\.\.$/);
    expect(audit.afterPreview).toMatch(/^file-name-sha256:[a-f0-9]+\.\.\.$/);
    expect(audit.error).toMatch(/^error-sha256:[a-f0-9]+\.\.\.$/);
    expect(serialized).not.toContain(fileName);
    expect(serialized).not.toContain('PRIVATE-MARKER');
    expect(serialized).not.toContain('private backend failure');
  });

  it('correlates every file result with the exact requested operation', () => {
    const create = buildFileCreateOperation('NSP-UAT', '7');
    const createResult = {
      fileId: '42',
      fileName: create.kind === 'fileCreate' ? create.fileName : '',
      folderId: '7',
      kind: 'fileCreate',
    };
    expect(isFileWriteResult(createResult, create)).toBe(true);
    expect(isFileWriteResult({ ...createResult, kind: 'fileUpdate' }, create)).toBe(false);
    expect(isFileWriteResult({ ...createResult, fileName: 'other.txt' }, create)).toBe(false);
    expect(isFileWriteResult({ ...createResult, folderId: '8' }, create)).toBe(false);

    const artifact = {
      fileId: '42',
      fileName: 'nsp-file.txt',
      folderId: '7',
      marker: 'NSP-UAT',
    };
    const update = buildFileUpdateOperation(artifact);
    const updateResult = {
      fileId: '43',
      fileName: artifact.fileName,
      folderId: artifact.folderId,
      kind: 'fileUpdate',
      replacedFileId: artifact.fileId,
    };
    expect(isFileWriteResult(updateResult, update)).toBe(true);
    expect(isFileWriteResult({ ...updateResult, replacedFileId: '99' }, update)).toBe(false);

    const deletion = buildFileDeleteOperation(artifact);
    expect(isFileWriteResult({
      fileId: artifact.fileId,
      fileName: artifact.fileName,
      folderId: artifact.folderId,
      kind: 'fileDelete',
    }, deletion)).toBe(true);
    expect(isFileWriteResult({ fileId: artifact.fileId, kind: 'fileDelete' }, deletion)).toBe(false);
    expect(isFileWriteResult({ fileId: '99', kind: 'fileDelete' }, deletion)).toBe(false);
  });

  it('does not execute a typed file write when durable intent storage fails', async () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const runOperation = vi.fn(async () => ({
      data: { fileId: '42', kind: 'fileCreate' as const },
      ok: true as const,
    }));
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(async () => {
        throw new Error('storage unavailable');
      }),
      completeHighRiskAction: vi.fn(async (intent) => intent),
      runOperation,
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      { actionId: 'create-disposable-file', featureId: 'file-cabinet-write-lab' },
      12_000,
      runtime,
    );

    expect(execution.result).toBeUndefined();
    expect(execution.error).toContain('intent audit could not be recorded');
    expect(runOperation).not.toHaveBeenCalled();
    expect(runtime.appendWriteAuditEntry).not.toHaveBeenCalled();
    expect(runtime.completeHighRiskAction).not.toHaveBeenCalled();
  });

  it('blocks an invalid local File payload before intent storage or runner dispatch', async () => {
    const operation = {
      ...buildFileCreateOperation('NSP-UAT', '7'),
      fileName: '../unsafe.txt',
    };
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(),
      completeHighRiskAction: vi.fn(),
      runOperation: vi.fn(),
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      { actionId: 'create-disposable-file', featureId: 'file-cabinet-write-lab' },
      12_000,
      runtime,
    );

    expect(execution.error).toContain('local payload is invalid');
    expect(execution.outcomeUnknown).not.toBe(true);
    expect(runtime.beginHighRiskAction).not.toHaveBeenCalled();
    expect(runtime.runOperation).not.toHaveBeenCalled();
    expect(runtime.appendWriteAuditEntry).not.toHaveBeenCalled();
  });

  it('cancels after durable intent when the feature lifecycle ends before mutation', async () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const beginInput = buildFileHighRiskAuditIntent(operation, FILE_PAGE_URL, {
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
    });
    const intent = createHighRiskAuditEntryV2({
      ...beginInput,
      result: beginInput.result ?? 'Intent recorded.',
      status: 'intent-recorded',
    });
    const controller = new AbortController();
    const runOperation = vi.fn();
    let releaseIntent: (() => void) | undefined;
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(() => new Promise((resolve) => {
        releaseIntent = () => resolve(intent);
      })),
      completeHighRiskAction: vi.fn(async (current, completion) => ({
        ...current,
        status: completion.status,
      })),
      runOperation,
    } as unknown as FileWriteAuditRuntime;

    const pending = runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      {
        actionId: 'create-disposable-file',
        featureId: 'file-cabinet-write-lab',
        signal: controller.signal,
      },
      12_000,
      runtime,
    );
    await vi.waitFor(() => expect(runtime.beginHighRiskAction).toHaveBeenCalledOnce());
    controller.abort();
    releaseIntent?.();
    const execution = await pending;

    expect(execution.error).toContain('lifecycle ended');
    expect(runOperation).not.toHaveBeenCalled();
    expect(runtime.completeHighRiskAction).toHaveBeenCalledWith(
      intent,
      expect.objectContaining({ status: 'cancelled' }),
    );
  });


  it('classifies a runner error containing timeout as a timeout audit outcome', async () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const beginInput = buildFileHighRiskAuditIntent(operation, FILE_PAGE_URL, {
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
    });
    const intent = createHighRiskAuditEntryV2({
      ...beginInput,
      result: beginInput.result ?? 'Intent recorded.',
      status: 'intent-recorded',
    });
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction: vi.fn(async (current, completion) => ({
        ...current,
        status: completion.status,
      })),
      runOperation: vi.fn(async () => ({ error: 'Bridge timeout', ok: false as const })),
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      { actionId: 'create-disposable-file', featureId: 'file-cabinet-write-lab' },
      12_000,
      runtime,
    );

    expect(execution.error).toBe('Bridge timeout');
    expect(execution.outcomeUnknown).toBe(true);
    expect(shouldLatchFileWriteRetry(execution)).toBe(true);
    expect(runtime.completeHighRiskAction).toHaveBeenCalledWith(
      intent,
      expect.objectContaining({ status: 'timeout' }),
    );
  });

  it('classifies a post-dispatch result mismatch as unobservable and latches it', async () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const beginInput = buildFileHighRiskAuditIntent(operation, FILE_PAGE_URL, {
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
    });
    const intent = createHighRiskAuditEntryV2({
      ...beginInput,
      result: beginInput.result ?? 'Intent recorded.',
      status: 'intent-recorded',
    });
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction: vi.fn(async (current, completion) => ({ ...current, status: completion.status })),
      runOperation: vi.fn(async () => ({ data: { fileId: '42', kind: 'fileCreate' }, ok: true as const })),
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      { actionId: 'create-disposable-file', featureId: 'file-cabinet-write-lab' },
      12_000,
      runtime,
    );

    expect(execution.result).toBeUndefined();
    expect(execution.outcomeUnknown).toBe(true);
    expect(shouldLatchFileWriteRetry(execution)).toBe(true);
    expect(runtime.completeHighRiskAction).toHaveBeenCalledWith(intent, expect.objectContaining({
      result: expect.stringContaining('outcome=unknown'),
      status: 'delegated-unobservable',
    }));
  });

  it('records a partial replacement with hashed cleanup ids and keeps it latched', async () => {
    const operation = buildFileUpdateOperation({
      fileId: '42',
      fileName: 'nsp-file.txt',
      folderId: '7',
      marker: 'NSP-UAT',
    });
    if (operation.kind !== 'fileUpdate') throw new Error('Expected a file update fixture.');
    const beginInput = buildFileHighRiskAuditIntent(operation, FILE_PAGE_URL, {
      actionId: 'replace-disposable-file',
      featureId: 'file-cabinet-write-lab',
    });
    const intent = createHighRiskAuditEntryV2({
      ...beginInput,
      result: beginInput.result ?? 'Intent recorded.',
      status: 'intent-recorded',
    });
    const partialResult = {
      capabilityPath: '2.x' as const,
      cleanup: {
        createdFileId: '43',
        guidance: 'Verify both files.',
        originalFileId: '42',
        step: 'delete-original' as const,
      },
      fileId: '43',
      fileName: operation.fileName,
      folderId: operation.folderId,
      kind: 'fileUpdate' as const,
      outcome: 'partial' as const,
      replacedFileId: operation.fileId,
    };
    const completeHighRiskAction = vi.fn(async (current, completion) => ({ ...current, status: completion.status }));
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => undefined),
      beginHighRiskAction: vi.fn(async () => intent),
      completeHighRiskAction,
      runOperation: vi.fn(async () => ({ data: partialResult, ok: true as const })),
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      { actionId: 'replace-disposable-file', featureId: 'file-cabinet-write-lab' },
      12_000,
      runtime,
    );
    const completion = completeHighRiskAction.mock.calls[0][1];

    expect(execution.result).toEqual(partialResult);
    expect(execution.outcomeUnknown).toBe(false);
    expect(shouldLatchFileWriteRetry(execution)).toBe(true);
    expect(completion.status).toBe('error');
    expect(completion.result).toContain('createdFile=file-id-sha256:');
    expect(completion.result).toContain('originalFile=file-id-sha256:');
    expect(completion.result).not.toContain('createdFile=43');
    expect(completion.result).not.toContain('originalFile=42');
  });

  it('records intent before mutation and preserves a successful write if finalization fails', async () => {
    const operation = buildFileCreateOperation('NSP-UAT', '7');
    const events: string[] = [];
    const beginInput = buildFileHighRiskAuditIntent(operation, FILE_PAGE_URL, {
      actionId: 'create-disposable-file',
      featureId: 'file-cabinet-write-lab',
      marker: 'NSP-UAT',
      role: 'Administrator',
    });
    const intent = createHighRiskAuditEntryV2({
      ...beginInput,
      result: beginInput.result ?? 'Intent recorded.',
      status: 'intent-recorded',
    });
    const result = {
      capabilityPath: '2.x' as const,
      fileId: '42',
      fileName: 'fileName' in operation ? operation.fileName : undefined,
      folderId: '7',
      kind: 'fileCreate' as const,
    };
    const runtime = {
      appendWriteAuditEntry: vi.fn(async () => {
        events.push('legacy-audit');
      }),
      beginHighRiskAction: vi.fn(async (input) => {
        events.push('intent');
        expect(input.role).toBe('Administrator');
        return intent;
      }),
      completeHighRiskAction: vi.fn(async () => {
        events.push('final-audit');
        throw new Error('completion unavailable');
      }),
      runOperation: vi.fn(async () => {
        events.push('mutation');
        return { data: result, ok: true as const };
      }),
    } as unknown as FileWriteAuditRuntime;

    const execution = await runAuditedFileWriteOperation(
      operation,
      FILE_PAGE_URL,
      {
        actionId: 'create-disposable-file',
        featureId: 'file-cabinet-write-lab',
        marker: 'NSP-UAT',
        role: 'Administrator',
      },
      12_000,
      runtime,
    );

    expect(events.slice(0, 2)).toEqual(['intent', 'mutation']);
    expect(events.slice(2).sort()).toEqual(['final-audit', 'legacy-audit']);
    expect(execution.result).toEqual(result);
    expect(runtime.runOperation).toHaveBeenCalledWith(
      expect.objectContaining({ url: FILE_PAGE_URL }),
      12_000,
    );
    expect(execution.error).toBeUndefined();
    expect(execution.auditWarnings).toEqual([
      'The durable intent remains incomplete because its final audit could not be recorded.',
    ]);
  });

  it('does not gate native UI readiness on a marker or typed phrase', () => {
    document.body.innerHTML = [
      '<textarea id="filecontent"></textarea>',
      '<button type="button">Save</button>',
      '<button type="button">Delete</button>',
    ].join('');

    const report = detectFileCabinetUiWorkflow(document, FILE_PAGE_URL, {
      fileId: '42',
      fileName: 'ordinary-file.txt',
    });
    const blockers = Object.values(report.actions).flatMap((action) => action.blockers).join(' ');

    expect(report.actions.update.ready).toBe(true);
    expect(report.actions.delete.ready).toBe(true);
    expect(blockers).not.toMatch(/confirmation|marker/i);
  });

  it('does not mount File Cabinet upload assistance on an unrelated NetSuite route', () => {
    document.body.innerHTML = '<form><input type="file"><button type="button">Upload</button></form>';
    const container = document.createElement('div');
    document.body.append(container);

    renderFileCabinetWriteLabPanel(container, {
      url: 'https://123.app.netsuite.com/app/common/scripting/script.nl?id=12',
    });

    expect(container.querySelector('[data-testid="native-file-upload-assistant"]')).toBeNull();
  });

  it('renders both file labs without confirmation inputs or instructions', () => {
    const fileContainer = document.createElement('div');
    const scriptContainer = document.createElement('div');
    document.body.append(fileContainer, scriptContainer);

    renderFileCabinetWriteLabPanel(fileContainer, { url: FILE_PAGE_URL });
    renderScriptFileLabPanel(scriptContainer, { url: FILE_PAGE_URL });

    for (const container of [fileContainer, scriptContainer]) {
      expect(container.querySelector('[data-testid*="confirmation"]')).toBeNull();
      expect(container.textContent).not.toMatch(/\bconfirmation\b|type .+ before/i);
    }
  });

  it('detects embedded Classic file controls and renders the lab in its owning panel document', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <iframe id="classicIframe"></iframe>
        <iframe id="panelFrame"></iframe>
      </body>`;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = `
      <span id="spn_cRR_d1">Administrator</span>
      <textarea id="filecontent"></textarea>
      <button type="button">Save</button>
      <button type="button">Delete</button>`;
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panelFrame')!.contentDocument!;
    const container = panelDocument.createElement('div');
    panelDocument.body.append(container);

    renderFileCabinetWriteLabPanel(container, {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: FILE_PAGE_URL,
    });

    expect(container.querySelector('[data-testid="file-write-marker"]')?.ownerDocument)
      .toBe(panelDocument);
    expect(container.textContent).toContain('UI-assisted native target');
    expect(document.querySelector('[data-testid="file-write-marker"]')).toBeNull();
  });
});
