import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { getFeatureHostDocument as getHostDocument } from '../../core/dom/document';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { claimOverlay, OVERLAY_LANE, OVERLAY_LAYER, type OverlayLease } from '../../core/ui-kit/overlay-layer-manager';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { safeUrl } from '../../core/utils/url';
import { t } from '../../ui/i18n';
import { acquireScriptFilterDecoration, type ScriptFilterDecorationLease } from '../../core/netsuite/script-filter-decorations';

const FIELD_ATTR = 'data-nsp-mlc-field';
const COUNTER_ATTR = 'data-nsp-maxlength-counter';
const BOUNDED_FIELDS = [
  'input[maxlength]',
  'textarea[maxlength]',
  'input[data-maxlength]',
  'textarea[data-maxlength]',
  'input[onchange*="onchange_field_maxlen"]',
  'textarea[onchange*="onchange_field_maxlen"]',
].join(',');
const IGNORED_INPUT_TYPES = new Set(['hidden', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file']);

export interface MaxlengthFieldInfo {
  currentLength: number;
  id?: string;
  maxLength: number;
  name?: string;
  tagName: string;
}

let stopActiveCounters: (() => void) | undefined;
type CounterField = HTMLInputElement | HTMLTextAreaElement;
interface FieldCounterState {
  counter: HTMLElement;
  fieldRef: WeakRef<CounterField>;
  maxLength: number;
  signal?: AbortSignal;
  removeListeners: () => void;
  placement?: ScriptFilterDecorationLease;
}
const fieldCounters = new WeakMap<CounterField, FieldCounterState>();
const counterFields = new WeakMap<HTMLElement, CounterField>();
// Enumerate this owner's bindings even when a peer has detached its counter.
// Weak document keys and weak field references do not retain discarded pages or
// detached native inputs. Scans prune collected references; release removes live ones.
const documentFields = new WeakMap<Document, Set<WeakRef<CounterField>>>();

function* ownedFields(doc: Document): Generator<CounterField> {
  const refs = documentFields.get(doc);
  if (!refs) return;
  for (const ref of refs) {
    const field = ref.deref();
    if (field) yield field;
    else refs.delete(ref);
  }
}

function releaseFieldCounter(field: CounterField): void {
  const state = fieldCounters.get(field);
  if (!state) return;
  state.removeListeners();
  state.placement?.dispose();
  documentFields.get(field.ownerDocument)?.delete(state.fieldRef);
  counterFields.delete(state.counter);
  state.counter.remove();
  fieldCounters.delete(field);
  field.removeAttribute(FIELD_ATTR);
}

export function extractFieldMaxLength(element: HTMLElement): number {
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (element instanceof HTMLInputElement && IGNORED_INPUT_TYPES.has(element.type.toLowerCase())) {
      return 0;
    }
    const native = element.maxLength;
    if (typeof native === 'number' && native > 0 && native !== 524288 && native !== -1) {
      return native;
    }
    const onchange = element.getAttribute('onchange') || '';
    const match = /onchange_field_maxlen\s*\(\s*this\s*,\s*(\d+)/i.exec(onchange);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (parsed > 0) return parsed;
    }
    const dataMax = element.getAttribute('data-maxlength');
    if (dataMax) {
      const parsed = parseInt(dataMax, 10);
      if (parsed > 0) return parsed;
    }
  }
  return 0;
}

export function updateFieldCounter(
  field: HTMLInputElement | HTMLTextAreaElement,
  counter: HTMLElement,
  maxLength: number,
): void {
  const currentLength = (field.value ?? '').length;
  const text = `${currentLength.toLocaleString()} / ${maxLength.toLocaleString()}`;
  if (counter.textContent !== text) counter.textContent = text;
  const remaining = maxLength - currentLength;
  const title = `${remaining} character${remaining === 1 ? '' : 's'} remaining (max ${maxLength})`;
  if (counter.title !== title) counter.title = title;

  const ratio = maxLength > 0 ? currentLength / maxLength : 0;
  const color = ratio >= 1 ? 'rgb(220, 38, 38)' : ratio >= 0.9 ? 'rgb(217, 119, 6)' : 'rgb(100, 116, 139)';
  const weight = ratio >= 1 ? '700' : ratio >= 0.9 ? '600' : 'normal';
  if (counter.style.color !== color) counter.style.color = color;
  if (counter.style.fontWeight !== weight) counter.style.fontWeight = weight;
  fieldCounters.get(field)?.placement?.update();
}

function placeCounter(field: CounterField, counter: HTMLElement, lease?: ScriptFilterDecorationLease): ScriptFilterDecorationLease | undefined {
  if (lease) {
    const current = acquireScriptFilterDecoration(field, 'maxlength', counter);
    if (current) return current;
    lease.dispose();
  }
  if (counter.isConnected && counter.parentElement === field.parentElement) return;
  counter.remove();
  counter.setAttribute('data-nsp-script-filter-annotation', 'maxlength');
  const placement = acquireScriptFilterDecoration(field, 'maxlength', counter);
  if (!placement) field.insertAdjacentElement('afterend', counter);
  return placement;
}

export function attachCounterToField(
  field: HTMLInputElement | HTMLTextAreaElement,
  signal?: AbortSignal,
): HTMLElement | null {
  if (signal?.aborted) return null;

  const maxLength = extractFieldMaxLength(field);
  if (maxLength <= 0) return null;

  const tracked = fieldCounters.get(field);
  if (tracked && tracked.signal === signal && tracked.maxLength === maxLength) {
    tracked.placement = placeCounter(field, tracked.counter, tracked.placement);
    if (!field.hasAttribute(FIELD_ATTR)) field.setAttribute(FIELD_ATTR, '1');
    updateFieldCounter(field, tracked.counter, maxLength);
    return tracked.counter;
  }
  tracked?.removeListeners();

  const doc = field.ownerDocument || document;
  const counter = tracked?.counter ?? doc.createElement('span');
  counter.setAttribute(COUNTER_ATTR, '1');
  counter.className = 'nsp-maxlength-counter';
  counter.style.fontSize = '11px';
  counter.style.lineHeight = '1.2';
  counter.style.marginLeft = '6px';
  counter.style.display = 'inline-block';
  counter.style.verticalAlign = 'middle';
  counter.style.fontFamily = 'inherit';
  counter.style.color = '#64748b';
  counter.style.userSelect = 'none';

  if (!field.hasAttribute(FIELD_ATTR)) field.setAttribute(FIELD_ATTR, '1');
  const placement = placeCounter(field, counter, tracked?.placement);

  updateFieldCounter(field, counter, maxLength);

  const onUpdate = () => updateFieldCounter(field, counter, maxLength);
  const listenerOpts = signal ? { signal } : undefined;

  field.addEventListener('input', onUpdate, listenerOpts);
  field.addEventListener('keyup', onUpdate, listenerOpts);
  field.addEventListener('change', onUpdate, listenerOpts);
  const fieldRef = tracked?.fieldRef ?? new WeakRef(field);
  let refs = documentFields.get(doc);
  if (!refs) documentFields.set(doc, refs = new Set());
  refs.add(fieldRef);
  fieldCounters.set(field, {
    counter, fieldRef, maxLength, signal, placement,
    removeListeners: () => {
      field.removeEventListener('input', onUpdate);
      field.removeEventListener('keyup', onUpdate);
      field.removeEventListener('change', onUpdate);
    },
  });
  counterFields.set(counter, field);

  return counter;
}

export function scanAndAttachCounters(root: Document | HTMLElement = document, signal?: AbortSignal): number {
  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument!;
  // A peer may already have removed the annotation during native replacement.
  for (const field of ownedFields(doc)) {
    if (!field.isConnected) releaseFieldCounter(field);
  }
  const elements = root.querySelectorAll<CounterField>(BOUNDED_FIELDS);
  let count = 0;
  for (const el of elements) {
    if (attachCounterToField(el, signal)) {
      count++;
    }
  }
  return count;
}

export function teardownCounters(root: Document | HTMLElement = document): void {
  const doc = root.nodeType === 9 ? root as Document : root.ownerDocument!;
  for (const field of ownedFields(doc)) {
    const counter = fieldCounters.get(field)?.counter;
    if (root === doc || root.contains(field) || (counter && root.contains(counter))) {
      releaseFieldCounter(field);
    }
  }
  const counters = root.querySelectorAll<HTMLElement>(`[${COUNTER_ATTR}="1"]`);
  counters.forEach((counter) => {
    const field = counterFields.get(counter);
    if (field) releaseFieldCounter(field);
    else counter.remove();
  });

  const fields = root.querySelectorAll<HTMLElement>(`[${FIELD_ATTR}="1"]`);
  fields.forEach((f) => {
    const field = f as CounterField;
    releaseFieldCounter(field);
    f.removeAttribute(FIELD_ATTR);
  });
}

export function collectMaxlengthFields(root: Document | HTMLElement = document): MaxlengthFieldInfo[] {
  const fields = root.querySelectorAll<CounterField>(BOUNDED_FIELDS);
  const list: MaxlengthFieldInfo[] = [];

  fields.forEach((field) => {
    const max = extractFieldMaxLength(field);
    if (max > 0) {
      list.push({
        currentLength: (field.value ?? '').length,
        id: field.id || undefined,
        maxLength: max,
        name: field.name || undefined,
        tagName: field.tagName.toLowerCase(),
      });
    }
  });

  return list;
}

function attachSuiteletCounter(doc: Document, signal: AbortSignal): () => void {
  const view = doc.defaultView;
  if (!view) return () => {};

  const badge = doc.createElement('span');
  badge.setAttribute(COUNTER_ATTR, '1');
  badge.style.cssText = [
    'display:block', 'margin:0', 'padding:1px 5px',
    'border:1px solid #cbd5e1', 'border-radius:4px', 'background:#fff',
    'font:11px/14px system-ui,sans-serif', 'white-space:nowrap',
  ].join(';');
  let overlay: OverlayLease | undefined;
  const hide = () => {
    overlay?.release();
    overlay = undefined;
    badge.remove();
  };

  const sync = () => {
    const field = doc.activeElement;
    // Read only the field receiving input. No children or styles are added to
    // the Suitelet form, including its flex/grid containers.
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)
      || !field.isConnected || !field.matches(BOUNDED_FIELDS)) {
      hide();
      return;
    }
    const maxLength = extractFieldMaxLength(field);
    const rect = field.getBoundingClientRect();
    const width = doc.documentElement.clientWidth || view.innerWidth;
    const height = doc.documentElement.clientHeight || view.innerHeight;
    if (maxLength <= 0 || !rect.width || !rect.height
      || rect.bottom <= 0 || rect.top >= height || rect.right <= 0 || rect.left >= width) {
      hide();
      return;
    }

    updateFieldCounter(field, badge, maxLength);
    if (!overlay?.host.isConnected) {
      hide();
      overlay = claimOverlay({
        document: doc,
        owner: 'field-maxlength-counter',
        slot: 'suitelet-field',
        lane: OVERLAY_LANE.free,
        layer: OVERLAY_LAYER.inline,
      });
      overlay.host.style.pointerEvents = 'none';
    }
    const { host } = overlay;
    if (badge.parentElement !== host) host.append(badge);
    const gap = 4;
    const top = rect.bottom + gap + badge.offsetHeight <= height
      ? rect.bottom + gap
      : rect.top - badge.offsetHeight - gap;
    host.style.top = `${top}px`;
    host.style.left = `${Math.max(gap, Math.min(rect.right, width - gap) - badge.offsetWidth)}px`;
    host.style.visibility = top >= 0 ? 'visible' : 'hidden';
  };

  const capture = { capture: true, signal };
  doc.addEventListener('focusin', sync, capture);
  doc.addEventListener('focusout', hide, capture);
  doc.addEventListener('input', sync, capture);
  doc.addEventListener('change', sync, capture);
  view.addEventListener('scroll', sync, { ...capture, passive: true });
  view.addEventListener('resize', sync, { signal });
  const unsubscribe = subscribeDomMutations('field-maxlength-counter', sync, doc.documentElement);
  sync();
  return () => {
    unsubscribe();
    hide();
  };
}

