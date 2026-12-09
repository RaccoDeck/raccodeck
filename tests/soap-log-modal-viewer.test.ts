// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  closeSoapXmlModal,
  cleanupSoapLogButtons,
  enhanceSoapLogLinks,
  entry,
  formatXml,
  isSoapLogPage,
  normalizeSoapPayloadUrl,
  showSoapXmlModal,
} from '../src/modules/soap-log-modal-viewer/module.entry';
import { soapLogModalViewerManifest } from '../src/modules/soap-log-modal-viewer/module.manifest';

const PAGE_FIXTURES = ['recent-modules-classic.html', 'recent-modules-redwood.html'].map(
  (name) => [name, readFileSync(join('tests', 'fixtures', name), 'utf8')] as const,
);

function soapRoot(): ShadowRoot | null {
  return document.querySelector<HTMLElement>('[data-nsp-overlay-owner="soap-log-modal-viewer"]')?.shadowRoot ?? null;
}

describe('soap-log-modal-viewer module', () => {
  beforeEach(() => {
    closeSoapXmlModal(document);
    cleanupSoapLogButtons(document);
    document.body.innerHTML = '';
    (window as any).happyDOM?.setURL(
      'https://123.app.netsuite.com/app/common/integration/soaplog.nl',
    );
  });

  it('detects only reviewed SOAP log pages', () => {
    expect(soapLogModalViewerManifest.defaultEnabled).toBe(false);
    expect(soapLogModalViewerManifest.riskLevel).toBe('export');
    expect(soapLogModalViewerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'needs-uat',
    });
    expect(soapLogModalViewerManifest.requiredUiCapabilities).toEqual([
      'content-document',
      'host-document',
      'overlay-host',
      'route-lifecycle',
    ]);
    expect(isSoapLogPage('https://123.app.netsuite.com/app/common/integration/soaplog.nl')).toBe(true);
    expect(isSoapLogPage('https://123.app.netsuite.com/app/common/integration/wslog.nl')).toBe(true);
    expect(isSoapLogPage('https://123.app.netsuite.com/app/common/integration/integration.nl')).toBe(false);
    expect(isSoapLogPage('https://123.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(false);
  });

  it('accepts only same-origin bounded SOAP payload routes from a SOAP log page', () => {
    const pageUrl = window.location.href;
    expect(normalizeSoapPayloadUrl('/app/common/integration/soapresponse.nl?id=123', pageUrl))
      .toContain('/app/common/integration/soapresponse.nl?id=123');
    expect(normalizeSoapPayloadUrl('https://evil.example/soapresponse.xml', pageUrl)).toBeUndefined();
    expect(normalizeSoapPayloadUrl('/app/accounting/transactions/salesord.nl?download=T', pageUrl))
      .toBeUndefined();
  });

  it('formats raw XML payloads with clean indentation', () => {
    const raw = '<soap:Envelope><soap:Body><getItemResponse><id>42</id></getItemResponse></soap:Body></soap:Envelope>';
    const formatted = formatXml(raw);
    expect(formatted).toContain('<soap:Envelope>');
    expect(formatted).toContain('  <soap:Body>');
    expect(formatted).toContain('</soap:Envelope>');
  });

  it('renders interactive modal with copy and close buttons', () => {
    const raw = '<response><status>success</status></response>';
    const modal = showSoapXmlModal('Test Response', raw, document);

    expect(modal).not.toBeNull();
    expect(soapRoot()?.querySelector('[data-testid="soap-xml-modal"]')).toBeTruthy();
    expect(soapRoot()?.querySelector('[data-testid="soap-xml-content"]')?.textContent).toContain('<response>');
    expect(soapRoot()?.querySelector('[data-testid="soap-xml-content"]')?.textContent).toContain('success');

    const closeBtn = soapRoot()?.querySelector('[data-testid="soap-close-btn"]') as HTMLButtonElement;
    closeBtn.click();
    expect(soapRoot()?.querySelector('[data-testid="soap-xml-modal"]')).toBeFalsy();
  });

  it('injects inline XML preview buttons next to download links', () => {
    const link = document.createElement('a');
    link.href = '/app/common/integration/soapresponse.nl?id=123&download=T';
    link.textContent = 'Response XML';
    document.body.appendChild(link);

    const count = enhanceSoapLogLinks(document);
    expect(count).toBe(1);

    const btn = document.querySelector('[data-testid="soap-inline-view-btn"]');
    expect(btn).not.toBeNull();

    cleanupSoapLogButtons(document);
    expect(document.querySelector('[data-testid="soap-inline-view-btn"]')).toBeNull();
  });

  it.each(PAGE_FIXTURES)('enhances SOAP payload links in %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(enhanceSoapLogLinks(document)).toBe(1);
    expect(document.querySelector('[data-testid="soap-inline-view-btn"]')).not.toBeNull();
  });

  it('keeps inline controls in active content and mounts the modal in the host document', async () => {
    const contentFrame = document.createElement('iframe');
    document.body.append(contentFrame);
    const contentDocument = contentFrame.contentDocument!;
    (contentDocument.defaultView as any).happyDOM?.setURL(
      'https://123.app.netsuite.com/app/common/integration/soaplog.nl',
    );
    contentDocument.body.innerHTML = '<a href="/app/common/integration/soapresponse.nl?id=123&download=T">Response XML</a>';
    vi.spyOn(contentDocument.defaultView!, 'fetch').mockResolvedValue(new Response(
      '<response><status>ok</status></response>',
      { headers: { 'content-type': 'application/xml' }, status: 200 },
    ));

    expect(enhanceSoapLogLinks(
      contentDocument,
      document,
      'https://123.app.netsuite.com/app/common/integration/soaplog.nl',
    )).toBe(1);
    contentDocument.querySelector<HTMLButtonElement>('[data-testid="soap-inline-view-btn"]')!.click();
    await vi.waitFor(() => expect(soapRoot()?.querySelector('[data-testid="soap-xml-modal"]')).toBeTruthy());

    expect(contentDocument.querySelector('[data-testid="soap-inline-view-btn"]')).toBeTruthy();
    expect(contentDocument.querySelector('[data-testid="soap-xml-modal"]')).toBeNull();
    expect(soapRoot()?.querySelector('[data-testid="soap-xml-content"]')?.textContent).toContain('status');
  });
});
