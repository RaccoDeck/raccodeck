import { isSelectElement } from '../../core/dom/elements';
import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { appendCopyButton } from '../../core/ui-kit/content';
import { installPointerDocumentListeners, removePointerDocumentListeners } from '../../core/dom/pointer-listeners';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { inspectFieldOptions, type FieldOptionGroup } from '../../core/netsuite/field-options';

const TARGET_ATTR = 'data-nsp-multiselect-resizer';
const HANDLE_ATTR = 'data-nsp-multiselect-resizer-handle';
const BADGE_ATTR = 'data-nsp-multiselect-toolkit-badge';
const ORIGINAL_TARGET_POSITION_ATTR = 'data-nsp-multiselect-resizer-original-position';
const NETSUITE_DRAG_CORNER_ICON = '/uirefresh/img/drag-corner.svg';

interface OriginalTargetStyle {
  maxWidth: string;
  minHeight: string;
  minWidth: string;
  height: string;
  width: string;
}

interface ActiveDrag {
  minHeight: number;
  minWidth: number;
  startHeight: number;
  target: HTMLElement;
  startWidth: number;
  startX: number;
  startY: number;
}

const originalStyles = new Map<HTMLElement, OriginalTargetStyle>();
let activeDrag: ActiveDrag | undefined;
let minWidth = 180;
let minHeight = 96;
let unsubscribeMutations: (() => void) | undefined;
let listenerDocument: Document | undefined;
let activeDocument: Document = document;
let activeUrl = location.href;

export interface MultiselectToolkitField {
  fieldId: string;
  hierarchyDepth: number;
  label: string;
  optionCount: number;
  selectedCount: number;
  selectedOptions: string[];
}

export interface MultiselectToolkitReport {
  fields: MultiselectToolkitField[];
  totalOptions: number;
  totalSelected: number;
  url: string;
}

function getTargetSize(target: HTMLElement): { height: number; width: number } {
  const rect = target.getBoundingClientRect();
  const parsedWidth = Number.parseInt(target.style.width, 10);
  const parsedHeight = Number.parseInt(target.style.height, 10);
  return {
    height: Math.round(rect.height) || parsedHeight || target.offsetHeight || minHeight,
    width: Math.round(rect.width) || parsedWidth || target.offsetWidth || minWidth,
  };
}

export function resizeMultiselect(
  target: HTMLElement,
  width: number,
  height: number,
  minimumWidth = minWidth,
  minimumHeight = minHeight,
): void {
  const nextWidth = Math.max(minimumWidth, Math.round(width));
  const nextHeight = Math.max(minimumHeight, Math.round(height));
  target.style.width = `${nextWidth}px`;
  target.style.height = `${nextHeight}px`;
}

function beginDrag(target: HTMLElement, event: MouseEvent): void {
  const size = getTargetSize(target);
  activeDrag = {
    minHeight,
    minWidth,
    startHeight: size.height,
    startWidth: size.width,
    target,
    startX: event.clientX,
    startY: event.clientY,
  };
  event.preventDefault();
}

function handleMouseMove(event: MouseEvent): void {
  if (!activeDrag) return;
  resizeMultiselect(
    activeDrag.target,
    activeDrag.startWidth + event.clientX - activeDrag.startX,
    activeDrag.startHeight + event.clientY - activeDrag.startY,
    activeDrag.minWidth,
    activeDrag.minHeight,
  );
}

const handleMouseUp = (): void => { activeDrag = undefined; };
const ensureDocumentListeners = (targetDocument: Document): void => {
  listenerDocument = installPointerDocumentListeners(targetDocument, listenerDocument, handleMouseMove, handleMouseUp);
};
const removeDocumentListeners = (): void => {
  listenerDocument = removePointerDocumentListeners(listenerDocument, handleMouseMove, handleMouseUp);
};

function rememberStyle(target: HTMLElement): void {
  if (originalStyles.has(target)) return;
  originalStyles.set(target, {
    height: target.style.height,
    maxWidth: target.style.maxWidth,
    minHeight: target.style.minHeight,
    minWidth: target.style.minWidth,
    width: target.style.width,
  });
}