export function renderMaxlengthPanel(container: HTMLElement, sourceDocument: Document = container.ownerDocument): void {
  const panelDocument = container.ownerDocument;
  const root = panelDocument.createElement('section');
  root.style.padding = '12px';

  const heading = panelDocument.createElement('h3');
  heading.textContent = t('fieldMaxlengthCounterPanelTitle', 'Field Character Limits');
  heading.style.margin = '0 0 8px 0';
  heading.style.fontSize = '14px';
  root.append(heading);

  const fields = collectMaxlengthFields(sourceDocument);
  const intro = panelDocument.createElement('p');
  intro.style.fontSize = '12px';
  intro.style.color = '#64748b';
  intro.style.marginBottom = '12px';
  intro.textContent = fields.length > 0
    ? t('fieldMaxlengthCounterFieldsFound', `Tracking character limits for ${fields.length} field(s) on this page.`)
    : t('fieldMaxlengthCounterNoFields', 'No bounded text fields detected on this page.');
  root.append(intro);

  if (fields.length > 0) {
    const table = panelDocument.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '12px';

    const thead = panelDocument.createElement('thead');
    thead.innerHTML = `
      <tr style="border-bottom: 2px solid #cbd5e1; text-align: left;">
        <th style="padding: 6px;">Field</th>
        <th style="padding: 6px;">Type</th>
        <th style="padding: 6px;">Used</th>
        <th style="padding: 6px;">Max</th>
        <th style="padding: 6px;">Status</th>
      </tr>
    `;
    table.append(thead);

    const tbody = panelDocument.createElement('tbody');
    for (const f of fields) {
      const tr = panelDocument.createElement('tr');
      tr.style.borderBottom = '1px solid #e2e8f0';

      const ratio = f.maxLength > 0 ? f.currentLength / f.maxLength : 0;
      let statusColor = '#10b981';
      let statusText = 'OK';
      if (ratio >= 1.0) {
        statusColor = '#dc2626';
        statusText = 'Full / Exceeded';
      } else if (ratio >= 0.9) {
        statusColor = '#d97706';
        statusText = 'Near Limit';
      }

      tr.innerHTML = `
        <td style="padding: 6px; font-weight: 500;"></td>
        <td style="padding: 6px; color: #64748b;">${f.tagName}</td>
        <td style="padding: 6px;">${f.currentLength.toLocaleString()}</td>
        <td style="padding: 6px;">${f.maxLength.toLocaleString()}</td>
        <td style="padding: 6px; color: ${statusColor}; font-weight: 600;">${statusText}</td>
      `;
      tr.cells[0].textContent = f.name || f.id || '(unnamed)';
      tbody.append(tr);
    }
    table.append(tbody);
    root.append(table);
  }

  container.replaceChildren(root);
}

const entry: FeatureEntry = {
  onEnable(context) {
    const doc = getHostDocument(context);
    stopActiveCounters?.();
    // Remove only this owner's old residue, including pre-fix duplicates.
    teardownCounters(doc);
    const controller = new AbortController();
    const { signal } = controller;
    const suitelet = /\/scriptlet\.nl$/i.test(safeUrl(context.url)?.pathname ?? '');
    if (!suitelet) scanAndAttachCounters(doc, signal);
    const stopPlacement = suitelet
      ? attachSuiteletCounter(doc, signal)
      : subscribeDomMutations('field-maxlength-counter', () => scanAndAttachCounters(doc, signal), doc.documentElement);

    const stop = () => {
      if (stopActiveCounters !== stop) return;
      stopActiveCounters = undefined;
      controller.abort();
      stopPlacement();
      teardownCounters(doc);
    };
    stopActiveCounters = stop;
    context.scope?.add(stop);
  },
  onDisable() {
    stopActiveCounters?.();
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'field-maxlength-counter', context });
  },
  renderPanel(container, context) {
    renderMaxlengthPanel(container, getHostDocument(context));
  },
};

export default entry;
