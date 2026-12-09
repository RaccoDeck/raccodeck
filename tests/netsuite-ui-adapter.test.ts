// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ClassicUiAdapter,
  NextUiAdapter,
  RedwoodUiAdapter,
  UnknownUiAdapter,
  resolveNetSuiteUiAdapter,
} from '../src/core/netsuite/ui-adapter';
import { evaluateNetSuiteUiCompatibility } from '../src/core/netsuite/ui-support';
import { collectNetSuiteFieldIdentityAnchors } from '../src/core/netsuite/field-identity-anchors';

function loadFixture(name: string): void {
  document.documentElement.innerHTML = readFileSync(join('tests', 'fixtures', name), 'utf8');
}

describe('NetSuite UI adapters', () => {
  it('retains real grid-only field-read capability without inventing semantic body fields', () => {
    document.documentElement.innerHTML = '<body><table><tr><td data-field-id="grossamt">GROSS_A</td></tr></table></body>';
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(['available', 'partial']).toContain(adapter.collectFieldsResult().status);
    expect(adapter.supports('record-fields-read')).toBe(true);
    expect(adapter.collectFieldsResult().items).toEqual([]);
    const anchors = collectNetSuiteFieldIdentityAnchors(adapter);
    expect(anchors.status).toBe(adapter.collectFieldsResult().status);
    expect(anchors.items).toHaveLength(1);
    expect(anchors.items[0]).toMatchObject({ id: 'grossamt', label: 'grossamt', value: 'GROSS_A' });
    expect(anchors.items[0].valueElement).toBe(document.querySelector('td'));
  });
  it('selects the Classic adapter and exposes shared record capabilities', () => {
    loadFixture('netsuite-classic-record.html');
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(ClassicUiAdapter);
    expect(adapter.mode).toBe('classic');
    expect(adapter.contentDocument).toBe(document);
    expect(adapter.collectFields().map((field) => field.id)).toEqual(['entity', 'trandate']);
    expect(adapter.collectFieldsResult()).toMatchObject({
      status: 'available',
      complete: false,
      items: [{ id: 'entity' }, { id: 'trandate' }],
    });
    expect(adapter.collectSublists().map((sublist) => sublist.id)).toEqual(['item']);
    expect(adapter.supports('record-fields-read')).toBe(true);
    expect(adapter.supports('route-lifecycle')).toBe(true);
    expect(adapter.supports('embedded-classic-document')).toBe(false);
  });

  it('selects the Redwood adapter without changing the content document', () => {
    loadFixture('netsuite-redwood-record.html');
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(RedwoodUiAdapter);
    expect(adapter.mode).toBe('redwood');
    expect(adapter.contentMode).toBe('redwood');
    expect(adapter.collectFields()).toHaveLength(2);
    expect(adapter.supports('route-lifecycle')).toBe(true);
  });

  it('preserves an explicitly scoped content root', () => {
    loadFixture('netsuite-classic-record.html');
    const scopedRoot = document.createElement('section');
    scopedRoot.innerHTML = `
      <div id="memo_fs_lbl_uir_label">Memo</div>
      <span id="memo_val">Scoped value</span>
    `;
    document.body.append(scopedRoot);
    const adapter = resolveNetSuiteUiAdapter(scopedRoot);

    expect(adapter.contentRoot).toBe(scopedRoot);
    expect(adapter.collectFields().map((field) => field.id)).toEqual(['memo']);
    expect(adapter.queryContent('#entity_val')).toBeNull();
  });

  it('selects the Next adapter and targets its embedded Classic document', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.className = 'uir-classic';
    frame.contentDocument!.body.innerHTML = `
      <div id="entity_fs_lbl_uir_label">Customer</div>
      <span id="entity_val">Acme Next</span>
      <table id="item_splits"><tbody><tr><td>1</td></tr></tbody></table>
    `;
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(NextUiAdapter);
    expect(adapter.mode).toBe('next');
    expect(adapter.contentMode).toBe('classic');
    expect(adapter.contentDocument).toBe(frame.contentDocument);
    expect(adapter.collectFields().map((field) => field.id)).toEqual(['entity']);
    expect(adapter.collectSublists().map((sublist) => sublist.id)).toEqual(['item']);
    expect(adapter.supports('embedded-classic-document')).toBe(true);
    expect(adapter.supports('route-lifecycle')).toBe(true);
    expect(adapter.collectFieldsResult()).toMatchObject({ status: 'partial', complete: false });
    expect(adapter.collectSublistsResult()).toMatchObject({ status: 'partial', complete: false });
  });

  it('does not claim an embedded Classic document on a native Next page', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><main data-ns-next-ui>Record</main></body>';
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(NextUiAdapter);
    expect(adapter.contentDocument).toBe(document);
    expect(adapter.contentMode).toBe('next');
    expect(adapter.supports('embedded-classic-document')).toBe(false);
    expect(adapter.supports('route-lifecycle')).toBe(true);
    expect(adapter.supports('record-fields-read')).toBe(false);
    expect(adapter.supports('record-sublists-read')).toBe(false);
    expect(adapter.collectFieldsResult()).toMatchObject({ status: 'unknown', items: [], complete: false });
    expect(adapter.collectSublistsResult()).toMatchObject({ status: 'unknown', items: [], complete: false });
  });

  it('collects native Next fields and sublists without a Classic iframe', () => {
    loadFixture('netsuite-next-record.html');
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(NextUiAdapter);
    expect(adapter.contentDocument).toBe(document);
    expect(adapter.contentMode).toBe('next');
    expect(adapter.collectFields().map((field) => [field.id, field.value])).toEqual([
      ['entity', 'Acme Next Native'],
      ['trandate', '8/19/2026'],
    ]);
    expect(adapter.collectSublists()[0]).toMatchObject({
      id: 'item',
      label: 'Items',
      rowCount: 1,
      columnCount: 2,
    });
    expect(adapter.supports('record-fields-read')).toBe(true);
    expect(adapter.supports('record-sublists-read')).toBe(true);
    expect(adapter.collectFieldsResult()).toMatchObject({ status: 'partial', complete: false });
    expect(adapter.collectSublistsResult()).toMatchObject({ status: 'partial', complete: false });
  });

  it('reports an unpopulated embedded document as pending', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter.supports('record-fields-read')).toBe(false);
    expect(adapter.supports('record-sublists-read')).toBe(false);
    expect(adapter.collectFieldsResult()).toMatchObject({ status: 'pending', items: [], complete: false });
    expect(adapter.collectSublistsResult()).toMatchObject({ status: 'pending', items: [], complete: false });
  });

  it('does not silently treat an unknown document as Classic', () => {
    document.documentElement.innerHTML = '<body><main>Unclassified page</main></body>';
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(adapter).toBeInstanceOf(UnknownUiAdapter);
    expect(adapter.mode).toBe('unknown');
    expect(adapter.supports('record-fields-read')).toBe(false);
    expect(evaluateNetSuiteUiCompatibility(
      { requiredUiCapabilities: ['record-fields-read'] },
      adapter,
    )).toMatchObject({ allowed: false });
  });

  it('blocks explicitly unsupported modes while allowing limited adapters', () => {
    loadFixture('netsuite-redwood-record.html');
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(evaluateNetSuiteUiCompatibility({
      requiredUiCapabilities: ['record-fields-read'],
      uiSupport: { redwood: 'limited' },
    }, adapter)).toEqual({ allowed: true, status: 'limited' });
    expect(evaluateNetSuiteUiCompatibility({
      uiSupport: { redwood: 'blocked' },
    }, adapter)).toMatchObject({ allowed: false, status: 'blocked' });
  });

  it('uses Classic support for content-only features inside embedded Next pages', () => {
    document.documentElement.innerHTML = '<body data-page-theme="next"><iframe id="classicIframe"></iframe></body>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    frame.contentDocument!.body.className = 'uir-classic';
    const adapter = resolveNetSuiteUiAdapter(document);

    expect(evaluateNetSuiteUiCompatibility({
      requiredUiCapabilities: ['content-document'],
      uiSupport: { classic: 'supported', next: 'not-applicable' },
    }, adapter)).toEqual({ allowed: true, evaluatedMode: 'classic', status: 'supported' });
    expect(evaluateNetSuiteUiCompatibility({
      requiredUiCapabilities: ['host-document'],
      uiSupport: { classic: 'supported', next: 'not-applicable' },
    }, adapter)).toEqual({
      allowed: false,
      reason: 'The feature is not-applicable in NetSuite next.',
      status: 'not-applicable',
    });
  });
});
