// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { validatePageReadBridgeResult } from '../src/core/messaging/page-read-operations';
import type { TransactionJourneySearchResult } from '../src/core/page-bridge/page-bridge';

const types = {
  Opprtnty: ['opportunity', 'opprtnty'], Estimate: ['estimate', 'estimate'], SalesOrd: ['salesorder', 'salesord'],
  ItemShip: ['itemfulfillment', 'itemship'], CustInvc: ['invoice', 'custinvc'], CustPymt: ['customerpayment', 'custpymt'],
  RtnAuth: ['returnauthorization', 'rtnauth'], ItemRcpt: ['itemreceipt', 'itemrcpt'], CustCred: ['creditmemo', 'custcred'],
} as const;
type Type = keyof typeof types;
type Edge = [parent: number, child: number, link: string];
const documents = new Map<number, Type>([
  [101, 'Opprtnty'], [201, 'Estimate'], [301, 'SalesOrd'], [401, 'ItemShip'], [501, 'CustInvc'], [601, 'CustPymt'],
  [701, 'RtnAuth'], [801, 'ItemRcpt'], [901, 'CustCred'],
  [102, 'Opprtnty'], [202, 'Estimate'], [302, 'SalesOrd'], [402, 'ItemShip'], [502, 'CustInvc'],
]);
const primary: Edge[] = [
  [101, 201, 'OppEst'], [201, 301, 'EstInvc'], [301, 401, 'ShipRcpt'], [301, 501, 'OrdBill'],
  [501, 601, 'Payment'], [501, 701, 'SaleRet'], [701, 801, 'CreatedFrom'], [701, 901, 'CreatedFrom'],
];
const split: Edge[] = [
  [102, 202, 'OppEst'], [202, 302, 'EstInvc'], [302, 402, 'ShipRcpt'], [302, 502, 'OrdBill'], [502, 601, 'Payment'],
];
const receiver = readFileSync('public/page-bridge.js', 'utf8');

interface FixtureOptions {
  hidden?: number[];
  types?: Map<number, Type>;
  denyNextLinks?: boolean;
  onRead?: (query: string) => void;
  search?: object;
}

