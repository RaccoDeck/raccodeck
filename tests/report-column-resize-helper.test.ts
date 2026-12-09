// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import {
  REPORT_COLUMN_MAX_WIDTH,
  REPORT_COLUMN_MIN_WIDTH,
  REPORT_TABLE_LIMIT,
  attachReportColumnResizeHandles,
  cleanupReportColumnResizeHelper,
  isSupportedReportResizePage,
  resizeFirstReportColumn,
} from '../src/modules/report-column-resize-helper/module.entry';
import { reportColumnResizeHelperManifest } from '../src/modules/report-column-resize-helper/module.manifest';

describe('report column resize helper', () => {
  afterEach(() => {
    cleanupReportColumnResizeHelper();
    document.documentElement.innerHTML = '';
  });

  it('adds a reversible first-column resize handle to report tables', () => {
    document.body.innerHTML = `
      <table class="uir-report-table">
        <thead><tr><th style="width: 260px;">Account</th><th>Amount</th></tr></thead>
        <tbody><tr><td>4000 Sales</td><td>120.00</td></tr></tbody>
      </table>
    `;

    const attached = attachReportColumnResizeHandles(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl?cr=1',
    );
    const header = document.querySelector('th') as HTMLElement;
    const firstBodyCell = document.querySelector('tbody td') as HTMLElement;
    const handle = document.querySelector('[data-nsp-report-column-resizer-handle="1"]');

    expect(attached).toBe(1);
    expect(handle).toBeInstanceOf(HTMLButtonElement);
    expect(handle?.getAttribute('role')).toBe('separator');
    expect(handle?.getAttribute('aria-valuemin')).toBe('160');
    resizeFirstReportColumn([header, firstBodyCell], 320, 160);
    expect(header.style.width).toBe('320px');
    expect(firstBodyCell.style.minWidth).toBe('320px');

    cleanupReportColumnResizeHelper();

    expect(document.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeNull();
    expect(header.getAttribute('style')).toBe('width: 260px;');
    expect(firstBodyCell.getAttribute('style')).toBeNull();
  });

  it('skips NetSuite sublist and grid tables even on report-like pages', () => {
    document.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-report-table">
          <thead><tr><th>Item</th><th>Qty</th></tr></thead>
          <tbody><tr><td>Widget</td><td>1</td></tr></tbody>
        </table>
      </div>
    `;

    expect(attachReportColumnResizeHandles(document, 'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl')).toBe(0);
    expect(document.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeNull();
  });

  it('fails closed outside authenticated HTTPS NetSuite report pages', () => {
    document.body.innerHTML = `
      <table class="uir-report-table">
        <tr><th>Account</th><th>Amount</th></tr>
        <tr><td>Sales</td><td>120</td></tr>
      </table>
    `;

    expect(isSupportedReportResizePage(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl',
    )).toBe(true);
    expect(isSupportedReportResizePage(
      document,
      'http://td3050000.app.netsuite.com/app/reporting/reportrunner.nl',
    )).toBe(false);
    expect(isSupportedReportResizePage(
      document,
      'https://outside.example/app/reporting/reportrunner.nl',
    )).toBe(false);
    expect(isSupportedReportResizePage(
      document,
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?report=1',
    )).toBe(false);

    document.title = 'Notice';
    expect(attachReportColumnResizeHandles(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl',
    )).toBe(0);
  });

  it('reconciles dynamically inserted rows at the retained keyboard width', () => {
    document.body.innerHTML = `
      <table class="uir-report-table">
        <thead><tr><th style="width: 260px">Account</th><th>Amount</th></tr></thead>
        <tbody><tr><td>Sales</td><td>120</td></tr></tbody>
      </table>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl';
    expect(attachReportColumnResizeHandles(document, url)).toBe(1);
    const handle = document.querySelector<HTMLButtonElement>(`[data-nsp-report-column-resizer-handle="1"]`)!;

    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    expect(handle.getAttribute('aria-valuenow')).toBe('276');

    const row = document.createElement('tr');
    row.innerHTML = '<td>Services</td><td>80</td>';
    document.querySelector('tbody')?.append(row);
    expect(attachReportColumnResizeHandles(document, url)).toBe(0);
    const newCell = row.cells[0];
    expect(newCell?.style.width).toBe('276px');
    expect(document.querySelectorAll('[data-nsp-report-column-resizer-handle="1"]')).toHaveLength(1);
  });

  it('bounds widths and the number of decorated report tables', () => {
    expect(resizeFirstReportColumn([document.body], 1, REPORT_COLUMN_MIN_WIDTH)).toBe(REPORT_COLUMN_MIN_WIDTH);
    expect(resizeFirstReportColumn([document.body], 9_999, REPORT_COLUMN_MIN_WIDTH)).toBe(REPORT_COLUMN_MAX_WIDTH);

    document.body.innerHTML = Array.from(
      { length: REPORT_TABLE_LIMIT + 2 },
      (_, index) => `<table class="uir-report-table"><tr><th>Account ${index}</th><th>Amount</th></tr><tr><td>Sales</td><td>1</td></tr></table>`,
    ).join('');
    expect(attachReportColumnResizeHandles(
      document,
      'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl',
    )).toBe(REPORT_TABLE_LIMIT);
    expect(document.querySelectorAll('[data-nsp-report-column-resizer-handle="1"]')).toHaveLength(REPORT_TABLE_LIMIT);
  });

  it('removes stale decorations when a report table becomes hidden', () => {
    document.body.innerHTML = `
      <table class="uir-report-table">
        <tr><th style="width: 240px">Account</th><th>Amount</th></tr>
        <tr><td>Sales</td><td>120</td></tr>
      </table>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl';
    attachReportColumnResizeHandles(document, url);
    const table = document.querySelector('table')!;
    table.hidden = true;

    attachReportColumnResizeHandles(document, url);

    expect(table.hasAttribute('data-nsp-report-column-resizer')).toBe(false);
    expect(table.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeNull();
    expect(table.querySelector('th')?.getAttribute('style')).toBe('width: 240px;');
  });

  it('releases retained state after a decorated report table is removed', () => {
    document.body.innerHTML = `
      <table class="uir-report-table">
        <tr><th style="width: 240px">Account</th><th>Amount</th></tr>
        <tr><td>Sales</td><td>120</td></tr>
      </table>
    `;
    const url = 'https://td3050000.app.netsuite.com/app/reporting/reportrunner.nl';
    attachReportColumnResizeHandles(document, url);
    const table = document.querySelector('table')!;
    const header = table.querySelector('th')!;
    const handle = table.querySelector<HTMLButtonElement>('[data-nsp-report-column-resizer-handle="1"]')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    table.remove();

    expect(attachReportColumnResizeHandles(document, url)).toBe(0);
    expect(header.getAttribute('style')).toBe('width: 240px;');
    expect(table.hasAttribute('data-nsp-report-column-resizer')).toBe(false);
    expect(table.querySelector('[data-nsp-report-column-resizer-handle="1"]')).toBeNull();
  });

  it('is default-off and read-only', () => {
    expect(reportColumnResizeHelperManifest.defaultEnabled).toBe(false);
    expect(reportColumnResizeHelperManifest.riskLevel).toBe('read');
    expect(reportColumnResizeHelperManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(reportColumnResizeHelperManifest.frameSupport).toBe('all');
    expect(reportColumnResizeHelperManifest.version).toBe('0.2.0');
  });
});
