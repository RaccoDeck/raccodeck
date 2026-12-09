import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'netsuite-powertoys-test',
  },
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));

import {
  COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
  COLLECTION_STORAGE_MUTATION_SOURCE,
} from '../src/core/messaging/collection-storage-mutations';
import {
  CollectionStorageMutationExecutor,
  runCollectionStorageMutationInBackground,
} from '../src/core/storage/collection-storage-background';
import {
  RECENT_NETSUITE_PAGES_STORAGE_KEY,
  normalizeStoredRecentNetSuitePages,
  type RecentNetSuitePageEntry,
} from '../src/modules/recent-netSuite-pages/recent-pages-schema';
import {
  SUITEQL_HISTORY_LIMIT,
  SUITEQL_HISTORY_STORAGE_MAX_BYTES,
  SUITEQL_HISTORY_STORAGE_KEY,
  SUITEQL_QUERY_MAX_LENGTH,
  SUITEQL_SNIPPET_LIMIT,
  SUITEQL_SNIPPETS_STORAGE_MAX_BYTES,
  SUITEQL_SNIPPETS_STORAGE_KEY,
  SUITEQL_VARIABLE_LIMIT,
  SUITEQL_VARIABLES_STORAGE_KEY,
  createSuiteQlHistoryEntry,
  createSuiteQlSnippetEntry,
  createSuiteQlVariableEntry,
  normalizeStoredSuiteQlHistory,
  normalizeStoredSuiteQlSnippets,
  normalizeStoredSuiteQlVariables,
} from '../src/modules/suiteql-scratchpad-readonly/storage-schema';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createStorage(initial: Record<string, unknown> = {}) {
  let state = clone(initial);
  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (keys === undefined) return clone(state);
      const requested = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(
        requested
          .filter((key) => Object.prototype.hasOwnProperty.call(state, key))
          .map((key) => [key, clone(state[key])]),
      );
    }),
    set: vi.fn(async (updates: Record<string, unknown>) => {
      state = { ...state, ...clone(updates) };
    }),
  };

  return {
    readState: () => clone(state),
    storage,
  };
}

function createRecentPage(
  index: number,
  url = `https://td3050000.app.netsuite.com/app/center/card.nl?visit=${index}`,
): RecentNetSuitePageEntry {
  return {
    accountId: '3050000',
    environment: 'test-drive',
    hostname: 'td3050000.app.netsuite.com',
    lastVisited: new Date(Date.UTC(2026, 6, 1, 0, 0, index)).toISOString(),
    pageType: 'home',
    title: `Home ${index}`,
    uiMode: 'redwood',
    url,
    visits: 1,
  };
}

function request(mutation: Record<string, unknown>): Record<string, unknown> {
  return {
    correlationId: 'activity-collection-test',
    mutation,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
  };
}

function readRecent(harness: ReturnType<typeof createStorage>) {
  return normalizeStoredRecentNetSuitePages(
    harness.readState()[RECENT_NETSUITE_PAGES_STORAGE_KEY],
  );
}

function readHistory(harness: ReturnType<typeof createStorage>) {
  return normalizeStoredSuiteQlHistory(
    harness.readState()[SUITEQL_HISTORY_STORAGE_KEY],
  );
}

function readSnippets(harness: ReturnType<typeof createStorage>) {
  return normalizeStoredSuiteQlSnippets(
    harness.readState()[SUITEQL_SNIPPETS_STORAGE_KEY],
  );
}

function readVariables(harness: ReturnType<typeof createStorage>) {
  return normalizeStoredSuiteQlVariables(
    harness.readState()[SUITEQL_VARIABLES_STORAGE_KEY],
  );
}

