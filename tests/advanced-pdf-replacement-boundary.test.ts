// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { history as nativeHistory, undo, redo } from '@codemirror/commands';
import { compactCanonicalReceiver } from '../tools/page-write-raw-plugin.mjs';
import { loadPageWriteReceivers, representPageWriteInjection } from './helpers/page-write-receiver-modes';
const seam = vi.hoisted(() => ({ send: vi.fn(), execute: vi.fn(), state: {} as Record<string, any>, listeners: new Set<Function>() }));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'extension-id', sendMessage: seam.send }, i18n: { getMessage: () => '', getUILanguage: () => 'en-US' },
  storage: { local: { get: async () => ({ ...seam.state }), set: async (value: object) => Object.assign(seam.state, value), remove: async () => {} },
    onChanged: { addListener: (fn: Function) => seam.listeners.add(fn), removeListener: (fn: Function) => seam.listeners.delete(fn) } }, userScripts: { execute: seam.execute } } }));
import { readAdvancedPdfEditorSnapshots } from '../src/core/page-bridge/page-bridge';
import { PAGE_READ_OPERATION_REQUEST } from '../src/core/messaging/page-read-operations';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';
import { runPageWriteOperationInBackground } from '../src/core/page-bridge/page-write-background';
import { runAdvancedPdfWriteOperation } from '../src/core/page-bridge/page-write-runner';
import { advancedPdfEditorContentHash } from '../src/core/page-bridge/advanced-pdf-editor';
import { validatePdfReplacement, pdfReplacementPayload, type AdvancedPdfReplacementOperation } from '../src/core/write/advanced-pdf-replacement-lease';
import { sha256JsonAuditHash } from '../src/core/security/hash';
import { buildPageWriteMainWorldSource, PAGE_WRITE_MAIN_WORLD_SOURCE } from '../src/core/page-bridge/page-write-main-world';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { mountPdfFormatterButton, cleanupPdfFormatterDiff, formatAdvancedPdfTemplate, computeUnifiedDiff, renderPdfDiffModal } from '../src/modules/advanced-pdf-formatter-diff/module.entry';

const url = 'https://12345.app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=104&e=T';
const readRaw = readFileSync('public/page-bridge.js', 'utf8'), readCompact = await compactCanonicalReceiver(readRaw), writes = await loadPageWriteReceivers();
let uninstall: () => void, nativeValue: string, mode: 'original' | 'compact', effects: string[], owner: HTMLDivElement;
let gate: string, entered: boolean, release: (() => void) | undefined, beforeNative: ((operation: any) => void) | undefined, terminalFail: boolean, view: EditorView | undefined;
let intentFail: boolean, forgedPhase: string, replyGate: string, operations: AdvancedPdfReplacementOperation[];
let completedReads: number;
let saveClicks: ReturnType<typeof vi.fn<(event: Event) => void>>;
const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const execCommandDescriptor = Object.getOwnPropertyDescriptor(document, 'execCommand');
async function hold(name: string) { if (gate !== name || entered) return; entered = true; await new Promise<void>(resolve => { release = resolve; }); }
function api() { return { getValue: () => nativeValue, getSelectionRange: () => ({ start: { row: 0, column: nativeValue.length }, end: { row: 0, column: nativeValue.length } }),
  session: { replace: (range: { start: { row: number; column: number }; end: { row: number; column: number } }, text: string) => { effects.push('replace'); nativeValue = range.start.column === 0 ? text : nativeValue + text; } }, focus() {} }; }