function createHandle(target: HTMLElement): HTMLElement {
  const ownerDocument = target.ownerDocument;
  const handle = ownerDocument.createElement('div');
  handle.className = 'nsp-multiselect-resizer-grip';
  handle.title = 'Drag to resize this NetSuite multiselect';
  handle.setAttribute(HANDLE_ATTR, '1');
  handle.setAttribute('data-resize', 'both');
  handle.setAttribute('aria-hidden', 'true');
  handle.style.boxSizing = 'border-box';
  handle.style.cursor = 'nwse-resize';
  handle.style.display = 'inline-block';
  handle.style.height = '18px';
  handle.style.marginLeft = '-18px';
  handle.style.position = 'relative';
  handle.style.left = '-2px';
  handle.style.top = '-2px';
  handle.style.userSelect = 'none';
  handle.style.verticalAlign = 'bottom';
  handle.style.width = '18px';
  handle.style.zIndex = '20';
  handle.addEventListener('mousedown', (event) => beginDrag(target, event));

  const nativeCorner = ownerDocument.createElement('span');
  nativeCorner.style.backgroundImage = `url("${NETSUITE_DRAG_CORNER_ICON}")`;
  nativeCorner.style.backgroundPosition = 'center';
  nativeCorner.style.backgroundRepeat = 'no-repeat';
  nativeCorner.style.backgroundSize = '13px 13px';
  nativeCorner.style.bottom = '1px';
  nativeCorner.style.display = 'block';
  nativeCorner.style.height = '15px';
  nativeCorner.style.pointerEvents = 'none';
  nativeCorner.style.position = 'absolute';
  nativeCorner.style.right = '1px';
  nativeCorner.style.width = '15px';
  handle.append(nativeCorner);

  return handle;
}

function createToolkitBadge(field: MultiselectToolkitField | undefined, ownerDocument: Document): HTMLElement {
  const badge = ownerDocument.createElement('span');
  badge.setAttribute(BADGE_ATTR, '1');
  badge.style.background = '#eef2ff';
  badge.style.border = '1px solid #c7d2fe';
  badge.style.borderRadius = '999px';
  badge.style.color = '#1e1b4b';
  badge.style.display = 'inline-block';
  badge.style.fontSize = '11px';
  badge.style.lineHeight = '18px';
  badge.style.marginLeft = '6px';
  badge.style.padding = '0 7px';
  badge.style.verticalAlign = 'middle';

  if (!field) {
    badge.textContent = 'multiselect';
    badge.title = 'RaccoDeck detected a visible NetSuite multiselect.';
    return badge;
  }

  const hierarchy = field.hierarchyDepth > 0 ? ` | hierarchy depth ${field.hierarchyDepth}` : '';
  badge.textContent = `${field.selectedCount}/${field.optionCount} selected`;
  badge.title = `${field.label} (${field.fieldId})${hierarchy}`;
  return badge;
}

function isVisibleTarget(target: HTMLElement): boolean {
  for (let current: HTMLElement | null = target; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    const style = current.ownerDocument.defaultView?.getComputedStyle(current);
    if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
  }
  return true;
}

function isSupportedTarget(target: HTMLElement): boolean {
  if (target.closest(`[${HANDLE_ATTR}]`)) return false;
  if (!isVisibleTarget(target)) return false;
  if (isSelectElement(target) && target.disabled) return false;
  if (target.closest('[disabled], [aria-disabled="true"], .inputreadonly, .uir-disabled')) return false;
  return true;
}

function findMultiselectTargets(root: ParentNode): HTMLElement[] {
  const targets = new Set<HTMLElement>();

  root.querySelectorAll<HTMLSelectElement>('select[multiple]').forEach((select) => targets.add(select));
  root
    .querySelectorAll<HTMLElement>(
      [
        '[data-fieldtype="multiselect"] .dropdownDiv[role="listbox"]',
        '[data-fieldtype="multiselect"] .dropdownDiv[nlmultidropdown]',
        '.uir-multiselect .dropdownDiv[role="listbox"]',
        '.uir-multiselect .dropdownDiv[nlmultidropdown]',
        '.ns-multi-dropdown + .dropdownDiv[role="listbox"]',
        '.ns-multi-dropdown + .dropdownDiv[nlmultidropdown]',
        'oj-select-many',
      ].join(', '),
    )
    .forEach((target) => targets.add(target));

  return Array.from(targets);
}

function targetFieldId(target: HTMLElement): string | undefined {
  const raw =
    target.getAttribute('data-name') ??
    target.getAttribute('name') ??
    target.getAttribute('id') ??
    target.getAttribute('nlmultidropdown') ??
    target.getAttribute('data-automation-id') ??
    target.getAttribute('data-testid') ??
    target.closest<HTMLElement>('.uir-field-wrapper')?.getAttribute('data-field-name') ??
    target.closest<HTMLElement>('[data-automation-id]')?.getAttribute('data-automation-id') ??
    target.closest<HTMLElement>('[data-testid]')?.getAttribute('data-testid') ??
    target.parentElement?.querySelector<HTMLElement>('.ns-multi-dropdown[data-name]')?.getAttribute('data-name');
  return raw?.replace(/^hddn_/i, '').replace(/_\d+$/i, '').toLowerCase();
}

function toToolkitField(field: FieldOptionGroup): MultiselectToolkitField {
  const selectedOptions = field.options.filter((option) => option.selected).map((option) => option.text || option.value);
  return {
    fieldId: field.fieldId,
    hierarchyDepth: Math.max(0, ...field.options.map((option) => option.depth ?? 0)),
    label: field.label,
    optionCount: field.optionCount,
    selectedCount: field.selectedCount,
    selectedOptions,
  };
}

