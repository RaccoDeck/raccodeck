import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getDocumentForRoot as ownerDocument } from '../../core/dom/document';
import { isComputedVisible as isVisible } from '../../core/dom/visible';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { sanitizeNetSuiteUrl } from '../../core/netsuite/url-sanitization';
import { normalizeTextEllipsized } from '../../core/utils/text';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';
import { isDateSelectorFilterInput, resolveDateFormatEvidence } from './format-evidence';
import { acquireScriptFilterDecoration, type ScriptFilterDecorationLease } from '../../core/netsuite/script-filter-decorations';

const FEATURE_ID = 'datetime-format-assistant';
const TARGET_ATTR = 'data-nsp-datetime-format-assistant';
const HINT_ATTR = 'data-nsp-datetime-format-assistant-hint';

export const DATETIME_FORMAT_FIELD_CANDIDATE_LIMIT = 500;
export const DATETIME_FORMAT_TARGET_LIMIT = 100;
export const DATETIME_FORMAT_TEXT_LIMIT = 200;

type DateTimeKind = 'date' | 'datetime' | 'time';

export interface DateTimeFormatTarget {
  element: HTMLElement;
  example: string;
  id: string;
  kind: DateTimeKind;
  label: string;
  parsedPreview: string;
  value: string;
}

export interface DateTimeFormatReportTarget {
  example: string;
  id: string;
  kind: DateTimeKind;
  label: string;
  parsedPreview: string;
  value: string;
}

export interface DateTimeFormatReport {
  targets: DateTimeFormatReportTarget[];
  url: string;
}

interface ActiveHint {
  element: HTMLElement;
  hint: HTMLElement;
  onInput: () => void;
  target: DateTimeFormatTarget;
  placement?: ScriptFilterDecorationLease;
}

const activeHints = new Map<HTMLElement, ActiveHint>();
let unsubscribeMutations: (() => void) | undefined;
let removeResizeListener: (() => void) | undefined;
let activeDocument: Document | undefined;
let activeUrl = '';

const cleanText = (value: string | null | undefined): string =>
  normalizeTextEllipsized(value, DATETIME_FORMAT_TEXT_LIMIT);

function normalizeText(value: string | null | undefined): string {
  return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, ' ');
}

function isRaccoDeckUi(element: HTMLElement): boolean {
  return Boolean(element.closest([
    '[id^="nsp-"]',
    '[class^="nsp-"]',
    '[class*=" nsp-"]',
    `[${HINT_ATTR}]`,
    '[data-nsp-datetime-format-assistant-panel]',
    '[data-nsp-command-center]',
    '[data-nsp-command-center-host]',
    '[data-nsp-overlay-portal]',
    '[data-nsp-workbench]',
    '[data-nsp-workbench-host]',
  ].join(', ')));
}

export function isSupportedDateTimeFormatPage(root: ParentNode, url: string): boolean {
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
    ) return false;

    const doc = ownerDocument(root);
    if (/^(?:notice|netsuite login)$/i.test(doc?.title.trim() ?? '')) return false;
    if (doc?.querySelector('input[type="password"]')) return false;
    const pageText = (doc?.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
    return !/page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
  } catch {
    return false;
  }
}

function readElementValue(element: HTMLElement): string {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  ) {
    return element.value.trim();
  }
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(`[${HINT_ATTR}], [data-nsp-datetime-format-assistant-hint]`).forEach((node) => node.remove());
  return cleanText(clone.textContent);
}

function labelForElement(element: HTMLElement): string {
  const id = element.id;
  const doc = element.ownerDocument ?? document;
  const candidates = [
    id ? doc.querySelector<HTMLLabelElement>(`label[for="${CSS.escape(id)}"]`) : undefined,
    id ? doc.getElementById(`${id}_fs_lbl`) : undefined,
    id ? doc.getElementById(`${id}_lbl`) : undefined,
    id ? doc.getElementById(`${id}_fs_lbl_uir_label`) : undefined,
    element.closest<HTMLElement>('.uir-field-wrapper, .uir-field, [data-field-name]')?.querySelector<HTMLElement>('label, .uir-label-span, [id$="_fs_lbl"], [id$="_lbl"]'),
  ];
  return cleanText(candidates.find(Boolean)?.textContent) || element.getAttribute('aria-label') || element.getAttribute('name') || id || '';
}

