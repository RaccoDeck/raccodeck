import { defineLifecycle } from '../../platform/contracts';
import { createSvgIcon } from '../../core/icons/svg-icon';
import { parseObservedNumber } from '../../core/utils/observed-number';
import { t } from '../../ui/i18n';
import {
  analyzeThreeWayMatch,
  type BillMatchLine,
  type ThreeWayMatchSummary,
} from './match-comparator';

const HEADER_BADGE_ID = 'nsp-3way-match-badge';
const ROW_PILL_CLASS = 'nsp-3way-match-pill';

export function isVendorBillPage(urlLike = location.href): boolean {
  try {
    const url = new URL(urlLike);
    const path = url.pathname.toLowerCase();
    return path.includes('/vendbill.nl') || path.includes('/vendorbill.nl');
  } catch {
    return false;
  }
}

export function parseVendorBillLines(doc: Document = document): BillMatchLine[] {
  const lines: BillMatchLine[] = [];
  const rows = doc.querySelectorAll<HTMLTableRowElement>(
    '#item_splits tr.uir-machine-row, table#item_table tr.uir-machine-row, tr[id^="item_row_"]'
  );

  let lineNumber = 1;
  const locale = doc.documentElement.lang || undefined;
  const observedValue = (cell: HTMLElement | null, currency = false) => {
    const copy = cell?.cloneNode(true) as HTMLElement | undefined;
    copy?.querySelectorAll(`.${ROW_PILL_CLASS}`).forEach((pill) => pill.remove());
    const text = copy?.textContent?.trim();
    // Rate cells may carry a displayed currency adornment. Strip only a bounded
    // prefix/suffix, then require the complete scalar syntax for the document locale.
    const scalar = currency ? text
      ?.replace(/^(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|CNY|[$€£])\s*/i, '')
      .replace(/\s*(?:USD|EUR|GBP|CAD|AUD|NZD|JPY|CHF|CNY|[$€£])$/i, '') : text;
    return parseObservedNumber(scalar, locale);
  };
  rows.forEach((row) => {
    if (row.classList.contains('uir-machine-header-row')) return;

    const itemCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="item"], td[id*="_item_"], .uir-item-text, td:nth-child(2)'
    );
    const itemText = itemCell?.textContent?.trim() || '';
    if (!itemText) return;

    const qtyCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="quantity"], td[id*="_quantity_"]'
    );
    const qty = observedValue(qtyCell);

    const rateCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="rate"], td[id*="_rate_"]'
    );
    const rate = observedValue(rateCell, true);

    // PO comparative fields in native NetSuite rows
    const poQtyCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="orderquantity"], td[id*="_orderquantity_"], td[data-ns-field="poqty"]'
    );
    const poQty = observedValue(poQtyCell);

    const poRateCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="porate"], td[id*="_porate_"], td[data-ns-field="orderdocrate"]'
    );
    const poRate = observedValue(poRateCell, true);

    const receivedQtyCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="quantityreceived"], td[id*="_quantityreceived_"]'
    );
    const receivedQty = observedValue(receivedQtyCell);

    lines.push({
      lineNumber: lineNumber++,
      item: itemText,
      billedQty: qty,
      billedRate: rate,
      poQty,
      poRate,
      receivedQty,
      provenance: { source: 'netsuite-dom', asOf: new Date().toISOString(), state: [qty, rate, poQty, poRate, receivedQty].every((value) => value !== undefined) ? 'estimated' : 'incomplete' },
    });
  });

  return lines;
}

