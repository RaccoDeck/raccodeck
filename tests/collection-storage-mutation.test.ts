import { beforeEach, describe, expect, it, vi } from 'vitest';

const browserMock = vi.hoisted(() => ({
  runtime: {
    id: 'netsuite-powertoys-test',
    sendMessage: vi.fn(),
  },
  storage: {
    local: {
      get: vi.fn(),
      set: vi.fn(),
    },
  },
}));

vi.mock('wxt/browser', () => ({
  browser: browserMock,
}));

import {
  COLLECTION_STORAGE_MUTATION_MAX_BYTES,
  COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
  COLLECTION_STORAGE_MUTATION_SOURCE,
  createAccountSwitcherDetectedGroupBatches,
  createCollectionStorageMutationRequest,
} from '../src/core/messaging/collection-storage-mutations';
import {
  CollectionStorageMutationExecutor,
  runCollectionStorageMutationInBackground,
} from '../src/core/storage/collection-storage-background';
import { runCollectionStorageMutation } from '../src/core/storage/collection-storage-client';
import {
  COLOR_THEME_LIBRARY_STORAGE_KEY,
  normalizeColorThemeLibrary,
  type CustomColorTheme,
} from '../src/modules/color-theme/theme-library-schema';
import {
  ACCOUNT_SWITCHER_GROUPING_DETECTED_BUCKET_MAX_LENGTH,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_BYTES,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_LABEL_MAX_LENGTH,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX,
  ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY,
  createDefaultAccountSwitcherGroupingConfig,
  mergeDetectedAccountSwitcherGroupingConfig,
  parseAccountSwitcherGroupingConfigJson,
  serializeAccountSwitcherGroupingConfig,
  type AccountSwitcherGroupingDetectedGroup,
} from '../src/modules/account-switcher-grouping/config';
import {
  MAX_SAVED_SEARCH_TEMPLATES,
  SAVED_SEARCH_TEMPLATES_STORAGE_KEY,
  normalizeSavedSearchTemplates,
  type SavedSearchTemplate,
} from '../src/modules/saved-search-exporter/template-schema';
import {
  ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY,
  type RoleAccountSwitcherAccountCatalogEntry,
} from '../src/modules/role-account-switcher/account-catalog';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createStorage(initial: Record<string, unknown> = {}) {
  let state = clone(initial);
  let nextGetError: Error | undefined;
  let nextSetError: Error | undefined;

  const storage = {
    get: vi.fn(async (keys?: string | string[]) => {
      if (nextGetError) {
        const error = nextGetError;
        nextGetError = undefined;
        throw error;
      }
      if (keys === undefined) return clone(state);
      const requestedKeys = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(
        requestedKeys
          .filter((key) => Object.prototype.hasOwnProperty.call(state, key))
          .map((key) => [key, clone(state[key])]),
      );
    }),
    set: vi.fn(async (updates: Record<string, unknown>) => {
      if (nextSetError) {
        const error = nextSetError;
        nextSetError = undefined;
        throw error;
      }
      state = { ...state, ...clone(updates) };
    }),
  };

  return {
    failNextGet(error = new Error('storage read failed')) {
      nextGetError = error;
    },
    failNextSet(error = new Error('storage write failed')) {
      nextSetError = error;
    },
    readState() {
      return clone(state);
    },
    storage,
  };
}

