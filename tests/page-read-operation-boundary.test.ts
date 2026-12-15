import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const executeMock = vi.hoisted(() => vi.fn());
const executeScriptMock = vi.hoisted(() => vi.fn());
const browserMock = vi.hoisted(() => ({
  tabs: { get: vi.fn() },
  runtime: { id: 'extension-id', getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })) },
  scripting: { executeScript: executeScriptMock },
  userScripts: { execute: executeMock },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  PAGE_READ_MAIN_WORLD_SOURCE,
  PAGE_READ_OPERATION_REQUEST,
  PAGE_READ_OPERATION_RESPONSE,
  PAGE_READ_OPERATION_SOURCE,
  isPageReadMainWorldResult,
  getRecordScriptWorkflowValidationDiagnostic,
  isPageReadOperationRequest,
  isPageReadOperationResponse,
  validatePageReadBridgeResult,
  validatePageReadPayload,
  type PageReadOperationRequest,
} from '../src/core/messaging/page-read-operations';
import { getJourneyNextTarget, getJourneyNativeTarget } from '../src/core/netsuite/journey-target';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';

const PAGE_URL = 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7';

function request(
  overrides: Partial<PageReadOperationRequest> = {},
): PageReadOperationRequest {
  return {
    command: 'currentRecordSnapshot',
    correlationId: 'nsp_read_123_abc',
    pageUrl: PAGE_URL,
    payload: { fieldLimit: 5 },
    source: PAGE_READ_OPERATION_SOURCE,
    timeoutMs: 2_000,
    type: PAGE_READ_OPERATION_REQUEST,
    ...overrides,
  };
}

function sender(overrides: Record<string, unknown> = {}) {
  return {
    frameId: 0,
    id: 'extension-id',
    tab: { id: 42, url: PAGE_URL },
    url: PAGE_URL,
    ...overrides,
  };
}

function validMainWorldResult(overrides: Record<string, unknown> = {}) {
  return {
    command: 'currentRecordSnapshot',
    correlationId: 'nsp_read_123_abc',
    result: { ok: true, data: { fields: [], sublists: [] } },
    source: PAGE_READ_MAIN_WORLD_SOURCE,
    ...overrides,
  };
}

