// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import betterPageTitlesEntry from '../src/modules/better-page-titles/module.entry';
import { betterPageTitlesManifest } from '../src/modules/better-page-titles/module.manifest';
import { entry as copySmartLinkEntry } from '../src/modules/copy-smart-link/module.entry';
import { copySmartLinkManifest } from '../src/modules/copy-smart-link/module.manifest';

const NEXT_URL = 'https://td3050000.app.netsuite.com/next/sales-order/6606';
const INITIAL_TEST_URL = window.location.href;

function setDocumentUrl(target: Window, url: string): void {
  (target as Window & { happyDOM?: { setURL(nextUrl: string): void } }).happyDOM?.setURL(url);
}

function createNextDocuments() {
  document.documentElement.innerHTML = '<head><title>Sales Order - NetSuite</title></head><body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  return {
    contentDocument,
    context: { uiAdapter: resolveNetSuiteUiAdapter(document), url: NEXT_URL },
  };
}

describe('page identity UI adapters', () => {
  afterEach(async () => {
    await betterPageTitlesEntry.onDisable?.({ url: NEXT_URL });
    document.documentElement.innerHTML = '<head></head><body></body>';
    setDocumentUrl(window, INITIAL_TEST_URL);
    vi.restoreAllMocks();
  });

  it('refreshes its route and content root when a Next iframe is replaced', () => {
    setDocumentUrl(window, NEXT_URL);
    const { contentDocument, context } = createNextDocuments();
    setDocumentUrl(
      contentDocument.defaultView!,
      'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&classicIframe=T',
    );
    contentDocument.body.innerHTML = `
      <div id="memo_fs_lbl_uir_label">Memo</div>
      <span id="memo_val">Original sales order memo</span>
    `;
    const adapter = context.uiAdapter;

    expect(adapter.pageContext?.route).toMatchObject({ pageType: 'record', recordId: '6606' });
    expect(adapter.collectFields()).toEqual([
      expect.objectContaining({ id: 'memo', value: 'Original sales order memo' }),
    ]);

    setDocumentUrl(window, 'https://td3050000.app.netsuite.com/next/customer/1234');
    const originalFrame = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const replacementFrame = document.createElement('iframe');
    replacementFrame.id = 'classicIframe';
    replacementFrame.setAttribute(
      'src',
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1234&classicIframe=T',
    );
    originalFrame.replaceWith(replacementFrame);
    const replacementDocument = replacementFrame.contentDocument!;
    setDocumentUrl(
      replacementDocument.defaultView!,
      'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1234&classicIframe=T',
    );
    replacementDocument.documentElement.innerHTML = `
      <head></head>
      <body class="uir-classic">
        <div id="companyname_fs_lbl_uir_label">Company Name</div>
        <span id="companyname_val">Replacement customer</span>
      </body>
    `;

    expect(adapter.pageContext?.route).toMatchObject({ pageType: 'record', recordId: '1234' });
    expect(adapter.pageContext?.transport).toMatchObject({
      hostUrl: 'https://td3050000.app.netsuite.com/next/customer/1234',
      contentUrl: 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=1234&classicIframe=T',
    });
    expect(adapter.contentDocument).toBe(replacementDocument);
    expect(adapter.queryContent('#companyname_val')?.textContent).toBe('Replacement customer');
    expect(adapter.collectFields()).toEqual([
      expect.objectContaining({ id: 'companyname', value: 'Replacement customer' }),
    ]);
    expect(adapter.collectFields().some((field) => field.id === 'memo')).toBe(false);
  });

  it('derives a native Next route ID from content while updating only the host title', async () => {
    const { contentDocument, context } = createNextDocuments();
    contentDocument.title = '';

    await betterPageTitlesEntry.onEnable?.(context);

    expect(document.title).toBe('6606 (Sales Order)');
    expect(contentDocument.title).toBe('');
    expect(betterPageTitlesManifest.uiSupport?.next).toBe('supported');
    expect(betterPageTitlesManifest.requiredUiCapabilities).toEqual(['host-document', 'content-document']);

    await betterPageTitlesEntry.onDisable?.(context);
    expect(document.title).toBe('Sales Order - NetSuite');
  });

  it('tracks a Next route change and restores the latest native host title', async () => {
    const { contentDocument, context } = createNextDocuments();
    contentDocument.title = '';

    await betterPageTitlesEntry.onEnable?.(context);
    expect(document.title).toBe('6606 (Sales Order)');

    document.title = 'Customer - NetSuite';
    const customerContext = {
      ...context,
      url: 'https://td3050000.app.netsuite.com/next/customer/1234',
    };
    await betterPageTitlesEntry.onPageLoad?.(customerContext);

    expect(document.title).toBe('1234 (Customer)');

    await betterPageTitlesEntry.onDisable?.(customerContext);
    expect(document.title).toBe('Customer - NetSuite');
  });

  it('keeps title retries bounded across rapid page lifecycle updates and clears them on disable', async () => {
    vi.useFakeTimers();
    try {
      const { context } = createNextDocuments();

      await betterPageTitlesEntry.onEnable?.(context);
      expect(vi.getTimerCount()).toBe(3);

      await betterPageTitlesEntry.onPageLoad?.({
        ...context,
        url: 'https://td3050000.app.netsuite.com/next/customer/1234',
      });
      expect(vi.getTimerCount()).toBe(3);

      await betterPageTitlesEntry.onDisable?.(context);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('honors the includeRecordId setting on a Next route', async () => {
    const { contentDocument, context } = createNextDocuments();
    contentDocument.title = '';

    await betterPageTitlesEntry.onEnable?.({
      ...context,
      settings: { includeRecordId: false },
    });

    expect(document.title).toBe('Sales Order');
  });

  it('keeps the visible transaction number when only the internal numeric ID is disabled', async () => {
    const { contentDocument, context } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <span class="uir-record-id">SO0000333</span>
      <span class="uir-record-type">Sales Order</span>
    `;

    await betterPageTitlesEntry.onEnable?.({
      ...context,
      settings: { includeRecordId: false },
    });

    expect(document.title).toBe('SO0000333 (Sales Order)');
    expect(document.title).not.toContain('6606');
  });

  it('renders Smart Link in its panel owner document from embedded content metadata', () => {
    const { contentDocument, context } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div class="uir-page-title">
        <span class="title">Sales Order</span>
        <span class="name">#SO6606</span>
      </div>
      <div id="entity_display">Acme &lt;Next&gt;</div>
    `;
    const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) };
    Object.defineProperty(document.defaultView!.navigator, 'clipboard', { configurable: true, value: clipboard });
    const container = document.createElement('div');
    document.body.append(container);

    copySmartLinkEntry.renderPanel?.(container, context, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    const panel = container.querySelector<HTMLElement>('[data-testid="copy-smart-link-panel"]');
    expect(panel?.ownerDocument).toBe(document);
    expect(contentDocument.querySelector('[data-testid="copy-smart-link-panel"]')).toBeNull();
    expect(panel?.textContent).toContain('Sales Order #SO6606');
    expect(panel?.textContent).toContain('Acme <Next>');
    expect(panel?.textContent).toContain(NEXT_URL);
    expect(copySmartLinkManifest.requiredUiCapabilities).toEqual([
      'host-document',
      'content-document',
      'record-fields-read',
    ]);
  });

  it('merges a real Next header with embedded Classic fields without reading another RaccoDeck feature', () => {
    const { contentDocument, context } = createNextDocuments();
    document.body.insertAdjacentHTML('afterbegin', `
      <h1 data-automation-id="header-title-wrapper">
        <span data-automation-id="ns-ui-header-title-text">SO0000333</span>
        <span class="ns-ui-toolkit-header__description"><span class="ns-ui-toolkit-text">Sales Order</span></span>
        <span class="ns-ui-toolkit-header__status"><span class="ns-ui-toolkit-badge__text">Pending Approval</span></span>
      </h1>
      <div data-automation-id="contextual-info-with-label"><label>Customer</label><a>34 Technic</a></div>
    `);
    contentDocument.body.innerHTML = `
      <span class="uir-record-id">SO0000333</span>
      <span class="uir-record-type">Sales Order</span>
      <span class="uir-record-name">34 Technic<div id="nsp-record-visual-tagger-container">⏳Pending</div></span>
      <div class="uir-field-wrapper" data-field-name="tranid">
        <span id="tranid_fs_lbl_uir_label" class="uir-label">Order #</span><span class="uir-field">SO0000333</span>
      </div>
      <div class="uir-field-wrapper" data-field-name="entity">
        <span id="entity_fs_lbl_uir_label" class="uir-label">Customer</span><span class="uir-field">34 Technic</span>
      </div>
      <div class="uir-field-wrapper" data-field-name="total">
        <span id="total_fs_lbl_uir_label" class="uir-label">Total</span><span class="uir-field">66.00</span>
      </div>
      <span class="uir-record-status">Pending Approval</span>
    `;
    const container = document.createElement('div');
    document.body.append(container);

    copySmartLinkEntry.renderPanel?.(container, context, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    const text = container.textContent ?? '';
    expect(text).toContain('Sales Order #SO0000333 - 34 Technic (66.00) [Pending Approval]');
    expect(text).not.toContain('⏳Pending');
    expect(text).not.toContain('Customer 34 Technic');
  });
});
