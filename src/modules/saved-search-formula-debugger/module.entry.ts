import { defineLifecycle } from '../../platform/contracts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { createRedwoodButton } from '../../core/ui-kit/redwood-primitives';
import type { FeatureContext } from '../../core/feature-contract';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { claimOverlay, OVERLAY_LAYER } from '../../core/ui-kit/overlay-layer-manager';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { buildFeatureExclusionContext } from '../../core/storage/feature-exclusions';
import { findUniqueFormulaDraftTarget, runAuditedFormulaDraftReplacement } from '../../core/write/formula-draft-replacement';
import { t } from '../../ui/i18n';
import {
  formatFormula,
  validateFormulaSyntax,
  type FormulaValidationResult,
} from './formula-validator';

const BUTTON_ID = 'nsp-formula-debugger-btn';
const MODAL_ID = 'nsp-formula-debugger-modal';
const modals = new WeakMap<Document, { dispose(): void; context?: FeatureContext; activation?: object }>();
const triggers = new WeakMap<Document, { button: HTMLElement; context?: FeatureContext; dispose(): void }>();

export function isSearchOrCustomFieldPage(urlLike = location.href): boolean {
  try {
    const url = new URL(urlLike);
    const path = url.pathname.toLowerCase();
    return (
      path.includes('/search.nl') ||
      path.includes('/entitycustfield.nl') ||
      path.includes('/itemcustfield.nl') ||
      path.includes('/customfield.nl') ||
      path.includes('/card.nl') ||
      path.includes('/center/')
    );
  } catch {
    return false;
  }
}