describe('activity collection storage mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Recent NetSuite pages', () => {
    it('preserves every concurrent visit increment for the same URL', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const url = 'https://td3050000.app.netsuite.com/app/center/card.nl';

      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          executor.execute({
            entry: createRecentPage(index, url),
            limit: 30,
            type: 'recent-pages.record',
          }),
        ),
      );

      expect(readRecent(harness)).toMatchObject([{ url, visits: 20 }]);
      expect(harness.storage.set).toHaveBeenCalledTimes(20);
    });

    it('preserves distinct concurrent pages and applies the configured limit', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 40 }, (_, index) =>
          executor.execute({
            entry: createRecentPage(index),
            limit: 30,
            type: 'recent-pages.record',
          }),
        ),
      );

      const recent = readRecent(harness);
      expect(recent).toHaveLength(30);
      expect(recent[0].title).toBe('Home 39');
      expect(recent.at(-1)?.title).toBe('Home 10');
    });

    it('honors record then clear and clear then record FIFO order', async () => {
      const firstHarness = createStorage();
      const firstExecutor = new CollectionStorageMutationExecutor(firstHarness.storage);
      await Promise.all([
        firstExecutor.execute({ entry: createRecentPage(1), limit: 30, type: 'recent-pages.record' }),
        firstExecutor.execute({ type: 'recent-pages.clear' }),
      ]);
      expect(readRecent(firstHarness)).toEqual([]);

      const secondHarness = createStorage({
        [RECENT_NETSUITE_PAGES_STORAGE_KEY]: [createRecentPage(0)],
      });
      const secondExecutor = new CollectionStorageMutationExecutor(secondHarness.storage);
      await Promise.all([
        secondExecutor.execute({ type: 'recent-pages.clear' }),
        secondExecutor.execute({ entry: createRecentPage(2), limit: 30, type: 'recent-pages.record' }),
      ]);
      expect(readRecent(secondHarness).map((entry) => entry.title)).toEqual(['Home 2']);
    });

    it.each([
      {
        label: 'non-HTTPS URL',
        entry: { ...createRecentPage(1), url: 'javascript:alert(1)' },
        limit: 30,
      },
      {
        label: 'incoherent hostname',
        entry: { ...createRecentPage(1), hostname: 'evil.example' },
        limit: 30,
      },
      {
        label: 'invalid limit',
        entry: createRecentPage(1),
        limit: 4,
      },
      {
        label: 'unknown page type',
        entry: { ...createRecentPage(1), pageType: 'unknown' },
        limit: 30,
      },
      {
        label: 'account-switcher page type',
        entry: { ...createRecentPage(1), pageType: 'account-switcher' },
        limit: 30,
      },
      {
        label: 'pre-incremented visit count',
        entry: { ...createRecentPage(1), visits: 2 },
        limit: 30,
      },
      {
        label: 'extra field',
        entry: { ...createRecentPage(1), unexpected: true },
        limit: 30,
      },
    ])('rejects a $label before storage access', async ({ entry, limit }) => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      const response = await runCollectionStorageMutationInBackground(
        request({ entry, limit, type: 'recent-pages.record' }),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: false, error: expect.stringMatching(/invalid/i) });
      expect(harness.storage.get).not.toHaveBeenCalled();
      expect(harness.storage.set).not.toHaveBeenCalled();
    });
  });

  describe('SuiteQL scratchpad collections', () => {
    it('preserves 20 concurrent distinct history entries and enforces the cap', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 25 }, (_, index) =>
          executor.execute({
            entry: createSuiteQlHistoryEntry(
              `select ${index} as sequence from customer`,
              index,
              new Date(Date.UTC(2026, 6, 1, 0, 0, index)),
            ),
            type: 'suiteql.history-upsert',
          }),
        ),
      );

      const history = readHistory(harness);
      expect(history).toHaveLength(SUITEQL_HISTORY_LIMIT);
      expect(history[0].query).toContain('24 as sequence');
      expect(history.at(-1)?.query).toContain('5 as sequence');
    });

    it('accepts history queries above the former 500k limit up to the shared bridge limit', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const query = `select '${'x'.repeat(500_100)}' as large_value`;
      const entry = createSuiteQlHistoryEntry(query, 1);

      const response = await runCollectionStorageMutationInBackground(
        request({ entry, type: 'suiteql.history-upsert' }),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: true });
      expect(readHistory(harness)[0].query).toBe(query);
    });

    it('prunes only the oldest history rows to stay within its byte budget', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const payload = 'x'.repeat(900_000);

      for (let index = 0; index < 3; index += 1) {
        await executor.execute({
          entry: createSuiteQlHistoryEntry(
            `select '${payload}' as value_${index}`,
            index,
            new Date(Date.UTC(2026, 6, 1, 0, 0, index)),
          ),
          type: 'suiteql.history-upsert',
        });
      }

      const history = readHistory(harness);
      expect(history.map((entry) => entry.rowCount)).toEqual([2, 1]);
      expect(new TextEncoder().encode(JSON.stringify(history)).byteLength)
        .toBeLessThanOrEqual(SUITEQL_HISTORY_STORAGE_MAX_BYTES);
    });

    it('skips malformed legacy SuiteQL rows and preserves supported fallbacks', async () => {
      const validHistory = createSuiteQlHistoryEntry('select id from customer', 1);
      const validSnippet = createSuiteQlSnippetEntry('select id from customer', 'Customers');
      const validVariable = createSuiteQlVariableEntry('limit', '10');
      const harness = createStorage({
        [SUITEQL_HISTORY_STORAGE_KEY]: [
          null,
          'bad',
          { query: 'delete from legacy_audit' },
          validHistory,
        ],
        [SUITEQL_SNIPPETS_STORAGE_KEY]: [
          undefined,
          42,
          { query: 'select id from legacy_record' },
          validSnippet,
        ],
        [SUITEQL_VARIABLES_STORAGE_KEY]: [
          false,
          null,
          { name: '{{START_DATE}}', value: ' 2026-01-01 ' },
          validVariable,
        ],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        entry: createSuiteQlHistoryEntry('select id from transaction', 2),
        type: 'suiteql.history-upsert',
      });
      await executor.execute({
        entry: createSuiteQlSnippetEntry('select id from transaction', 'Transactions'),
        type: 'suiteql.snippet-upsert',
      });
      await executor.execute({
        entry: createSuiteQlVariableEntry('page_size', '25'),
        type: 'suiteql.variable-upsert',
      });

      const history = readHistory(harness);
      const snippets = readSnippets(harness);
      const variables = readVariables(harness);
      expect(history).toHaveLength(3);
      expect(history.find((entry) => entry.query === 'delete from legacy_audit')).toMatchObject({
        createdAt: '1970-01-01T00:00:00.000Z',
        rowCount: 0,
      });
      expect(snippets).toHaveLength(3);
      expect(snippets.find((entry) => entry.query === 'select id from legacy_record')).toMatchObject({
        createdAt: '1970-01-01T00:00:00.000Z',
        name: 'select id from legacy_record',
      });
      expect(variables).toHaveLength(3);
      expect(variables.find((entry) => entry.name === 'start_date')).toEqual({
        name: 'start_date',
        updatedAt: '1970-01-01T00:00:00.000Z',
        value: '2026-01-01',
      });
    });

    it('deduplicates equivalent history queries using the newest entry', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all([
        executor.execute({
          entry: createSuiteQlHistoryEntry('select id from customer', 1, new Date('2026-07-01T00:00:00.000Z')),
          type: 'suiteql.history-upsert',
        }),
        executor.execute({
          entry: createSuiteQlHistoryEntry(' SELECT   id FROM CUSTOMER ', 7, new Date('2026-07-01T00:01:00.000Z')),
          type: 'suiteql.history-upsert',
        }),
      ]);

      expect(readHistory(harness)).toMatchObject([{ rowCount: 7 }]);
    });

    it('preserves concurrent snippets, deduplicates queries, and enforces the cap', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 35 }, (_, index) =>
          executor.execute({
            entry: createSuiteQlSnippetEntry(
              `select ${index} as sequence from customer`,
              `Snippet ${index}`,
              new Date(Date.UTC(2026, 6, 1, 0, 0, index)),
            ),
            type: 'suiteql.snippet-upsert',
          }),
        ),
      );

      expect(readSnippets(harness)).toHaveLength(SUITEQL_SNIPPET_LIMIT);
      await executor.execute({
        entry: createSuiteQlSnippetEntry(
          ' SELECT   34 AS sequence FROM customer ',
          'Updated snippet',
          new Date('2026-07-01T01:00:00.000Z'),
        ),
        type: 'suiteql.snippet-upsert',
      });
      expect(readSnippets(harness)[0].name).toBe('Updated snippet');
      expect(readSnippets(harness)).toHaveLength(SUITEQL_SNIPPET_LIMIT);
    });

    it('rejects a snippet upsert that would exceed the collection byte budget', async () => {
      const payload = 'x'.repeat(800_000);
      const current = Array.from({ length: 3 }, (_, index) =>
        createSuiteQlSnippetEntry(
          `select '${payload}' as value_${index}`,
          `Large ${index}`,
          new Date(Date.UTC(2026, 6, 1, 0, 0, index)),
        ),
      );
      const harness = createStorage({ [SUITEQL_SNIPPETS_STORAGE_KEY]: current });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(executor.execute({
        entry: createSuiteQlSnippetEntry(
          `select '${payload}' as value_3`,
          'Large 3',
          new Date('2026-07-01T00:01:00.000Z'),
        ),
        type: 'suiteql.snippet-upsert',
      })).rejects.toThrow(/storage budget/i);

      expect(harness.storage.set).not.toHaveBeenCalled();
      expect(readSnippets(harness)).toHaveLength(3);
      expect(new TextEncoder().encode(JSON.stringify(readSnippets(harness))).byteLength)
        .toBeLessThanOrEqual(SUITEQL_SNIPPETS_STORAGE_MAX_BYTES);
    });
    it('removes an exact long legacy snippet id through the strict contract', async () => {
      const longId = `legacy-${'x'.repeat(300)}`;
      const legacy = {
        ...createSuiteQlSnippetEntry('select id from customer', 'Legacy'),
        id: longId,
      };
      const keep = createSuiteQlSnippetEntry('select id from transaction', 'Keep');
      const harness = createStorage({ [SUITEQL_SNIPPETS_STORAGE_KEY]: [legacy, keep] });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      const response = await runCollectionStorageMutationInBackground(
        request({ id: longId, type: 'suiteql.snippet-remove' }),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: true });
      expect(readSnippets(harness).map((entry) => entry.name)).toEqual(['Keep']);
    });

    it('honors snippet upsert/remove and history upsert/clear FIFO order', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const snippet = createSuiteQlSnippetEntry('select id from customer', 'Temporary');

      await Promise.all([
        executor.execute({ entry: snippet, type: 'suiteql.snippet-upsert' }),
        executor.execute({ id: snippet.id, type: 'suiteql.snippet-remove' }),
        executor.execute({
          entry: createSuiteQlHistoryEntry('select id from customer', 1),
          type: 'suiteql.history-upsert',
        }),
        executor.execute({ type: 'suiteql.history-clear' }),
      ]);

      expect(readSnippets(harness)).toEqual([]);
      expect(readHistory(harness)).toEqual([]);
    });

    it('preserves concurrent variables, upserts by normalized name, and enforces the cap', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 25 }, (_, index) =>
          executor.execute({
            entry: createSuiteQlVariableEntry(
              `variable_${index}`,
              String(index),
              new Date(Date.UTC(2026, 6, 1, 0, 0, index)),
            ),
            type: 'suiteql.variable-upsert',
          }),
        ),
      );

      expect(readVariables(harness)).toHaveLength(SUITEQL_VARIABLE_LIMIT);
      await executor.execute({
        entry: createSuiteQlVariableEntry('variable_24', 'updated'),
        type: 'suiteql.variable-upsert',
      });
      expect(readVariables(harness)[0]).toMatchObject({ name: 'variable_24', value: 'updated' });
    });

    it('honors variable clear/upsert and upsert/remove FIFO order', async () => {
      const harness = createStorage({
        [SUITEQL_VARIABLES_STORAGE_KEY]: [createSuiteQlVariableEntry('legacy', '1')],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all([
        executor.execute({ type: 'suiteql.variables-clear' }),
        executor.execute({
          entry: createSuiteQlVariableEntry('after_clear', '2'),
          type: 'suiteql.variable-upsert',
        }),
      ]);
      expect(readVariables(harness).map((entry) => entry.name)).toEqual(['after_clear']);

      await Promise.all([
        executor.execute({
          entry: createSuiteQlVariableEntry('temporary', '3'),
          type: 'suiteql.variable-upsert',
        }),
        executor.execute({ name: 'temporary', type: 'suiteql.variable-remove' }),
      ]);
      expect(readVariables(harness).map((entry) => entry.name)).toEqual(['after_clear']);
    });

    it.each([
      {
        label: 'query above the shared maximum',
        mutation: {
          entry: createSuiteQlHistoryEntry(
            `select ${'x'.repeat(SUITEQL_QUERY_MAX_LENGTH + 1)}`,
            1,
          ),
          type: 'suiteql.history-upsert',
        },
      },
      {
        label: 'unsafe snippet',
        mutation: {
          entry: createSuiteQlSnippetEntry('delete from customer', 'Unsafe'),
          type: 'suiteql.snippet-upsert',
        },
      },
      {
        label: 'non-finite history count',
        mutation: {
          entry: { ...createSuiteQlHistoryEntry('select id from customer', 1), rowCount: Number.POSITIVE_INFINITY },
          type: 'suiteql.history-upsert',
        },
      },
      {
        label: 'non-canonical variable name',
        mutation: {
          entry: { ...createSuiteQlVariableEntry('valid_name', '1'), name: 'UPPERCASE' },
          type: 'suiteql.variable-upsert',
        },
      },
      {
        label: 'extra field',
        mutation: { extra: true, type: 'suiteql.history-clear' },
      },
    ])('rejects an invalid $label before storage access', async ({ mutation }) => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      const response = await runCollectionStorageMutationInBackground(
        request(mutation),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: false, error: expect.stringMatching(/invalid/i) });
      expect(harness.storage.get).not.toHaveBeenCalled();
      expect(harness.storage.set).not.toHaveBeenCalled();
    });
  });
});
