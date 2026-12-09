// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditStorageMutationExecutor } from '../src/core/storage/audit-storage-background';
import { installLocalAuditStorageMutationExecutor } from '../src/core/storage/audit-storage-client';
import { FeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-background';
import { installLocalFeatureStorageMutationExecutor } from '../src/core/storage/feature-storage-client';
import { claimOverlay, OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { LifecycleScope } from '../src/platform/contracts';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import definition from '../src/modules/saved-search-formula-debugger/module.definition';
import {
  formatFormula,
  validateFormulaSyntax,
} from '../src/modules/saved-search-formula-debugger/formula-validator';
import {
  mountFormulaDebuggerButton,
  openFormulaDebuggerModal,
} from '../src/modules/saved-search-formula-debugger/module.entry';

const storageState = vi.hoisted(() => ({} as Record<string, unknown>));
const storage = vi.hoisted(() => ({
  get: async (keys?: string | string[]) => Object.fromEntries((typeof keys === 'string' ? [keys] : keys ?? Object.keys(storageState)).map(key => [key, storageState[key]])),
  set: async (values: Record<string, unknown>) => { Object.assign(storageState, structuredClone(values)); },
}));
vi.mock('wxt/browser', () => ({ browser: { runtime: { id: 'formula-ui-fixture' }, storage: { local: storage } } }));
let removeAudit: (() => void) | undefined;
let removeFeatures: (() => void) | undefined;

describe('saved-search-formula-debugger validator', () => {
  it('validates simple balanced formula successfully', () => {
    const res = validateFormulaSyntax("NVL({amount}, 0) - NVL({taxamount}, 0)");
    expect(res.isValid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.fields).toEqual(['amount', 'taxamount']);
    expect(res.functionsUsed).toContain('NVL');
  });

  it('detects unclosed parentheses', () => {
    const res = validateFormulaSyntax("NVL({amount}, 0");
    expect(res.isValid).toBe(false);
    expect(res.errors[0]).toContain('Missing 1 closing parenthesis');
  });

  it('detects unclosed quotes', () => {
    const res = validateFormulaSyntax("CASE WHEN {status} = 'Closed THEN 1 ELSE 0 END");
    expect(res.isValid).toBe(false);
    expect(res.errors).toEqual(expect.arrayContaining([expect.stringContaining('Unbalanced single quote')]));
  });

  it('detects unclosed field braces', () => {
    const res = validateFormulaSyntax("NVL({amount, 0)");
    expect(res.isValid).toBe(false);
    expect(res.errors).toEqual(expect.arrayContaining([expect.stringContaining('Unclosed field brace')]));
  });

  it('detects mismatched CASE and END clauses', () => {
    const res = validateFormulaSyntax("CASE WHEN {amount} > 10 THEN 'High' ELSE 'Low'");
    expect(res.isValid).toBe(false);
    expect(res.errors).toEqual(expect.arrayContaining([expect.stringContaining('Mismatched CASE/END')]));
  });

  it('formats CASE statements with indentation', () => {
    const raw = "case when {status} = 'Open' then 'Pending' else 'Done' end";
    const formatted = formatFormula(raw);
    expect(formatted).toContain('CASE');
    expect(formatted).toContain('  WHEN');
    expect(formatted).toContain('  ELSE');
    expect(formatted).toContain('END');
  });
});

describe('saved-search-formula-debugger UI & lifecycle', () => {
  beforeEach(() => {
    (window as any).happyDOM.setURL('https://123456.app.netsuite.com/app/common/search/search.nl');
    for (const key of Object.keys(storageState)) delete storageState[key];
    storageState.featureToggles = { 'saved-search-formula-debugger': true }; storageState.featureToggleMigrationVersion = 2;
    const audit = new AuditStorageMutationExecutor(storage); const features = new FeatureStorageMutationExecutor(storage);
    removeAudit = installLocalAuditStorageMutationExecutor(mutation => audit.execute(mutation));
    removeFeatures = installLocalFeatureStorageMutationExecutor(mutation => features.execute(mutation));
  });
  afterEach(() => { removeAudit?.(); removeFeatures?.(); document.body.replaceChildren(); vi.restoreAllMocks(); });
  function resultsFormula() {
    document.body.innerHTML = '<form id="returnfields_form" name="returnfields_form"></form><table id="returnfields_splits"><tbody><tr><td><input type="text" id="rfformula" name="rfformula" form="returnfields_form"></td></tr></tbody></table>';
    const field = document.querySelector<HTMLInputElement>('#rfformula')!;
    // Model the actual form owner without relying on happy-dom form= support.
    document.querySelector('form')!.append(document.querySelector('table')!);
    field.value = 'NVL({quantityonhand},0)';
    return field;
  }

  it('binds the mounted Results Formula input and applies through the real audited replacement', async () => {
    const field = resultsFormula();
    const modal = openFormulaDebuggerModal(document);
    const editor = modal.querySelector('textarea')!;
    expect(editor.value).toBe(field.value);
    editor.value = 'NVL({quantityonhand},0)+0';
    const apply = [...modal.querySelectorAll('button')].find(b => b.textContent?.includes('Apply to Field'))!;
    expect(apply.disabled).toBe(false);
    apply.click();
    await vi.waitFor(() => expect(field.value).toBe(editor.value));
  });

  it.each(['cached', 'wrong-owner', 'hidden', 'ambiguous'] as const)('does not bind a %s Results Formula input', (kind) => {
    const field = resultsFormula();
    if (kind === 'cached') field.form!.append(field);
    if (kind === 'wrong-owner') field.form!.id = 'other_form';
    if (kind === 'hidden') field.style.display = 'none';
    if (kind === 'ambiguous') document.body.insertAdjacentHTML('beforeend', '<textarea id="formula">other</textarea>');
    const modal = openFormulaDebuggerModal(document);
    const apply = [...modal.querySelectorAll('button')].find(b => b.textContent?.includes('Apply to Field'))!;
    expect(apply.disabled).toBe(true);
    expect(field.value).toBe('NVL({quantityonhand},0)');
  });

  it('refuses a Results Formula after its owning form is replaced', async () => {
    const field = resultsFormula();
    const modal = openFormulaDebuggerModal(document);
    expect(modal.querySelector('textarea')!.value).toBe(field.value);
    const oldOwner = field.form!;
    const replacement = document.createElement('form');
    replacement.id = 'returnfields_form'; replacement.name = 'returnfields_form';
    oldOwner.replaceWith(replacement);
    replacement.append(oldOwner.querySelector('table')!);
    modal.querySelector('textarea')!.value = 'NVL({quantityonhand},0)+0';
    [...modal.querySelectorAll('button')].find(b => b.textContent?.includes('Apply to Field'))!.click();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(field.value).toBe('NVL({quantityonhand},0)');
  });
  it('Apply cannot write into a replaced native formula control', () => {
    document.body.innerHTML = '<textarea id="formula">native A</textarea>';
    const target = document.querySelector<HTMLTextAreaElement>('#formula')!;
    const modal = openFormulaDebuggerModal(document, target);
    const replacement = document.createElement('textarea'); replacement.id = 'formula'; replacement.value = 'native B'; target.replaceWith(replacement);
    modal.querySelector('textarea')!.value = 'replacement attempt';
    [...modal.querySelectorAll('button')].find(button => button.textContent?.includes('Apply to Field'))!.click();
    expect(target.value).toBe('native A'); expect(replacement.value).toBe('native B');
  });
  it('pending clipboard feedback cannot mutate a reopened modal or confirm changed text', async () => {
    let resolve!: () => void;
    const clipboard = vi.spyOn(navigator.clipboard, 'writeText').mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
    const a = openFormulaDebuggerModal(document);
    const oldCopy = [...a.querySelectorAll('button')].find(button => button.textContent?.includes('Copy Formula'))!;
    a.querySelector('textarea')!.value = 'captured formula'; oldCopy.click();
    expect(clipboard).toHaveBeenCalledWith('captured formula'); expect(a.textContent).not.toContain('Copied!');
    const b = openFormulaDebuggerModal(document); resolve(); await Promise.resolve(); await Promise.resolve();
    expect(b.textContent).not.toContain('Copied!'); expect(oldCopy.textContent).toContain('Copy Formula');
    expect(b.closest('[data-nsp-overlay-owner="saved-search-formula-debugger"]')).not.toBeNull();
  });
  it('clipboard rejection is visible and never says Copied', async () => {
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Denied'));
    const modal = openFormulaDebuggerModal(document);
    [...modal.querySelectorAll('button')].find(button => button.textContent?.includes('Copy Formula'))!.click();
    await vi.waitFor(() => expect(modal.querySelector('[role="status"]')?.textContent).toContain('failed'));
    expect(modal.textContent).not.toContain('Copied!');
  });
  it('owns a managed modal lease and closing old UI preserves a reopened modal and another overlay', () => {
    const doc = document.implementation.createHTMLDocument('Formula owner');
    const other = claimOverlay({ document: doc, owner: 'other-formula-fixture', slot: 'test', layer: OVERLAY_LAYER.panel });
    const a = openFormulaDebuggerModal(doc);
    const oldClose = [...a.querySelectorAll('button')].find(button => button.title === 'Close' || button.getAttribute('aria-label') === 'Close')!;
    const b = openFormulaDebuggerModal(doc);
    expect(doc.querySelector('[data-nsp-overlay-owner="saved-search-formula-debugger"]')).not.toBeNull();
    oldClose.click(); expect(b.isConnected).toBe(true); expect(other.host.isConnected).toBe(true); other.release();
  });
  it('mounts button with SVG function icon and opens modal', () => {
    const doc = document.implementation.createHTMLDocument('Search Host');
    const btn = mountFormulaDebuggerButton(doc);
    doc.body.append(btn);

    expect(btn.id).toBe('nsp-formula-debugger-btn');
    expect(btn.querySelector('svg[data-nsp-icon="function"]')).not.toBeNull();

    // Clicking button opens modal
    btn.click();
    const modal = doc.getElementById('nsp-formula-debugger-modal');
    expect(modal).not.toBeNull();

    // Clicking again toggles off
    btn.click();
    expect(doc.getElementById('nsp-formula-debugger-modal')).toBeNull();
  });

  it('formats formula and applies to an eligible native target after durable audit', async () => {
    const doc = document;
    const targetInput = doc.createElement('textarea');
    targetInput.id = 'formulatext'; targetInput.name = 'formulatext';
    targetInput.value = "case when 1=1 then 'yes' else 'no' end";
    doc.body.append(targetInput);

    const modal = openFormulaDebuggerModal(doc, targetInput);

    const textarea = modal.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe(targetInput.value);

    // Click format
    const buttons = Array.from(modal.querySelectorAll('button'));
    const formatBtn = buttons.find((b) => b.textContent?.includes('Format Formula'));
    expect(formatBtn).toBeDefined();
    formatBtn?.click();
    expect(textarea.value).toContain('CASE');

    // Click apply
    const applyBtn = buttons.find((b) => b.textContent?.includes('Apply to Field'));
    expect(applyBtn).toBeDefined();
    applyBtn?.click();
    await vi.waitFor(() => expect(targetInput.value).toBe(textarea.value));
  });

  it('disposes cleanly in lifecycle context (zero leakage)', async () => {
    const entry = await definition.loaders.content!();
    const scope = new LifecycleScope();
    const doc = document.implementation.createHTMLDocument('NetSuite Search');
    doc.location.href = 'https://123456.app.netsuite.com/app/common/search/search.nl';

    await entry.onPageLoad?.({
      url: doc.location.href,
      scope,
      uiAdapter: resolveNetSuiteUiAdapter(doc),
    });

    expect(doc.getElementById('nsp-formula-debugger-btn')).not.toBeNull();

    // Open modal
    doc.getElementById('nsp-formula-debugger-btn')?.click();
    expect(doc.getElementById('nsp-formula-debugger-modal')).not.toBeNull();

    // Dispose
    await scope.dispose();
    expect(doc.getElementById('nsp-formula-debugger-btn')).toBeNull();
    expect(doc.getElementById('nsp-formula-debugger-modal')).toBeNull();
    expect(scope.disposed).toBe(true);
  });
});
