// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  copyToClipboard,
  entry,
  extractPageMetadata,
  formatSmartLink,
  type SmartLinkData,
} from '../src/modules/copy-smart-link/module.entry';

describe('copy-smart-link module', () => {
  it('extracts metadata from a sales order DOM page', () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Sales Order</span>
        <span class="name">#SO10942</span>
      </div>
      <input type="hidden" name="id" value="45902">
      <div id="entity_display">Acme Corporation</div>
      <div id="total_val">$14,250.00</div>
      <div id="status_val">Pending Fulfillment</div>
    `;

    const metadata = extractPageMetadata(document, 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902');
    expect(metadata.internalId).toBe('45902');
    expect(metadata.recordType).toBe('Sales Order');
    expect(metadata.documentNumber).toBe('#SO10942');
    expect(metadata.entityName).toBe('Acme Corporation');
    expect(metadata.totalAmount).toBe('$14,250.00');
    expect(metadata.status).toBe('Pending Fulfillment');
  });

  it('formats markdown smart link', () => {
    const data: SmartLinkData = {
      documentNumber: 'SO10942',
      entityName: 'Acme Corporation',
      internalId: '45902',
      pageTitle: 'Sales Order #SO10942',
      recordType: 'Sales Order',
      status: 'Pending Fulfillment',
      totalAmount: '$14,250.00',
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902',
    };

    const markdown = formatSmartLink(data, 'markdown');
    expect(markdown).toBe('[Sales Order #SO10942 - Acme Corporation ($14,250.00) [Pending Fulfillment]](https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902)');

    const jira = formatSmartLink(data, 'jira');
    expect(jira).toBe('[Sales Order #SO10942 - Acme Corporation ($14,250.00) [Pending Fulfillment]|https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902]');

    const html = formatSmartLink(data, 'html');
    expect(html).toBe('<a href="https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902">Sales Order #SO10942 - Acme Corporation ($14,250.00) [Pending Fulfillment]</a>');

    const slack = formatSmartLink(data, 'slack');
    expect(slack).toBe('<https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902|Sales Order #SO10942 - Acme Corporation ($14,250.00) [Pending Fulfillment]>');
  });

  it('renders panel and triggers copy', async () => {
    document.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Customer</span>
        <span class="name">Globex Corp</span>
      </div>
      <input type="hidden" name="id" value="9921">
    `;

    const container = document.createElement('div');
    document.body.appendChild(container);

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="copy-smart-link-panel"]');
    expect(panel).not.toBeNull();

    const mdCopyBtn = container.querySelector<HTMLButtonElement>('[data-testid="copy-smart-link-markdown"]');
    expect(mdCopyBtn).not.toBeNull();

    mdCopyBtn?.click();
    await new Promise((r) => setTimeout(r, 10));

    expect(writeTextMock).toHaveBeenCalled();
  });
});
