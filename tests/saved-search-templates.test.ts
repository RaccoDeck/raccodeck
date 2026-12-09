import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store: Record<string, unknown> = {};
vi.mock('wxt/browser', () => ({ browser: { storage: { local: { get: vi.fn(async (key: string) => ({ [key]: store[key] })), set: vi.fn(async (value: Record<string, unknown>) => Object.assign(store, value)) } } } }));

import { extractSavedSearchTemplateImport, normalizeSavedSearchTemplate, normalizeSavedSearchTemplates } from '../src/modules/saved-search-exporter/template-schema';
import { getSavedSearchTemplates, importSavedSearchTemplates, removeSavedSearchTemplate, saveSavedSearchTemplate } from '../src/modules/saved-search-exporter/template-storage';
import { buildSavedSearchTemplatesExport } from '../src/modules/saved-search-exporter/module.entry';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';

const model = { id: 'customsearch_demo', searchType: 'customer', criteria: [], columns: [] };
let uninstallCollectionStorageExecutor: (() => void) | undefined;

describe('saved search local templates', () => {
  beforeEach(() => {
    const executor = new CollectionStorageMutationExecutor();
    uninstallCollectionStorageExecutor =
      installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
  });

  afterEach(() => {
    uninstallCollectionStorageExecutor?.();
    uninstallCollectionStorageExecutor = undefined;
  });
  it('rejects malformed and duplicate local templates', () => {
    expect(normalizeSavedSearchTemplates([null, { id: 'a', name: '', createdAt: '2026-01-01', model }, { id: 'a', name: 'One', createdAt: '2026-01-01', model }, { id: 'a', name: 'Two', createdAt: '2026-01-02', model }])).toEqual([{ id: 'a', name: 'One', createdAt: '2026-01-01', searchType: '', model }]);
    expect(normalizeSavedSearchTemplate({ id: 'a', name: 'One', createdAt: '2026-01-01', model })).toEqual({ id: 'a', name: 'One', createdAt: '2026-01-01', searchType: '', model });
  });

  it('saves, replaces, and removes templates locally without a NetSuite request', async () => {
    store.nspSavedSearchTemplates = [];
    await saveSavedSearchTemplate({ id: 'a', name: 'First', createdAt: '2026-01-01', searchType: 'customer', model });
    await saveSavedSearchTemplate({ id: 'a', name: 'Updated', createdAt: '2026-01-02', searchType: 'customer', model });
    expect(await getSavedSearchTemplates()).toMatchObject([{ id: 'a', name: 'Updated' }]);
    expect(await removeSavedSearchTemplate('a')).toEqual([]);
  });
  it('exports only the local template snapshot library as deterministic JSON', () => {
    const template = { id: 'a', name: 'First', createdAt: '2026-01-01', searchType: 'customer', model };
    const artifact = buildSavedSearchTemplatesExport([template], '2026-01-02T00:00:00.000Z');
    expect(artifact).toMatchObject({ filename: expect.stringContaining('saved-search'), mimeType: 'application/json;charset=utf-8' });
    expect(JSON.parse(artifact.content)).toEqual({
      exportedAt: '2026-01-02T00:00:00.000Z',
      format: 'raccodeck-saved-search-templates',
      templates: [template],
      version: 1,
    });
  });
  it.each(['raccodeck-saved-search-templates', 'netsuite-powertoys-saved-search-templates'])('imports valid %s templates and replaces matching ids in the existing library', async (format) => {
    store.nspSavedSearchTemplates = [{ id: 'old', name: 'Old', createdAt: '2026-01-01', searchType: 'customer', model }];
    const payload = { format, version: 1, templates: [
      { id: 'old', name: 'Imported', createdAt: '2026-01-03', searchType: 'customer', model },
      { id: 'new', name: 'New', createdAt: '2026-01-04', searchType: 'case', model },
      { id: '', name: 'Invalid', createdAt: '2026-01-04', model },
    ] };
    expect(extractSavedSearchTemplateImport(payload)).toHaveLength(2);
    expect(await importSavedSearchTemplates(payload)).toHaveLength(2);
    expect(await getSavedSearchTemplates()).toMatchObject([{ id: 'old', name: 'Imported' }, { id: 'new', name: 'New' }]);
    expect(await importSavedSearchTemplates({ templates: [{ id: '' }] })).toEqual([]);
    expect(extractSavedSearchTemplateImport({ ...payload, version: 2 })).toEqual([]);
    expect(extractSavedSearchTemplateImport({ ...payload, templates: [{ ...payload.templates[0], model: {} }] })).toEqual([]);
  });
  it.each(['other-tool-saved-search-templates', 'RaccoDeck-saved-search-templates', 'raccodeck', '', undefined])('rejects an unsupported template format %s without modifying the library', async (format) => {
    const template = { id: 'kept', name: 'Existing', createdAt: '2026-01-01', searchType: 'customer', model };
    store.nspSavedSearchTemplates = [template];
    const payload = { format, version: 1, templates: [{ ...template, id: 'untrusted' }] };
    expect(extractSavedSearchTemplateImport(payload)).toEqual([]);
    expect(await importSavedSearchTemplates(payload)).toEqual([]);
    expect(store.nspSavedSearchTemplates).toEqual([template]);
  });
});