function createTemplate(id: string, name = `Template ${id}`): SavedSearchTemplate {
  return {
    createdAt: `2026-07-${String((Number(id.replace(/\D/g, '')) % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
    id,
    model: {
      columns: [],
      criteria: [],
      id: `customsearch_${id}`,
      searchType: 'customer',
    },
    name,
    searchType: 'customer',
  };
}

function createTheme(
  id: string,
  token = '#112233',
  name = `Theme ${id}`,
): CustomColorTheme {
  return {
    createdAt: '2026-07-01T00:00:00.000Z',
    id,
    name,
    tokens: { bg: token },
    updatedAt: '2026-07-01T00:00:00.000Z',
  };
}

function request(
  mutation: Record<string, unknown>,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    correlationId: 'collection-test-correlation',
    mutation,
    schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
    source: COLLECTION_STORAGE_MUTATION_SOURCE,
    ...overrides,
  };
}

function readTemplates(harness: ReturnType<typeof createStorage>): SavedSearchTemplate[] {
  return normalizeSavedSearchTemplates(
    harness.readState()[SAVED_SEARCH_TEMPLATES_STORAGE_KEY],
  );
}

function readThemes(harness: ReturnType<typeof createStorage>): CustomColorTheme[] {
  return normalizeColorThemeLibrary(
    harness.readState()[COLOR_THEME_LIBRARY_STORAGE_KEY],
  ).customThemes;
}

function readDetectedGrouping(harness: ReturnType<typeof createStorage>) {
  return parseAccountSwitcherGroupingConfigJson(
    harness.readState()[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY],
  );
}

function detectedGroup(
  id: string,
  label = `Account ${id}`,
  labelPriority?: number,
): AccountSwitcherGroupingDetectedGroup {
  return {
    bucket: 'default',
    id,
    label,
    ...(labelPriority === undefined ? {} : { labelPriority }),
  };
}

describe('collection storage mutation broker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Saved Search templates', () => {
    it('upserts a template and replaces a matching id without duplicates', async () => {
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: [
          createTemplate('a', 'Original'),
          createTemplate('b'),
        ],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        template: createTemplate('a', 'Updated'),
        type: 'saved-search.template-upsert',
      });

      expect(readTemplates(harness).map(({ id, name }) => ({ id, name }))).toEqual([
        { id: 'a', name: 'Updated' },
        { id: 'b', name: 'Template b' },
      ]);
    });

    it('removes only the requested template', async () => {
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: [
          createTemplate('a'),
          createTemplate('b'),
        ],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        id: 'a',
        type: 'saved-search.template-remove',
      });

      expect(readTemplates(harness).map((template) => template.id)).toEqual(['b']);
    });

    it('merges imported templates in front and replaces matching ids', async () => {
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: [
          createTemplate('a', 'Old A'),
          createTemplate('b', 'B'),
        ],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        templates: [
          createTemplate('a', 'Imported A'),
          createTemplate('c', 'C'),
        ],
        type: 'saved-search.templates-merge',
      });

      expect(readTemplates(harness).map(({ id, name }) => ({ id, name }))).toEqual([
        { id: 'a', name: 'Imported A' },
        { id: 'c', name: 'C' },
        { id: 'b', name: 'B' },
      ]);
    });

    it('enforces the canonical limit of 30 templates', async () => {
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: Array.from(
          { length: MAX_SAVED_SEARCH_TEMPLATES },
          (_, index) => createTemplate(`existing-${index}`),
        ),
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        templates: Array.from({ length: 5 }, (_, index) =>
          createTemplate(`imported-${index}`),
        ),
        type: 'saved-search.templates-merge',
      });

      const templates = readTemplates(harness);
      expect(templates).toHaveLength(MAX_SAVED_SEARCH_TEMPLATES);
      expect(templates.slice(0, 5).map((template) => template.id)).toEqual([
        'imported-0',
        'imported-1',
        'imported-2',
        'imported-3',
        'imported-4',
      ]);
      expect(templates.map((template) => template.id)).not.toContain('existing-29');
    });

    it('preserves distinct concurrent upserts through the FIFO', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          executor.execute({
            template: createTemplate(`concurrent-${index}`),
            type: 'saved-search.template-upsert',
          }),
        ),
      );

      expect(new Set(readTemplates(harness).map((template) => template.id))).toEqual(
        new Set(Array.from({ length: 20 }, (_, index) => `concurrent-${index}`)),
      );
    });

    it('preserves an import merge concurrent with a distinct upsert', async () => {
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: [createTemplate('existing')],
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all([
        executor.execute({
          templates: [createTemplate('imported')],
          type: 'saved-search.templates-merge',
        }),
        executor.execute({
          template: createTemplate('upserted'),
          type: 'saved-search.template-upsert',
        }),
      ]);

      expect(readTemplates(harness).map((template) => template.id)).toEqual([
        'upserted',
        'imported',
        'existing',
      ]);
    });

    it('refuses to overwrite a library containing malformed legacy entries', async () => {
      const stored = [{ id: '', name: 'Invalid' }, createTemplate('legacy-valid')];
      const harness = createStorage({
        [SAVED_SEARCH_TEMPLATES_STORAGE_KEY]: stored,
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(executor.execute({
        template: createTemplate('new-valid'),
        type: 'saved-search.template-upsert',
      })).rejects.toThrow('Stored template library would lose data during normalization.');

      expect(harness.readState()[SAVED_SEARCH_TEMPLATES_STORAGE_KEY]).toEqual(stored);
      expect(harness.storage.set).not.toHaveBeenCalled();
    });

    it('applies an upsert and remove for the same id in FIFO call order', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all([
        executor.execute({
          template: createTemplate('fifo'),
          type: 'saved-search.template-upsert',
        }),
        executor.execute({
          id: 'fifo',
          type: 'saved-search.template-remove',
        }),
      ]);

      expect(readTemplates(harness)).toEqual([]);
    });
  });

  describe('Color Theme library', () => {
    it('upserts a custom theme at the end and removes it', async () => {
      const harness = createStorage({
        [COLOR_THEME_LIBRARY_STORAGE_KEY]: {
          customThemes: [createTheme('a'), createTheme('b')],
        },
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        theme: createTheme('a', '#abcdef', 'Updated A'),
        type: 'color-theme.theme-upsert',
      });
      expect(readThemes(harness).map(({ id, name }) => ({ id, name }))).toEqual([
        { id: 'b', name: 'Theme b' },
        { id: 'a', name: 'Updated A' },
      ]);

      await executor.execute({
        id: 'a',
        type: 'color-theme.theme-remove',
      });
      expect(readThemes(harness).map((theme) => theme.id)).toEqual(['b']);
    });

    it('merges themes with Map insertion-order semantics', async () => {
      const harness = createStorage({
        [COLOR_THEME_LIBRARY_STORAGE_KEY]: {
          customThemes: [
            createTheme('a', '#111111'),
            createTheme('b', '#222222', 'Old B'),
          ],
        },
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        themes: [
          createTheme('b', '#bbbbbb', 'Imported B'),
          createTheme('c', '#cccccc'),
        ],
        type: 'color-theme.themes-merge',
      });

      const themes = readThemes(harness);
      expect(themes.map((theme) => theme.id)).toEqual(['a', 'b', 'c']);
      expect(themes.find((theme) => theme.id === 'b')).toMatchObject({
        name: 'Imported B',
        tokens: { bg: '#bbbbbb' },
      });
    });


    it('preserves distinct long legacy theme ids during a targeted upsert', async () => {
      const sharedPrefix = `legacy-${'x'.repeat(140)}`;
      const firstLegacyId = `${sharedPrefix}-a`;
      const secondLegacyId = `${sharedPrefix}-b`;
      const harness = createStorage({
        [COLOR_THEME_LIBRARY_STORAGE_KEY]: {
          customThemes: [
            createTheme(firstLegacyId, '#111111'),
            createTheme(secondLegacyId, '#222222'),
          ],
        },
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        theme: createTheme('new-theme'),
        type: 'color-theme.theme-upsert',
      });

      expect(readThemes(harness).map((theme) => theme.id)).toEqual([
        firstLegacyId,
        secondLegacyId,
        'new-theme',
      ]);
    });

    it('removes an exact long legacy theme id through the strict runtime contract', async () => {
      const legacyId = `legacy-${'x'.repeat(180)}`;
      const harness = createStorage({
        [COLOR_THEME_LIBRARY_STORAGE_KEY]: {
          customThemes: [createTheme(legacyId), createTheme('keep')],
        },
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      const response = await runCollectionStorageMutationInBackground(
        request({ id: legacyId, type: 'color-theme.theme-remove' }),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: true });
      expect(readThemes(harness).map((theme) => theme.id)).toEqual(['keep']);
    });

    it('preserves distinct concurrent theme upserts', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          executor.execute({
            theme: createTheme(`theme-${index}`),
            type: 'color-theme.theme-upsert',
          }),
        ),
      );

      expect(readThemes(harness).map((theme) => theme.id)).toEqual(
        Array.from({ length: 20 }, (_, index) => `theme-${index}`),
      );
    });
  });

  describe('detected account grouping', () => {
    it('publishes a canonical captured-account catalog for Options', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const entry: RoleAccountSwitcherAccountCatalogEntry = {
        accountId: '5187280_SB1',
        capturedAt: 100,
        environmentLabel: 'SB1',
        groupKey: 'account-5187280',
        groupLabel: 'Dex Example Integrated Facilities Management',
        originalLabel: 'Dex Example Integrated Facilities Management, a division of Dex Example Group Inc.',
        sortPriority: 2,
      };

      await expect(executor.execute({
        entries: [entry],
        type: 'account-grouping.account-catalog-replace',
      })).resolves.toBeUndefined();

      expect(harness.readState()[ROLE_ACCOUNT_SWITCHER_ACCOUNT_CATALOG_STORAGE_KEY]).toEqual([entry]);
      expect(() => createCollectionStorageMutationRequest({
        entries: [entry],
        type: 'account-grouping.account-catalog-replace',
      })).not.toThrow();
    });

    it('splits 2,001 canonical groups without dropping or reordering any entry', () => {
      const groups = Array.from(
        { length: ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX + 1 },
        (_, index) => detectedGroup(`account-${index}`),
      );

      const batches = createAccountSwitcherDetectedGroupBatches(groups);

      expect(batches).toHaveLength(2);
      expect(batches[0]).toHaveLength(ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX);
      expect(batches.flat()).toEqual(groups);
      for (const batch of batches) {
        expect(() => createCollectionStorageMutationRequest({
          groups: batch,
          type: 'account-grouping.detected-groups-merge',
        })).not.toThrow();
      }
    });

    it('splits and persists a sub-2,000 maximal batch within both byte budgets', async () => {
      const groups = Array.from({ length: 1_999 }, (_, index) => {
        const sequence = index.toString().padStart(4, '0');
        return {
          bucket: 'b'.repeat(ACCOUNT_SWITCHER_GROUPING_DETECTED_BUCKET_MAX_LENGTH),
          id: `a${sequence}${'i'.repeat(251)}`,
          label: 'L'.repeat(ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUP_LABEL_MAX_LENGTH),
          labelPriority: index,
        } satisfies AccountSwitcherGroupingDetectedGroup;
      });
      const oversizedMutation = request({
        groups,
        type: 'account-grouping.detected-groups-merge',
      });
      expect(new TextEncoder().encode(JSON.stringify(oversizedMutation)).byteLength)
        .toBeGreaterThan(COLLECTION_STORAGE_MUTATION_MAX_BYTES);

      const batches = createAccountSwitcherDetectedGroupBatches(groups);

      expect(batches.length).toBeGreaterThan(1);
      expect(batches.flat()).toEqual(groups);
      for (const batch of batches) {
        expect(() => createCollectionStorageMutationRequest({
          groups: batch,
          type: 'account-grouping.detected-groups-merge',
        })).not.toThrow();
      }

      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      for (const batch of batches) {
        await expect(executor.execute({
          groups: batch,
          type: 'account-grouping.detected-groups-merge',
        })).resolves.toBeUndefined();
      }
      const stored = readDetectedGrouping(harness)!;
      expect(new TextEncoder().encode(JSON.stringify(stored)).byteLength)
        .toBeLessThanOrEqual(ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_BYTES);
      expect(stored.roots[groups.at(-1)!.id]).toBe(groups.at(-1)!.label);
    });

    it('preserves 20 concurrent distinct detected groups through the FIFO', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await Promise.all(
        Array.from({ length: 20 }, (_, index) =>
          executor.execute({
            groups: [detectedGroup(`account-${index}`)],
            type: 'account-grouping.detected-groups-merge',
          }),
        ),
      );

      const config = readDetectedGrouping(harness)!;
      expect(Object.keys(config.roots)).toHaveLength(20);
      expect(config.order).toEqual(
        Array.from({ length: 20 }, (_, index) => `account-${index}`),
      );
    });

    it.each([
      [2, 'Sandbox', 0, 'Production'],
      [0, 'Production', 2, 'Sandbox'],
    ])(
      'keeps the best label priority regardless of merge order',
      async (firstPriority, firstLabel, secondPriority, secondLabel) => {
        const harness = createStorage();
        const executor = new CollectionStorageMutationExecutor(harness.storage);

        await Promise.all([
          executor.execute({
            groups: [detectedGroup('account-12345', firstLabel, firstPriority)],
            type: 'account-grouping.detected-groups-merge',
          }),
          executor.execute({
            groups: [detectedGroup('account-12345', secondLabel, secondPriority)],
            type: 'account-grouping.detected-groups-merge',
          }),
        ]);

        const config = readDetectedGrouping(harness)!;
        expect(config.roots['account-12345']).toBe('Production');
        expect(config.rootLabelPriorities['account-12345']).toBe(0);
        expect(config.order).toEqual(['account-12345']);
      },
    );

    it.each(['object', 'json', 'legacy-json'] as const)(
      'preserves custom settings from an existing %s detected config',
      async (format) => {
        const existing = {
          ...createDefaultAccountSwitcherGroupingConfig(),
          bucketAssignments: { 'account-existing': 'core' },
          bucketDisplayModes: { core: 'grouped' as const, default: 'flat' as const },
          bucketOrder: ['core'],
          favorites: ['account-existing'],
          hiddenBuckets: ['other'],
          labels: { core: 'Core accounts' },
          order: ['account-existing'],
          roots: { 'account-existing': 'Existing account' },
        };
        const stored = format === 'object'
          ? existing
          : serializeAccountSwitcherGroupingConfig(
              format === 'legacy-json'
                ? Object.fromEntries(
                    Object.entries(existing).filter(([key]) => key !== 'schemaVersion'),
                  ) as typeof existing
                : existing,
            );
        const harness = createStorage({
          [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: stored,
        });
        const executor = new CollectionStorageMutationExecutor(harness.storage);

        await executor.execute({
          groups: [detectedGroup('account-new', 'New account')],
          type: 'account-grouping.detected-groups-merge',
        });

        const config = readDetectedGrouping(harness)!;
        expect(config).toMatchObject({
          bucketAssignments: { 'account-existing': 'core' },
          bucketDisplayModes: { core: 'grouped', default: 'flat' },
          bucketOrder: ['core'],
          favorites: ['account-existing'],
          hiddenBuckets: ['other'],
          labels: expect.objectContaining({ core: 'Core accounts' }),
          order: ['account-existing', 'account-new'],
          roots: {
            'account-existing': 'Existing account',
            'account-new': 'New account',
          },
        });
      },
    );

    it('does not rewrite a canonical no-op detected merge', async () => {
      const existing = mergeDetectedAccountSwitcherGroupingConfig(
        createDefaultAccountSwitcherGroupingConfig(),
        [detectedGroup('account-12345', 'Production', 0)],
      );
      const harness = createStorage({
        [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: existing,
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await executor.execute({
        groups: [detectedGroup('account-12345', 'Production', 0)],
        type: 'account-grouping.detected-groups-merge',
      });

      expect(harness.storage.set).not.toHaveBeenCalled();
    });

    it('fails closed on a future or malformed stored config', async () => {
      const harness = createStorage({
        [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: {
          roots: { 'account-existing': 'Do not overwrite' },
          schemaVersion: 999,
        },
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(executor.execute({
        groups: [detectedGroup('account-new')],
        type: 'account-grouping.detected-groups-merge',
      })).rejects.toThrow(/invalid/i);

      expect(harness.storage.set).not.toHaveBeenCalled();
      expect(harness.readState()[ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY])
        .toMatchObject({ schemaVersion: 999 });
    });

    it('recovers the FIFO after a detected-config read failure', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      harness.failNextGet();

      await expect(executor.execute({
        groups: [detectedGroup('account-failed')],
        type: 'account-grouping.detected-groups-merge',
      })).rejects.toThrow('storage read failed');
      await expect(executor.execute({
        groups: [detectedGroup('account-recovered')],
        type: 'account-grouping.detected-groups-merge',
      })).resolves.toBeUndefined();

      expect(readDetectedGrouping(harness)?.order).toEqual(['account-recovered']);
      expect(harness.storage.set).toHaveBeenCalledTimes(1);
    });
  });

  describe('detected account grouping storage budget', () => {
    it('preserves a favorite while streaming 2,000 incoming roots through one mutation', async () => {
      const favoriteId = 'favorite-existing';
      const existing = mergeDetectedAccountSwitcherGroupingConfig(
        createDefaultAccountSwitcherGroupingConfig(),
        [detectedGroup(favoriteId, 'Favorite existing')],
      );
      existing.favorites = [favoriteId];
      const harness = createStorage({
        [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: existing,
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(executor.execute({
        groups: Array.from(
          { length: ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS },
          (_, index) => detectedGroup(`incoming-${index}`, `Incoming ${index}`),
        ),
        type: 'account-grouping.detected-groups-merge',
      })).resolves.toBeUndefined();

      const config = readDetectedGrouping(harness)!;
      expect(Object.keys(config.roots)).toHaveLength(
        ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS,
      );
      expect(config.roots[favoriteId]).toBe('Favorite existing');
      expect(config.roots['incoming-0']).toBeUndefined();
      expect(config.roots['incoming-1999']).toBe('Incoming 1999');
    });

    it('evicts the oldest unprotected roots across successive batches', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      for (let batch = 0; batch < 21; batch += 1) {
        await executor.execute({
          groups: Array.from({ length: 100 }, (_, offset) => {
            const index = batch * 100 + offset;
            return detectedGroup(`account-${index}`, `Account ${index}`);
          }),
          type: 'account-grouping.detected-groups-merge',
        });
      }

      const config = readDetectedGrouping(harness)!;
      expect(Object.keys(config.roots)).toHaveLength(
        ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS,
      );
      expect(config.order[0]).toBe('account-100');
      expect(config.order.at(-1)).toBe('account-2099');
      expect(config.roots['account-0']).toBeUndefined();
      expect(config.roots['account-2099']).toBe('Account 2099');
    });

    it('keeps successive long-label batches inside the cumulative UTF-8 budget', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      for (let batch = 0; batch < 12; batch += 1) {
        await executor.execute({
          groups: Array.from({ length: 100 }, (_, offset) => {
            const index = batch * 100 + offset;
            return detectedGroup(
              `large-${index}`,
              `${String(index).padStart(4, '0')}-${'L'.repeat(470)}`,
            );
          }),
          type: 'account-grouping.detected-groups-merge',
        });
      }

      const config = readDetectedGrouping(harness)!;
      const byteLength = new TextEncoder().encode(JSON.stringify(config)).byteLength;
      expect(byteLength).toBeLessThanOrEqual(
        ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_BYTES,
      );
      expect(config.roots['large-1199']).toBeTruthy();
      expect(config.roots['large-0']).toBeUndefined();
    });

    it('rejects atomically when protected roots alone exceed the root budget', async () => {
      const existing = createDefaultAccountSwitcherGroupingConfig();
      for (let index = 0;
        index <= ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS;
        index += 1) {
        const id = `protected-${index}`;
        existing.roots[id] = `Protected ${index}`;
        existing.order.push(id);
        existing.bucketAssignments[id] = 'core';
      }
      const harness = createStorage({
        [ACCOUNT_SWITCHER_GROUPING_DETECTED_STORAGE_KEY]: existing,
      });
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(executor.execute({
        groups: [detectedGroup('account-new', 'New account')],
        type: 'account-grouping.detected-groups-merge',
      })).rejects.toThrow(/storage budget/i);

      expect(harness.storage.set).not.toHaveBeenCalled();
      expect(Object.keys(readDetectedGrouping(harness)!.roots)).toHaveLength(
        ACCOUNT_SWITCHER_GROUPING_DETECTED_CONFIG_MAX_ROOTS + 1,
      );
      expect(readDetectedGrouping(harness)!.roots['account-new']).toBeUndefined();
    });
  });

  describe('FIFO failure recovery', () => {
    it('does not write after a storage read failure and resumes the queue', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      harness.failNextGet();

      await expect(
        executor.execute({
          template: createTemplate('failed'),
          type: 'saved-search.template-upsert',
        }),
      ).rejects.toThrow('storage read failed');
      expect(harness.storage.set).not.toHaveBeenCalled();

      await expect(
        executor.execute({
          template: createTemplate('recovered'),
          type: 'saved-search.template-upsert',
        }),
      ).resolves.toBeUndefined();
      expect(readTemplates(harness).map((template) => template.id)).toEqual([
        'recovered',
      ]);
      expect(harness.storage.set).toHaveBeenCalledTimes(1);
    });

    it('continues processing after a rejected storage write', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      harness.failNextSet();

      const rejected = executor.execute({
        theme: createTheme('failed'),
        type: 'color-theme.theme-upsert',
      });
      const recovered = executor.execute({
        theme: createTheme('recovered'),
        type: 'color-theme.theme-upsert',
      });

      await expect(rejected).rejects.toThrow('storage write failed');
      await expect(recovered).resolves.toBeUndefined();
      expect(readThemes(harness).map((theme) => theme.id)).toEqual(['recovered']);
    });
  });

  describe('runtime contract', () => {
    it('returns a minimal correlated ACK and writes no collection snapshot into it', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const message = request({
        template: createTemplate('ack'),
        type: 'saved-search.template-upsert',
      });

      const response = await runCollectionStorageMutationInBackground(
        message,
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toEqual({
        correlationId: 'collection-test-correlation',
        ok: true,
        schemaVersion: COLLECTION_STORAGE_MUTATION_SCHEMA_VERSION,
        source: COLLECTION_STORAGE_MUTATION_SOURCE,
      });
      expect(response).not.toHaveProperty('templates');
      expect(response).not.toHaveProperty('library');
    });

    it('preserves multiline Saved Search cells across the strict IPC contract', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const template = createTemplate('multiline');
      template.model.criteria = [{
        headers: ['Formula'],
        rows: [['line one\nline two']],
        title: 'Criteria',
      }];

      const response = await runCollectionStorageMutationInBackground(
        request({ template, type: 'saved-search.template-upsert' }),
        { id: browserMock.runtime.id },
        executor,
      );

      expect(response).toMatchObject({ ok: true });
      expect(readTemplates(harness)[0].model.criteria[0].rows[0][0]).toBe(
        'line one\nline two',
      );
    });

    it('round-trips a mutation through the runtime client', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      browserMock.runtime.sendMessage.mockImplementation((message: unknown) =>
        runCollectionStorageMutationInBackground(
          message,
          { id: browserMock.runtime.id },
          executor,
        ),
      );

      await runCollectionStorageMutation({
        theme: createTheme('runtime'),
        type: 'color-theme.theme-upsert',
      });

      expect(browserMock.runtime.sendMessage).toHaveBeenCalledTimes(1);
      expect(readThemes(harness).map((theme) => theme.id)).toEqual(['runtime']);
    });

    it('rejects a foreign extension sender without touching storage', async () => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);
      const message = request({
        template: createTemplate('foreign'),
        type: 'saved-search.template-upsert',
      });

      await expect(
        runCollectionStorageMutationInBackground(
          message,
          { id: 'foreign-extension' },
          executor,
        ),
      ).resolves.toMatchObject({
        correlationId: 'collection-test-correlation',
        error: expect.stringMatching(/not authorized/i),
        ok: false,
      });
      expect(harness.storage.get).not.toHaveBeenCalled();
      expect(harness.storage.set).not.toHaveBeenCalled();
    });

    it.each([
      {
        label: 'source',
        message: request(
          {
            template: createTemplate('wrong-source'),
            type: 'saved-search.template-upsert',
          },
          { source: 'foreign-source' },
        ),
      },
      {
        label: 'operation',
        message: request({ type: 'saved-search.unknown-operation' }),
      },
      {
        label: 'empty detected groups',
        message: request({
          groups: [],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'too many detected groups',
        message: request({
          groups: Array.from(
            { length: ACCOUNT_SWITCHER_GROUPING_DETECTED_GROUPS_PER_MUTATION_MAX + 1 },
            (_, index) => detectedGroup(`account-${index}`),
          ),
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'detected group with an extra key',
        message: request({
          groups: [{ ...detectedGroup('account-1'), extra: true }],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'detected group with an explicit undefined bucket',
        message: request({
          groups: [{ id: 'account-1', label: 'Account 1', bucket: undefined }],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'detected group with an explicit undefined priority',
        message: request({
          groups: [{ id: 'account-1', label: 'Account 1', labelPriority: undefined }],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'detected group with a non-finite priority',
        message: request({
          groups: [detectedGroup('account-1', 'Account 1', Number.POSITIVE_INFINITY)],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'detected group with a dangerous id',
        message: request({
          groups: [detectedGroup('__proto__')],
          type: 'account-grouping.detected-groups-merge',
        }),
      },
      {
        label: 'template payload',
        message: request({
          template: { id: '', name: 'Invalid' },
          type: 'saved-search.template-upsert',
        }),
      },
      {
        label: 'theme payload',
        message: request({
          theme: { id: 'invalid-theme', name: 'Invalid', tokens: { bg: 'red' } },
          type: 'color-theme.theme-upsert',
        }),
      },
      {
        label: 'extra mutation field',
        message: request({
          extra: true,
          id: 'template-a',
          type: 'saved-search.template-remove',
        }),
      },
      {
        label: 'inherited mutation properties',
        message: request(
          Object.assign(
            Object.create({ type: 'saved-search.template-remove' }),
            { id: 'template-a' },
          ) as Record<string, unknown>,
        ),
      },
      {
        label: 'oversized payload',
        message: request({
          template: createTemplate(
            'oversized',
            'x'.repeat(COLLECTION_STORAGE_MUTATION_MAX_BYTES),
          ),
          type: 'saved-search.template-upsert',
        }),
      },
    ])('rejects an invalid $label before storage access', async ({ message }) => {
      const harness = createStorage();
      const executor = new CollectionStorageMutationExecutor(harness.storage);

      await expect(
        runCollectionStorageMutationInBackground(
          message,
          { id: browserMock.runtime.id },
          executor,
        ),
      ).resolves.toMatchObject({
        error: expect.stringMatching(/invalid/i),
        ok: false,
      });
      expect(harness.storage.get).not.toHaveBeenCalled();
      expect(harness.storage.set).not.toHaveBeenCalled();
    });
  });
});
