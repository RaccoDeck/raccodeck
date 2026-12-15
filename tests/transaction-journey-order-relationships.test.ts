// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validatePageReadBridgeResult } from '../src/core/messaging/page-read-operations';
import type { TransactionJourneySearchResult } from '../src/core/page-bridge/page-bridge';
import {
  buildTransactionJourneyReport, mergeTransactionJourneySearchResult, TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT,
} from '../src/modules/transaction-journey-map/module.entry';

const invoiceUrl = 'https://12345.app.netsuite.com/app/accounting/transactions/custinvc.nl?id=900';
const payload = { recordId: '900', recordType: 'invoice', url: invoiceUrl };

async function readJourney(query?: unknown, search?: unknown, target = payload): Promise<TransactionJourneySearchResult> {
  (window as any).happyDOM.setURL(target.url);
  (window as any).require = (ids: string[], success: (module: unknown) => void, failure: (error: Error) => void) => {
    const loaded = ids[0] === 'N/query' ? query : search;
    if (loaded) success(loaded);
    else failure(new Error('permission denied'));
  };
  const command = 'transactionJourneySearch';
  const envelope = {
    command, correlationId: 'nsp_read_test_journey_order', expiresAt: Date.now() + 5_000, pageUrl: target.url,
    payload: target, source: 'netsuite-powertoys-page-read-main',
  };
  const receiver = readFileSync('public/page-bridge.js', 'utf8');
  const response = await window.eval('(async function () { const __NSP_DIRECT_PAGE_READ__ = Object.freeze(' +
    JSON.stringify(envelope) + '); return ' + receiver + ' }())');
  expect(validatePageReadBridgeResult(command, response.result, target)).toBe(true);
  expect(response.result.ok).toBe(true);
  return response.result.data;
}

afterEach(() => {
  document.body.replaceChildren();
  Reflect.deleteProperty(window, 'require');
});

