import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { installPointerDocumentListeners, removePointerDocumentListeners } from '../../core/dom/pointer-listeners';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { subscribeDomMutations } from '../../core/observer/observer-bus';

const FEATURE_ID = 'report-column-resize-helper';
const TARGET_ATTR = 'data-nsp-report-column-resizer';
const HANDLE_ATTR = 'data-nsp-report-column-resizer-handle';
export const REPORT_TABLE_CANDIDATE_LIMIT = 200;
export const REPORT_TABLE_LIMIT = 20;
export const REPORT_COLUMN_CELL_LIMIT = 5_000;
export const REPORT_COLUMN_MIN_WIDTH = 80;
export const REPORT_COLUMN_MAX_WIDTH = 1_600;

interface OriginalCellStyle {
  maxWidth: string;
  minWidth: string;
  paddingRight: string;
  position: string;
  width: string;
}

interface ActiveDrag {
  cells: HTMLElement[];
  handle: HTMLElement;
  minWidth: number;
  startWidth: number;
  startX: number;
  table: HTMLTableElement;
}

const originalStyles = new Map<HTMLElement, OriginalCellStyle>();
const tableWidths = new Map<HTMLTableElement, number>();
let activeDrag: ActiveDrag | undefined;
let minimumColumnWidth = 160;
let unsubscribeMutations: (() => void) | undefined;
let listenerDocument: Document | undefined;
let activeDocument: Document = document;
let activeUrl = location.href;

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function ownerDocument(root: ParentNode): Document | undefined {
  return root.nodeType === Node.DOCUMENT_NODE ? root as Document : root.ownerDocument ?? undefined;
}

function isVisibleReportResizeTable(element: HTMLElement): boolean {
  for (let current: HTMLElement | null = element; current; current = current.parentElement) {
    if (current.hidden || current.getAttribute('aria-hidden') === 'true') return false;
    if (/display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse)/i.test(current.getAttribute('style') ?? '')) return false;
    if (current.id || current.classList.length > 0) {
      const style = current.ownerDocument.defaultView?.getComputedStyle(current);
      if (style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse') return false;
    }
  }
  return true;
}

export function isSupportedReportResizePage(root: ParentNode, url: string): boolean {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      !isNetSuiteHostname(parsed.hostname) ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !/(?:\/app\/(?:reporting|accounting\/reports?)\/|\/(?:report|reportrunner|financialreport|financialstatement)\.nl$)/i.test(parsed.pathname)
    ) return false;
    const doc = ownerDocument(root);
    if (/^notice$/i.test(doc?.title.trim() ?? '')) return false;
    const pageText = (doc?.body?.textContent ?? '').slice(0, 40_000).toLowerCase();
    return !/page not found|permission violation|unexpected error|you do not have permission|your session has timed out/.test(pageText);
  } catch {
    return false;
  }
}

function tableIdentityText(table: HTMLTableElement): string {
  return normalizeText([
    table.id,
    table.className,
    table.caption?.textContent ?? '',
    table.getAttribute('summary') ?? '',
    table.getAttribute('aria-label') ?? '',
    table.closest<HTMLElement>('[id], [class]')?.id ?? '',
    table.closest<HTMLElement>('[id], [class]')?.className ?? '',
  ].join(' '));
}

function isSublistOrGridTable(table: HTMLTableElement): boolean {
  return Boolean(
    table.closest(
      [
        '[data-ns-sublist-id]',
        '[data-sublist-id]',
        '.uir-machine-table-container',
        '.uir-list-body-wrapper',
        '[role="grid"]',
      ].join(', '),
    ),
  );
}

function getFirstRowCells(table: HTMLTableElement): HTMLElement[] {
  const firstRow = table.tHead?.querySelector('tr') ?? table.querySelector('tr');
  if (!firstRow) return [];
  return Array.from(firstRow.cells).filter((cell): cell is HTMLTableCellElement => ['TD', 'TH'].includes(cell.tagName));
}

