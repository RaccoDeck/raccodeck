// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import scriptAnalyzerEntry from '../src/modules/script-analyzer-lite/module.entry';
import { scriptAnalyzerLiteManifest } from '../src/modules/script-analyzer-lite/module.manifest';
import recordXmlViewerEntry, {
  buildRecordXmlViewerUrl,
} from '../src/modules/record-xml-viewer/module.entry';
import { recordXmlViewerManifest } from '../src/modules/record-xml-viewer/module.manifest';

describe('content-document panel renderers', () => {
  it('reads Script Analyzer source from embedded Classic and renders in the panel document', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next">
        <textarea>host source</textarea>
        <iframe id="classicIframe"></iframe>
      </body>
    `;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.body.innerHTML = '<textarea>define([\'N/record\'], (record) => ({ beforeLoad() {} }));</textarea>';
    const panel = document.createElement('section');
    document.body.append(panel);
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/script/42',
    };

    await scriptAnalyzerEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });

    expect(panel.querySelector<HTMLTextAreaElement>('textarea')?.value).toContain("N/record");
    expect(panel.textContent).toContain('beforeLoad');
    expect(panel.textContent).not.toContain('host source');
    expect(Array.from(panel.querySelectorAll('*')).every((node) => node.ownerDocument === document)).toBe(true);
    expect(scriptAnalyzerLiteManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(scriptAnalyzerLiteManifest.requiredUiCapabilities).toEqual(['content-document']);
  });

  it('derives the legacy XML URL from embedded Classic content without mounting a duplicate control', async () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>
    `;
    const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const contentDocument = iframe.contentDocument!;
    const nativeGetAttribute = iframe.getAttribute.bind(iframe);
    vi.spyOn(iframe, 'getAttribute').mockImplementation((name) =>
      name === 'src'
        ? '/app/accounting/transactions/salesord.nl?id=6606&whence='
        : nativeGetAttribute(name));
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    const xmlUrl = buildRecordXmlViewerUrl(context);
    expect(xmlUrl).toContain('id=6606');
    expect(xmlUrl).toContain('xml=T');
    expect(xmlUrl).toContain('/app/accounting/transactions/salesord.nl');
    expect(contentDocument.querySelector('#nsp-view-xml-btn')).toBeNull();
    expect(document.querySelector('#nsp-view-xml-btn')).toBeNull();
    expect(document.querySelector('[data-nsp-overlay-owner="record-xml-viewer"]')).toBeNull();

    await recordXmlViewerEntry.onDisable?.(context);
    expect(document.querySelector('[data-nsp-overlay-owner="record-xml-viewer"]')).toBeNull();
    expect(recordXmlViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'not-applicable',
    });
    expect(recordXmlViewerManifest.requiredUiCapabilities).toEqual(['host-document', 'overlay-host']);
  });

  it('rejects cross-origin, non-record, and non-numeric Record XML targets', () => {
    document.documentElement.innerHTML = `
      <head></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>
    `;
    const adapter = resolveNetSuiteUiAdapter(document);
    const iframe = document.querySelector<HTMLIFrameElement>('#classicIframe')!;
    const nativeGetAttribute = iframe.getAttribute.bind(iframe);
    let iframeSource = 'https://evil.example/app/accounting/transactions/salesord.nl?id=6606';
    vi.spyOn(iframe, 'getAttribute').mockImplementation((name) =>
      name === 'src' ? iframeSource : nativeGetAttribute(name));
    const context = {
      uiAdapter: adapter,
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    expect(buildRecordXmlViewerUrl(context)).toBeUndefined();
    iframeSource = '/app/center/card.nl?id=6606';
    expect(buildRecordXmlViewerUrl(context)).toBeUndefined();
    iframeSource = '/app/accounting/transactions/salesord.nl?id=not-a-number';
    expect(buildRecordXmlViewerUrl(context)).toBeUndefined();
  });
});
