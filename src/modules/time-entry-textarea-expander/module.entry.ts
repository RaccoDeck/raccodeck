import { getOwnerDocument as getDocument } from '../../core/dom/document';
import { normalizeText as cleanText } from '../../core/utils/text';
import type { FeatureContext, FeatureEntry, FeaturePanelHelpers } from '../../core/feature-contract';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { copyTextToClipboard } from '../../core/dom/clipboard';
import { createInspectionPanelSession } from '../../core/ui-kit/inspection-panel-session';
import {
  createRedwoodButton,
  createRedwoodField,
  createRedwoodStatus,
  redwoodPrimitiveCss,
  setRedwoodButtonLabel,
} from '../../core/ui-kit/redwood-primitives';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { subscribeToLocale, t, translate } from '../../ui/i18n';
import { timeEntryTextareaExpanderManifest } from './module.manifest';

const TARGET_ATTR = 'data-nsp-time-entry-textarea-expander';
const ORIGINAL_ROWS_ATTR = 'data-nsp-time-entry-textarea-expander-original-rows';
const COUNTER_ATTR = 'data-nsp-time-entry-textarea-counter';

interface OriginalTextareaState {
  appliedMinHeight: string;
  appliedOverflow: string;
  appliedResize: string;
  appliedRows: number;
  appliedTitle?: string;
  minHeight: string;
  overflow: string;
  resize: string;
  rows: number;
  title: string;
}

interface CounterState {
  counter: HTMLElement;
  onInput: () => void;
}

const originalStates = new Map<HTMLTextAreaElement, OriginalTextareaState>();
const counterStates = new Map<HTMLTextAreaElement, CounterState>();
let unsubscribeMutations: (() => void) | undefined;
let unsubscribeLocale: (() => void) | undefined;
let activeLifecycle: object | undefined;
let minHeight = 120;
let activeContentDocument: Document = typeof document !== 'undefined' ? document : (undefined as unknown as Document);
let activeUrl = typeof location !== 'undefined' ? location.href : '';

export const TIME_ENTRY_TEXTAREA_CANDIDATE_LIMIT = 500;
export const TIME_ENTRY_TEXTAREA_TARGET_LIMIT = 100;
export const TIME_ENTRY_TEXTAREA_MIN_HEIGHT = 80;
export const TIME_ENTRY_TEXTAREA_MAX_HEIGHT = 600;

const OWNED_UI_SELECTOR = [
  '#nsp-command-center',
  '[data-nsp-command-center]',
  '[data-nsp-command-center-host]',
  '[data-nsp-workbench]',
  '[data-nsp-workbench-host]',
  '[data-nsp-overlay-portal]',
].join(', ');

function isBlockedTimeEntryDocument(root: ParentNode): boolean {
  const doc = getDocument(root);
  if (/^(?:notice|netsuite login)$/i.test(doc.title.trim())) return true;
  if (doc.querySelector('input[type="password"]')) return true;
  const pageText = (doc.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
  return /page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
}

export function isSupportedTimeEntryTextareaPage(root: ParentNode, url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !/^\/app\//i.test(parsed.pathname) ||
      !/\.nl$/i.test(parsed.pathname)
    ) {
      return false;
    }
    const directRoute = /^\/app\/accounting\/transactions\/(?:timebill|timesheet|timeentry|timesheetentry)\.nl$/i.test(parsed.pathname);
    const recordType = parsed.searchParams.get('rectype') ?? parsed.searchParams.get('recordtype') ?? '';
    const typedRoute = /^\/app\/accounting\/transactions\/(?:transaction|record)\.nl$/i.test(parsed.pathname) &&
      /^(?:time|timebill|timeentry|timesheet)$/i.test(recordType);
    return (directRoute || typedRoute) && !isBlockedTimeEntryDocument(root);
  } catch {
    return false;
  }
}

function byLabelFor(doc: Document, id: string): HTMLElement | undefined {
  if (!id) return undefined;
  return Array.from(doc.querySelectorAll<HTMLLabelElement>('label[for]')).find(
    (label) => label.getAttribute('for') === id,
  );
}

