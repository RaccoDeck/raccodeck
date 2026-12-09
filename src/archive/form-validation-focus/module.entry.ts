import type { FeatureContext, FeaturePanelHelpers } from '../../platform/contracts';
import { defineLifecycle } from '../../platform/contracts';
import { LifecycleScope } from '../../core/lifecycle-scope';
import { watchNativeControlPage, resolveNativeControlPage } from '../../core/netsuite/native-control-page';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createRedwoodButton, createRedwoodStatus, setRedwoodButtonLabel } from '../../core/ui-kit/redwood-primitives';
import { inspectionPanelCss } from '../../core/ui-kit/inspection-panel-styles';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { subscribeToLocale, t } from '../../ui/i18n';

export interface FormValidationSettings { autoSwitchSubtab?: boolean; enableSmoothScroll?: boolean; }
interface ValidationEvent { fieldId: string; fieldLabel: string; message: string; element: HTMLElement; }
interface ValidationState { history: ValidationEvent[]; notify: Set<() => void>; dispose(): void; }
const states = new WeakMap<Document, ValidationState>();
const highlights = new WeakMap<HTMLElement, () => void>();
const OWNED = '[data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot]';
const INVALID = '[aria-invalid="true"], .uir-field-error, .field_error, .uir-mandatory-empty';
let sequence = 0;

export function extractFieldNamesFromMessage(message: string): string[] {
  for (const pattern of [
    /Please enter value\(s\) for:\s*([^.\n\r]+)/i,
    /Please enter a value for\s*([^.\n\r]+)/i,
    /Missing required field:\s*([^.\n\r]+)/i,
    /Field\s*([^.\n\r]+)\s*is required/i,
    /Invalid value for\s*([^.\n\r]+)/i,
    /Veuillez saisir une valeur pour\s*:\s*([^.\n\r]+)/i,
    /Champ obligatoire manquant\s*:\s*([^.\n\r]+)/i,
  ]) {
    const match = message.match(pattern);
    if (match?.[1]) return match[1].split(/,|\band\b|\bet\b/i).map((value) => value.trim()).filter(Boolean);
  }
  return [];
}

function fields(context: FeatureContext): { element: HTMLElement; id: string; label: string }[] {
  return (context.uiAdapter?.collectFields() ?? []).flatMap((field) => field.valueElement
    && !field.valueElement.closest(OWNED) ? [{ element: field.valueElement, id: field.id, label: field.label }] : []);
}

export function findValidationField(context: FeatureContext, identifier: string): HTMLElement | undefined {
  const name = identifier.trim().replace(/[*:]$/g, '').trim().toLocaleLowerCase();
  if (!name) return undefined;
  const matches = fields(context).filter((field) => field.id.toLowerCase() === name
    || field.label.replace(/[*:]$/g, '').trim().toLocaleLowerCase() === name);
  return matches.length === 1 ? matches[0].element : undefined;
}

/** Focus never opens a native tab or invokes page-world APIs. Hidden targets stay unavailable. */
export function focusValidationField(element: HTMLElement, context: FeatureContext, scope: LifecycleScope): boolean {
  const page = resolveNativeControlPage(context);
  if (scope.signal.aborted || !page || element.ownerDocument !== page.document || !element.isConnected
    || element.closest(OWNED + ', [hidden], [aria-hidden="true"]') || element.matches(':disabled, input[type="hidden"]')) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (style?.display === 'none' || style?.visibility === 'hidden') return false;
  }
  const smooth = (context.settings as FormValidationSettings | undefined)?.enableSmoothScroll !== false
    && !page.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center', inline: 'nearest' });
  element.focus({ preventScroll: true });
  highlights.get(element)?.();
  const previous = element.style.outline;
  const highlight = '2px solid Highlight'; // Native bridge uses the system focus color; no global tokens.
  element.style.outline = highlight;
  const applied = element.style.outline;
  const restore = () => {
    if (highlights.get(element) !== restore) return;
    if (element.style.outline === applied) element.style.outline = previous;
    if (highlights.get(element) === restore) highlights.delete(element);
  };
  highlights.set(element, restore);
  scope.add(restore); scope.listen(element, 'input', restore, { once: true }); scope.timeout(restore, 3600);
  return true;
}

