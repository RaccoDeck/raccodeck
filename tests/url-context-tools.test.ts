// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import urlContextToolsEntry, {
  buildMarkdownLink,
  buildRecordBrowserUrl,
  buildNetSuiteUrlToolsSnapshot,
  collectNetSuiteMenuPath,
  inferRecordsBrowserVersion,
  renderUrlContextToolsPanel,
} from '../src/modules/url-context-tools/module.entry';
import { urlContextToolsManifest } from '../src/modules/url-context-tools/module.manifest';

const RECORD_URL = 'https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&e=T&whence=&siaT=1778978174265&cf=123';

describe('url-context-tools', () => {
  it('collects visible breadcrumb menu paths from NetSuite-style breadcrumbs', () => {
    const page = document.implementation.createHTMLDocument('breadcrumb');
    page.body.innerHTML = `
      <div class="uir-breadcrumb">
        <a href="/app/center/card.nl">Lists</a>
        <span>Relationships</span>
        <span>Customers</span>
      </div>
    `;

    expect(collectNetSuiteMenuPath(page)).toEqual(['Lists', 'Relationships', 'Customers']);

    const snapshot = buildNetSuiteUrlToolsSnapshot(RECORD_URL, page);
    expect(snapshot.menuPath).toBe('Lists > Relationships > Customers');
    expect(snapshot.menuPathSegments).toEqual(['Lists', 'Relationships', 'Customers']);
  });

  it('splits compact breadcrumb text without inventing paths from single labels', () => {
    const page = document.implementation.createHTMLDocument('compact breadcrumb');
    page.body.innerHTML = `
      <nav aria-label="breadcrumb">Customization › Scripting › Script Deployments</nav>
      <div class="breadcrumb">Ignored single label</div>
    `;

    expect(collectNetSuiteMenuPath(page)).toEqual(['Customization', 'Scripting', 'Script Deployments']);

    page.body.innerHTML = '<div class="uir-breadcrumb">Customers</div>';
    expect(collectNetSuiteMenuPath(page)).toEqual([]);
  });

  it('builds clean NetSuite URLs without session-navigation noise', () => {
    document.head.innerHTML = '<link href="/assets/reskin_core/refreshed/1256686617.css?NS_VER=2026.1&minver=14">';
    const snapshot = buildNetSuiteUrlToolsSnapshot(RECORD_URL, document);

    expect(snapshot.context.isNetSuite).toBe(true);
    expect(snapshot.context.accountId).toBe('TD3050000');
    expect(snapshot.recordId).toBe('312');
    expect(snapshot.recordTypeHint).toBe('custjob');
    expect(snapshot.cleanUrl).toBe('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&e=T&cf=123');
    expect(snapshot.viewUrl).toBe('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&cf=123');
    expect(snapshot.editUrl).toBe('https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&e=T&cf=123');
    expect(snapshot.markdownLinks.clean).toBe(
      '[customer 312](https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&e=T&cf=123)',
    );
    expect(snapshot.markdownLinks.view).toBe(
      '[customer 312 view](https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&cf=123)',
    );
    expect(snapshot.markdownLinks.edit).toBe(
      '[customer 312 edit](https://td3050000.app.netsuite.com/app/common/entity/custjob.nl?id=312&e=T&cf=123)',
    );
    expect(snapshot.recordBrowserUrl).toBe(
      'https://system.netsuite.com/help/helpcenter/en_US/srbrowser/Browser2026_1/script/record/customer.html',
    );
    expect(snapshot.parameters.find((parameter) => parameter.key === 'whence')?.sessionLike).toBe(true);
    expect(snapshot.parameters.find((parameter) => parameter.key === 'cf')?.sessionLike).toBe(false);
  });

  it('builds Records Browser URLs from NetSuite version hints and common record aliases', () => {
    const versionedDocument = document.implementation.createHTMLDocument('versioned');
    versionedDocument.head.innerHTML = '<link href="/core.css?NS_VER=2025.2">';

    expect(inferRecordsBrowserVersion(versionedDocument)).toBe('Browser2025_2');
    expect(buildRecordBrowserUrl('salesord', versionedDocument).href).toBe(
      'https://system.netsuite.com/help/helpcenter/en_US/srbrowser/Browser2025_2/script/record/salesorder.html',
    );
  });

  it('does not invent record mode links when no record id is present', () => {
    const snapshot = buildNetSuiteUrlToolsSnapshot('https://td3050000.app.netsuite.com/app/center/card.nl?sc=-29&whence=', document);

    expect(snapshot.recordId).toBeUndefined();
    expect(snapshot.viewUrl).toBeUndefined();
    expect(snapshot.editUrl).toBeUndefined();
    expect(snapshot.markdownLinks.clean).toBe('[card](https://td3050000.app.netsuite.com/app/center/card.nl?sc=-29)');
    expect(snapshot.cleanUrl).toBe('https://td3050000.app.netsuite.com/app/center/card.nl?sc=-29');
  });

  it('derives bounded record context from a NetSuite Next record route without inventing an edit URL', () => {
    const snapshot = buildNetSuiteUrlToolsSnapshot(
      'https://td3050000.app.netsuite.com/next/sales-order/6606?whence=next-shell',
      document,
    );

    expect(snapshot.recordId).toBe('6606');
    expect(snapshot.recordTypeHint).toBe('salesorder');
    expect(snapshot.cleanUrl).toBe('https://td3050000.app.netsuite.com/next/sales-order/6606');
    expect(snapshot.viewUrl).toBe('https://td3050000.app.netsuite.com/next/sales-order/6606');
    expect(snapshot.editUrl).toBeUndefined();
    expect(snapshot.markdownLinks.clean).toBe(
      '[salesorder 6606](https://td3050000.app.netsuite.com/next/sales-order/6606)',
    );
    expect(snapshot.markdownLinks.view).toBe(
      '[salesorder 6606 view](https://td3050000.app.netsuite.com/next/sales-order/6606)',
    );
    expect(snapshot.markdownLinks.edit).toBeUndefined();
    expect(snapshot.recordBrowserUrl).toBe(
      'https://system.netsuite.com/help/helpcenter/en_US/srbrowser/Browser2026_1/script/record/salesorder.html',
    );
  });

  it('escapes Markdown link labels', () => {
    expect(buildMarkdownLink('Customer [VIP] \\ draft', 'https://example.test/customer')).toBe(
      '[Customer \\[VIP\\] \\\\ draft](https://example.test/customer)',
    );
  });

  it('builds custom record type setup URLs from custom record contexts', () => {
    const listSnapshot = buildNetSuiteUrlToolsSnapshot(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecordentrylist.nl?rectype=205&whence=',
      document,
    );
    const entrySnapshot = buildNetSuiteUrlToolsSnapshot(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecordentry.nl?rectype=205&id=2&whence=',
      document,
    );
    const setupSnapshot = buildNetSuiteUrlToolsSnapshot(
      'https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=205&e=T&whence=',
      document,
    );

    expect(listSnapshot.customRecordTypeId).toBe('205');
    expect(entrySnapshot.customRecordTypeId).toBe('205');
    expect(setupSnapshot.customRecordTypeId).toBe('205');
    expect(listSnapshot.customRecordTypeSetupUrl).toBe('https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(entrySnapshot.customRecordTypeSetupUrl).toBe('https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
    expect(setupSnapshot.customRecordTypeSetupUrl).toBe('https://td3050000.app.netsuite.com/app/common/custom/custrecord.nl?id=205');
  });

  it('renders the current URL panel', () => {
    window.history.replaceState({}, '', '/app/common/entity/custjob.nl?id=312&e=T&whence=&siaT=1778978174265&cf=123');
    document.body.innerHTML = '<div class="uir-breadcrumb"><a>Lists</a><span>Relationships</span><span>Customers</span></div>';
    const container = document.createElement('div');

    renderUrlContextToolsPanel(container);

    expect(container.textContent).toContain('Copy clean URL');
    expect(container.textContent).toContain('Copy menu path');
    expect(container.textContent).toContain('Menu path');
    expect(container.textContent).toContain('Lists > Relationships > Customers');
    expect(container.textContent).toContain('Copy clean Markdown link');
    expect(container.textContent).toContain('Copy view Markdown link');
    expect(container.textContent).toContain('Copy edit Markdown link');
    expect(container.textContent).toContain('Copy Records Browser URL');
    expect(container.textContent).toContain('Open Records Browser');
    expect(container.textContent).toContain('Record type hint');
    expect(container.textContent).toContain('custjob');
    expect(container.textContent).toContain('session/navigation');
  });

  it('renders custom record setup actions when rectype is available', () => {
    window.history.replaceState({}, '', '/app/common/custom/custrecordentry.nl?rectype=205&id=2&whence=');
    const container = document.createElement('div');

    renderUrlContextToolsPanel(container);

    expect(container.textContent).toContain('Copy custom record type setup URL');
    expect(container.textContent).toContain('Open custom record type setup');
    expect(container.textContent).toContain('Custom record type ID');
    expect(container.textContent).toContain('205');
  });

  it('reads Next navigation from the host adapter and renders inside the panel document', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <nav aria-label="breadcrumb"><span>Transactions</span><span>Sales</span><span>Sales Orders</span></nav>
        <iframe id="classicIframe"></iframe>
      </body>
    `;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    const panel = contentDocument.createElement('section');
    contentDocument.body.append(panel);
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606?whence=next-shell',
    };

    await urlContextToolsEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.firstElementChild?.ownerDocument).toBe(contentDocument);
    expect(panel.textContent).toContain('/next/sales-order/6606');
    expect(panel.textContent).toContain('salesorder');
    expect(panel.textContent).toContain('6606');
    expect(panel.textContent).toContain('Transactions > Sales > Sales Orders');
    expect(panel.textContent).toContain('TD3050000');
    expect(urlContextToolsManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(urlContextToolsManifest.requiredUiCapabilities).toEqual(['host-document']);
  });
});
