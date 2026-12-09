// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection } from './helpers/page-write-receiver-modes';
import { buildSuiteRunnerOperation } from '../src/core/suite-runner/execution-service';
const receivers = await loadPageWriteReceivers();
let representation: typeof pageWriteReceiverModes[number] = 'original';

const executeMock = vi.hoisted(() => vi.fn());
const executeScriptMock = vi.hoisted(() => vi.fn());
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'extension-id' },
  scripting: { executeScript: executeScriptMock as ReturnType<typeof vi.fn> | undefined },
  userScripts: { execute: executeMock as ReturnType<typeof vi.fn> | undefined },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  PAGE_WRITE_MAX_RESULT_BYTES,
  PAGE_WRITE_OPERATION_REQUEST,
  PAGE_WRITE_OPERATION_RESPONSE,
  PAGE_WRITE_OPERATION_SOURCE,
  isPageWriteOperationRequest,
  isPageWriteOperationResponse,
  validatePageWriteOperationResult,
  validateWriteOperation,
  type PageWriteOperationRequest,
} from '../src/core/messaging/page-write-operations';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { buildPageWriteMainWorldSource } from '../src/core/page-bridge/page-write-main-world';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';

function validOperation() {
  return {
    afterValue: `safe </script><img src=x onerror=alert(1)>`,
    beforeValue: 'before',
    fieldId: 'custrecord_value',
    kind: 'bodyField' as const,
    recordId: '7',
    recordType: 'customrecord_example',
    url: PAGE_URL,
  };
}

function validRequest(): PageWriteOperationRequest {
  return {
    correlationId: 'nsp_write_123_abc',
    operation: validOperation(),
    pageUrl: PAGE_URL,
    source: PAGE_WRITE_OPERATION_SOURCE,
    timeoutMs: 2_000,
    type: PAGE_WRITE_OPERATION_REQUEST,
  };
}

function validBodyFieldResult() {
  return {
    afterValue: validOperation().afterValue,
    beforeValue: validOperation().beforeValue,
    capabilityPath: '2.x' as const,
    fieldId: validOperation().fieldId,
    kind: 'bodyField' as const,
    recordId: validOperation().recordId,
    recordType: validOperation().recordType,
  };
}

function validSender(overrides: Record<string, unknown> = {}) {
  return {
    frameId: 0,
    id: 'extension-id',
    tab: { id: 42, url: PAGE_URL },
    url: PAGE_URL,
    ...overrides,
  };
}

async function executePublicSavedSearchSelection(operation: Record<string, unknown>): Promise<any> {
  const source = receivers[representation];
  const envelope = {
    correlationId: 'nsp_write_saved_search_selection',
    expiresAt: Date.now() + 5_000,
    operation,
    pageUrl: window.location.href,
    source: 'netsuite-powertoys-background',
  };
  return window.eval(
    `(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`,
  );
}

