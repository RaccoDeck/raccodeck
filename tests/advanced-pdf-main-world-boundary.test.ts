// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const executeMock = vi.hoisted(() => vi.fn());
const sendMessageMock = vi.hoisted(() => vi.fn());
const browserMock = vi.hoisted(() => ({
  runtime: { id: 'extension-id', sendMessage: sendMessageMock },
  userScripts: { execute: executeMock as ReturnType<typeof vi.fn> | undefined },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  PAGE_READ_MAIN_WORLD_SOURCE,
  PAGE_READ_OPERATION_REQUEST,
  PAGE_READ_OPERATION_SOURCE,
  validatePageReadBridgeResult,
  validatePageReadPayload,
  type PageReadOperationRequest,
} from '../src/core/messaging/page-read-operations';
import {
  PAGE_WRITE_OPERATION_REQUEST,
  PAGE_WRITE_OPERATION_SOURCE,
  validatePageWriteOperationResult,
  validateWriteOperation,
  type PageWriteOperationRequest,
} from '../src/core/messaging/page-write-operations';
import {
  ADVANCED_PDF_FIXED_SNIPPETS,
  advancedPdfEditorContentHash,
  advancedPdfSaveEditControlFingerprint,
  type AdvancedPdfFixedSnippetId,
} from '../src/core/page-bridge/advanced-pdf-editor';
import { readAdvancedPdfEditorSnapshots } from '../src/core/page-bridge/page-bridge';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import {
  runAdvancedPdfWriteOperation,
  type AdvancedPdfWriteOperation,
} from '../src/core/page-bridge/page-write-runner';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';

const TEMPLATE_ID = '104';
const PAGE_URL = `https://12345.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=${TEMPLATE_ID}&e=T`;
const EDITOR_ID_SYMBOL = Symbol.for('netsuite-powertoys.advanced-pdf-editor-identities.v1');
const HISTORICAL_AUTOCOMPLETE_SNIPPETS = [
  ['freemarker-if-open', '<#if condition>'],
  ['freemarker-list-open', '<#list collection as item>'],
  ['freemarker-assign', '<#assign name = value>'],
  ['freemarker-macro-open', '<#macro name>'],
  ['freemarker-if-close', '</#if>'],
  ['freemarker-list-close', '</#list>'],
  ['freemarker-macro-close', '</#macro>'],
] as const satisfies readonly (readonly [AdvancedPdfFixedSnippetId, string])[];

function testEditorInstanceId(adapter: 'ace' | 'codemirror' | 'codemirror6', index: number): string {
  const prefix = adapter === 'ace' ? 'a' : adapter === 'codemirror' ? 'c' : 'd';
  return `${prefix}${index.toString(16).padStart(31, '0')}`;
}

function registerTestEditorIdentity(
  node: Element,
  adapter: 'ace' | 'codemirror' | 'codemirror6',
  index: number,
): string {
  const editorInstanceId = testEditorInstanceId(adapter, index);
  (window as any)[EDITOR_ID_SYMBOL].ids.set(node, editorInstanceId);
  return editorInstanceId;
}

function installAce(
  value = 'Hello',
  selectionStart = value.length,
  selectionEnd = selectionStart,
) {
  let editorValue = value;
  const node = document.createElement('div') as HTMLDivElement & { env?: unknown };
  node.className = 'ace_editor';
  const editorInstanceId = registerTestEditorIdentity(
    node,
    'ace',
    document.querySelectorAll('.ace_editor').length,
  );
  const replace = vi.fn((_range: unknown, text: string) => {
    editorValue = editorValue.slice(0, selectionStart) + text + editorValue.slice(selectionEnd);
    selectionStart += text.length;
    selectionEnd = selectionStart;
  });
  const focus = vi.fn();
  const editor = {
    focus,
    getSelectionRange: vi.fn(() => ({
      end: { column: selectionEnd, row: 0 },
      start: { column: selectionStart, row: 0 },
    })),
    getValue: vi.fn(() => editorValue),
    session: { replace },
  };
  node.env = { editor };
  document.body.append(node);
  return { editor, editorInstanceId, focus, getValue: () => editorValue, node, replace };
}

function installCodeMirror(
  value = 'World',
  selectionStart = value.length,
  selectionEnd = selectionStart,
) {
  let editorValue = value;
  const node = document.createElement('div') as HTMLDivElement & { CodeMirror?: unknown };
  node.className = 'CodeMirror';
  const editorInstanceId = registerTestEditorIdentity(
    node,
    'codemirror',
    document.querySelectorAll('.CodeMirror').length,
  );
  const replaceSelection = vi.fn((text: string) => {
    editorValue = editorValue.slice(0, selectionStart) + text + editorValue.slice(selectionEnd);
    selectionStart += text.length;
    selectionEnd = selectionStart;
  });
  const focus = vi.fn();
  const editor = {
    focus,
    getCursor: vi.fn((which?: string) => ({
      ch: which === 'to' ? selectionEnd : selectionStart,
      line: 0,
    })),
    getValue: vi.fn(() => editorValue),
    replaceSelection,
  };
  node.CodeMirror = editor;
  document.body.append(node);
  return { editor, editorInstanceId, focus, getValue: () => editorValue, replaceSelection };
}

function installCodeMirror6(
  value = 'Modern',
  selectionStart = value.length,
  selectionEnd = selectionStart,
) {
  let editorValue = value;
  const node = document.createElement('div') as HTMLDivElement & { cmView?: unknown };
  node.className = 'cm-content';
  node.contentEditable = 'true';
  const editorInstanceId = registerTestEditorIdentity(
    node,
    'codemirror6',
    document.querySelectorAll('.cm-content').length,
  );
  const focus = vi.fn();
  const dispatch = vi.fn((spec: {
    changes: { from: number; insert: string; to: number };
    selection: { anchor: number };
  }) => {
    editorValue = editorValue.slice(0, spec.changes.from)
      + spec.changes.insert
      + editorValue.slice(spec.changes.to);
    selectionStart = spec.selection.anchor;
    selectionEnd = selectionStart;
  });
  const view = {
    dispatch,
    focus,
    get state() {
      return {
        doc: { length: editorValue.length, toString: () => editorValue },
        selection: { main: { from: selectionStart, to: selectionEnd } },
      };
    },
  };
  node.cmView = { rootView: { view } };
  document.body.append(node);
  return { dispatch, editorInstanceId, focus, getValue: () => editorValue, node, view };
}

async function executePublicRead(payload: Record<string, unknown>) {
  const envelope = {
    command: 'advancedPdfEditorSnapshot',
    correlationId: 'nsp_read_advanced_pdf',
    expiresAt: Date.now() + 5_000,
    pageUrl: window.location.href,
    payload,
    source: PAGE_READ_MAIN_WORLD_SOURCE,
  };
  const source = readFileSync(join('public', 'page-bridge.js'), 'utf8');
  return window.eval(
    `(async function () { const __NSP_DIRECT_PAGE_READ__ = Object.freeze(${JSON.stringify(envelope)}); return ${source} }())`,
  ) as Promise<any>;
}

async function executePublicWrite(operation: AdvancedPdfWriteOperation) {
  const envelope = {
    correlationId: 'nsp_write_advanced_pdf',
    expiresAt: Date.now() + 5_000,
    operation,
    pageUrl: window.location.href,
    source: 'netsuite-powertoys-background',
  };
  const source = readFileSync(join('public', 'page-write-runner.js'), 'utf8');
  return window.eval(
    `(async function () { const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze(${JSON.stringify(envelope)}); return ${source} }())`,
  ) as Promise<any>;
}

function insertOperation(
  editorKey = 'ace:0',
  currentValue = 'Hello',
  editorInstanceId = testEditorInstanceId(
    editorKey.startsWith('codemirror6:')
      ? 'codemirror6'
      : editorKey.startsWith('codemirror:')
        ? 'codemirror'
        : 'ace',
    Number(editorKey.split(':')[1] ?? 0),
  ),
): Extract<AdvancedPdfWriteOperation, { kind: 'advancedPdfEditorInsert' }> {
  return {
    currentHash: advancedPdfEditorContentHash(currentValue),
    editorInstanceId,
    editorKey,
    kind: 'advancedPdfEditorInsert',
    suggestion: { snippetId: 'freemarker-comment', type: 'snippet' },
    templateId: TEMPLATE_ID,
    url: PAGE_URL,
  };
}

describe('Advanced PDF typed MAIN-world boundary', () => {
  beforeEach(() => {
    (window as any).happyDOM?.setURL(PAGE_URL);
    document.head.replaceChildren();
    document.body.replaceChildren();
    executeMock.mockReset();
    sendMessageMock.mockReset();
    browserMock.userScripts.execute = executeMock;
    Object.defineProperty(window, EDITOR_ID_SYMBOL, {
      configurable: true,
      value: { ids: new WeakMap<Element, string>() },
    });
    delete (window as any).wrappedJSObject;
    delete (window as any).NLMultiButton_doAction;
  });

  it('validates exact correlated read payloads and bounded snapshot results', () => {
    expect(validatePageReadPayload('advancedPdfEditorSnapshot', { templateId: TEMPLATE_ID })).toBe(true);
    expect(validatePageReadPayload('advancedPdfEditorSnapshot', { templateId: TEMPLATE_ID, selector: '*' })).toBe(false);
    expect(validatePageReadPayload('advancedPdfEditorSnapshot', { templateId: '0' })).toBe(false);

    const result = {
      ok: true as const,
      data: {
        snapshots: [{
          adapter: 'ace',
          editorInstanceId: testEditorInstanceId('ace', 0),
          editorKey: 'ace:0',
          value: 'Hello',
        }],
        templateId: TEMPLATE_ID,
      },
    };
    expect(validatePageReadBridgeResult('advancedPdfEditorSnapshot', result, { templateId: TEMPLATE_ID })).toBe(true);
    expect(validatePageReadBridgeResult('advancedPdfEditorSnapshot', result, { templateId: '105' })).toBe(false);
    expect(validatePageReadBridgeResult('advancedPdfEditorSnapshot', {
      ok: true,
      data: { ...result.data, snapshots: [{ adapter: 'ace', editorKey: 'ace:8', value: 'Hello' }] },
    }, { templateId: TEMPLATE_ID })).toBe(false);
  });

  it('discovers only existing page-world Ace and CodeMirror editors through the direct read runner', async () => {
    installAce('Hello');
    installCodeMirror('World');
    installCodeMirror6('Modern');

    await expect(executePublicRead({ templateId: TEMPLATE_ID })).resolves.toMatchObject({
      command: 'advancedPdfEditorSnapshot',
      correlationId: 'nsp_read_advanced_pdf',
      result: {
        ok: true,
        data: {
          snapshots: [
            { adapter: 'ace', editorKey: 'ace:0', value: 'Hello' },
            { adapter: 'codemirror', editorKey: 'codemirror:0', value: 'World' },
            { adapter: 'codemirror6', editorKey: 'codemirror6:0', value: 'Modern' },
          ],
          templateId: TEMPLATE_ID,
        },
      },
    });

    await expect(executePublicRead({ templateId: TEMPLATE_ID, selector: 'body' })).rejects.toThrow('Invalid direct page read envelope');
  });

  it('fails closed when a CodeMirror 6 DOM host has no correlated editor view', async () => {
    const node = document.createElement('div');
    node.className = 'cm-content';
    node.contentEditable = 'true';
    document.body.append(node);

    await expect(executePublicRead({ templateId: TEMPLATE_ID })).resolves.toMatchObject({
      result: { ok: true, data: { snapshots: [] } },
    });
    await expect(executePublicWrite(insertOperation('codemirror6:0', 'Modern'))).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('editor is unavailable'),
    });
  });
  it('fails closed when Web Crypto cannot create a fresh editor identity', async () => {
    const node = document.createElement('div') as HTMLDivElement & { env?: unknown };
    node.className = 'ace_editor';
    node.env = { editor: { getValue: () => 'Hello' } };
    document.body.append(node);
    const cryptoDescriptor = Object.getOwnPropertyDescriptor(window, 'crypto');
    Object.defineProperty(window, 'crypto', {
      configurable: true,
      value: undefined,
    });
    try {
      await expect(executePublicRead({ templateId: TEMPLATE_ID })).resolves.toMatchObject({
        result: {
          ok: false,
          error: expect.stringContaining('requires Web Crypto'),
        },
      });
      await expect(executePublicWrite(insertOperation())).resolves.toMatchObject({
        ok: false,
        error: expect.stringContaining('requires Web Crypto'),
      });
    } finally {
      if (cryptoDescriptor) Object.defineProperty(window, 'crypto', cryptoDescriptor);
      else delete (window as any).crypto;
    }
  });

  it('preserves the historical host.aceEditor fallback for read and write', async () => {
    const ace = installAce('Fallback');
    (ace.node as any).aceEditor = ace.editor;
    delete (ace.node as any).env;

    await expect(executePublicRead({ templateId: TEMPLATE_ID })).resolves.toMatchObject({
      result: {
        ok: true,
        data: {
          snapshots: [{ adapter: 'ace', editorKey: 'ace:0', value: 'Fallback' }],
        },
      },
    });
    await expect(executePublicWrite(insertOperation('ace:0', 'Fallback'))).resolves.toMatchObject({
      ok: true,
      data: { adapter: 'ace' },
    });
    expect(ace.getValue()).toBe('Fallback<#-- TODO -->');
    expect(ace.replace).toHaveBeenCalledOnce();
  });

  it('validates and applies exactly one allowlisted Ace or CodeMirror insertion', async () => {
    const ace = installAce('Hello');
    const codeMirror = installCodeMirror('World');
    const codeMirror6 = installCodeMirror6('Modern');
    const aceOperation = insertOperation();
    expect(validateWriteOperation(aceOperation)).toBe(true);
    expect(validateWriteOperation({ ...aceOperation, editorKey: 'ace:8' })).toBe(false);
    expect(validateWriteOperation({ ...aceOperation, currentHash: aceOperation.currentHash.toUpperCase() })).toBe(false);
    expect(validateWriteOperation({ ...aceOperation, selector: '.ace_editor' })).toBe(false);

    const aceResult = await executePublicWrite(aceOperation);
    expect(aceResult).toMatchObject({
      ok: true,
      data: {
        adapter: 'ace',
        beforeHash: aceOperation.currentHash,
        editorKey: 'ace:0',
        kind: 'advancedPdfEditorInsert',
        outcome: 'verified',
        templateId: TEMPLATE_ID,
      },
    });
    expect(ace.replace).toHaveBeenCalledTimes(1);
    expect(ace.focus).toHaveBeenCalledTimes(1);
    expect(ace.getValue()).toBe('Hello<#-- TODO -->');
    expect(validatePageWriteOperationResult(aceOperation, aceResult.data)).toBe(true);

    const codeMirrorOperation = insertOperation('codemirror:0', 'World');
    const codeMirrorResult = await executePublicWrite(codeMirrorOperation);
    expect(codeMirrorResult).toMatchObject({ ok: true, data: { adapter: 'codemirror' } });
    expect(codeMirror.replaceSelection).toHaveBeenCalledTimes(1);
    expect(codeMirror.focus).toHaveBeenCalledTimes(1);
    expect(codeMirror.getValue()).toBe('World<#-- TODO -->');

    const codeMirror6Operation = insertOperation('codemirror6:0', 'Modern');
    const codeMirror6Result = await executePublicWrite(codeMirror6Operation);
    expect(codeMirror6Result).toMatchObject({ ok: true, data: { adapter: 'codemirror6' } });
    expect(codeMirror6.dispatch).toHaveBeenCalledOnce();
    expect(codeMirror6.focus).toHaveBeenCalledOnce();
    expect(codeMirror6.getValue()).toBe('Modern<#-- TODO -->');
  });

  it('replaces the active selection and restores editor focus for Ace and CodeMirror', async () => {
    const ace = installAce('Hello TOKEN!', 6, 11);
    const codeMirror = installCodeMirror('World TOKEN!', 6, 11);
    const codeMirror6 = installCodeMirror6('Modern TOKEN!', 7, 12);

    const aceOperation = insertOperation('ace:0', 'Hello TOKEN!');
    const aceResult = await executePublicWrite(aceOperation);
    expect(aceResult).toMatchObject({ ok: true });
    expect(ace.getValue()).toBe('Hello <#-- TODO -->!');
    expect(ace.replace).toHaveBeenCalledOnce();
    expect(ace.focus).toHaveBeenCalledOnce();

    const codeMirrorOperation = insertOperation('codemirror:0', 'World TOKEN!');
    const codeMirrorResult = await executePublicWrite(codeMirrorOperation);
    expect(codeMirrorResult).toMatchObject({ ok: true });
    expect(codeMirror.getValue()).toBe('World <#-- TODO -->!');
    expect(codeMirror.replaceSelection).toHaveBeenCalledWith(
      '<#-- TODO -->',
      'end',
      '+nsp-advanced-pdf',
    );
    expect(codeMirror.focus).toHaveBeenCalledOnce();

    const codeMirror6Operation = insertOperation('codemirror6:0', 'Modern TOKEN!');
    const codeMirror6Result = await executePublicWrite(codeMirror6Operation);
    expect(codeMirror6Result).toMatchObject({ ok: true });
    expect(codeMirror6.getValue()).toBe('Modern <#-- TODO -->!');
    expect(codeMirror6.dispatch).toHaveBeenCalledWith(expect.objectContaining({
      changes: { from: 7, insert: '<#-- TODO -->', to: 12 },
    }));
    expect(codeMirror6.focus).toHaveBeenCalledOnce();
  });

  it('accepts a verified same-value selection replacement without a false retryable error', async () => {
    const value = '<#-- TODO -->';
    const ace = installAce(value, 0, value.length);
    const operation = insertOperation('ace:0', value, ace.editorInstanceId);
    const result = await executePublicWrite(operation);

    expect(result).toMatchObject({
      ok: true,
      data: {
        afterHash: operation.currentHash,
        beforeHash: operation.currentHash,
        outcome: 'verified',
      },
    });
    expect(ace.replace).toHaveBeenCalledOnce();
    expect(validatePageWriteOperationResult(operation, result.data)).toBe(true);
  });

  it('does not report a retryable failure after a verified mutation when focus restoration throws', async () => {
    const ace = installAce('Hello');
    ace.focus.mockImplementation(() => {
      throw new Error('focus unavailable');
    });

    const result = await executePublicWrite(insertOperation());
    expect(result).toMatchObject({
      ok: true,
      data: { kind: 'advancedPdfEditorInsert', outcome: 'verified' },
    });
    expect(ace.getValue()).toBe('Hello<#-- TODO -->');
    expect(ace.replace).toHaveBeenCalledOnce();
  });

  it('returns a terminal non-retryable outcome when post-mutation verification throws', async () => {
    const ace = installAce('Hello');
    ace.editor.getValue
      .mockImplementationOnce(() => 'Hello')
      .mockImplementationOnce(() => 'Hello')
      .mockImplementationOnce(() => {
        throw new Error('normalized editor cannot be read');
      });

    const operation = insertOperation();
    const result = await executePublicWrite(operation);

    expect(result).toEqual({
      ok: true,
      data: {
        adapter: 'ace',
        beforeHash: operation.currentHash,
        editorInstanceId: ace.editorInstanceId,
        editorKey: 'ace:0',
        insertedHash: advancedPdfEditorContentHash('<#-- TODO -->'),
        insertedLength: '<#-- TODO -->'.length,
        kind: 'advancedPdfEditorInsert',
        outcome: 'mutation-unverified',
        templateId: TEMPLATE_ID,
      },
    });
    expect(ace.replace).toHaveBeenCalledOnce();
    expect(validatePageWriteOperationResult(operation, result.data)).toBe(true);
  });

  it('inserts a token proven by another correlated page-world editor', async () => {
    const ace = installAce('Hello');
    const sourceValue = 'World ${record.tranid}';
    const source = installCodeMirror(sourceValue);
    const operation: AdvancedPdfWriteOperation = {
      currentHash: advancedPdfEditorContentHash('Hello'),
      editorInstanceId: ace.editorInstanceId,
      editorKey: 'ace:0',
      kind: 'advancedPdfEditorInsert',
      suggestion: {
        sourceEditorInstanceId: source.editorInstanceId,
        sourceEditorKey: 'codemirror:0',
        sourceHash: advancedPdfEditorContentHash(sourceValue),
        token: '${record.tranid}',
        type: 'existingToken',
      },
      templateId: TEMPLATE_ID,
      url: PAGE_URL,
    };

    expect(validateWriteOperation(operation)).toBe(true);
    const result = await executePublicWrite(operation);
    expect(result).toMatchObject({
      ok: true,
      data: { insertedLength: '${record.tranid}'.length },
    });
    expect(ace.getValue()).toBe('Hello${record.tranid}');
    expect(ace.replace).toHaveBeenCalledOnce();
  });

  it('rejects a stale ordinal after identical editors are reordered', async () => {
    const intended = installAce('Same');
    const other = installAce('Same');
    const operation = insertOperation('ace:0', 'Same', intended.editorInstanceId);

    document.body.insertBefore(other.node, intended.node);
    await expect(executePublicWrite(operation)).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('instance changed'),
    });
    expect(intended.getValue()).toBe('Same');
    expect(other.getValue()).toBe('Same');
    expect(intended.replace).not.toHaveBeenCalled();
    expect(other.replace).not.toHaveBeenCalled();
  });

  it.each(HISTORICAL_AUTOCOMPLETE_SNIPPETS)(
    'preserves the historical autocomplete suggestion %s through the typed runner',
    async (snippetId, text) => {
      const ace = installAce('Hello');
      const operation: AdvancedPdfWriteOperation = {
        ...insertOperation(),
        suggestion: { snippetId, type: 'snippet' },
      };

      expect(ADVANCED_PDF_FIXED_SNIPPETS[snippetId]).toBe(text);
      expect(validateWriteOperation(operation)).toBe(true);
      const result = await executePublicWrite(operation);
      expect(result).toMatchObject({ ok: true, data: { insertedLength: text.length } });
      expect(ace.getValue()).toBe(`Hello${text}`);
      expect(validatePageWriteOperationResult(operation, result.data)).toBe(true);
    },
  );

  it('rejects non-existing tokens without mutating the editor and delegates Save & Edit only to the fixed control', async () => {
    const ace = installAce('Hello');
    const tokenOperation: AdvancedPdfWriteOperation = {
      currentHash: advancedPdfEditorContentHash('Hello'),
      editorInstanceId: ace.editorInstanceId,
      editorKey: 'ace:0',
      kind: 'advancedPdfEditorInsert',
      suggestion: {
        sourceEditorInstanceId: ace.editorInstanceId,
        sourceEditorKey: 'ace:0',
        sourceHash: advancedPdfEditorContentHash('Hello'),
        token: '${missing}',
        type: 'existingToken',
      },
      templateId: TEMPLATE_ID,
      url: PAGE_URL,
    };
    await expect(executePublicWrite(tokenOperation)).resolves.toMatchObject({ ok: false });
    expect(ace.replace).not.toHaveBeenCalled();

    const control = document.createElement('div');
    control.id = 'spn_multibutton_pdfsubmit';
    control.className = 'uir-multibutton';
    control.innerHTML = `
      <button id="btn_multibutton_pdfsubmit" class="uir-multibutton-button uir-multibutton-button--primary"
        onclick="getNLMultiButtonByName('multibutton_pdfsubmit').onMainButtonClick(this);return false;">Save</button>
      <div id="child_multibutton_pdfsubmit" class="uir-multibutton-arrow uir-multibutton-arrow--primary"
        onclick="getNLMultiButtonByName('multibutton_pdfsubmit').onDropDownClick(this, event);"></div>
    `;
    document.body.append(control);
    const redwoodMain = control.querySelector<HTMLButtonElement>('#btn_multibutton_pdfsubmit')!;
    const expectedMainOnclick = redwoodMain.getAttribute('onclick')!;
    redwoodMain.setAttribute(
      'onclick',
      "getNLMultiButtonByName('other_button').onMainButtonClick(this);return false;",
    );
    expect(advancedPdfSaveEditControlFingerprint(control, TEMPLATE_ID)).toBeUndefined();
    redwoodMain.setAttribute('onclick', expectedMainOnclick);
    const controlFingerprint = advancedPdfSaveEditControlFingerprint(control, TEMPLATE_ID)!;
    const delegate = vi.fn();
    (window as any).NLMultiButton_doAction = delegate;
    const saveOperation: AdvancedPdfWriteOperation = {
      controlFingerprint,
      currentHash: advancedPdfEditorContentHash('Hello'),
      editorInstanceId: ace.editorInstanceId,
      editorKey: 'ace:0',
      kind: 'advancedPdfSaveEdit',
      templateId: TEMPLATE_ID,
      url: PAGE_URL,
    };
    const saveResult = await executePublicWrite(saveOperation);
    expect(saveResult).toEqual({
      ok: true,
      data: {
        controlFingerprint,
        currentHash: saveOperation.currentHash,
        delegated: true,
        editorInstanceId: ace.editorInstanceId,
        editorKey: 'ace:0',
        kind: 'advancedPdfSaveEdit',
        templateId: TEMPLATE_ID,
      },
    });
    expect(delegate).toHaveBeenCalledTimes(1);
    expect(delegate).toHaveBeenCalledWith('multibutton_pdfsubmit', 'submitedit');
    expect(validatePageWriteOperationResult(saveOperation, saveResult.data)).toBe(true);

    await expect(executePublicWrite({ ...saveOperation, controlFingerprint: '0000000000000000' })).resolves.toMatchObject({ ok: false });
    expect(delegate).toHaveBeenCalledTimes(1);

    control.style.display = 'none';
    await expect(executePublicWrite(saveOperation)).resolves.toMatchObject({ ok: false });
    expect(delegate).toHaveBeenCalledTimes(1);

    control.style.display = '';
    const hiddenParent = document.createElement('div');
    hiddenParent.setAttribute('aria-hidden', 'true');
    control.replaceWith(hiddenParent);
    hiddenParent.append(control);
    await expect(executePublicWrite(saveOperation)).resolves.toMatchObject({ ok: false });
    expect(delegate).toHaveBeenCalledTimes(1);

    hiddenParent.removeAttribute('aria-hidden');
    delegate.mockImplementationOnce(() => {
      throw new Error('delegation failed');
    });
    await expect(executePublicWrite(saveOperation)).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('delegation failed'),
    });
    expect(delegate).toHaveBeenCalledTimes(2);
  });

  it('uses Chrome userScripts MAIN execution and rejects cross-template results', async () => {
    const readRequest: PageReadOperationRequest = {
      command: 'advancedPdfEditorSnapshot',
      correlationId: 'nsp_read_advanced_pdf',
      pageUrl: PAGE_URL,
      payload: { templateId: TEMPLATE_ID },
      source: PAGE_READ_OPERATION_SOURCE,
      timeoutMs: 2_000,
      type: PAGE_READ_OPERATION_REQUEST,
    };
    executeMock.mockResolvedValueOnce([{
      frameId: 0,
      result: {
        command: 'advancedPdfEditorSnapshot',
        correlationId: readRequest.correlationId,
        result: { ok: true, data: { snapshots: [], templateId: TEMPLATE_ID } },
        source: PAGE_READ_MAIN_WORLD_SOURCE,
      },
    }]);
    await expect(runPageReadOperationInBackground(readRequest, {
      frameId: 0,
      id: 'extension-id',
      tab: { id: 42, url: PAGE_URL },
      url: PAGE_URL,
    })).resolves.toMatchObject({ result: { ok: true } });
    expect(executeMock).toHaveBeenLastCalledWith(expect.objectContaining({ world: 'MAIN' }));

    executeMock.mockResolvedValueOnce([{
      frameId: 0,
      result: {
        command: 'advancedPdfEditorSnapshot',
        correlationId: readRequest.correlationId,
        result: { ok: true, data: { snapshots: [], templateId: '105' } },
        source: PAGE_READ_MAIN_WORLD_SOURCE,
      },
    }]);
    await expect(runPageReadOperationInBackground(readRequest, {
      frameId: 0,
      id: 'extension-id',
      tab: { id: 42, url: PAGE_URL },
      url: PAGE_URL,
    })).resolves.toMatchObject({
      result: { error: expect.stringContaining('invalid'), ok: false },
    });

    const operation = insertOperation();
    const inserted = '<#-- TODO -->';
    const writeRequest: PageWriteOperationRequest = {
      correlationId: 'nsp_write_advanced_pdf',
      operation,
      pageUrl: PAGE_URL,
      source: PAGE_WRITE_OPERATION_SOURCE,
      timeoutMs: 2_000,
      type: PAGE_WRITE_OPERATION_REQUEST,
    };
    executeMock.mockResolvedValueOnce([{
      frameId: 0,
      result: {
        ok: true,
        data: {
          adapter: 'ace',
          afterHash: advancedPdfEditorContentHash(`Hello${inserted}`),
          beforeHash: operation.currentHash,
          editorInstanceId: operation.editorInstanceId,
          editorKey: 'ace:0',
          insertedHash: advancedPdfEditorContentHash(inserted),
          insertedLength: inserted.length,
          kind: 'advancedPdfEditorInsert',
          outcome: 'verified',
          templateId: TEMPLATE_ID,
        },
      },
    }]);
    await expect(runPageWriteOperationInBackground(writeRequest, {
      frameId: 0,
      id: 'extension-id',
      tab: { id: 42, url: PAGE_URL },
      url: PAGE_URL,
    })).resolves.toMatchObject({ result: { ok: true } });
    expect(executeMock).toHaveBeenLastCalledWith(expect.objectContaining({ world: 'MAIN' }));
  });

  it('uses the validated Firefox AsyncFunction fallback for read and write', async () => {
    const ace = installAce('Hello');
    browserMock.userScripts.execute = undefined;
    (window as any).wrappedJSObject = { Function };
    sendMessageMock.mockImplementation(async (request: any) => request.type === PAGE_READ_OPERATION_REQUEST
      ? {
          command: request.command,
          correlationId: request.correlationId,
          fallback: 'firefox-main',
          result: { error: 'fallback requested', ok: false },
          source: 'nsp:page-read-operation-response',
        }
      : {
          correlationId: request.correlationId,
          fallback: 'firefox-main',
          result: { error: 'fallback requested', ok: false },
          source: 'nsp:page-write-operation-response',
        });

    await expect(readAdvancedPdfEditorSnapshots(TEMPLATE_ID)).resolves.toMatchObject({
      ok: true,
      data: { snapshots: [{ adapter: 'ace', editorKey: 'ace:0', value: 'Hello' }] },
    });
    await expect(runAdvancedPdfWriteOperation(insertOperation())).resolves.toMatchObject({
      ok: true,
      data: { adapter: 'ace', kind: 'advancedPdfEditorInsert' },
    });
    expect(ace.replace).toHaveBeenCalledTimes(1);
  });
});
