import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { installPointerDocumentListeners, removePointerDocumentListeners } from '../../core/dom/pointer-listeners';
import { isComputedVisible as isVisible } from '../../core/dom/visible';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createDataTable } from '../../core/ui-kit/data-table';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { t } from '../../ui/i18n';

const FEATURE_ID = 'workflow-panel-resizer';
const TARGET_ATTR = 'data-nsp-workflow-panel-resizer';
const HANDLE_ATTR = 'data-nsp-workflow-panel-resizer-handle';
export const WORKFLOW_CONTAINER_CANDIDATE_LIMIT = 100;
export const WORKFLOW_PANE_CANDIDATE_LIMIT = 50;
export const WORKFLOW_TARGET_LIMIT = 10;
export const WORKFLOW_PANE_MIN_WIDTH = 120;
export const WORKFLOW_PANE_MAX_WIDTH = 1_600;

const EXPLICIT_CONTAINER_SELECTOR = '[data-nsp-workflow-resize-container]';
const EXPLICIT_PRIMARY_SELECTOR = '[data-nsp-workflow-resize-primary]';
const EXPLICIT_SECONDARY_SELECTOR = '[data-nsp-workflow-resize-secondary]';
const GENERIC_CONTAINER_SELECTOR = [
  '[id*="workflow" i]',
  '[class*="workflow" i]',
  '[aria-label*="workflow" i]',
  '[data-page-type*="workflow" i]',
  '[data-record-type*="workflow" i]',
].join(', ');
const GENERIC_PANE_SELECTOR = [
  '[id*="pane" i]',
  '[class*="pane" i]',
  '[id*="panel" i]',
  '[class*="panel" i]',
  '[id*="desktop" i]',
  '[class*="desktop" i]',
  '[id*="canvas" i]',
  '[class*="canvas" i]',
  '[id*="diagram" i]',
  '[class*="diagram" i]',
  '[id*="detail" i]',
  '[class*="detail" i]',
  '[id*="property" i]',
  '[class*="property" i]',
  '[id*="inspector" i]',
  '[class*="inspector" i]',
  '[aria-label*="pane" i]',
  '[aria-label*="panel" i]',
  '[aria-label*="canvas" i]',
  '[aria-label*="details" i]',
  '[aria-label*="properties" i]',
  '[aria-label*="inspector" i]',
].join(', ');

type WorkflowPanelResizeSource = 'generic' | 'power-owned';

export interface WorkflowPanelResizeTarget {
  container: HTMLElement;
  containerLabel: string;
  primary: HTMLElement;
  primaryLabel: string;
  secondary: HTMLElement;
  secondaryLabel: string;
  source: WorkflowPanelResizeSource;
}

export interface WorkflowPanelResizeReportTarget {
  container: string;
  primary: string;
  secondary: string;
  source: WorkflowPanelResizeSource;
}

export interface WorkflowPanelResizeReport {
  isWorkflowPage: boolean;
  targets: WorkflowPanelResizeReportTarget[];
  url: string;
}

interface ActiveDrag {
  container: HTMLElement;
  handle: HTMLElement;
  minWidth: number;
  startWidth: number;
  startX: number;
  target: HTMLElement;
}

interface OriginalPaneStyle {
  flexBasis: string;
  minWidth: string;
  paddingRight: string;
  position: string;
  width: string;
}

