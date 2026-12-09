import { defineLifecycle } from '../../platform/contracts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { parseObservedNumber } from '../../core/utils/observed-number';
import { t } from '../../ui/i18n';
import {
  analyzeWorkOrderShortages,
  type ComponentLine,
  type WorkOrderShortageSummary,
} from './shortage-detector';

const BADGE_CONTAINER_ID = 'nsp-wo-shortage-radar-badge';
const SHORTAGE_ROW_CLASS = 'nsp-wo-shortage-row';
const STOCKOUT_ROW_CLASS = 'nsp-wo-stockout-row';

export function isWorkOrderPage(urlLike = location.href): boolean {
  try {
    const url = new URL(urlLike);
    const path = url.pathname.toLowerCase();
    return path.includes('/workord.nl') || path.includes('/workorder.nl');
  } catch {
    return false;
  }
}

export function parseComponentLinesFromDom(doc: Document = document): ComponentLine[] {
  const lines: ComponentLine[] = [];
  const rows = doc.querySelectorAll<HTMLTableRowElement>(
    'tr[id^="item_row_"], #item_splits tr.uir-machine-row, table#item_table tr.uir-machine-row, table[id*="item"] tr.uir-list-row-cell'
  );

  let fallbackLineNumber = 1;
  const locale = doc.documentElement.lang || undefined;
  for (const row of rows) {
    if (row.classList.contains('uir-machine-header-row')) continue;

    // Detect item name
    const itemCell = row.querySelector<HTMLElement>('td[data-ns-field="item"], td[id*="_item_"], .uir-item-text, td:nth-child(2)');
    const itemText = itemCell?.textContent?.trim() || '';
    if (!itemText) continue;

    // Detect quantity required
    let qtyCell = row.querySelector<HTMLElement>('td[data-ns-field="quantity"], td[id*="_quantity_"]');
    if (!qtyCell) {
      const header = row.closest('table')?.querySelector('tr.uir-machine-header-row, tr.uir-list-header-row, thead tr');
      const quantityColumn = Array.from(header?.children ?? []).findIndex((cell) => {
        const field = cell.getAttribute('data-ns-field')?.toLowerCase();
        const text = cell.textContent?.trim().toLowerCase();
        return field === 'quantity' || /^(?:quantity|quantité|qty)(?:\s+(?:required|requise))?$/.test(text ?? '');
      });
      if (quantityColumn >= 0) qtyCell = row.children[quantityColumn] as HTMLElement | undefined ?? null;
    }
    const quantityRequired = parseObservedNumber(qtyCell?.textContent, locale);

    // Detect quantity available
    const availCell = row.querySelector<HTMLElement>('td[data-ns-field="quantityavailable"], td[id*="_quantityavailable_"], td[data-ns-field="available"]');
    const quantityAvailable = parseObservedNumber(availCell?.textContent, locale);

    // Detect quantity on hand
    const onHandCell = row.querySelector<HTMLElement>('td[data-ns-field="quantityonhand"], td[id*="_quantityonhand_"]');
    const quantityOnHand = parseObservedNumber(onHandCell?.textContent, locale);

    lines.push({
      lineNumber: fallbackLineNumber++,
      item: itemText,
      quantityRequired,
      quantityAvailable,
      quantityOnHand,
      provenance: { source: 'netsuite-dom', asOf: new Date().toISOString(), state: quantityRequired !== undefined && quantityAvailable !== undefined ? 'estimated' : 'incomplete' },
    });
  }

  return lines;
}