function isLikelyReportTable(table: HTMLTableElement): boolean {
  if (!isVisibleReportResizeTable(table)) return false;
  if (table.closest('[id^="nsp-"], [data-nsp-workbench], [data-nsp-overlay-portal]')) return false;
  if (isSublistOrGridTable(table)) return false;
  if (table.querySelector('table')) return false;
  if (table.rows.length < 2) return false;
  const firstRowCells = getFirstRowCells(table);
  if (firstRowCells.length < 2) return false;

  const identity = tableIdentityText(table);
  const identityLooksReport =
    identity.includes('report') ||
    identity.includes('financial') ||
    identity.includes('statement') ||
    identity.includes('balance sheet') ||
    identity.includes('income statement');
  const hasHeaderSemantics = firstRowCells.filter((cell) =>
    cell.matches('th, [role="columnheader"], [data-nsps-type="columnheader"], .uir-list-header-td'),
  ).length >= 2;
  return identityLooksReport || hasHeaderSemantics;
}

function getFirstColumnCells(table: HTMLTableElement): HTMLElement[] {
  return Array.from(table.rows)
    .map((row) => row.cells[0])
    .filter((cell): cell is HTMLTableCellElement => Boolean(cell) && ['TD', 'TH'].includes(cell.tagName));
}

function rememberOriginalStyle(cell: HTMLElement): void {
  if (originalStyles.has(cell)) return;
  originalStyles.set(cell, {
    maxWidth: cell.style.maxWidth,
    minWidth: cell.style.minWidth,
    paddingRight: cell.style.paddingRight,
    position: cell.style.position,
    width: cell.style.width,
  });
}

function restoreOriginalStyle(cell: HTMLElement): void {
  const original = originalStyles.get(cell);
  if (!original) return;
  cell.style.width = original.width;
  cell.style.minWidth = original.minWidth;
  cell.style.maxWidth = original.maxWidth;
  cell.style.position = original.position;
  cell.style.paddingRight = original.paddingRight;
  if (!cell.getAttribute('style')?.trim()) cell.removeAttribute('style');
  originalStyles.delete(cell);
}

function currentCellWidth(cell: HTMLElement): number {
  const rectWidth = Math.round(cell.getBoundingClientRect().width);
  const inlineWidth = Number.parseInt(cell.style.width, 10);
  return rectWidth || inlineWidth || cell.offsetWidth || minimumColumnWidth;
}

export function resizeFirstReportColumn(
  cells: readonly HTMLElement[],
  width: number,
  minWidth = minimumColumnWidth,
  maxWidth = REPORT_COLUMN_MAX_WIDTH,
): number {
  const nextWidth = Math.min(maxWidth, Math.max(minWidth, Math.round(width)));
  for (const cell of cells) {
    cell.style.width = `${nextWidth}px`;
    cell.style.minWidth = `${nextWidth}px`;
    cell.style.maxWidth = `${nextWidth}px`;
  }
  return nextWidth;
}

function setHandleValue(handle: HTMLElement, width: number): void {
  handle.setAttribute('aria-valuenow', String(width));
  handle.setAttribute('aria-valuetext', `${width} pixels`);
  handle.title = `First report column width: ${width}px. Drag or use arrow keys to resize.`;
}

function resizeTable(table: HTMLTableElement, handle: HTMLElement, width: number, minWidth: number): number {
  const cells = getFirstColumnCells(table).slice(0, REPORT_COLUMN_CELL_LIMIT);
  cells.forEach(rememberOriginalStyle);
  const nextWidth = resizeFirstReportColumn(cells, width, minWidth);
  tableWidths.set(table, nextWidth);
  setHandleValue(handle, nextWidth);
  return nextWidth;
}

function beginDrag(table: HTMLTableElement, handle: HTMLElement, event: MouseEvent): void {
  if (event.button !== 0) return;
  const cells = getFirstColumnCells(table).slice(0, REPORT_COLUMN_CELL_LIMIT);
  if (!cells.length) return;
  activeDrag = {
    cells,
    handle,
    minWidth: minimumColumnWidth,
    startWidth: currentCellWidth(cells[0]),
    startX: event.clientX,
    table,
  };
  event.preventDefault();
}

