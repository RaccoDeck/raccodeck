// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  analyzeWorkOrderShortages,
  evaluateComponentLine,
  type ComponentLine,
} from '../src/modules/work-order-shortage-radar/shortage-detector';
import {
  isWorkOrderPage,
  renderShortageBadge,
  removeShortageHighlights,
  highlightShortageRowsInDom,
} from '../src/modules/work-order-shortage-radar/module.entry';

describe('work-order-shortage-radar', () => {
  it('correctly evaluates individual component lines', () => {
    const readyLine: ComponentLine = {
      lineNumber: 1,
      item: 'COMP-100',
      quantityRequired: 10,
      quantityAvailable: 15,
    };
    const evalReady = evaluateComponentLine(readyLine);
    expect(evalReady.severity).toBe('ready');
    expect(evalReady.missingQuantity).toBe(0);
    expect(evalReady.coverageRatio).toBe(1);

    const partialLine: ComponentLine = {
      lineNumber: 2,
      item: 'COMP-200',
      quantityRequired: 20,
      quantityAvailable: 12,
    };
    const evalPartial = evaluateComponentLine(partialLine);
    expect(evalPartial.severity).toBe('partial');
    expect(evalPartial.missingQuantity).toBe(8);
    expect(evalPartial.coverageRatio).toBe(0.6);

    const stockoutLine: ComponentLine = {
      lineNumber: 3,
      item: 'COMP-300',
      quantityRequired: 5,
      quantityAvailable: 0,
    };
    const evalStockout = evaluateComponentLine(stockoutLine);
    expect(evalStockout.severity).toBe('stockout');
    expect(evalStockout.missingQuantity).toBe(5);
    expect(evalStockout.coverageRatio).toBe(0);
  });

  it('summarizes an empty component list', () => {
    const summary = analyzeWorkOrderShortages([]);
    expect(summary.totalComponents).toBe(0);
    expect(summary.overallStatus).toBe('no-components');
  });

  it('summarizes a 100% ready Work Order', () => {
    const lines: ComponentLine[] = [
      { lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 10 },
      { lineNumber: 2, item: 'B', quantityRequired: 2, quantityAvailable: 2 },
    ];
    const summary = analyzeWorkOrderShortages(lines);
    expect(summary.totalComponents).toBe(2);
    expect(summary.readyCount).toBe(2);
    expect(summary.partialCount).toBe(0);
    expect(summary.stockoutCount).toBe(0);
    expect(summary.overallStatus).toBe('all-ready');
  });

  it('detects partial shortages and critical stockouts', () => {
    const lines: ComponentLine[] = [
      { lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 10 },
      { lineNumber: 2, item: 'B', quantityRequired: 10, quantityAvailable: 4 },
      { lineNumber: 3, item: 'C', quantityRequired: 8, quantityAvailable: 0 },
    ];
    const summary = analyzeWorkOrderShortages(lines);
    expect(summary.totalComponents).toBe(3);
    expect(summary.readyCount).toBe(1);
    expect(summary.partialCount).toBe(1);
    expect(summary.stockoutCount).toBe(1);
    expect(summary.overallStatus).toBe('critical-shortage');
  });

  it('matches Work Order URLs correctly', () => {
    expect(isWorkOrderPage('https://123456.app.netsuite.com/app/accounting/transactions/workord.nl?id=999')).toBe(true);
    expect(isWorkOrderPage('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=999')).toBe(false);
  });

  it('renders and cleans up badge in DOM', () => {
    const lines: ComponentLine[] = [
      { lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 10 },
    ];
    const summary = analyzeWorkOrderShortages(lines);
    const badge = renderShortageBadge(document, summary);

    expect(badge.id).toBe('nsp-wo-shortage-radar-badge');
    expect(badge.textContent).toContain('100%');

    document.body.append(badge);
    expect(document.getElementById('nsp-wo-shortage-radar-badge')).toBeTruthy();

    removeShortageHighlights(document);
    expect(document.getElementById('nsp-wo-shortage-radar-badge')).toBeNull();
  });

  it('restores each native background and priority across refresh, reorder and removal', () => {
    document.body.innerHTML = '<table id="item_splits"><tr class="uir-machine-row" id="item_row_a"><td>A</td></tr><tr class="uir-machine-row" id="item_row_b"><td>B</td></tr></table>';
    const rows = Array.from(document.querySelectorAll<HTMLElement>('tr'));
    rows[0].style.setProperty('background-color', 'rgb(10, 20, 30)', 'important');
    rows[1].style.backgroundColor = 'rgb(30, 20, 10)';
    const shortage = analyzeWorkOrderShortages([{ lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 0 }, { lineNumber: 2, item: 'B', quantityRequired: 5, quantityAvailable: 2 }]);
    highlightShortageRowsInDom(document, shortage);
    highlightShortageRowsInDom(document, shortage);
    rows[0].parentElement!.append(rows[0]);
    rows[1].remove();
    removeShortageHighlights(document);
    expect(rows[0].style.backgroundColor).toBe('rgb(10, 20, 30)');
    expect(rows[0].style.getPropertyPriority('background-color')).toBe('important');
    expect(rows[1].style.backgroundColor).toBe('rgb(30, 20, 10)');
  });

  it('does not overwrite a native refresh or a replacement row at cleanup', () => {
    document.body.innerHTML = '<table id="item_splits"><tr class="uir-machine-row" id="item_row_a"><td>A</td></tr></table>';
    const row = document.querySelector<HTMLElement>('tr')!;
    const shortage = analyzeWorkOrderShortages([{ lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 0 }]);
    highlightShortageRowsInDom(document, shortage);
    row.style.setProperty('background-color', 'navy', 'important');
    const replacement = row.cloneNode(true) as HTMLElement;
    replacement.style.backgroundColor = 'pink';
    row.replaceWith(replacement);
    removeShortageHighlights(document);
    expect(row.style.backgroundColor).toBe('navy');
    expect(row.style.getPropertyPriority('background-color')).toBe('important');
    expect(replacement.style.backgroundColor).toBe('pink');
  });
  it('releases obsolete owned rows on empty or unknown refresh while preserving native formatting', () => {
    document.body.innerHTML = '<table id="item_splits"><tr class="uir-machine-row" id="item_row_a"><td>A</td></tr></table>';
    const row = document.querySelector<HTMLElement>('tr')!;
    row.style.setProperty('background-color', 'navy', 'important');
    const known = analyzeWorkOrderShortages([{ lineNumber: 1, item: 'A', quantityRequired: 5, quantityAvailable: 0 }]);
    highlightShortageRowsInDom(document, known);
    highlightShortageRowsInDom(document, analyzeWorkOrderShortages([]));
    expect(row.style.backgroundColor).toBe('navy');
    expect(row.style.getPropertyPriority('background-color')).toBe('important');
    highlightShortageRowsInDom(document, known);
    row.style.setProperty('background-color', 'pink', 'important');
    highlightShortageRowsInDom(document, analyzeWorkOrderShortages([{ lineNumber: 1, item: 'A', quantityRequired: 5 }]));
    expect(row.style.backgroundColor).toBe('pink');
    expect(row.className).toBe('uir-machine-row');
    removeShortageHighlights(document);
  });
});
