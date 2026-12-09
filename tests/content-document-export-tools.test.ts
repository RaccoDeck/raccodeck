// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import datasetWorkbookReportExporterEntry from '../src/modules/dataset-workbook-report-exporter/module.entry';
import { datasetWorkbookReportExporterManifest } from '../src/modules/dataset-workbook-report-exporter/module.manifest';
import excelExportStylerEntry from '../src/modules/excel-export-styler/module.entry';
import { excelExportStylerManifest } from '../src/modules/excel-export-styler/module.manifest';
import quickCashApplicationHelperEntry from '../src/modules/quick-cash-application-helper/module.entry';
import { quickCashApplicationHelperManifest } from '../src/modules/quick-cash-application-helper/module.manifest';

const REPORT_URL = 'https://td3050000.app.netsuite.com/app/common/reporting/workbook.nl?id=42';
const PAYMENT_URL = 'https://td3050000.app.netsuite.com/app/accounting/transactions/custpymt.nl?id=12';

function createNextDocuments(): {
  adapter: ReturnType<typeof resolveNetSuiteUiAdapter>;
  contentDocument: Document;
} {
  document.documentElement.innerHTML = `
    <head></head>
    <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>`;
  const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
  return { adapter: resolveNetSuiteUiAdapter(document), contentDocument };
}

afterEach(() => {
  document.documentElement.innerHTML = '';
});

describe('content-document export and payment tools', () => {
  it('renders the SuiteAnalytics panel from embedded content without injecting panel UI there', () => {
    expect(datasetWorkbookReportExporterManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(datasetWorkbookReportExporterManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <a href="/app/common/reporting/workbook.nl?id=42">Revenue Workbook</a>
      <table><thead><tr><th>Dataset</th><th>Column</th></tr></thead>
      <tbody><tr><td>Sales</td><td>Amount</td></tr></tbody></table>`;
    const container = document.createElement('section');
    document.body.append(container);

    datasetWorkbookReportExporterEntry.renderPanel?.(container, {
      uiAdapter: adapter,
      url: REPORT_URL,
    }, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(container.querySelector('textarea')?.value).toContain('Revenue Workbook');
    expect(container.querySelector('textarea')?.ownerDocument).toBe(document);
    expect(contentDocument.querySelector('textarea')).toBeNull();
  });

  it('targets export only in embedded content', () => {
    expect(excelExportStylerManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(excelExportStylerManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = `
      <div class="uir-list-control-bar"><a href="/app/common/search/searchresults.nl?excel=T">Excel</a></div>
      <table class="uir-list-table"><thead><tr><th>Document #</th></tr></thead><tbody><tr><td>SO-100</td></tr></tbody></table>`;
    const context = { uiAdapter: adapter, url: REPORT_URL };

    excelExportStylerEntry.onAction?.(context);

    expect(document.getElementById('nsp-excel-export-toast')).toBeNull();
    expect(contentDocument.getElementById('nsp-excel-export-toast')).not.toBeNull();
    excelExportStylerEntry.onDisable?.(context);
    expect(contentDocument.getElementById('nsp-excel-export-toast')).toBeNull();
  });

  it('injects and removes the cash application toolbar only in embedded content', () => {
    expect(quickCashApplicationHelperManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'needs-uat',
    });
    expect(quickCashApplicationHelperManifest.requiredUiCapabilities)
      .toEqual(['content-document', 'route-lifecycle']);
    const { adapter, contentDocument } = createNextDocuments();
    contentDocument.body.innerHTML = '<div class="uir-page-title">Payment</div><div id="apply_pane"></div>';
    const context = { uiAdapter: adapter, url: PAYMENT_URL };

    quickCashApplicationHelperEntry.onEnable?.(context);

    expect(document.querySelector('[data-testid="cash-app-toolbar"]')).toBeNull();
    expect(contentDocument.querySelector('[data-testid="cash-app-toolbar"]')).not.toBeNull();
    quickCashApplicationHelperEntry.onDisable?.(context);
    expect(contentDocument.querySelector('[data-testid="cash-app-toolbar"]')).toBeNull();
  });
});