describe.each(pageWriteReceiverModes)('typed page-write boundary [%s]', mode => {
  beforeEach(() => {
    representation = mode;
    executeMock.mockReset();
    executeScriptMock.mockReset();
    browserMock.userScripts.execute = executeMock;
    browserMock.scripting.executeScript = executeScriptMock;
  });

  it.each(['suitescript1', 'suitescript2'] as const)('executes the actual SuiteRunner %s receiver and preserves literal results', async executionType => {
    (window as any).happyDOM.setURL(PAGE_URL);
    const operation = buildSuiteRunnerOperation(executionType, 'return { answer: 42, text: "Équipe — R&D <tag> 🦝" };', PAGE_URL);
    const source = buildPageWriteMainWorldSource({ correlationId: 'nsp_write_runner_fixture', expiresAt: Date.now() + 5000,
      operation, pageUrl: PAGE_URL, source: 'netsuite-powertoys-background' });
    const pending = window.eval(representPageWriteInjection(source, receivers, mode));
    expect(typeof pending.then).toBe('function');
    const result = await pending;
    expect(result).toMatchObject({ ok: true, data: { kind: 'suiteRunner', executionType, codeHash: operation.codeHash,
      value: { answer: 42, text: 'Équipe — R&D <tag> 🦝' }, detectedApis: [], mutationDetected: false } });
    expect(validatePageWriteOperationResult(operation, result.data)).toBe(true);
  });

  it('retains actual SuiteRunner exception and code-hash rejection', async () => {
    (window as any).happyDOM.setURL(PAGE_URL);
    const operation = buildSuiteRunnerOperation('suitescript2', 'throw new Error("fixture exception");', PAGE_URL);
    await expect(executePublicSavedSearchSelection({ ...operation })).resolves.toMatchObject({ ok: false, error: 'fixture exception' });
    await expect(executePublicSavedSearchSelection({ ...operation, source: 'window.compactUnauthorized = true;' }))
      .resolves.toMatchObject({ ok: false });
    expect((window as any).compactUnauthorized).toBeUndefined();
  });

  it('validates known schemas and rejects unknown operations and unsafe file targets', () => {
    expect(validateWriteOperation(validOperation())).toBe(true);
    expect(validateWriteOperation({ ...validOperation(), kind: 'evalAnything' })).toBe(false);
    expect(validateWriteOperation({
      contents: 'define([], () => ({}));',
      contentHash: '0123456789abcdef',
      fileName: '../payload.js',
      fileType: 'JAVASCRIPT',
      folderId: '123',
      kind: 'fileCreate',
      url: PAGE_URL,
    })).toBe(false);
  });

  // Positive selection/add/delete/join and postcondition scenarios now exercise
  // the actual snapshot/apply production receiver in
  // saved-search-draft-receiver.test.ts. Legacy unchecked envelopes must not
  // remain alternate routes around that contract.
  it.each([
    'savedSearchSelectField', 'savedSearchToggleResultField', 'savedSearchAddResultField',
    'savedSearchDeleteResultFieldLine', 'savedSearchDeleteResultFieldLinesBelow',
  ])('rejects legacy Saved Search operation %s at schema and MAIN-world boundaries', async (kind) => {
    window.history.replaceState(null, '', '/app/common/search/search.nl?id=42&e=T');
    const operation = {
      kind, dropdownName: 'rffield', fieldValue: 'internalid', inputId: 'inpt_rffield_15',
      line: 0, url: window.location.href,
    };
    expect(validateWriteOperation(operation)).toBe(false);
    await expect(executePublicSavedSearchSelection(operation)).resolves.toMatchObject({ ok: false });
  });

  it('rejects bulk delete envelopes without a strict bounded marker contract', () => {
    const validBulkDelete = {
      dryRun: true,
      kind: 'bulkRecordDelete' as const,
      recordType: 'customrecord_nsp_uat',
      rows: [{ markerFieldId: 'memo', markerValue: 'NSP-UAT-marker', recordId: '7' }],
      stopOnError: true,
      url: PAGE_URL,
    };
    expect(validateWriteOperation(validBulkDelete)).toBe(true);
    expect(validateWriteOperation({
      ...validBulkDelete,
      rows: [{ recordId: '7' }],
    })).toBe(false);
    expect(isPageWriteOperationRequest({
      ...validRequest(),
      operation: { ...validBulkDelete, rows: [{ recordId: '7' }] },
    })).toBe(false);
    expect(validateWriteOperation({
      ...validBulkDelete,
      rows: [{ markerFieldId: 'memo onclick', markerValue: 'NSP-UAT-marker', recordId: '7' }],
    })).toBe(false);
    expect(validateWriteOperation({
      ...validBulkDelete,
      rows: [{ markerFieldId: 'memo', markerValue: 'x'.repeat(1_025), recordId: '7' }],
    })).toBe(false);
  });

  it('requires the extension source, correlation id, bounded payload and typed operation', () => {
    expect(PAGE_WRITE_OPERATION_SOURCE).toBe('netsuite-powertoys-content');
    expect(isPageWriteOperationRequest(validRequest())).toBe(true);
    expect(isPageWriteOperationRequest({ ...validRequest(), source: 'web-page' })).toBe(false);
    expect(isPageWriteOperationRequest({ ...validRequest(), source: 'raccodeck-content' })).toBe(false);
    expect(isPageWriteOperationRequest({ ...validRequest(), correlationId: '' })).toBe(false);
    expect(isPageWriteOperationRequest({
      ...validRequest(),
      operation: { ...validOperation(), kind: 'unknown' },
    })).toBe(false);
    expect(isPageWriteOperationRequest({ ...validRequest(), unexpected: true })).toBe(false);
    expect(isPageWriteOperationRequest({
      ...validRequest(),
      operation: { ...validOperation(), unexpected: true },
    })).toBe(false);
  });

  it('requires exact bounded result envelopes', () => {
    const validResponse = {
      correlationId: 'nsp_write_123_abc',
      result: { ok: true as const, data: { kind: 'bodyField' } },
      source: PAGE_WRITE_OPERATION_RESPONSE,
    };
    expect(isPageWriteOperationResponse(validResponse)).toBe(true);
    expect(isPageWriteOperationResponse({ ...validResponse, unexpected: true })).toBe(false);
    expect(isPageWriteOperationResponse({
      ...validResponse,
      result: { ...validResponse.result, unexpected: true },
    })).toBe(false);
    expect(isPageWriteOperationResponse({
      ...validResponse,
      result: { ok: true, data: 'not-an-object' },
    })).toBe(false);
    expect(isPageWriteOperationResponse({
      ...validResponse,
      result: { ok: true, data: { value: 'x'.repeat(PAGE_WRITE_MAX_RESULT_BYTES) } },
    })).toBe(false);
  });

  it('requires a success result to match the requested operation', () => {
    expect(validatePageWriteOperationResult(validOperation(), validBodyFieldResult())).toBe(true);
    expect(validatePageWriteOperationResult(validOperation(), {})).toBe(false);
    expect(validatePageWriteOperationResult(validOperation(), {
      ...validBodyFieldResult(),
      recordId: '8',
    })).toBe(false);
    expect(validatePageWriteOperationResult(validOperation(), {
      ...validBodyFieldResult(),
      kind: 'recordDelete',
    })).toBe(false);
    expect(validatePageWriteOperationResult(validOperation(), {
      ...validBodyFieldResult(),
      unexpected: true,
    })).toBe(false);
  });

  it('escapes operation data before composing one-shot MAIN-world source', () => {
    const source = buildPageWriteMainWorldSource({
      correlationId: 'nsp_write_123_abc',
      expiresAt: Date.now() + 2_000,
      operation: validOperation(),
      pageUrl: PAGE_URL,
      source: 'netsuite-powertoys-background',
    });

    expect(source).toContain('__NSP_DIRECT_PAGE_WRITE__');
    expect(source).toContain('\\u003c/script>');
    expect(source).not.toContain('</script><img');
  });

  it('rejects spoofed senders, non-NetSuite URLs and mismatched targets before injection', async () => {
    await expect(runPageWriteOperationInBackground(
      validRequest(),
      validSender({ id: 'another-extension' }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('source') } });

    await expect(runPageWriteOperationInBackground(
      validRequest(),
      validSender({ id: undefined }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('source') } });

    await expect(runPageWriteOperationInBackground(
      { ...validRequest(), pageUrl: 'https://example.com/app/common/custom/custrecordentry.nl?id=7' },
      validSender({ url: 'https://example.com/app/common/custom/custrecordentry.nl?id=7' }),
    )).resolves.toMatchObject({ result: { ok: false } });

    const httpPageUrl = PAGE_URL.replace('https://', 'http://');
    await expect(runPageWriteOperationInBackground(
      {
        ...validRequest(),
        operation: { ...validOperation(), url: httpPageUrl },
        pageUrl: httpPageUrl,
      },
      validSender({ url: httpPageUrl }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('approved NetSuite hosts') } });

    await expect(runPageWriteOperationInBackground(
      validRequest(),
      validSender({ url: PAGE_URL.replace('id=7', 'id=8') }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('target') } });

    const credentialedPageUrl = PAGE_URL.replace('https://', 'https://user:password@');
    await expect(runPageWriteOperationInBackground(
      {
        ...validRequest(),
        operation: { ...validOperation(), url: credentialedPageUrl },
        pageUrl: credentialedPageUrl,
      },
      validSender({ url: credentialedPageUrl }),
    )).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('credentials and custom ports') },
    });

    const customPortPageUrl = PAGE_URL.replace('.com/', '.com:8443/');
    await expect(runPageWriteOperationInBackground(
      {
        ...validRequest(),
        operation: { ...validOperation(), url: customPortPageUrl },
        pageUrl: customPortPageUrl,
      },
      validSender({ url: customPortPageUrl }),
    )).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('credentials and custom ports') },
    });

    expect(executeMock).not.toHaveBeenCalled();
  });

  it('executes exactly one validated MAIN-world operation in the requesting frame', async () => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: { ok: true, data: validBodyFieldResult() },
    }]);

    await expect(runPageWriteOperationInBackground(validRequest(), validSender())).resolves.toEqual({
      correlationId: 'nsp_write_123_abc',
      result: { ok: true, data: validBodyFieldResult() },
      source: 'nsp:page-write-operation-response',
    });

    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      injectImmediately: true,
      target: { frameIds: [0], tabId: 42 },
      world: 'MAIN',
    }));
  });

  it('rejects invalid MAIN-world results before returning them to content code', async () => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: { ok: true, data: { kind: 'bodyField' }, unexpected: true },
    }]);

    await expect(
      runPageWriteOperationInBackground(validRequest(), validSender()),
    ).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('invalid result envelope') },
    });
  });

  it('rejects a valid envelope whose result targets another operation', async () => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: {
        ok: true,
        data: { ...validBodyFieldResult(), recordId: '8' },
      },
    }]);

    await expect(
      runPageWriteOperationInBackground(validRequest(), validSender()),
    ).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('requested operation') },
    });
  });

  it('falls back to scripting.executeScript when userScripts is unavailable', async () => {
    browserMock.userScripts.execute = undefined as unknown as typeof executeMock;
    executeScriptMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: { ok: true, data: validBodyFieldResult() },
    }]);

    await expect(runPageWriteOperationInBackground(validRequest(), validSender())).resolves.toEqual({
      correlationId: 'nsp_write_123_abc',
      result: { ok: true, data: validBodyFieldResult() },
      source: 'nsp:page-write-operation-response',
    });

    expect(executeScriptMock).toHaveBeenCalledTimes(1);
    expect(executeScriptMock).toHaveBeenCalledWith(expect.objectContaining({
      target: { frameIds: [0], tabId: 42 },
      world: 'MAIN',
    }));
  });

  it('requests the Firefox fallback when both userScripts and scripting are unavailable', async () => {
    browserMock.userScripts.execute = undefined as unknown as typeof executeMock;
    browserMock.scripting.executeScript = undefined as unknown as typeof executeScriptMock;

    await expect(runPageWriteOperationInBackground(validRequest(), validSender())).resolves.toMatchObject({
      correlationId: 'nsp_write_123_abc',
      fallback: 'firefox-main',
      result: { ok: false },
    });
  });
});
