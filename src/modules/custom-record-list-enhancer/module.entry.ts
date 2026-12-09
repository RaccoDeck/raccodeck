import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { styleAnchorAsNetSuiteButton } from '../../core/ui-kit/netsuite-button';

const STYLED_ATTR = 'data-nsp-custom-record-list-button';
const originalRows = new Map<HTMLTableRowElement, HTMLElement[]>();
interface OriginalAnchorSnapshot {
  attributes: Array<[string, string]>;
  childNodes: Node[];
}

const originalAnchors = new Map<HTMLAnchorElement, OriginalAnchorSnapshot>();
let unsubscribeMutations: (() => void) | undefined;
let targetColumn = 3;
let processing = false;
let activeDocument: Document | undefined;
let activeUrl = '';

function isCustomRecordListUrl(urlLike: string): boolean {
  try {
    return new URL(urlLike).pathname.toLowerCase().endsWith('/app/common/custom/custrecords.nl');
  } catch {
    return false;
  }
}

function getCells(row: HTMLTableRowElement): HTMLElement[] {
  const HtmlElement = row.ownerDocument.defaultView?.HTMLElement ?? HTMLElement;
  return Array.from(row.children).filter((element): element is HTMLElement =>
    element instanceof HtmlElement && ['TD', 'TH'].includes(element.tagName),
  ) as HTMLElement[];
}

function rememberRow(row: HTMLTableRowElement): void {
  if (!originalRows.has(row)) {
    originalRows.set(row, getCells(row));
  }
}

function moveCell(row: HTMLTableRowElement, fromIndex: number, toIndex: number): void {
  const cells = getCells(row);
  if (fromIndex < 0 || fromIndex >= cells.length) return;
  const boundedToIndex = Math.max(0, Math.min(toIndex, cells.length - 1));
  if (fromIndex === boundedToIndex) return;

  rememberRow(row);
  const cell = cells[fromIndex];
  const reference = fromIndex < boundedToIndex ? cells[boundedToIndex + 1] ?? null : cells[boundedToIndex];
  row.insertBefore(cell, reference);
}

function findListColumnIndex(table: HTMLTableElement): number {
  const headerRow = table.querySelector<HTMLTableRowElement>('thead tr');
  if (!headerRow) return -1;

  return getCells(headerRow).findIndex((cell) => {
    const label = (cell.getAttribute('data-label') || cell.textContent || '').trim().toLowerCase();
    return label === 'list';
  });
}

function styleListLink(cell: HTMLElement | undefined): void {
  const anchor = cell?.querySelector<HTMLAnchorElement>('a[href]');
  if (!anchor || anchor.getAttribute(STYLED_ATTR) === '1') return;

  originalAnchors.set(anchor, {
    attributes: Array.from(anchor.attributes, (attribute) => [attribute.name, attribute.value]),
    childNodes: Array.from(anchor.childNodes),
  });
  styleAnchorAsNetSuiteButton(anchor, anchor.textContent?.trim() || 'List');
  anchor.setAttribute(STYLED_ATTR, '1');
}

export function enhanceCustomRecordList(
  root: ParentNode = document,
  urlLike = location.href,
  targetColumnOneBased = 3,
): boolean {
  if (!isCustomRecordListUrl(urlLike) || processing) return false;
  const table = root.querySelector<HTMLTableElement>('table#div__body.uir-list-body, table#div__body');
  if (!table) return false;

  const listIndex = findListColumnIndex(table);
  if (listIndex < 0) return false;

  processing = true;
  const targetIndex = Math.max(0, targetColumnOneBased - 1);
  table.querySelectorAll<HTMLTableRowElement>('thead tr, tbody tr').forEach((row) => {
    const currentIndex = getCells(row).findIndex((cell, index) => {
      const label = (cell.getAttribute('data-label') || cell.textContent || '').trim().toLowerCase();
      return label === 'list' || (Boolean(cell.querySelector('a[href]')) && index === listIndex);
    });
    const fromIndex = currentIndex >= 0 ? currentIndex : listIndex;
    moveCell(row, fromIndex, targetIndex);
    styleListLink(getCells(row)[targetIndex]);
  });
  processing = false;
  return true;
}

function resolveTargetColumn(context?: FeatureContext): number {
  const value = Number(context?.settings?.targetColumn ?? 3);
  return Number.isFinite(value) ? Math.max(1, Math.round(value)) : 3;
}

function refresh(): void {
  if (activeDocument) enhanceCustomRecordList(activeDocument, activeUrl, targetColumn);
}

function cleanup(): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;

  for (const [anchor, snapshot] of originalAnchors.entries()) {
    if (!anchor.isConnected) continue;
    anchor.replaceChildren(...snapshot.childNodes);
    for (const attribute of Array.from(anchor.attributes)) anchor.removeAttribute(attribute.name);
    for (const [name, value] of snapshot.attributes) anchor.setAttribute(name, value);
  }
  originalAnchors.clear();

  for (const [row, cells] of originalRows.entries()) {
    if (!row.isConnected) continue;
    cells.forEach((cell) => row.appendChild(cell));
  }
  originalRows.clear();
  activeDocument = undefined;
  activeUrl = '';
}

function startCustomRecordListEnhancer(context: FeatureContext): void {
  cleanup();
  targetColumn = resolveTargetColumn(context);
  activeDocument = context.uiAdapter?.contentDocument ?? document;
  activeUrl = context.url;
  refresh();
  unsubscribeMutations = subscribeDomMutations(
    'custom-record-list-enhancer',
    refresh,
    activeDocument.documentElement,
  );
}

const entry: FeatureEntry = {
  onEnable: startCustomRecordListEnhancer,
  onDisable: cleanup,
  onPageLoad: startCustomRecordListEnhancer,
};

export default entry;