export function renderMatchHeaderBadge(doc: Document, summary: ThreeWayMatchSummary): HTMLElement {
  const existing = doc.getElementById(HEADER_BADGE_ID);
  if (existing) existing.remove();

  const badge = doc.createElement('div');
  badge.id = HEADER_BADGE_ID;
  badge.setAttribute('role', 'status');

  let bgColor = '#f0fdf4';
  let borderColor = '#86efac';
  let textColor = '#166534';
  let iconName: 'check' | 'warning' = 'check';
  let text = `3-Way Match : Conforme (${summary.matchedCount}/${summary.totalLines})`;

  if (summary.overallVerdict === 'discrepancy') {
    bgColor = '#fef2f2';
    borderColor = '#fca5a5';
    textColor = '#991b1b';
    iconName = 'warning';
    text = `3-Way Match : ${summary.discrepancyCount} anomalie(s) détectée(s)`;
  } else if (summary.overallVerdict === 'warning') {
    bgColor = '#fffbeb';
    borderColor = '#fde68a';
    textColor = '#92400e';
    iconName = 'warning';
    text = `3-Way Match : Écarts mineurs tolérés (${summary.varianceCount})`;
  } else if (summary.overallVerdict === 'incomplete') {
    bgColor = '#f3f4f6';
    borderColor = '#d1d5db';
    textColor = '#4b5563';
    iconName = 'warning';
    text = `${t('threeWayIncomplete', '3-Way Match: comparison incomplete')} (${summary.unmatchedCount}/${summary.totalLines})`;
  }
  if (summary.unmatchedCount > 0 && summary.overallVerdict !== 'incomplete') {
    text += ` · ${t('threeWayUnknownLines', 'Unknown lines')}: ${summary.unmatchedCount}`;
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
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  `;

  const icon = createSvgIcon(doc, iconName, { size: 14 });
  const span = doc.createElement('span');
  span.textContent = text;
  badge.append(icon, span);

  badge.addEventListener('click', () => {
    const table = doc.querySelector('#item_splits, #item_table, table[id*="item"]');
    if (table) table.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  return badge;
}

export function updateVendorBillMatchPills(doc: Document, summary: ThreeWayMatchSummary): void {
  const rows = doc.querySelectorAll<HTMLTableRowElement>(
    '#item_splits tr.uir-machine-row, table#item_table tr.uir-machine-row, tr[id^="item_row_"]'
  );

  summary.evaluatedLines.forEach((evalLine, index) => {
    const row = rows[index];
    if (!row) return;

    const rateCell = row.querySelector<HTMLElement>(
      'td[data-ns-field="rate"], td[id*="_rate_"], td[data-ns-field="item"], td:nth-child(2)'
    );
    if (!rateCell) return;

    const existingPill = rateCell.querySelector(`.${ROW_PILL_CLASS}`);
    if (existingPill) existingPill.remove();

    const pill = doc.createElement('div');
    pill.className = ROW_PILL_CLASS;
    pill.title = evalLine.explanation;

    let pillColor = '#16a34a';
    let pillText = 'Match PO';

    if (evalLine.status === 'quantity-discrepancy') {
      pillColor = '#dc2626';
      pillText = `Écart Qté (${evalLine.qtyVariancePercent! > 0 ? '+' : ''}${evalLine.qtyVariancePercent!.toFixed(0)}%)`;
    } else if (evalLine.status === 'rate-discrepancy') {
      pillColor = '#dc2626';
      pillText = `Écart Prix (+${evalLine.rateVariancePercent!.toFixed(1)}%)`;
    } else if (evalLine.status === 'acceptable-variance') {
      pillColor = '#d97706';
      pillText = 'Tolérance';
    } else if (evalLine.status === 'unmatched') {
      pillColor = '#64748b';
      pillText = t('threeWayUnknownPill', 'Comparison unavailable');
    }

    pill.style.cssText = `
      display: inline-block;
      margin-top: 2px;
      padding: 1px 5px;
      font-size: 10px;
      font-weight: 600;
      color: #ffffff;
      background: ${pillColor};
      border-radius: 3px;
    `;
    pill.textContent = pillText;
    rateCell.append(pill);
  });
}

export function removeMatchHelpers(doc: Document = document): void {
  const badge = doc.getElementById(HEADER_BADGE_ID);
  if (badge) badge.remove();

  const pills = doc.querySelectorAll(`.${ROW_PILL_CLASS}`);
  pills.forEach((p) => p.remove());
}

export default defineLifecycle({
  page(context) {
    if (!context.uiAdapter?.supports('content-document')) return;
    const doc = context.uiAdapter.contentDocument;
    if (!isVendorBillPage(doc.location?.href ?? location.href)) return;

    const runCheck = () => {
      const lines = parseVendorBillLines(doc);
      if (lines.length === 0) return;

      const summary = analyzeThreeWayMatch(lines);
      const titleAnchor = doc.querySelector('.uir-page-title, .title_records, .record-title, h1');
      if (titleAnchor) {
        const badge = renderMatchHeaderBadge(doc, summary);
        titleAnchor.append(badge);
      }

      updateVendorBillMatchPills(doc, summary);
    };

    const timer = setTimeout(runCheck, 350);

    return () => {
      clearTimeout(timer);
      removeMatchHelpers(doc);
    };
  },
});