const originalStyles = new Map<HTMLElement, OriginalPaneStyle>();
const containerWidths = new Map<HTMLElement, number>();
let activeDrag: ActiveDrag | undefined;
let minimumPaneWidth = 240;
let unsubscribeMutations: (() => void) | undefined;
let listenerDocument: Document | undefined;
let activeDocument: Document = document;
let activeUrl = location.href;

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function displayText(value: string | null | undefined, fallback: string): string {
  const text = (value ?? '').trim().replace(/\s+/g, ' ');
  if (!text) return fallback;
  return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

function classNameText(element: Element): string {
  return typeof element.className === 'string' ? element.className : '';
}

function elementIdentity(element: HTMLElement): string {
  return normalizeText([
    element.id,
    classNameText(element),
    element.getAttribute('role'),
    element.getAttribute('aria-label'),
    element.getAttribute('data-page-type'),
    element.getAttribute('data-record-type'),
    element.getAttribute('data-nsp-workflow-resize-container') ? 'nsp workflow resize container' : '',
    element.getAttribute('data-nsp-workflow-resize-primary') ? 'nsp workflow resize primary' : '',
    element.getAttribute('data-nsp-workflow-resize-secondary') ? 'nsp workflow resize secondary' : '',
  ].join(' '));
}

function elementLabel(element: HTMLElement, fallback: string): string {
  return displayText(
    element.getAttribute('aria-label') ||
      element.getAttribute('data-label') ||
      element.id ||
      classNameText(element) ||
      element.textContent,
    fallback,
  );
}

function isRaccoDeckUi(element: HTMLElement): boolean {
  return Boolean(element.closest('[id^="nsp-"], [class^="nsp-"], [class*=" nsp-"]'));
}

function getOwnerDocument(root: ParentNode): Document | undefined {
  if ('documentElement' in root) return root as Document;
  return root.ownerDocument ?? undefined;
}

export function isSupportedWorkflowResizePage(root: ParentNode = document, url = location.href): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !/^\/app\/common\/workflow\//i.test(parsed.pathname) ||
      !/workflow[^/]*\.nl$/i.test(parsed.pathname)
    ) return false;

    const ownerDocument = getOwnerDocument(root);
    if (/^(?:notice|netsuite login)$/i.test(ownerDocument?.title.trim() ?? '')) return false;
    if (ownerDocument?.querySelector('input[type="password"]')) return false;
    const pageText = (ownerDocument?.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
    return !/page not found|permission violation|you do not have permission|unexpected error|your session has timed out/.test(pageText);
  } catch {
    return false;
  }
}

export function isLikelyWorkflowPage(root: ParentNode = document, url = location.href): boolean {
  return isSupportedWorkflowResizePage(root, url);
}

function directVisibleChildren(container: HTMLElement): HTMLElement[] {
  return Array.from(container.children)
    .filter((child): child is HTMLElement => 'style' in child)
    .filter((child) => isVisible(child) && !isRaccoDeckUi(child));
}

function hasPrimaryPaneIdentity(element: HTMLElement): boolean {
  const identity = elementIdentity(element);
  return (
    identity.includes('primary') ||
    identity.includes('desktop') ||
    identity.includes('canvas') ||
    identity.includes('diagram') ||
    identity.includes('state')
  );
}

function hasSecondaryPaneIdentity(element: HTMLElement): boolean {
  const identity = elementIdentity(element);
  return (
    identity.includes('secondary') ||
    identity.includes('detail') ||
    identity.includes('property') ||
    identity.includes('properties') ||
    identity.includes('inspector') ||
    identity.includes('action') ||
    identity.includes('transition')
  );
}

function pushTarget(
  targets: WorkflowPanelResizeTarget[],
  seen: Set<HTMLElement>,
  container: HTMLElement,
  primary: HTMLElement | undefined | null,
  secondary: HTMLElement | undefined | null,
  source: WorkflowPanelResizeSource,
  includeAttached = false,
): void {
  if (!primary || !secondary || primary === secondary) return;
  if (!isVisible(primary) || !isVisible(secondary)) return;
  if (isRaccoDeckUi(primary) || isRaccoDeckUi(secondary)) return;
  if (primary.contains(secondary) || secondary.contains(primary)) return;
  if (seen.has(primary) || seen.has(secondary)) return;
  if (!includeAttached && (primary.getAttribute(TARGET_ATTR) === '1' || primary.querySelector(`[${HANDLE_ATTR}="1"]`))) return;

  seen.add(primary);
  seen.add(secondary);
  targets.push({
    container,
    containerLabel: elementLabel(container, source === 'power-owned' ? 'RaccoDeck workflow container' : 'Workflow container'),
    primary,
    primaryLabel: elementLabel(primary, 'Primary workflow pane'),
    secondary,
    secondaryLabel: elementLabel(secondary, 'Secondary workflow pane'),
    source,
  });
}