function labelText(textarea: HTMLTextAreaElement): string {
  const id = textarea.id;
  const doc = textarea.ownerDocument ?? document;
  const candidates = [
    byLabelFor(doc, id),
    id ? doc.getElementById(`${id}_fs_lbl`) : undefined,
    id ? doc.getElementById(`${id}_lbl`) : undefined,
    textarea.closest<HTMLElement>('.uir-field, .uir-field-wrapper, [data-field-name]'),
  ];

  return cleanText(candidates.find(Boolean)?.textContent);
}

function isVisibleTextarea(textarea: HTMLTextAreaElement): boolean {
  if (textarea.disabled || textarea.closest(OWNED_UI_SELECTOR)) return false;
  const view = textarea.ownerDocument.defaultView;
  let current: HTMLElement | null = textarea;
  while (current) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = view?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    current = current.parentElement;
  }
  return true;
}

function isTargetTextarea(textarea: HTMLTextAreaElement): boolean {
  if (!isVisibleTextarea(textarea)) return false;

  const signal = [
    textarea.id,
    textarea.name,
    textarea.placeholder,
    textarea.getAttribute('aria-label'),
    labelText(textarea),
  ]
    .map((value) => cleanText(value).toLowerCase())
    .join(' ');

  return /\b(description|memo|note|notes|comment|comments|detail|details|task)\b/.test(signal);
}

function rememberState(textarea: HTMLTextAreaElement): void {
  if (originalStates.has(textarea)) return;
  originalStates.set(textarea, {
    appliedMinHeight: '',
    appliedOverflow: '',
    appliedResize: '',
    appliedRows: textarea.rows,
    minHeight: textarea.style.minHeight,
    overflow: textarea.style.overflow,
    resize: textarea.style.resize,
    rows: textarea.rows,
    title: textarea.title,
  });
  textarea.setAttribute(ORIGINAL_ROWS_ATTR, String(textarea.rows));
}

function counterText(textarea: HTMLTextAreaElement): string {
  const length = textarea.value.length;
  const maxLength = textarea.maxLength;
  return Number.isFinite(maxLength) && maxLength > -1
    ? translate('timeEntryCharacterLimit', { fallback: '{length}/{limit} characters', params: { length, limit: maxLength } })
    : translate('timeEntryCharacters', { fallback: '{length} characters', params: { length } });
}

function updateCounter(textarea: HTMLTextAreaElement): void {
  const state = counterStates.get(textarea);
  if (!state) return;
  const nextText = counterText(textarea);
  if (state.counter.textContent !== nextText) state.counter.textContent = nextText;
  const nextLabel = translate('timeEntryCharacterLabel', { fallback: 'Textarea length: {count}', params: { count: nextText } });
  if (state.counter.getAttribute('aria-label') !== nextLabel) {
    state.counter.setAttribute('aria-label', nextLabel);
  }
}

function attachCounter(textarea: HTMLTextAreaElement): void {
  const existing = counterStates.get(textarea);
  if (existing) {
    if (!existing.counter.isConnected || textarea.nextElementSibling !== existing.counter) {
      textarea.insertAdjacentElement('afterend', existing.counter);
    }
    updateCounter(textarea);
    return;
  }

  const doc = textarea.ownerDocument ?? document;
  const counter = doc.createElement('span');
  counter.setAttribute(COUNTER_ATTR, '1');
  counter.style.color = 'var(--nsp-rds-text-secondary, inherit)';
  counter.style.display = 'block';
  counter.style.fontSize = '11px';
  counter.style.marginTop = '2px';
  counter.style.textAlign = 'right';
  const onInput = () => updateCounter(textarea);
  counterStates.set(textarea, { counter, onInput });
  textarea.addEventListener('input', onInput);
  updateCounter(textarea);
  textarea.insertAdjacentElement('afterend', counter);
}

