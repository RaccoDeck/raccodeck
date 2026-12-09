import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { buildPageReadMainWorldSource } from '../src/core/page-bridge/page-read-main-world';
import {
  isPageReadMainWorldResult,
  PAGE_READ_MAIN_WORLD_SOURCE,
  validatePageReadBridgeResult,
  validatePageReadData,
  type PageReadMainWorldResult,
} from '../src/core/messaging/page-read-operations';

// Execute the actual packaged IIFE through its production source builder.
// Only the existing N/search API and exact editor window are authored fixtures;
// these tests establish the declared projection, not native/server completeness.
const PAGE_URL = 'https://fixture123.app.netsuite.com/app/common/search/search.nl?id=1598&e=T';
const PAYLOAD = { id: '1598', searchType: 'role' };
type SearchFixture = Record<string, unknown>;
const emptySearch = (): SearchFixture => ({ columns: [], settings: [], filterExpression: [], searchType: 'role' });
const columnKeys = ['name', 'join', 'formula', 'function', 'label', 'summary', 'sort', 'whenOrderedBy', 'whenOrderedByJoin', 'whenOrderedByAlias'];

async function read(search: SearchFixture, promiseLoad = false): Promise<PageReadMainWorldResult> {
  const load = vi.fn(() => search);
  const searchModule = promiseLoad ? { load: { promise: load } } : { load };
  const require = vi.fn((names: string[], done: (module: unknown) => void) => {
    expect(names).toEqual(['N/search']);
    done(searchModule);
  });
  const source = buildPageReadMainWorldSource({
    command: 'savedSearchDefinition', correlationId: 'integrity-114-fixture',
    expiresAt: Date.now() + 5_000, pageUrl: PAGE_URL,
    payload: PAYLOAD, source: PAGE_READ_MAIN_WORLD_SOURCE,
  });
  const result = await runInNewContext(source, {
    window: { location: new URL(PAGE_URL), require }, URL, TextEncoder, Blob,
  }) as PageReadMainWorldResult;
  expect(require).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledExactlyOnceWith({ id: '1598' });
  expect(Object.keys(result).sort()).toEqual(['command', 'correlationId', 'result', 'source']);
  expect(result).toMatchObject({ command: 'savedSearchDefinition', correlationId: 'integrity-114-fixture', source: PAGE_READ_MAIN_WORLD_SOURCE });
  return result;
}

async function expectUnavailable(search: SearchFixture): Promise<void> {
  const response = await read(search);
  expect(response.result.ok).toBe(false);
  expect(Object.keys(response.result).sort()).toEqual(['error', 'ok']);
  expect(isPageReadMainWorldResult(response)).toBe(true);
  expect(validatePageReadBridgeResult('savedSearchDefinition', response.result, PAYLOAD)).toBe(true);
}

async function expectExact(search: SearchFixture, expected: unknown, promiseLoad = false): Promise<void> {
  const response = await read(search, promiseLoad);
  expect(response.result).toEqual({ ok: true, data: expected });
  expect(isPageReadMainWorldResult(response)).toBe(true);
  expect(validatePageReadBridgeResult('savedSearchDefinition', response.result, PAYLOAD)).toBe(true);
  if (!response.result.ok) throw new Error('Expected an available declared projection.');
  expect(validatePageReadData('savedSearchDefinition', response.result.data, PAYLOAD)).toBe(true);
  expect(Object.keys(response.result.data as object).sort()).toEqual(['columns', 'filterExpression', 'id', 'searchType', 'settings']);
}

