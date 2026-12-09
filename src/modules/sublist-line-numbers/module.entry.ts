import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { resolveNetSuiteUiAdapter } from '../../core/netsuite/ui-adapter';
import { resolveNetSuitePageContext } from '../../platform/netsuite/page-context';
import { createNetSuitePlacementLease, type NetSuitePlacementLease } from '../../platform/netsuite/placement-lease';

export const SUBLIST_LINE_NUMBER_HEADER_CLASS = 'pt-line-number-header';
export const SUBLIST_LINE_NUMBER_CELL_CLASS = 'pt-line-number-cell';

const SUBLIST_CONTAINER_SELECTOR = [
  'table[id$="machine"]',
  'table[id$="_splits"]',
  'table.uir-machine-table',
  '.uir-machine-table-container',
  '[data-ns-sublist-id]',
  '[data-sublist-id]',
  '[role="grid"]',
].join(', ');

export function isSavedSearchPage(url: string): boolean {
  try {
    const parsed = new URL(url, 'https://system.netsuite.com');
    return /^\/app\/common\/search\//i.test(parsed.pathname)
      || /\/app\/common\/custom\/scriptsearch\.nl$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isSavedSearchSublist(element: HTMLElement): boolean {
  if (element.closest('form[name="search_form"], form#search_form, form#filters_form, form#returnfields_form, form#detailfields_form, form#summaryfilters_form, form#filters_tab_form, form#criteria_tab_form, form#results_tab_form')) return true;
  const form = element.closest('form');
  if (form && form.action && /\/app\/common\/search\//i.test(form.action)) return true;
  const id = (element.getAttribute('id') || '').toLowerCase();
  const sublistId = (
    element.getAttribute('data-ns-sublist-id')
    || element.getAttribute('data-sublist-id')
    || ''
  ).toLowerCase();
  const candidate = `${id} ${sublistId}`;
  return /^(?:critlist|filters|summaryfilters|returnfields|detailfields|summary(?:fields)?|filterfields?|highlight(?:fields)?|summaryhighlight|sortfields?|customsearch|alertusers|recipientfields|subscribedfields|audittrailmach|runlog|translations|roles)/i.test(id)
    || /^(?:critlist|filters|summaryfilters|returnfields|detailfields|summary(?:fields)?|filterfields?|highlight(?:fields)?|summaryhighlight|sortfields?|customsearch|alertusers|recipientfields|subscribedfields|audittrailmach|runlog|translations|roles)/i.test(sublistId)
    || candidate.includes('critlist')
    || candidate.includes('filter')
    || candidate.includes('returnfield')
    || candidate.includes('detailfield')
    || candidate.includes('summaryfield')
    || candidate.includes('highlight');
}

function isOwnedLineNumberNode(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  return element.matches(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`);
}

function nodeMayContainSublist(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as Element;
  if (element instanceof HTMLElement && isSavedSearchSublist(element)) return false;
  return element.matches(SUBLIST_CONTAINER_SELECTOR)
    || element.querySelector(SUBLIST_CONTAINER_SELECTOR) !== null;
}

export function mutationMayAffectSublistLineNumbers(record: MutationRecord): boolean {
  const target = record.target.nodeType === Node.ELEMENT_NODE
    ? record.target as Element
    : record.target.parentElement;
  if (target?.closest(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`)) return false;
  if (target instanceof HTMLElement && isSavedSearchSublist(target)) return false;
  const changedNodes = [...record.addedNodes, ...record.removedNodes];
  if (changedNodes.length > 0 && changedNodes.every(isOwnedLineNumberNode)) return false;
  if (changedNodes.some((node) => node instanceof HTMLElement && isSavedSearchSublist(node))) return false;
  return Boolean(
    target?.closest(SUBLIST_CONTAINER_SELECTOR)
    || changedNodes.some(nodeMayContainSublist),
  );
}

function directTableRows(table: HTMLTableElement): HTMLTableRowElement[] {
  return Array.from(table.querySelectorAll<HTMLTableRowElement>('tr'))
    .filter((row) => row.closest('table') === table);
}

function isHeaderRow(row: HTMLElement): boolean {
  return row.matches('.uir-machine-headerrow, .uir-list-headerrow, .listheaderrow') ||
    Boolean(row.querySelector(':scope > th, :scope > [role="columnheader"], :scope > td.listheadertd, :scope > td.listheadertdleft'));
}

function isEntryOrSpecialRow(row: HTMLElement): boolean {
  if (row.matches([
    '.uir-machine-row-focused',
    '.uir-machine-row-new',
    '.uir-machine-row-inline',
    '.uir-machine-row-edit',
    '.uir-new-row',
    '.listinlinefocusedrow',
    '.uir-list-total-row',
    '.uir-machine-total-row',
    '.totalrow',
    '.listtotalrow',
    '.uir-machine-row-template',
    '[data-ui-role="sublist-entry"]',
    '[data-ui-role="sublist-new-row"]',
  ].join(', '))) {
    return true;
  }
  const id = (row.id || '').toLowerCase();
  if (/(?:_row_entry|_entry|_edit_row|_new_row)$/.test(id) || id.includes('row_entry')) {
    return true;
  }
  if (row.querySelector('.uir-new-row, .listinlinefocusedrow, input[id$="_addedit"], button[id$="_addedit"]')) {
    return true;
  }
  return false;
}

function hasDirectDataCell(row: HTMLElement): boolean {
  return Boolean(row.querySelector(':scope > td, :scope > [role="gridcell"], :scope > [role="cell"]'));
}

function sublistRows(element: HTMLElement): { dataRows: HTMLElement[]; headerRow?: HTMLElement } {
  if (element.tagName === 'TABLE') {
    const rows = directTableRows(element as HTMLTableElement);
    return {
      dataRows: rows.filter((row) => !isHeaderRow(row) && !isEntryOrSpecialRow(row) && hasDirectDataCell(row)),
      headerRow: rows.find(isHeaderRow),
    };
  }

  const nestedTables = Array.from(element.querySelectorAll<HTMLTableElement>('table'));
  const nestedTable = nestedTables.find((table) =>
    /_splits$/i.test(table.id) || table.classList.contains('uir-machine-table'),
  ) ?? nestedTables.find((table) => directTableRows(table).some(hasDirectDataCell));
  if (nestedTable) return sublistRows(nestedTable);

  const rows = Array.from(element.querySelectorAll<HTMLElement>('[role="row"]'));
  return {
    dataRows: rows.filter((row) => !isHeaderRow(row) && !isEntryOrSpecialRow(row) && hasDirectDataCell(row)),
    headerRow: rows.find(isHeaderRow),
  };
}

function hasExistingLineNumberColumn(headerRow: HTMLElement): boolean {
  const firstCell = Array.from(headerRow.children)
    .find((child): child is HTMLElement => child.matches('th, td, [role="columnheader"]'));
  if (!firstCell) return false;
  if (firstCell.classList.contains(SUBLIST_LINE_NUMBER_HEADER_CLASS)) return false;
  if (firstCell.getAttribute('data-nsp-sublist-line-number-cell') === '1') return true;
  return /^(?:#|line|line no\.?|line number|no\.?|number)$/i.test(firstCell.textContent?.trim() ?? '');
}

function createNumberCell(
  row: HTMLElement,
  text: string,
  className: string,
  header: boolean,
  uiMode: string = 'classic',
): HTMLElement {
  const doc = row.ownerDocument;
  const cell = row.tagName === 'TR'
    ? doc.createElement(header && row.querySelector(':scope > th') ? 'th' : 'td')
    : doc.createElement('div');
  cell.className = className;
  cell.textContent = text;
  cell.dataset.nspUiMode = uiMode;
  cell.setAttribute('data-nsp-sublist-line-number-cell', '1');

  if (uiMode === 'redwood') {
    cell.style.padding = '6px 8px';
    cell.style.textAlign = 'center';
    cell.style.fontFamily = '"Oracle Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    cell.style.fontSize = '12px';
    if (header) {
      cell.style.fontWeight = '600';
      cell.style.color = 'var(--oj-sp-color-text-primary, #161514)';
      cell.style.backgroundColor = 'var(--oj-sp-color-bg-neutral-subtle, #f5f4f2)';
      cell.style.borderRight = '1px solid #e0dedb';
      cell.style.borderBottom = '1px solid #e0dedb';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'columnheader');
    } else {
      cell.style.color = 'var(--oj-sp-color-text-secondary, #4a4744)';
      cell.style.backgroundColor = 'var(--oj-sp-color-bg-neutral-base, #ffffff)';
      cell.style.borderRight = '1px solid #f0eeeb';
      cell.style.borderBottom = '1px solid #f0eeeb';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'rowheader');
    }
  } else if (uiMode === 'next') {
    cell.style.padding = '6px 8px';
    cell.style.textAlign = 'center';
    cell.style.fontFamily = '"Oracle Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    cell.style.fontSize = '12px';
    if (header) {
      cell.style.fontWeight = '600';
      cell.style.color = '#161514';
      cell.style.backgroundColor = '#f5f4f2';
      cell.style.borderRight = '1px solid #e0dedb';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'columnheader');
    } else {
      cell.style.color = '#4a4744';
      cell.style.backgroundColor = '#fafafa';
      cell.style.borderRight = '1px solid #e0dedb';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'rowheader');
    }
  } else {
    // Classic NetSuite layout
    cell.style.padding = '3px 6px';
    cell.style.textAlign = 'center';
    cell.style.fontFamily = 'Arial, Helvetica, sans-serif';
    cell.style.fontSize = '11px';
    if (header) {
      cell.style.fontWeight = 'bold';
      cell.style.color = '#333333';
      cell.style.backgroundColor = '#e5e5e5';
      cell.style.borderRight = '1px solid #cbcbcb';
      cell.style.borderBottom = '1px solid #cbcbcb';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'columnheader');
    } else {
      cell.style.color = '#555555';
      cell.style.backgroundColor = '#fafafa';
      cell.style.borderRight = '1px solid #e0e0e0';
      cell.style.borderBottom = '1px solid #e0e0e0';
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') cell.setAttribute('role', 'rowheader');
    }
  }
  return cell;
}

