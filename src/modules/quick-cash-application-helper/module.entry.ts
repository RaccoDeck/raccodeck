import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { normalizeText as cleanText } from '../../core/utils/text';
import { isNetSuiteHostname } from '../../core/netsuite/hosts';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { getNetSuiteApplicationDocumentUrl } from '../../core/netsuite/document-url';

export interface OpenInvoiceRow {
  amountDue: number;
  applyCheckbox?: HTMLInputElement | null;
  dueDate?: string;
  originalAmount: number;
  paymentInput?: HTMLInputElement | null;
  refNum: string;
  rowElem: HTMLElement;
}

const TOOLBAR_ID = 'nsp-cash-app-toolbar';
const TOOLBAR_CSS = `
  :host {
    all: initial;
    display: block;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  }
  .nsp-cash-app-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    margin: 8px 0;
    background: #f8fafc;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    font-family: sans-serif;
    font-size: 12px;
    color: #1e293b;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  }
  .nsp-cash-app-title { font-weight: 700; color: #0f172a; display: flex; align-items: center; gap: 6px; }
  .nsp-cash-app-btn { padding: 4px 10px; font-size: 11px; font-weight: 600; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white; color: #1e293b; transition: background 0.15s ease; }
  .nsp-cash-app-btn:hover { background: #f1f5f9; }
  .nsp-cash-app-btn.is-primary { background: #2563eb; color: white; border: none; }
  .nsp-cash-app-btn.is-primary:hover { background: #1d4ed8; }
  .nsp-cash-app-search { padding: 4px 8px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; width: 180px; }
  .nsp-cash-app-feedback { font-weight: 600; font-size: 11px; color: #16a34a; margin-left: auto; }
`;

export function isCustomerPaymentPage(urlLike: string): boolean {
  try {
    const url = new URL(urlLike, location.href);
    if (!isNetSuiteHostname(url.hostname)) return false;
    const path = url.pathname.toLowerCase();
    return path.includes('custpymt.nl') || path.includes('/app/accounting/transactions/custpymt.nl');
  } catch {
    return false;
  }
}

function parseCurrency(val: string | null | undefined): number {
  if (!val) return 0;
  const num = parseFloat(val.replace(/[^0-9.-]+/g, ''));
  return isNaN(num) ? 0 : num;
}

export function parseInvoiceRows(doc: Document = document): OpenInvoiceRow[] {
  const rows: OpenInvoiceRow[] = [];
  const applyTable = doc.querySelector('#apply_splits, #applytable, [id*="apply"] table, table.uir-machine-table');
  if (!applyTable) return rows;

  const trElements = applyTable.querySelectorAll<HTMLTableRowElement>('tr.uir-machine-row, tr[id^="apply_row_"]');
  trElements.forEach((tr) => {
    const applyCheckbox = tr.querySelector<HTMLInputElement>('input[type="checkbox"][id*="apply"], input[id*="apply_"]');
    const paymentInput = tr.querySelector<HTMLInputElement>('input[type="text"][id*="amount"], input[id*="payment_"]');

    const textCells = Array.from(tr.querySelectorAll('td')).map((td) => cleanText(td.textContent));
    const refNum = textCells[1] || textCells[0] || '';
    const amountDue = parseCurrency(textCells[textCells.length - 2] || textCells[textCells.length - 1] || '0');
    const originalAmount = parseCurrency(textCells[textCells.length - 3] || '0');
    const dueDate = textCells[2] || '';

    rows.push({
      amountDue,
      applyCheckbox,
      dueDate,
      originalAmount: originalAmount || amountDue,
      paymentInput,
      refNum,
      rowElem: tr,
    });
  });

  return rows;
}

