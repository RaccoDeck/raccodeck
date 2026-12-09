// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import { resolveFeatureContentTarget } from '../src/core/netsuite/feature-content-target';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';

describe('feature content target', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
    window.history.replaceState({}, '', '/next/sales-order/6606');
  });

  it('uses the embedded Classic iframe src when its captured document URL is unavailable', () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><section id="panel"></section>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    const classicUrl = 'https://12345.app.netsuite.com/app/accounting/transactions/salesord.nl?id=6606&classicIframe=T';
    Object.defineProperty(frame, 'src', { configurable: true, value: classicUrl });
    const adapter = resolveNetSuiteUiAdapter(document);
    const embeddedDocument = adapter.contentDocument;
    const locationDescriptor = Object.getOwnPropertyDescriptor(embeddedDocument, 'location');
    Object.defineProperty(embeddedDocument, 'location', {
      configurable: true,
      get() {
        throw new DOMException('Blocked a frame with origin from accessing a cross-origin frame.', 'SecurityError');
      },
    });

    try {
      const target = resolveFeatureContentTarget(
        {
          uiAdapter: adapter,
          url: 'https://12345.app.netsuite.com/next/sales-order/6606',
        },
        document,
        (pathname) => /^\/app\//i.test(pathname) && /\.nl$/i.test(pathname),
      );

      expect(target.contentDocument).toBe(embeddedDocument);
      expect(target.expectedUrl).toBe(classicUrl);
      expect(target.liveUrl()).toBe(classicUrl);
      expect(adapter.contentMode).toBe('unknown');
      expect(adapter.collectFieldsResult()).toMatchObject({ status: 'pending', items: [], complete: false });
    } finally {
      if (locationDescriptor) Object.defineProperty(embeddedDocument, 'location', locationDescriptor);
      else Reflect.deleteProperty(embeddedDocument, 'location');
    }
  });

  it('does not accept an embedded iframe URL outside the current NetSuite origin', () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><section id="panel"></section>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    Object.defineProperty(frame, 'src', {
      configurable: true,
      value: 'https://evil.example/app/record.nl',
    });
    const adapter = resolveNetSuiteUiAdapter(document);

    const target = resolveFeatureContentTarget(
      {
        uiAdapter: adapter,
        url: 'https://12345.app.netsuite.com/next/sales-order/6606',
      },
      document,
      (pathname) => /^\/app\//i.test(pathname) && /\.nl$/i.test(pathname),
    );

    expect(target.expectedUrl).toBe('https://12345.app.netsuite.com/next/sales-order/6606');
    expect(target.liveUrl()).toBe('https://12345.app.netsuite.com/next/sales-order/6606');
  });

  it('falls back to the supported host URL when context and iframe URLs are unavailable', () => {
    location.href = 'https://12345.app.netsuite.com/next/sales-order/6606';
    document.body.innerHTML = '<iframe id="classicIframe"></iframe><section id="panel"></section>';
    const adapter = resolveNetSuiteUiAdapter(document);

    const target = resolveFeatureContentTarget(
      { uiAdapter: adapter, url: 'about:blank' },
      document,
      (pathname) => /^\/next\//i.test(pathname),
    );

    expect(target.expectedUrl).toBe('https://12345.app.netsuite.com/next/sales-order/6606');
    expect(target.liveUrl()).toBe('https://12345.app.netsuite.com/next/sales-order/6606');
  });
});
