import type { FeatureContext, FeatureEntry } from '../../core/feature-contract';
import { normalizeText as cleanText } from '../../core/utils/text';
import { subscribeDomMutations } from '../../core/observer/observer-bus';
import { createSvgIcon } from '../../core/icons/svg-icon';

export interface SystemNoteRow {
  context: string;
  date: string;
  field: string;
  newValue: string;
  oldValue: string;
  rowElem: HTMLElement;
  type: string;
  user: string;
}

const TOOLBAR_ID = 'nsp-sysnotes-filter-toolbar';
const TOOLBAR_CSS = `
  :host {
    all: initial;
    display: block;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  }
  .nsp-sysnotes-filter-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 10px; margin: 6px 0; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; font-family: inherit; font-size: 12px; color: #1e293b; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04); }
  .nsp-sysnotes-filter-title { font-weight: 700; color: #0f172a; display: flex; align-items: center; gap: 4px; }
  .nsp-sysnotes-filter-input { padding: 4px 8px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; width: 180px; }
  .nsp-sysnotes-filter-select { padding: 4px 6px; font-size: 11px; border: 1px solid #cbd5e1; border-radius: 4px; background: white; max-width: 160px; }
  .nsp-sysnotes-filter-btn { padding: 4px 8px; font-size: 11px; font-weight: 600; cursor: pointer; border-radius: 4px; border: 1px solid #cbd5e1; background: white; color: #1e293b; }
  .nsp-sysnotes-filter-btn:hover { background: #f1f5f9; }
  .nsp-sysnotes-filter-status { font-weight: 600; font-size: 11px; color: #059669; margin-left: auto; }
`;
let activeContentDocument: Document = document;
let unsubscribeMutations: (() => void) | undefined;

export function parseSystemNoteRows(doc: Document = document): SystemNoteRow[] {
  const rows: SystemNoteRow[] = [];
  const table = doc.querySelector<HTMLTableElement>(
    '#systemnotes__tab, #systemnotes_splits, #systemnotestable, [id*="systemnotes"] table, table.uir-list-table, table.uir-machine-table',
  );
  if (!table) return rows;

  const headerRow = table.querySelector<HTMLTableRowElement>(
    'thead tr, tr.uir-list-headerrow, tr.uir-machine-header-row, tr.uir-machine-header',
  ) || (table.querySelector('th') ? table.querySelector<HTMLTableRowElement>('tr:has(th)') : null);

  const colMap = {
    date: -1,
    user: -1,
    context: -1,
    type: -1,
    field: -1,
    oldValue: -1,
    newValue: -1,
  };

  if (headerRow) {
    const headerCells = Array.from(headerRow.querySelectorAll<HTMLElement>('td, th'));
    headerCells.forEach((th, idx) => {
      const label = (
        th.getAttribute('data-label') ||
        th.getAttribute('data-nsps-label') ||
        cleanText(th.textContent)
      ).trim().toLowerCase();
      if (label.includes('date')) colMap.date = idx;
      else if (label.includes('set by') || label.includes('user') || label.includes('author') || label.includes('name')) colMap.user = idx;
      else if (label.includes('context')) colMap.context = idx;
      else if (label.includes('type')) colMap.type = idx;
      else if (label.includes('field')) colMap.field = idx;
      else if (label.includes('old value')) colMap.oldValue = idx;
      else if (label.includes('new value')) colMap.newValue = idx;
    });
  }

  let trElements = Array.from(
    table.querySelectorAll<HTMLTableRowElement>(
      'tr.uir-list-row-tr, tr.uir-machine-row, tr[id^="systemnotesrow"], tr[id^="systemnotes_row_"]',
    ),
  );
  if (!trElements.length) {
    const allTrs = Array.from(table.querySelectorAll<HTMLTableRowElement>('tbody tr, tr'));
    trElements = allTrs.filter(
      (tr) => tr !== headerRow && !tr.closest('thead') && !tr.classList.contains('uir-list-headerrow'),
    );
  }

  trElements.forEach((tr) => {
    if (tr === headerRow || tr.closest('thead') || tr.classList.contains('uir-list-headerrow')) return;
    const cells = Array.from(tr.querySelectorAll('td')).map((td) => {
      const txt = cleanText(td.textContent);
      return txt === '\u00a0' || txt === '&nbsp;' ? '' : txt;
    });
    if (cells.length < 3) return;

    const date = colMap.date >= 0 ? cells[colMap.date] || '' : cells[0] || '';
    const user = colMap.user >= 0 ? cells[colMap.user] || '' : cells[1] || '';
    const context = colMap.context >= 0 ? cells[colMap.context] || '' : cells.length >= 7 ? cells[2] || '' : '';
    const type = colMap.type >= 0 ? cells[colMap.type] || '' : cells.length >= 7 ? cells[3] || '' : (cells.length > 2 ? cells[2] || '' : '');
    const field = colMap.field >= 0 ? cells[colMap.field] || '' : cells.length >= 7 ? cells[4] || '' : (cells.length > 3 ? cells[3] || '' : '');
    const oldValue = colMap.oldValue >= 0 ? cells[colMap.oldValue] || '' : cells.length >= 7 ? cells[5] || '' : (cells.length > 4 ? cells[cells.length - 2] || '' : '');
    const newValue = colMap.newValue >= 0 ? cells[colMap.newValue] || '' : cells.length >= 7 ? cells[6] || '' : (cells.length > 5 ? cells[cells.length - 1] || '' : '');

    rows.push({
      date,
      user,
      context,
      type,
      field,
      oldValue,
      newValue,
      rowElem: tr,
    });
  });

  return rows;
}