describe('Transaction Journey order fulfillments', () => {
  it('preserves a direct invoice return authorization through the read bridge and stage classifier', async () => {
    const runSuiteQL = vi.fn(({ query, params }: { query: string; params: string[] }) => ({
      asMappedResults: () => {
        if (query.includes('FROM transaction WHERE')) return [{ id: 900, type: 'CustInvc' }];
        if (query.includes('FROM NextTransactionLineLink ntll') && query.includes('ntll.previousdoc = ?')) {
          expect(params).toEqual(['900', '900']);
          return [{ id: 805, type: 'RtnAuth', tranid: 'RMA-805', shipment: 0 }];
        }
        return [];
      },
    }));
    const data = await readJourney({ runSuiteQL });
    const url = new URL('rtnauth.nl?id=805', invoiceUrl).href;
    expect(data.relatedTransactions).toContainEqual(expect.objectContaining({
      recordId: '805', recordType: 'returnauthorization', relationship: 'line-link-next', source: 'N/query', url,
    }));
    const report = mergeTransactionJourneySearchResult(buildTransactionJourneyReport(document, invoiceUrl), data);
    expect(report.stages.find(stage => stage.id === 'application')).toMatchObject({
      status: 'observed', count: 1, links: [expect.objectContaining({ recordId: '805', evidenceSource: 'read-query', url })],
    });
  });

  it('keeps each fulfillment with the verified orders across duplicate lines, multiple orders and partial access', async () => {
    const row = (id: number, type: string, fields = {}) => ({ id, type, tranid: 'T' + id, ...fields });
    const runSuiteQL = vi.fn(({ query, params }: { query: string; params: string[] }) => {
      const rows = () => {
        if (query.includes('FROM transaction WHERE id IN')) return [];
        if (query.includes('FROM transaction WHERE')) throw new Error('restricted transaction detail');
        // This fixture supplies the original invoice edges only.
        if (query.includes('e.neighborid')) return [];
        // The ordered document-level query must run before ROWNUM on long item lists.
        expect(query).toMatch(/^SELECT \* FROM \(SELECT .+ ORDER BY .+\) WHERE ROWNUM <= \d+$/);
        if (query.includes('tl.transaction = ?')) {
          expect(query).toContain('DISTINCT tl.createdfrom');
          return [row(10, 'SalesOrd')];
        }
        if (query.includes('PreviousTransactionLineLink')) {
          expect(query).toContain("ptll.linktype = 'OrdBill'");
          expect(query).toContain('GROUP BY ptll.previousdoc');
          return [row(10, 'SalesOrd', { orderbill: 1 }), row(12, 'SalesOrd', { orderbill: 1 }), row(13, 'SalesOrd', { orderbill: 0 })];
        }
        if (query.includes("t.type = 'ItemShip'")) {
          expect(params).toEqual(['10', '12']);
          expect(query).toContain('DISTINCT t.id');
          if (query.includes('NextTransactionLineLink')) {
            expect(query).toContain("ntll.linktype = 'ShipRcpt'");
            return [row(100, 'ItemShip', { parentid: 10 }), row(101, 'ItemShip', { parentid: 12 })];
          }
          return [row(100, 'ItemShip', { parentid: 10 }), row(101, 'ItemShip', { parentid: 10 }), row(102, 'ItemShip', { parentid: 12 })];
        }
        return [row(103, 'ItemShip')];
      };
      return { asMappedResults: rows };
    });
    const data = await readJourney({ runSuiteQL });
    expect(data.warnings).toEqual([
      'N/search fallback unavailable: permission denied',
      'current transaction detail SuiteQL unavailable: restricted transaction detail',
    ]);
    expect(runSuiteQL.mock.calls.some(([{ query }]) => query.includes('FROM transaction t JOIN transactionline tl ON tl.transaction = t.id WHERE tl.createdfrom IN'))).toBe(false);
    expect(data.relatedTransactions.filter((record) => record.parentSalesOrderId)).toHaveLength(4);
    document.body.innerHTML = '<a href="/app/accounting/transactions/itemship.nl?id=101">Existing fulfillment</a>';
    const base = buildTransactionJourneyReport(document, invoiceUrl);
    const report = mergeTransactionJourneySearchResult(base, data);
    const stage = report.stages.find((item) => item.id === 'fulfillment')!;
    expect(stage.count).toBe(4);
    const fulfillment = (id: string) => stage.links.find((link) => link.recordId === id)!;
    expect(fulfillment('100').parentSalesOrders?.map((parent) => parent.recordId)).toEqual(['10']);
    expect(fulfillment('101').parentSalesOrders?.map((parent) => parent.recordId)).toEqual(['10', '12']);
    expect(fulfillment('102').parentSalesOrders?.map((parent) => parent.recordId)).toEqual(['12']);
    expect(fulfillment('103').parentSalesOrders).toBeUndefined();
    expect(fulfillment('101').navigationOnly).toBe(true);
    expect(base.links[0]?.parentSalesOrders).toBeUndefined();
    expect(report.enrichment.status).toBe('search-partial');

    const unrelatedOrder = { ...data.relatedTransactions.find((record) => record.parentSalesOrderId)!, parentSalesOrderId: '13' };
    expect(validatePageReadBridgeResult('transactionJourneySearch', {
      ok: true, data: { ...data, relatedTransactions: [...data.relatedTransactions, unrelatedOrder] },
    }, payload)).toBe(false);
  });

  it('reports the distinct edge limit while retaining the first hundred scoped fulfillments', async () => {
    const runSuiteQL = ({ query }: { query: string }) => ({ asMappedResults: () => {
      if (query.includes('tl.transaction = ?')) return [{ id: 8, type: 'SalesOrd' }];
      if (query.includes("t.type = 'ItemShip'") && query.includes('tl.createdfrom IN')) {
        expect(query).toMatch(/DISTINCT t.id.+ORDER BY t.id, tl.createdfrom\) WHERE ROWNUM <= 101/);
        return Array.from({ length: 101 }, (_, index) => ({ id: index + 10, type: 'ItemShip', parentid: 8 }));
      }
      return [];
    } });
    const data = await readJourney({ runSuiteQL });
    expect(data.relatedTransactions.filter((record) => record.parentSalesOrderId)).toHaveLength(100);
    expect(data.warnings).toContain('Sales Order fulfillment Created From reached the 100-relationship limit.');
    const report = mergeTransactionJourneySearchResult(buildTransactionJourneyReport(document, invoiceUrl), data);
    expect(report.capture.truncated).toBe(true);
    expect(report.enrichment.status).toBe('search-partial');
  });

  it.each([true, false])('uses only a typed header order for N/search fallback (order visible %s)', async (visible) => {
    const searchRow = (id: string, type: string) => ({
      getValue: ({ name }: { name: string }) => ({ internalid: id, type, tranid: 'T' + id } as Record<string, string>)[name],
      getText: () => '',
    });
    const create = vi.fn(({ filters }: { filters: unknown[] }) => ({ run: () => ({
      getRange: () => {
        if (Array.isArray(filters[0]) && filters[0][0] === 'internalid') {
          expect(filters).toContainEqual(['type', 'anyof', 'SalesOrd']);
          return visible ? [searchRow('8', 'SalesOrd')] : [];
        }
        if (JSON.stringify(filters).includes('ItemShip')) {
          expect(visible).toBe(true);
          expect(filters).toContainEqual(['createdfrom', 'anyof', '8']);
          return [searchRow('41', 'ItemShip'), searchRow('42', 'ItemShip')];
        }
        return [];
      },
    }) }));
    const data = await readJourney(undefined, {
      create, createColumn: (column: unknown) => column,
      lookupFields: () => ({ createdfrom: [{ value: '8', text: 'Sales Order #8' }] }),
    });
    expect(data.relatedTransactions.map((record) => record.recordId)).toEqual(visible ? ['8', '41', '42'] : []);
    expect(data.relatedTransactions.filter((record) => record.parentSalesOrderId === '8')).toHaveLength(visible ? 2 : 0);
    expect(data.warnings.join(' ')).toContain('Additional line-level source orders may be unavailable.');
  });

  it('excludes the extension overlay before counting and bounding native anchor candidates', () => {
    const overlayLink = '<a href="/app/accounting/transactions/itemship.nl?id=41">Contextual link</a>';
    document.body.innerHTML = '<div data-nsp-overlay-portal>' + overlayLink.repeat(TRANSACTION_JOURNEY_LINK_CANDIDATE_LIMIT) +
      '</div><a href="/app/accounting/transactions/itemship.nl?id=42">Native fulfillment</a>';
    const report = buildTransactionJourneyReport(document, invoiceUrl);
    expect(report.capture).toMatchObject({ linkCandidatesTotal: 1, linkCandidatesCaptured: 1, truncated: false });
    expect(report.links.map((link) => link.recordId)).toEqual(['42']);
  });
});

