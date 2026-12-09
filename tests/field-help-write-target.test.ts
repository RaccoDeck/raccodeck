// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex16 } from '../src/core/security/hash';
import { loadPageWriteReceivers, pageWriteReceiverModes, representPageWriteInjection, type PageWriteReceiverMode } from './helpers/page-write-receiver-modes';
import { buildPageWriteMainWorldSource } from '../src/core/page-bridge/page-write-main-world';

const PAGE_URL = 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42';
const globals = ['require', '__nspRequire', 'nlapiGetFieldValue', 'nlapiGetFieldText', 'nlapiSetFieldValue'] as const;

let receiverMode: PageWriteReceiverMode = 'original';
const receivers = await loadPageWriteReceivers();
async function executeFieldHelpWrite(beforeValue = 'before', requestedValue = 'after') {
  const source = receivers[receiverMode];
  const envelope = {
    correlationId: 'nsp_write_field_help_target_fixture',
    expiresAt: Date.now() + 5_000,
    operation: {
      kind: 'fieldHelpSetValue', fieldId: 'memo', beforeValue,
      value: requestedValue, text: '', valueHash: sha256Hex16(`memo\n${requestedValue}\n`), url: PAGE_URL,
    },
    pageUrl: PAGE_URL,
    source: 'netsuite-powertoys-background',
  };
  // Execute the shipped one-shot receiver against local DOM/API fixtures.
  // This is not a mocked transport or authenticated NetSuite write evidence.
  return window.eval(`(function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source}\n}())`);
}

