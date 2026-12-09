// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanNetSuiteRecordUrl,
  copyFormattedLink,
  entry,
  extractRecordPermalinkData,
  formatMarkdown,
  formatRecordLabel,
  formatRichText,
  type SmartPermalinkData,
} from '../src/modules/smart-record-permalink-copy/module.entry';
import { OVERLAY_LAYER } from '../src/core/ui-kit/overlay-layer-manager';
import { NETSUITE_MENU_SAFE_Z_INDEX_MAX, Z_INDEX } from '../src/core/ui-kit/z-index';

describe('smart-record-permalink-copy module', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    document.head.replaceChildren();
  });

  afterEach(() => {
    entry.onDisable?.({} as any);
    document.body.replaceChildren();
    document.head.replaceChildren();
  });

  describe('cleanNetSuiteRecordUrl', () => {
    it('strips superfluous and session query parameters while keeping essential record IDs', () => {
      const dirtyUrl = 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902&whence=&e=T&selectedtab=items&cf=105&cmid=123&scrollid=456&nlreqid=789';
      const clean = cleanNetSuiteRecordUrl(dirtyUrl);
      const parsed = new URL(clean);

      expect(parsed.searchParams.get('id')).toBe('45902');
      expect(parsed.searchParams.has('whence')).toBe(false);
      expect(parsed.searchParams.has('e')).toBe(false);
      expect(parsed.searchParams.has('selectedtab')).toBe(false);
      expect(parsed.searchParams.has('cf')).toBe(false);
      expect(parsed.searchParams.has('cmid')).toBe(false);
      expect(parsed.searchParams.has('scrollid')).toBe(false);
      expect(parsed.searchParams.has('nlreqid')).toBe(false);
    });

    it('handles relative or Next URLs with base resolution', () => {
      const nextUrl = '/next/sales-order/45902?whence=&e=T';
      const base = 'https://123456.app.netsuite.com';
      const clean = cleanNetSuiteRecordUrl(nextUrl, base);

      expect(clean).toBe('https://123456.app.netsuite.com/next/sales-order/45902');
    });

    it('returns original string if URL parsing fails completely', () => {
      expect(cleanNetSuiteRecordUrl('not-a-valid-url')).toBe('not-a-valid-url');
    });
  });

  describe('extractRecordPermalinkData', () => {
    it('extracts metadata from classic NetSuite record DOM', () => {
      document.body.innerHTML = `
        <div class="uir-page-title">
          <span class="title">Sales Order</span>
          <span class="name">#SO1042</span>
        </div>
        <input type="hidden" name="id" id="id" value="45902" />
        <span id="tranid_val">SO1042</span>
        <span id="entity_display">Acme Corporation</span>
      `;

      const data = extractRecordPermalinkData(
        document,
        'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902&whence=',
      );

      expect(data.internalId).toBe('45902');
      expect(data.recordType).toBe('Sales Order');
      expect(data.documentNumber).toBe('SO1042');
      expect(data.entityName).toBe('Acme Corporation');
      expect(data.cleanUrl).toBe('https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902');
    });

    it('extracts metadata from Next shell NetSuite record DOM', () => {
      const hostDoc = document;
      hostDoc.body.innerHTML = `
        <div data-automation-id="header-title-wrapper">
          <div class="ns-ui-toolkit-header__description">
            <span class="ns-ui-toolkit-text">Invoice</span>
          </div>
          <span data-automation-id="ns-ui-header-title-text">INV-8821</span>
        </div>
        <div data-automation-id="contextual-info-with-label">
          <label>Customer</label>
          <span data-automation-id="customer-value">Cyberdyne Systems</span>
        </div>
      `;

      const data = extractRecordPermalinkData(
        document,
        'https://123456.app.netsuite.com/next/invoice/9871?whence=',
        hostDoc,
      );

      expect(data.internalId).toBe('9871');
      expect(data.recordType).toBe('Invoice');
      expect(data.documentNumber).toBe('INV-8821');
      expect(data.entityName).toBe('Cyberdyne Systems');
      expect(data.cleanUrl).toBe('https://123456.app.netsuite.com/next/invoice/9871');
    });

    it('falls back to page title parsing when explicit fields are missing', () => {
      document.body.innerHTML = `
        <h1>Purchase Order #PO-9002 - Wayne Enterprises</h1>
        <input type="hidden" name="id" value="3312" />
      `;

      const data = extractRecordPermalinkData(
        document,
        'https://123456.app.netsuite.com/app/accounting/transactions/purchord.nl?id=3312',
      );

      expect(data.internalId).toBe('3312');
      expect(data.recordType).toBe('Purchase Order');
      expect(data.documentNumber).toBe('PO-9002');
    });
  });

  describe('Formatting helpers', () => {
    const sampleData: SmartPermalinkData = {
      recordType: 'Sales Order',
      documentNumber: 'SO1042',
      internalId: '45902',
      entityName: 'Acme Corp & Co',
      cleanUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902',
      rawUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902&whence=',
    };

    it('formats record label properly', () => {
      expect(formatRecordLabel(sampleData)).toBe('Sales Order #SO1042 - Acme Corp & Co');

      // Without entity
      expect(formatRecordLabel({ ...sampleData, entityName: undefined })).toBe('Sales Order #SO1042');

      // Without doc number but with ID
      expect(formatRecordLabel({ ...sampleData, documentNumber: undefined })).toBe('Sales Order #45902 - Acme Corp & Co');
    });

    it('formats Markdown smart link', () => {
      const md = formatMarkdown(sampleData);
      expect(md).toBe('[Sales Order #SO1042 - Acme Corp & Co](https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902)');
    });

    it('formats Rich Text HTML with proper escaping', () => {
      const html = formatRichText(sampleData);
      expect(html).toBe('<a href="https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902">Sales Order #SO1042 - Acme Corp &amp; Co</a>');
    });
  });

  describe('copyFormattedLink', () => {
    it('uses navigator.clipboard.write with ClipboardItem for HTML when available', async () => {
      const writeMock = vi.fn().mockResolvedValue(undefined);
      const writeTextMock = vi.fn().mockResolvedValue(undefined);

      class MockClipboardItem {
        types: string[];
        constructor(public items: Record<string, Blob>) {
          this.types = Object.keys(items);
        }
      }

      Object.defineProperty(window, 'ClipboardItem', {
        value: MockClipboardItem,
        configurable: true,
        writable: true,
      });

      Object.defineProperty(navigator, 'clipboard', {
        value: { write: writeMock, writeText: writeTextMock },
        configurable: true,
        writable: true,
      });

      const data: SmartPermalinkData = {
        recordType: 'Invoice',
        documentNumber: 'INV-100',
        cleanUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
        rawUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
      };

      const success = await copyFormattedLink('html', data, document);
      expect(success).toBe(true);
      expect(writeMock).toHaveBeenCalledTimes(1);
    });

    it('uses navigator.clipboard.writeText for Markdown and URL', async () => {
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: writeTextMock },
        configurable: true,
        writable: true,
      });

      const data: SmartPermalinkData = {
        recordType: 'Invoice',
        documentNumber: 'INV-100',
        cleanUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
        rawUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
      };

      await copyFormattedLink('markdown', data, document);
      expect(writeTextMock).toHaveBeenCalledWith('[Invoice #INV-100](https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100)');

      await copyFormattedLink('url', data, document);
      expect(writeTextMock).toHaveBeenCalledWith('https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100');
    });

    it('falls back to document.execCommand when clipboard API fails or is unavailable', async () => {
      Object.defineProperty(navigator, 'clipboard', {
        value: undefined,
        configurable: true,
        writable: true,
      });

      const execCommandMock = vi.fn().mockReturnValue(true);
      document.execCommand = execCommandMock;

      const data: SmartPermalinkData = {
        recordType: 'Invoice',
        documentNumber: 'INV-100',
        cleanUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
        rawUrl: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=100',
      };

      const success = await copyFormattedLink('markdown', data, document);
      expect(success).toBe(true);
      expect(execCommandMock).toHaveBeenCalledWith('copy');
    });
  });

  describe('Placement Lease & Shadow Surface Lifecycle', () => {
    it('injects compact button via record.actions.primary anchor and removes cleanly on disable', async () => {
      // Simulate classic NetSuite primary action anchor
      document.body.innerHTML = `
        <div class="uir-page-title">
          <span class="title">Sales Order</span>
          <span class="name">#SO1042</span>
        </div>
        <div class="uir-button-wrapper">
          <button type="button" class="uir-button" id="submitter">Save</button>
        </div>
      `;

      await entry.onPageLoad?.({
        url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=45902',
      });

      const trigger = document.querySelector<HTMLButtonElement>('[data-testid="smart-permalink-trigger"]');
      expect(trigger).not.toBeNull();
      expect(trigger?.textContent).toContain('Copy Link');

      // Verify Redwood vector SVG icon
      const svgIcon = trigger?.querySelector('svg[data-nsp-icon="link"]');
      expect(svgIcon).not.toBeNull();

      // Click trigger to open menu under ShadowRoot
      trigger?.click();

      const shadowHost = document.querySelector<HTMLElement>('[data-nsp-shadow-surface="smart-record-permalink-copy"]');
      expect(shadowHost).not.toBeNull();
      expect(shadowHost?.shadowRoot).not.toBeNull();

      // Verify layer and z-index safety
      expect(OVERLAY_LAYER.menu).toBe('panel');
      expect(Z_INDEX.panel).toBeLessThanOrEqual(NETSUITE_MENU_SAFE_Z_INDEX_MAX);

      const shadowRoot = shadowHost?.shadowRoot!;
      const menu = shadowRoot.querySelector('[data-testid="smart-permalink-menu"]');
      expect(menu).not.toBeNull();

      const mdBtn = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="copy-permalink-markdown"]');
      const htmlBtn = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="copy-permalink-html"]');
      const urlBtn = shadowRoot.querySelector<HTMLButtonElement>('[data-testid="copy-permalink-url"]');

      expect(mdBtn).not.toBeNull();
      expect(htmlBtn).not.toBeNull();
      expect(urlBtn).not.toBeNull();

      // Disable module - must achieve 100% clean teardown
      entry.onDisable?.({} as any);

      expect(document.querySelector('[data-testid="smart-permalink-trigger"]')).toBeNull();
      expect(document.querySelector('[data-nsp-shadow-surface="smart-record-permalink-copy"]')).toBeNull();
      expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    });
  });
});