export function buildMultiselectToolkitReport(
  root: ParentNode = document,
  url = location.href,
): MultiselectToolkitReport {
  const fields = inspectFieldOptions(root, url).fields.filter((field) => field.kind === 'multiselect').map(toToolkitField);
  return {
    fields,
    totalOptions: fields.reduce((total, field) => total + field.optionCount, 0),
    totalSelected: fields.reduce((total, field) => total + field.selectedCount, 0),
    url,
  };
}

export function attachMultiselectResizers(
  root: ParentNode = document,
  minimumWidth = minWidth,
  minimumHeight = minHeight,
  url = root.ownerDocument?.location.href ?? location.href,
): number {
  let attached = 0;
  const report = buildMultiselectToolkitReport(root, url);
  const fieldsById = new Map(report.fields.map((field) => [field.fieldId, field]));

  findMultiselectTargets(root).forEach((target) => {
    if (!isSupportedTarget(target)) return;
    if (target.getAttribute(TARGET_ATTR) === '1') return;

    rememberStyle(target);
    target.setAttribute(TARGET_ATTR, '1');
    target.setAttribute(ORIGINAL_TARGET_POSITION_ATTR, target.style.position);
    if (!target.style.position) target.style.position = 'relative';
    target.style.minWidth = `${minimumWidth}px`;
    target.style.minHeight = `${minimumHeight}px`;

    const handle = createHandle(target);
    const badge = createToolkitBadge(fieldsById.get(targetFieldId(target) ?? ''), target.ownerDocument);
    target.insertAdjacentElement('afterend', handle);
    handle.insertAdjacentElement('afterend', badge);
    attached += 1;
  });

  return attached;
}

export function renderMultiselectToolkitPanel(container: HTMLElement, context?: FeatureContext): void {
  const document = container.ownerDocument;
  const pageDocument = context?.uiAdapter?.contentDocument ?? document;
  const pageUrl = context?.url ?? pageDocument.location.href;
  const report = buildMultiselectToolkitReport(pageDocument, pageUrl);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${report.fields.length} NetSuite multiselect field(s), ${report.totalSelected} selected value(s), ${report.totalOptions} visible option(s). This panel does not change selected values.`;

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';
  appendCopyButton(toolbar, 'Copy JSON', () => JSON.stringify(report, null, 2), report.fields.length === 0);

  const table = document.createElement('table');
  table.innerHTML = '<thead><tr><th>Field</th><th>Selected</th><th>Options</th><th>Hierarchy</th><th>Selected values</th></tr></thead>';
  const body = document.createElement('tbody');
  for (const field of report.fields) {
    const row = document.createElement('tr');
    for (const value of [
      `${field.label} (${field.fieldId})`,
      String(field.selectedCount),
      String(field.optionCount),
      field.hierarchyDepth > 0 ? `depth ${field.hierarchyDepth}` : '',
      field.selectedOptions.slice(0, 8).join(', '),
    ]) {
      const cell = document.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(body);
  root.append(summary, toolbar, table);
  container.textContent = '';
  container.append(root);
}

function resolveMinWidth(context?: FeatureContext): number {
  const configured = Number(context?.settings?.minWidth ?? 180);
  return Number.isFinite(configured) ? Math.max(80, Math.round(configured)) : 180;
}

function resolveMinHeight(context?: FeatureContext): number {
  const configured = Number(context?.settings?.minHeight ?? 96);
  return Number.isFinite(configured) ? Math.max(40, Math.round(configured)) : 96;
}

function refresh(): void {
  attachMultiselectResizers(activeDocument, minWidth, minHeight, activeUrl);
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  activeDrag = undefined;
  removeDocumentListeners();

  activeDocument.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
  activeDocument.querySelectorAll<HTMLElement>(`[${BADGE_ATTR}="1"]`).forEach((badge) => badge.remove());

  for (const [target, style] of originalStyles.entries()) {
    if (!target.isConnected) continue;
    target.style.height = style.height;
    target.style.width = style.width;
    target.style.minHeight = style.minHeight;
    target.style.minWidth = style.minWidth;
    target.style.maxWidth = style.maxWidth;
    target.style.position = target.getAttribute(ORIGINAL_TARGET_POSITION_ATTR) ?? '';
    target.removeAttribute(TARGET_ATTR);
    target.removeAttribute(ORIGINAL_TARGET_POSITION_ATTR);
  }
  originalStyles.clear();
}

const entry: FeatureEntry = {
  onEnable(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    minWidth = resolveMinWidth(context);
    minHeight = resolveMinHeight(context);
    ensureDocumentListeners(activeDocument);
    refresh();
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations('multiselect-resizer', refresh, activeDocument.documentElement);
  },
  onDisable() {
    cleanup();
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: 'multiselect-resizer', context });
  },
  onPageLoad(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    ensureDocumentListeners(activeDocument);
    minWidth = resolveMinWidth(context);
    minHeight = resolveMinHeight(context);
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations('multiselect-resizer', refresh, activeDocument.documentElement);
    refresh();
  },
  renderPanel(container, context) {
    renderMultiselectToolkitPanel(container, context);
  },
};

export default entry;