function findExplicitTargets(
  root: ParentNode,
  targets: WorkflowPanelResizeTarget[],
  seen: Set<HTMLElement>,
  includeAttached: boolean,
): void {
  Array.from(root.querySelectorAll<HTMLElement>(EXPLICIT_CONTAINER_SELECTOR))
    .slice(0, WORKFLOW_CONTAINER_CANDIDATE_LIMIT)
    .forEach((container) => {
    if (!isVisible(container) || isRaccoDeckUi(container)) return;
    const directChildren = directVisibleChildren(container);
    const primary =
      container.querySelector<HTMLElement>(EXPLICIT_PRIMARY_SELECTOR) ??
      directChildren[0];
    const secondary =
      container.querySelector<HTMLElement>(EXPLICIT_SECONDARY_SELECTOR) ??
      directChildren.find((child) => child !== primary);
    pushTarget(targets, seen, container, primary, secondary, 'power-owned', includeAttached);
  });
}

function uniquePaneCandidates(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(GENERIC_PANE_SELECTOR))
    .slice(0, WORKFLOW_PANE_CANDIDATE_LIMIT)
    .filter((pane) => pane !== container && isVisible(pane) && !isRaccoDeckUi(pane));
  return candidates.filter((pane) => !candidates.some((other) => other !== pane && other.contains(pane)));
}

function findGenericTargets(
  root: ParentNode,
  url: string,
  targets: WorkflowPanelResizeTarget[],
  seen: Set<HTMLElement>,
  includeAttached: boolean,
): void {
  if (!isLikelyWorkflowPage(root, url)) return;
  Array.from(root.querySelectorAll<HTMLElement>(GENERIC_CONTAINER_SELECTOR))
    .slice(0, WORKFLOW_CONTAINER_CANDIDATE_LIMIT)
    .forEach((container) => {
    if (!isVisible(container) || isRaccoDeckUi(container)) return;
    const panes = uniquePaneCandidates(container);
    if (panes.length < 2) return;

    const primary = panes.find(hasPrimaryPaneIdentity) ?? panes[0];
    const secondary = panes.find((pane) => pane !== primary && hasSecondaryPaneIdentity(pane)) ?? panes.find((pane) => pane !== primary);
    pushTarget(targets, seen, container, primary, secondary, 'generic', includeAttached);
  });
}

export function findWorkflowPanelResizeTargets(
  root: ParentNode = document,
  url = location.href,
  options: { includeAttached?: boolean } = {},
): WorkflowPanelResizeTarget[] {
  if (!isSupportedWorkflowResizePage(root, url)) return [];
  const targets: WorkflowPanelResizeTarget[] = [];
  const seen = new Set<HTMLElement>();
  const includeAttached = options.includeAttached ?? false;
  findExplicitTargets(root, targets, seen, includeAttached);
  findGenericTargets(root, url, targets, seen, includeAttached);
  return targets.slice(0, WORKFLOW_TARGET_LIMIT);
}

function rememberOriginalStyle(target: HTMLElement): void {
  if (originalStyles.has(target)) return;
  originalStyles.set(target, {
    flexBasis: target.style.flexBasis,
    minWidth: target.style.minWidth,
    paddingRight: target.style.paddingRight,
    position: target.style.position,
    width: target.style.width,
  });
}

function restoreOriginalStyle(target: HTMLElement): void {
  const original = originalStyles.get(target);
  if (!original) return;
  target.style.width = original.width;
  target.style.minWidth = original.minWidth;
  target.style.flexBasis = original.flexBasis;
  target.style.position = original.position;
  target.style.paddingRight = original.paddingRight;
  if (!target.getAttribute('style')?.trim()) target.removeAttribute('style');
  originalStyles.delete(target);
  target.removeAttribute(TARGET_ATTR);
}