export function filterInvoiceRows(rows: OpenInvoiceRow[], query: string): number {
  const q = query.trim().toLowerCase();
  const doc = rows[0]?.rowElem.ownerDocument;
  if (doc && !q) restoreInvoiceRows(doc);
  let visibleCount = 0;
  for (const row of rows) {
    const matches = !q || row.refNum.toLowerCase().includes(q) || (row.dueDate && row.dueDate.toLowerCase().includes(q));
    const target = row.rowElem;
    const owned = filteredRows.get(target.ownerDocument) ?? new Map<HTMLElement, DisplaySnapshot>();
    filteredRows.set(target.ownerDocument, owned);
    const previous = owned.get(target);
    if (matches) {
      if (previous) restoreInvoiceRow(target, previous);
      owned.delete(target);
    } else if (!previous) {
      const baseline = { value: target.style.getPropertyValue('display'), priority: target.style.getPropertyPriority('display') };
      target.style.setProperty('display', 'none', baseline.priority);
      owned.set(target, { ...baseline, applied: target.style.getPropertyValue('display'), appliedPriority: target.style.getPropertyPriority('display') });
    }
    if (matches) visibleCount++;
  }
  return visibleCount;
}

interface DisplaySnapshot { value: string; priority: string; applied: string; appliedPriority: string }
const filteredRows = new Map<Document, Map<HTMLElement, DisplaySnapshot>>();
function restoreInvoiceRow(row: HTMLElement, previous: DisplaySnapshot): void {
  if (row.style.getPropertyValue('display') !== previous.applied || row.style.getPropertyPriority('display') !== previous.appliedPriority) return;
  if (previous.value) row.style.setProperty('display', previous.value, previous.priority);
  else row.style.removeProperty('display');
}
function restoreInvoiceRows(doc: Document): void {
  filteredRows.get(doc)?.forEach((previous, row) => restoreInvoiceRow(row, previous));
  filteredRows.delete(doc);
}

export function matchExactPayment(rows: OpenInvoiceRow[], targetAmount: number): boolean {
  if (targetAmount <= 0) return false;
  for (const row of rows) {
    if (Math.abs(row.amountDue - targetAmount) < 0.01) {
      if (row.applyCheckbox && !row.applyCheckbox.checked) {
        row.applyCheckbox.checked = true;
        const EventConstructor = row.applyCheckbox.ownerDocument.defaultView?.Event ?? Event;
        row.applyCheckbox.dispatchEvent(new EventConstructor('change', { bubbles: true }));
      }
      row.rowElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return true;
    }
  }
  return false;
}

export function renderCashAppToolbar(doc: Document = document): HTMLElement | null {
  if (doc.getElementById(TOOLBAR_ID)) return doc.getElementById(TOOLBAR_ID);

  const anchor =
    doc.querySelector('#apply_pane, #apply_form, #apply_layer, .uir-machine-table') ??
    doc.querySelector('.uir-page-title');

  if (!anchor) return null;

  const host = doc.createElement('div');
  host.id = TOOLBAR_ID;
  host.setAttribute('data-nsp-shadow-surface', 'quick-cash-application-helper');
  host.setAttribute('data-testid', 'cash-app-toolbar');
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = TOOLBAR_CSS;
  root.append(style);

  const bar = doc.createElement('div');
  bar.className = 'nsp-cash-app-bar';
  root.append(bar);

  const title = doc.createElement('div');
  title.className = 'nsp-cash-app-title';
  const boltIcon = createSvgIcon(doc, 'bolt', { size: 16 });
  title.append(boltIcon, doc.createTextNode(' Cash Application Assistant'));
  bar.appendChild(title);

  // Search input
  const searchInput = doc.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Filter invoices (PO, Ref, Date)...';
  searchInput.className = 'nsp-cash-app-search';
  searchInput.setAttribute('data-testid', 'cash-app-filter-input');
  const feedback = doc.createElement('div');
  feedback.className = 'nsp-cash-app-feedback';

  const onSearchChange = () => {
    if (!host.isConnected) return;
    const rows = parseInvoiceRows(doc);
    const count = filterInvoiceRows(rows, searchInput.value);
    feedback.textContent = `${count} of ${rows.length} visible`;
  };
  searchInput.addEventListener('input', onSearchChange);
  searchInput.addEventListener('search', onSearchChange);
  searchInput.addEventListener('keydown', (event) => {
    if (!host.isConnected) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      searchInput.value = '';
      const rows = parseInvoiceRows(doc);
      filterInvoiceRows(rows, '');
      feedback.textContent = `All ${rows.length} invoices visible`;
      searchInput.blur();
    }
  });
  bar.appendChild(searchInput);

  // Exact Match button
  const matchBtn = doc.createElement('button');
  matchBtn.type = 'button';
  matchBtn.className = 'nsp-cash-app-btn is-primary';
  matchBtn.setAttribute('data-testid', 'cash-app-exact-match-btn');
  matchBtn.textContent = '🎯 Match Exact Amount';
  matchBtn.addEventListener('click', () => {
    if (!host.isConnected) return;
    const paymentElem = doc.querySelector<HTMLInputElement>('#payment_val, #payment, #total_val, input[name="payment"]');
    const paymentAmount = parseCurrency(paymentElem?.value || paymentElem?.textContent);
    const rows = parseInvoiceRows(doc);
    const found = matchExactPayment(rows, paymentAmount);
    if (found) {
      feedback.textContent = `✓ Exact invoice matched for $${paymentAmount.toFixed(2)}`;
    } else {
      feedback.textContent = `No exact match for $${paymentAmount.toFixed(2)}`;
    }
  });
  bar.appendChild(matchBtn);

  // Clear Filter button
  const clearBtn = doc.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'nsp-cash-app-btn';
  clearBtn.textContent = 'Show All';
  clearBtn.addEventListener('click', () => {
    if (!host.isConnected) return;
    searchInput.value = '';
    const rows = parseInvoiceRows(doc);
    filterInvoiceRows(rows, '');
    feedback.textContent = `All ${rows.length} invoices visible`;
  });
  bar.appendChild(clearBtn);
  bar.appendChild(feedback);

  anchor.parentNode?.insertBefore(host, anchor);
  return host;
}