describe.each(pageWriteReceiverModes)('Field Help one-shot write document targeting (%s)', mode => {
  beforeEach(() => {
    receiverMode = mode;
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE_URL);
    document.body.innerHTML = '';
    for (const name of globals) Reflect.deleteProperty(window, name);
  });
  afterEach(() => {
    for (const name of globals) Reflect.deleteProperty(window, name);
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('rejects a VIEW span without loading another form or calling a recovered setter', async () => {
    document.body.innerHTML = '<span id="memo">before</span>';
    const foreignSetter = vi.fn();
    const recoveredLoader = vi.fn((_names: string[], resolve: (module: unknown) => void) => {
      resolve({ get: () => ({ setValue: foreignSetter, getValue: () => 'before' }) });
    });
    Object.assign(window, { __nspRequire: recoveredLoader });
    const append = vi.spyOn(document.body, 'appendChild');
    await expect(executeFieldHelpWrite()).resolves.toMatchObject({
      ok: false, error: 'No live field setter is available for this page.',
    });
    expect(recoveredLoader).not.toHaveBeenCalled(); expect(foreignSetter).not.toHaveBeenCalled();
    expect(append).not.toHaveBeenCalled(); expect(document.querySelector('iframe')).toBeNull();
    expect(document.getElementById('memo')?.textContent).toBe('before');
  });

  it('uses the visible native control instead of a recovered currentRecord from another document', async () => {
    document.body.innerHTML = '<input id="memo" value="before">';
    const input = document.querySelector<HTMLInputElement>('#memo')!;
    const foreignSetter = vi.fn();
    const recoveredLoader = vi.fn((_names: string[], resolve: (module: unknown) => void) => {
      resolve({ get: () => ({ setValue: foreignSetter, getValue: () => 'before' }) });
    });
    Object.assign(window, { __nspRequire: recoveredLoader });
    const changed = vi.fn(); input.addEventListener('change', changed);
    await expect(executeFieldHelpWrite()).resolves.toMatchObject({ ok: true, data: {
      kind: 'fieldHelpSetValue', capabilityPath: 'dom-assisted', beforeValue: 'before', value: 'after',
    } });
    expect(input.value).toBe('after'); expect(changed).toHaveBeenCalledOnce();
    expect(recoveredLoader).not.toHaveBeenCalled(); expect(foreignSetter).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('keeps the explicit current-window currentRecord path and its stale-value guard', async () => {
    let value = 'before';
    const setValue = vi.fn((operation: { fieldId: string; value: string }) => { value = operation.value; });
    const record = { getValue: () => value, getText: () => value, setValue };
    Object.assign(window, { require: vi.fn((names: string[], resolve: (module: unknown) => void) => {
      expect(names).toEqual(['N/currentRecord']); resolve({ get: () => record });
    }) });
    await expect(executeFieldHelpWrite('stale')).resolves.toMatchObject({
      ok: false, error: 'Current field value changed before Field Help set.',
    });
    expect(setValue).not.toHaveBeenCalled();
    await expect(executeFieldHelpWrite()).resolves.toMatchObject({ ok: true, data: {
      capabilityPath: 'currentRecord', beforeValue: 'before', value: 'after',
    } });
    expect(setValue).toHaveBeenCalledExactlyOnceWith({ fieldId: 'memo', value: 'after', ignoreFieldChange: false });
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('refuses a native setter after the real currentRecord loader awaited across navigation', async () => {
    let deliver: ((module: unknown) => void) | undefined;
    let value = 'before';
    const setValue = vi.fn((operation: { value: string }) => { value = operation.value; });
    const module = { get: () => ({ getValue: () => value, getText: () => value, setValue }) };
    let firstRead = true;
    const requireModule = vi.fn((_names: string[], resolve: (module: unknown) => void) => {
      if (firstRead) deliver = result => { firstRead = false; resolve(result); };
      else resolve(module);
    });
    Object.assign(window, { require: requireModule });
    const pending = executeFieldHelpWrite();
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE_URL.replace('id=42', 'id=43'));
    deliver!(module);
    const result = await pending;
    expect(setValue).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false });
  });

  it('does not replace an observed empty native confirmation with the requested nonempty value', async () => {
    let value = 'before';
    const setValue = vi.fn(() => { value = ''; });
    Object.assign(window, { nlapiGetFieldValue: () => value, nlapiSetFieldValue: setValue });
    const result = await executeFieldHelpWrite();
    expect(setValue).toHaveBeenCalledOnce();
    expect(value).toBe('');
    expect(result).toMatchObject({ ok: false });
  });

  it('confirms a deliberately empty native value without replacing it with an unavailable value', async () => {
    let value = 'before';
    Object.assign(window, { nlapiGetFieldValue: () => value, nlapiSetFieldValue: (_field: string, next: string) => { value = next; } });
    await expect(executeFieldHelpWrite('before', '')).resolves.toMatchObject({ ok: true, data: { value: '', afterValue: '' } });
    expect(value).toBe('');
  });

  it('refuses an identical-ID replacement control while the actual loader waits', async () => {
    document.body.innerHTML = '<input id="memo" value="before">';
    let deliver: ((module: unknown) => void) | undefined;
    const setValue = vi.fn();
    Object.assign(window, { require: (_names: string[], resolve: (module: unknown) => void) => { deliver = resolve; } });
    const pending = executeFieldHelpWrite();
    await vi.waitFor(() => expect(deliver).toBeTypeOf('function'));
    document.querySelector('#memo')!.replaceWith(document.querySelector('#memo')!.cloneNode());
    deliver!({ get: () => ({ getValue: () => 'before', setValue }) });
    expect(await pending).toMatchObject({ ok: false }); expect(setValue).not.toHaveBeenCalled();
  });

  it('reports unavailable native confirmation rather than requested success', async () => {
    let reads = 0;
    const setter = vi.fn();
    Object.assign(window, { nlapiGetFieldValue: () => ++reads === 1 ? 'before' : undefined, nlapiSetFieldValue: setter });
    expect(await executeFieldHelpWrite()).toMatchObject({ ok: false, error: expect.stringContaining('native effect may already have happened') });
    expect(setter).toHaveBeenCalledOnce();
  });

  it.each(['fieldHelpSetMandatory', 'fieldHelpSetDisabled'] as const)('does not fabricate requested flag confirmation for %s', async kind => {
    const setter = vi.fn();
    Object.assign(window, { nlapiGetField: () => null, nlapiSetFieldMandatory: setter, nlapiSetFieldDisabled: setter });
    const operation = kind === 'fieldHelpSetMandatory'
      ? { kind, fieldId: 'memo', required: false, url: PAGE_URL }
      : { kind, fieldId: 'memo', disabled: false, url: PAGE_URL };
    const source = buildPageWriteMainWorldSource({ source: 'netsuite-powertoys-background', correlationId: 'nsp_write_flag_fixture', expiresAt: Date.now() + 5000, operation, pageUrl: PAGE_URL });
    const represented = representPageWriteInjection(source, receivers, receiverMode);
    const result = await window.eval(represented);
    expect(result).toMatchObject({ ok: false });
  });
});