function currentPaneWidth(target: HTMLElement): number {
  const rectWidth = Math.round(target.getBoundingClientRect().width);
  const inlineWidth = Number.parseInt(target.style.width, 10);
  const flexBasis = Number.parseInt(target.style.flexBasis, 10);
  return rectWidth || inlineWidth || flexBasis || target.offsetWidth || minimumPaneWidth;
}

export function resizeWorkflowPanel(
  target: HTMLElement,
  width: number,
  minWidth = minimumPaneWidth,
  maxWidth = WORKFLOW_PANE_MAX_WIDTH,
): number {
  const nextWidth = Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
  target.style.width = `${nextWidth}px`;
  target.style.minWidth = `${nextWidth}px`;
  target.style.flexBasis = `${nextWidth}px`;
  return nextWidth;
}

function setHandleValue(handle: HTMLElement, width: number): void {
  handle.setAttribute('aria-valuenow', String(width));
  handle.setAttribute('aria-valuetext', `${width} pixels`);
  handle.title = `Workflow pane width: ${width}px. Drag or use arrow keys to resize.`;
}

function resizeTarget(
  container: HTMLElement,
  target: HTMLElement,
  handle: HTMLElement,
  width: number,
  minWidth: number,
): number {
  const nextWidth = resizeWorkflowPanel(target, width, minWidth);
  containerWidths.set(container, nextWidth);
  setHandleValue(handle, nextWidth);
  return nextWidth;
}

function beginDrag(container: HTMLElement, target: HTMLElement, handle: HTMLElement, event: MouseEvent): void {
  if (event.button !== 0) return;
  activeDrag = {
    container,
    handle,
    minWidth: minimumPaneWidth,
    startWidth: currentPaneWidth(target),
    startX: event.clientX,
    target,
  };
  event.preventDefault();
  event.stopPropagation();
}

function handleMouseMove(event: MouseEvent): void {
  if (!activeDrag) return;
  const width = resizeWorkflowPanel(
    activeDrag.target,
    activeDrag.startWidth + event.clientX - activeDrag.startX,
    activeDrag.minWidth,
  );
  containerWidths.set(activeDrag.container, width);
  setHandleValue(activeDrag.handle, width);
}

const handleMouseUp = (): void => { activeDrag = undefined; };
const ensureDocumentListeners = (targetDocument: Document): void => {
  listenerDocument = installPointerDocumentListeners(targetDocument, listenerDocument, handleMouseMove, handleMouseUp);
};
const removeDocumentListeners = (): void => {
  listenerDocument = removePointerDocumentListeners(listenerDocument, handleMouseMove, handleMouseUp);
};

function createHandle(container: HTMLElement, target: HTMLElement): HTMLButtonElement {
  const handle = target.ownerDocument.createElement('button');
  const label = t('workflowPanelResizerHandleLabel', 'Resize workflow pane');
  handle.type = 'button';
  handle.className = 'nsp-workflow-panel-resizer-grip';
  handle.setAttribute(HANDLE_ATTR, '1');
  handle.setAttribute('aria-label', label);
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-valuemin', String(minimumPaneWidth));
  handle.setAttribute('aria-valuemax', String(WORKFLOW_PANE_MAX_WIDTH));
  handle.setAttribute('role', 'separator');
  handle.style.background = 'rgba(47, 102, 120, .62)';
  handle.style.border = '0';
  handle.style.borderRadius = '999px';
  handle.style.boxShadow = '0 0 0 1px rgba(255, 255, 255, .65)';
  handle.style.cursor = 'col-resize';
  handle.style.height = 'calc(100% - 10px)';
  handle.style.minHeight = '42px';
  handle.style.padding = '0';
  handle.style.position = 'absolute';
  handle.style.right = '3px';
  handle.style.top = '5px';
  handle.style.userSelect = 'none';
  handle.style.width = '6px';
  handle.style.zIndex = '20';
  setHandleValue(handle, containerWidths.get(container) ?? currentPaneWidth(target));
  handle.addEventListener('mousedown', (event) => beginDrag(container, target, handle, event));
  handle.addEventListener('keydown', (event) => {
    const currentWidth = containerWidths.get(container) ?? currentPaneWidth(target);
    let nextWidth: number | undefined;
    if (event.key === 'ArrowLeft') nextWidth = currentWidth - (event.shiftKey ? 64 : 16);
    if (event.key === 'ArrowRight') nextWidth = currentWidth + (event.shiftKey ? 64 : 16);
    if (event.key === 'Home') nextWidth = minimumPaneWidth;
    if (event.key === 'End') nextWidth = WORKFLOW_PANE_MAX_WIDTH;
    if (nextWidth === undefined) return;
    resizeTarget(container, target, handle, nextWidth, minimumPaneWidth);
    event.preventDefault();
  });
  return handle;
}