export function openFormulaDebuggerModal(doc: Document = document, targetInput?: HTMLTextAreaElement | HTMLInputElement | null, context?: FeatureContext, activation?: object): HTMLElement {
  modals.get(doc)?.dispose();
  let disposed = false;
  let copySequence = 0;
  let editorRevision = 0;
  let applying = false;
  let auditUnresolved = false;
  const targetUrl = doc.location?.href || context?.url || location.href;
  const uniqueTarget = findUniqueFormulaDraftTarget(doc, targetUrl);
  targetInput = targetInput === undefined ? uniqueTarget : targetInput === uniqueTarget ? targetInput : undefined;
  let expectedNativeValue = targetInput?.value;
  const openedFormOwner = targetInput?.form;
  const openedResultsCell = targetInput?.id === 'rfformula' ? targetInput.closest('td') : null;
  const openedRole = buildFeatureExclusionContext(targetUrl, doc).role;
  // URL/control identity can survive replacing <html>. Retain the native,
  // adapter-host and frame-owner roots; an old action never adopts a new root.
  const documentRoots = new Map<Document, HTMLElement>();
  let rootsAvailable = true;
  try {
    const remember = (document: Document): void => { documentRoots.set(document, document.documentElement); };
    remember(doc);
    const hostDocument = context?.uiAdapter?.hostDocument ?? context?.pageContext?.hostDocument;
    if (hostDocument) remember(hostDocument);
    let ancestor = doc;
    const visited = new Set<Document>();
    while (ancestor.defaultView?.frameElement) {
      if (visited.has(ancestor) || visited.size >= 32) { rootsAvailable = false; break; }
      visited.add(ancestor);
      ancestor = ancestor.defaultView.frameElement.ownerDocument;
      remember(ancestor);
    }
  } catch { rootsAvailable = false; }
  const timers = new Set<number>();
  const ownerWindow = doc.defaultView ?? window;
  let session: ReturnType<typeof createInspectionPanelSession>;
  const owner = { context, activation, dispose() {
    if (disposed) return;
    disposed = true;
    timers.forEach(timer => ownerWindow.clearTimeout(timer)); timers.clear();
    session?.dispose(); overlay.release(); modal.remove();
    if (modals.get(doc) === owner) modals.delete(doc);
  } };
  const overlay = claimOverlay({ document: doc, owner: 'saved-search-formula-debugger', slot: 'modal', layer: OVERLAY_LAYER.modal, onRequestClose: owner.dispose });

  const modal = doc.createElement('div');
  modal.id = MODAL_ID;
  modal.style.cssText = `
    position: fixed;
    top: 70px;
    right: 24px;
    width: 580px;
    max-width: calc(100vw - 48px);
    max-height: calc(100vh - 100px);
    background: #ffffff;
    border: 1px solid #d1d5db;
    border-radius: 8px;
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.16);
    z-index: 87;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    color: #1f2937;
  `;

  // Header
  const header = doc.createElement('div');
  header.style.cssText = `
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: #f8fafc;
    border-bottom: 1px solid #e2e8f0;
  `;

  const titleWrap = doc.createElement('div');
  titleWrap.style.cssText = 'display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 14px;';
  titleWrap.append(
    createSvgIcon(doc, 'function', { size: 18 }),
    doc.createTextNode('Saved Search Formula Debugger')
  );

  const closeBtn = createRedwoodButton(doc, {
    label: 'Close',
    icon: 'close',
    iconOnly: true,
    variant: 'ghost',
  });
  closeBtn.addEventListener('click', owner.dispose);

  header.append(titleWrap, closeBtn);

  // Body
  const body = doc.createElement('div');
  body.style.cssText = 'padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px;';

  // Presets
  const presetsRow = doc.createElement('div');
  presetsRow.style.cssText = 'display: flex; align-items: center; gap: 8px; font-size: 12px; color: #6b7280; flex-wrap: wrap;';
  presetsRow.append(doc.createTextNode('Presets:'));

  const pCase = createRedwoodButton(doc, { label: 'CASE Statement', variant: 'secondary' });
  pCase.style.padding = '3px 8px';
  pCase.style.fontSize = '11px';

  const pNvl = createRedwoodButton(doc, { label: 'NVL Math', variant: 'secondary' });
  pNvl.style.padding = '3px 8px';
  pNvl.style.fontSize = '11px';

  const pDate = createRedwoodButton(doc, { label: 'TO_CHAR Date', variant: 'secondary' });
  pDate.style.padding = '3px 8px';
  pDate.style.fontSize = '11px';

  presetsRow.append(pCase, pNvl, pDate);

  // Textarea
  const textarea = doc.createElement('textarea');
  textarea.placeholder = 'Type or paste a Saved Search formula here (e.g. CASE WHEN {status} = \'Closed\' THEN 1 ELSE 0 END)...';
  textarea.style.cssText = `
    width: 100%;
    height: 120px;
    box-sizing: border-box;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 12px;
    line-height: 1.4;
    padding: 8px;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    resize: vertical;
    outline: none;
    color: #0f172a;
    background: #fdfdfd;
  `;

  // Pre-fill with target input or sample
  if (targetInput) {
    textarea.value = targetInput.value;
  } else {
    textarea.value = "CASE WHEN {status} = 'Closed' AND {amount} > 1000 THEN 'High Value Closed' ELSE 'Standard' END";
  }

  // Action Bar
  const actionsBar = doc.createElement('div');
  actionsBar.style.cssText = 'display: flex; align-items: center; gap: 8px; flex-wrap: wrap;';

  const formatBtn = createRedwoodButton(doc, {
    label: 'Format Formula',
    icon: 'sparkles',
    variant: 'secondary',
  });

  const applyBtn = createRedwoodButton(doc, {
    label: 'Apply to Field',
    icon: 'check',
    variant: 'primary',
  });

  const copyBtn = createRedwoodButton(doc, {
    label: 'Copy Formula',
    icon: 'copy',
    variant: 'secondary',
  });

  actionsBar.append(formatBtn, applyBtn, copyBtn);
  const copyStatus = doc.createElement('span');
  copyStatus.setAttribute('role', 'status'); copyStatus.setAttribute('aria-live', 'polite');
  actionsBar.append(copyStatus);
  const applyStatus = doc.createElement('div');
  applyStatus.setAttribute('role', 'status'); applyStatus.setAttribute('aria-live', 'polite');
  applyStatus.dataset.nspFormulaApplyStatus = 'true';
  const noTarget = t('formulaDebuggerNoUniqueTarget', 'Apply is unavailable: no unique eligible native Formula field is bound. Formatting and copy remain available.');
  applyBtn.disabled = !targetInput;
  if (!targetInput) applyStatus.textContent = noTarget;
  actionsBar.append(applyStatus);
  const current = () => {
    if (disposed || modals.get(doc) !== owner) return false;
    try {
      if (!rootsAvailable || [...documentRoots].some(([document, root]) => document.documentElement !== root || !root?.isConnected)) {
        owner.dispose(); return false;
      }
      return session.isCurrent() && !context?.scope?.signal.aborted
        && (!activation || triggers.get(doc) === activation)
        && buildFeatureExclusionContext(targetUrl, doc).role === openedRole;
    } catch { owner.dispose(); return false; }
  };
  const reset = (button: HTMLButtonElement, label: string) => timers.add(ownerWindow.setTimeout(() => { if (current()) button.textContent = label; }, 1500));

  // Status & Diagnostics Container
  const diagContainer = doc.createElement('div');
  diagContainer.style.cssText = 'display: flex; flex-direction: column; gap: 10px; border-top: 1px solid #e2e8f0; padding-top: 12px;';

  function renderDiagnostics(res: FormulaValidationResult) {
    diagContainer.replaceChildren();

    // Validity Banner
    const banner = doc.createElement('div');
    banner.style.cssText = `
      padding: 8px 12px;
      border-radius: 6px;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      ${res.isValid ? 'background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0;' : 'background: #fef2f2; color: #991b1b; border: 1px solid #fecaca;'}
    `;
    banner.append(
      createSvgIcon(doc, res.isValid ? 'check' : 'warning', { size: 16 }),
      doc.createTextNode(res.isValid ? 'Valid Formula Syntax: All parentheses, braces and CASE clauses match.' : 'Syntax Error Detected')
    );
    diagContainer.append(banner);

    // Errors List
    if (!res.isValid && res.errors.length > 0) {
      const errBox = doc.createElement('div');
      errBox.style.cssText = 'display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #b91c1c;';
      for (const err of res.errors) {
        const row = doc.createElement('div');
        row.style.cssText = 'padding: 4px 8px; background: #fff5f5; border-radius: 4px; border-left: 3px solid #ef4444;';
        row.textContent = `• ${err}`;
        errBox.append(row);
      }
      diagContainer.append(errBox);
    }

    // Warnings List
    if (res.warnings.length > 0) {
      const warnBox = doc.createElement('div');
      warnBox.style.cssText = 'display: flex; flex-direction: column; gap: 4px; font-size: 11px; color: #92400e;';
      for (const w of res.warnings) {
        const row = doc.createElement('div');
        row.style.cssText = 'padding: 4px 8px; background: #fffbeb; border-radius: 4px; border-left: 3px solid #f59e0b;';
        row.textContent = `• ${w}`;
        warnBox.append(row);
      }
      diagContainer.append(warnBox);
    }

    // Referenced Fields
    const fieldsRow = doc.createElement('div');
    fieldsRow.style.cssText = 'display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11px;';
    fieldsRow.append(doc.createTextNode(`Referenced Fields (${res.fields.length}):`));
    if (res.fields.length === 0) {
      const nof = doc.createElement('span');
      nof.style.cssText = 'color: #9ca3af; font-style: italic;';
      nof.textContent = 'None';
      fieldsRow.append(nof);
    } else {
      for (const f of res.fields) {
        const badge = doc.createElement('span');
        badge.style.cssText = 'padding: 2px 6px; background: #e0f2fe; color: #0369a1; border-radius: 4px; font-weight: 600;';
        badge.textContent = `{${f}}`;
        fieldsRow.append(badge);
      }
    }
    diagContainer.append(fieldsRow);

    // Functions Used
    if (res.functionsUsed.length > 0) {
      const fnsRow = doc.createElement('div');
      fnsRow.style.cssText = 'display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11px;';
      fnsRow.append(doc.createTextNode(`Functions: `));
      for (const fn of res.functionsUsed) {
        const badge = doc.createElement('span');
        badge.style.cssText = 'padding: 2px 6px; background: #f3e8ff; color: #7e22ce; border-radius: 4px; font-weight: 600;';
        badge.textContent = `${fn}()`;
        fnsRow.append(badge);
      }
      diagContainer.append(fnsRow);
    }
  }

  // Initial render
  renderDiagnostics(validateFormulaSyntax(textarea.value));

  // Event Listeners
  textarea.addEventListener('input', () => {
    if (!current()) return;
    editorRevision++;
    renderDiagnostics(validateFormulaSyntax(textarea.value));
  });

  pCase.addEventListener('click', () => {
    if (!current()) return;
    editorRevision++;
    textarea.value = "CASE WHEN {status} = 'Closed' AND {amount} > 1000 THEN 'High Value Closed' ELSE 'Standard' END";
    renderDiagnostics(validateFormulaSyntax(textarea.value));
  });

  pNvl.addEventListener('click', () => {
    if (!current()) return;
    editorRevision++;
    textarea.value = "NVL({amount}, 0) - NVL({taxamount}, 0)";
    renderDiagnostics(validateFormulaSyntax(textarea.value));
  });

  pDate.addEventListener('click', () => {
    if (!current()) return;
    editorRevision++;
    textarea.value = "TO_CHAR({trandate}, 'YYYY-MM')";
    renderDiagnostics(validateFormulaSyntax(textarea.value));
  });

  formatBtn.addEventListener('click', () => {
    if (!current()) return;
    editorRevision++;
    textarea.value = formatFormula(textarea.value);
    renderDiagnostics(validateFormulaSyntax(textarea.value));
  });

  applyBtn.addEventListener('click', async () => {
    if (!current() || applying || auditUnresolved) return;
    if (!targetInput || expectedNativeValue === undefined) { applyStatus.textContent = noTarget; return; }
    const target = targetInput;
    const text = textarea.value;
    const revision = editorRevision;
    const requestCurrent = () => current() && revision === editorRevision && textarea.value === text
      && target.form === openedFormOwner
      && (!openedResultsCell || target.closest('td') === openedResultsCell)
      && buildFeatureExclusionContext(targetUrl, doc).role === openedRole;
    applying = true; applyBtn.disabled = true;
    applyStatus.textContent = t('formulaDebuggerApplying', 'Recording audit intent before replacing the unsaved native draft…');
    try {
      const result = await runAuditedFormulaDraftReplacement({
        actionId: 'formula-debugger.replace-draft', featureId: 'saved-search-formula-debugger',
        expectedValue: expectedNativeValue, getCurrentTargetUrl: () => session.target.liveUrl(),
        isCurrent: requestCurrent, pageUrl: context?.url || targetUrl,
        signal: session.signal, target, targetUrl, text,
      });
      if (!current()) return;
      auditUnresolved = result.auditPending;
      if (result.replaced) expectedNativeValue = text;
      if (result.reason === 'result-changed') {
        applyStatus.textContent = t('formulaDebuggerApplyResultChanged', 'Native draft events completed, but the target or value changed while audit finalization was pending. The newer draft was preserved; review it before another Apply.');
        if (result.auditPending) applyStatus.textContent += ` ${t('formulaDebuggerBlockedAuditPending', 'Apply was blocked or incomplete; audit finalization is pending. Review the native draft and audit before retrying.')}`;
      } else if (result.partial) {
        applyStatus.textContent = t('formulaDebuggerApplyPartial', 'Apply had partial native effects. The field may already contain the replacement; the native event sequence failed. No rollback or Save was confirmed.');
        if (result.auditPending) applyStatus.textContent += ` ${t('formulaDebuggerBlockedAuditPending', 'Apply was blocked or incomplete; audit finalization is pending. Review the native draft and audit before retrying.')}`;
      } else if (result.auditPending) applyStatus.textContent = result.replaced
        ? t('formulaDebuggerAppliedAuditPending', 'Native draft replacement was observed; audit finalization is pending. No Save was invoked. Review the audit before another Apply.')
        : t('formulaDebuggerBlockedAuditPending', 'Apply was blocked or incomplete; audit finalization is pending. Review the native draft and audit before retrying.');
      else if (result.ok) applyStatus.textContent = t('formulaDebuggerAppliedDraft', 'Captured formula replaced the unsaved native draft. Input and change completed; no Save was invoked.');
      else if (result.reason === 'audit') applyStatus.textContent = t('formulaDebuggerApplyAuditFailed', 'Apply did not start because its durable audit intent could not be stored.');
      else applyStatus.textContent = t('formulaDebuggerApplyChanged', 'Apply was blocked because activation, target, native value, editor, role or document changed. Review the current draft and reopen the debugger.');
    } finally {
      applying = false;
      if (current()) applyBtn.disabled = !targetInput || auditUnresolved;
    }
  });

  copyBtn.addEventListener('click', async () => {
    if (!current()) return;
    const text = textarea.value;
    const request = ++copySequence;
    const copyCurrent = () => current() && request === copySequence && textarea.value === text;
    try {
      await copyTextToClipboard(text, doc, { allowFallback: false, signal: session.signal, timeoutMs: 5000 });
      if (!copyCurrent()) return;
      copyBtn.textContent = 'Copied!';
      copyStatus.textContent = t('formulaDebuggerCopied', 'Formula copied to clipboard.');
      reset(copyBtn, 'Copy Formula');
    } catch {
      if (!copyCurrent()) return;
      copyBtn.textContent = 'Failed to Copy';
      copyStatus.textContent = t('formulaDebuggerCopyFailed', 'Clipboard copy failed. No success was confirmed.');
    }
  });

  body.append(presetsRow, textarea, actionsBar, diagContainer);
  modal.append(header, body);
  overlay.host.append(modal);
  modals.set(doc, owner);
  session = createInspectionPanelSession(modal, context ?? { url: doc.location?.href || location.href }, 'saved-search-formula-debugger', owner.dispose);
  session.scope.add(owner.dispose);

  return modal;
}