export function filterSystemNoteRows(
  rows: SystemNoteRow[],
  query: string,
  fieldFilter: string,
  userFilter: string,
): number {
  const q = query.trim().toLowerCase();
  let visibleCount = 0;

  for (const row of rows) {
    let matches = true;

    if (fieldFilter && row.field !== fieldFilter) {
      matches = false;
    }

    if (userFilter && row.user !== userFilter) {
      matches = false;
    }

    if (q) {
      const searchBlob = `${row.date} ${row.user} ${row.context} ${row.type} ${row.field} ${row.oldValue} ${row.newValue}`.toLowerCase();
      if (!searchBlob.includes(q)) {
        matches = false;
      }
    }

    row.rowElem.style.display = matches ? '' : 'none';
    if (matches) visibleCount++;
  }

  return visibleCount;
}

export function renderSystemNotesFilterToolbar(doc: Document = document): HTMLElement | null {
  if (doc.getElementById(TOOLBAR_ID)) return doc.getElementById(TOOLBAR_ID);

  const anchor = doc.querySelector('#systemnotes_splits, #systemnotes_pane, #systemnotes_layer, #systemnotes__tab');
  if (!anchor) return null;

  const rows = parseSystemNoteRows(doc);

  const host = doc.createElement('div');
  host.id = TOOLBAR_ID;
  host.setAttribute('data-nsp-shadow-surface', 'system-notes-live-filter');
  host.setAttribute('data-testid', 'system-notes-filter-toolbar');
  const root = host.attachShadow({ mode: 'open' });
  const style = doc.createElement('style');
  style.textContent = TOOLBAR_CSS;
  root.append(style);
  const bar = doc.createElement('div');
  bar.className = 'nsp-sysnotes-filter-bar';
  root.append(bar);

  const title = doc.createElement('div');
  title.className = 'nsp-sysnotes-filter-title';
  title.replaceChildren(
    createSvgIcon(doc, 'filter', { size: 14 }),
    doc.createTextNode(' Live Audit Filter')
  );
  bar.appendChild(title);

  // Search input
  const searchInput = doc.createElement('input');
  searchInput.type = 'text';
  searchInput.placeholder = 'Search keyword, value, date...';
  searchInput.className = 'nsp-sysnotes-filter-input';
  searchInput.setAttribute('data-testid', 'sysnotes-filter-search-input');
  bar.appendChild(searchInput);

  // Extract unique fields
  const uniqueFields = Array.from(new Set(rows.map((r) => r.field).filter(Boolean))).sort();
  const fieldSelect = doc.createElement('select');
  fieldSelect.className = 'nsp-sysnotes-filter-select';
  fieldSelect.setAttribute('data-testid', 'sysnotes-filter-field-select');
  fieldSelect.innerHTML = '<option value="">All Fields (Any)</option>';
  uniqueFields.forEach((f) => {
    const opt = doc.createElement('option');
    opt.value = f;
    opt.textContent = f;
    fieldSelect.appendChild(opt);
  });
  bar.appendChild(fieldSelect);

  // Extract unique users
  const uniqueUsers = Array.from(new Set(rows.map((r) => r.user).filter(Boolean))).sort();
  const userSelect = doc.createElement('select');
  userSelect.className = 'nsp-sysnotes-filter-select';
  userSelect.setAttribute('data-testid', 'sysnotes-filter-user-select');
  userSelect.innerHTML = '<option value="">All Users (Any)</option>';
  uniqueUsers.forEach((u) => {
    const opt = doc.createElement('option');
    opt.value = u;
    opt.textContent = u;
    userSelect.appendChild(opt);
  });
  bar.appendChild(userSelect);

  // Reset button
  const resetBtn = doc.createElement('button');
  resetBtn.type = 'button';
  resetBtn.className = 'nsp-sysnotes-filter-btn';
  resetBtn.setAttribute('data-testid', 'sysnotes-filter-reset-btn');
  resetBtn.textContent = 'Reset';
  bar.appendChild(resetBtn);

  // Status message
  const statusElem = doc.createElement('div');
  statusElem.className = 'nsp-sysnotes-filter-status';
  statusElem.setAttribute('data-testid', 'sysnotes-filter-status');
  statusElem.textContent = `${rows.length} changes tracked`;
  bar.appendChild(statusElem);

  function applyFilters() {
    const currentRows = parseSystemNoteRows(doc);
    const count = filterSystemNoteRows(currentRows, searchInput.value, fieldSelect.value, userSelect.value);
    statusElem.textContent = `${count} of ${currentRows.length} visible`;
  }

  searchInput.addEventListener('input', applyFilters);
  searchInput.addEventListener('search', applyFilters);
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      searchInput.value = '';
      applyFilters();
      searchInput.blur();
    }
  });
  fieldSelect.addEventListener('change', applyFilters);
  userSelect.addEventListener('change', applyFilters);

  resetBtn.addEventListener('click', () => {
    searchInput.value = '';
    fieldSelect.value = '';
    userSelect.value = '';
    applyFilters();
  });

  anchor.parentNode?.insertBefore(host, anchor);
  return host;
}