describe('typed page-read boundary', () => {
  beforeEach(() => {
    vi.useRealTimers();
    executeMock.mockReset();
    executeScriptMock.mockReset();
    browserMock.userScripts.execute = executeMock;
    browserMock.scripting.executeScript = executeScriptMock;
    browserMock.runtime.getBrowserInfo.mockReset().mockResolvedValue({ name: 'Chrome' });
  });

  describe('same-document Journey invoice navigation', () => {
    const origin = new URL(PAGE_URL).origin;
    const oldUrl = origin + '/next/invoice/11', pageUrl = origin + '/next/invoice/22';
    const url = origin + '/app/accounting/transactions/custinvc.nl?id=22';
    const payload = { recordType: 'invoice', recordId: '22', url, documentTimeOrigin: 1234 };
    const journey = request({ command: 'transactionJourneySearch', pageUrl, payload });
    const source = sender({ url: oldUrl, documentId: 'history-document' });

    beforeEach(() => { browserMock.tabs.get.mockReset().mockResolvedValue({ id: 42, url: pageUrl }); });

    it.each(['userScripts', 'scripting'])('binds invoice B to the original document through %s', async executor => {
      if (executor === 'scripting') Reflect.deleteProperty(browserMock.userScripts, 'execute');
      const execute = executor === 'scripting' ? executeScriptMock : executeMock;
      const current = { recordId: '22', recordType: 'invoice', relationship: 'current', text: 'Invoice 22', url };
      execute.mockResolvedValue([{ documentId: 'history-document', frameId: 0, result: validMainWorldResult({
        command: journey.command, result: { ok: true, data: { current, relatedTransactions: [], warnings: [] } },
      }) }]);
      await expect(runPageReadOperationInBackground(journey, source)).resolves.toMatchObject({ result: { ok: true } });
      expect(browserMock.tabs.get).toHaveBeenCalledWith(42);
      expect(execute).toHaveBeenCalledWith(expect.objectContaining({ target: { tabId: 42, documentIds: ['history-document'] } }));
    });

    it('admits only a supported read-only route or an identified classic transaction frame', () => {
      const receipt = { recordType: 'itemreceipt', recordId: '22' };
      const classic = origin + '/app/accounting/transactions/itemrcpt.nl?id=22&classicIframe=T';
      expect(getJourneyNextTarget(origin + '/next/item-receipt/22')).toEqual(receipt);
      expect(getJourneyNativeTarget(classic)).toEqual(receipt);
      for (const suffix of ['&id=22', '&e=T', '&edit=true', '#unsafe', '&classicIframe=T']) {
        expect(getJourneyNativeTarget(classic + suffix)).toBeUndefined();
      }
      for (const path of ['/next/vendor-payment/22', '/next/item-receipt/22/edit', '/next/records/item-receipt/22',
        '/next/item-receipt/22?id=23', '/next/itemreceipt/22', '/next/deposit/22', '/next/item-receipt/22?edit=1']) {
        expect(getJourneyNextTarget(origin + path)).toBeUndefined();
      }
    });

    it('accepts a type change only when the active route, native URL, and request identify the new record', async () => {
      const next = origin + '/next/item-receipt/22';
      const native = origin + '/app/accounting/transactions/itemrcpt.nl?id=22';
      const message = { ...journey, pageUrl: next, payload: { ...payload, recordType: 'itemreceipt', url: native } };
      browserMock.tabs.get.mockResolvedValue({ id: 42, url: next });
      executeMock.mockResolvedValue([{ documentId: 'history-document', frameId: 0, result: validMainWorldResult({
        command: journey.command, result: { ok: true, data: {
          current: { recordId: '22', recordType: 'itemreceipt', relationship: 'current', url: native },
          relatedTransactions: [], warnings: [],
        } },
      }) }]);
      await expect(runPageReadOperationInBackground(message, source)).resolves.toMatchObject({ result: { ok: true } });
      executeMock.mockClear();
      await expect(runPageReadOperationInBackground({ ...journey, pageUrl: next }, source)).resolves.toMatchObject({ result: { ok: false } });
      expect(executeMock).not.toHaveBeenCalled();
    });

    it('rejects unrelated commands, child frames, missing document identity, and other invoices or origins', async () => {
      for (const [message, from] of [
        [request({ pageUrl }), source],
        [journey, { ...source, frameId: 1 }],
        [journey, { ...source, documentId: undefined }],
        [journey, { ...source, url: oldUrl.replace('12345.', '67890.') }],
        [{ ...journey, pageUrl: oldUrl.replace('/11', '/33') }, source],
        [{ ...journey, payload: { ...payload, url: url.replace('12345.', '67890.') } }, source],
        [{ ...journey, payload: { recordType: 'invoice', recordId: '22', url } }, source],
      ] as const) {
        await expect(runPageReadOperationInBackground(message, from)).resolves.toMatchObject({ result: { ok: false } });
      }
      expect(browserMock.tabs.get).not.toHaveBeenCalled();
      expect(executeMock).not.toHaveBeenCalled();
    });

    it('rejects stale or transitioning browser tabs and executor absence without a fallback', async () => {
      for (const tab of [{ id: 42, url: oldUrl }, { id: 42, url: pageUrl, pendingUrl: oldUrl }, { id: 99, url: pageUrl }]) {
        browserMock.tabs.get.mockResolvedValueOnce(tab);
        await expect(runPageReadOperationInBackground(journey, source)).resolves.toMatchObject({ result: { ok: false } });
      }
      Reflect.deleteProperty(browserMock.userScripts, 'execute');
      Reflect.deleteProperty(browserMock.scripting, 'executeScript');
      await expect(runPageReadOperationInBackground(journey, source)).resolves.toMatchObject({ fallback: undefined, result: { ok: false } });
      expect(executeMock).not.toHaveBeenCalled();
      expect(executeScriptMock).not.toHaveBeenCalled();
    });
  });

  it('advertises Firefox one-shot fallback only after validating the actual unavailable executors', async () => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute'); Reflect.deleteProperty(browserMock.scripting, 'executeScript');
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    await expect(runPageReadOperationInBackground(request(), sender())).resolves.toMatchObject({ fallback: 'firefox-main', result: { ok: false } });
    await expect(runPageReadOperationInBackground(request(), sender({ id: 'spoofed' }))).resolves.toMatchObject({ fallback: undefined, result: { ok: false, error: expect.stringContaining('source') } });
    expect(executeMock).not.toHaveBeenCalled(); expect(executeScriptMock).not.toHaveBeenCalled();
  });

  it.each(['wrong-frame', 'wrong-document', 'duplicate'])('rejects %s execution results instead of trusting the first envelope', async mode => {
    const result = { documentId: mode === 'wrong-document' ? 'other-document' : 'current-document', frameId: mode === 'wrong-frame' ? 9 : 0, result: validMainWorldResult() };
    executeMock.mockResolvedValue(mode === 'duplicate' ? [result, result] : [result]);
    await expect(runPageReadOperationInBackground(request(), sender({ documentId: 'current-document' }))).resolves.toMatchObject({ result: { ok: false } });
  });

  it('does not authorize Firefox fallback on Chromium executor absence', async () => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    Reflect.deleteProperty(browserMock.scripting, 'executeScript');
    await expect(runPageReadOperationInBackground(request(), sender())).resolves.toMatchObject({
      fallback: undefined, result: { ok: false, error: expect.stringContaining('unavailable') },
    });
  });

  it('does not interpret an available executor error as fallback authorization', async () => {
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    executeMock.mockRejectedValue(new Error('MAIN-world execution is unavailable in this browser.'));
    await expect(runPageReadOperationInBackground(request(), sender())).resolves.toMatchObject({
      fallback: undefined, result: { ok: false, error: expect.stringContaining('unavailable') },
    });
    expect(browserMock.runtime.getBrowserInfo).not.toHaveBeenCalled();
    expect(executeScriptMock).not.toHaveBeenCalled();
  });

  it('validates schema, host, frame and document before querying Firefox availability', async () => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    Reflect.deleteProperty(browserMock.scripting, 'executeScript');
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    await expect(runPageReadOperationInBackground({ ...request(), payload: { unknown: true } }, sender())).resolves.toBeUndefined();
    for (const invalidSender of [
      sender({ url: 'https://example.com/app/common/custom/custrecordentry.nl?id=7' }),
      sender({ frameId: -1 }),
      sender({ documentId: '' }),
    ]) {
      await expect(runPageReadOperationInBackground(request(), invalidSender)).resolves.toMatchObject({
        fallback: undefined, result: { ok: false },
      });
    }
    expect(browserMock.runtime.getBrowserInfo).not.toHaveBeenCalled();
  });

  it.each(['wrong-frame', 'wrong-document', 'duplicate'])('also rejects %s scripting results on the actual Chromium fallback seam', async mode => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    const result = {
      documentId: mode === 'wrong-document' ? 'other-document' : 'current-document',
      frameId: mode === 'wrong-frame' ? 9 : 0,
      result: validMainWorldResult(),
    };
    executeScriptMock.mockResolvedValue(mode === 'duplicate' ? [result, result] : [result]);
    await expect(runPageReadOperationInBackground(request(), sender({ documentId: 'current-document' }))).resolves.toMatchObject({
      fallback: undefined, result: { ok: false },
    });
    expect(executeScriptMock).toHaveBeenCalledOnce();
  });

  it('accepts the single matching native frame and document result', async () => {
    executeMock.mockResolvedValue([{ documentId: 'current-document', frameId: 0, result: validMainWorldResult() }]);
    await expect(runPageReadOperationInBackground(request(), sender({ documentId: 'current-document' }))).resolves.toMatchObject({ result: { ok: true } });
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({ target: { documentIds: ['current-document'], tabId: 42 } }));
  });

  it('bounds the actual Firefox availability lookup and never authorizes its late response', async () => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    Reflect.deleteProperty(browserMock.scripting, 'executeScript');
    vi.useFakeTimers();
    let resolveAvailability: ((value: { name: string }) => void) | undefined;
    browserMock.runtime.getBrowserInfo.mockImplementation(() => new Promise(resolve => { resolveAvailability = resolve; }));
    const pending = runPageReadOperationInBackground(request({ timeoutMs: 1_000 }), sender());
    await vi.advanceTimersByTimeAsync(1_001);
    await expect(pending).resolves.toMatchObject({ fallback: undefined, result: { ok: false, error: expect.stringContaining('timed out') } });
    resolveAvailability?.({ name: 'Firefox' });
    await Promise.resolve();
    expect(executeMock).not.toHaveBeenCalled(); expect(executeScriptMock).not.toHaveBeenCalled();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts only known commands with exact bounded payload schemas', () => {
    expect(PAGE_READ_OPERATION_SOURCE).toBe('netsuite-powertoys-content');
    expect(isPageReadOperationRequest(request())).toBe(true);
    expect(isPageReadOperationRequest({ ...request(), source: 'web-page' })).toBe(false);
    expect(isPageReadOperationRequest({ ...request(), source: 'raccodeck-content' })).toBe(false);
    expect(isPageReadOperationRequest({ ...request(), unexpected: true })).toBe(false);
    expect(isPageReadOperationRequest({
      ...request(),
      command: 'evalAnything',
    })).toBe(false);
    expect(isPageReadOperationRequest({
      ...request(),
      payload: { fieldLimit: 5, unexpected: true },
    })).toBe(false);

    expect(validatePageReadPayload('resolveSuiteletContext', {
      deployId: 'customdeploy_example',
      scriptId: 'customscript_example',
    })).toBe(true);
    expect(validatePageReadPayload('resolveSuiteletContext', {
      deployId: 'customdeploy_example',
      scriptId: '321',
    })).toBe(true);
    expect(validatePageReadPayload('resolveSuiteletContext', {
      scriptId: 'customscript_example',
      unexpected: true,
    })).toBe(false);
    expect(validatePageReadPayload('resolveSuiteletContext', {
      scriptId: 'customscript_<img>',
    })).toBe(false);
    expect(validatePageReadPayload('resolveSuiteletContext', {
      scriptId: 'x'.repeat(129),
    })).toBe(false);
    expect(validatePageReadPayload('resolveSuiteletContext', {
      deployId: 'customdeploy/example',
      scriptId: 'customscript_example',
    })).toBe(false);
  });

  it('escapes envelope data before composing one-shot MAIN-world source', () => {
    const source = buildPageReadMainWorldSource({
      command: 'suiteql',
      correlationId: 'nsp_read_123_abc',
      expiresAt: Date.now() + 2_000,
      pageUrl: PAGE_URL,
      payload: { query: `SELECT '</script><img src=x onerror=alert(1)>' AS payload` },
      source: PAGE_READ_MAIN_WORLD_SOURCE,
    });

    expect(source).toContain('__NSP_DIRECT_PAGE_READ__');
    expect(source).toContain('\\u003c/script>');
    expect(source).not.toContain('</script><img');
    expect(source).not.toContain('window.postMessage');
  });

  it('rejects spoofed senders and non-NetSuite or mismatched targets before execution', async () => {
    await expect(
      runPageReadOperationInBackground(request(), sender({ id: 'another-extension' })),
    ).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('source') } });

    await expect(
      runPageReadOperationInBackground(request(), sender({ id: undefined })),
    ).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('source') } });

    const credentialUrl = PAGE_URL.replace('https://', 'https://user:secret@');
    await expect(runPageReadOperationInBackground(
      request({ pageUrl: credentialUrl }),
      sender({ url: credentialUrl }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('credentials') } });

    const outsideUrl = 'https://example.com/app/common/custom/custrecordentry.nl?id=7';
    await expect(runPageReadOperationInBackground(
      request({ pageUrl: outsideUrl }),
      sender({ url: outsideUrl }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('HTTPS') } });

    const httpUrl = PAGE_URL.replace('https://', 'http://');
    await expect(runPageReadOperationInBackground(
      request({ pageUrl: httpUrl }),
      sender({ url: httpUrl }),
    )).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('HTTPS') } });

    await expect(
      runPageReadOperationInBackground(
        request(),
        sender({ url: PAGE_URL.replace('id=7', 'id=8') }),
      ),
    ).resolves.toMatchObject({ result: { ok: false, error: expect.stringContaining('target') } });

    expect(executeMock).not.toHaveBeenCalled();
  });

  it('executes one validated MAIN read in the requesting frame and preserves correlation', async () => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: validMainWorldResult(),
    }]);

    await expect(
      runPageReadOperationInBackground(request(), sender()),
    ).resolves.toEqual({
      command: 'currentRecordSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true, data: { fields: [], sublists: [] } },
      source: 'nsp:page-read-operation-response',
    });

    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      injectImmediately: true,
      target: { frameIds: [0], tabId: 42 },
      world: 'MAIN',
    }));
  });

  it('accepts transient query drift on the same NetSuite Next record route', async () => {
    const nextUrl = 'https://12345.app.netsuite.com/next/sales-order/6606';
    executeMock.mockResolvedValue([{
      documentId: 'document-next',
      frameId: 0,
      result: validMainWorldResult(),
    }]);

    await expect(runPageReadOperationInBackground(
      request({ pageUrl: `${nextUrl}?nsp_request=1` }),
      sender({
        tab: { id: 42, url: nextUrl },
        url: `${nextUrl}?nsp_sender=2`,
      }),
    )).resolves.toMatchObject({
      result: { ok: true },
    });

    expect(executeMock).toHaveBeenCalledWith(expect.objectContaining({
      target: { frameIds: [0], tabId: 42 },
    }));
  });

  it('validates and accepts fieldHelpSnapshot in runPageReadOperationInBackground', async () => {
    const fieldSnapshotData = {
      canSetDisabled: true,
      canSetMandatory: true,
      canSetValue: true,
      fieldId: 'casetaskevent',
      options: [{ text: 'Case 123', value: '123' }],
      text: 'Case 123',
      value: '123',
    };
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: {
        command: 'fieldHelpSnapshot',
        correlationId: 'nsp_read_field_1',
        result: { ok: true, data: fieldSnapshotData },
        source: PAGE_READ_MAIN_WORLD_SOURCE,
      },
    }]);

    await expect(runPageReadOperationInBackground(
      request({
        command: 'fieldHelpSnapshot',
        correlationId: 'nsp_read_field_1',
        payload: { fieldId: 'casetaskevent' },
      }),
      sender(),
    )).resolves.toMatchObject({
      command: 'fieldHelpSnapshot',
      correlationId: 'nsp_read_field_1',
      result: {
        ok: true,
        data: fieldSnapshotData,
      },
      source: PAGE_READ_OPERATION_RESPONSE,
    });
  });

  it('still rejects a different NetSuite Next record route', async () => {
    const nextUrl = 'https://12345.app.netsuite.com/next/sales-order/6606';

    await expect(runPageReadOperationInBackground(
      request({ pageUrl: nextUrl }),
      sender({ url: nextUrl.replace('6606', '6607') }),
    )).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('target') },
    });

    expect(executeMock).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong source', { source: 'attacker' }],
    ['wrong correlation', { correlationId: 'nsp_read_wrong' }],
    ['wrong command', { command: 'recordObjectSnapshot' }],
    ['invalid result payload', { result: { ok: true, data: { fields: 'invalid', sublists: [] } } }],
    ['extra envelope field', { injected: true }],
  ])('rejects a %s MAIN result', async (_label, override) => {
    executeMock.mockResolvedValue([{
      documentId: 'document-1',
      frameId: 0,
      result: validMainWorldResult(override),
    }]);

    await expect(
      runPageReadOperationInBackground(request(), sender()),
    ).resolves.toMatchObject({
      result: { ok: false, error: expect.stringContaining('invalid') },
    });
  });

  it('validates the bounded Suitelet resolution result schema', () => {
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: {
        deploymentInternalId: '654',
        scriptInternalId: '321',
      },
    })).toBe(true);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: {
        scriptInternalId: '321',
        attackerField: true,
      },
    })).toBe(false);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: { scriptInternalId: '0' },
    })).toBe(false);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: { scriptInternalId: '0321' },
    })).toBe(false);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: { deploymentInternalId: '123456789012345678901' },
    })).toBe(false);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: { deploymentInternalId: '654<script>' },
    })).toBe(false);
    expect(validatePageReadBridgeResult('resolveSuiteletContext', {
      ok: true,
      data: {},
    })).toBe(true);
  });

  it('requires Field Help snapshots to match the requested field and bounded options', () => {
    const payload = { fieldId: 'custrecord_region' };
    const data = {
      canSetDisabled: true,
      canSetMandatory: true,
      canSetValue: true,
      fieldId: 'custrecord_region',
      options: [{ text: 'West', value: 'west' }],
      text: 'West',
      value: 'west',
    };

    expect(validatePageReadBridgeResult('fieldHelpSnapshot', { ok: true, data }, payload)).toBe(true);
    expect(validatePageReadBridgeResult('fieldHelpSnapshot', { ok: true, data })).toBe(true);
    expect(isPageReadMainWorldResult({
      command: 'fieldHelpSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true, data },
      source: PAGE_READ_MAIN_WORLD_SOURCE,
    })).toBe(true);
    expect(isPageReadMainWorldResult({
      command: 'fieldHelpSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true, data },
      source: PAGE_READ_MAIN_WORLD_SOURCE,
    }, payload)).toBe(true);
    expect(isPageReadOperationResponse({
      command: 'fieldHelpSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true, data },
      source: PAGE_READ_OPERATION_RESPONSE,
    })).toBe(true);
    expect(isPageReadOperationResponse({
      command: 'fieldHelpSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true, data },
      source: PAGE_READ_OPERATION_RESPONSE,
    }, payload)).toBe(true);
    expect(validatePageReadBridgeResult('fieldHelpSnapshot', {
      ok: true,
      data: { ...data, fieldId: 'custrecord_other' },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('fieldHelpSnapshot', {
      ok: true,
      data: { ...data, options: Array.from({ length: 501 }, () => ({ text: 'A', value: '1' })) },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('fieldHelpSnapshot', {
      ok: true,
      data: { ...data, text: 'x'.repeat(100_001) },
    }, payload)).toBe(false);
  });

  it('accepts only the exact bounded Saved Search definition schema', () => {
    const payload = { id: 'customsearch_orders', searchType: 'salesorder' };
    const data = {
      columns: [{ name: 'trandate', label: 'Date', sort: 'DESC' }],
      filterExpression: [['mainline', 'is', 'T'], 'AND', ['amount', 'greaterthan', '0']],
      id: 'customsearch_orders',
      searchType: 'salesorder',
      settings: [{ name: 'consolidationtype', value: 'NONE' }],
    };

    expect(validatePageReadPayload('savedSearchDefinition', payload)).toBe(true);
    expect(validatePageReadPayload('savedSearchDefinition', { id: 'customsearch_orders', injected: true })).toBe(false);
    expect(validatePageReadPayload('savedSearchDefinition', { id: '<script>' })).toBe(false);
    expect(validatePageReadBridgeResult('savedSearchDefinition', { ok: true, data }, payload)).toBe(true);
    expect(validatePageReadBridgeResult('savedSearchDefinition', {
      ok: true,
      data: { ...data, id: 'customsearch_other' },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('savedSearchDefinition', {
      ok: true,
      data: { ...data, columns: Array.from({ length: 501 }, () => ({ name: 'trandate' })) },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('savedSearchDefinition', {
      ok: true,
      data: { ...data, columns: [{ name: 'trandate', unsupported: 'x' }] },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('savedSearchDefinition', {
      ok: true,
      data: { ...data, settings: [{ name: 'x'.repeat(129), value: 'NONE' }] },
    }, payload)).toBe(false);
  });

  it('requires an exact, canonical transaction journey target payload', () => {
    const payload = {
      recordId: '6606',
      recordType: 'salesorder',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    };

    expect(validatePageReadPayload('transactionJourneySearch', payload)).toBe(true);
    expect(validatePageReadPayload('transactionJourneySearch', {
      recordId: '11',
      recordType: 'opportunity',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/opprtnty.nl?id=11',
    })).toBe(true);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, recordId: '0' })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, recordId: '6607' })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, recordType: 'invoice' })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', {
      ...payload,
      url: payload.url.replace('https://', 'http://'),
    })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', {
      ...payload,
      url: payload.url.replace('12345.app.netsuite.com', 'example.com'),
    })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, url: `${payload.url}&e=T` })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, url: `${payload.url}#fragment` })).toBe(false);
    expect(validatePageReadPayload('transactionJourneySearch', { ...payload, unexpected: true })).toBe(false);
  });

  it('validates bounded transaction journey results against the requested identity and origin', () => {
    const payload = {
      recordId: '6606',
      recordType: 'salesorder',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    };
    const current = {
      recordId: '6606',
      recordType: 'salesorder',
      relationship: 'current',
      text: 'Sales Order SO6606',
      url: payload.url,
    };
    const related = {
      recordId: '44',
      recordType: 'invoice',
      relationship: 'created-from-source',
      source: 'N/query',
      text: 'Invoice INV44',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=44',
    };
    const result = { current, relatedTransactions: [related], warnings: [] };

    expect(validatePageReadBridgeResult('transactionJourneySearch', { ok: true, data: result }, payload)).toBe(true);
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true,
      data: { ...result, current: { ...current, recordId: '6607', url: current.url.replace('6606', '6607') } },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true,
      data: { ...result, relatedTransactions: [{ ...related, url: related.url.replace('12345.app.netsuite.com', 'example.com') }] },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true,
      data: { ...result, relatedTransactions: [{ ...related, url: `${related.url}&whence=secret` }] },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true,
      data: { ...result, relatedTransactions: Array.from({ length: 201 }, (_, index) => ({
        ...related,
        recordId: String(index + 1),
        url: `https://12345.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=${index + 1}`,
      })) },
    }, payload)).toBe(false);
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true,
      data: { ...result, warnings: Array.from({ length: 21 }, () => 'warning') },
    }, payload)).toBe(false);
  });

  it('validates bounded and correlated record script/workflow result metadata', () => {
    const data = {
      capture: {
        deploymentLimit: 200,
        deploymentsCaptured: 1,
        deploymentsTruncated: false,
        truncated: false,
        workflowLimit: 100,
        workflowsCaptured: 1,
        workflowsTruncated: false,
      },
      recordId: '7',
      recordType: 'salesorder',
      scriptDeployments: [{
        deployed: 'T',
        executionContexts: 'USERINTERFACE, CSVIMPORT',
        id: '22',
        localizationContexts: 'FR, CA',
        name: 'Sales Order UE',
        scriptId: '33',
        url: 'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=33',
      }],
      workflows: [{
        id: '11',
        name: 'Approval Workflow',
        url: 'https://12345.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=11&e=T',
      }],
    };

    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', { ok: true, data })).toBe(true);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...data,
        scriptDeployments: [{ ...data.scriptDeployments[0], executionContexts: { unsafe: true } }],
      },
    })).toBe(false);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: { ...data, capture: { ...data.capture, workflowsCaptured: 2 } },
    })).toBe(false);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...data,
        scriptDeployments: [{
          ...data.scriptDeployments[0],
          url: 'https://example.com/app/common/scripting/script.nl?id=33',
        }],
      },
    })).toBe(false);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: { ...data, workflows: Array.from({ length: 101 }, () => data.workflows[0]) },
    })).toBe(false);

    const groupIds = ['userEventScripts', 'clientScripts', 'customForms', 'workflows', 'serverScriptsLocalized', 'clientScriptsLocalized'];
    const v2Data = {
      ...data,
      schemaVersion: 2,
      record: { id: '7', mode: 'view', type: 'salesorder' },
      nativeUrls: { editor: 'https://12345.app.netsuite.com/app/common/scripting/scriptedrecord.nl?id=SALESORDER&e=T' },
      groups: groupIds.map((id, index) => ({
        id,
        label: id,
        rows: index === 0 ? [{
          kind: 'script',
          name: 'Sales Order UE',
          sequence: 1,
          deployed: true,
          locked: true,
          scriptFile: {
            id: '9001',
            name: 'sales_order_ue.js',
            viewable: true,
            downloadable: true,
            editable: true,
            url: 'https://12345.app.netsuite.com/app/common/media/mediaitem.nl?id=9001',
            contentUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9001&c=TEST123&h=abcdefghijklmnop9001&_xt=.js',
            downloadUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9001&c=TEST123&h=abcdefghijklmnop9001&_xt=.js&_xd=T',
            editUrl: 'https://12345.app.netsuite.com/app/common/media/edittextmediaitem.nl?id=9001&e=T&l=T&target=filesize&syntaxHighlighting=T',
          },
        }] : [],
        source: 'native',
        truncated: false,
        warnings: [],
      })),
    };
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', { ok: true, data: v2Data })).toBe(true);
    const localized = { ...v2Data, groups: v2Data.groups.map((group, index) => index === 0 ? { ...group, rows: group.rows.map(row => ({ ...row, localizationContexts: Array.from({ length: 248 }, (_, i) => `Country ${i}`) })) } : group) };
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', { ok: true, data: localized })).toBe(true);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', { ok: true, data: { ...localized, groups: localized.groups.map((group, index) => index === 0 ? { ...group, rows: group.rows.map(row => ({ ...row, localizationContexts: Array(301).fill('Country') })) } : group) } })).toBe(false);


    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...v2Data,
        recordId: undefined,
        record: { mode: 'create', type: 'salesorder' },
      },
    })).toBe(true);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...v2Data,
        groups: v2Data.groups.map((group, index) => index === 0 ? {
          ...group,
          rows: [{ ...group.rows[0], scriptFile: { ...group.rows[0].scriptFile, downloadable: 'yes' } }],
        } : group),
      },
    })).toBe(false);
    for (const contentUrl of [
      'https://example.com/core/media/media.nl?id=9001&c=TEST123&h=abcdefghijklmnop9001',
      'https://12345.app.netsuite.com/core/media/media.nl?id=9002&c=TEST123&h=abcdefghijklmnop9001',
      'https://12345.app.netsuite.com/core/media/media.nl?id=9001&c=TEST123&h=short',
      'https://12345.app.netsuite.com/core/media/media.nl?id=9001&c=TEST123&h=abcdefghijklmnop9001&unexpected=yes',
    ]) {
      expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
        ok: true,
        data: {
          ...v2Data,
          groups: v2Data.groups.map((group, index) => index === 0 ? {
            ...group,
            rows: [{ ...group.rows[0], scriptFile: { ...group.rows[0].scriptFile, contentUrl } }],
          } : group),
        },
      })).toBe(false);
    }
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...v2Data,
        groups: v2Data.groups.map((group, index) => index === 0 ? {
          ...group,
          rows: [{ ...group.rows[0], scriptFile: { ...group.rows[0].scriptFile, editUrl: 'https://example.com/app/common/media/edittextmediaitem.nl?id=9001' } }],
        } : group),
      },
    })).toBe(false);
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', {
      ok: true,
      data: {
        ...v2Data,
        groups: v2Data.groups.map((group, index) => index === 0 ? {
          ...group,
          rows: [{ ...group.rows[0], scriptFile: { ...group.rows[0].scriptFile, editUrl: 'https://12345.app.netsuite.com/app/common/media/edittextmediaitem.nl?id=9001&e=T&target=other' } }],
        } : group),
      },
    })).toBe(false);
  });

  it('uses Chromium scripting MAIN-world execution when userScripts is unavailable', async () => {
    browserMock.userScripts.execute = undefined as unknown as typeof executeMock;
    executeScriptMock.mockResolvedValue([{ frameId: 0, result: validMainWorldResult() }]);

    await expect(
      runPageReadOperationInBackground(request(), sender()),
    ).resolves.toMatchObject({
      command: 'currentRecordSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: true },
    });
    expect(executeScriptMock).toHaveBeenCalledWith(expect.objectContaining({
      target: { frameIds: [0], tabId: 42 }, world: 'MAIN',
    }));
  });

  it('accepts a bounded saved-search definition returned from Chromium MAIN world', async () => {
    browserMock.userScripts.execute = undefined as unknown as typeof executeMock;
    const savedSearchRequest = request({
      command: 'savedSearchDefinition',
      payload: { id: '1598', searchType: 'role' },
    });
    const savedSearchMainResult = {
      command: 'savedSearchDefinition',
      correlationId: savedSearchRequest.correlationId,
      result: {
        ok: true,
        data: {
          columns: [{ name: 'name', summary: 'GROUP' }],
          filterExpression: [[{ isnot: false, name: 'name', operator: 'isnot', values: ['Administrator'] }]],
          id: '1598',
          searchType: 'role',
          settings: [],
        },
      },
      source: PAGE_READ_MAIN_WORLD_SOURCE,
    };
    expect(validatePageReadBridgeResult(
      'savedSearchDefinition', savedSearchMainResult.result, savedSearchRequest.payload,
    )).toBe(true);
    expect(isPageReadMainWorldResult(savedSearchMainResult)).toBe(true);
    executeScriptMock.mockResolvedValue([{
      frameId: 0,
      result: savedSearchMainResult,
    }]);

    const response = await runPageReadOperationInBackground(savedSearchRequest, sender());
    expect(response).toMatchObject({
      result: { ok: true },
    });
  });

  it('returns a bounded timeout failure and ignores a late MAIN result', async () => {
    vi.useFakeTimers();
    executeMock.mockReturnValue(new Promise(() => undefined));
    const pending = runPageReadOperationInBackground(request({ timeoutMs: 1_000 }), sender());

    await vi.advanceTimersByTimeAsync(1_251);

    await expect(pending).resolves.toMatchObject({
      command: 'currentRecordSnapshot',
      correlationId: 'nsp_read_123_abc',
      result: { ok: false, error: expect.stringContaining('timed out') },
    });
  });
});


describe('record script workflow schema diagnostics', () => {
  it('identifies a rejected optional field without exposing its value', () => {
    const row = { kind: 'script', name: 'private account script', sequence: 1, details: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`private-${i}`, 'secret content'])) };
    expect(getRecordScriptWorkflowValidationDiagnostic({ groups: [{ rows: [row] }] })).toBe('groups[0].rows[0].details');
    expect(getRecordScriptWorkflowValidationDiagnostic({ groups: [{ rows: [{ ...row, details: undefined, sequence: 101 }] }] })).toBe('groups[0].rows[0]');
    expect(getRecordScriptWorkflowValidationDiagnostic({ groups: [{ rows: Array(101).fill(row) }] })).toBe('groups[0].rows.limit');
  });
});