function fieldIdForElement(element: HTMLElement): string {
  const raw =
    element.getAttribute('name') ||
    element.id ||
    element.getAttribute('data-field-name') ||
    element.closest<HTMLElement>('[data-field-name]')?.getAttribute('data-field-name') ||
    labelForElement(element);
  return cleanText(raw).replace(/^inpt_/i, '').replace(/(_display|_val|_fs)$/i, '').toLowerCase();
}

function classifyDateTimeKind(signal: string, element?: HTMLElement): DateTimeKind | undefined {
  const normalized = normalizeText(signal);
  if (element instanceof HTMLInputElement) {
    const type = element.type.toLowerCase();
    if (type === 'time') return 'time';
    if (type === 'datetime-local') return 'datetime';
    if (type === 'date' || type === 'month') return 'date';
  }

  if (/\b(datetime|date time|timestamp)\b/.test(normalized)) return 'datetime';
  if (/\btime\b/.test(normalized)) return 'time';
  if (/\b(date|day|due date|deadline)\b/.test(normalized)) return 'date';
  return undefined;
}

function classifyIdentifier(value: string | null): DateTimeKind | undefined {
  const identifier = cleanText(value).toLowerCase().replace(/^inpt_/, '').replace(/(?:_display|_val|_fs)$/, '').replace(/\d+$/, '');
  if (!identifier) return undefined;
  if (/(?:^|[_-])(?:datetime|timestamp)(?:$|[_-])/.test(identifier)) return 'datetime';
  if (/(?:^|[_-])(?:date)(?:$|[_-])/.test(identifier)) return 'date';
  if (/(?:^|[_-])(?:time)(?:$|[_-])/.test(identifier)) return 'time';
  if (/^(?:tran|start|end|due|ship|created|lastmodified|effective|document|birth|hire|expiry|expiration|posting|requested|required|actual|scheduled|expected)date$/.test(identifier)) return 'date';
  if (/^(?:start|end|tran|created|lastmodified|scheduled|expected)time$/.test(identifier)) return 'time';
  return undefined;
}

function inferTargetKind(element: HTMLElement, label: string): DateTimeKind | undefined {
  if (isDateSelectorFilterInput(element)) return;
  const explicitSignal = [
    element.getAttribute('placeholder'),
    element.getAttribute('aria-label'),
    element.getAttribute('data-fieldtype'),
    element.getAttribute('data-field-type'),
    label,
  ].join(' ');
  return classifyDateTimeKind(explicitSignal, element) ??
    classifyIdentifier(element.getAttribute('name')) ??
    classifyIdentifier(element.id);
}

