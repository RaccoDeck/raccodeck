import { isSelectElement } from '../../core/dom/elements';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { translate } from '../../ui/i18n';

export const APPLIED_ATTR = 'data-nsp-msh-applied';
export const OPT_APPLIED_ATTR = 'data-nsp-msh-leaf';
export const COUNTER_ATTR = 'data-nsp-msh-counter';
export const SEPARATOR = ' : ';
export const INDENT_SPACES = '\u00A0\u00A0\u00A0';
export const BRANCH_CONNECTOR = '└─ ';

const CUSTOM_MULTISELECT_SELECTOR =
  'span.uir-multiselect[data-fieldtype="multiselect"], div.ns-multi-dropdown, div.dropdownDiv, oj-select-many';

let unsubscribeMutations: (() => void) | undefined;

export interface HierarchyFormatResult {
  depth: number;
  displayText: string;
  isHierarchical: boolean;
  leaf: string;
  original: string;
}

export function formatHierarchyOption(text: string): HierarchyFormatResult {
  const parts = text.split(SEPARATOR);
  if (parts.length <= 1) {
    return {
      depth: 0,
      displayText: text,
      isHierarchical: false,
      leaf: text,
      original: text,
    };
  }

  const depth = parts.length - 1;
  const leaf = parts[depth];
  const indent = INDENT_SPACES.repeat(depth);
  const displayText = `${indent}${BRANCH_CONNECTOR}${leaf}`;

  return {
    depth,
    displayText,
    isHierarchical: true,
    leaf,
    original: text,
  };
}

export function applyHierarchyToOption(opt: HTMLElement | HTMLOptionElement): boolean {
  if (opt.getAttribute(OPT_APPLIED_ATTR) === 'true') return false;

  const original = opt.textContent ?? '';
  const result = formatHierarchyOption(original);
  if (!result.isHierarchical) return false;

  const prevTitle = opt.getAttribute('title') ?? '';
  opt.dataset.nspMshOriginal = original;
  opt.dataset.nspMshOrigTitle = prevTitle;

  opt.textContent = result.displayText;
  opt.title = prevTitle ? `${original}\n${prevTitle}` : original;
  opt.setAttribute(OPT_APPLIED_ATTR, 'true');

  return true;
}

export function restoreOption(opt: HTMLElement | HTMLOptionElement): void {
  if (opt.dataset.nspMshOriginal !== undefined) {
    opt.textContent = opt.dataset.nspMshOriginal;
  }
  const prevTitle = opt.dataset.nspMshOrigTitle;
  if (prevTitle) {
    opt.setAttribute('title', prevTitle);
  } else {
    opt.removeAttribute('title');
  }

  opt.removeAttribute(OPT_APPLIED_ATTR);
  delete opt.dataset.nspMshOriginal;
  delete opt.dataset.nspMshOrigTitle;
}

