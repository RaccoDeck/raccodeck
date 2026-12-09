// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { LifecycleScope } from '../src/core/lifecycle-scope';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import {
  entry,
  filterInvoiceRows,
  isCustomerPaymentPage,
  matchExactPayment,
  parseInvoiceRows,
  removeCashAppToolbar,
  renderCashAppToolbar,
} from '../src/modules/quick-cash-application-helper/module.entry';

describe('quick-cash-application-helper module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    removeCashAppToolbar(document);
  });

  it('detects customer payment pages', () => {
    expect(isCustomerPaymentPage('https://123456.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=123')).toBe(true);
    expect(isCustomerPaymentPage('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123')).toBe(false);
  });

  it('parses invoice rows and matches exact payment amount', () => {
    document.body.innerHTML = `
      <input id="payment_val" value="1250.00">
      <div id="apply_pane">
        <table class="uir-machine-table">
          <tr class="uir-machine-row">
            <td><input type="checkbox" id="apply_1"></td>
            <td>INV-1001</td>
            <td>2026-08-01</td>
            <td>$500.00</td>
            <td>$500.00</td>
          </tr>
          <tr class="uir-machine-row">
            <td><input type="checkbox" id="apply_2"></td>
            <td>INV-1002</td>
            <td>2026-08-05</td>
            <td>$1,250.00</td>
            <td>$1,250.00</td>
          </tr>
        </table>
      </div>
    `;

    const rows = parseInvoiceRows(document);
    expect(rows).toHaveLength(2);
    expect(rows[0].refNum).toBe('INV-1001');
    expect(rows[0].amountDue).toBe(500);
    expect(rows[1].refNum).toBe('INV-1002');
    expect(rows[1].amountDue).toBe(1250);

    const matched = matchExactPayment(rows, 1250);
    expect(matched).toBe(true);
    expect(rows[1].applyCheckbox?.checked).toBe(true);
  });

  it('filters invoice rows by query', () => {
    document.body.innerHTML = `
      <div id="apply_pane">
        <table class="uir-machine-table">
          <tr class="uir-machine-row">
            <td><input type="checkbox" id="apply_1"></td>
            <td>PO-9921 / INV-1001</td>
            <td>2026-08-01</td>
            <td>$500.00</td>
          </tr>
          <tr class="uir-machine-row">
            <td><input type="checkbox" id="apply_2"></td>
            <td>INV-2002</td>
            <td>2026-08-05</td>
            <td>$700.00</td>
          </tr>
        </table>
      </div>
    `;

    const rows = parseInvoiceRows(document);
    const count = filterInvoiceRows(rows, '9921');
    expect(count).toBe(1);
    expect(rows[0].rowElem.style.display).toBe('');
    expect(rows[1].rowElem.style.display).toBe('none');
  });

  it('restores exact native display and priority after repeated filtering and removal', () => {
    document.body.innerHTML = '<table id="apply_splits"><tr class="uir-machine-row"><td>INV-A</td><td>OTHER</td><td>1</td></tr></table>';
    const rows = parseInvoiceRows(document);
    const row = rows[0].rowElem;
    row.style.setProperty('display', 'table-row', 'important');
    filterInvoiceRows(rows, 'missing');
    filterInvoiceRows(rows, 'missing');
    filterInvoiceRows(rows, '');
    expect(row.style.getPropertyValue('display')).toBe('table-row');
    expect(row.style.getPropertyPriority('display')).toBe('important');
    filterInvoiceRows(rows, 'missing');
    row.remove();
    removeCashAppToolbar(document);
    expect(row.style.getPropertyValue('display')).toBe('table-row');
    expect(row.style.getPropertyPriority('display')).toBe('important');
  });

  it('preserves a later native display on disable instead of restoring an obsolete baseline', () => {
    document.body.innerHTML = '<table id="apply_splits"><tr class="uir-machine-row"><td>INV-A</td><td>OTHER</td><td>1</td></tr></table>';
    const rows = parseInvoiceRows(document);
    const row = rows[0].rowElem;
    row.style.display = 'table-row';
    filterInvoiceRows(rows, 'missing');
    row.style.setProperty('display', 'flex', 'important');
    removeCashAppToolbar(document);
    expect(row.style.display).toBe('flex');
    expect(row.style.getPropertyPriority('display')).toBe('important');
  });

  it.each(['', 'none', 'block', 'flex'])('preserves native display %s instead of making every match visible', (display) => {
    document.body.innerHTML = '<table id="apply_splits"><tr class="uir-machine-row"><td>INV</td><td>OTHER</td><td>1</td></tr></table>';
    const rows = parseInvoiceRows(document);
    rows[0].rowElem.style.display = display;
    filterInvoiceRows(rows, 'missing'); filterInvoiceRows(rows, 'missing'); filterInvoiceRows(rows, '');
    expect(rows[0].rowElem.style.display).toBe(display);
  });

  it('restores iframe A on document change and keeps B mounted when the old scope disposes', async () => {
    document.body.innerHTML = '<iframe></iframe><iframe></iframe>';
    const scopes = [new LifecycleScope(), new LifecycleScope()];
    const docs = Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe')).map((frame) => frame.contentDocument!);
    const contexts = docs.map((doc, i) => {
      Object.defineProperty(doc, 'location', { configurable: true, value: new URL('https://123456.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=' + String(i + 1)) });
      doc.body.className = 'uir-classic';
      doc.body.innerHTML = '<div id="apply_pane"><table id="apply_splits"><tr class="uir-machine-row"><td>INV</td><td>OTHER</td><td>1</td></tr></table></div>';
      return { url: 'https://123456.app.netsuite.com/next/home', uiAdapter: resolveNetSuiteUiAdapter(doc), scope: scopes[i] };
    });
    entry.onEnable?.(contexts[0]);
    const row = parseInvoiceRows(docs[0])[0].rowElem;
    row.style.setProperty('display', 'table-row', 'important');
    const search = docs[0].getElementById('nsp-cash-app-toolbar')!.shadowRoot!.querySelector<HTMLInputElement>('input')!;
    search.value = 'missing'; search.dispatchEvent(new docs[0].defaultView!.Event('input'));
    expect(row.style.display).toBe('none');
    entry.onPageLoad?.(contexts[1]);
    expect(row.style.display).toBe('table-row');
    expect(row.style.getPropertyPriority('display')).toBe('important');
    expect(docs[0].getElementById('nsp-cash-app-toolbar')).toBeNull();
    await scopes[0].dispose();
    expect(docs[1].getElementById('nsp-cash-app-toolbar')).not.toBeNull();
    await scopes[1].dispose();
    expect(docs[1].getElementById('nsp-cash-app-toolbar')).toBeNull();
  });

  it('renders toolbar and provides lifecycle support', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Accept Customer Payment</span>
      </div>
      <div id="apply_pane"></div>
    `;

    entry.onEnable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/custpymt.nl',
      settings: {},
    });

    expect(document.querySelector('[data-testid="cash-app-toolbar"]')).not.toBeNull();
    const toolbar = document.querySelector<HTMLElement>('[data-testid="cash-app-toolbar"]');
    expect(toolbar?.shadowRoot?.querySelector('[data-testid="cash-app-filter-input"]')).not.toBeNull();
    expect(toolbar?.shadowRoot?.querySelector('style')?.textContent).not.toContain('!important');

    entry.onDisable?.({
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/custpymt.nl',
      settings: {},
    });
    expect(document.querySelector('[data-testid="cash-app-toolbar"]')).toBeNull();
  });

  it('resets search filter on Escape and supports clean removal', () => {
    document.body.innerHTML = `
      <div id="apply_pane">
        <table class="uir-machine-table">
          <tr class="uir-machine-row"><td><input type="checkbox" id="apply_1"></td><td>INV-900</td><td>2026-08-01</td><td>$100.00</td><td>$100.00</td></tr>
        </table>
      </div>
    `;

    renderCashAppToolbar(document);
    const toolbar = document.querySelector<HTMLElement>('[data-testid="cash-app-toolbar"]');
    expect(toolbar).not.toBeNull();

    const input = toolbar?.shadowRoot?.querySelector<HTMLInputElement>('[data-testid="cash-app-filter-input"]');
    expect(input).not.toBeNull();
    if (input) {
      input.value = '900';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(input.value).toBe('');
    }

    removeCashAppToolbar(document);
    expect(document.querySelector('[data-testid="cash-app-toolbar"]')).toBeNull();
  });
});