async function readFrom(start: number, edges: Edge[], options: FixtureOptions = {}): Promise<TransactionJourneySearchResult> {
  const { hidden = [], types: visibleTypes = documents, denyNextLinks = false } = options;
  const record = (id: number, viaid?: number) => ({ id, type: visibleTypes.get(id), tranid: 'FIXTURE-' + id,
    status: 'Visible', viaid, parentid: viaid });
  const [recordType, file] = types[visibleTypes.get(start)!];
  const url = 'https://fixture.netsuite.com/app/accounting/transactions/' + file + '.nl?id=' + start;
  const payload = { recordId: String(start), recordType, url };
  const envelope = { command: 'transactionJourneySearch', correlationId: 'fixture_sales_chain', source: 'netsuite-powertoys-page-read-main',
    expiresAt: Date.now() + 5_000, pageUrl: url, payload };
  const available = edges.filter(([parent, child]) => !hidden.includes(parent) && !hidden.includes(child));
  const queryModule = { runSuiteQL: ({ query, params }: { query: string; params: Array<string | number> }) => ({
    asMappedResults: () => {
      options.onRead?.(query);
      const args = params.map(String);
      const touches = (id: number) => args.includes(String(id));
      if (denyNextLinks && /NextTransactionLineLink/i.test(query)) throw new Error('Fixture link table unavailable');
      // A role can see a link row while its transaction is hidden. An outer
      // join can still expose the link's own type and ID, unlike an inner join.
      const lineRows = /LEFT JOIN transaction t/i.test(query) ? edges : available;
      if (query.includes('FROM transaction WHERE')) return [record(start)];
      if (/e\.neighborid/i.test(query)) {
        const [viaType, targetType] = args.slice(-2);
        // Simulate the three edge tables one select at a time. Only IDs bound
        // in this request and transaction rows visible at both endpoints exist.
        const sources = [...query.matchAll(/SELECT\s+(?:DISTINCT\s+)?l\.(\w+) AS viaid,\s*l\.(\w+) AS neighborid FROM (\w+) l/gi)];
        const rows = new Map<string, ReturnType<typeof record>>();
        for (const [, viaColumn, , table] of sources) {
          const backward = /^(?:nextdoc|transaction)$/i.test(viaColumn);
          for (const [parent, child, kind] of available) {
            const [via, target] = backward ? [child, parent] : [parent, child];
            if (!touches(via) || visibleTypes.get(via) !== viaType || visibleTypes.get(target) !== targetType) continue;
            if (table.toLowerCase() === 'transactionline' ? kind !== 'CreatedFrom' : !args.includes(kind)) continue;
            rows.set(target + ':' + via, record(target, via));
          }
        }
        return [...rows.values()].sort((a, b) => a.id - b.id || a.viaid! - b.viaid!);
      }
      if (query.includes(' AS viaid')) {
        const [viaType, targetType] = args.filter(arg => Object.prototype.hasOwnProperty.call(types, arg));
        const backward = !/(?:previousdoc|createdfrom)\s+AS\s+viaid/i.test(query);
        const link = args.find(arg => available.some(edge => edge[2] === arg));
        return available.flatMap(([parent, child, kind]) => {
          const [via, target] = backward ? [child, parent] : [parent, child];
          if (!touches(via) || visibleTypes.get(via) !== viaType || visibleTypes.get(target) !== targetType) return [];
          if (/transactionline\s+l\b/i.test(query) ? kind !== 'CreatedFrom' : kind !== link) return [];
          return [record(target, via)];
        });
      }
      if (query.includes("'ItemShip'")) return available.filter(([parent, , kind]) => touches(parent) && kind === 'ShipRcpt')
        .map(([parent, child]) => record(child, parent));
      if (query.includes('tl.transaction = ?')) return available.filter(([, child, kind]) => touches(child) && kind === 'CreatedFrom')
        .map(([parent, child]) => record(parent, child));
      if (query.includes('ptll.nextdoc = ?')) return lineRows.filter(([, child, kind]) => touches(child) && kind !== 'CreatedFrom')
        .map(([parent, child, kind]) => ({ ...record(parent, child), orderbill: Number(kind === 'OrdBill') }));
      if (query.includes('ntll.previousdoc = ?')) return lineRows.filter(([parent, , kind]) => touches(parent) && kind !== 'CreatedFrom')
        .map(([parent, child, kind]) => ({ ...record(child, parent), shipment: Number(kind === 'ShipRcpt') }));
      if (query.includes('tl.createdfrom IN')) return available.filter(([parent, , kind]) => touches(parent) && kind === 'CreatedFrom')
        .map(([parent, child]) => record(child, parent));
      return [];
    },
  }) };
  (window as any).happyDOM.setURL(url);
  (window as any).require = ([name]: string[], success: (module: unknown) => void, fail: (e: Error) => void) =>
    name === 'N/query' ? success(queryModule) : name === 'N/search' && options.search
      ? success(options.search) : fail(new Error('Search unavailable in fixture'));
  const response = await window.eval('(async function () { const __NSP_DIRECT_PAGE_READ__ = Object.freeze(' +
    JSON.stringify(envelope) + '); return ' + receiver + ' }())');
  if (!response.result.ok) throw new Error(response.result.error);
  expect(validatePageReadBridgeResult('transactionJourneySearch', response.result, payload)).toBe(true);
  return response.result.data;
}

afterEach(() => { Reflect.deleteProperty(window, 'require'); });

