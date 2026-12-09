// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditStorageMutation } from '../src/core/messaging/audit-storage-mutations';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { isHighRiskAuditEntryV2, type HighRiskAuditEntryV2 } from '../src/core/storage/high-risk-audit';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { mountFormulaDebuggerButton, openFormulaDebuggerModal } from '../src/modules/saved-search-formula-debugger/module.entry';

const state = vi.hoisted(() => ({} as Record<string, unknown>));
const storage = vi.hoisted(() => ({
  get: vi.fn(async (keys?: string | string[]) => Object.fromEntries(
    (typeof keys === 'string' ? [keys] : keys ?? Object.keys(state)).map(key => [key, state[key]]))),
  set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(state, structuredClone(values)); }),
}));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'formula-boundary-fixture' }, storage: { local: storage } } }));
const URL = 'https://123456.app.netsuite.com/app/common/search/search.nl?id=79&e=T';
const fixtureWindow = window as unknown as import('happy-dom').Window;
let uninstall: (() => void) | undefined;
let uninstallFeature: (() => void) | undefined;
let seam: (mutation: AuditStorageMutation) => Promise<void>;
let calls: AuditStorageMutation[];
let release: (() => void) | undefined;

function controls(doc = document) {
  doc.body.innerHTML = '<span data-role-name="Administrator"></span><textarea name="formulatext" id="formulatext">native original</textarea>';
  return doc.querySelector<HTMLTextAreaElement>('#formulatext')!;
}
function apply(modal: HTMLElement) { return [...modal.querySelectorAll('button')].find(button => button.textContent?.includes('Apply to Field'))!; }
function edit(modal: HTMLElement, value = 'NVL({amount}, 0)') {
  const editor = modal.querySelector('textarea')!; editor.value = value; editor.dispatchEvent(new Event('input', { bubbles: true })); return editor;
}
function audits(): HighRiskAuditEntryV2[] { return (Array.isArray(state.highRiskAuditLog) ? state.highRiskAuditLog : []).filter(isHighRiskAuditEntryV2); }
function hold(kind: AuditStorageMutation['type']) {
  const previous = seam; const gate = new Promise<void>(resolve => { release = resolve; });
  seam = async mutation => { if (mutation.type === kind) await gate; await previous(mutation); };
}
function replaceRootPreservingChildren(doc: Document): HTMLElement {
  const priorRoot = doc.documentElement;
  const nextRoot = doc.createElement('html');
  for (const attribute of priorRoot.attributes) nextRoot.setAttribute(attribute.name, attribute.value);
  nextRoot.append(...priorRoot.childNodes);
  // happy-dom's replaceChild inserts first and rejects a second root. Use the
  // equivalent synchronous native removal/append before observer delivery.
  doc.removeChild(priorRoot);
  doc.appendChild(nextRoot);
  expect(doc.documentElement).not.toBe(priorRoot);
  return priorRoot;
}

