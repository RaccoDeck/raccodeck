// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  analyzeThreeWayMatch,
  evaluateMatchLine,
  type BillMatchLine,
} from '../src/modules/three-way-match-helper/match-comparator';
import {
  isVendorBillPage,
  removeMatchHelpers,
  renderMatchHeaderBadge,
} from '../src/modules/three-way-match-helper/module.entry';

describe('three-way-match-helper engine', () => {
  it('identifies an exact match between Bill and PO', () => {
    const line: BillMatchLine = {
      lineNumber: 1,
      item: 'ITEM-1',
      billedQty: 10,
      billedRate: 100,
      poQty: 10,
      poRate: 100,
      receivedQty: 10,
    };
    const res = evaluateMatchLine(line);
    expect(res.status).toBe('exact-match');
    expect(res.qtyVariancePercent).toBe(0);
    expect(res.rateVariancePercent).toBe(0);
  });

  it('identifies a price/rate discrepancy', () => {
    const line: BillMatchLine = {
      lineNumber: 2,
      item: 'ITEM-2',
      billedQty: 5,
      billedRate: 120, // Billed at 120 vs 100 on PO (+20%)
      poQty: 5,
      poRate: 100,
      receivedQty: 5,
    };
    const res = evaluateMatchLine(line, 1.0);
    expect(res.status).toBe('rate-discrepancy');
    expect(res.rateVariancePercent).toBe(20);
    expect(res.explanation).toContain('+20.0%');
  });

  it('identifies a quantity discrepancy exceeding receipts', () => {
    const line: BillMatchLine = {
      lineNumber: 3,
      item: 'ITEM-3',
      billedQty: 15,
      billedRate: 50,
      poQty: 15,
      poRate: 50,
      receivedQty: 10, // Only 10 received!
    };
    const res = evaluateMatchLine(line, 1.0);
    expect(res.status).toBe('quantity-discrepancy');
    expect(res.qtyVariancePercent).toBe(50);
  });

  it('summarizes 3-way match verdict accurately', () => {
    const lines: BillMatchLine[] = [
      { lineNumber: 1, item: 'A', billedQty: 10, billedRate: 50, poQty: 10, poRate: 50, receivedQty: 10 },
      { lineNumber: 2, item: 'B', billedQty: 5, billedRate: 60, poQty: 5, poRate: 50, receivedQty: 5 },
    ];
    const summary = analyzeThreeWayMatch(lines);
    expect(summary.totalLines).toBe(2);
    expect(summary.matchedCount).toBe(1);
    expect(summary.discrepancyCount).toBe(1);
    expect(summary.overallVerdict).toBe('discrepancy');
  });
});

describe('three-way-match-helper DOM & UI', () => {
  it('matches Vendor Bill URLs correctly', () => {
    expect(isVendorBillPage('https://123456.app.netsuite.com/app/accounting/transactions/vendbill.nl?id=45')).toBe(true);
    expect(isVendorBillPage('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45')).toBe(false);
  });

  it('renders and cleans up header badge', () => {
    const lines: BillMatchLine[] = [
      { lineNumber: 1, item: 'A', billedQty: 10, billedRate: 50, poQty: 10, poRate: 50, receivedQty: 10 },
    ];
    const summary = analyzeThreeWayMatch(lines);
    const badge = renderMatchHeaderBadge(document, summary);

    expect(badge.id).toBe('nsp-3way-match-badge');
    expect(badge.textContent).toContain('Conforme');

    document.body.append(badge);
    expect(document.getElementById('nsp-3way-match-badge')).toBeTruthy();

    removeMatchHelpers(document);
    expect(document.getElementById('nsp-3way-match-badge')).toBeNull();
  });
});