describe('sales transaction chain from a native record', () => {
  it.each([101, 201, 301, 401, 501, 601, 701, 801, 901])('reads the visible chain starting from %s', async start => {
    const data = await readFrom(start, primary);
    expect(data.current).toMatchObject({ recordId: String(start), recordType: types[documents.get(start)!][0] });
    const ids = new Set(data.relatedTransactions.map(row => Number(row.recordId)));
    expect(ids, types[documents.get(start)!][0]).toEqual(new Set([101, 201, 301, 401, 501, 601, 701, 801, 901].filter(id => id !== start)));
    expect(data.relatedTransactions.every(row => row.source === 'N/query')).toBe(true);
    for (const row of data.relatedTransactions.filter(record => record.relationship === 'journey-edge')) {
      const via = Number(row.viaRecordId), target = Number(row.recordId);
      expect(primary.some(([a, b]) => (a === via && b === target) || (a === target && b === via))).toBe(true);
      expect(row.viaRecordType).toBe(types[documents.get(via)!][0]);
      if (row.recordType === 'itemfulfillment' && row.viaRecordType === 'salesorder') expect(row.parentSalesOrderId).toBe(row.viaRecordId);
    }

  });

  it.each([601, 801, 901])('follows return transformations proved only by line-link type from %s', async start => {
    const onlyLineLinks: Edge[] = primary.map(([from, to, kind]) =>
      [from, to, from === 701 ? (to === 801 ? 'ShipRcpt' : 'OrdBill') : kind]);
    const visibleTypes = new Map(documents).set(902, 'CustCred');
    onlyLineLinks.push([701, 902, 'OrdRvCom']);
    const data = await readFrom(start, onlyLineLinks, { types: visibleTypes });
    const ids = new Set(data.relatedTransactions.map(row => Number(row.recordId)));
    for (const id of [601, 701, 801, 901].filter(id => id !== start)) expect(ids.has(id)).toBe(true);
    expect(ids.has(902)).toBe(false);
  });

  it('stops a relationship read if navigation replaces the transaction', async () => {
    let navigated = false;
    const subsequentReads: string[] = [];
    const onRead = (query: string) => {
      if (navigated) subsequentReads.push(query);
      else if (query.includes('e.neighborid')) {
        navigated = true;
        (window as any).happyDOM.setURL('https://fixture.netsuite.com/app/accounting/transactions/salesord.nl?id=302');
      }
    };
    await expect(readFrom(301, primary, { onRead })).rejects.toThrow(/transaction view changed/i);
    expect(navigated).toBe(true);
    expect(subsequentReads).toEqual([]);
  });

  it('keeps opportunity relationships when title access is denied and uses supported search columns', async () => {
    const columns: string[][] = [];
    const search = {
      lookupFields: (request: { columns: string[] }) => { columns.push(request.columns); return { tranid: 'OP-4' }; },
      createColumn: (field: unknown) => field,
      create: () => ({ run: () => ({ getRange: () => [] }) }),
    };
    const data = await readFrom(101, primary, { search, onRead(query) {
      if (query.includes('AND title IS NOT NULL')) throw new Error('Title unavailable in fixture');
    } });
    expect(columns).toEqual([['tranid']]);
    expect(new Set(data.relatedTransactions.map(row => row.recordId)).size).toBe(8);
    expect(data.warnings.join(' ')).toMatch(/title/i);
    expect(data.warnings.join(' ')).not.toMatch(/Current transaction lookup unavailable/i);
  });

  it('follows both invoices from the payment, but never crosses a shared payment when viewing one sales order', async () => {
    const edges = [...primary, ...split];
    const payment = await readFrom(601, edges);
    expect(payment.relatedTransactions.filter(row => row.recordType === 'itemfulfillment')
      .map(row => [row.recordId, row.parentSalesOrderId]).sort()).toEqual([['401', '301'], ['402', '302']]);
    expect(payment.relatedTransactions.map(row => Number(row.recordId))).toEqual(expect.arrayContaining([101, 102, 201, 202, 701, 801, 901]));
    const order = await readFrom(301, edges);
    const ids = order.relatedTransactions.map(row => Number(row.recordId));
    expect(ids).toEqual(expect.arrayContaining([501, 601, 701, 801, 901]));
    expect(ids.some(id => [102, 202, 302, 402, 502].includes(id))).toBe(false);
  });

  it.each([501, 701, 801, 901])('keeps the return and invoice branch scoped when viewing %s', async start => {
    const edges: Edge[] = [...primary, [301, 502, 'OrdBill'], [101, 202, 'OppEst'], [202, 302, 'EstInvc']];
    const data = await readFrom(start, edges);
    const ids = data.relatedTransactions.map(row => Number(row.recordId));
    expect(ids).toEqual(expect.arrayContaining([101, 201, 301, 401]));
    expect(ids.some(id => [502, 202, 302].includes(id))).toBe(false);
  });

  it('can follow only the first twenty invoices into payments and reports the expansion limit', async () => {
    const docs = new Map(documents);
    const edges: Edge[] = [];
    for (let index = 0; index < 21; index++) {
      docs.set(1001 + index, 'CustInvc');
      docs.set(2001 + index, 'CustPymt');
      edges.push([301, 1001 + index, 'OrdBill'], [1001 + index, 2001 + index, 'Payment']);
    }
    const data = await readFrom(301, edges, { types: docs });
    const payments = data.relatedTransactions.filter(row => row.recordType === 'customerpayment');
    expect(new Set(payments.map(row => Number(row.recordId)))).toEqual(new Set(Array.from({ length: 20 }, (_, index) => 2001 + index)));
    expect(data.warnings.join(' ')).toMatch(/20[^.]*limit|limit[^.]*20/i);
  });

  it('uses the other visible link table when one source rejects the batched query', async () => {
    const data = await readFrom(301, primary, { denyNextLinks: true });
    expect(data.relatedTransactions.map(record => Number(record.recordId))).toEqual(expect.arrayContaining([101, 201, 401, 501, 601, 701, 801, 901]));
    expect(data.warnings.join(' ')).toMatch(/unavailable/i);
  });

  it.each([501, 601])('stops at an inaccessible return even though its link row remains readable from %s', async start => {
    const data = await readFrom(start, primary, { hidden: [701] });
    const ids = data.relatedTransactions.map(row => Number(row.recordId));
    expect(ids).toEqual(expect.arrayContaining([101, 201, 301, 401]));
    expect(ids.some(id => [701, 801, 901].includes(id))).toBe(false);
  });
});