export function applySublistLineNumbers(root: ParentNode = document): number {
  const adapter = resolveNetSuiteUiAdapter(root);
  const doc = adapter.contentDocument;
  const uiMode = adapter.contentMode;
  const currentUrl = doc.defaultView?.location.href ?? (typeof location !== 'undefined' ? location.href : '');
  if (isSavedSearchPage(currentUrl)) return 0;

  const elements = new Set<HTMLElement>([
    ...adapter.collectSublists().map((sublist) => sublist.element),
    ...Array.from(doc.querySelectorAll<HTMLElement>([
      'table[id$="machine"]',
      'table[id$="_splits"]',
      'table.uir-machine-table',
      '[data-ns-sublist-id]',
      '[data-sublist-id]',
    ].join(', '))),
  ]);
  let inserted = 0;
  for (const element of elements) {
    if (isSavedSearchSublist(element)) continue;
    const { dataRows, headerRow } = sublistRows(element);
    if (dataRows.length === 0) continue;
    if (headerRow && hasExistingLineNumberColumn(headerRow)) continue;
    if (headerRow && !headerRow.querySelector(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}`)) {
      headerRow.insertBefore(
        createNumberCell(headerRow, '#', SUBLIST_LINE_NUMBER_HEADER_CLASS, true, uiMode),
        headerRow.firstChild,
      );
      inserted += 1;
    }
    dataRows.forEach((row, index) => {
      const text = String(index + 1);
      const existingCell = row.querySelector(`:scope > .${SUBLIST_LINE_NUMBER_CELL_CLASS}`);
      if (existingCell) {
        // Other modules can append badges to the first cell; keep their nodes intact.
        const numeral = Array.from(existingCell.childNodes).find((node) => node.nodeType === Node.TEXT_NODE);
        if (numeral) {
          if (numeral.nodeValue !== text) numeral.nodeValue = text;
        } else {
          existingCell.insertBefore(row.ownerDocument.createTextNode(text), existingCell.firstChild);
        }
        return;
      }
      row.insertBefore(
        createNumberCell(row, text, SUBLIST_LINE_NUMBER_CELL_CLASS, false, uiMode),
        row.firstChild,
      );
      inserted += 1;
    });
  }
  return inserted;
}

export function cleanupSublistLineNumbers(root: ParentNode = document): void {
  const doc = resolveNetSuiteUiAdapter(root).contentDocument;
  doc.querySelectorAll(`.${SUBLIST_LINE_NUMBER_HEADER_CLASS}, .${SUBLIST_LINE_NUMBER_CELL_CLASS}`)
    .forEach((element) => element.remove());
  doc.querySelectorAll('[data-nsp-placement-slot]')
    .forEach((slot) => {
      if (!slot.children.length) slot.remove();
    });
}

class SublistLineNumbersEntry implements FeatureEntry {
  private observer: MutationObserver | undefined;
  private targetDocument: Document | undefined;
  private scheduled = false;
  private lease: NetSuitePlacementLease | undefined;

  private mount(context: FeatureContext): void {
    this.unmount();
    const url = context.url || (typeof location !== 'undefined' ? location.href : '');
    if (isSavedSearchPage(url)) return;
    this.targetDocument = resolveNetSuiteUiAdapter(context.uiAdapter?.contentDocument ?? document).contentDocument;
    if (isSavedSearchPage(this.targetDocument.defaultView?.location.href ?? url)) return;

    const existingHeader = this.targetDocument.querySelector<HTMLElement>('.uir-machine-headerrow');
    // The lease creates a real header cell. Do not place it over a column
    // already provided by NetSuite or another number owner.
    this.lease = existingHeader && hasExistingLineNumberColumn(existingHeader)
      ? undefined
      : createNetSuitePlacementLease({
      anchorId: 'record.sublists',
      ownerId: 'sublist-line-numbers',
      // This module revalidates number ownership before every placement.
      observation: 'manual',
      placement: 'prepend',
      priority: 10,
      context: () => resolveNetSuitePageContext(this.targetDocument ?? document, { hostUrl: url }),
      createElement: (doc) => {
        const adapter = resolveNetSuiteUiAdapter(this.targetDocument ?? document);
        const headerRow = doc.querySelector<HTMLElement>('.uir-machine-headerrow') ?? doc.createElement('tr');
        return createNumberCell(headerRow, '#', SUBLIST_LINE_NUMBER_HEADER_CLASS, true, adapter.contentMode);
      },
      signal: context.scope?.signal,
      onAvailability: (availability) => {
        if (availability === 'available') context.reportState?.('running');
        else if (availability === 'unsupported') context.reportState?.('not-applicable');
      },
    });
    const targetDoc = this.targetDocument;
    const retireHeaderLease = this.lease?.dispose.bind(this.lease);
    if (this.lease) {
      this.lease.dispose = () => {
        retireHeaderLease?.();
        if (targetDoc) cleanupSublistLineNumbers(targetDoc);
      };
    }

    applySublistLineNumbers(this.targetDocument);
    const Observer = this.targetDocument.defaultView?.MutationObserver ?? MutationObserver;
    const observer = new Observer((records) => {
      if (!records.some(mutationMayAffectSublistLineNumbers)) return;
      if (this.scheduled) return;
      this.scheduled = true;
      queueMicrotask(() => {
        if (this.observer !== observer) return;
        this.scheduled = false;
        if (this.targetDocument) {
          const header = this.targetDocument.querySelector<HTMLElement>('.uir-machine-headerrow');
          if (header && hasExistingLineNumberColumn(header)) {
            // Retire only the header lease; other peer-produced cells retain
            // their identity while the producer reconciles the current table.
            retireHeaderLease?.();
            this.lease = undefined;
          } else {
            this.lease?.reconcile();
          }
          applySublistLineNumbers(this.targetDocument);
        }
      });
    });
    this.observer = observer;
    observer.observe(this.targetDocument.documentElement, { childList: true, subtree: true, attributes: true });
  }

  private unmount(): void {
    this.observer?.disconnect();
    this.observer = undefined;
    if (this.lease) {
      this.lease.dispose();
      this.lease = undefined;
    } else if (this.targetDocument) {
      cleanupSublistLineNumbers(this.targetDocument);
    }
    this.targetDocument = undefined;
    this.scheduled = false;
  }

  onEnable(context: FeatureContext): void {
    this.mount(context);
  }

  onPageLoad(context: FeatureContext): void {
    this.mount(context);
  }

  onDisable(): void {
    this.unmount();
  }
}

export default new SublistLineNumbersEntry();
