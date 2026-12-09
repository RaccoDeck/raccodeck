// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { externalOrderLookupManifest } from '../src/modules/external-order-lookup/module.manifest';
import externalOrderLookupEntry from '../src/modules/external-order-lookup/module.entry';
import {
  buildShopifyAdminUrl,
  cleanupExternalOrderLookup,
  closeExternalOrderModal,
  detectExternalOrderReferences,
  inferPlatform,
  isOrderTransactionPage,
  mountExternalOrderBadge,
  renderExternalOrderLookupPanel,
  renderExternalOrderModal,
  serializeExternalOrderMarkdown,
} from '../src/modules/external-order-lookup/module.entry';

describe('external-order-lookup', () => {
  beforeEach(() => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=77');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupExternalOrderLookup(document);
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(externalOrderLookupManifest).toMatchObject({
      categoryKey: 'categoryNavigation',
      defaultEnabled: false,
      id: 'external-order-lookup',
      pack: 'record-fields',
      riskLevel: 'read',
      runtime: 'content',
      surface: 'inline',
      type: 'manual',
      version: '0.1.0',
    });
    expect(externalOrderLookupManifest.settings?.length).toBe(2);
    expect(externalOrderLookupManifest.uiSupport).toEqual({ classic: 'needs-uat', redwood: 'needs-uat', next: 'needs-uat' });
    expect(externalOrderLookupManifest.netSuiteApis).toEqual(['dom', 'url']);
    expect(externalOrderLookupManifest.requiredUiCapabilities).toEqual([
      'content-document', 'overlay-host', 'record-fields-read',
    ]);
    expect(externalOrderLookupManifest.experimental).toBe(false);
    expect(externalOrderLookupManifest.keywords).toContain('celigo');
  });

  it('detects NetSuite sales order and transaction pages', () => {
    expect(isOrderTransactionPage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=123')).toBe(true);
    expect(isOrderTransactionPage('https://td3050000.app.netsuite.com/app/accounting/transactions/cashsale.nl?id=456')).toBe(true);
    expect(isOrderTransactionPage('https://td3050000.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=789')).toBe(true);
    expect(isOrderTransactionPage('https://td3050000.app.netsuite.com/app/common/item/item.nl?id=999')).toBe(false);
  });

  it('infers e-commerce and marketplace platforms from field IDs and formats', () => {
    expect(inferPlatform('custbody_shopify_order_id', '10042')).toBe('Shopify');
    expect(inferPlatform('otherrefnum', 'gid://shopify/Order/5544332211')).toBe('Shopify');
    expect(inferPlatform('otherrefnum', '114-1234567-1234567')).toBe('Amazon');
    expect(inferPlatform('custbody_celigo_status', 'Failed')).toBe('Celigo / Integrator.io');
    expect(inferPlatform('custbody_walmart_order', 'WMT-1122')).toBe('Walmart');
    expect(inferPlatform('custbody_woocommerce_id', 'WC-9901')).toBe('WooCommerce');
    expect(inferPlatform('otherrefnum', 'PO-987654')).toBe('Generic PO');
  });

  it('builds direct Shopify admin URLs when store domain is configured', () => {
    expect(buildShopifyAdminUrl('10042', 'my-brand.myshopify.com')).toBe('https://my-brand.myshopify.com/admin/orders/10042');
    expect(buildShopifyAdminUrl('#10042', 'https://my-brand.myshopify.com/')).toBe('https://my-brand.myshopify.com/admin/orders/10042');
    expect(buildShopifyAdminUrl('10042', '')).toBeUndefined();
  });

  it('detects external order references from DOM fields and serializes to markdown', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="otherrefnum_fs_lbl">PO / Check #</span>
        <span class="uir-field">
          <input type="hidden" id="otherrefnum" name="otherrefnum" value="#10042" />
          <span class="inputreadonly">#10042</span>
        </span>
      </div>
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="custbody_amazon_order_id_fs_lbl">Amazon Order ID</span>
        <span class="uir-field">
          <input type="hidden" id="custbody_amazon_order_id" name="custbody_amazon_order_id" value="112-9988776-5544332" />
          <span class="inputreadonly">112-9988776-5544332</span>
        </span>
      </div>
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="custbody_celigo_status_fs_lbl">Celigo Status</span>
        <span class="uir-field">
          <input type="hidden" id="custbody_celigo_status" name="custbody_celigo_status" value="Failed" />
          <span class="inputreadonly">Failed</span>
        </span>
      </div>
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="custbody_celigo_error_fs_lbl">Celigo Error</span>
        <span class="uir-field">
          <input type="hidden" id="custbody_celigo_error" name="custbody_celigo_error" value="Item SKU not found on Shopify" />
          <span class="inputreadonly">Item SKU not found on Shopify</span>
        </span>
      </div>
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="custbody_celigo_job_id_fs_lbl">Celigo Flow ID</span>
        <span class="uir-field">
          <input type="hidden" id="custbody_celigo_job_id" name="custbody_celigo_job_id" value="JOB-60012" />
          <span class="inputreadonly">JOB-60012</span>
        </span>
      </div>
    `;

    const report = detectExternalOrderReferences(document, 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=50', {
      shopifyStoreDomain: 'my-store.myshopify.com',
    });

    expect(report.references.length).toBeGreaterThanOrEqual(2);
    expect(report.celigoSync).toBeTruthy();
    expect(report.celigoSync?.status).toBe('Failed');
    expect(report.celigoSync?.isError).toBe(true);
    expect(report.celigoSync?.errorMessage).toContain('SKU not found');
    expect(report.celigoSync?.jobId).toBe('JOB-60012');

    const markdown = serializeExternalOrderMarkdown(report);
    expect(markdown).toContain('# External E-Commerce & Marketplace Order Lookup');
    expect(markdown).toContain('Celigo / iPaaS Sync Status: Failed');
    expect(markdown).toContain('JOB-60012');
  });

  it('mounts external order badge and renders detail modal with segregated theme CSS and Redwood SVG', () => {
    document.body.innerHTML = `
      <div id="div__title" class="uir-page-title">Sales Order #SO500</div>
      <div class="uir-field-wrapper">
        <span class="smallgraytextnolink uir-label" id="custbody_shopify_order_id_fs_lbl">Shopify Order ID</span>
        <span class="uir-field">
          <input type="hidden" id="custbody_shopify_order_id" name="custbody_shopify_order_id" value="99001" />
          <span class="inputreadonly">99001</span>
        </span>
      </div>
    `;

    mountExternalOrderBadge(document, { shopifyStoreDomain: 'store.myshopify.com' });
    const badge = document.getElementById('nsp-external-order-badge');
    expect(badge).toBeTruthy();
    expect(badge?.querySelector('svg[data-nsp-icon="package"]')).toBeTruthy();
    expect(badge?.textContent).toContain('Shopify: 99001');

    badge?.click();
    const modal = document.getElementById('nsp-external-order-modal');
    expect(modal).toBeTruthy();
    expect(modal?.textContent).toContain('External Order References');
    expect(modal?.querySelector('svg[data-nsp-icon="close"]')).toBeTruthy();

    const style = document.getElementById('nsp-external-order-style');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('1. Base / Common Styles');
    expect(css).toContain('2. Classic NetSuite Theme');
    expect(css).toContain('3. Redwood NetSuite Theme');
    expect(css).toContain('4. NetSuite Next / SuiteExperience');

    closeExternalOrderModal(document);
    expect(document.getElementById('nsp-external-order-modal')).toBeNull();
  });

  it('renders the Workbench panel with local Celigo field observations', () => {
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label" id="custbody_shopify_order_id_fs_lbl">Shopify ID</span>
        <span class="uir-field"><input id="custbody_shopify_order_id" name="custbody_shopify_order_id" value="88200" /></span>
      </div>
      <div class="uir-field-wrapper">
        <span class="uir-label" id="custbody_celigo_error_fs_lbl">Celigo Error</span>
        <span class="uir-field"><input id="custbody_celigo_error" name="custbody_celigo_error" value="Failed to sync taxes" /></span>
      </div>
    `;

    const container = document.createElement('div');
    document.body.appendChild(container);

    const setStatus = vi.fn();
    renderExternalOrderLookupPanel(
      container,
      {
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=77',
      },
      {
        close: vi.fn(),
        openFeature: vi.fn().mockResolvedValue(undefined),
        setBusy: vi.fn(),
        setStatus,
      },
    );

    expect(setStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        tone: 'warning',
      }),
    );
    expect(container.querySelector('.nsp-celigo-sync-card')).toBeTruthy();
    expect(container.querySelector('.nsp-copy-celigo-err-btn')).toBeTruthy();
    expect(container.querySelector('.nsp-copy-md-summary-btn')).toBeTruthy();
  });

  it('exposes onAction and renderPanel on module entry', () => {
    expect(typeof externalOrderLookupEntry.onAction).toBe('function');
    expect(typeof externalOrderLookupEntry.renderPanel).toBe('function');
  });

  it('renders hostile field values as text and rejects unsafe administration links', () => {
    const hostile = '<img src=x onerror="window.__executed=true">';
    const modal = renderExternalOrderModal(document, {
      generatedAt: '', url: window.location.href,
      primaryReference: { fieldId: hostile, fieldLabel: hostile, orderId: hostile, platform: 'Shopify' },
      references: [{ fieldId: hostile, fieldLabel: hostile, orderId: hostile, platform: 'Shopify', adminUrl: 'javascript:alert(1)' }],
    });
    expect(modal.querySelector('img,script,[onerror]')).toBeNull();
    expect(modal.textContent).toContain(hostile);
    expect(modal.querySelector('a')).toBeNull();
    expect([...modal.querySelectorAll('th')].every((th) => th.scope === 'col')).toBe(true);
    for (const domain of ['evil.example', 'store.myshopify.com@evil.example', 'store.myshopify.com/path', 'http://store.myshopify.com', 'store.myshopify.com?redirect=evil']) {
      expect(buildShopifyAdminUrl('12', domain)).toBeUndefined();
    }
    expect(buildShopifyAdminUrl('abc123', 'store.myshopify.com')).toBeUndefined();
  });

  it('keeps status metadata distinct from external orders and does not infer a portal job route', () => {
    document.body.innerHTML = '<div class="uir-field-wrapper"><span class="uir-label" id="custbody_celigo_job_id_fs_lbl">Job</span><span class="uir-field"><input id="custbody_celigo_job_id" name="custbody_celigo_job_id" value="FLOW-42"></span></div>';
    const report = detectExternalOrderReferences();
    expect(report.references).toEqual([]);
    expect(report.celigoSync?.jobId).toBe('FLOW-42');
    expect(report.celigoSync?.integratorUrl).toBe('https://integrator.io');
    expect(serializeExternalOrderMarkdown(report)).toContain('Unknown');
    expect(serializeExternalOrderMarkdown(report)).not.toContain('Active');
  });

  it('waits for clipboard success and reports rejection without a success timer', async () => {
    let rejectCopy!: (reason: Error) => void;
    const writeText = vi.fn(() => new Promise<void>((_resolve, reject) => rejectCopy = reject));
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const modal = renderExternalOrderModal(document, {
      generatedAt: '', url: window.location.href,
      references: [{ fieldId: 'otherrefnum', fieldLabel: 'Order', orderId: '12', platform: 'Generic PO' }],
    });
    const button = modal.querySelector<HTMLButtonElement>('.nsp-copy-ref-btn')!;
    button.click();
    expect(button.disabled).toBe(true);
    expect(button.textContent).not.toContain('Copied');
    rejectCopy(new Error('denied'));
    await vi.waitFor(() => expect(button.textContent).toContain('Copy failed'));
    expect(button.disabled).toBe(false);
    closeExternalOrderModal();
    button.click();
    expect(writeText).toHaveBeenCalledTimes(1);
  });
});