export function findFieldLabelElement(wrapper: HTMLElement): HTMLElement | null {
  const doc = wrapper.ownerDocument ?? document;
  if (wrapper.id) {
    const escapedId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(wrapper.id) : wrapper.id.replace(/["\\]/g, '\\$&');
    const directLabel = doc.querySelector<HTMLElement>(`label[for="${escapedId}"], oj-label[for="${escapedId}"]`);
    if (directLabel) return directLabel;
  }
  const labelledBy = wrapper.getAttribute('aria-labelledby');
  if (labelledBy) {
    const directLabel = doc.getElementById(labelledBy);
    if (directLabel) return directLabel;
  }

  let current: HTMLElement | null = wrapper;
  while (current) {
    const fieldWrapper: HTMLElement | null = current.parentElement?.closest(
      '.uir-field-wrapper, tr, td, .form-group, .oj-form-layout, .oj-form-control-container, [data-automation-id], [data-testid], [data-nsps-type="field"]',
    ) as HTMLElement | null;
    if (!fieldWrapper) break;
    const foundLabel = fieldWrapper.querySelector<HTMLElement>(
      '.uir-label-span, label, .form-label, oj-label, .oj-label, [data-automation-id*="label"], [data-testid*="label"], [data-nsps-type="label"]',
    );
    if (foundLabel && foundLabel !== wrapper && !foundLabel.contains(wrapper)) {
      return foundLabel;
    }
    current = fieldWrapper;
  }

  return null;
}

export function getSelectionMetrics(wrapper: HTMLElement | HTMLSelectElement): {
  selected: number;
  total: number;
} {
  if (isSelectElement(wrapper)) {
    const options = Array.from(wrapper.options);
    const selected = options.filter((o) => o.selected).length;
    return { selected, total: options.length };
  }

  // Check NetSuite dropdown div options / Next UI oj-select-many
  const selectedNodes = wrapper.querySelectorAll(
    '.dropdownDiv td.dropdownSelected, .uir-multiselect-option[aria-selected="true"], [role="option"][aria-selected="true"], oj-option[selected], .oj-select-choice, .oj-select-many-choice',
  );
  const totalNodes = wrapper.querySelectorAll(
    '.dropdownDiv td.dropdownSelected, .dropdownDiv td.dropdownNotSelected, .uir-multiselect-option, [role="option"], oj-option',
  );

  let selected = selectedNodes.length;
  const total = totalNodes.length;

  // Next UI JET fallback: inspect wrapper.value array property if present
  if (selected === 0 && 'value' in wrapper && Array.isArray((wrapper as unknown as { value?: unknown[] }).value)) {
    selected = (wrapper as unknown as { value: unknown[] }).value.length;
  }

  return {
    selected,
    total,
  };
}

export function updateMultiselectCounter(
  wrapper: HTMLElement | HTMLSelectElement,
  counter: HTMLElement,
): void {
  const { selected, total } = getSelectionMetrics(wrapper);
  if (total === 0 && selected === 0) {
    if (counter.style.display !== 'none') counter.style.display = 'none';
    return;
  }

  if (counter.style.display !== 'inline-flex') counter.style.display = 'inline-flex';
  const text = total > 0 ? `${selected} / ${total}` : `${selected}`;
  if (counter.textContent !== text) counter.textContent = text;
  const title = translate('multiselectHierarchyTreeCounterTooltip', {
    fallback: 'Selected items: {selected} of {total}',
    params: { selected, total: total > 0 ? total : selected },
  });
  if (counter.title !== title) counter.title = title;

  const visualState = selected > 0 ? 'selected' : 'empty';
  if (counter.dataset.nspMshState !== visualState) {
    counter.dataset.nspMshState = visualState;
    if (selected > 0) {
      counter.style.background = '#e0f2fe';
      counter.style.color = '#0369a1';
      counter.style.borderColor = '#bae6fd';
    } else {
      counter.style.background = '#f1f5f9';
      counter.style.color = '#64748b';
      counter.style.borderColor = '#cbd5e1';
    }
  }
}

export function createCounterBadge(doc: Document): HTMLElement {
  const badge = doc.createElement('span');
  badge.setAttribute(COUNTER_ATTR, 'true');
  badge.style.cssText =
    'display:none;align-items:center;margin-left:6px;padding:1px 6px;' +
    'font-size:10px;line-height:1.2;font-weight:600;font-variant-numeric:tabular-nums;' +
    'border-radius:10px;border:1px solid #cbd5e1;background:#f1f5f9;color:#64748b;' +
    'vertical-align:middle;cursor:default;user-select:none;transition:all 0.15s ease-in-out;';
  return badge;
}

export function formatMultiselectControl(
  control: HTMLElement | HTMLSelectElement,
  doc: Document = control.ownerDocument,
): boolean {
  let changed = false;

  // 1. If it's a native <select multiple>
  if (isSelectElement(control)) {
    for (const opt of Array.from(control.options)) {
      if (applyHierarchyToOption(opt)) {
        changed = true;
      }
    }
  } else {
    // 2. Custom NetSuite multiselect elements
    const optionElements = Array.from(
      control.querySelectorAll<HTMLElement>(
        '.dropdownDiv .uir-multiselect-option, .dropdownDiv td.dropdownSelected, .dropdownDiv td.dropdownNotSelected, oj-option, [role="option"]',
      ),
    );
    for (const opt of optionElements) {
      if (applyHierarchyToOption(opt)) {
        changed = true;
      }
    }
  }

  // 3. Counter Badge Attachment
  const labelEl = findFieldLabelElement(control);
  if (labelEl && !labelEl.querySelector(`[${COUNTER_ATTR}]`)) {
    const counter = createCounterBadge(doc);
    updateMultiselectCounter(control, counter);
    labelEl.append(counter);

    // Update counter on change
    control.addEventListener('change', () => updateMultiselectCounter(control, counter));
    if (!isSelectElement(control)) {
      control.addEventListener('ojValueUpdated', () => updateMultiselectCounter(control, counter));
    }
  } else if (labelEl) {
    const existingCounter = labelEl.querySelector<HTMLElement>(`[${COUNTER_ATTR}]`);
    if (existingCounter) {
      updateMultiselectCounter(control, existingCounter);
    }
  }

  if (control.getAttribute(APPLIED_ATTR) !== 'true') {
    control.setAttribute(APPLIED_ATTR, 'true');
  }
  return changed;
}

export function formatAllMultiselects(root: ParentNode = document): number {
  const doc = root instanceof Document ? root : root.ownerDocument ?? document;
  let formattedCount = 0;

  const roots: ParentNode[] = [root];
  try {
    const iframes = root.querySelectorAll('iframe');
    for (const iframe of Array.from(iframes)) {
      try {
        const iframeDoc = iframe.contentDocument;
        if (iframeDoc && iframeDoc.body) {
          roots.push(iframeDoc);
        }
      } catch {
        // Cross-realm or cross-origin boundary
      }
    }
  } catch {
    // querySelectorAll failed
  }

  for (const currentRoot of roots) {
    const currentDoc = currentRoot instanceof Document ? currentRoot : currentRoot.ownerDocument ?? doc;

    // Native multiselects
    const selects = Array.from(currentRoot.querySelectorAll<HTMLSelectElement>('select[multiple]'));
    for (const sel of selects) {
      if (formatMultiselectControl(sel, currentDoc)) {
        formattedCount++;
      }
    }

    // NetSuite custom multiselect widgets
    const customCandidates = Array.from(
      currentRoot.querySelectorAll<HTMLElement>(CUSTOM_MULTISELECT_SELECTOR),
    );
    const customCandidateSet = new Set(customCandidates);
    const customWrappers = customCandidates.filter((wrapper) => {
      const ancestor = wrapper.parentElement?.closest<HTMLElement>(CUSTOM_MULTISELECT_SELECTOR);
      return !ancestor || !customCandidateSet.has(ancestor);
    });
    for (const wrapper of customWrappers) {
      if (formatMultiselectControl(wrapper, currentDoc)) {
        formattedCount++;
      }
    }
  }

  return formattedCount;
}

export function cleanupMultiselectHierarchy(doc: Document = document): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;

  const docs: Document[] = [doc];
  try {
    const iframes = doc.querySelectorAll('iframe');
    for (const iframe of Array.from(iframes)) {
      try {
        if (iframe.contentDocument) docs.push(iframe.contentDocument);
      } catch {
        // Cross-realm or cross-origin boundary
      }
    }
  } catch {
    // querySelectorAll failed
  }

  for (const d of docs) {
    // Restore options
    d.querySelectorAll<HTMLElement | HTMLOptionElement>(`[${OPT_APPLIED_ATTR}]`).forEach(restoreOption);

    // Remove counters
    d.querySelectorAll(`[${COUNTER_ATTR}]`).forEach((counter) => counter.remove());

    // Remove wrapper attribute
    d.querySelectorAll(`[${APPLIED_ATTR}]`).forEach((el) => el.removeAttribute(APPLIED_ATTR));
  }
}

export function initializeMultiselectHierarchy(context?: FeatureContext): void {
  const targetDoc = context?.uiAdapter?.contentDocument ?? document;

  cleanupMultiselectHierarchy(targetDoc);

  formatAllMultiselects(targetDoc);

  unsubscribeMutations = subscribeDomMutations(
    'multiselect-hierarchy-tree',
    () => {
      formatAllMultiselects(targetDoc);
    },
    targetDoc.body,
  );
}

const entry: FeatureEntry = {
  onEnable(context) {
    initializeMultiselectHierarchy(context);
    context.scope?.add(() =>
      cleanupMultiselectHierarchy(context.uiAdapter?.contentDocument ?? document),
    );
  },
  onDisable(context) {
    cleanupMultiselectHierarchy(context?.uiAdapter?.contentDocument ?? document);
  },
  onPageLoad(context) {
    initializeMultiselectHierarchy(context);
    context.scope?.add(() =>
      cleanupMultiselectHierarchy(context.uiAdapter?.contentDocument ?? document),
    );
  },
};

export default entry;