describe('savedSearchDefinition declared read integrity 114', () => {
  it('preserves genuine empty arrays without turning unavailable data into empty', async () => {
    await expectExact(emptySearch(), { ...emptySearch(), id: '1598' });
  });

  it('preserves all exact optional column strings, empty strings, settings and JSON filter values', async () => {
    const column = Object.fromEntries(columnKeys.map(key => [key, key === 'label' || key === 'formula' ? '' : 'Exact_' + key]));
    const filterExpression = [null, false, true, 0, -12.5, 'exact', ['name', 'is', 'value'], { name: 'name', isnot: false, values: [0, null, ''] }];
    const settings = [{ name: 'consolidationtype', value: '' }, { name: 'setting_2', value: 'Exact value' }];
    const search = { ...emptySearch(), columns: [column], settings, filterExpression };
    await expectExact(search, { ...search, id: '1598' }, true);
  });

  it('accepts genuine column instances without a serializer and optional null/undefined absence', async () => {
    class Column {
      get name() { return 'entityid'; }
      join = null;
      label = undefined;
      formula = '';
    }
    await expectExact({ ...emptySearch(), columns: [new Column()] }, {
      ...emptySearch(), columns: [{ name: 'entityid', formula: '' }], id: '1598',
    });
  });

  it('retains simple string column names exactly without guessing joins', async () => {
    await expectExact({ ...emptySearch(), columns: ['entityid', 'customer.entityid'] }, {
      ...emptySearch(), columns: [{ name: 'entityid' }, { name: 'customer.entityid' }], id: '1598',
    });
  });

  it('uses a successful serializer with its receiver and property fallback for absent keys', async () => {
    const column = { name: 'entityid', join: 'customer', toJSON() { expect(this).toBe(column); return { name: 'serialized_name', label: '' }; } };
    await expectExact({ ...emptySearch(), columns: [column] }, {
      ...emptySearch(), columns: [{ name: 'serialized_name', join: 'customer', label: '' }], id: '1598',
    });
  });

  it('preserves the 500-column, 100-setting and 20,000-character endpoints', async () => {
    const columns = Array.from({ length: 500 }, (_, i) => ({ name: 'field' + i }));
    columns[499] = { name: 'x'.repeat(20_000) };
    const settings = Array.from({ length: 100 }, (_, i) => ({ name: i === 99 ? 'S'.repeat(128) : 'setting' + i, value: i === 99 ? 'V'.repeat(20_000) : 'exact' }));
    const search = { ...emptySearch(), columns, settings, searchType: 'R'.repeat(128) };
    await expectExact(search, { ...search, id: '1598' });
  });

  it('preserves filter item, key-count and key-length endpoints', async () => {
    const object = Object.fromEntries(Array.from({ length: 999 }, (_, i) => ['key' + i, i]));
    object['K'.repeat(512)] = 0;
    const filterExpression = Array.from({ length: 2_000 }, (_, i) => i === 1999 ? object : i);
    const search = { ...emptySearch(), filterExpression };
    await expectExact(search, { ...search, id: '1598' });
  });

  it('preserves the filter JSON character endpoint and depth eight', async () => {
    for (const filterExpression of [['x'.repeat(499_996)], [[[[[[[['depth8']]]]]]]]]) {
      const search = { ...emptySearch(), filterExpression };
      await expectExact(search, { ...search, id: '1598' });
    }
  });

  it.each(['columns', 'settings', 'filterExpression'])('rejects missing, null, non-array and throwing %s reads', async key => {
    for (const value of [undefined, null, {}, '']) await expectUnavailable({ ...emptySearch(), [key]: value });
    const absent = emptySearch(); delete absent[key]; await expectUnavailable(absent);
    await expectUnavailable(Object.defineProperty(emptySearch(), key, { get() { throw new Error('Unreadable ' + key); } }));
  });

  it.each([['columns', 501], ['settings', 101], ['filterExpression', 2001]] as const)('rejects oversized %s without truncation', async (key, length) => {
    const items = Array.from({ length }, (_, i) => key === 'columns' ? { name: 'field' + i } : key === 'settings' ? { name: 'setting' + i, value: 'exact' } : i);
    await expectUnavailable({ ...emptySearch(), [key]: items });
  });

  it.each(['columns', 'settings', 'filterExpression'])('rejects sparse %s and throwing item getters', async key => {
    await expectUnavailable({ ...emptySearch(), [key]: new Array(1) });
    const items = Object.defineProperty([null], '0', { get() { throw new Error('Unreadable item'); } });
    await expectUnavailable({ ...emptySearch(), [key]: items });
  });

  it.each(['columns', 'settings', 'filterExpression'])('rejects %s becoming sparse during a native item read', async key => {
    const item = key === 'columns' ? { name: 'memo' } : key === 'settings' ? { name: 'setting', value: 'exact' } : 0;
    const items = [item, item];
    Object.defineProperty(items, '0', { get() { delete items[1]; return item; } });
    await expectUnavailable({ ...emptySearch(), [key]: items });
  });

  it.each(columnKeys)('rejects oversized, coerced and unreadable column %s instead of omitting it', async key => {
    for (const value of ['x'.repeat(20_001), 0, false, {}, [], () => 'text']) {
      await expectUnavailable({ ...emptySearch(), columns: [{ [key]: value }] });
    }
    await expectUnavailable({ ...emptySearch(), columns: [Object.defineProperty({}, key, { get() { throw new Error('Unreadable column property'); } })] });
  });

  it('rejects invalid columns and oversized string names', async () => {
    for (const column of [null, undefined, 1, false, [], 'x'.repeat(20_001)]) await expectUnavailable({ ...emptySearch(), columns: [column] });
  });

  it('rejects a throwing serializer or serializer getter rather than falling back', async () => {
    await expectUnavailable({ ...emptySearch(), columns: [{ name: 'entityid', toJSON() { throw new Error('Serializer failed'); } }] });
    await expectUnavailable({ ...emptySearch(), columns: [Object.defineProperty({ name: 'entityid' }, 'toJSON', { get() { throw new Error('Serializer getter failed'); } })] });
  });

  it('rejects unusable serializer results and invalid present serializers', async () => {
    for (const raw of [null, undefined, [], '', 1, false]) await expectUnavailable({ ...emptySearch(), columns: [{ name: 'entityid', toJSON: () => raw }] });
    for (const toJSON of [null, '', {}, 1]) await expectUnavailable({ ...emptySearch(), columns: [{ name: 'entityid', toJSON }] });
    await expectUnavailable({ ...emptySearch(), columns: [{ name: 'entityid', toJSON: () => ({ formula: 'x'.repeat(20_001) }) }] });
  });

  it('rejects string settings whose value mapping is unavailable', async () => {
    await expectUnavailable({ ...emptySearch(), settings: ['consolidationtype'] });
  });

  it('rejects malformed setting names and values without dropping or coercing them', async () => {
    for (const name of ['', 'N'.repeat(129), 'bad name', null, undefined, 0, false, {}]) await expectUnavailable({ ...emptySearch(), settings: [{ name, value: 'exact' }] });
    for (const value of ['V'.repeat(20_001), null, undefined, 0, false, {}, []]) await expectUnavailable({ ...emptySearch(), settings: [{ name: 'setting', value }] });
    for (const setting of [null, undefined, 1, false, []]) await expectUnavailable({ ...emptySearch(), settings: [setting] });
    for (const key of ['name', 'value']) await expectUnavailable({ ...emptySearch(), settings: [Object.defineProperty({ name: 'setting', value: 'exact' }, key, { get() { throw new Error('Unreadable setting'); } })] });
  });

  it('rejects invalid native searchType rather than certifying the requested fallback', async () => {
    for (const searchType of ['', undefined, null, 'R'.repeat(129), 'bad/type', 0, false, {}]) await expectUnavailable({ ...emptySearch(), searchType });
    const absent = emptySearch(); delete absent.searchType; await expectUnavailable(absent);
    await expectUnavailable(Object.defineProperty(emptySearch(), 'searchType', { get() { throw new Error('Unreadable type'); } }));
  });

  it('rejects unsupported filter values instead of normalizing them to null', async () => {
    for (const value of [NaN, Infinity, -Infinity, undefined, () => true, Symbol('value'), BigInt(1)]) {
      await expectUnavailable({ ...emptySearch(), filterExpression: [value] });
      await expectUnavailable({ ...emptySearch(), filterExpression: [{ values: [value] }] });
    }
  });

  it('rejects omitted filter keys, excess object keys and unreadable objects', async () => {
    for (const key of ['_excluded', 'bad-key!', 'K'.repeat(513)]) await expectUnavailable({ ...emptySearch(), filterExpression: [{ name: 'memo', [key]: 'must not disappear' }] });
    await expectUnavailable({ ...emptySearch(), filterExpression: [Object.fromEntries(Array.from({ length: 1001 }, (_, i) => ['key' + i, i]))] });
    await expectUnavailable({ ...emptySearch(), filterExpression: [Object.defineProperty({}, 'values', { enumerable: true, get() { throw new Error('Unreadable filter'); } })] });
    await expectUnavailable({ ...emptySearch(), filterExpression: [new Proxy({}, { ownKeys() { throw new Error('Unreadable keys'); } })] });
  });

  it('rejects nested sparse arrays and declared properties omitted by JSON arrays', async () => {
    await expectUnavailable({ ...emptySearch(), filterExpression: [new Array(1)] });
    const withExtra = Object.assign(['name', 'is', 'value'], { extra: 'must not disappear' });
    await expectUnavailable({ ...emptySearch(), filterExpression: [withExtra] });
    await expectUnavailable({ ...emptySearch(), filterExpression: [{ name: 'memo', [Symbol('declared')]: 'must not disappear' }] });
  });

  it('rejects filters beyond JSON size or nesting limits and cycles', async () => {
    await expectUnavailable({ ...emptySearch(), filterExpression: ['x'.repeat(499_997)] });
    let value: unknown = 'depth9'; for (let i = 0; i < 9; i++) value = [value];
    await expectUnavailable({ ...emptySearch(), filterExpression: value });
    const cycle: unknown[] = []; cycle.push(cycle);
    await expectUnavailable({ ...emptySearch(), filterExpression: cycle });
  });

  it('rejects a declared projection exceeding the existing typed-result byte boundary', async () => {
    const column = Object.fromEntries(columnKeys.map(key => [key, '界'.repeat(20_000)]));
    const valid = { ...emptySearch(), columns: Array.from({ length: 9 }, () => column) };
    await expectExact(valid, { ...valid, id: '1598' });
    await expectUnavailable({ ...emptySearch(), columns: Array.from({ length: 10 }, () => column) });
  });
});
