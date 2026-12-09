// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMessageMock = vi.hoisted(() => vi.fn());
const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'extension-id',
    sendMessage: sendMessageMock,
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import { runRecordWriteOperation } from '../src/core/page-bridge/page-write-runner';
import type { SavedSearchSummaryNativeApply } from '../src/core/page-bridge/saved-search-summary-native-contract';

function summaryOperation(): SavedSearchSummaryNativeApply {
  const issuedAt = Date.now();
  return {
    auditId: 'summary-transport-audit', expiresAt: issuedAt + 5_000,
    featureId: 'saved-search-summary-mass-setter' as const, formId: 'returnfields_form', inputId: 'inpt_rfsummary_1',
    inputName: 'inpt_rfsummary', issuedAt, kind: 'savedSearchSummaryNativeApply' as const, nonce: 'nsp-summary-transport',
    rowId: 'returnfields_row_1', rowLine: 1, selection: 'group' as const, tableId: 'returnfields_splits',
    targetFingerprint: 'a'.repeat(64), baselineFingerprint: 'b'.repeat(64), batchFingerprint: 'c'.repeat(64), auditPayloadHash: 'd'.repeat(64), url: 'https://123.app.netsuite.com/app/common/search/search.nl?id=42',
  };
}

function bodyFieldResult() {
  return {
    afterValue: 'after',
    beforeValue: 'before',
    capabilityPath: '2.x' as const,
    fieldId: 'memo',
    kind: 'bodyField' as const,
    recordId: '7',
    recordType: 'customrecord_example',
  };
}

describe('page-write content transport', () => {
  beforeEach(() => {
    sendMessageMock.mockReset();
    document.head.replaceChildren();
    document.body.replaceChildren();
    delete (window as Window & { wrappedJSObject?: unknown }).wrappedJSObject;
  });

  it('uses extension messaging without injecting a web-accessible script element', async () => {
    sendMessageMock.mockImplementation(async (request) => ({
      correlationId: request.correlationId,
      result: { ok: true, data: bodyFieldResult() },
      source: 'nsp:page-write-operation-response',
    }));

    await expect(runRecordWriteOperation({
      afterValue: 'after',
      beforeValue: 'before',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '7',
      recordType: 'customrecord_example',
    })).resolves.toEqual({ ok: true, data: bodyFieldResult() });

    expect(sendMessageMock).toHaveBeenCalledTimes(1);
    expect(document.querySelector('script[src*="page-write-runner"]')).toBeNull();
  });

  it('revalidates a successful response in content before exposing it to a module', async () => {
    sendMessageMock.mockImplementation(async (request) => ({
      correlationId: request.correlationId,
      result: {
        ok: true,
        data: { ...bodyFieldResult(), fieldId: 'custrecord_other' },
      },
      source: 'nsp:page-write-operation-response',
    }));

    await expect(runRecordWriteOperation({
      afterValue: 'after',
      beforeValue: 'before',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '7',
      recordType: 'customrecord_example',
    })).resolves.toEqual({
      ok: false,
      error: 'Page operation result did not match the requested operation.',
    });
  });

  it('refuses a Summary native operation without the enabled Summary lifecycle grant', async () => {
    sendMessageMock.mockResolvedValue({ unexpected: true });

    await expect(runRecordWriteOperation(summaryOperation())).resolves.toEqual({
      ok: false,
      error: 'Saved Search Summary editing is inactive, paused, or belongs to an outdated page.',
    });
    expect(sendMessageMock).not.toHaveBeenCalled();
  });

  it('executes the validated Firefox AsyncFunction fallback as a one-shot operation', async () => {
    sendMessageMock.mockImplementation(async (request) => ({
      correlationId: request.correlationId,
      fallback: 'firefox-main',
      result: { ok: false, error: 'fallback requested' },
      source: 'nsp:page-write-operation-response',
    }));
    (window as Window & { wrappedJSObject?: { Function: FunctionConstructor } }).wrappedJSObject = {
      Function,
    };

    const result = await runRecordWriteOperation({
      includeModuleLoad: false,
      kind: 'capabilityProbe',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toMatchObject({
        suiteScript2: { hasRequire: false },
      });
    }
    expect(document.querySelector('script[src*="page-write-runner"]')).toBeNull();
  });

  it('rejects a forged success returned by the Firefox MAIN fallback', async () => {
    sendMessageMock.mockImplementation(async (request) => ({
      correlationId: request.correlationId,
      fallback: 'firefox-main',
      result: { ok: false, error: 'fallback requested' },
      source: 'nsp:page-write-operation-response',
    }));
    const ForgedAsyncFunction = function () {
      return async () => ({
        ok: true,
        data: { ...bodyFieldResult(), recordId: '8' },
      });
    };
    const wrappedFunction = function () {
      return () => ForgedAsyncFunction;
    } as unknown as FunctionConstructor;
    (window as Window & { wrappedJSObject?: { Function: FunctionConstructor } }).wrappedJSObject = {
      Function: wrappedFunction,
    };

    await expect(runRecordWriteOperation({
      afterValue: 'after',
      beforeValue: 'before',
      fieldId: 'memo',
      kind: 'bodyField',
      recordId: '7',
      recordType: 'customrecord_example',
    })).resolves.toEqual({
      ok: false,
      error: 'Firefox MAIN-world fallback result did not match the requested operation.',
    });
  });
});
