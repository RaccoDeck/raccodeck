import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { takeArrayLike as boundedElements } from '../../core/utils/arrays';
import { normalizeTextLimited } from '../../core/utils/text';
import { resolveFeatureContentTarget } from '../../core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { resolveSameOriginNetSuiteHttpsUrl } from '../../core/netsuite/hosts';
import { openWorkbench } from '../../core/ui-kit/workbench';
import { isComputedVisibleElement } from '../../core/dom/visible';
import { createDataTable } from '../../core/ui-kit/data-table';
import { createStatusRegion } from '../../core/ui-kit/status-region';
import { t } from '../../ui/i18n';

export type PageIndexKind = 'button' | 'field' | 'link' | 'sublist' | 'tab';

export interface PageIndexItem {
  href?: string;
  id: string;
  kind: PageIndexKind;
  label: string;
  value?: string;
}

export const PAGE_INDEX_FIELD_LIMIT = 500;
export const PAGE_INDEX_SUBLIST_LIMIT = 100;
export const PAGE_INDEX_BUTTON_LIMIT = 300;
export const PAGE_INDEX_TAB_LIMIT = 100;
export const PAGE_INDEX_LINK_LIMIT = 500;
export const PAGE_INDEX_ITEM_LIMIT = 1_000;
export const PAGE_INDEX_VALUE_LENGTH_LIMIT = 500;

const OWNED_SELECTOR = '#nsp-command-center, [data-nsp-command-center], [data-nsp-command-center-host], [data-nsp-workbench], [data-nsp-workbench-host], [data-nsp-overlay-portal], [data-nsp-injected], [data-nsp-shadow-surface], [data-nsp-placement-slot], [data-nsp-field-finder-launcher], .nsp-field-finder-launcher, [id^="nsp-"]';

const cleanText = (value: string | null | undefined): string => normalizeTextLimited(value, PAGE_INDEX_VALUE_LENGTH_LIMIT);

function isHidden(element: HTMLElement): boolean {
  return !isComputedVisibleElement(element, OWNED_SELECTOR);
}

function addUnique(items: PageIndexItem[], seen: Set<string>, item: PageIndexItem): void {
  const key = `${item.kind}:${item.id}:${item.label}:${item.href ?? ''}`;
  if (!item.label || seen.has(key) || items.length >= PAGE_INDEX_ITEM_LIMIT) return;
  seen.add(key);
  items.push(item);
}

export function collectPageLocalIndex(
  root: ParentNode = document,
  currentUrl = location.href,
): PageIndexItem[] {
  const seen = new Set<string>();
  const items: PageIndexItem[] = [];

  const adapter = resolveNetSuiteUiAdapter(root);
  for (const field of adapter.collectFields(PAGE_INDEX_FIELD_LIMIT)) {
    if (field.fieldKind === 'hidden' || isHidden(field.labelElement) || (field.valueElement && isHidden(field.valueElement))) continue;
    addUnique(items, seen, {
      id: field.id,
      kind: 'field',
      label: field.label,
      value: cleanText(field.value),
    });
  }

  for (const sublist of adapter.collectSublists(PAGE_INDEX_SUBLIST_LIMIT)) {
    if (isHidden(sublist.element)) continue;
    addUnique(items, seen, {
      id: sublist.id,
      kind: 'sublist',
      label: sublist.label,
      value: `${sublist.rowCount} rows, ${sublist.columnCount} columns`,
    });
  }

  for (const button of boundedElements(root.querySelectorAll<HTMLElement>('button, input[type="button"], input[type="submit"], a.uir-button'), PAGE_INDEX_BUTTON_LIMIT)) {
    if (isHidden(button)) continue;
    const label = button instanceof HTMLInputElement ? button.value : cleanText(button.textContent || button.getAttribute('aria-label'));
    addUnique(items, seen, {
      id: button.id || button.getAttribute('name') || label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      kind: 'button',
      label,
    });
  }

  for (const tab of boundedElements(root.querySelectorAll<HTMLElement>('[role="tab"], a[id$="_lnk"], a[data-toggle="tab"]'), PAGE_INDEX_TAB_LIMIT)) {
    if (isHidden(tab)) continue;
    const href = tab instanceof HTMLAnchorElement
      ? resolveSameOriginNetSuiteHttpsUrl(tab.getAttribute('href'), currentUrl)?.href
      : undefined;
    addUnique(items, seen, {
      href,
      id: tab.id || cleanText(tab.textContent).toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      kind: 'tab',
      label: cleanText(tab.textContent),
    });
  }

  for (const link of boundedElements(root.querySelectorAll<HTMLAnchorElement>('a[href]'), PAGE_INDEX_LINK_LIMIT)) {
    if (isHidden(link)) continue;
    const label = cleanText(link.textContent || link.title);
    if (!label || label.length > 120) continue;
    const href = resolveSameOriginNetSuiteHttpsUrl(link.getAttribute('href'), currentUrl)?.href;
    addUnique(items, seen, {
      href,
      id: link.id || label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      kind: 'link',
      label,
    });
  }

  return items.sort((a, b) => `${a.kind}:${a.label}`.localeCompare(`${b.kind}:${b.label}`));
}