function cleanupDecoratedPane(target: HTMLElement): void {
  target.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
  restoreOriginalStyle(target);
  target.removeAttribute(TARGET_ATTR);
}

export function attachWorkflowPanelResizers(
  root: ParentNode = document,
  url = location.href,
  minWidth = minimumPaneWidth,
): number {
  if (!isSupportedWorkflowResizePage(root, url)) return 0;
  let attached = 0;
  minimumPaneWidth = minWidth;
  const eligiblePanes = new Set<HTMLElement>();
  const eligibleContainers = new Set<HTMLElement>();

  for (const target of findWorkflowPanelResizeTargets(root, url, { includeAttached: true })) {
    eligiblePanes.add(target.primary);
    eligibleContainers.add(target.container);
    rememberOriginalStyle(target.primary);
    target.primary.setAttribute(TARGET_ATTR, '1');
    if (!target.primary.style.position) target.primary.style.position = 'relative';
    target.primary.style.paddingRight = target.primary.style.paddingRight || '16px';
    const retainedWidth = containerWidths.get(target.container);
    const appliedWidth = retainedWidth === undefined
      ? undefined
      : Math.min(WORKFLOW_PANE_MAX_WIDTH, Math.max(minWidth, retainedWidth));
    if (appliedWidth === undefined) {
      target.primary.style.minWidth = `${minWidth}px`;
    } else {
      containerWidths.set(target.container, appliedWidth);
      resizeWorkflowPanel(target.primary, appliedWidth, minWidth);
    }

    const handles = Array.from(target.primary.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`))
      .filter((handle) => handle.closest(`[${TARGET_ATTR}="1"]`) === target.primary);
    let handle = handles.shift();
    handles.forEach((duplicate) => duplicate.remove());
    if (!handle) {
      handle = createHandle(target.container, target.primary);
      target.primary.append(handle);
      attached += 1;
    }
    handle.setAttribute('aria-valuemin', String(minWidth));
    setHandleValue(handle, appliedWidth ?? currentPaneWidth(target.primary));
  }

  root.querySelectorAll<HTMLElement>(`[${TARGET_ATTR}="1"]`).forEach((target) => {
    if (!eligiblePanes.has(target)) cleanupDecoratedPane(target);
  });
  Array.from(originalStyles.keys())
    .filter((target) => !target.isConnected)
    .forEach(cleanupDecoratedPane);
  Array.from(containerWidths.keys())
    .filter((container) => !container.isConnected || !eligibleContainers.has(container))
    .forEach((container) => containerWidths.delete(container));

  return attached;
}

export function cleanupWorkflowPanelResizer(root: ParentNode = document): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  activeDrag = undefined;
  removeDocumentListeners();

  root.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
  root.querySelectorAll<HTMLElement>(`[${TARGET_ATTR}="1"]`).forEach(cleanupDecoratedPane);
  Array.from(originalStyles.keys()).forEach(cleanupDecoratedPane);
  containerWidths.clear();
}

function resolveMinWidth(context?: FeatureContext): number {
  const configured = Number(context?.settings?.minWidth ?? 240);
  return Number.isFinite(configured)
    ? Math.min(800, Math.max(WORKFLOW_PANE_MIN_WIDTH, Math.round(configured)))
    : 240;
}

function refresh(context?: FeatureContext): void {
  minimumPaneWidth = resolveMinWidth(context);
  const url = context?.url ?? activeUrl;
  if (!isSupportedWorkflowResizePage(activeDocument, url)) {
    activeDocument.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
    activeDocument.querySelectorAll<HTMLElement>(`[${TARGET_ATTR}="1"]`).forEach(cleanupDecoratedPane);
    Array.from(originalStyles.keys()).forEach(cleanupDecoratedPane);
    containerWidths.clear();
    return;
  }
  attachWorkflowPanelResizers(activeDocument, url, minimumPaneWidth);
}

export function buildWorkflowPanelResizeReport(
  root: ParentNode = document,
  url = location.href,
): WorkflowPanelResizeReport {
  let sanitizedUrl = '';
  try {
    const parsed = new URL(url);
    sanitizedUrl = `${parsed.origin}${parsed.pathname}`;
  } catch {
    // Invalid URLs are represented as an empty value rather than echoed.
  }
  return {
    isWorkflowPage: isLikelyWorkflowPage(root, url),
    targets: findWorkflowPanelResizeTargets(root, url, { includeAttached: true }).map((target) => ({
      container: target.containerLabel,
      primary: target.primaryLabel,
      secondary: target.secondaryLabel,
      source: target.source,
    })),
    url: sanitizedUrl,
  };
}

export function renderWorkflowPanelResizerPanel(container: HTMLElement, context?: FeatureContext): void {
  const document = container.ownerDocument;
  const pageDocument = context?.uiAdapter?.contentDocument ?? document;
  const pageUrl = context?.url ?? pageDocument.location.href;
  const report = buildWorkflowPanelResizeReport(pageDocument, pageUrl);
  const root = document.createElement('div');
  root.style.display = 'grid';
  root.style.gap = '10px';

  const summary = document.createElement('p');
  summary.className = 'muted';
  summary.textContent = report.targets.length
    ? `${report.targets.length} ${t('workflowPanelResizerSummary', 'workflow pane resize target(s) detected. Disable the module to restore original styles.')}`
    : t('workflowPanelResizerNoTargets', 'No workflow pane resize target was detected on this page.');
  root.append(summary);

  const safety = document.createElement('p');
  safety.className = 'muted';
  safety.textContent = t(
    'workflowPanelResizerSafetyNote',
    'This helper changes only extension-owned resize styles and does not edit workflow fields.',
  );
  root.append(safety);

  if (report.targets.length) {
    const { table, body } = createDataTable(
      [
        t('workflowPanelResizerSourceHeader', 'Source'),
        t('workflowPanelResizerContainerHeader', 'Container'),
        t('workflowPanelResizerPrimaryHeader', 'Primary pane'),
        t('workflowPanelResizerSecondaryHeader', 'Secondary pane'),
      ],
      {
        caption: t('workflowPanelResizerTableCaption', 'Detected workflow pane resize targets'),
        document,
      },
    );
    for (const target of report.targets) {
      const row = document.createElement('tr');
      for (const value of [target.source, target.container, target.primary, target.secondary]) {
        const cell = document.createElement('td');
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

const entry: FeatureEntry = {
  onEnable(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    minimumPaneWidth = resolveMinWidth(context);
    ensureDocumentListeners(activeDocument);
    refresh(context);
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations(FEATURE_ID, () => refresh(context), activeDocument.documentElement);
  },
  onDisable() {
    cleanupWorkflowPanelResizer(activeDocument);
  },
  onAction(context) {
    openWorkbench({ initialFeatureId: FEATURE_ID, context });
  },
  onPageLoad(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    ensureDocumentListeners(activeDocument);
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations(FEATURE_ID, () => refresh(context), activeDocument.documentElement);
    refresh(context);
  },
  renderPanel(container, context) {
    renderWorkflowPanelResizerPanel(container, context);
  },
};

export default entry;