export function expandTimeEntryTextareas(
  root: ParentNode = document,
  url = location.href,
  minimumHeight = minHeight,
): number {
  if (!isSupportedTimeEntryTextareaPage(root, url)) return 0;
  let expanded = 0;
  let targeted = 0;
  const safeHeight = Math.min(
    TIME_ENTRY_TEXTAREA_MAX_HEIGHT,
    Math.max(TIME_ENTRY_TEXTAREA_MIN_HEIGHT, Math.round(minimumHeight)),
  );

  Array.from(root.querySelectorAll<HTMLTextAreaElement>('textarea'))
    .slice(0, TIME_ENTRY_TEXTAREA_CANDIDATE_LIMIT)
    .forEach((textarea) => {
    if (targeted >= TIME_ENTRY_TEXTAREA_TARGET_LIMIT) return;
    if (!isTargetTextarea(textarea)) return;
    targeted += 1;

    const existingState = originalStates.get(textarea);
    if (textarea.getAttribute(TARGET_ATTR) === '1' && existingState) {
      if (textarea.style.minHeight === existingState.appliedMinHeight) {
        textarea.style.minHeight = `${safeHeight}px`;
        existingState.appliedMinHeight = textarea.style.minHeight;
      }
      attachCounter(textarea);
      return;
    }

    rememberState(textarea);
    const state = originalStates.get(textarea)!;
    textarea.setAttribute(TARGET_ATTR, '1');
    textarea.style.minHeight = `${safeHeight}px`;
    textarea.style.resize = 'vertical';
    textarea.style.overflow = 'auto';
    state.appliedMinHeight = textarea.style.minHeight;
    state.appliedResize = textarea.style.resize;
    state.appliedOverflow = textarea.style.overflow;
    if (!textarea.title) {
      textarea.title = t('timeEntryResizable', 'Resizable by RaccoDeck');
      state.appliedTitle = textarea.title;
    }
    if (textarea.rows < 4) textarea.rows = 4;
    state.appliedRows = textarea.rows;
    attachCounter(textarea);
    expanded += 1;
  });

  return expanded;
}

function resolveMinHeight(context?: FeatureContext): number {
  const configured = Number(context?.settings?.minHeight ?? 120);
  return Number.isFinite(configured)
    ? Math.min(TIME_ENTRY_TEXTAREA_MAX_HEIGHT, Math.max(TIME_ENTRY_TEXTAREA_MIN_HEIGHT, Math.round(configured)))
    : 120;
}

function refresh(url = activeUrl): void {
  if (!isSupportedTimeEntryTextareaPage(activeContentDocument, url)) {
    restoreTextareas();
    return;
  }
  expandTimeEntryTextareas(activeContentDocument, url, minHeight);
  for (const textarea of Array.from(counterStates.keys())) {
    if (!textarea.isConnected) restoreTextarea(textarea);
    else updateCounter(textarea);
  }
}

function restoreTextarea(textarea: HTMLTextAreaElement): void {
  const state = originalStates.get(textarea);
  if (state) {
    if (textarea.style.minHeight === state.appliedMinHeight) textarea.style.minHeight = state.minHeight;
    if (textarea.style.overflow === state.appliedOverflow) textarea.style.overflow = state.overflow;
    if (textarea.style.resize === state.appliedResize) textarea.style.resize = state.resize;
    if (textarea.rows === state.appliedRows) textarea.rows = state.rows;
    if (state.appliedTitle && textarea.title === state.appliedTitle) textarea.title = state.title;
    textarea.removeAttribute(TARGET_ATTR);
    textarea.removeAttribute(ORIGINAL_ROWS_ATTR);
  }
  originalStates.delete(textarea);
  const counterState = counterStates.get(textarea);
  if (counterState) {
    const state = counterState;
    textarea.removeEventListener('input', state.onInput);
    state.counter.remove();
    counterStates.delete(textarea);
  }
}

function restoreTextareas(): void {
  for (const textarea of Array.from(originalStates.keys())) restoreTextarea(textarea);
  for (const state of counterStates.values()) state.counter.remove();
  counterStates.clear();
  activeContentDocument.querySelectorAll(`[${COUNTER_ATTR}="1"]`).forEach((counter) => counter.remove());
}

function cleanup(): void {
  activeLifecycle = undefined;
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  unsubscribeLocale?.();
  unsubscribeLocale = undefined;
  restoreTextareas();
}

export interface TimeEntryTemplate {
  hours?: number | string;
  isBillable?: boolean;
  memo?: string;
}

/** Stable plain-text export labels; draft values are never translated or applied. */
export function serializeTimeEntryTemplate(template: TimeEntryTemplate): string {
  return `Hours: ${template.hours ?? ''}\nBillable: ${template.isBillable ?? false}\nMemo: ${template.memo ?? ''}`;
}

export function renderTimeEntryExpanderPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
  helpers?: FeaturePanelHelpers,
): void {
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.dataset.nspTimeEntryPanel = '1';
  root.className = 'nsp-rds-scope nsp-time-entry-panel';

  const style = doc.createElement('style');
  style.textContent = `${redwoodPrimitiveCss}
    .nsp-time-entry-panel { display:grid; gap:var(--nsp-rds-space-md); padding:var(--nsp-rds-space-sm); min-width:0; }
    .nsp-time-entry-panel .nsp-rds-field { min-width:0; }
    .nsp-time-entry-panel .nsp-rds-field input, .nsp-time-entry-panel .nsp-rds-field textarea { box-sizing:border-box; width:100%; min-width:0; }
    .nsp-time-entry-panel .nsp-time-entry-billable { display:inline-flex; align-items:center; gap:var(--nsp-rds-space-sm); }
    .nsp-time-entry-panel .nsp-time-entry-billable input { width:auto; min-height:0; flex:0 0 auto; margin:0; }
    .nsp-time-entry-panel .nsp-time-entry-copy { justify-self:start; min-height:44px; background:var(--nsp-rds-button-primary-surface); color:var(--nsp-rds-button-primary-text); }
    .nsp-time-entry-panel .nsp-time-entry-copy:focus-visible { outline:2px solid var(--nsp-rds-border-focus); outline-offset:-2px; }
    .nsp-time-entry-panel-title { font:var(--nsp-rds-type-section-title); margin:0 0 4px 0; }
    .nsp-time-entry-panel-desc { color:var(--nsp-rds-text-secondary); font:var(--nsp-rds-type-body); margin:0; }
  `;
  root.append(style);

  const title = doc.createElement('h3');
  title.className = 'nsp-time-entry-panel-title';

  const desc = doc.createElement('p');
  desc.className = 'nsp-time-entry-panel-desc';

  const hoursInput = doc.createElement('input');
  hoursInput.type = 'number';
  hoursInput.step = '0.25';
  hoursInput.value = '8.00';
  hoursInput.dataset.testid = 'time-entry-tpl-hours';
  const hoursField = createRedwoodField(doc, {
    control: hoursInput,
    label: '',
  });

  const memoInput = doc.createElement('textarea');
  memoInput.rows = 2;
  memoInput.dataset.testid = 'time-entry-tpl-memo';
  const memoField = createRedwoodField(doc, {
    control: memoInput,
    label: '',
  });

  const billableLabel = doc.createElement('label');
  billableLabel.className = 'nsp-time-entry-billable';
  const billableCheck = doc.createElement('input');
  billableCheck.type = 'checkbox';
  billableCheck.checked = true;
  billableCheck.dataset.testid = 'time-entry-tpl-billable';
  const billableText = doc.createTextNode('');
  billableLabel.append(billableCheck, billableText);

  const preview = doc.createElement('textarea');
  preview.readOnly = true;
  preview.rows = 5;
  preview.dataset.testid = 'time-entry-template-preview';
  const previewField = createRedwoodField(doc, { control: preview, label: '' });
  const copyBtn = createRedwoodButton(doc, {
    icon: 'copy',
    label: '',
    className: 'nsp-time-entry-copy',
    variant: 'primary',
  });
  copyBtn.dataset.testid = 'time-entry-copy-btn';

  const status = createRedwoodStatus(doc);
  status.element.dataset.testid = 'time-entry-status';

  root.append(title, desc, hoursField.element, memoField.element, billableLabel, previewField.element, copyBtn, status.element);
  container.replaceChildren(root);
  let state: 'idle' | 'busy' | 'success' | 'error' | 'stale' = 'idle';
  const session = createInspectionPanelSession(root, context, timeEntryTextareaExpanderManifest.id, () => {
    state = 'stale';
    helpers?.setBusy(false);
    update();
  });
  const draft = () => serializeTimeEntryTemplate({ hours: hoursInput.value, isBillable: billableCheck.checked, memo: memoInput.value });
  function update(): void {
    if (session.scope.signal.aborted) return;
    title.textContent = t('timeEntryTemplateTitle', 'Daily Time Entry Template');
    desc.textContent = t('timeEntryTemplateDesc', 'Prepare and copy a draft, then enter its values manually in NetSuite. No fields are filled or saved.');
    hoursField.element.querySelector('.nsp-rds-field-label')!.textContent = t('timeEntryHoursLabel', 'Hours');
    memoField.element.querySelector('.nsp-rds-field-label')!.textContent = t('timeEntryMemoLabel', 'Memo / Task');
    billableText.textContent = t('timeEntryBillableLabel', 'Billable');
    previewField.element.querySelector('.nsp-rds-field-label')!.textContent = t('timeEntryTemplatePreview', 'Text to copy (fixed export labels)');
    setRedwoodButtonLabel(copyBtn, t('timeEntryCopyTemplate', 'Copy template'));
    const busy = state === 'busy';
    copyBtn.disabled = busy || session.signal.aborted;
    hoursInput.disabled = memoInput.disabled = billableCheck.disabled = copyBtn.disabled;
    copyBtn.setAttribute('aria-busy', String(busy));
    status.element.setAttribute('aria-busy', String(busy));
    const text = state === 'busy' ? t('copyInProgress', 'Copying…')
      : state === 'success' ? t('timeEntryTemplateCopied', 'Template copied. Enter the values manually in NetSuite; no fields were changed.')
        : state === 'error' ? t('timeEntryTemplateCopyFailed', 'Copy failed. Try again, or select and copy the preview manually.')
          : state === 'stale' ? t('timeEntryTemplateStale', 'The page changed. Reopen this tool to copy a new draft.') : '';
    status.setText(text);
    status.setTone(state === 'error' ? 'danger' : state === 'stale' ? 'warning' : state === 'success' ? 'success' : 'neutral');
    status.element.hidden = state === 'idle';
    helpers?.setStatus({ text: text || t('timeEntryTemplateReady', 'Draft ready for manual copy.'), tone: state === 'error' ? 'error' : state === 'stale' ? 'warning' : state === 'success' ? 'success' : 'neutral' });
  }
  const updateDraft = () => {
    if (state === 'busy' || !session.isCurrent()) return;
    preview.value = draft();
    state = 'idle';
    update();
  };
  session.scope.listen(hoursInput, 'input', updateDraft);
  session.scope.listen(memoInput, 'input', updateDraft);
  session.scope.listen(billableCheck, 'change', updateDraft);
  session.scope.listen(copyBtn, 'click', () => {
    if (state === 'busy' || !session.isCurrent()) return;
    const text = draft();
    preview.value = text;
    state = 'busy'; update(); helpers?.setBusy(true);
    void (async () => {
      try {
        await copyTextToClipboard(text, doc, { signal: session.signal, timeoutMs: 5000, allowFallback: false });
        if (session.isCurrent()) state = 'success';
      } catch {
        if (session.isCurrent()) state = 'error';
      }
      if (session.isCurrent()) { helpers?.setBusy(false); update(); }
    })();
  });
  session.scope.add(subscribeToLocale(update));
  session.scope.add(() => { copyBtn.disabled = true; });
  preview.value = draft();
  update();
}