function installValidationWatch(context: FeatureContext): () => void {
  let currentDoc: Document | undefined;
  let currentCleanup: (() => void) | undefined;
  const stop = watchNativeControlPage(context, 'form-validation-focus', (page) => {
    if (page?.document === currentDoc) return;
    currentCleanup?.(); currentCleanup = undefined; currentDoc = page?.document;
    if (!page) return;
    const scope = new LifecycleScope();
    const state: ValidationState = { history: [], notify: new Set(), dispose: () => { void scope.dispose(); } };
    states.get(page.document)?.dispose(); states.set(page.document, state);
    const seen = new WeakMap<Element, string>();
    const record = (element: HTMLElement, message: string) => {
      if (scope.signal.aborted || resolveNativeControlPage(context)?.document !== page.document
        || !element.isConnected || element.closest(OWNED)) return;
      const reference = fields(context).find((field) => field.element === element);
      if (!reference) return;
      state.history.unshift({ element, fieldId: reference.id, fieldLabel: reference.label, message: message.slice(0, 500) });
      state.history.splice(20); focusValidationField(element, context, scope); state.notify.forEach((notify) => notify());
    };
    scope.listen(page.document, 'invalid', (event) => {
      if ((event.target as Node | null)?.nodeType !== 1) return;
      record(event.target as HTMLElement, t('formValidationDetected', 'Native field validation reported an error.'));
    }, true);
    scope.add(subscribeDomMutations('form-validation-focus:' + (++sequence), () => {
      for (const banner of page.document.querySelectorAll<HTMLElement>('.uir-message-error')) {
        if (banner.closest(OWNED)) continue;
        const message = banner.textContent?.trim() ?? '';
        if (!message || seen.get(banner) === message) continue;
        seen.set(banner, message);
        const targets = extractFieldNamesFromMessage(message).map((name) => findValidationField(context, name)).filter(Boolean);
        const target = targets[0] ?? fields(context).map((field) => field.element).find((element) => element.matches(INVALID));
        if (target) record(target, message);
      }
    }, page.document, { characterData: true }));
    scope.add(() => { if (states.get(page.document) === state) states.delete(page.document); state.history.length = 0; state.notify.clear(); });
    currentCleanup = state.dispose;
  });
  return () => { stop(); currentCleanup?.(); };
}

export function renderValidationFocusPanel(container: HTMLElement, context: FeatureContext, helpers?: FeaturePanelHelpers): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('section'); root.className = 'nsp-rds-scope nsp-inspection-panel';
  const style = doc.createElement('style'); style.textContent = inspectionPanelCss;
  const note = doc.createElement('p'); note.className = 'nsp-inspection-panel__muted';
  const list = doc.createElement('div'); list.className = 'nsp-inspection-panel__detail';
  const status = createRedwoodStatus(doc);
  root.append(style, note, list, status.element); container.replaceChildren(root);
  const session = createInspectionPanelSession(root, context, 'form-validation-focus', () => {
    status.setText(t('formValidationStale', 'The page changed. Reopen this tool.')); list.replaceChildren();
  });
  const state = states.get(session.target.contentDocument);
  const translatedButtons: { button: HTMLButtonElement; key: string; fallback: string }[] = [];
  const render = () => {
    note.textContent = t('formValidationScopeNote', 'Watches native invalid-field events and recognized error banners. Browser alerts are not intercepted. Open hidden subtabs manually.');
    list.replaceChildren(); translatedButtons.length = 0;
    const history = state?.history ?? [];
    status.setText(history.length ? t('formValidationHistory', 'Recent validation failures') : t('formValidationEmpty', 'No validation errors recorded on this page.'));
    for (const event of history) {
      const row = doc.createElement('article');
      const label = doc.createElement('strong'); label.textContent = event.fieldLabel || event.fieldId;
      const message = doc.createElement('p'); message.textContent = event.message;
      const focus = createRedwoodButton(doc, { icon: 'target', label: t('formValidationFocusField', 'Focus field'), variant: 'ghost' });
      translatedButtons.push({ button: focus, key: 'formValidationFocusField', fallback: 'Focus field' });
      focus.addEventListener('click', () => {
        if (!session.isCurrent()) return;
        const target = findValidationField(context, event.fieldId);
        if (!target || target !== event.element || !focusValidationField(target, context, session.scope)) {
          status.setText(t('formValidationUnavailable', 'Field unavailable or hidden. Open its native subtab, then retry.'));
        }
      });
      row.append(label, message, focus); list.append(row);
    }
    if (history.length) {
      const clear = createRedwoodButton(doc, { icon: 'trash', label: t('formValidationClear', 'Clear history'), variant: 'ghost' });
      translatedButtons.push({ button: clear, key: 'formValidationClear', fallback: 'Clear history' });
      clear.addEventListener('click', () => { if (!session.isCurrent() || !state) return; state.history.length = 0; render(); });
      list.append(clear);
    }
    helpers?.setStatus({ text: status.element.textContent ?? '', tone: 'neutral' });
  };
  state?.notify.add(render); session.scope.add(() => { state?.notify.delete(render); });
  session.scope.add(subscribeToLocale(() => {
    if (!session.isCurrent()) return;
    note.textContent = t('formValidationScopeNote', 'Watches native invalid-field events and recognized error banners. Browser alerts are not intercepted. Open hidden subtabs manually.');
    status.setText(state?.history.length ? t('formValidationHistory', 'Recent validation failures') : t('formValidationEmpty', 'No validation errors recorded on this page.'));
    translatedButtons.forEach(({ button, key, fallback }) => setRedwoodButtonLabel(button, t(key, fallback)));
  })); render();
}

export default defineLifecycle({
  enable: installValidationWatch, page: installValidationWatch,
  action: (context) => { openWorkbench({ initialFeatureId: 'form-validation-focus', context }); },
  renderPanel: renderValidationFocusPanel,
});