export function removeSystemNotesFilterToolbar(doc: Document = document): void {
  unsubscribeMutations?.();
  unsubscribeMutations = undefined;
  const currentRows = parseSystemNoteRows(doc);
  currentRows.forEach((r) => {
    r.rowElem.style.display = '';
  });
  doc.getElementById(TOOLBAR_ID)?.remove();
}

function mountWithObservation(doc: Document): void {
  removeSystemNotesFilterToolbar(doc);
  const mounted = renderSystemNotesFilterToolbar(doc);
  if (mounted) return;

  const targetNode = doc.documentElement ?? doc.body ?? doc;
  unsubscribeMutations?.();
  unsubscribeMutations = subscribeDomMutations('system-notes-live-filter', () => {
    if (doc.getElementById(TOOLBAR_ID)) return;
    const toolbar = renderSystemNotesFilterToolbar(doc);
    if (toolbar) {
      unsubscribeMutations?.();
      unsubscribeMutations = undefined;
    }
  }, targetNode);
}

export const entry: FeatureEntry = {
  onEnable(context) {
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    mountWithObservation(activeContentDocument);
  },

  onPageLoad(context) {
    activeContentDocument = context.uiAdapter?.contentDocument ?? document;
    mountWithObservation(activeContentDocument);
  },

  onDisable(context) {
    const contextDocument = context.uiAdapter?.contentDocument;
    removeSystemNotesFilterToolbar(activeContentDocument);
    if (contextDocument && contextDocument !== activeContentDocument) {
      removeSystemNotesFilterToolbar(contextDocument);
    }
  },
};

export default entry;