const mutationSubscriptions = new Map<Document, () => void>();
const mountOwners = new Map<Document, object>();
let activeDocument: Document | undefined;

export function removeCashAppToolbar(doc: Document = document): void {
  mutationSubscriptions.get(doc)?.();
  mutationSubscriptions.delete(doc);
  mountOwners.delete(doc);
  restoreInvoiceRows(doc);
  doc.getElementById(TOOLBAR_ID)?.remove();
}

function mountCashAppWithObservation(doc: Document): void {
  removeCashAppToolbar(doc);
  const mounted = renderCashAppToolbar(doc);
  if (mounted) return;

  const targetNode = doc.documentElement ?? doc.body ?? doc;
  mutationSubscriptions.set(doc, subscribeDomMutations('quick-cash-application-helper', () => {
    if (doc.getElementById(TOOLBAR_ID)) return;
    const toolbar = renderCashAppToolbar(doc);
    if (toolbar) {
      mutationSubscriptions.get(doc)?.();
      mutationSubscriptions.delete(doc);
    }
  }, targetNode));
}

export const entry: FeatureEntry = {
  onEnable(context: FeatureContext) {
    const doc = context.uiAdapter?.contentDocument ?? document;
    if (activeDocument && activeDocument !== doc) removeCashAppToolbar(activeDocument);
    if (isCustomerPaymentPage((getNetSuiteApplicationDocumentUrl(doc) ?? context.url) || location.href)) {
      activeDocument = doc;
      mountCashAppWithObservation(doc);
      const owner = {};
      mountOwners.set(doc, owner);
      context.scope?.add(() => {
        if (mountOwners.get(doc) === owner) removeCashAppToolbar(doc);
        if (activeDocument === doc && !doc.getElementById(TOOLBAR_ID)) activeDocument = undefined;
      });
    } else if (activeDocument) {
      removeCashAppToolbar(activeDocument);
      activeDocument = undefined;
    }
  },

  onPageLoad(context: FeatureContext) {
    entry.onEnable?.(context);
  },

  onDisable(context) {
    if (activeDocument) removeCashAppToolbar(activeDocument);
    activeDocument = undefined;
    const contextDocument = context.uiAdapter?.contentDocument;
    removeCashAppToolbar(contextDocument ?? document);
  },
};

export default entry;
