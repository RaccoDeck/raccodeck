// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { buildDirectRecordNavigation, renderRecordDirectNavigatorPanel } from '../src/modules/record-direct-navigator/module.entry';
import { recordDirectNavigatorManifest } from '../src/modules/record-direct-navigator/module.manifest';

describe('direct record navigator', () => {
  const url = 'https://123456.app.netsuite.com/app/center/card.nl';

  it('publishes supported Classic, Redwood, and Next navigation surfaces', () => {
    expect(recordDirectNavigatorManifest.uiSupport).toEqual({
      classic: 'supported', redwood: 'supported', next: 'supported',
    });
  });

  it('builds same-account view and native edit URLs for supported records', () => {
    expect(buildDirectRecordNavigation({ internalId: '42', recordType: 'sales order', url })).toEqual({
      ok: true,
      recordType: 'salesorder',
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    });
    expect(buildDirectRecordNavigation({ edit: true, internalId: '42', recordType: 'invoice', url })).toEqual({
      ok: true,
      recordType: 'invoice',
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=42&e=T',
    });
  });

  it('normalizes route aliases without guessing arbitrary record types', () => {
    expect(buildDirectRecordNavigation({ internalId: '9', recordType: 'purchord', url })).toMatchObject({
      ok: true,
      recordType: 'purchaseorder',
    });
    expect(buildDirectRecordNavigation({ internalId: '9', recordType: 'workflow', url })).toEqual({ ok: false, reason: 'unsupported-record-type' });
  });


  it('preserves every generic Quick Load Record route behind the same validated origin and ID contract', () => {
    expect(buildDirectRecordNavigation({ internalId: '17', recordType: 'transaction', url })).toEqual({
      ok: true,
      recordType: 'transaction',
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/transaction.nl?id=17',
    });
    expect(buildDirectRecordNavigation({ internalId: '18', recordType: 'entity', url })).toEqual({
      ok: true,
      recordType: 'entity',
      url: 'https://123456.app.netsuite.com/app/common/entity/entity.nl?id=18',
    });
    expect(buildDirectRecordNavigation({ internalId: '19', recordType: 'saved search', url })).toEqual({
      ok: true,
      recordType: 'search',
      url: 'https://123456.app.netsuite.com/app/common/search/search.nl?id=19&cu=T&e=T',
    });
    expect(buildDirectRecordNavigation({ internalId: '20', recordType: 'script', url })).toEqual({
      ok: true,
      recordType: 'script',
      url: 'https://123456.app.netsuite.com/app/common/scripting/script.nl?id=20',
    });
  });
  it('requires a positive custom record type and internal ID', () => {
    expect(buildDirectRecordNavigation({ customRecordTypeId: '77', internalId: '123', recordType: 'customrecord', url })).toEqual({
      ok: true,
      recordType: 'customrecord',
      url: 'https://123456.app.netsuite.com/app/common/custom/custrecordentry.nl?id=123&rectype=77',
    });
    expect(buildDirectRecordNavigation({ customRecordTypeId: '0', internalId: '123', recordType: 'customrecord', url })).toEqual({ ok: false, reason: 'invalid-custom-record-type' });
    expect(buildDirectRecordNavigation({ internalId: '0', recordType: 'customer', url })).toEqual({ ok: false, reason: 'invalid-internal-id' });
  });

  it('requires a positive custom transaction type and preserves same-account navigation', () => {
    expect(buildDirectRecordNavigation({ customTransactionTypeId: '17', internalId: '44', recordType: 'custom transaction', url })).toEqual({
      ok: true,
      recordType: 'customtransaction',
      url: 'https://123456.app.netsuite.com/app/accounting/transactions/custom.nl?id=44&customtype=17',
    });
    expect(buildDirectRecordNavigation({ customTransactionTypeId: '0', internalId: '44', recordType: 'customtransaction', url })).toEqual({ ok: false, reason: 'invalid-custom-transaction-type' });
  });
  it('shows only the selected custom type input and builds its explicit link in the panel', () => {
    const container = document.createElement('section');
    renderRecordDirectNavigatorPanel(container, { url });
    const type = container.querySelector<HTMLSelectElement>('[data-testid="direct-record-type"]')!;
    const recordType = container.querySelector<HTMLInputElement>('[data-testid="direct-record-custom-type"]')!;
    const transactionType = container.querySelector<HTMLInputElement>('[data-testid="direct-record-custom-transaction-type"]')!;
    const internalId = container.querySelector<HTMLInputElement>('[data-testid="direct-record-id"]')!;
    const link = container.querySelector<HTMLAnchorElement>('[data-testid="direct-record-open"]')!;

    expect(recordType.parentElement?.hidden).toBe(true);
    expect(transactionType.parentElement?.hidden).toBe(true);
    type.value = 'customtransaction';
    type.dispatchEvent(new Event('change'));
    expect(recordType.parentElement?.hidden).toBe(true);
    expect(transactionType.parentElement?.hidden).toBe(false);
    transactionType.value = '17';
    transactionType.dispatchEvent(new Event('input'));
    internalId.value = '44';
    internalId.dispatchEvent(new Event('input'));
    expect(link.href).toBe('https://123456.app.netsuite.com/app/accounting/transactions/custom.nl?id=44&customtype=17');
  });
  it('never creates a URL outside an authenticated HTTPS NetSuite host', () => {
    expect(buildDirectRecordNavigation({ internalId: '7', recordType: 'customer', url: 'javascript:alert(1)' })).toEqual({ ok: false, reason: 'invalid-origin' });
    expect(buildDirectRecordNavigation({ internalId: '7', recordType: 'customer', url: 'https://outside.example/app/center/card.nl' })).toEqual({ ok: false, reason: 'invalid-origin' });
    expect(buildDirectRecordNavigation({ internalId: '7', recordType: 'customer', url: 'http://123456.app.netsuite.com/app/center/card.nl' })).toEqual({ ok: false, reason: 'invalid-origin' });
  });
});
