// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compactCanonicalReceiver } from '../tools/page-write-raw-plugin.mjs';
import entry, { cleanupTransactionJourneyMap } from '../src/modules/transaction-journey-map/module.entry';
import { runPageReadOperationInBackground } from '../src/core/page-bridge/page-read-background';

const transport = vi.hoisted(() => ({ sendMessage: vi.fn(), execute: vi.fn() }));
vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'journey-test', sendMessage: transport.sendMessage },
    userScripts: { execute: transport.execute },
    i18n: { getMessage: () => '' },
  },
}));

const actualPage = 'https://12345.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=900&noNextRedirect=T';
const rawReceiver = readFileSync('public/page-bridge.js', 'utf8');
const packagedReceiver = await compactCanonicalReceiver(rawReceiver);

afterEach(() => {
  cleanupTransactionJourneyMap(document);
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'require');
  vi.clearAllMocks();
});

describe('Invoice drawer relationship read through the packaged receiver', () => {
  it.each([false, true])('shows only verified orders across the broker and drawer (earlier background on first read: %s)', async (earlierReader) => {
    window.happyDOM.setURL(actualPage);
    document.body.innerHTML = '<a href="/app/accounting/transactions/salesord.nl?id=10">SO-10</a>' +
      '<a href="/app/accounting/transactions/itemship.nl?id=401">Fulfillment 401</a>';
    const orders = [{ id: 10, type: 'SalesOrd', tranid: 'SO-10' }];
    const shipments = [401, 402, 403].map(id => ({ id, type: 'ItemShip', tranid: 'IF-' + id, parentid: 10 }));
    const results = query => {
      if (query.includes('FROM transaction WHERE id')) return [{ id: 900, type: 'CustInvc', tranid: 'INV-900' }];
      if (query.includes('tl.transaction = ?')) return orders;
      if (query.includes('PreviousTransactionLineLink')) return orders.map(o => ({ ...o, orderbill: 1 }));
      if (query.includes("t.type = 'ItemShip'") || query.includes('tl.createdfrom IN')) return shipments;
      return [];
    };
    const query = { runSuiteQL: ({ query }) => ({ asMappedResults: () => results(query) }) };
    const search = {
      createColumn: c => c, lookupFields: () => ({ createdfrom: [{ value: '10', text: 'Sales Order SO-10' }] }),
      create: () => ({ run: () => ({ getRange: () => [] }) }),
    };
    const snapshot = { get: () => ({ id: '900', type: 'invoice', getFields: () => [], getSublists: () => [] }) };
    window.require = ([name], accept) => accept({ 'N/search': search, 'N/query': query, 'N/currentRecord': snapshot }[name]);
    let useEarlierWireFormat = earlierReader;
    transport.execute.mockImplementation(async ({ js }) => {
      expect(js[0].code.split(rawReceiver)).toHaveLength(2);
      const source = js[0].code.replace(rawReceiver, () => packagedReceiver);
      const result = JSON.parse(JSON.stringify(await window.eval(source)));
      if (useEarlierWireFormat && result.command === 'transactionJourneySearch') {
        // 0.4.275 exposed the sibling relationship, without naming the parent order.
        for (const record of result.result.data.relatedTransactions) delete record.parentSalesOrderId;
        useEarlierWireFormat = false;
      }
      return [{ frameId: 0, documentId: 'journey-test-doc', result }];
    });
    transport.sendMessage.mockImplementation(message => runPageReadOperationInBackground(message, {
      id: 'journey-test', frameId: 0, documentId: 'journey-test-doc', tab: { id: 3, url: actualPage }, url: actualPage,
    }));
    await entry.onEnable({ url: actualPage });
    const host = document.getElementById('nsp-transaction-journey-map');
    host.querySelector('.nsp-tjm-tab').click();
    if (earlierReader) {
      await vi.waitFor(() => expect(host.textContent).toContain('Read relationships partial'));
      expect(host.querySelectorAll('[data-stage-id="fulfillment"] li')).toHaveLength(3);
      expect(host.querySelectorAll('.nsp-tjm-order-context')).toHaveLength(0);
      expect(host.textContent).toContain('reload the extension and the invoice');
      host.querySelector('[data-tjm-action="readSearch"]').click();
    }
    await vi.waitFor(() => expect(host.querySelectorAll('[data-stage-id="fulfillment"] .nsp-tjm-order-context')).toHaveLength(3));
    const contexts = [...host.querySelectorAll('[data-stage-id="fulfillment"] .nsp-tjm-order-context a')];
    expect(contexts.map(a => new URL(a.href).search)).toEqual(['?id=10', '?id=10', '?id=10']);
    const readCommands = ['currentRecordSnapshot', 'transactionJourneySearch'];
    expect(transport.sendMessage.mock.calls.map(([message]) => message.command)).toEqual(earlierReader ? [...readCommands, ...readCommands] : readCommands);
    expect(host.textContent).toContain('Read relationships enriched');
    expect(host.textContent).not.toContain('reload the extension and the invoice');
  });
});