function renderPageIndexRows(
  tableBody: HTMLTableSectionElement,
  items: PageIndexItem[],
  filter: string,
  currentUrl: string,
): number {
  const ownerDocument = tableBody.ownerDocument;
  tableBody.textContent = '';
  const query = filter.trim().toLowerCase();
  const visible = items.filter((item) => !query || `${item.kind} ${item.id} ${item.label} ${item.value ?? ''}`.toLowerCase().includes(query));
  for (const item of visible.slice(0, 300)) {
    const row = ownerDocument.createElement('tr');
    for (const value of [item.kind, item.id, item.label, item.value ?? '']) {
      const cell = ownerDocument.createElement('td');
      cell.textContent = value;
      row.append(cell);
    }
    const linkCell = ownerDocument.createElement('td');
    if (item.href) {
      const safeUrl = resolveSameOriginNetSuiteHttpsUrl(item.href, currentUrl);
      if (safeUrl) {
        const link = ownerDocument.createElement('a');
        link.href = safeUrl.href;
        link.target = '_blank';
        link.rel = 'noreferrer';
        link.textContent = 'Open';
        linkCell.append(link);
      }
    }
    row.append(linkCell);
    tableBody.append(row);
  }
  return visible.length;
}

export function renderPageLocalIndexPanel(container: HTMLElement, context?: FeatureContext): void {
  const ownerDocument = container.ownerDocument;
  const target = resolveFeatureContentTarget(
    context ?? { url: ownerDocument.location.href },
    ownerDocument,
    (pathname) => /\.nl$/i.test(pathname),
  );
  const items = collectPageLocalIndex(target.contentDocument, target.expectedUrl);
  const root = ownerDocument.createElement('div');
  const summary = ownerDocument.createElement('p');
  summary.className = 'muted';
  summary.textContent = `${items.length} local page commands/items indexed from visible DOM.`;
  const toolbar = ownerDocument.createElement('div');
  toolbar.className = 'toolbar';
  const filter = ownerDocument.createElement('input');
  filter.type = 'search';
  filter.placeholder = 'Filter fields, buttons, tabs, links...';
  filter.setAttribute('aria-label', t('pageLocalIndexFilter', 'Filter indexed items'));
  const copy = ownerDocument.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy JSON';
  copy.addEventListener('click', () => ownerDocument.defaultView?.navigator.clipboard?.writeText(JSON.stringify(items, null, 2)).catch(() => undefined));
  toolbar.append(filter, copy);

  const { table, body } = createDataTable(['Kind', 'ID', 'Label', 'Value', 'Link'], { document: ownerDocument });
  const empty = createStatusRegion({ document: ownerDocument, className: 'muted' });
  const updateRows = () => {
    const count = renderPageIndexRows(body, items, filter.value, target.expectedUrl);
    empty.element.hidden = count !== 0;
    empty.setText(count ? '' : items.length
      ? t('pageLocalIndexNoMatches', 'No indexed items match this filter.')
      : t('pageLocalIndexEmpty', 'No visible items were indexed on this page.'));
  };
  filter.addEventListener('input', updateRows);
  root.append(summary, toolbar, empty.element, table);
  container.textContent = '';
  container.append(root);
  updateRows();
}

const entry: FeatureEntry = {
  onAction(context) {
    openWorkbench({ initialFeatureId: 'page-local-index', context });
  },
  renderPanel(container, context) {
    renderPageLocalIndexPanel(container, context);
  },
};

export default entry;