describe('Transaction Journey from an applied customer payment', () => {
  const payment = { recordId: '807', recordType: 'customerpayment', url: new URL('custpymt.nl?id=807', invoiceUrl).href };

  it('retains the payment and warnings when neither read module is visible to the role', async () => {
    const data = await readJourney(undefined, undefined, payment);
    expect(data.current).toMatchObject({ recordId: payment.recordId, recordType: payment.recordType, url: payment.url });
    expect(data.relatedTransactions).toEqual([]);
    expect(data.warnings.join(' ')).toMatch(/permission denied/i);
  });

  function paymentQuery(options: { deniedQuoteLinks?: boolean; invoiceCount?: number } = {}) {
    const row = (id: number, type: string, viaid: number) => ({ id, type, viaid, tranid: 'TEST-' + id, status: 'Visible' });
    const invoices = Array.from({ length: options.invoiceCount ?? 2 }, (_, index) => row(211 + index, 'CustInvc', 807));
    const calls: { query: string; params: string[] }[] = [];
    const runSuiteQL = ({ query, params }: { query: string; params: (string | number)[] }) => {
      const ids = params.map(String);
      calls.push({ query, params: ids });
      const scoped = (rows: ReturnType<typeof row>[]) => rows.filter(edge => ids.includes(String(edge.viaid)));
      return { asMappedResults: () => {
        if (query.includes('FROM transaction WHERE')) return [row(807, 'CustPymt', 807)];
        if (ids.includes('Payment')) {
          // Two malformed edge rows also exercise the reader's endpoint/type guards.
          return [...scoped(invoices), row(297, 'CustInvc', 999), row(298, 'SalesOrd', 807)];
        }
        if (ids.includes('OrdBill')) return scoped([row(311, 'SalesOrd', 211)]);
        if (ids.includes('CustInvc') && ids.includes('SalesOrd') && query.includes('transactionline')) {
          return scoped([row(312, 'SalesOrd', 212)]);
        }
        // On the old reader this generic query exposed the invoices but stopped there.
        if (query.includes('ptll.nextdoc = ?') && ids.includes('807')) {
          return [...invoices, row(299, 'CustInvc', 807)];
        }
        if (ids.includes('EstInvc')) {
          if (options.deniedQuoteLinks) throw new Error('permission denied for estimate links');
          return scoped([row(411, 'Estimate', 311), row(412, 'Estimate', 312)]);
        }
        if (ids.includes('OppEst')) return scoped([row(511, 'Opprtnty', 411), row(511, 'Opprtnty', 412)]);
        if (query.includes("'ItemShip'")) {
          return scoped([row(611, 'ItemShip', 311), row(612, 'ItemShip', 311), row(613, 'ItemShip', 312)])
            .map(edge => ({ ...edge, parentid: edge.viaid }));
        }
        return [];
      } };
    };
    return { runSuiteQL, calls };
  }

  it('preserves both invoices, their orders, shipments and sales ancestry with per-edge provenance', async () => {
    const query = paymentQuery();
    const data = await readJourney(query, undefined, payment);
    const records = data.relatedTransactions;
    // Link-table rows alone do not prove visibility. Require both transaction joins
    // and scope each typed relation to its supplied endpoint IDs.
    for (const [kind, childType, parentType] of [['Payment', 'CustPymt', 'CustInvc'], ['OrdBill', 'CustInvc', 'SalesOrd'],
      ['EstInvc', 'SalesOrd', 'Estimate'], ['OppEst', 'Estimate', 'Opprtnty']]) {
      const reads = query.calls.filter(call => call.params.includes(kind));
      expect(reads.length, kind).toBeGreaterThan(0);
      for (const { query: sql, params } of reads) {
        expect(params.slice(-3)).toEqual([childType, parentType, kind]);
        expect(sql).toMatch(/v\.type\s*=\s*\? AND t\.type\s*=\s*\?/i);
        expect(sql).toMatch(/JOIN transaction t ON t\.id\s*=\s*l\.previousdoc/i);
        expect(sql).toMatch(/JOIN transaction v ON v\.id\s*=\s*l\.nextdoc/i);
        expect(sql).not.toMatch(/LEFT JOIN/i);
        expect(sql).toMatch(/v\.id IN \([?, ]+\)/i);
        expect(sql).toMatch(/l\.linktype\s*=\s*\?/i);
      }
    }
    for (const [recordId, recordType, relationship, viaRecordId, viaRecordType] of [
      ['311', 'salesorder', 'payment-chain-source', '211', 'invoice'],
      ['312', 'salesorder', 'payment-chain-source', '212', 'invoice'],
      ['411', 'estimate', 'payment-chain-source', '311', 'salesorder'],
      ['412', 'estimate', 'payment-chain-source', '312', 'salesorder'],
      ['511', 'opportunity', 'payment-chain-source', '411', 'estimate'],
      ['511', 'opportunity', 'payment-chain-source', '412', 'estimate'],
    ]) {
      expect(records).toContainEqual(expect.objectContaining({ recordId, recordType, relationship, viaRecordId, viaRecordType, source: 'N/query' }));
    }
    for (const recordId of ['211', '212']) {
      expect(records).toContainEqual(expect.objectContaining({ recordId, recordType: 'invoice', relationship: 'payment-applied-invoice', source: 'N/query' }));
    }
    const shipments = records.filter(record => record.recordType === 'itemfulfillment');
    expect(shipments.map(record => [record.recordId, record.parentSalesOrderId]).sort()).toEqual([
      ['611', '311'], ['612', '311'], ['613', '312'],
    ]);
    expect(records).toHaveLength(11);
    for (const excluded of ['297', '298', '299']) {
      expect(records.some(record => record.recordId === excluded)).toBe(false);
      expect(query.calls.some(call => call.params.includes(excluded))).toBe(false);
    }
    expect(records.some(record => record.recordId === payment.recordId)).toBe(false);
  });

  it('keeps independently visible shipments when an estimate lookup is inaccessible', async () => {
    const query = paymentQuery({ deniedQuoteLinks: true });
    const data = await readJourney(query, undefined, payment);
    expect(data.warnings.join(' ')).toContain('permission denied for estimate links');
    expect(data.relatedTransactions.map(record => record.recordId)).toEqual(expect.arrayContaining(['211', '212', '311', '312', '611', '612', '613']));
    expect(data.relatedTransactions.some(record => ['411', '412', '511'].includes(record.recordId!))).toBe(false);
    expect(query.calls.some(call => call.params.includes('411') || call.params.includes('412'))).toBe(false);
  });

  it('uses only visible applied invoices when N/search is the only available reader', async () => {
    const create = vi.fn(({ filters }: { filters: unknown[] }) => ({ run: () => ({
      getRange: () => {
        if (!filters.some(filter => Array.isArray(filter) && filter[0] === 'applyingtransaction')) return [];
        expect(filters).toContainEqual(['applyingtransaction', 'anyof', payment.recordId]);
        expect(filters).toContainEqual(['type', 'anyof', 'CustInvc']);
        expect(filters).toContainEqual(['mainline', 'is', 'T']);
        return ['CustInvc', 'SalesOrd'].map((type, index) => ({
          getValue: ({ name }: { name: string }) => ({ internalid: String(211 + index), type, tranid: 'TEST-' + index } as Record<string, string>)[name],
          getText: () => '',
        }));
      },
    }) }));
    const data = await readJourney(undefined, { create, createColumn: (field: unknown) => field, lookupFields: () => ({}) }, payment);
    expect(data.relatedTransactions).toEqual([expect.objectContaining({
      recordId: '211', recordType: 'invoice', source: 'N/search', relationship: 'payment-applied-invoice',
    })]);
    expect(data.warnings.join(' ')).toMatch(/require N\/query/i);
  });

  it('bounds the number of applied invoices followed and reports incomplete coverage', async () => {
    const query = paymentQuery({ invoiceCount: 21 });
    const data = await readJourney(query, undefined, payment);
    expect(data.relatedTransactions.filter(record => record.recordType === 'invoice')).toHaveLength(20);
    expect(data.warnings.join(' ')).toMatch(/20.+limit|limit.+20/i);
    expect(query.calls.some(call => call.params.includes('231'))).toBe(false);
  });
});