function handleMouseMove(event: MouseEvent): void {
  if (!activeDrag) return;
  const width = resizeFirstReportColumn(
    activeDrag.cells,
    activeDrag.startWidth + event.clientX - activeDrag.startX,
    activeDrag.minWidth,
  );
  tableWidths.set(activeDrag.table, width);
  setHandleValue(activeDrag.handle, width);
}

const handleMouseUp = (): void => { activeDrag = undefined; };
const ensureDocumentListeners = (targetDocument: Document): void => {
  listenerDocument = installPointerDocumentListeners(targetDocument, listenerDocument, handleMouseMove, handleMouseUp);
};
const removeDocumentListeners = (): void => {
  listenerDocument = removePointerDocumentListeners(listenerDocument, handleMouseMove, handleMouseUp);
};

function createHandle(table: HTMLTableElement): HTMLElement {
  const handle = table.ownerDocument.createElement('button');
  handle.setAttribute('type', 'button');
  handle.setAttribute(HANDLE_ATTR, '1');
  handle.setAttribute('aria-label', 'Resize the first report column');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-valuemin', String(minimumColumnWidth));
  handle.setAttribute('aria-valuemax', String(REPORT_COLUMN_MAX_WIDTH));
  handle.setAttribute('role', 'separator');
  handle.className = 'nsp-report-column-resizer-grip';
  handle.style.background = 'rgba(47, 102, 120, .55)';
  handle.style.border = '0';
  handle.style.borderRadius = '999px';
  handle.style.cursor = 'col-resize';
  handle.style.height = 'calc(100% - 6px)';
  handle.style.padding = '0';
  handle.style.position = 'absolute';
  handle.style.right = '2px';
  handle.style.top = '3px';
  handle.style.userSelect = 'none';
  handle.style.width = '5px';
  handle.style.zIndex = '12';
  setHandleValue(handle, tableWidths.get(table) ?? currentCellWidth(getFirstColumnCells(table)[0] ?? table));
  handle.addEventListener('mousedown', (event) => beginDrag(table, handle, event));
  handle.addEventListener('keydown', (event) => {
    const currentWidth = tableWidths.get(table) ?? currentCellWidth(getFirstColumnCells(table)[0] ?? table);
    let nextWidth: number | undefined;
    if (event.key === 'ArrowLeft') nextWidth = currentWidth - (event.shiftKey ? 64 : 16);
    if (event.key === 'ArrowRight') nextWidth = currentWidth + (event.shiftKey ? 64 : 16);
    if (event.key === 'Home') nextWidth = minimumColumnWidth;
    if (event.key === 'End') nextWidth = REPORT_COLUMN_MAX_WIDTH;
    if (nextWidth === undefined) return;
    resizeTable(table, handle, nextWidth, minimumColumnWidth);
    event.preventDefault();
  });
  return handle;
}

function cleanupDecoratedTable(table: HTMLTableElement): void {
  table.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
  Array.from(originalStyles.keys())
    .filter((cell) => table.contains(cell))
    .forEach(restoreOriginalStyle);
  table.removeAttribute(TARGET_ATTR);
  tableWidths.delete(table);
}