const entry: FeatureEntry = {
  onAction(context: FeatureContext) {
    openWorkbench({ initialFeatureId: timeEntryTextareaExpanderManifest.id, context });
  },
  onDisable() {
    cleanup();
  },
  onEnable(context) {
    cleanup();
    const target = resolveFeatureContentTarget(context, document, (pathname) => /^\/app\/accounting\/transactions\//i.test(pathname));
    activeContentDocument = target.contentDocument;
    activeUrl = target.expectedUrl;
    const lifecycle = {};
    activeLifecycle = lifecycle;
    context.scope?.add(() => { if (activeLifecycle === lifecycle) cleanup(); });
    if (context.scope?.signal.aborted) { cleanup(); return; }
    unsubscribeLocale = subscribeToLocale(() => {
      for (const textarea of counterStates.keys()) updateCounter(textarea);
      for (const [textarea, state] of originalStates) {
        if (state.appliedTitle && textarea.title === state.appliedTitle) {
          textarea.title = t('timeEntryResizable', 'Resizable by RaccoDeck');
          state.appliedTitle = textarea.title;
        }
      }
    });
    minHeight = resolveMinHeight(context);
    refresh();
    unsubscribeMutations = subscribeDomMutations(
      'time-entry-textarea-expander',
      () => refresh(),
      activeContentDocument.documentElement,
    );
  },
  onPageLoad(context) {
    return entry.onEnable?.(context);
  },
  renderPanel: renderTimeEntryExpanderPanel,
};

export default entry;
