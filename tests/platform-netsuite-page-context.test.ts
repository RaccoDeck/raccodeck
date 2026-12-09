// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { detectNetSuiteBusinessRoute, detectNetSuitePageType } from '../src/core/netsuite/detector';
import { NetSuiteAnchorRegistry, createDefaultNetSuiteAnchorRegistry } from '../src/platform/netsuite/anchor-registry';
import { inspectNetSuiteAnchors } from '../src/platform/netsuite/anchor-explorer';
import { resolveNetSuitePageContext } from '../src/platform/netsuite/page-context';

const ACCOUNT_HOST = 'https://1234567.app.netsuite.com';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

function populateClassicFrame(markup: string): Document {
  const frame = document.querySelector<HTMLIFrameElement>('iframe#classicIframe');
  if (!frame?.contentDocument) throw new Error('Fixture is missing an accessible classicIframe.');
  frame.contentDocument.documentElement.innerHTML = `<head></head><body class="uir-classic">${markup}</body>`;
  return frame.contentDocument;
}

afterEach(() => {
  document.documentElement.innerHTML = '<head></head><body></body>';
});

describe('NetSuite platform page context', () => {
  it('separates a Next shell from its embedded Classic record document', () => {
    loadFixture('netsuite-next-embedded-classic-record-pilot.html');
    const contentDocument = populateClassicFrame(`
      <header class="uir-page-title"><h1>Sales Order</h1></header>
      <div class="uir-buttons"><button type="button">Edit</button></div>
      <div id="entity_fs_lbl_uir_label">Customer</div><span id="entity_val">Acme</span>
      <table id="item_splits"><tbody><tr><td>Widget</td></tr></tbody></table>
    `);
    const context = resolveNetSuitePageContext(document, {
      hostUrl: `${ACCOUNT_HOST}/next/sales-order/6606`,
      contentUrl: `${ACCOUNT_HOST}/app/accounting/transactions/salesord.nl?id=6606&classicIframe=T`,
    });

    expect(context).toMatchObject({
      shellMode: 'next',
      contentKind: 'embedded-classic',
      contentAvailability: 'ready',
      lifecycle: 'spa-with-embedded-frame',
      structure: 'recognized',
      route: { pageType: 'record', recordId: '6606', source: 'host-and-content', variant: 'record-view' },
      transport: { relationship: 'embedded-same-origin' },
    });
    expect(context.hostDocument).toBe(document);
    expect(context.targetDocument).toBe(contentDocument);
    expect(context.capabilities.recordFields.state).toBe('available');
    expect(context.capabilities.recordSublists.state).toBe('available');
  });

  it('recognizes a native Next record only when record structure is evidenced', () => {
    loadFixture('netsuite-next-native-record-pilot.html');
    const context = resolveNetSuitePageContext(document, {
      hostUrl: `${ACCOUNT_HOST}/next/sales-order/6606`,
    });

    expect(context).toMatchObject({
      shellMode: 'next',
      contentKind: 'next-native',
      lifecycle: 'spa',
      route: { pageType: 'record', recordId: '6606', recordType: 'sales-order', source: 'host-url' },
    });
    expect(context.targetDocument).toBe(document);
    expect(context.capabilities.recordFields.state).toBe('available');
    expect(context.capabilities.recordSublists.state).toBe('available');

    document.querySelector('[data-field-id]')?.remove();
    document.querySelector('[data-ns-sublist-id]')?.remove();
    const unproven = resolveNetSuitePageContext(document, { hostUrl: `${ACCOUNT_HOST}/next/sales-order/6606` });
    expect(unproven.capabilities.recordFields.state).toBe('unknown');
    expect(unproven.capabilities.recordSublists.state).toBe('unknown');
  });

  it('classifies a Next search wrapper by business route instead of calling every /next route a record', () => {
    loadFixture('netsuite-next-search-wrapper-pilot.html');
    populateClassicFrame('<form id="search_form" name="search_form"><input name="title"></form>');
    const hostUrl = `${ACCOUNT_HOST}/next/app/common/search/search.nl?id=42`;
    const context = resolveNetSuitePageContext(document, {
      hostUrl,
      contentUrl: `${ACCOUNT_HOST}/app/common/search/search.nl?id=42&classicIframe=T`,
    });

    expect(detectNetSuitePageType(hostUrl)).toBe('saved-search');
    expect(context.route).toMatchObject({
      pageType: 'saved-search',
      source: 'host-and-content',
      variant: 'saved-search-editor',
    });
    expect(context.capabilities.recordFields.state).toBe('unsupported');
    expect(createDefaultNetSuiteAnchorRegistry().resolve('search.editor', context)).toMatchObject({
      status: 'available',
      target: 'content',
      variant: 'classic-search-form',
    });
    expect(detectNetSuiteBusinessRoute(`${ACCOUNT_HOST}/next/analytics/workbook`)).toMatchObject({
      pageType: 'unknown',
      variant: 'unknown',
    });
  });

  it('reports an empty embedded document as pending rather than a false native success', () => {
    loadFixture('netsuite-next-embedded-classic-record-pilot.html');
    const context = resolveNetSuitePageContext(document, {
      hostUrl: `${ACCOUNT_HOST}/next/sales-order/6606`,
      contentUrl: `${ACCOUNT_HOST}/app/accounting/transactions/salesord.nl?id=6606&classicIframe=T`,
    });

    expect(context).toMatchObject({
      contentAvailability: 'pending',
      contentKind: 'unknown',
      targetDocument: undefined,
      transport: { relationship: 'embedded-pending' },
    });
    expect(context.capabilities.recordFields.state).toBe('pending');
    expect(createDefaultNetSuiteAnchorRegistry().resolve('record.actions', context).status).toBe('pending');
  });

  it('keeps the Anchor Explorer read-only and serializable', () => {
    loadFixture('netsuite-next-native-record-pilot.html');
    const registry = new NetSuiteAnchorRegistry(createDefaultNetSuiteAnchorRegistry().definitions());
    const context = resolveNetSuitePageContext(document, { hostUrl: `${ACCOUNT_HOST}/next/sales-order/6606` });
    const before = document.querySelectorAll('*').length;
    const snapshot = inspectNetSuiteAnchors(context, registry);

    expect(snapshot.page).toMatchObject({ contentKind: 'next-native', pageType: 'record' });
    expect(snapshot.anchors.find((anchor) => anchor.id === 'record.title')).toMatchObject({
      status: 'available',
      target: 'host',
      variant: 'next-title',
      element: { automationId: 'header-title-wrapper', tag: 'header' },
    });
    expect(document.querySelectorAll('*')).toHaveLength(before);
    expect(() => JSON.stringify(snapshot)).not.toThrow();
  });
});