describe('real Formula debugger Apply boundary', () => {
  beforeEach(() => {
    fixtureWindow.happyDOM.setURL(URL); document.title = 'Saved Search';
    for (const key of Object.keys(state)) delete state[key];
    state.featureToggles = { 'saved-search-formula-debugger': true };
    state.featureToggleMigrationVersion = 2;
    calls = []; release = undefined; storage.get.mockClear(); storage.set.mockClear();
    const executor = new AuditStorageMutationExecutor(storage);
    seam = mutation => executor.execute(mutation);
    uninstall = installLocalAuditStorageMutationExecutor(async mutation => { calls.push(mutation); await seam(mutation); });
    const featureExecutor = new FeatureStorageMutationExecutor(storage);
    uninstallFeature = installLocalFeatureStorageMutationExecutor(mutation => featureExecutor.execute(mutation));
  });
  afterEach(() => {
    release?.();
    document.querySelector<HTMLButtonElement>('#nsp-formula-debugger-modal button[aria-label="Close"]')?.click();
    uninstall?.(); uninstallFeature?.(); document.body.replaceChildren(); vi.restoreAllMocks();
  });

  it('keeps format and copy available without binding an unrelated textarea', () => {
    document.body.innerHTML = '<textarea name="memo">unrelated memo</textarea>';
    const button = mountFormulaDebuggerButton(document); document.body.append(button); button.click();
    const modal = document.getElementById('nsp-formula-debugger-modal')!;
    expect(apply(modal).disabled).toBe(true);
    expect(modal.textContent).toContain('unique');
    expect([...modal.querySelectorAll('button')].find(b => b.textContent?.includes('Format Formula'))?.disabled).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it('does not choose the first of two eligible native Formula controls', () => {
    controls(); document.body.insertAdjacentHTML('beforeend', '<textarea id="formulanumeric" name="formulanumeric">second</textarea>');
    const modal = openFormulaDebuggerModal(document, document.querySelector<HTMLTextAreaElement>('#formulatext'));
    expect(apply(modal).disabled).toBe(true); expect(calls).toHaveLength(0);
  });
  it('does not overwrite a newer native value since the panel opened', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    target.value = 'newer native edit'; apply(modal).click();
    await vi.waitFor(() => expect(modal.textContent).toContain('changed'));
    expect(target.value).toBe('newer native edit'); expect(calls).toHaveLength(0);
  });
  it('writes a complete real durable replacement audit before events, with no formula plaintext', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const events: string[] = [];
    for (const name of ['input', 'change']) target.addEventListener(name, () => { expect(audits()[0].status).toBe('intent-recorded'); events.push(name); });
    const submit = vi.fn(); document.addEventListener('submit', submit, { once: true });
    apply(modal).click();
    await vi.waitFor(() => expect(audits()[0]?.status).toBe('success'));
    expect(target.value).toBe('NVL({amount}, 0)'); expect(events).toEqual(['input', 'change']); expect(submit).not.toHaveBeenCalled();
    expect(audits()[0]).toMatchObject({ operation: 'formulaDraftReplace', featureId: 'saved-search-formula-debugger', riskLevel: 'write', role: 'Administrator' });
    expect(JSON.stringify(audits())).not.toContain('NVL({amount}'); expect(JSON.stringify(audits())).not.toContain('native original');
  });
  for (const change of ['close', 'disable', 'role', 'route', 'replacement', 'native', 'editor'] as const) {
    it(`blocks the next native mutation after held audit intent and ${change}`, async () => {
      const target = controls(); const scope = new LifecycleScope();
      const modal = openFormulaDebuggerModal(document, target, { url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) });
      edit(modal); hold('audit.append-high-risk-v2'); apply(modal).click();
      await vi.waitFor(() => expect(calls.some(c => c.type === 'audit.append-high-risk-v2')).toBe(true));
      expect(target.value).toBe('native original');
      if (change === 'close') [...modal.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Close')!.click();
      if (change === 'disable') { state.featureToggles = { 'saved-search-formula-debugger': false }; await scope.dispose(); }
      if (change === 'role') document.querySelector('[data-role-name]')!.setAttribute('data-role-name', 'Project Manager');
      if (change === 'route') fixtureWindow.happyDOM.setURL(`${URL}&other=1`);
      if (change === 'replacement') { const newer = target.cloneNode() as HTMLTextAreaElement; newer.value = 'replacement'; target.replaceWith(newer); }
      if (change === 'native') target.value = 'newer native edit';
      if (change === 'editor') edit(modal, 'newer editor draft');
      release!(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('blocked'));
      expect(target.value).toBe(change === 'native' ? 'newer native edit' : 'native original');
      if (change === 'editor') expect(modal.querySelector('textarea')!.value).toBe('newer editor draft');
      await scope.dispose();
    });
  }
  it('reads saved activation again after intent, even before lifecycle delivery', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    hold('audit.append-high-risk-v2'); apply(modal).click();
    await vi.waitFor(() => expect(calls).toHaveLength(1)); state.featureToggles = { 'saved-search-formula-debugger': false };
    release!(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('blocked')); expect(target.value).toBe('native original');
  });
  it('reports retained partial native effects when input dispatch throws, without dispatching change', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const dispatch = vi.spyOn(target, 'dispatchEvent').mockImplementationOnce(() => { throw new Error('native event failure'); });
    apply(modal).click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('error'));
    expect(target.value).toBe('NVL({amount}, 0)'); expect(dispatch).toHaveBeenCalledOnce();
    expect(modal.textContent).toContain('partial');
  });
  it('keeps a newer editor draft while terminal audit is pending and does not repeat native application', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const input = vi.fn(); target.addEventListener('input', input);
    hold('audit.transition-high-risk-v2'); apply(modal).click();
    await vi.waitFor(() => expect(calls.some(c => c.type === 'audit.transition-high-risk-v2')).toBe(true));
    expect(target.value).toBe('NVL({amount}, 0)'); expect(apply(modal).disabled).toBe(true);
    edit(modal, 'newer editor draft'); release!(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('success'));
    expect(modal.querySelector('textarea')!.value).toBe('newer editor draft'); expect(input).toHaveBeenCalledOnce();
  });
  it('exposes successful native replacement with pending audit finalization distinctly', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const previous = seam; seam = mutation => mutation.type === 'audit.transition-high-risk-v2' ? Promise.reject(new Error('audit finalization refused')) : previous(mutation);
    apply(modal).click(); await vi.waitFor(() => expect(modal.textContent).toContain('audit finalization'));
    expect(target.value).toBe('NVL({amount}, 0)'); expect(audits()[0].status).toBe('intent-recorded');
  });
  it('never mutates when the durable intent is refused', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const input = vi.fn(); target.addEventListener('input', input);
    seam = async () => { throw new Error('storage refused intent'); };
    apply(modal).click(); await vi.waitFor(() => expect(modal.textContent).toContain('intent could not be stored'));
    expect(target.value).toBe('native original'); expect(input).not.toHaveBeenCalled(); expect(audits()).toHaveLength(0);
  });
  it('does not dispatch change after a native input listener makes a newer edit', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    target.addEventListener('input', () => { target.value = 'native listener edit'; });
    const change = vi.fn(); target.addEventListener('change', change);
    apply(modal).click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('error'));
    expect(target.value).toBe('native listener edit'); expect(change).not.toHaveBeenCalled(); expect(modal.textContent).toContain('partial');
    expect(audits()[0].resultPreview).toContain('retained replacement=false');
  });
  it('does not dispatch change when input revokes the current lifecycle', async () => {
    const target = controls(); const scope = new LifecycleScope();
    const modal = openFormulaDebuggerModal(document, target, { url: URL, scope, uiAdapter: resolveNetSuiteUiAdapter(document) }); edit(modal);
    target.addEventListener('input', () => { void scope.dispose(); });
    const change = vi.fn(); target.addEventListener('change', change);
    apply(modal).click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('error'));
    expect(change).not.toHaveBeenCalled(); expect(target.value).toBe('NVL({amount}, 0)'); expect(modal.isConnected).toBe(false);
  });
  it('retains deliberately empty replacement text as an unsaved draft', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal, ''); apply(modal).click();
    await vi.waitFor(() => expect(audits()[0]?.status).toBe('success')); expect(target.value).toBe('');
  });
  it('locks duplicate Apply while intent is held and preserves all input/change counts', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal); hold('audit.append-high-risk-v2');
    const input = vi.fn(); target.addEventListener('input', input); apply(modal).click();
    await vi.waitFor(() => expect(calls).toHaveLength(1)); apply(modal).click(); expect(calls).toHaveLength(1);
    release!(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('success')); expect(input).toHaveBeenCalledOnce();
  });
  it('does not announce a currently retained result when a newer native value arrives during terminal audit', async () => {
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal); hold('audit.transition-high-risk-v2');
    apply(modal).click(); await vi.waitFor(() => expect(calls.some(c => c.type === 'audit.transition-high-risk-v2')).toBe(true));
    target.value = 'newer native during final audit'; release!();
    await vi.waitFor(() => expect(audits()[0]?.status).toBe('success'));
    expect(target.value).toBe('newer native during final audit');
    await vi.waitFor(() => expect(modal.textContent).toContain('newer draft was preserved'));
  });
  it.each(['form', 'cell'] as const)('does not retain a Results result when its %s changes during terminal audit', async (kind) => {
    document.body.innerHTML = '<form id="returnfields_form"><table id="returnfields_splits"><tbody><tr><td><input id="rfformula" name="rfformula" value="native original"></td><td></td></tr></tbody></table></form>';
    const target = document.querySelector<HTMLInputElement>('#rfformula')!;
    const modal = openFormulaDebuggerModal(document, target); edit(modal);
    expect(apply(modal).disabled).toBe(false);
    hold('audit.transition-high-risk-v2');
    apply(modal).click(); await vi.waitFor(() => expect(calls.some(c => c.type === 'audit.transition-high-risk-v2')).toBe(true));
    if (kind === 'form') {
      const oldOwner = target.form!;
      const nextOwner = document.createElement('form'); nextOwner.id = oldOwner.id;
      oldOwner.replaceWith(nextOwner); nextOwner.append(oldOwner.querySelector('table')!);
    } else target.closest('tr')!.cells[1].append(target);
    release!();
    await vi.waitFor(() => expect(audits()[0]?.status).toBe('success'));
    await vi.waitFor(() => expect(modal.textContent).toContain('newer draft was preserved'));
    expect(target.value).toBe('NVL({amount}, 0)');
  });
  for (const condition of ['hidden', 'readonly', 'disabled', 'owned', 'misleading-id', 'unbounded', 'wrong-page'] as const) {
    it(`leaves Apply unavailable for ${condition} native evidence`, () => {
      const target = controls();
      if (condition === 'hidden') {
        const ancestor = document.createElement('div'); target.replaceWith(ancestor); ancestor.append(target);
        ancestor.style.display = 'none';
      }
      if (condition === 'readonly') target.readOnly = true;
      if (condition === 'disabled') target.disabled = true;
      if (condition === 'owned') { const own = document.createElement('section'); own.dataset.nspWorkbench = 'true'; target.replaceWith(own); own.append(target); }
      if (condition === 'misleading-id') { target.id = 'memo_formula_notes'; target.name = 'memo_formula_notes'; }
      if (condition === 'unbounded') target.value = 'x'.repeat(100_001);
      if (condition === 'wrong-page') fixtureWindow.happyDOM.setURL('https://123456.app.netsuite.com/app/center/card.nl');
      const modal = openFormulaDebuggerModal(document, target); expect(apply(modal).disabled).toBe(true); expect(calls).toHaveLength(0);
    });
  }
  for (const action of ['normal', 'replace-frame'] as const) {
    it(`uses the real iframe adapter and ${action === 'normal' ? 'mutates only its native draft' : 'invalidates held Apply on frame replacement'}`, async () => {
      const hostUrl = 'https://123456.app.netsuite.com/app/center/card.nl'; fixtureWindow.happyDOM.setURL(hostUrl);
      document.body.innerHTML = '<h1>Next shell</h1><textarea id="formula">host draft</textarea><iframe id="classicIframe"></iframe>';
      document.body.dataset.pageTheme = 'next'; const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
      frame.setAttribute('src', URL); const embedded = frame.contentDocument!;
      Object.defineProperty(embedded, 'location', { configurable: true, value: new globalThis.URL(URL) });
      const target = controls(embedded); const adapter = resolveNetSuiteUiAdapter(document);
      expect(adapter.contentDocument).toBe(embedded); const scope = new LifecycleScope();
      const modal = openFormulaDebuggerModal(embedded, target, { url: hostUrl, scope, uiAdapter: adapter }); edit(modal);
      if (action === 'replace-frame') hold('audit.append-high-risk-v2');
      apply(modal).click();
      if (action === 'replace-frame') {
        await vi.waitFor(() => expect(calls).toHaveLength(1));
        const nativeWrite = vi.spyOn(target, 'value', 'set');
        const freshFrame = document.createElement('iframe'); freshFrame.id = 'classicIframe'; freshFrame.setAttribute('src', URL); frame.replaceWith(freshFrame);
        Object.defineProperty(freshFrame.contentDocument!, 'location', { configurable: true, value: new globalThis.URL(URL) });
        const freshTarget = controls(freshFrame.contentDocument!); freshTarget.value = 'new iframe draft';
        // happy-dom destroys the detached frame's native control state itself.
        // Capture after native teardown, then prove no late setter from Apply.
        const disposedValue = target.value; const teardownWrites = nativeWrite.mock.calls.length; release!();
        await vi.waitFor(() => expect(audits()[0]?.status).toBe('blocked'));
        expect(target.value).toBe(disposedValue); expect(nativeWrite).toHaveBeenCalledTimes(teardownWrites);
        expect(freshTarget.value).toBe('new iframe draft');
      } else { await vi.waitFor(() => expect(audits()[0]?.status).toBe('success')); expect(target.value).toBe('NVL({amount}, 0)'); }
      expect(document.querySelector<HTMLTextAreaElement>('#formula')!.value).toBe('host draft');
      await scope.dispose(); delete document.body.dataset.pageTheme;
    });
  }
  for (const surface of ['same-document', 'iframe-content'] as const) {
    it(`blocks held Apply after ${surface} root replacement while the same target and modal remain connected`, async () => {
      let doc = document;
      let pageUrl = URL;
      if (surface === 'iframe-content') {
        pageUrl = 'https://123456.app.netsuite.com/app/center/card.nl'; fixtureWindow.happyDOM.setURL(pageUrl);
        document.body.innerHTML = '<h1>Next shell</h1><iframe id="classicIframe"></iframe>';
        document.body.dataset.pageTheme = 'next';
        const frame = document.querySelector<HTMLIFrameElement>('#classicIframe')!; frame.setAttribute('src', URL);
        doc = frame.contentDocument!; Object.defineProperty(doc, 'location', { configurable: true, value: new globalThis.URL(URL) });
      }
      const target = controls(doc); const scope = new LifecycleScope(); const adapter = resolveNetSuiteUiAdapter(document);
      expect(doc.location.href).toBe(URL);
      expect(adapter.contentDocument).toBe(doc);
      const modal = openFormulaDebuggerModal(doc, target, { url: pageUrl, scope, uiAdapter: adapter }); edit(modal);
      expect(apply(modal).disabled, modal.textContent ?? '').toBe(false);
      hold('audit.append-high-risk-v2'); apply(modal).click(); await vi.waitFor(() => expect(calls).toHaveLength(1));
      const setter = vi.spyOn(target, 'value', 'set'); const input = vi.fn(); const change = vi.fn();
      target.addEventListener('input', input); target.addEventListener('change', change);
      replaceRootPreservingChildren(doc);
      expect(target.isConnected).toBe(true); expect(modal.isConnected).toBe(true);
      expect(target.ownerDocument).toBe(doc); expect(target.value).toBe('native original');
      if (surface === 'iframe-content') expect(document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument).toBe(doc);
      release!(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('blocked'));
      expect(setter).not.toHaveBeenCalled(); expect(input).not.toHaveBeenCalled(); expect(change).not.toHaveBeenCalled();
      expect(audits()[0]?.status).toBe('blocked'); expect(target.value).toBe('native original');
      await scope.dispose(); delete document.body.dataset.pageTheme;
    });
  }
  it('does not adopt a new native root in a previously opened panel before Apply', async () => {
    expect(document.location.href).toBe(URL);
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const button = apply(modal); const setter = vi.spyOn(target, 'value', 'set');
    replaceRootPreservingChildren(document);
    expect(target.isConnected).toBe(true); expect(modal.isConnected).toBe(true);
    button.click(); await Promise.resolve();
    expect(calls).toHaveLength(0); expect(setter).not.toHaveBeenCalled(); expect(target.value).toBe('native original');
    expect(modal.isConnected).toBe(false);
  });
  it('stops change after the native input event replaces the root while preserving the same control', async () => {
    expect(document.location.href).toBe(URL);
    const target = controls(); const modal = openFormulaDebuggerModal(document, target); edit(modal);
    const change = vi.fn(); target.addEventListener('change', change);
    target.addEventListener('input', () => {
      replaceRootPreservingChildren(document);
      expect(target.isConnected).toBe(true); expect(modal.isConnected).toBe(true);
    });
    apply(modal).click(); await vi.waitFor(() => expect(audits()[0]?.status).toBe('error'));
    expect(change).not.toHaveBeenCalled(); expect(target.value).toBe('NVL({amount}, 0)');
    expect(audits()[0].resultPreview).toContain('partial native effects'); expect(modal.isConnected).toBe(false);
  });
});
