// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Window as FixtureWindow } from 'happy-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = {
  runtime: {
    id: 'nsp-test',
    getURL: vi.fn((path: string) => `chrome-extension://nsp-test${path}`),
    sendMessage: vi.fn(),
    getBrowserInfo: vi.fn(async () => ({ name: 'Chrome' })),
  },
  userScripts: { execute: vi.fn() },
};
const originalReadExecute = browserMock.userScripts.execute;

vi.mock('wxt/browser', () => ({ browser: browserMock }));

describe('page bridge', () => {
  beforeEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7');
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    browserMock.runtime.getURL.mockClear();
    browserMock.runtime.sendMessage.mockReset();
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Chrome' });
    browserMock.userScripts.execute = originalReadExecute;
    Reflect.deleteProperty(window, 'wrappedJSObject');
    Reflect.deleteProperty(window, 'nlapiGetLineItemCount'); Reflect.deleteProperty(window, 'nlapiGetLineItemValue');
    vi.unstubAllGlobals();
    delete (window as any).require;
    delete (window as any).__nspRequire;
    delete (window as any).nlapiGetRecordId;
    delete (window as any).nlapiGetRecordType;
    delete (window as any).nsapiInitRecords;
    delete (window as any).nsRecordTypes;
    delete (window as any).nlapiLoadRecord;
    delete (window as any).nlapiSubmitField;
    delete (window as any).nlapiSubmitRecord;
    delete (window as any).nlapiGetFieldValue;
    delete (window as any).nlapiGetFieldText;
    delete (window as any).nlapiGetField;
    delete (window as any).nlapiSetFieldValue;
    delete (window as any).nlapiSetFieldMandatory;
    delete (window as any).nlapiSetFieldDisabled;
    delete (window as any).N;
    delete (window as any).recId;
    delete (window as any).recType;
    delete (window as any).currentRec;
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('connects the actual broker fallback to wrappedJSObject and the real one-shot read receiver', async () => {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    Object.defineProperty(window, 'wrappedJSObject', { value: { Function: window.Function }, configurable: true });
    const count = vi.fn(() => 2); const line = vi.fn((_sublist: string, _field: string, index: number) => `synthetic-line-${index}`);
    Object.defineProperty(window, 'nlapiGetLineItemCount', { value: count, configurable: true });
    Object.defineProperty(window, 'nlapiGetLineItemValue', { value: line, configurable: true });
    const { runPageReadOperationInBackground } = await import('../src/core/page-bridge/page-read-background');
    browserMock.runtime.sendMessage.mockImplementation(message => runPageReadOperationInBackground(message, {
      id: browserMock.runtime.id, frameId: 0, tab: { id: 1, url: location.href }, url: location.href,
    }));
    const { getLineIds } = await import('../src/core/page-bridge/page-bridge');
    await expect(getLineIds(['item'])).resolves.toEqual({ ok: true, data: { item: ['synthetic-line-1', 'synthetic-line-2'] } });
    expect(count).toHaveBeenCalledWith('item'); expect(line).toHaveBeenCalledWith('item', 'lineuniquekey', 1);
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledOnce(); expect(document.querySelector('script')).toBeNull();
  });

  async function installRealFirefoxReadBoundary() {
    Reflect.deleteProperty(browserMock.userScripts, 'execute');
    browserMock.runtime.getBrowserInfo.mockResolvedValue({ name: 'Firefox' });
    const nativeFunction = vi.fn((...args: string[]) => window.Function(...args));
    Object.defineProperty(window, 'wrappedJSObject', { value: { Function: nativeFunction }, configurable: true });
    const count = vi.fn(() => 1);
    const line = vi.fn(() => 'synthetic-line');
    Object.defineProperty(window, 'nlapiGetLineItemCount', { value: count, configurable: true });
    Object.defineProperty(window, 'nlapiGetLineItemValue', { value: line, configurable: true });
    const { runPageReadOperationInBackground } = await import('../src/core/page-bridge/page-read-background');
    const route = (message: unknown, url = location.href) => runPageReadOperationInBackground(message, {
      id: browserMock.runtime.id, frameId: 0, tab: { id: 1, url }, url,
    });
    browserMock.runtime.sendMessage.mockImplementation(route);
    const { runPageBridgeCommand } = await import('../src/core/page-bridge/page-bridge');
    return { count, line, nativeFunction, route, runPageBridgeCommand };
  }

  it('does not invoke the actual Firefox receiver after a broker security refusal', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    browserMock.runtime.sendMessage.mockImplementation(message => boundary.route(message, 'https://example.com/'));
    await expect(boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] })).resolves.toMatchObject({ ok: false });
    expect(boundary.nativeFunction).not.toHaveBeenCalled();
    expect(boundary.count).not.toHaveBeenCalled();
  });

  it('rejects a contradictory fallback success envelope before invoking the Firefox receiver', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    browserMock.runtime.sendMessage.mockImplementation(async message => {
      const response = await boundary.route(message);
      return { ...response, result: { ok: true, data: { item: ['untrusted-line'] } } };
    });
    await expect(boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] })).resolves.toMatchObject({ ok: false, error: expect.stringContaining('executor unavailability') });
    expect(boundary.nativeFunction).not.toHaveBeenCalled(); expect(boundary.count).not.toHaveBeenCalled();
  });

  it('does not invoke Firefox fallback after the URL changes while the real broker response is pending', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    browserMock.runtime.sendMessage.mockImplementation(async message => {
      const response = await boundary.route(message);
      (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=8');
      return response;
    });
    await expect(boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] })).resolves.toMatchObject({ ok: false, error: expect.stringContaining('target changed') });
    expect(boundary.nativeFunction).not.toHaveBeenCalled();
    expect(boundary.count).not.toHaveBeenCalled();
  });

  it('does not invoke Firefox fallback when the target document is replaced at the same URL', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    browserMock.runtime.sendMessage.mockImplementation(async message => {
      const response = await boundary.route(message);
      vi.spyOn(window, 'document', 'get').mockReturnValue(document.implementation.createHTMLDocument('replacement'));
      return response;
    });
    await expect(boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] })).resolves.toMatchObject({ ok: false, error: expect.stringContaining('target changed') });
    expect(boundary.nativeFunction).not.toHaveBeenCalled();
    expect(boundary.count).not.toHaveBeenCalled();
  });

  it('does not renew an expired request when the actual Firefox availability response arrives late', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    vi.useFakeTimers();
    browserMock.runtime.sendMessage.mockImplementation(async message => {
      const response = await boundary.route(message);
      await new Promise(resolve => setTimeout(resolve, 1_050));
      return response;
    });
    const pending = boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] }, 1_000);
    await vi.advanceTimersByTimeAsync(1_050);
    await expect(pending).resolves.toMatchObject({ ok: false, error: expect.stringContaining('expired') });
    expect(boundary.nativeFunction).not.toHaveBeenCalled();
    expect(boundary.count).not.toHaveBeenCalled();
  });

  it('rejects a real receiver result if the page changes during its native read', async () => {
    const boundary = await installRealFirefoxReadBoundary();
    boundary.line.mockImplementation(() => {
      (window as any).happyDOM.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=8');
      return 'synthetic-line';
    });
    await expect(boundary.runPageBridgeCommand('getLineIds', { sublists: ['item'] })).resolves.toMatchObject({ ok: false, error: expect.stringContaining('target changed') });
    expect(boundary.nativeFunction).toHaveBeenCalledOnce();
    expect(boundary.line).toHaveBeenCalledOnce();
    expect(document.querySelector('script')).toBeNull();
  });

  async function executePublicPageBridge<T>(
    command: string,
    payload: Record<string, unknown>,
    overrides: Record<string, unknown> = {},
  ): Promise<T> {
    const envelope = {
      command,
      correlationId: `nsp_read_test_${Date.now()}`,
      expiresAt: Date.now() + 5_000,
      pageUrl: window.location.href,
      payload,
      source: 'netsuite-powertoys-page-read-main',
      ...overrides,
    };
    const serialized = JSON.stringify(envelope).replace(/</g, '\\u003c');
    const source = readFileSync(join('public', 'page-bridge.js'), 'utf8');
    const mainWorldResult = await window.eval(
      `(async function () { const __NSP_DIRECT_PAGE_READ__ = Object.freeze(${serialized}); return ${source} }())`,
    ) as { result: T };
    if (command === 'recordScriptWorkflowSummary') {
      const { validatePageReadBridgeResult } = await import('../src/core/messaging/page-read-operations');
      expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', mainWorldResult.result)).toBe(true);
    }
    return mainWorldResult.result;
  }

  function installUnavailableCurrentRecord(): void {
    // A real receiver with an explicit unavailable SuiteScript capability;
    // do not let this DOM-only fixture attempt hidden-frame module recovery.
    (window as any).require = vi.fn((names: string[], resolve: (module: unknown) => void) => {
      expect(names).toEqual(['N/currentRecord']);
      resolve({ get: () => null });
    });
  }

  function installLegacyReadApis(options: {
    emitStrictModeConsoleNoise?: boolean;
    failExpenseColumns?: boolean;
  } = {}): { submitField: ReturnType<typeof vi.fn>; submitRecord: ReturnType<typeof vi.fn> } {
    const submitField = vi.fn();
    const submitRecord = vi.fn();
    (window as any).nlapiGetRecordId = vi.fn(() => '123');
    (window as any).nlapiGetRecordType = vi.fn(() => 'salesorder');
    (window as any).nsapiInitRecords = vi.fn(() => {
      (window as any).nsRecordTypes = { salesorder: { scriptable: true } };
    });
    (window as any).nlapiLoadRecord = vi.fn(() => {
      if (options.emitStrictModeConsoleNoise) {
        console.error(
          "TypeError: 'caller', 'callee', and 'arguments' properties may not be accessed on strict mode functions\n" +
            '    at nsapiQueryScript (https://td3050000.app.netsuite.com/javascript/NLAPI.jsp:4349:56)\n' +
            '    at nlapiLoadRecord (https://td3050000.app.netsuite.com/javascript/NLAPI.jsp:2124:5)',
        );
      }
      return {
        getAllFields: vi.fn(() => ['tranid', 'entity', 'memo', 'custbody_extra']),
        getFieldValue: vi.fn((fieldId: string) => ({
          custbody_extra: 'Extra from load',
          entity: 'Acme Customer',
          memo: 'Loaded memo',
          tranid: 'SO123',
        })[fieldId] ?? ''),
        getLineItemCount: vi.fn((sublistId: string) => (sublistId === 'item' ? 2 : 1)),
        getAllLineItemFields: vi.fn((sublistId: string) => {
          if (options.failExpenseColumns && sublistId === 'expense') throw new Error('expense unavailable');
          return sublistId === 'item'
            ? ['item', 'quantity', 'description', 'inventorydetail', 'rate']
            : ['account', 'amount', 'memo'];
        }),
        getLineItemValue: vi.fn((sublistId: string, fieldId: string, line: number) => {
          if (sublistId === 'item' && fieldId === 'rate') return line === 1 ? '15.00' : '10.00';
          return '';
        }),
      };
    });
    (window as any).nlapiSubmitField = submitField;
    (window as any).nlapiSubmitRecord = submitRecord;
    return { submitField, submitRecord };
  }

  it('routes read commands through extension messaging without trusting a pre-existing DOM script', async () => {
    const existingScript = document.createElement('script');
    existingScript.id = 'nsp-page-bridge-script';
    existingScript.dataset.nspBridgeNonce = 'page-readable-attacker-value';
    document.head.append(existingScript);
    const appendSpy = vi.spyOn(document.head, 'appendChild');
    browserMock.runtime.sendMessage.mockImplementation(async (request: any) => ({
      command: request.command,
      correlationId: request.correlationId,
      result: { ok: true, data: { fields: [], sublists: [] } },
      source: 'nsp:page-read-operation-response',
    }));

    const { runPageBridgeCommand } = await import('../src/core/page-bridge/page-bridge');
    await expect(
      runPageBridgeCommand('currentRecordSnapshot', { fieldLimit: 5 }, 1000),
    ).resolves.toEqual({ ok: true, data: { fields: [], sublists: [] } });

    expect(appendSpy).not.toHaveBeenCalled();
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      command: 'currentRecordSnapshot',
      correlationId: expect.stringMatching(/^nsp_read_/),
      pageUrl: window.location.href,
      payload: { fieldLimit: 5 },
      source: 'netsuite-powertoys-content',
      type: 'nsp:page-read-operation',
    }));
  });

  it('ignores forged DOM responses regardless of nonce, source, or request id', async () => {
    let resolveExtensionResponse: ((value: unknown) => void) | undefined;
    browserMock.runtime.sendMessage.mockImplementation(
      () => new Promise((resolve) => {
        resolveExtensionResponse = resolve;
      }),
    );

    const { runPageBridgeCommand } = await import('../src/core/page-bridge/page-bridge');
    const pending = runPageBridgeCommand('currentRecordSnapshot', { fieldLimit: 5 }, 1000);
    await vi.waitFor(() => expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1));
    const request = browserMock.runtime.sendMessage.mock.calls[0]?.[0] as any;

    for (const forged of [
      {
        source: 'nsp-page-bridge-response',
        requestId: request.correlationId,
        bridgeNonce: 'wrong-nonce',
        result: { ok: true, data: { fields: [{ id: 'spoofed', text: '', value: '' }], sublists: [] } },
      },
      {
        source: 'attacker',
        requestId: 'wrong-request-id',
        bridgeNonce: 'page-readable-attacker-value',
        result: { ok: true, data: { fields: [{ id: 'spoofed', text: '', value: '' }], sublists: [] } },
      },
    ]) {
      window.dispatchEvent(new MessageEvent('message', {
        data: forged,
        origin: window.location.origin,
        source: window,
      }));
    }

    resolveExtensionResponse?.({
      command: request.command,
      correlationId: request.correlationId,
      result: { ok: true, data: { fields: [], sublists: [] } },
      source: 'nsp:page-read-operation-response',
    });
    await expect(pending).resolves.toEqual({ ok: true, data: { fields: [], sublists: [] } });
  });

  it.each([
    ['wrong source', { source: 'attacker' }],
    ['wrong correlation', { correlationId: 'nsp_read_wrong' }],
    ['wrong command', { command: 'recordObjectSnapshot' }],
    ['invalid payload result', { result: { ok: true, data: { fields: 'not-an-array', sublists: [] } } }],
    ['extra envelope field', { injected: true }],
  ])('rejects a %s extension response', async (_label, override) => {
    browserMock.runtime.sendMessage.mockImplementation(async (request: any) => ({
      command: request.command,
      correlationId: request.correlationId,
      result: { ok: true, data: { fields: [], sublists: [] } },
      source: 'nsp:page-read-operation-response',
      ...override,
    }));
    const { runPageBridgeCommand } = await import('../src/core/page-bridge/page-bridge');
    await expect(
      runPageBridgeCommand('currentRecordSnapshot', { fieldLimit: 5 }, 1000),
    ).resolves.toEqual({
      ok: false,
      error: 'Page read response failed source, correlation, or schema validation.',
    });
  });

  it('keeps write execution out of the read-only page bridge resource', () => {
    const source = readFileSync(join('public', 'page-bridge.js'), 'utf8');
    const handlersMatch = source.match(/var handlers = \{([\s\S]*?)\n  \};/);
    const handlerNames = [...(handlersMatch?.[1] ?? '').matchAll(/^\s*([a-zA-Z0-9_]+):/gm)].map((match) => match[1]).sort();

    expect(source).toContain('recordObjectSnapshot');
    expect(handlerNames).toEqual([
      'advancedPdfEditorSnapshot',
      'currentRecordSnapshot',
      'exposeConsoleModules',
      'fieldHelpAuditHistory',
      'fieldHelpSnapshot',
      'getLineIds',
      'listFsmConfigurations',
      'nativePopupEvidence',
      'readFsmConfiguration',
      'recordActionIdentity',
      'recordObjectSnapshot',
      'recordScriptWorkflowSummary',
      'refreshSublistMachine',
      'resetFormSubmitState',
      'resolveSuiteletContext',
      'savedSearchDefinition',
      'stockInventoryContext',
      'stockInventoryRead',
      'suiteql',
      'transactionJourneySearch',
    ]);
    expect(source).not.toContain('nsp-page-write-response');
    expect(source).not.toContain('nsp-record-write-request');
    expect(source).not.toContain('nlapiSubmitField(');
    expect(source).not.toContain('nlapiSubmitRecord(');
    expect(source).not.toContain('fieldHelpSetValue');
    expect(source).not.toContain('fieldHelpSetMandatory');
    expect(source).not.toContain('fieldHelpSetDisabled');
    expect(source).not.toContain('nlapiSetFieldValue(');
    expect(source).not.toContain('nlapiSetFieldMandatory(');
    expect(source).not.toContain('nlapiSetFieldDisabled(');
    expect(source).not.toContain('window.postMessage');
    expect(source).not.toContain("addEventListener('message'");
    expect(source).not.toContain('nspBridgeNonce');
    expect(source).not.toContain('__nspPageBridgeInstalled');
    expect(source).toContain('__NSP_DIRECT_PAGE_READ__');
  });

  it('returns a bounded Field Help snapshot correlated to the requested field ID', async () => {
    (window as any).nlapiGetFieldValue = vi.fn(() => 'west');
    (window as any).nlapiGetFieldText = vi.fn(() => 'West');
    (window as any).nlapiGetRecordId = vi.fn(() => '7');
    (window as any).nlapiGetRecordType = vi.fn(() => 'customrecord_demo');
    (window as any).nlapiGetField = vi.fn(() => ({
      getSelectOptions: () => Array.from({ length: 700 }, (_, index) => ({
        text: `Option ${index}`,
        value: String(index),
      })),
    }));

    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'custrecord_region' });

    expect(result).toEqual(expect.objectContaining({ ok: true }));
    expect(result.data.fieldId).toBe('custrecord_region');
    expect(result.data.options).toHaveLength(500);
  });

  it.each([
    '<span id="memo">View-only memo</span>',
    '<a id="memo" href="#native">View-only relation</a>',
    '<button id="memo" value="action">Native action</button>',
    '<input id="memo" type="submit" value="Submit">',
    '<input id="memo" type="file">',
  ])('does not advertise a DOM setter for non-value field markup: %s', async (markup) => {
    installUnavailableCurrentRecord();
    document.body.innerHTML = markup;
    const before = document.body.innerHTML;
    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'memo' });
    expect(result).toMatchObject({ ok: true, data: { fieldId: 'memo', canSetValue: false } });
    expect(document.body.innerHTML).toBe(before);
  });

  it.each([
    '<input id="memo" value="Native value">',
    '<textarea id="memo">Native value</textarea>',
    '<select id="memo"><option value="native" selected>Native value</option></select>',
    '<input name="memo" type="hidden" value="native">',
    '<span id="memo">Native text</span><input id="hddn_memo_fs" type="hidden" value="native">',
  ])('recognizes an existing native value control without mutating it: %s', async (markup) => {
    installUnavailableCurrentRecord();
    document.body.innerHTML = markup;
    const before = document.body.innerHTML;
    const input = vi.fn(); const change = vi.fn();
    document.body.addEventListener('input', input);
    document.body.addEventListener('change', change);
    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'memo' });
    expect(result).toMatchObject({ ok: true, data: { fieldId: 'memo', canSetValue: true } });
    expect(document.body.innerHTML).toBe(before);
    expect(input).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
    document.body.removeEventListener('input', input); document.body.removeEventListener('change', change);
  });

  it('preserves an explicitly available API setter on VIEW without invoking it during the snapshot', async () => {
    installUnavailableCurrentRecord();
    document.body.innerHTML = '<span id="memo">Native memo</span>';
    const setter = vi.fn(); (window as any).nlapiSetFieldValue = setter;
    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'memo' });
    expect(result).toMatchObject({ ok: true, data: { fieldId: 'memo', canSetValue: true } });
    expect(setter).not.toHaveBeenCalled();
  });

  it('never recovers Field Help capabilities from another document or a hidden Edit iframe', async () => {
    document.body.innerHTML = '<span id="memo">Native VIEW memo</span>';
    const foreignLoader = vi.fn((_names: string[], resolve: (module: unknown) => void) => {
      resolve({ get: () => ({ setValue: vi.fn() }) });
    });
    (window as any).__nspRequire = foreignLoader;
    const append = vi.spyOn(document.body, 'appendChild');
    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'memo' });
    expect(result).toMatchObject({ ok: true, data: { fieldId: 'memo', canSetValue: false } });
    expect(foreignLoader).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('reads currentRecord only from the current window without invoking its available setter', async () => {
    const setValue = vi.fn();
    (window as any).require = vi.fn((names: string[], resolve: (module: unknown) => void) => {
      expect(names).toEqual(['N/currentRecord']);
      resolve({ get: () => ({
        id: '7', type: 'customrecord_demo', setValue,
        getValue: () => 'west', getText: () => 'West', getField: () => null,
      }) });
    });
    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'memo' });
    expect(result).toMatchObject({ ok: true, data: {
      fieldId: 'memo', canSetValue: true, value: 'west', text: 'West',
      recordId: '7', recordType: 'customrecord_demo',
    } });
    expect(setValue).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('does not hang and returns active actions when require hangs on undefined N/currentRecord (e.g. casetaskevent on time tracking)', async () => {
    const hangingRequire = vi.fn((_names: string[], _resolve: (mod: unknown) => void) => {
      // Do nothing: mimics RequireJS waiting indefinitely
    });
    (hangingRequire as any).defined = vi.fn((name: string) => false);
    (window as any).require = hangingRequire;

    document.body.innerHTML = `
      <div class="uir-field-wrapper" data-field-name="casetaskevent">
        <span id="casetaskevent_fs_lbl">Case/Task/Event</span>
        <span id="casetaskevent_fs">
          <input type="text" name="inpt_casetaskevent" id="inpt_casetaskevent" value="Case # 7123723">
          <input type="hidden" name="casetaskevent" id="casetaskevent" value="242565618">
        </span>
      </div>
    `;
    (window as any).nlapiGetFieldValue = vi.fn((fieldId: string) => (fieldId === 'casetaskevent' ? '242565618' : null));
    (window as any).nlapiGetFieldText = vi.fn((fieldId: string) => (fieldId === 'casetaskevent' ? 'Case # 7123723' : ''));
    (window as any).nlapiSetFieldMandatory = vi.fn();
    (window as any).nlapiSetFieldDisabled = vi.fn();

    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'casetaskevent' });

    expect(result).toMatchObject({
      ok: true,
      data: {
        fieldId: 'casetaskevent',
        value: '242565618',
        text: 'Case # 7123723',
        canSetValue: true,
        canSetDisabled: true,
        canSetMandatory: true,
      },
    });
  });

  it('supports SuiteScript 1.0 nlobjSelectOption getId() and getText() in fieldHelpSnapshot', async () => {
    installUnavailableCurrentRecord();
    (window as any).nlapiGetField = vi.fn(() => ({
      getSelectOptions: () => [
        { getId: () => '1', getText: () => 'Active' },
        { getId: () => '2', getText: () => 'Inactive' },
      ],
    }));

    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'custentity_status' });

    expect(result).toMatchObject({
      ok: true,
      data: {
        fieldId: 'custentity_status',
        options: [
          { value: '1', text: 'Active' },
          { value: '2', text: 'Inactive' },
        ],
      },
    });
  });

  it('loads options via N/record.load in VIEW mode when DOM options are empty and recordType is available', async () => {
    const mockField = {
      getSelectOptions: vi.fn(() => [
        { value: '101', text: 'United States' },
        { value: '102', text: 'Canada' },
      ]),
    };
    const mockLoadedRecord = {
      getField: vi.fn(() => mockField),
      getValue: vi.fn(() => '101'),
      getText: vi.fn(() => 'United States'),
    };
    (window as any).nlapiGetRecordType = vi.fn(() => 'customer');
    (window as any).nlapiGetRecordId = vi.fn(() => '987');
    (window as any).require = vi.fn((names: string[], resolve: (module: unknown) => void) => {
      if (names.includes('N/currentRecord')) {
        resolve({ get: () => null });
      } else if (names.includes('N/record')) {
        resolve({
          load: vi.fn(() => mockLoadedRecord),
        });
      }
    });

    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'custentity_country' });

    expect(result).toMatchObject({
      ok: true,
      data: {
        fieldId: 'custentity_country',
        recordType: 'customer',
        recordId: '987',
        options: [
          { value: '101', text: 'United States' },
          { value: '102', text: 'Canada' },
        ],
      },
    });
  });

  it('ignores unrelated script arrays and only extracts options from target field assignments', async () => {
    installUnavailableCurrentRecord();
    const script = document.createElement('script');
    script.textContent = `
      var searchCols = [['id', 'subsidiary'], ['country', 'id'], ['createdfrom', 'id']];
      var inpt_custentity_tier_options = [['1', 'Tier 1'], ['2', 'Tier 2']];
    `;
    document.body.appendChild(script);

    const result = await executePublicPageBridge<any>('fieldHelpSnapshot', { fieldId: 'custentity_tier' });

    expect(result).toMatchObject({
      ok: true,
      data: {
        fieldId: 'custentity_tier',
        options: [
          { value: '1', text: 'Tier 1' },
          { value: '2', text: 'Tier 2' },
        ],
      },
    });
    expect(result.data.options.some((o: any) => o.text === 'subsidiary')).toBe(false);
  });

  it('loads a Saved Search definition only from an exact Classic or Next editor route', async () => {
    const load = vi.fn(() => ({
      columns: [{ name: 'trandate', toJSON: () => ({ label: 'Date', name: 'trandate' }) }],
      filterExpression: [['mainline', 'is', 'T']],
      searchType: 'transaction',
      settings: [{ name: 'consolidationtype', value: 'NONE' }],
    }));
    (window as any).require = vi.fn((names: string[], resolve: (...modules: unknown[]) => void) => {
      expect(names).toEqual(['N/search']);
      resolve({ load });
    });

    for (const route of [
      'https://12345.app.netsuite.com/app/common/search/search.nl?id=1823',
      'https://12345.app.netsuite.com/next/app/common/search/search.nl?id=1823&cu=T&e=T',
    ]) {
      (window as any).happyDOM?.setURL(route);
      await expect(executePublicPageBridge<any>('savedSearchDefinition', { id: '1823' })).resolves.toMatchObject({
        ok: true,
        data: {
          columns: [{ label: 'Date', name: 'trandate' }],
          id: '1823',
          searchType: 'transaction',
        },
      });
    }

    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/next/saved-search-results/1823');
    await expect(executePublicPageBridge<any>('savedSearchDefinition', { id: '1823' })).resolves.toMatchObject({
      ok: false,
      error: 'Saved Search definition requires the exact saved Search editor page.',
    });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('rejects transaction journey reads that are not correlated to the exact transaction view', async () => {
    (window as any).happyDOM?.setURL(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    );

    await expect(executePublicPageBridge('transactionJourneySearch', {
      recordId: '6607',
      recordType: 'salesorder',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606',
    })).rejects.toThrow('Invalid direct page read envelope');

    await expect(executePublicPageBridge('transactionJourneySearch', {
      recordId: '6606',
      recordType: 'salesorder',
      url: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&whence=secret',
    })).rejects.toThrow('Invalid direct page read envelope');
  });

  it.each([
    ...['matched', 'different invoice', 'wrong type', 'wrong shell', 'new document', 'frame replaced', 'edit view', 'blank navigation',
      'loader pending', 'record pending', 'wrong type with missing id', 'wrong id with missing type']
      .map(state => [state, 'invoice', 'invoice', 'custinvc']),
    ...[
      ['opportunity', 'opportunity', 'opprtnty'], ['estimate', 'estimate', 'estimate'],
      ['sales-order', 'salesorder', 'salesord'], ['item-fulfillment', 'itemfulfillment', 'itemship'],
      ['customer-payment', 'customerpayment', 'custpymt'], ['return-authorization', 'returnauthorization', 'rtnauth'],
      ['item-receipt', 'itemreceipt', 'itemrcpt'], ['credit-memo', 'creditmemo', 'custcred'],
    ].map(row => ['matched', ...row]),
  ])('pins the native transaction and read modules (%s, %s)', async (state, slug, recordType, file) => {
      const origin = 'https://12345.app.netsuite.com';
      const url = origin + '/app/accounting/transactions/' + file + '.nl?id=701';
      const childUrl = url + '&classicIframe=T' + (state === 'edit view' ? '&e=T' : '');
      (window as any).happyDOM.setURL(origin + '/next/' + (state === 'wrong shell' ? 'sales-order' : slug) + '/701');
      const child = new FixtureWindow({ url: childUrl });
      const frame = document.createElement('iframe');
      frame.id = 'classicIframe';
      Object.defineProperties(frame, { src: { value: childUrl }, contentWindow: { value: child }, contentDocument: { value: child.document } });
      Object.defineProperties(child, { top: { value: window }, parent: { value: child }, frameElement: { value: frame } });
      document.body.append(frame);
      const hostLoader = vi.fn();
      (window as any).require = hostLoader;
      const runSuiteQL = vi.fn(({ query }: { query: string }) => ({ asMappedResults: () =>
        query.includes('ntll.previousdoc = ?') ? [{ id: 801, type: 'RtnAuth', tranid: 'RMA-801' }] : [] }));
      const loader = vi.fn(([module]: string[], success: (value: unknown) => void, failure: (error: Error) => void) => {
        if (module === 'N/currentRecord') {
          if (state === 'frame replaced') frame.remove();
          success({ get: () => ({
            type: state.startsWith('wrong type') ? 'vendorpayment' : state === 'wrong id with missing type' ? '' : recordType,
            id: ['record pending', 'wrong type with missing id'].includes(state) ? '' : ['different invoice', 'wrong id with missing type'].includes(state) ? '702' : '701',
          }) });
        } else if (module === 'N/query') success({ runSuiteQL });
        else failure(new Error('search unavailable'));
      });
      Object.defineProperty(child, 'require', { value: state === 'loader pending' ? undefined : loader });
      Object.defineProperty(child, 'performance', { value: {
        timeOrigin: 1700000000000, getEntriesByType: () => [{ name: state === 'blank navigation' ? 'about:blank' : childUrl }],
      } });
      try {
        const payload = { recordId: '701', recordType, url, documentTimeOrigin: child.performance.timeOrigin + (state === 'new document' ? 1 : 0) };
        const result = await executePublicPageBridge<any>('transactionJourneySearch', payload);
        expect(hostLoader).not.toHaveBeenCalled();
        if (state === 'matched') {
          expect(result).toMatchObject({ ok: true, data: { current: { recordId: '701' }, relatedTransactions: [
            expect.objectContaining({ recordId: '801', recordType: 'returnauthorization', source: 'N/query' }),
          ] } });
          const { validatePageReadBridgeResult } = await import('../src/core/messaging/page-read-operations');
          expect(validatePageReadBridgeResult('transactionJourneySearch', result, payload)).toBe(true);
        } else {
          expect(result.ok).toBe(false);
          expect(runSuiteQL).not.toHaveBeenCalled();
          if (state.endsWith('pending')) expect(result.error).toBe('Native transaction identity is not ready.');
          if (state.startsWith('wrong type') || state.startsWith('wrong id') || state === 'different invoice') {
            expect(result.error).toBe('Transaction record identity changed.');
          }
          expect(loader.mock.calls.some(([names]) => names[0] === 'N/query' || names[0] === 'N/search')).toBe(false);
        }
      } finally { frame.remove(); await child.happyDOM.close(); }
    },
  );

  it('returns a bounded correlated transaction journey fallback when NetSuite read modules are unavailable', async () => {
    const url = 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606';
    (window as any).happyDOM?.setURL(url);
    (window as any).require = vi.fn((
      _names: string[],
      _success: (...modules: unknown[]) => void,
      failure: (error: Error) => void,
    ) => failure(new Error('permission denied')));

    await expect(executePublicPageBridge<any>('transactionJourneySearch', {
      recordId: '6606',
      recordType: 'salesorder',
      url,
    })).resolves.toEqual({
      ok: true,
      data: {
        current: expect.objectContaining({
          recordId: '6606',
          recordType: 'salesorder',
          relationship: 'current',
          url,
        }),
        relatedTransactions: [],
        warnings: [
          'N/search fallback unavailable: permission denied',
          'N/query relationship enrichment unavailable: permission denied',
        ],
      },
    });
  });

  it('exposes the real current record context with the explicitly loaded console modules', async () => {
    const currentRecord = { id: '123', type: 'salesorder' };
    const loadedRecord = { id: '123', type: 'salesorder', source: 'N/record.load' };
    const load = vi.fn(() => loadedRecord);
    (window as any).require = vi.fn((
      moduleIds: string[],
      success: (...modules: unknown[]) => void,
    ) => {
      expect(moduleIds).toEqual(['N', 'N/currentRecord', 'N/record']);
      success(
        { record: { load } },
        { get: () => currentRecord },
        { load },
      );
    });

    const result = await executePublicPageBridge<any>(
      'exposeConsoleModules',
      {},
    );

    expect(result).toEqual({ ok: true, data: true });
    expect(load).toHaveBeenCalledWith({
      id: '123',
      isDynamic: false,
      type: 'salesorder',
    });
    expect((window as any).recId).toBe('123');
    expect((window as any).recType).toBe('salesorder');
    expect((window as any).currentRec).toBe(loadedRecord);
  });

  it('rejects malformed one-shot source and payload envelopes before invoking a handler', async () => {
    await expect(executePublicPageBridge(
      'currentRecordSnapshot',
      {},
      { source: 'attacker-page-script' },
    )).rejects.toThrow('Invalid direct page read envelope.');

    await expect(executePublicPageBridge(
      'currentRecordSnapshot',
      { unexpected: true },
    )).rejects.toThrow('Invalid direct page read envelope.');
  });

  it('rejects one-shot reads targeting another host or an expired execution', async () => {
    await expect(executePublicPageBridge(
      'currentRecordSnapshot',
      {},
      { pageUrl: 'https://example.com/app/common/custom/custrecordentry.nl?id=7' },
    )).rejects.toThrow('Invalid direct page read envelope.');

    await expect(executePublicPageBridge(
      'currentRecordSnapshot',
      {},
      { expiresAt: Date.now() - 1 },
    )).rejects.toThrow('Invalid direct page read envelope.');
  });

  it('rejects unknown one-shot commands instead of dispatching arbitrary handlers', async () => {
    await expect(executePublicPageBridge(
      'unknownCommand',
      {},
    )).rejects.toThrow('Invalid direct page read envelope.');
  });

  it('returns bounded record script/workflow rows with explicit truncation metadata', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: true, status: 200, url, text: async () => '<!doctype html><html><body></body></html>' })));
    const workflowRows = Array.from({ length: 101 }, (_, index) => ({
      id: String(index + 1),
      getText: vi.fn(() => ''),
      getValue: vi.fn((column: { name: string }) => column.name === 'name' ? `Workflow ${index + 1}` : 'RELEASED'),
    }));
    const deploymentRows = Array.from({ length: 201 }, (_, index) => ({
      id: String(index + 501),
      getText: vi.fn((column: { name: string }) => column.name === 'scriptfile' ? `script_${index + 1}.js` : ''),
      getValue: vi.fn((column: { name: string }) => ({
        isdeployed: 'T',
        name: `Script ${index + 1}`,
        script: String(index + 1001),
        scriptfile: `script_${index + 1}.js`,
        scripttype: 'USER_EVENT',
        status: 'RELEASED',
      })[column.name] ?? ''),
    }));
    const getRange = vi.fn(({ end }: { end: number }) => end === 101 ? workflowRows : deploymentRows);
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange }) })),
    };
    (window as any).require = (
      names: string[],
      resolve: (...modules: unknown[]) => void,
    ) => {
      expect(names).toEqual(['N/currentRecord', 'N/search']);
      resolve({ get: () => ({ id: '7', type: 'salesorder' }) }, search);
    };

    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});

    expect(result.ok).toBe(true);
    expect(result.data.capture).toEqual({
      deploymentLimit: 200,
      deploymentsCaptured: 200,
      deploymentsTruncated: true,
      truncated: true,
      workflowLimit: 100,
      workflowsCaptured: 100,
      workflowsTruncated: true,
    });
    const { validatePageReadBridgeResult } = await import('../src/core/messaging/page-read-operations');
    expect(validatePageReadBridgeResult('recordScriptWorkflowSummary', result)).toBe(true);
    expect(result.data.groups.find((group: any) => group.id === 'userEventScripts')).toMatchObject({ truncated: true, rows: expect.any(Array) });
    expect(result.data.groups.find((group: any) => group.id === 'userEventScripts').rows).toHaveLength(100);
    expect(result.data.workflows).toHaveLength(100);
    expect(result.data.scriptDeployments).toHaveLength(200);
    expect(result.data.workflows[0].url).toBe(
      'https://12345.app.netsuite.com/app/common/workflow/setup/nextgen/workflowdesktop.nl?id=1&e=T',
    );
    expect(result.data.scriptDeployments[0].url).toBe(
      'https://12345.app.netsuite.com/app/common/scripting/script.nl?id=1001',
    );
    expect(getRange).toHaveBeenCalledWith({ start: 0, end: 101 });
    expect(getRange).toHaveBeenCalledWith({ start: 0, end: 201 });
  });

  it('parses native script metadata, localized rows, and deferred custom forms without dropdown noise', async () => {
    const nativeHtml = `<!doctype html><html><body>
      <table id="server_splits"><tbody>
        <tr><td>#</td><td>&nbsp;</td><td>Script</td><td>Owner</td><td>API Version</td><td>From Bundle</td><td>Bundle Name</td><td>Company Name of Bundle</td><td>Status</td><td>Deployed</td><td>Before Load Function</td><td>Before Submit Function</td><td>After Submit Function</td><td>Options</td></tr>
        <tr><td>1</td><td></td><td><a href="/app/common/scripting/script.nl?id=1001">Sales Order UE</a></td><td>Ada</td><td>2.0</td><td>42</td><td>Core Bundle</td><td>Example Co</td><td><input type="text" title="Released"><script>(function () { initializeDropdowns(); }())</script></td><td><input type="checkbox" checked></td><td>beforeLoad</td><td>beforeSubmit</td><td>afterSubmit</td><td>Background Processing for Invoice: Yes<br>Background Processing for Sales Order: No<input type="hidden" value="noise"></td></tr>
      </tbody></table>
      <table id="client_splits"><tbody><tr><td>#</td><td>&nbsp;</td><td>Script</td><td>Owner</td><td>API Version</td><td>From Bundle</td><td>Bundle Name</td><td>Company Name of Bundle</td><td>Status</td><td>Deployed</td><td>Page Init Function</td><td>Save Record Function</td><td>Field Changed Function</td><td>Validate Line Function</td></tr></tbody></table>
      <table id="forms_splits"><tbody>
        <tr><td>#</td><td>Form&nbsp;</td><td>From Bundle&nbsp;</td><td>Bundle Name&nbsp;</td><td>Company Name of Bundle&nbsp;</td><td>Script&nbsp;</td><td>Page Init Function&nbsp;</td><td>Save Record Function&nbsp;</td><td>Field Changed Function&nbsp;</td><td>Validate Line Function&nbsp;</td></tr>
        <tr><td>1</td><td><a href="/app/common/custom/custentryform.nl?id=240">Example Services - Sales Order</a></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
        <tr><td>2</td><td><a href="/app/common/custom/custentryform.nl?id=163">Example Operations - Sales Order</a></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      </tbody></table>
      <table id="workflows_splits"><tbody><tr><td>#</td><td>Workflow</td></tr><tr><td>1</td><td>No records to show.</td></tr></tbody></table>
      <table id="serverlocalized_splits"><tbody>
        <tr><td>#</td><td>&nbsp;</td><td>Script</td><td>Owner</td><td>API Version</td><td>From Bundle</td><td>Bundle Name</td><td>Company Name of Bundle</td><td>Status</td><td>Deployed</td><td>Countries</td><td>Before Load Function</td><td>Before Submit Function</td><td>After Submit Function</td><td>Options</td></tr>
        <tr><td>1</td><td></td><td><a href="/app/common/scripting/script.nl?id=2171">FL UE Transaction</a></td><td>Kathryn Glass</td><td>2.1</td><td>143437</td><td>France Localization</td><td>NetSuite Platform Solutions Group - France Localization SuiteApp</td><td><input type="text" value="Released"><script>(function () { initializeDropdowns(); }())</script></td><td><input type="checkbox" checked></td><td>FR</td><td></td><td>beforeSubmit</td><td>afterSubmit</td><td>&nbsp;</td></tr>
      </tbody></table>
      <table id="clientlocalized_splits"><tbody><tr><td>#</td><td>&nbsp;</td><td>Script</td></tr><tr><td>1</td><td></td><td>No records to show.</td></tr></tbody></table>
    </body></html>`;
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => nativeHtml })));
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange: () => [] }) })),
    };
    (window as any).require = (_names: string[], resolve: (...modules: unknown[]) => void) => {
      resolve({ get: () => ({ id: '7', type: 'salesorder' }) }, search);
    };

    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});
    const groups = Object.fromEntries(result.data.groups.map((group: any) => [group.id, group]));

    expect(result.ok).toBe(true);
    expect(groups.userEventScripts.rows[0]).toMatchObject({
      deployed: true,
      name: 'Sales Order UE',
      details: { 'API Version': '2.0', Deployed: 'Deployed', Owner: 'Ada', Status: 'Released' },
    });
    expect(groups.userEventScripts.rows[0].details.Status).not.toContain('initializeDropdowns');
    expect(groups.userEventScripts.rows[0].details.Options).toBe(
      'Background Processing for Invoice: Yes\nBackground Processing for Sales Order: No',
    );
    expect(groups.customForms.rows.map((row: any) => row.name)).toEqual([
      'Example Services - Sales Order',
      'Example Operations - Sales Order',
    ]);
    expect(groups.serverScriptsLocalized.rows[0]).toMatchObject({
      deployed: true,
      localizationContexts: ['FR'],
      name: 'FL UE Transaction',
      functions: ['Before Submit Function: beforeSubmit', 'After Submit Function: afterSubmit'],
      details: { 'API Version': '2.1', 'Bundle Name': 'France Localization', Countries: 'FR' },
    });
    expect(groups.clientScriptsLocalized.rows).toEqual([]);
  });

  it('correlates native scripts with independent preview, download, edit, and bundle-lock signals', async () => {
    const nativeHtml = `<!doctype html><html><body>
      <table id="server_splits"><tbody>
        <tr><td>#</td><td></td><td>Script</td><td>Status</td><td>Deployed</td><td>Before Load Function</td><td>Before Submit Function</td><td>After Submit Function</td><td>Options</td></tr>
        <tr><td>1</td><td></td><td><a href="/app/common/scripting/script.nl?id=1001">EMEA UE Transactions</a></td><td><input type="text" value="Released"></td><td><input type="checkbox" checked></td><td>beforeLoad</td><td></td><td></td><td></td></tr>
        <tr><td>2</td><td></td><td><a href="/app/common/scripting/script.nl?id=1002">SuiteSuccess Project Class</a></td><td><input type="text" value="Released"></td><td><input type="checkbox" checked></td><td>beforeLoad</td><td>beforeSubmit</td><td></td><td></td></tr>
        <tr><td>3</td><td></td><td><a href="/app/common/scripting/script.nl?id=1003">Tax Transaction Fields UE</a></td><td><input type="text" value="Released"></td><td><input type="checkbox" checked></td><td>beforeLoad</td><td>beforeSubmit</td><td>afterSubmit</td><td></td></tr>
      </tbody></table>
      <table id="client_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
      <table id="forms_splits"><tbody><tr><td>#</td><td>Form</td></tr></tbody></table>
      <table id="workflows_splits"><tbody><tr><td>#</td><td>Workflow</td></tr></tbody></table>
      <table id="serverlocalized_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
      <table id="clientlocalized_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
    </body></html>`;
    const fileHtmlById: Record<string, string> = {
      '9001': `<!doctype html><html><body>
        <a href="/app/common/media/mediaitemfolders.nl?folder=422">SuiteBundles : Bundle 303903 : src</a>
        <a href="/core/media/media.nl?id=9001&amp;c=TEST123&amp;h=abcdefghijklmnop9001&amp;_xt=.js&amp;whence=">raw content</a>
        <span data-field-sub-type="media"><span>emea_ue_transactions.js</span></span>
      </body></html>`,
      '9002': String.raw`<!doctype html><html><body><input name="islocked" value="F">
        <a href="/app/common/media/mediaitemfolders.nl?folder=11">SuiteScripts</a>
        <a href="/core/media/media.nl?id=9002&amp;c=TEST123&amp;h=abcdefghijklmnop9002&amp;mv=version2&amp;_xt=.js&amp;fcts=20260821202149&amp;whence=">raw content</a>
        <span data-field-sub-type="media">
          <a href="#" onclick="previewMedia(9002,false,true); return false">preview suitesuccess.js</a>
          <a href="javascript:NS.UI.Util.downloadFile('/core/media/media.nl?id=9002\x26c=TEST123\x26h=abcdefghijklmnop9002\x26_xd=T\x26_xt=.js\x26fcts=20260821202149')">download</a>
          <a href="#" onclick="nlOpenWindow('/app/common/record/edittextmediaitem.nl?id=9002', 'edit')">Edit</a>
        </span>
      </body></html>`,
      '9003': String.raw`<!doctype html><html><body>
        <a href="/app/common/media/mediaitemfolders.nl?folder=423">SuiteBundles : Bundle 43003 : src</a>
        <a href="/core/media/media.nl?id=9003&amp;c=TEST123&amp;h=abcdefghijklmnop9003&amp;_xt=.js">raw content</a>
        <span data-field-sub-type="media">
          <a href="#" onclick="previewMedia(9003,false,true); return false">preview intrastat.js</a>
          <a href="javascript:NS.UI.Util.downloadFile('/core/media/media.nl?id=9003\x26c=TEST123\x26h=abcdefghijklmnop9003\x26_xd=T\x26_xt=.js')">download</a>
        </span>
      </body></html>`,
    };
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      url,
      text: async () => {
        const id = new URL(url).searchParams.get('id') ?? '';
        if (url.includes('/app/common/media/mediaitem.nl')) return fileHtmlById[id];
        if (url.includes('/app/common/scripting/script.nl')) return `<!doctype html><html><body><input name="bundlelocked" value="${id === '1002' ? 'F' : 'T'}"></body></html>`;
        return nativeHtml;
      },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const deployments = [
      ['501', 'EMEA UE Transactions', 'emea_ue_transactions.js', '1001', '9001'],
      ['502', 'SuiteSuccess Project Class', 'suitesuccess.js', '1002', '9002'],
      ['503', 'Tax Transaction Fields UE', 'intrastat.js', '1003', '9003'],
    ].map(([id, name, fileName, scriptId, fileId]) => ({
      id,
      getText: vi.fn((column: { name: string }) => column.name === 'scriptfile' ? fileName : ''),
      getValue: vi.fn((column: { name: string }) => ({
        isdeployed: 'T', name, script: scriptId, scriptfile: fileId, scripttype: 'USER_EVENT', status: 'RELEASED',
      })[column.name as 'script'] ?? ''),
    }));
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn((options: { type: string }) => ({ run: () => ({ getRange: () => options.type === 'scriptdeployment' ? deployments : [] }) })),
    };
    (window as any).require = (names: string[], resolve: (...modules: unknown[]) => void) => {
      if (names[0] === 'N/query') {
        resolve({ runSuiteQL: () => ({ asMappedResults: () => [] }) });
        return;
      }
      resolve({ get: () => ({ id: '7', type: 'salesorder' }) }, search);
    };

    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});
    const userEvents = result.data.groups.find((group: any) => group.id === 'userEventScripts');

    expect(result.ok).toBe(true);
    expect(userEvents.rows.map((row: any) => ({ locked: row.locked, file: row.scriptFile }))).toEqual([
      { locked: true, file: {
        id: '9001', name: 'emea_ue_transactions.js', url: 'https://12345.app.netsuite.com/app/common/media/mediaitem.nl?id=9001',
        viewable: false, downloadable: false, editable: false, locked: true,
      } },
      { locked: false, file: {
        id: '9002', name: 'suitesuccess.js', url: 'https://12345.app.netsuite.com/app/common/media/mediaitem.nl?id=9002',
        contentUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9002&c=TEST123&h=abcdefghijklmnop9002&mv=version2&_xt=.js&fcts=20260821202149',
        downloadUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9002&c=TEST123&h=abcdefghijklmnop9002&_xt=.js&fcts=20260821202149&_xd=T',
        editUrl: 'https://12345.app.netsuite.com/app/common/record/edittextmediaitem.nl?id=9002&e=T&l=T&target=filesize&syntaxHighlighting=T',
        viewable: true, downloadable: true, editable: true, locked: false,
      } },
      { locked: true, file: {
        id: '9003', name: 'intrastat.js', url: 'https://12345.app.netsuite.com/app/common/media/mediaitem.nl?id=9003',
        contentUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9003&c=TEST123&h=abcdefghijklmnop9003&_xt=.js',
        downloadUrl: 'https://12345.app.netsuite.com/core/media/media.nl?id=9003&c=TEST123&h=abcdefghijklmnop9003&_xt=.js&_xd=T',
        viewable: true, downloadable: true, editable: false, locked: true,
      } },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://12345.app.netsuite.com/app/common/media/mediaitem.nl?id=9001',
      expect.objectContaining({ credentials: 'same-origin', method: 'GET' }),
    );
  });

  it('bounds unresponsive Script and File record enrichment requests', async () => {
    const fetchMock = vi.fn((url: string) => {
      if (url.includes('/app/common/scripting/scriptedrecord.nl')) {
        return Promise.resolve({ ok: true, status: 200, url, text: async () => '<!doctype html><html><body></body></html>' });
      }
      return new Promise(() => undefined);
    });
    vi.stubGlobal('fetch', fetchMock);
    const deployment = {
      id: '501',
      getText: vi.fn((column: { name: string }) => column.name === 'scriptfile' ? 'sales_order_ue.js' : ''),
      getValue: vi.fn((column: { name: string }) => ({
        isdeployed: 'T', name: 'Sales Order UE', script: '1001', scriptfile: '9001', scripttype: 'USER_EVENT', status: 'RELEASED',
      })[column.name as 'script'] ?? ''),
    };
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn((options: { type: string }) => ({ run: () => ({ getRange: () => options.type === 'scriptdeployment' ? [deployment] : [] }) })),
    };
    (window as any).require = (names: string[], resolve: (...modules: unknown[]) => void) => {
      if (names[0] === 'N/query') {
        resolve({ runSuiteQL: () => ({ asMappedResults: () => [] }) });
        return;
      }
      resolve({ get: () => ({ id: '7', type: 'salesorder' }) }, search);
    };

    const startedAt = Date.now();
    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});
    const userEvents = result.data.groups.find((group: any) => group.id === 'userEventScripts');

    expect(result.ok).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(7_000);
    expect(userEvents.rows[0].scriptFile).toMatchObject({
      id: '9001',
      viewable: false,
      editable: false,
      warning: expect.stringContaining('timed out'),
    });
  }, 10_000);

  it('activates the deferred native Custom Forms subtab once and captures its completed rows', async () => {
    const initialHtml = `<!doctype html><html><body>
      <a id="formstxt">Custom Forms</a>
      <table id="server_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
      <table id="client_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
      <table id="forms_splits"><tbody><tr><td>Loading</td></tr></tbody></table>
      <table id="workflows_splits"><tbody><tr><td>#</td><td>Workflow</td></tr></tbody></table>
      <table id="serverlocalized_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
      <table id="clientlocalized_splits"><tbody><tr><td>#</td><td></td><td>Script</td></tr></tbody></table>
    </body></html>`;
    const deferredDocument = new DOMParser().parseFromString(initialHtml, 'text/html');
    const showMainMachine = vi.fn((_machine?: string) => {
      deferredDocument.getElementById('forms_splits')!.innerHTML = `<tbody>
        <tr><td>#</td><td>Form&nbsp;</td><td>From Bundle&nbsp;</td><td>Bundle Name&nbsp;</td><td>Company Name of Bundle&nbsp;</td><td>Script&nbsp;</td><td>Page Init Function&nbsp;</td><td>Save Record Function&nbsp;</td><td>Field Changed Function&nbsp;</td><td>Validate Line Function&nbsp;</td></tr>
        <tr><td>1</td><td><a href="/app/common/custom/custentryform.nl?id=240">Example Services - Sales Order</a></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
        <tr><td>2</td><td><a href="/app/common/custom/custentryform.nl?id=163">Example Operations - Sales Order</a></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>
      </tbody>`;
    });
    let nativeFormReady = false;
    const isInited = vi.fn(() => nativeFormReady);
    const formsTabClick = vi.fn(() => showMainMachine('forms'));
    Object.defineProperty(deferredDocument.getElementById('formstxt'), 'click', { configurable: true, value: formsTabClick });
    const deferredWindow = {
      NS: { form: { isInited } },
      ShowmainMachine: showMainMachine,
      shownmachine: '',
    };
    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string, options?: ElementCreationOptions) => {
      if (tagName.toLowerCase() !== 'iframe') return originalCreateElement(tagName, options);
      const frame = originalCreateElement('div') as unknown as HTMLIFrameElement;
      Object.defineProperty(frame, 'contentDocument', { configurable: true, value: deferredDocument });
      Object.defineProperty(frame, 'contentWindow', { configurable: true, value: deferredWindow });
      return frame;
    }) as typeof document.createElement);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => initialHtml })));
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange: () => [] }) })),
    };
    (window as any).require = (_names: string[], resolve: (...modules: unknown[]) => void) => {
      resolve({ get: () => ({ id: '7', type: 'salesorder' }) }, search);
    };

    const resultPromise = executePublicPageBridge<any>('recordScriptWorkflowSummary', {});
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    expect(showMainMachine).not.toHaveBeenCalled();
    nativeFormReady = true;
    const result = await resultPromise;
    const customForms = result.data.groups.find((group: any) => group.id === 'customForms');

    expect(result.ok).toBe(true);
    expect(showMainMachine).toHaveBeenCalledTimes(1);
    expect(showMainMachine).toHaveBeenCalledWith('forms');
    expect(formsTabClick).toHaveBeenCalledTimes(1);
    expect(isInited).toHaveBeenCalled();
    expect(deferredWindow.shownmachine).toBe('forms');
    expect(customForms.rows.map((row: any) => row.name)).toEqual([
      'Example Services - Sales Order',
      'Example Operations - Sales Order',
    ]);
    expect(customForms.rows.some((row: any) => /^loading/i.test(row.name))).toBe(false);
  });

  it('runs the record script/workflow read for a correlated NetSuite Next record', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/next/sales-order/123');
    const classicIframe = document.createElement('div');
    classicIframe.id = 'classicIframe';
    Object.defineProperty(classicIframe, 'tagName', {
      configurable: true,
      value: 'IFRAME',
    });
    Object.defineProperty(classicIframe, 'src', {
      configurable: true,
      value: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&noNextRedirect=T&classicIframe=T',
    });
    document.body.append(classicIframe);
    const hiddenMessages = document.createElement('script');
    hiddenMessages.type = 'application/json';
    hiddenMessages.textContent = JSON.stringify({ failed: 'An unexpected error occurred' });
    document.body.append(hiddenMessages);
    Object.defineProperty(document.body, 'innerText', {
      configurable: true,
      value: 'Sales Order',
    });
    const xml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => xml })));
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange: () => [] }) })),
    };
    (window as any).require = (names: string[], resolve: (...modules: unknown[]) => void) => {
      expect(names).toEqual(['N/search']);
      resolve(search);
    };

    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});

    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.data).toMatchObject({
      recordId: '123',
      recordType: 'salesorder',
      scriptDeployments: [],
      workflows: [],
    });
  });

  it('supports edit pages and fails closed when the record target changes', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7&e=T');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<html><body></body></html>' })));
    const emptySearch = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange: () => [] }) })),
    };
    (window as any).require = (_names: string[], resolve: (...modules: unknown[]) => void) => {
      resolve({ get: () => ({ id: '7', type: 'customrecord_example' }) }, emptySearch);
    };

    const editResult = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});

    expect(editResult.ok).toBe(true);
    expect(editResult.data.record).toEqual({ id: '7', mode: 'edit', type: 'customrecord_example' });

    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=7');
    const search = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({
        run: () => ({
          getRange: () => {
            (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=8');
            return [];
          },
        }),
      })),
    };
    (window as any).require = (_names: string[], resolve: (...modules: unknown[]) => void) => {
      resolve({ get: () => ({ id: '7', type: 'customrecord_example' }) }, search);
    };

    const changedResult = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});

    expect(changedResult.ok).toBe(false);
    expect(changedResult.error).toContain('target changed');
  });

  it('returns an optional record identity envelope for unsaved create pages', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => '<html><body></body></html>' })));
    const emptySearch = {
      createColumn: vi.fn((options: Record<string, string>) => options),
      create: vi.fn(() => ({ run: () => ({ getRange: () => [] }) })),
    };
    (window as any).require = (_names: string[], resolve: (...modules: unknown[]) => void) => {
      resolve({ get: () => ({ id: '', type: 'salesorder' }) }, emptySearch);
    };

    const result = await executePublicPageBridge<any>('recordScriptWorkflowSummary', {});

    expect(result.ok).toBe(true);
    expect(result.data.record).toEqual({ mode: 'create', type: 'salesorder' });
    expect(result.data.recordId).toBeUndefined();
    expect(result.data.recordType).toBe('salesorder');
  });

  it('revalidates SuiteQL in the one-shot bridge and ignores semicolons inside literals', async () => {
    const queryModule = {
      runSuiteQL: vi.fn(() => ({
        asMappedResults: () => [{ name: 'O;Brien' }],
      })),
    };
    (window as any).require = (names: string[], resolve: (...modules: unknown[]) => void) => {
      expect(names).toEqual(['N/query']);
      resolve(queryModule);
    };

    const safe = await executePublicPageBridge<any>('suiteql', {
      pageSize: 5,
      query: "SELECT name FROM customer WHERE name = 'O;Brien'",
    });
    expect(safe.ok).toBe(true);
    expect(safe.data).toEqual({ columns: ['name'], rows: [{ name: 'O;Brien' }] });
    expect(queryModule.runSuiteQL).toHaveBeenCalledWith({
      pageSize: 5,
      query: "SELECT name FROM customer WHERE name = 'O;Brien'",
    });

    const blocked = await executePublicPageBridge<any>('suiteql', {
      query: 'SELECT id FROM customer; DELETE FROM customer',
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.error).toContain('SELECT/WITH');
    expect(queryModule.runSuiteQL).toHaveBeenCalledTimes(1);
  });

  it('resolves Suitelet script and deployment ids through bounded N/search lookups', async () => {
    const createFilter = vi.fn((options: Record<string, unknown>) => options);
    const create = vi.fn((options: { filters: unknown[]; type: string }) => ({
      run: () => ({
        getRange: ({ start, end }: { start: number; end: number }) => {
          expect({ start, end }).toEqual({ start: 0, end: 1 });
          return options.type === 'script'
            ? [{ id: '321' }]
            : [{ id: '654' }];
        },
      }),
    }));
    (window as any).require = (
      names: string[],
      resolve: (...modules: unknown[]) => void,
    ) => {
      expect(names).toEqual(['N/search']);
      resolve({
        create,
        createFilter,
        Operator: { ANYOF: 'anyof', IS: 'is' },
      });
    };

    const result = await executePublicPageBridge<any>('resolveSuiteletContext', {
      deployId: 'customdeploy_example',
      scriptId: 'customscript_example',
    });

    expect(result).toEqual({
      ok: true,
      data: {
        deploymentInternalId: '654',
        scriptInternalId: '321',
      },
    });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(2, {
      columns: [],
      filters: [
        {
          name: 'scriptid',
          operator: 'is',
          values: 'customdeploy_example',
        },
        {
          join: 'script',
          name: 'scriptid',
          operator: 'is',
          values: 'customscript_example',
        },
      ],
      type: 'scriptdeployment',
    });
  });

  it('joins numeric Suitelet script ids through script.internalid for deployment resolution', async () => {
    const createFilter = vi.fn((options: Record<string, unknown>) => options);
    const create = vi.fn((options: { type: string }) => ({
      run: () => ({
        getRange: () => (
          options.type === 'script'
            ? [{ id: '321' }]
            : [{ id: '654' }]
        ),
      }),
    }));
    (window as any).require = (
      names: string[],
      resolve: (...modules: unknown[]) => void,
    ) => {
      expect(names).toEqual(['N/search']);
      resolve({
        create,
        createFilter,
        Operator: { ANYOF: 'anyof', IS: 'is' },
      });
    };

    const result = await executePublicPageBridge<any>('resolveSuiteletContext', {
      deployId: 'customdeploy_example',
      scriptId: '321',
    });

    expect(result).toEqual({
      ok: true,
      data: {
        deploymentInternalId: '654',
        scriptInternalId: '321',
      },
    });
    expect(create).toHaveBeenNthCalledWith(2, {
      columns: [],
      filters: [
        {
          name: 'scriptid',
          operator: 'is',
          values: 'customdeploy_example',
        },
        {
          join: 'script',
          name: 'internalid',
          operator: 'anyof',
          values: '321',
        },
      ],
      type: 'scriptdeployment',
    });
  });

  it.each([
    { scriptId: 'customscript_<img>' },
    { scriptId: 'x'.repeat(129) },
    { deployId: 'customdeploy/example', scriptId: 'customscript_example' },
  ])('rejects unsafe Suitelet identifiers in the direct bridge payload', async (payload) => {
    await expect(
      executePublicPageBridge<any>('resolveSuiteletContext', payload),
    ).rejects.toThrow('Invalid direct page read envelope.');
  });

  it('still resolves a Suitelet deployment when the generic script search is unavailable', async () => {
    const createFilter = vi.fn((options: Record<string, unknown>) => options);
    const create = vi.fn((options: { type: string }) => {
      if (options.type === 'script') {
        throw new Error('Generic script search type unavailable');
      }
      return {
        run: () => ({
          getRange: () => [{ id: '654' }],
        }),
      };
    });
    (window as any).require = (
      names: string[],
      resolve: (...modules: unknown[]) => void,
    ) => {
      expect(names).toEqual(['N/search']);
      resolve({
        create,
        createFilter,
        Operator: { ANYOF: 'anyof', IS: 'is' },
      });
    };

    const result = await executePublicPageBridge<any>('resolveSuiteletContext', {
      deployId: 'customdeploy_example',
      scriptId: 'customscript_example',
    });

    expect(result).toEqual({
      ok: true,
      data: { deploymentInternalId: '654' },
    });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('passes bounded sublist read limits to currentRecord snapshot requests', async () => {
    const data = {
      fields: [{ id: 'tranid', text: 'SO1', value: 'SO1' }],
      sublists: [
        {
          id: 'item',
          lineCount: 1,
          lineLimit: 100,
          fieldLimit: 40,
          fields: ['item', 'quantity'],
          rows: [
            {
              line: 0,
              values: {
                item: { text: 'Service', value: '12' },
                quantity: { text: '', value: '1' },
              },
            },
          ],
          truncated: false,
          warnings: [],
        },
      ],
    };
    browserMock.runtime.sendMessage.mockImplementation(async (request: any) => ({
      command: request.command,
      correlationId: request.correlationId,
      result: { ok: true, data },
      source: 'nsp:page-read-operation-response',
    }));

    const { readCurrentRecordSnapshot } = await import('../src/core/page-bridge/page-bridge');
    await expect(readCurrentRecordSnapshot(
      {
        fieldIds: ['tranid'],
        fieldLimit: 25,
        sublistFieldLimit: 40,
        sublistLineLimit: 100,
      },
      1000,
    )).resolves.toEqual({
      data,
      ok: true,
    });

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      command: 'currentRecordSnapshot',
      payload: {
        fieldIds: ['tranid'],
        fieldLimit: 25,
        sublistFieldLimit: 40,
        sublistLineLimit: 100,
      },
    }));
  });

  it('passes bounded record object snapshot limits to XML-first bridge requests', async () => {
    const data = {
      fields: [],
      metadata: { source: 'xml', suiteScript1Enriched: false, usedEditMode: false },
      sublists: [],
      warnings: [],
    };
    browserMock.runtime.sendMessage.mockImplementation(async (request: any) => ({
      command: request.command,
      correlationId: request.correlationId,
      result: { ok: true, data },
      source: 'nsp:page-read-operation-response',
    }));

    const { readRecordObjectSnapshot } = await import('../src/core/page-bridge/page-bridge');
    await expect(readRecordObjectSnapshot(
      {
        fieldLimit: 25,
        sublistFieldLimit: 40,
        sublistLineLimit: 100,
      },
      1000,
    )).resolves.toMatchObject({
      data: { metadata: { source: 'xml' } },
      ok: true,
    });

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({
      command: 'recordObjectSnapshot',
      payload: {
        fieldLimit: 25,
        sublistFieldLimit: 40,
        sublistLineLimit: 100,
      },
    }));
  });

  it('parses record XML machines and enriches missing columns read-only with SuiteScript 1.0', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123&_csrf=secret&h=secret');
    const xml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => xml }));
    vi.stubGlobal('fetch', fetchMock);
    const { submitField, submitRecord } = installLegacyReadApis({ failExpenseColumns: true });

    const result = await executePublicPageBridge<any>('recordObjectSnapshot', {
      fieldLimit: 10,
      sublistFieldLimit: 5,
      sublistLineLimit: 100,
    });

    expect(result.ok).toBe(true);
    expect(result.data.type).toBe('salesorder');
    expect(result.data.fields.map((field: { id: string }) => field.id)).toContain('custbody_extra');
    expect(result.data.fields.map((field: { id: string }) => field.id)).not.toContain('wfPI');

    const item = result.data.sublists.find((sublist: { id: string }) => sublist.id === 'item');
    expect(item.fields).toEqual(['item', 'quantity', 'description', 'inventorydetail', 'rate']);
    expect(item.rows[0].values.description.value).toBe('');
    expect(item.rows[0].values.rate.value).toBe('15.00');
    expect(item.source).toBe('xml+suiteScript1');

    const expense = result.data.sublists.find((sublist: { id: string }) => sublist.id === 'expense');
    expect(expense.warnings.join('\n')).toContain('expense unavailable');
    expect(result.data.metadata.suiteScript1Enriched).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123&xml=T',
      expect.objectContaining({ credentials: 'same-origin', method: 'GET', redirect: 'error', signal: expect.any(AbortSignal) }),
    );
    expect(submitField).not.toHaveBeenCalled();
    expect(submitRecord).not.toHaveBeenCalled();
  });

  it('resolves a NetSuite Next record route through its correlated Classic iframe', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/next/sales-order/123');
    const classicIframe = document.createElement('div');
    classicIframe.id = 'classicIframe';
    Object.defineProperty(classicIframe, 'tagName', {
      configurable: true,
      value: 'IFRAME',
    });
    Object.defineProperty(classicIframe, 'src', {
      configurable: true,
      value: 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&noNextRedirect=T&classicIframe=T&traceId=trace',
    });
    document.body.append(classicIframe);
    const xml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, text: async () => xml }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await executePublicPageBridge<any>('recordObjectSnapshot', {
      fieldLimit: 10,
      sublistFieldLimit: 5,
      sublistLineLimit: 100,
    });

    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.data.type).toBe('salesorder');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123&xml=T',
      expect.objectContaining({ credentials: 'same-origin', method: 'GET', redirect: 'error', signal: expect.any(AbortSignal) }),
    );
  });

  it('suppresses known NetSuite SuiteScript 1.0 strict-mode console noise during read enrichment', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123');
    const xml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => xml })));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installLegacyReadApis({ emitStrictModeConsoleNoise: true });

    const result = await executePublicPageBridge<any>('recordObjectSnapshot', {
      fieldLimit: 10,
      sublistFieldLimit: 5,
      sublistLineLimit: 100,
    });

    expect(result.ok).toBe(true);
    expect(result.data.metadata.suiteScript1Enriched).toBe(true);
    expect(result.data.warnings.join('\n')).toContain('suppressed known NetSuite strict-mode usage console noise');
    expect(consoleError).not.toHaveBeenCalled();
  });

  it('retries with edit XML and marks bounded sublist previews as truncated', async () => {
    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123');
    const noRecordXml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-no-record.xml'), 'utf8');
    const recordXml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => noRecordXml })
      .mockResolvedValueOnce({ ok: true, status: 200, text: async () => recordXml }));

    const result = await executePublicPageBridge<any>('recordObjectSnapshot', {
      fieldLimit: 2,
      sublistFieldLimit: 2,
      sublistLineLimit: 1,
    });

    expect(result.ok).toBe(true);
    expect(result.data.metadata.usedEditMode).toBe(true);
    expect(result.data.warnings.join('\n')).toContain('Retried record XML with e=T&xml=T');
    expect(result.data.warnings.join('\n')).toContain('legacy record APIs are not available');

    const item = result.data.sublists.find((sublist: { id: string }) => sublist.id === 'item');
    expect(item.fields).toEqual(['item', 'quantity']);
    expect(item.lineCount).toBe(2);
    expect(item.rows).toHaveLength(1);
    expect(item.truncated).toBe(true);
  });

  it('fails closed on unsupported record pages, mismatched identities, redirects, content types, and response size', async () => {
    const xml = readFileSync(join('tests', 'fixtures', 'netsuite-record-object-sales-order.xml'), 'utf8');
    const payload = { fieldLimit: 10, sublistFieldLimit: 5, sublistLineLimit: 10 };

    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/search/search.nl?id=123');
    const unsupportedFetch = vi.fn();
    vi.stubGlobal('fetch', unsupportedFetch);
    await expect(executePublicPageBridge<any>('recordObjectSnapshot', payload)).resolves.toMatchObject({ ok: false });
    expect(unsupportedFetch).not.toHaveBeenCalled();

    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=124');
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => xml })));
    const mismatched = await executePublicPageBridge<any>('recordObjectSnapshot', payload);
    expect(mismatched).toMatchObject({ ok: false });
    expect(mismatched.error).toContain('did not match the current record target');

    (window as any).happyDOM?.setURL('https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      headers: { get: (name: string) => name === 'content-type' ? 'text/html' : null },
      ok: true,
      status: 200,
      text: async () => xml,
    })));
    const wrongType = await executePublicPageBridge<any>('recordObjectSnapshot', payload);
    expect(wrongType).toMatchObject({ ok: false });
    expect(wrongType.error).toContain('unsupported content type');

    vi.stubGlobal('fetch', vi.fn(async () => ({
      headers: { get: (name: string) => name === 'content-length' ? '5000001' : 'application/xml' },
      ok: true,
      status: 200,
      text: vi.fn(async () => xml),
    })));
    const oversized = await executePublicPageBridge<any>('recordObjectSnapshot', payload);
    expect(oversized).toMatchObject({ ok: false });
    expect(oversized.error).toContain('5000000-byte limit');

    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      url: 'https://12345.app.netsuite.com/app/common/custom/custrecordentry.nl?id=999&xml=T',
      text: async () => xml,
    })));
    const redirected = await executePublicPageBridge<any>('recordObjectSnapshot', payload);
    expect(redirected).toMatchObject({ ok: false });
    expect(redirected.error).toContain('crossed the requested record boundary');
  });
});