beforeEach(() => {
  (window as any).happyDOM.setURL(url); document.body.innerHTML = '<span id="spn_cRR_d1">Administrator</span><div id="div__title">Template</div><textarea id="unrelated">foreign</textarea><button id="save">Save</button>';
  vi.spyOn(window, 'fetch').mockImplementation(async () => { throw Error('External fetch prohibited'); });
  mode = 'original'; nativeValue = '<pdf><head></head><body><p>FR été &amp; EN 🦝</p></body></pdf>'; effects = []; seam.listeners.clear(); seam.send.mockReset(); seam.execute.mockReset();
  gate = ''; entered = false; release = undefined; beforeNative = undefined; terminalFail = false; view = undefined;
  intentFail = false; forgedPhase = ''; replyGate = ''; operations = [];
  completedReads = 0;
  saveClicks = vi.fn<(event: Event) => void>(); document.getElementById('save')!.addEventListener('click', saveClicks);
  seam.state = { featureToggles: { 'advanced-pdf-formatter-diff': true }, highRiskAuditLog: [] };
  owner = document.createElement('div'); owner.className = 'ace_editor'; (owner as any).env = { editor: api() }; document.body.append(owner);
  (window as any).ace = { require: (name: string) => { expect(name).toBe('ace/range'); return { Range: class { start; end; constructor(row: number, column: number, endRow: number, endColumn: number) { this.start = { row, column }; this.end = { row: endRow, column: endColumn }; } } }; } };
  const executor = new AuditStorageMutationExecutor({ get: async () => ({ ...seam.state }), set: async (value: object) => { if (intentFail) throw Error('Intent storage rejected'); Object.assign(seam.state, value); } });
  uninstall = installLocalAuditStorageMutationExecutor(async message => { await hold('audit'); if (terminalFail && message.type === 'audit.transition-high-risk-v2') throw Error('Terminal persistence rejected'); return executor.execute(message); });
  seam.send.mockImplementation(message => (message.type === PAGE_READ_OPERATION_REQUEST ? runPageReadOperationInBackground : runPageWriteOperationInBackground)(message,
    { id: 'extension-id', tab: { id: 7, url }, frameId: 0, documentId: 'pdf-document', url }));
  seam.execute.mockImplementation(async ({ js }: any) => {
    let source = js[0].code, operation: AdvancedPdfReplacementOperation | undefined;
    if (source.includes(readRaw)) { const parts = source.split(readRaw); if (parts.length !== 2) throw Error('Exact read seam required'); source = parts[0] + (mode === 'original' ? readRaw : readCompact) + parts[1]; }
    else { operation = JSON.parse(/const __NSP_DIRECT_PAGE_WRITE__ = Object.freeze\(([^\n]+)\);/.exec(source)![1]).operation; operations.push(operation!);
      beforeNative?.(operation); await hold(operation!.phase); source = representPageWriteInjection(source, writes, mode); }
    const result = await window.eval(source); if (replyGate && (replyGate === 'read' && !operation || operation?.phase === replyGate)) await hold('reply');
    if (operation?.phase === forgedPhase && result.ok) result.data.leaseId = 'nsp_pdf_' + '0'.repeat(32);
    if (!operation) completedReads++;
    return [{ frameId: 0, documentId: 'pdf-document', result }];
  });
});
afterEach(() => { expect(saveClicks).not.toHaveBeenCalled(); expect((document.getElementById('unrelated') as HTMLTextAreaElement).value).toBe('foreign');
  release?.(); view?.destroy(); cleanupPdfFormatterDiff(document); uninstall(); vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); delete (window as any).ace;
  if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor); else Reflect.deleteProperty(navigator, 'clipboard');
  if (execCommandDescriptor) Object.defineProperty(document, 'execCommand', execCommandDescriptor); else Reflect.deleteProperty(document, 'execCommand');
});
async function launch() { mountPdfFormatterButton(document); document.getElementById('nsp-pdf-formatter-diff-btn')!.click(); await vi.waitFor(() => expect(document.getElementById('nsp-pdf-formatter-diff-modal')).not.toBeNull()); return document.querySelector<HTMLButtonElement>('[data-testid="advanced-pdf-apply"]')!; }
async function finished() { await vi.waitFor(() => expect(seam.state.highRiskAuditLog.some((entry: any) => entry.status !== 'intent-recorded')).toBe(true)); }
describe.each(['original', 'compact'] as const)('PDF actual %s pipeline', representation => {
  it.each(['leaseId', 'intentId'] as const)('rejects nonprimitive %s in the actual schema and serialized native receiver', async field => {
    mode = representation; const read = await readAdvancedPdfEditorSnapshots('104'); if (!read.ok) throw Error(read.error);
    const snapshot = read.data.snapshots[0], payload = pdfReplacementPayload({ templateId: '104', ...snapshot, source: snapshot.value, replacement: snapshot.value }), issuedAt = Date.now();
    const op: AdvancedPdfReplacementOperation = { kind: 'advancedPdfEditorReplace', phase: 'release', leaseId: 'nsp_pdf_' + '1'.repeat(32), intentId: 'hra2:actual_schema', issuedAt, expiresAt: issuedAt + 30000, url, role: '', auditRole: 'Administrator', ...payload, sourceHash: advancedPdfEditorContentHash(snapshot.value), replacementHash: advancedPdfEditorContentHash(snapshot.value), payloadHash: sha256JsonAuditHash(payload) };
    expect(validatePdfReplacement(op)).toBe(true);
    for (const invalid of [[op[field]], new String(op[field]), {}]) expect.soft(validatePdfReplacement({ ...op, [field]: invalid })).toBe(false);
    const source = buildPageWriteMainWorldSource({ source: PAGE_WRITE_MAIN_WORLD_SOURCE, pageUrl: url, correlationId: 'nsp_write_schema', expiresAt: op.expiresAt, operation: { ...op, [field]: [op[field]] } as unknown as AdvancedPdfReplacementOperation });
    const result = await window.eval(representPageWriteInjection(source, writes, representation)); expect(result.ok).toBe(false); expect(effects).toEqual([]);
  });
  it('normally reads supported native source through the actual client/broker/receiver', async () => {
    mode = representation; const result = await readAdvancedPdfEditorSnapshots('104');
    expect(result).toMatchObject({ ok: true, data: { templateId: '104', snapshots: [{ adapter: 'ace', editorKey: 'ace:0', value: nativeValue }] } });
    expect(effects).toEqual([]); expect(seam.execute).toHaveBeenCalledOnce();
  });
  it('mounted Apply replaces the native whole source instead of unrelated textarea', async () => {
    mode = representation; const expected = formatAdvancedPdfTemplate(nativeValue).formatted;
    mountPdfFormatterButton(document); document.getElementById('nsp-pdf-formatter-diff-btn')!.click();
    await vi.waitFor(() => expect(document.getElementById('nsp-pdf-formatter-diff-modal')).not.toBeNull());
    const apply = [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(button => button.textContent === 'Apply to Template Editor')!;
    apply.click(); await vi.waitFor(() => expect(seam.state.highRiskAuditLog.some((entry: any) => entry.status !== 'intent-recorded')).toBe(true));
    if (nativeValue !== expected) throw Error(JSON.stringify(seam.state.highRiskAuditLog));
    expect(nativeValue).toBe(expected);
    expect((document.getElementById('unrelated') as HTMLTextAreaElement).value).toBe('foreign');
    expect(seam.state.highRiskAuditLog.some((entry: any) => entry.status === 'success')).toBe(true);
  });
  it('same node and text with replaced API invalidates the old read identity and write', async () => {
    mode = representation; const before = await readAdvancedPdfEditorSnapshots('104'); if (!before.ok) throw Error(before.error);
    const old = before.data.snapshots[0]; (owner as any).env.editor = api();
    const after = await readAdvancedPdfEditorSnapshots('104'); if (!after.ok) throw Error(after.error);
    const write = await runAdvancedPdfWriteOperation({ kind: 'advancedPdfEditorInsert', templateId: '104', editorKey: old.editorKey,
      editorInstanceId: old.editorInstanceId, currentHash: advancedPdfEditorContentHash(old.value), suggestion: { type: 'snippet', snippetId: 'freemarker-comment' }, url });
    expect(after.data.snapshots[0].editorInstanceId).not.toBe(old.editorInstanceId);
    expect(write.ok).toBe(false); expect(effects).toEqual([]);
  });
  it('empty native source remains empty and never substitutes sample text', async () => {
    mode = representation; nativeValue = ''; const apply = await launch(); apply.click(); await finished(); expect(nativeValue).toBe(''); expect(effects).toEqual(['replace']);
  });
  it.each(['audit', 'capture', 'execute'])('close during held %s prevents the next native mutation', async wait => {
    mode = representation; gate = wait; const apply = await launch(), before = nativeValue; apply.click(); await vi.waitFor(() => expect(entered).toBe(true));
    cleanupPdfFormatterDiff(document); release!(); await finished(); expect(nativeValue).toBe(before); expect(effects).toEqual([]);
  });
  it.each(['role', 'source', 'api', 'off', 'frame', 'root'])('current %s change before execute is refused', async change => {
    mode = representation; beforeNative = operation => { if (operation.phase !== 'execute') return; beforeNative = undefined;
      if (change === 'role') document.querySelector('#spn_cRR_d1')!.textContent = 'Other';
      if (change === 'source') nativeValue += 'new'; if (change === 'api') (owner as any).env.editor = api();
      if (change === 'off') { seam.state.featureToggles['advanced-pdf-formatter-diff'] = false; for (const listener of [...seam.listeners]) listener({ featureToggles: {} }, 'local'); }
      if (change === 'frame') owner.remove();
      if (change === 'root') { const oldRoot = document.documentElement, nextRoot = document.createElement('html'), body = document.body, head = document.head; document.replaceChild(nextRoot, oldRoot); nextRoot.append(head, body); }
    }; (await launch()).click(); await finished(); expect(effects).toEqual([]);
  });
  it('an already invoked native replacement is reported unknown after disable, without retry or rollback', async () => {
    mode = representation; const expected = formatAdvancedPdfTemplate(nativeValue).formatted;
    (owner as any).env.editor.session.replace = async (_range: unknown, text: string) => { effects.push('replace'); nativeValue = text; await hold('setter'); };
    gate = 'setter'; (await launch()).click(); await vi.waitFor(() => expect(entered).toBe(true)); cleanupPdfFormatterDiff(document); release!(); await finished();
    expect(nativeValue).toBe(expected); expect(effects).toEqual(['replace']); expect(seam.state.highRiskAuditLog[0].status).toBe('error'); expect(seam.state.highRiskAuditLog[0].resultPreview).toContain('effect may already');
  });
  it('rejected final audit retains applied source and shows pending finalization', async () => {
    mode = representation; terminalFail = true; const expected = formatAdvancedPdfTemplate(nativeValue).formatted; (await launch()).click();
    await vi.waitFor(() => expect(document.getElementById('nsp-pdf-formatter-diff-modal')!.textContent).toContain('final audit persistence is unconfirmed'));
    expect(nativeValue).toBe(expected); expect(effects).toEqual(['replace']); expect(seam.state.highRiskAuditLog[0].status).toBe('intent-recorded');
  });
  it('native CM5 uses full replaceRange within operation and leaves selection insertion untouched', async () => {
    mode = representation; owner.remove(); const cm = document.createElement('div'); cm.className = 'CodeMirror';
    const replaceSelection = vi.fn(); (cm as any).CodeMirror = { getValue: () => nativeValue, replaceSelection,
      operation: (callback: () => unknown) => callback(), replaceRange: (text: string, from: any, to: any) => { expect(from).toEqual({ line: 0, ch: 0 }); expect(to.ch).toBe(nativeValue.length); effects.push('replaceRange'); nativeValue = text; } };
    document.body.append(cm); const expected = formatAdvancedPdfTemplate(nativeValue).formatted; (await launch()).click(); await finished();
    expect(nativeValue).toBe(expected); expect(effects).toEqual(['replaceRange']); expect(replaceSelection).not.toHaveBeenCalled();
  });
  it('real installed CM6 keeps previous edit plus replacement as two Undo/Redo entries', async () => {
    mode = representation; owner.remove(); const original = '<pdf><head></head><body><p>Before</p></body></pdf>';
    view = new EditorView({ state: EditorState.create({ doc: original, extensions: [nativeHistory()] }), parent: document.body });
    const start = original.indexOf('Before'); view.dispatch({ changes: { from: start, to: start + 6, insert: 'FR été 🦝' }, userEvent: 'input.type' });
    const edited = view.state.doc.toString(), expected = formatAdvancedPdfTemplate(edited).formatted; (await launch()).click(); await finished();
    expect(view.state.doc.toString()).toBe(expected); expect(undo(view)).toBe(true); expect(view.state.doc.toString()).toBe(edited);
    expect(undo(view)).toBe(true); expect(view.state.doc.toString()).toBe(original); expect(redo(view)).toBe(true); expect(view.state.doc.toString()).toBe(edited);
    expect(redo(view)).toBe(true); expect(view.state.doc.toString()).toBe(expected);
  });
  it('rejects a malformed shared identity map without invoking its substituted getter', async () => {
    mode = representation; const first = await readAdvancedPdfEditorSnapshots('104'); expect(first.ok).toBe(true);
    const state = (window as any)[Symbol.for('netsuite-powertoys.advanced-pdf-editor-identities.v1')], injected = vi.fn();
    Object.defineProperty(state.ids, 'get', { value: injected, configurable: true });
    try { const result = await readAdvancedPdfEditorSnapshots('104'); expect(result.ok).toBe(false); expect(injected).not.toHaveBeenCalled(); expect(effects).toEqual([]); }
    finally { Reflect.deleteProperty(state.ids, 'get'); }
  });
  it('rechecks the source after a native Range constructor before invoking replacement', async () => {
    mode = representation; const apply = await launch();
    (window as any).ace.require = () => ({ Range: class { start = { row: 0, column: 0 }; end = { row: 0, column: 0 }; constructor() { nativeValue += 'new native input'; } } });
    apply.click(); await finished(); expect(nativeValue).toContain('new native input'); expect(effects).toEqual([]); expect(seam.state.highRiskAuditLog[0].status).toBe('error');
  });
  it('a real intent storage rejection dispatches no capture, execute or native effect', async () => {
    mode = representation; const apply = await launch(), before = nativeValue; intentFail = true; seam.execute.mockClear(); apply.click();
    await vi.waitFor(() => expect(document.querySelector('[role="status"]')!.textContent).toContain('No replacement was dispatched'));
    expect(seam.state.highRiskAuditLog).toEqual([]); expect(operations).toEqual([]); expect(seam.execute).not.toHaveBeenCalled(); expect(effects).toEqual([]); expect(nativeValue).toBe(before); expect(apply.disabled).toBe(false);
    expect(document.querySelector('[id^="nsp_pdf_"]')).toBeNull();
  });
  it.each(['audit', 'capture'])('absolute lifetime expires during held %s without renewal or a next effect', async wait => {
    mode = representation; gate = wait; const apply = await launch(), before = nativeValue; apply.click(); await vi.waitFor(() => expect(entered).toBe(true));
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.now() + 30001); release!(); await finished();
    expect(effects).toEqual([]); expect(nativeValue).toBe(before); expect(operations.some(op => op.phase === 'execute')).toBe(false);
    if (operations.length) { const first = operations[0]; expect(first.expiresAt - first.issuedAt).toBe(30000); expect(operations.every(op => op.issuedAt === first.issuedAt && op.expiresAt === first.expiresAt)).toBe(true); }
    expect(seam.state.highRiskAuditLog[0].status).toBe('error');
  });
  it.each(['capture', 'execute'])('a forged %s native response never produces a successful audit or a next execute', async phase => {
    mode = representation; forgedPhase = phase; const before = nativeValue, expected = formatAdvancedPdfTemplate(before).formatted; (await launch()).click(); await finished();
    expect(seam.state.highRiskAuditLog[0].status).toBe('error'); expect(document.querySelector('[role="status"]')!.textContent).toContain('not confirmed');
    if (phase === 'capture') { expect(operations.some(op => op.phase === 'execute')).toBe(false); expect(effects).toEqual([]); expect(nativeValue).toBe(before); }
    else { expect(effects).toEqual(['replace']); expect(nativeValue).toBe(expected); }
    expect(operations.filter(op => op.phase === 'execute')).toHaveLength(phase === 'capture' ? 0 : 1); expect(operations.at(-1)?.phase).toBe('release');
  });
  it.each(['Copy Formatted Code', 'Copy Diff'])('actual %s resolves/rejects/absent without touching native source or Save', async label => {
    mode = representation; const apply = await launch(), before = nativeValue, save = vi.fn(); document.getElementById('save')!.addEventListener('click', save);
    const write = vi.fn<(...args: [string]) => Promise<void>>().mockResolvedValue(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: write } });
    const button = [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(x => x.textContent === label)!;
    button.click(); await vi.waitFor(() => expect(button.textContent).toBe('Copied to clipboard.')); expect(button.disabled).toBe(false); expect(write).toHaveBeenCalledOnce(); expect(write.mock.calls[0][0]).toBe(label === 'Copy Formatted Code' ? formatAdvancedPdfTemplate(before).formatted : computeUnifiedDiff(before, formatAdvancedPdfTemplate(before).formatted));
    write.mockRejectedValue(Error('Native clipboard denied')); button.click(); await vi.waitFor(() => expect(button.textContent).toBe('Clipboard copy failed.')); expect(button.disabled).toBe(false);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); const fallback = vi.fn(); Object.defineProperty(document, 'execCommand', { configurable: true, value: fallback });
    button.click(); await vi.waitFor(() => expect(button.disabled).toBe(false)); expect(button.textContent).toBe('Clipboard copy failed.'); expect(fallback).not.toHaveBeenCalled();
    expect(nativeValue).toBe(before); expect(effects).toEqual([]); expect(save).not.toHaveBeenCalled(); expect(apply.disabled).toBe(false); expect((document.getElementById('unrelated') as HTMLTextAreaElement).value).toBe('foreign');
  });
  it.each(['Copy Formatted Code', 'Copy Diff'])('held %s times out at five seconds and ignores later native resolution', async label => {
    mode = representation; await launch(); let settle!: () => void;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>(resolve => { settle = resolve; }) } });
    const button = [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(x => x.textContent === label)!;
    vi.useFakeTimers({ toFake: ['setTimeout','clearTimeout'] }); button.click(); expect(button.disabled).toBe(true); await vi.advanceTimersByTimeAsync(5001);
    expect(button.disabled).toBe(false); expect(button.textContent).toBe('Clipboard copy failed.'); settle(); await Promise.resolve(); expect(button.textContent).toBe('Clipboard copy failed.'); expect(effects).toEqual([]);
  });
  it.each(['read', 'audit', 'capture', 'execute'])('close/off A then reopen B preserves B while old %s completes', async stage => {
    mode = representation;
    for (const invalidation of ['close', 'off']) {
      gate = stage === 'audit' ? 'audit' : 'reply'; replyGate = stage === 'audit' ? '' : stage; entered = false; operations = []; seam.state.highRiskAuditLog = [];
      const before = nativeValue;
      if (stage === 'read') { mountPdfFormatterButton(document); document.getElementById('nsp-pdf-formatter-diff-btn')!.click(); }
      else { gate = ''; replyGate = ''; const apply = await launch(); gate = stage === 'audit' ? 'audit' : 'reply'; replyGate = stage === 'audit' ? '' : stage; apply.click(); }
      await vi.waitFor(() => expect(entered).toBe(true));
      if (invalidation === 'off') { seam.state.featureToggles['advanced-pdf-formatter-diff'] = false; for (const listener of [...seam.listeners]) listener({ featureToggles: {} }, 'local'); cleanupPdfFormatterDiff(document); seam.state.featureToggles['advanced-pdf-formatter-diff'] = true; }
      else if (stage === 'read') cleanupPdfFormatterDiff(document);
      else [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(button => button.textContent === 'Close')!.click();
      const applyB = await launch(), modalB = document.getElementById('nsp-pdf-formatter-diff-modal')!, textB = modalB.textContent, sourceB = nativeValue, readsB = completedReads;
      release!();
      if (stage === 'read') { await vi.waitFor(() => expect(completedReads).toBe(readsB + 1)); for (let tick = 0; tick < 12; tick++) await Promise.resolve(); }
      else await finished();
      expect(document.getElementById('nsp-pdf-formatter-diff-modal')).toBe(modalB); expect(modalB.textContent).toBe(textB); expect(applyB.disabled).toBe(false); expect(nativeValue).toBe(sourceB);
      if (stage !== 'execute') expect(nativeValue).toBe(before);
      else expect(seam.state.highRiskAuditLog[0].status).toBe('error');
      expect((document.getElementById('unrelated') as HTMLTextAreaElement).value).toBe('foreign');
      cleanupPdfFormatterDiff(document); gate = ''; replyGate = ''; entered = false; release = undefined;
    }
  });
  it.each(['Copy Formatted Code', 'Copy Diff'])('closing held %s before reopening B prevents resolve/reject publication into B', async label => {
    mode = representation;
    for (const outcome of ['resolve', 'reject']) {
      await launch(); let resolve!: () => void, reject!: (error: Error) => void;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: () => new Promise<void>((yes, no) => { resolve = yes; reject = no; }) } });
      const oldButton = [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(x => x.textContent === label)!;
      oldButton.click(); expect(oldButton.disabled).toBe(true);
      if (outcome === 'resolve') [...document.querySelectorAll<HTMLButtonElement>('#nsp-pdf-formatter-diff-modal button')].find(button => button.textContent === 'Close')!.click();
      else { seam.state.featureToggles['advanced-pdf-formatter-diff'] = false; for (const listener of [...seam.listeners]) listener({ featureToggles: {} }, 'local'); cleanupPdfFormatterDiff(document); seam.state.featureToggles['advanced-pdf-formatter-diff'] = true; }
      const applyB = await launch(), modalB = document.getElementById('nsp-pdf-formatter-diff-modal')!, textB = modalB.textContent;
      if (outcome === 'resolve') resolve(); else reject(Error('Late native clipboard rejection'));
      for (let tick = 0; tick < 12; tick++) await Promise.resolve();
      expect(document.getElementById('nsp-pdf-formatter-diff-modal')).toBe(modalB); expect(modalB.textContent).toBe(textB); expect(applyB.disabled).toBe(false); expect(effects).toEqual([]);
      expect([...modalB.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent === label)?.disabled).toBe(false); cleanupPdfFormatterDiff(document);
    }
  });
  it('copies only through the real modal ownerDocument window without a host or textarea fallback', async () => {
    mode = representation; await launch(); cleanupPdfFormatterDiff(document); const before = nativeValue, hostWrite = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: hostWrite } });
    const iframe = document.createElement('iframe'); document.body.append(iframe); const doc = iframe.contentDocument!, childWrite = vi.fn<(...args: [string]) => Promise<void>>().mockResolvedValue();
    Object.defineProperty(iframe.contentWindow!.navigator, 'clipboard', { configurable: true, value: { writeText: childWrite } });
    const modal = renderPdfDiffModal(doc, formatAdvancedPdfTemplate(before));
    for (const label of ['Copy Formatted Code', 'Copy Diff']) { const button = [...modal.querySelectorAll<HTMLButtonElement>('button')].find(x => x.textContent === label)!; button.click(); await vi.waitFor(() => expect(button.disabled).toBe(false)); expect(button.textContent).toBe('Copied to clipboard.'); }
    expect(childWrite).toHaveBeenCalledTimes(2); expect(hostWrite).not.toHaveBeenCalled(); expect(doc.querySelector('textarea')).toBeNull(); expect(effects).toEqual([]); expect(nativeValue).toBe(before); cleanupPdfFormatterDiff(doc); iframe.remove();
  });
});