export function mountFormulaDebuggerButton(doc: Document = document, context?: FeatureContext): HTMLElement {
  const existing = triggers.get(doc);
  if (existing?.context === context && existing?.button.isConnected) return existing.button;
  existing?.dispose();

  const btn = createRedwoodButton(doc, {
    id: BUTTON_ID,
    label: 'Debug Formula',
    icon: 'function',
    variant: 'secondary',
    title: 'Open Saved Search Formula Debugger',
  });

  btn.style.cssText = `
    position: fixed;
    bottom: 24px;
    right: 180px;
    z-index: 87;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
  `;

  btn.addEventListener('click', () => {
    if (!btn.isConnected || context?.scope?.signal.aborted || (context?.uiAdapter && context.uiAdapter.contentDocument !== doc)) return;
    const activeTarget = findUniqueFormulaDraftTarget(doc, doc.location?.href || context?.url || location.href);
    const modal = modals.get(doc);
    if (modal) {
      modal.dispose();
    } else {
      openFormulaDebuggerModal(doc, activeTarget, context, owner);
    }
  });

  const owner = { button: btn, context, dispose() {
    btn.remove();
    const modal = modals.get(doc);
    if (modal && modal.activation === owner) modal.dispose();
    if (triggers.get(doc) === owner) triggers.delete(doc);
  } };
  triggers.set(doc, owner);
  context?.scope?.add(owner.dispose);
  return btn;
}

export default defineLifecycle({
  page(context) {
    if (!context.uiAdapter?.supports('content-document')) return;
    const doc = context.uiAdapter.contentDocument;
    if (!isSearchOrCustomFieldPage(doc.location?.href ?? location.href)) return;

    const btn = mountFormulaDebuggerButton(doc, context);
    doc.body.append(btn);

    const owner = triggers.get(doc)!;
    return () => {
      owner.dispose();
    };
  },
});