export function attachReportColumnResizeHandles(
  root: ParentNode = document,
  url = location.href,
  minWidth = minimumColumnWidth,
): number {
  if (!isSupportedReportResizePage(root, url)) return 0;
  let attached = 0;
  let retainedTables = 0;
  let retainedCells = 0;
  const eligibleTables = new Set<HTMLTableElement>();

  Array.from(root.querySelectorAll<HTMLTableElement>('table'))
    .slice(0, REPORT_TABLE_CANDIDATE_LIMIT)
    .forEach((table) => {
      if (!isLikelyReportTable(table)) return;
      if (retainedTables >= REPORT_TABLE_LIMIT || retainedCells >= REPORT_COLUMN_CELL_LIMIT) return;
      const cells = getFirstColumnCells(table).slice(0, REPORT_COLUMN_CELL_LIMIT - retainedCells);
      const header = cells[0];
      if (!header) return;
      retainedTables += 1;
      retainedCells += cells.length;
      eligibleTables.add(table);

      table.setAttribute(TARGET_ATTR, '1');
      const retainedWidth = tableWidths.get(table);
      const appliedWidth = retainedWidth === undefined
        ? undefined
        : Math.min(REPORT_COLUMN_MAX_WIDTH, Math.max(minWidth, retainedWidth));
      if (appliedWidth !== undefined) tableWidths.set(table, appliedWidth);
      for (const cell of cells) {
        rememberOriginalStyle(cell);
        if (appliedWidth !== undefined) {
          resizeFirstReportColumn([cell], appliedWidth, minWidth);
        } else {
          cell.style.minWidth = `${minWidth}px`;
        }
      }

      rememberOriginalStyle(header);
      if (!header.style.position) header.style.position = 'relative';
      header.style.paddingRight = '16px';
      const existingHandles = Array.from(table.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`))
        .filter((handle) => handle.closest('table') === table);
      existingHandles.filter((handle) => handle.parentElement !== header).forEach((handle) => handle.remove());
      let handle = header.querySelector<HTMLElement>(`[${HANDLE_ATTR}="1"]`);
      if (!handle) {
        handle = createHandle(table);
        header.append(handle);
        attached += 1;
      }
      handle.setAttribute('aria-valuemin', String(minWidth));
      setHandleValue(handle, appliedWidth ?? currentCellWidth(header));
    });

  root.querySelectorAll<HTMLTableElement>(`table[${TARGET_ATTR}="1"]`).forEach((table) => {
    if (eligibleTables.has(table)) return;
    cleanupDecoratedTable(table);
  });

  // Mutation callbacks run after removed rows/tables have already left the
  // document, so they are no longer discoverable through root selectors.
  // Release their retained style snapshots to avoid keeping detached report
  // DOM alive until the feature is disabled.
  Array.from(originalStyles.keys())
    .filter((cell) => !cell.isConnected)
    .forEach(restoreOriginalStyle);
  Array.from(tableWidths.keys())
    .filter((table) => !table.isConnected)
    .forEach(cleanupDecoratedTable);

  return attached;
}

export function cleanupReportColumnResizeHelper(root: ParentNode = document): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  activeDrag = undefined;
  removeDocumentListeners();

  root.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
  root.querySelectorAll<HTMLTableElement>(`table[${TARGET_ATTR}="1"]`).forEach((table) => {
    table.removeAttribute(TARGET_ATTR);
  });
  Array.from(originalStyles.keys()).forEach(restoreOriginalStyle);
  tableWidths.clear();
}

function resolveMinWidth(context?: FeatureContext): number {
  const configured = Number(context?.settings?.minWidth ?? 160);
  return Number.isFinite(configured)
    ? Math.min(800, Math.max(REPORT_COLUMN_MIN_WIDTH, Math.round(configured)))
    : 160;
}

function refresh(context?: FeatureContext): void {
  minimumColumnWidth = resolveMinWidth(context);
  const url = context?.url ?? activeUrl;
  if (!isSupportedReportResizePage(activeDocument, url)) {
    activeDocument.querySelectorAll<HTMLElement>(`[${HANDLE_ATTR}="1"]`).forEach((handle) => handle.remove());
    activeDocument.querySelectorAll<HTMLTableElement>(`table[${TARGET_ATTR}="1"]`).forEach((table) => table.removeAttribute(TARGET_ATTR));
    Array.from(originalStyles.keys()).forEach(restoreOriginalStyle);
    tableWidths.clear();
    return;
  }
  attachReportColumnResizeHandles(activeDocument, url, minimumColumnWidth);
}

const entry: FeatureEntry = {
  onEnable(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    minimumColumnWidth = resolveMinWidth(context);
    ensureDocumentListeners(activeDocument);
    refresh(context);
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations(FEATURE_ID, () => refresh(context), activeDocument.documentElement);
  },
  onDisable() {
    cleanupReportColumnResizeHelper(activeDocument);
  },
  onPageLoad(context) {
    activeDocument = context.uiAdapter?.contentDocument ?? document;
    activeUrl = context.url || activeDocument.location.href;
    ensureDocumentListeners(activeDocument);
    unsubscribeMutations?.();
    unsubscribeMutations = subscribeDomMutations(FEATURE_ID, () => refresh(context), activeDocument.documentElement);
    refresh(context);
  },
};

export default entry;