export function renderShortageBadge(doc: Document, summary: WorkOrderShortageSummary): HTMLElement {
  const existing = doc.getElementById(BADGE_CONTAINER_ID);
  if (existing) existing.remove();

  const badge = doc.createElement('div');
  badge.id = BADGE_CONTAINER_ID;
  badge.setAttribute('role', 'status');

  let bgColor = '#f0fdf4';
  let borderColor = '#86efac';
  let textColor = '#166534';
  let iconName: 'check' | 'warning' | 'alert-triangle' = 'check';
  let text = `Composants : 100% prêts (${summary.readyCount}/${summary.totalComponents})`;

  if (summary.overallStatus === 'critical-shortage') {
    bgColor = '#fef2f2';
    borderColor = '#fca5a5';
    textColor = '#991b1b';
    iconName = 'warning';
    text = `Rupture : ${summary.stockoutCount} composant(s) épuisé(s)`;
  } else if (summary.overallStatus === 'partial-shortage') {
    bgColor = '#fffbeb';
    borderColor = '#fde68a';
    textColor = '#92400e';
    iconName = 'warning';
    text = `Attention : ${summary.partialCount} composant(s) partiel(s)`;
  } else if (summary.overallStatus === 'no-components') {
    bgColor = '#f3f4f6';
    borderColor = '#d1d5db';
    textColor = '#4b5563';
    iconName = 'check';
    text = 'Aucun composant de nomenclature détecté';
  } else if (summary.overallStatus === 'incomplete') {
    bgColor = '#f3f4f6';
    borderColor = '#d1d5db';
    textColor = '#4b5563';
    iconName = 'warning';
    text = `${t('shortageIncomplete', 'Components: availability incomplete')} (${summary.unknownCount}/${summary.totalComponents})`;
  }
  if (summary.unknownCount > 0 && summary.overallStatus !== 'incomplete') {
    text += ` · ${t('shortageUnknownComponents', 'Unknown components')}: ${summary.unknownCount}`;
  }

  badge.style.cssText = `
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    background: ${bgColor};
    border: 1px solid ${borderColor};
    border-radius: 6px;
    color: ${textColor};
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    margin-left: 12px;
    vertical-align: middle;
    transition: all 0.15s ease-in-out;
  `;

  const icon = createSvgIcon(doc, iconName, { size: 14 });
  const span = doc.createElement('span');
  span.textContent = text;

  badge.append(icon, span);

  badge.addEventListener('click', () => {
    const itemTable = doc.querySelector('#item_splits, #item_table, table[id*="item"]');
    if (itemTable) {
      itemTable.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });

  return badge;
}

export function highlightShortageRowsInDom(doc: Document, summary: WorkOrderShortageSummary): void {
  const rows = doc.querySelectorAll<HTMLTableRowElement>(
    'tr[id^="item_row_"], #item_splits tr.uir-machine-row, table#item_table tr.uir-machine-row'
  );

  const owned = highlightedRows.get(doc) ?? new Map<HTMLTableRowElement, ShortageRowSnapshot>();
  highlightedRows.set(doc, owned);
  const currentRows = new Set(Array.from(rows).slice(0, summary.evaluatedLines.length));
  for (const [row, previous] of owned) {
    if (!currentRows.has(row)) { restoreShortageRow(row, previous); owned.delete(row); }
  }
  summary.evaluatedLines.forEach((evalLine, index) => {
    const row = rows[index];
    if (!row) return;

    let previous = owned.get(row);
    if (evalLine.severity !== 'stockout' && evalLine.severity !== 'partial') {
      if (previous) restoreShortageRow(row, previous);
      owned.delete(row); return;
    }
    if (previous && (row.style.getPropertyValue('background-color') !== previous.applied || row.style.getPropertyPriority('background-color') !== previous.appliedPriority)) {
      restoreShortageRow(row, previous); owned.delete(row); return;
    }
    if (!previous) previous = {
      value: row.style.getPropertyValue('background-color'), priority: row.style.getPropertyPriority('background-color'),
      applied: '', appliedPriority: '', shortageClass: row.classList.contains(SHORTAGE_ROW_CLASS), stockoutClass: row.classList.contains(STOCKOUT_ROW_CLASS),
    };
    row.classList.toggle(STOCKOUT_ROW_CLASS, evalLine.severity === 'stockout' || previous.stockoutClass);
    row.classList.toggle(SHORTAGE_ROW_CLASS, evalLine.severity === 'partial' || previous.shortageClass);
    row.style.setProperty('background-color', evalLine.severity === 'stockout' ? 'rgba(254, 226, 226, 0.4)' : 'rgba(254, 243, 199, 0.35)', previous.priority);
    previous.applied = row.style.getPropertyValue('background-color');
    previous.appliedPriority = row.style.getPropertyPriority('background-color');
    owned.set(row, previous);
  });
}

interface ShortageRowSnapshot { value: string; priority: string; applied: string; appliedPriority: string; shortageClass: boolean; stockoutClass: boolean }
const highlightedRows = new Map<Document, Map<HTMLTableRowElement, ShortageRowSnapshot>>();
function restoreShortageRow(row: HTMLTableRowElement, previous: ShortageRowSnapshot): void {
  if (row.style.getPropertyValue('background-color') === previous.applied && row.style.getPropertyPriority('background-color') === previous.appliedPriority) {
    if (previous.value) row.style.setProperty('background-color', previous.value, previous.priority);
    else row.style.removeProperty('background-color');
  }
  if (!previous.shortageClass) row.classList.remove(SHORTAGE_ROW_CLASS);
  if (!previous.stockoutClass) row.classList.remove(STOCKOUT_ROW_CLASS);
}

export function removeShortageHighlights(doc: Document): void {
  const badge = doc.getElementById(BADGE_CONTAINER_ID);
  if (badge) badge.remove();

  highlightedRows.get(doc)?.forEach((previous, row) => restoreShortageRow(row, previous));
  highlightedRows.delete(doc);
}

export default defineLifecycle({
  page(context) {
    if (!context.uiAdapter?.supports('content-document')) return;
    const adapter = context.uiAdapter;
    const doc = adapter.contentDocument;
    const expectedUrl = doc.location?.href;
    if (!isWorkOrderPage(doc.location?.href ?? location.href)) return;

    const runScan = () => {
      if (context.scope?.signal.aborted || adapter.contentDocument !== doc || doc.location?.href !== expectedUrl) return;
      const lines = parseComponentLinesFromDom(doc);
      if (lines.length === 0) { removeShortageHighlights(doc); return; }

      const summary = analyzeWorkOrderShortages(lines);
      const titleAnchor = doc.querySelector('.uir-page-title, .title_records, .record-title, h1');
      if (titleAnchor) {
        const badge = renderShortageBadge(doc, summary);
        titleAnchor.append(badge);
      }

      highlightShortageRowsInDom(doc, summary);
    };

    // Initial scan with brief settle delay
    const timer = setTimeout(runScan, 300);

    return () => {
      clearTimeout(timer);
      removeShortageHighlights(doc);
    };
  },
});