export function parseTimeOnly(value: string): string {
  const match = /^(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?$/i.exec(cleanText(value));
  if (!match) return '';
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? '0');
  const meridiem = match[3]?.toLowerCase();
  if (minutes > 59 || (meridiem ? hours < 1 || hours > 12 : hours > 23)) return '';
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

export function parsedPreview(value: string, kind: DateTimeKind): string {
  const text = cleanText(value);
  if (!text) return '';
  if (kind === 'time') return parseTimeOnly(text);
  return resolveDateFormatEvidence({ value: text, kind }).parsedPreview;
}

function createTarget(element: HTMLElement, kind: DateTimeKind, label?: string): DateTimeFormatTarget {
  const resolvedLabel = cleanText(label) || labelForElement(element);
  const value = readElementValue(element);
  const evidence = kind === 'time' ? undefined : resolveDateFormatEvidence({
    value,
    kind,
    inputType: element.getAttribute('type') ?? undefined,
    // Only an exact numeric pattern on this field is accepted by the reader.
    explicitFormat: element.getAttribute('placeholder') ?? undefined,
  });
  const timePreview = kind === 'time' ? parseTimeOnly(value) : '';
  return {
    element,
    example: evidence?.example ?? (timePreview ? value : ''),
    id: fieldIdForElement(element),
    kind,
    label: resolvedLabel,
    parsedPreview: evidence?.parsedPreview ?? timePreview,
    value,
  };
}

function isInsideSublist(element: HTMLElement): boolean {
  return Boolean(element.closest([
    'table.uir-machine-table',
    '[id$="_splits"]',
    '[id$="_tab"]',
    '[data-ns-sublist-id]',
    '[data-sublist-id]',
    'oj-table',
    '.oj-table-element',
    '.uir-machine-row',
    'tr[id^="row_"]',
    '[data-automation-id*="sublist"]',
  ].join(', ')));
}

function getFieldContainer(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>([
    '.uir-field-wrapper',
    '.uir-field',
    '[data-field-name]',
    '[data-field-id]',
    '[data-fieldid]',
    'oj-input-date',
    'oj-input-date-time',
    'oj-input-time',
    '[data-nsps-type="field"]',
    '[id$="_fs"]',
  ].join(', '));
}

function resolveTargetInputElement(element: HTMLElement): HTMLElement {
  if (element instanceof HTMLInputElement && element.type.toLowerCase() !== 'hidden' && isVisible(element)) {
    return element;
  }
  const innerInput = element.querySelector<HTMLInputElement>(
    'input:not([type="hidden"]):not([disabled])',
  );
  if (innerInput && isVisible(innerInput)) {
    return innerInput;
  }
  return element;
}

function isPreferredTarget(candidate: HTMLElement, existing: HTMLElement): boolean {
  const candidateIsInput = candidate instanceof HTMLInputElement && candidate.type.toLowerCase() !== 'hidden';
  const existingIsInput = existing instanceof HTMLInputElement && existing.type.toLowerCase() !== 'hidden';
  if (candidateIsInput && !existingIsInput) return true;
  return false;
}

function addTarget(
  targets: Map<HTMLElement, DateTimeFormatTarget>,
  target: DateTimeFormatTarget,
  seenContainers: Map<HTMLElement, DateTimeFormatTarget>,
  seenFieldIds: Map<string, DateTimeFormatTarget>,
): void {
  if (targets.size >= DATETIME_FORMAT_TARGET_LIMIT) return;
  if (!target.element.isConnected || !isVisible(target.element) || isRaccoDeckUi(target.element)) return;
  if (target.element instanceof HTMLInputElement) {
    const type = target.element.type.toLowerCase();
    if (['hidden', 'button', 'submit', 'checkbox', 'radio', 'password', 'file', 'image', 'reset'].includes(type)) {
      return;
    }
  }
  if (isInsideSublist(target.element)) return;

  const resolvedElement = resolveTargetInputElement(target.element);
  if (isDateSelectorFilterInput(resolvedElement)) return;
  if (resolvedElement !== target.element) {
    target = createTarget(resolvedElement, target.kind, target.label);
  }

  if (targets.has(target.element)) return;

  const container = getFieldContainer(target.element);
  if (container) {
    const existing = seenContainers.get(container);
    if (existing) {
      if (isPreferredTarget(target.element, existing.element)) {
        targets.delete(existing.element);
        seenContainers.set(container, target);
        if (existing.id) seenFieldIds.delete(existing.id);
        targets.set(target.element, target);
        if (target.id) seenFieldIds.set(target.id, target);
      }
      return;
    }
  }

  if (target.id) {
    const existing = seenFieldIds.get(target.id);
    if (existing) {
      if (isPreferredTarget(target.element, existing.element)) {
        targets.delete(existing.element);
        if (container) seenContainers.set(container, target);
        targets.set(target.element, target);
        seenFieldIds.set(target.id, target);
      }
      return;
    }
  }

  targets.set(target.element, target);
  if (container) seenContainers.set(container, target);
  if (target.id) seenFieldIds.set(target.id, target);
}

export function findDateTimeFormatTargets(
  root: ParentNode = document,
  url = location.href,
): DateTimeFormatTarget[] {
  if (!isSupportedDateTimeFormatPage(root, url)) return [];
  const targets = new Map<HTMLElement, DateTimeFormatTarget>();
  const seenContainers = new Map<HTMLElement, DateTimeFormatTarget>();
  const seenFieldIds = new Map<string, DateTimeFormatTarget>();

  for (const field of resolveNetSuiteUiAdapter(root).collectFields(DATETIME_FORMAT_FIELD_CANDIDATE_LIMIT)) {
    const element = field.valueElement;
    if (!element || isDateSelectorFilterInput(element)) continue;
    const kind = field.fieldKind === 'date'
      ? classifyDateTimeKind(`${field.id} ${field.label} ${element.getAttribute('data-fieldtype') ?? ''}`, element) ?? 'date'
      : inferTargetKind(element, field.label);
    if (!kind) continue;
    addTarget(targets, createTarget(element, kind, field.label), seenContainers, seenFieldIds);
  }

  Array.from(root.querySelectorAll<HTMLElement>('input, time, [data-fieldtype="date"], [data-fieldtype="datetime"], [data-fieldtype="time"]'))
    .slice(0, DATETIME_FORMAT_FIELD_CANDIDATE_LIMIT)
    .forEach((element) => {
    if (element instanceof HTMLInputElement) {
      const type = element.type.toLowerCase();
      if (['hidden', 'button', 'submit', 'checkbox', 'radio', 'password', 'file', 'image', 'reset'].includes(type)) {
        return;
      }
    }
    const label = labelForElement(element);
    const kind = inferTargetKind(element, label);
    if (!kind) return;
    addTarget(targets, createTarget(element, kind, label), seenContainers, seenFieldIds);
  });

  return Array.from(targets.values()).sort((a, b) => `${a.kind}:${a.id}`.localeCompare(`${b.kind}:${b.id}`));
}

function hintText(target: DateTimeFormatTarget): string {
  if (!target.example) return t('datetimeFormatAssistantUnknownFormat', 'Format could not be determined from this field. Check the NetSuite format before entering a date or time.');
  const kindLabel = target.kind === 'datetime'
    ? t('datetimeFormatAssistantDateTimeLabel', 'Date/time')
    : target.kind === 'time'
      ? t('datetimeFormatAssistantTimeLabel', 'Time')
      : t('datetimeFormatAssistantDateLabel', 'Date');
  const parsed = target.parsedPreview
    ? ` | ${t('datetimeFormatAssistantParsedLabel', 'Parsed')}: ${target.parsedPreview}`
    : '';
  return `${kindLabel} ${t('datetimeFormatAssistantExampleLabel', 'example')}: ${target.example}${parsed}`;
}

const INLINE_HINT_MAX_WIDTH_PX = 192;

export function calculateCompositeHintMaxWidth(
  cellRenderedWidth: number,
  targetNativeRenderedWidth: number,
  targetLabelRenderedWidth: number,
  otherWrapperRenderedWidths: readonly number[],
  hintMarginLeftCssPixels: number,
  renderScale: number,
): number | undefined {
  if (!Number.isFinite(cellRenderedWidth) || cellRenderedWidth <= 0 ||
      !Number.isFinite(targetNativeRenderedWidth) || targetNativeRenderedWidth < 0 ||
      !Number.isFinite(targetLabelRenderedWidth) || targetLabelRenderedWidth < 0 ||
      !Number.isFinite(renderScale) || renderScale <= 0 ||
      otherWrapperRenderedWidths.some((width) => !Number.isFinite(width) || width < 0)) return;
  const targetAvailableWidth = cellRenderedWidth - otherWrapperRenderedWidths.reduce((total, width) => total + width, 0);
  // Do not claim capacity that the native label itself already exhausts.
  if (targetAvailableWidth < Math.max(targetNativeRenderedWidth, targetLabelRenderedWidth)) return 0;
  const remainingRendered = targetAvailableWidth - targetNativeRenderedWidth;
  return Math.max(0, Math.min(INLINE_HINT_MAX_WIDTH_PX, remainingRendered / renderScale - hintMarginLeftCssPixels));
}

/** Converts rendered DOMRect lengths to CSS pixels without offsetWidth rounding. */
export function calculateRenderedScale(renderedWidth: number, cssWidth: number): number | undefined {
  if (!Number.isFinite(renderedWidth) || renderedWidth <= 0 || !Number.isFinite(cssWidth) || cssWidth <= 0) return;
  return renderedWidth / cssWidth;
}

function wrapperExternalMargins(wrapper: HTMLElement, ownerWindow: Window, scale: number): number {
  const computed = ownerWindow.getComputedStyle(wrapper);
  return ((Number.parseFloat(computed.marginLeft) || 0) + (Number.parseFloat(computed.marginRight) || 0)) * scale;
}

function directWrapperMetric(wrapper: HTMLElement, selector: string): HTMLElement | undefined {
  return Array.from(wrapper.querySelectorAll<HTMLElement>(selector)).find((candidate) =>
    candidate.closest<HTMLElement>('.uir-field-wrapper.uir-inline-tag') === wrapper,
  );
}

function compositeHintMaxWidth(element: HTMLElement, hint: HTMLElement): number | undefined {
  const cell = element.closest<HTMLTableCellElement>('td');
  const wrapper = element.closest<HTMLElement>('.uir-field-wrapper.uir-inline-tag');
  if (!cell || !wrapper || wrapper.parentElement !== cell) return;
  const wrappers = Array.from(cell.children).filter((candidate): candidate is HTMLElement =>
    candidate instanceof HTMLElement && candidate.matches('.uir-field-wrapper.uir-inline-tag') && isVisible(candidate),
  );
  if (!wrappers.some((candidate) => candidate !== wrapper && candidate.getAttribute('data-field-type') === 'timeofday')) return;
  const cellRect = cell.getBoundingClientRect();
  const hintRect = hint.getBoundingClientRect();
  const ownerWindow = element.ownerDocument.defaultView ?? window;
  const computed = ownerWindow.getComputedStyle(hint);
  const marginLeft = Number.parseFloat(computed.marginLeft) || 0;
  // A cell's computed CSS width is stable across annotation order. Unlike
  // offsetWidth it preserves sub-pixel layout widths under CSS zoom.
  const cellCssWidth = Number.parseFloat(ownerWindow.getComputedStyle(cell).width);
  const scale = calculateRenderedScale(cellRect.width, cellCssWidth) ?? 1;
  const hintOuterRenderedWidth = hintRect.width + Math.max(0, marginLeft) * scale;
  const hintOccupiesWrapper = hint.isConnected && hint.closest<HTMLElement>('.uir-field-wrapper.uir-inline-tag') === wrapper;
  const wrapperMetrics = (candidate: HTMLElement) => {
    const externalMargins = wrapperExternalMargins(candidate, ownerWindow, scale);
    const labelWidth = directWrapperMetric(candidate, '.uir-label-span')?.getBoundingClientRect().width ?? 0;
    const input = directWrapperMetric(candidate, '.uir-field-input');
    const inputWidth = input?.getBoundingClientRect().width ?? 0;
    const ownedHintWidth = candidate === wrapper && hintOccupiesWrapper ? hintOuterRenderedWidth : 0;
    return {
      label: labelWidth + externalMargins,
      native: Math.max(0, inputWidth - ownedHintWidth) + externalMargins,
    };
  };
  const targetMetrics = wrapperMetrics(wrapper);
  return calculateCompositeHintMaxWidth(
    cellRect.width,
    targetMetrics.native,
    targetMetrics.label,
    wrappers.filter((candidate) => candidate !== wrapper).map((candidate) => {
      const metrics = wrapperMetrics(candidate);
      return Math.max(metrics.label, metrics.native);
    }),
    marginLeft,
    scale,
  );
}

function updateHintMaxWidth(hint: HTMLElement, element?: HTMLElement): void {
  const compositeWidth = element ? compositeHintMaxWidth(element, hint) : undefined;
  const maxWidth = compositeWidth === undefined ? '12rem' : `${compositeWidth}px`;
  if (hint.style.maxWidth !== maxWidth) hint.style.maxWidth = maxWidth;
}

function styleHint(hint: HTMLElement, element?: HTMLElement): void {
  hint.style.color = 'var(--nsp-theme-muted, #52606d)';
  // Native search filters place date and time wrappers side by side with
  // vertical-align: bottom. A block hint makes only the date wrapper taller,
  // which drops its time sibling below the date input. Keep this owned note on
  // the same line, bounded to a useful preview width; the full text remains in
  // the DOM and title for assistive/hover access.
  hint.style.display = 'inline-block';
  hint.style.verticalAlign = 'middle';
  updateHintMaxWidth(hint, element);
  hint.style.overflow = 'hidden';
  hint.style.textOverflow = 'ellipsis';
  hint.style.whiteSpace = 'nowrap';
  hint.style.fontSize = '11px';
  hint.style.lineHeight = '1.35';
  hint.style.marginLeft = '6px';
}

function updateHint(state: ActiveHint): void {
  state.target = createTarget(state.element, state.target.kind, state.target.label);
  const text = hintText(state.target);
  if (state.hint.textContent !== text) state.hint.textContent = text;
  if (state.hint.title !== text) state.hint.title = text;
  updateHintMaxWidth(state.hint, state.element);
  // Other field decorators may legitimately occupy the immediate sibling slot.
  // Relocate only when our own hint no longer shares the field's parent.
  const isTextControl = state.element.matches('input, textarea');
  if (state.placement) {
    const current = isTextControl && acquireScriptFilterDecoration(state.element as HTMLInputElement, 'date', state.hint);
    if (!current) {
      state.placement.dispose();
      state.placement = undefined;
    }
  }
  if (!state.placement && (!state.hint.isConnected || state.element.parentElement !== state.hint.parentElement)) {
    state.hint.remove();
    state.hint.setAttribute('data-nsp-script-filter-annotation', 'date');
    state.placement = isTextControl
      ? acquireScriptFilterDecoration(state.element as HTMLInputElement, 'date', state.hint)
      : undefined;
    if (!state.placement) state.element.insertAdjacentElement('afterend', state.hint);
  }
  state.placement?.update();
}

function attachHint(target: DateTimeFormatTarget): boolean {
  const existing = activeHints.get(target.element);
  if (existing) {
    updateHint(existing);
    return false;
  }

  const next = target.element.nextElementSibling;
  if (next?.getAttribute(HINT_ATTR) === '1') {
    const hint = next as HTMLElement;
    styleHint(hint, target.element);
    const state: ActiveHint = {
      element: target.element,
      hint,
      onInput: () => {
        const current = activeHints.get(target.element);
        if (current) updateHint(current);
      },
      target,
    };
    activeHints.set(target.element, state);
    target.element.setAttribute(TARGET_ATTR, '1');
    target.element.addEventListener('input', state.onInput);
    target.element.addEventListener('change', state.onInput);
    updateHint(state);
    return false;
  }

  const hint = (target.element.ownerDocument ?? document).createElement('span');
  hint.setAttribute(HINT_ATTR, '1');
  hint.setAttribute('role', 'note');
  styleHint(hint, target.element);

  const state: ActiveHint = {
    element: target.element,
    hint,
    onInput: () => {
      const current = activeHints.get(target.element);
      if (current) updateHint(current);
    },
    target,
  };
  updateHint(state);
  activeHints.set(target.element, state);
  target.element.setAttribute(TARGET_ATTR, '1');
  target.element.addEventListener('input', state.onInput);
  target.element.addEventListener('change', state.onInput);
  return true;
}

function releaseHint(element: HTMLElement): void {
  const state = activeHints.get(element);
  if (!state) return;
  element.removeEventListener('input', state.onInput);
  element.removeEventListener('change', state.onInput);
  element.removeAttribute(TARGET_ATTR);
  state.placement?.dispose();
  state.hint.remove();
  activeHints.delete(element);
}

export function attachDateTimeFormatAssistant(
  root: ParentNode = document,
  url = location.href,
): number {
  const targets = findDateTimeFormatTargets(root, url);
  const currentElements = new Set(targets.map((target) => target.element));
  const doc = ownerDocument(root);
  const isDocumentRoot = 'documentElement' in root;
  for (const element of Array.from(activeHints.keys())) {
    const isInScope = isDocumentRoot
      ? element.ownerDocument === doc
      : 'contains' in root && root.contains(element);
    if (!element.isConnected || (isInScope && !currentElements.has(element))) {
      releaseHint(element);
    }
  }
  let attached = 0;
  for (const target of targets) {
    if (attachHint(target)) attached += 1;
  }
  return attached;
}

export function cleanupDateTimeFormatAssistant(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  removeResizeListener?.();
  removeResizeListener = undefined;

  for (const element of Array.from(activeHints.keys())) releaseHint(element);
  activeDocument?.querySelectorAll(`[${HINT_ATTR}="1"]`).forEach((hint) => hint.remove());
  activeDocument?.querySelectorAll(`[${TARGET_ATTR}="1"]`).forEach((target) => target.removeAttribute(TARGET_ATTR));
  activeDocument = undefined;
  activeUrl = '';
}

function resolveDateTimeContentTarget(context: FeatureContext, panelDocument = document) {
  return resolveFeatureContentTarget(
    context,
    panelDocument,
    (pathname) => /^\/app\//i.test(pathname) && /\.nl$/i.test(pathname),
  );
}

function useDateTimeContentTarget(context: FeatureContext): void {
  const target = resolveDateTimeContentTarget(context, context.uiAdapter?.hostDocument ?? document);
  if (activeDocument && activeDocument !== target.contentDocument) {
    for (const element of Array.from(activeHints.keys())) {
      if (element.ownerDocument === activeDocument) releaseHint(element);
    }
  }
  activeDocument = target.contentDocument;
  activeUrl = target.expectedUrl;
}

function refresh(): void {
  attachDateTimeFormatAssistant(activeDocument ?? document, activeUrl || location.href);
}

export function buildDateTimeFormatReport(root: ParentNode = document, url = location.href): DateTimeFormatReport {
  return {
    targets: findDateTimeFormatTargets(root, url).map((target) => ({
      example: target.example,
      id: target.id,
      kind: target.kind,
      label: target.label,
      parsedPreview: target.parsedPreview,
      value: target.value,
    })),
    url: sanitizeNetSuiteUrl(url),
  };
}

export function renderDateTimeFormatAssistantPanel(
  container: HTMLElement,
  context: FeatureContext = { url: location.href },
): void {
  const ownerDocument = container.ownerDocument;
  const target = resolveDateTimeContentTarget(context, ownerDocument);
  const report = buildDateTimeFormatReport(target.contentDocument, target.expectedUrl);
  const root = ownerDocument.createElement('div');
  root.dataset.nspDatetimeFormatAssistantPanel = '1';
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = report.targets.length
    ? `${report.targets.length} ${t('datetimeFormatAssistantSummary', 'visible date/time field(s) detected. Values are not changed.')}`
    : t('datetimeFormatAssistantNoTargets', 'No visible date or time fields were detected on this page.');
  root.append(summary);

  if (report.targets.length) {
    const { table, body } = createDataTable(
      [
        t('datetimeFormatAssistantKindHeader', 'Kind'),
        t('datetimeFormatAssistantFieldHeader', 'Field'),
        t('datetimeFormatAssistantValueHeader', 'Value'),
        t('datetimeFormatAssistantExampleHeader', 'Example'),
        t('datetimeFormatAssistantParsedHeader', 'Parsed preview'),
      ],
      {
        caption: t('datetimeFormatAssistantTableCaption', 'Visible date/time fields'),
        document: ownerDocument,
      },
    );
    for (const target of report.targets.slice(0, 100)) {
      const row = ownerDocument.createElement('tr');
      for (const value of [target.kind, `${target.label} (${target.id})`, target.value, target.example, target.parsedPreview]) {
        const cell = ownerDocument.createElement('td');
        cell.textContent = value;
        row.append(cell);
      }
      body.append(row);
    }
    root.append(table);
  }

  container.textContent = '';
  container.append(root);
}

let refreshTimeout: number | undefined;

function isSelfMutation(mutations: MutationRecord[]): boolean {
  return mutations.every((m) => {
    const targetEl = m.target instanceof HTMLElement ? m.target : m.target.parentElement;
    if (targetEl?.hasAttribute(HINT_ATTR) || targetEl?.closest(`[${HINT_ATTR}]`)) {
      return true;
    }
    if (m.type === 'attributes' && (m.attributeName === TARGET_ATTR || m.attributeName === HINT_ATTR)) {
      return true;
    }
    if (m.type === 'childList') {
      const addedAreHints = Array.from(m.addedNodes).every(
        (n) => n instanceof HTMLElement && (n.hasAttribute(HINT_ATTR) || Boolean(n.closest?.(`[${HINT_ATTR}]`)) || Boolean(n.querySelector?.(`[${HINT_ATTR}]`))),
      );
      const removedAreHints = Array.from(m.removedNodes).every(
        (n) => n instanceof HTMLElement && (n.hasAttribute(HINT_ATTR) || Boolean(n.closest?.(`[${HINT_ATTR}]`)) || Boolean(n.querySelector?.(`[${HINT_ATTR}]`))),
      );
      if (addedAreHints && removedAreHints) return true;
    }
    return false;
  });
}

function scheduleRefresh(): void {
  const ownerWindow = activeDocument?.defaultView ?? window;
  if (refreshTimeout) ownerWindow.clearTimeout(refreshTimeout);
  refreshTimeout = ownerWindow.setTimeout(() => {
    refreshTimeout = undefined;
    refresh();
  }, 300);
}

function onDomMutation(mutations: MutationRecord[]): void {
  if (isSelfMutation(mutations)) return;
  scheduleRefresh();
}

function subscribeToActiveDocument(): void {
  unsubscribeMutations?.();
  removeResizeListener?.();
  unsubscribeMutations = subscribeDomMutations(
    FEATURE_ID,
    onDomMutation,
    activeDocument?.documentElement ?? document.documentElement,
  );
  const ownerWindow = activeDocument?.defaultView;
  if (ownerWindow) {
    ownerWindow.addEventListener('resize', scheduleRefresh);
    removeResizeListener = () => ownerWindow.removeEventListener('resize', scheduleRefresh);
  } else {
    removeResizeListener = undefined;
  }
}

const entry: FeatureEntry = {
  onEnable(context) {
    const previousWindow = activeDocument?.defaultView ?? window;
    if (refreshTimeout) previousWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    useDateTimeContentTarget(context);
    refresh();
    subscribeToActiveDocument();
    // The first hint is measured while it is still detached. Reconcile once
    // after this activation turn so co-enabled inline decorators are measured
    // from the connected, rendered group regardless of activation order.
    scheduleRefresh();
  },
  onDisable() {
    if (refreshTimeout) (activeDocument?.defaultView ?? window).clearTimeout(refreshTimeout);
    cleanupDateTimeFormatAssistant();
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: FEATURE_ID, context });
  },
  onPageLoad(context) {
    const previousWindow = activeDocument?.defaultView ?? window;
    if (refreshTimeout) previousWindow.clearTimeout(refreshTimeout);
    refreshTimeout = undefined;
    useDateTimeContentTarget(context);
    refresh();
    subscribeToActiveDocument();
    scheduleRefresh();
  },
  renderPanel(container, context) {
    renderDateTimeFormatAssistantPanel(container, context);
  },
};

export default entry;
