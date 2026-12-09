import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store, get, set, sendMessage } = vi.hoisted(() => ({
  store: {} as Record<string, unknown>,
  get: vi.fn(),
  set: vi.fn(),
  sendMessage: vi.fn(),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    runtime: { id: 'saved-search-template-test', sendMessage },
    storage: { local: { get, set } },
  },
}));

import {
  CollectionStorageMutationExecutor,
  runCollectionStorageMutationInBackground,
} from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import {
  getSavedSearchTemplates,
  importSavedSearchTemplates,
  removeSavedSearchTemplate,
  saveSavedSearchTemplate,
  SavedSearchTemplateStorageError,
  type SavedSearchTemplate,
} from '../src/modules/saved-search-exporter/template-storage';

const storageKey = 'nspSavedSearchTemplates';
const template: SavedSearchTemplate = {
  createdAt: '2026-09-12T00:00:00.000Z',
  id: 'customer:review',
  model: { id: 'customsearch_review', searchType: 'customer', criteria: [], columns: [] },
  name: 'Review',
  searchType: 'customer',
};
const importPayload = {
  format: 'raccodeck-saved-search-templates',
  version: 1,
  templates: [template],
};

let uninstallExecutor: (() => void) | undefined;
let executor: CollectionStorageMutationExecutor;

beforeEach(() => {
  for (const key of Object.keys(store)) delete store[key];
  get.mockReset().mockImplementation(async (key: string) => ({ [key]: store[key] }));
  set.mockReset().mockImplementation(async (value: Record<string, unknown>) => {
    Object.assign(store, value);
  });
  sendMessage.mockReset();
  executor = new CollectionStorageMutationExecutor();
  uninstallExecutor = installLocalCollectionStorageMutationExecutor((mutation) => executor.execute(mutation));
});

afterEach(() => {
  uninstallExecutor?.();
  uninstallExecutor = undefined;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Saved Search template storage failures', () => {
  it('rejects an unavailable read with a safe typed error while retaining its cause', async () => {
    const cause = new Error('private storage diagnostic');
    get.mockRejectedValueOnce(cause);

    const error = await getSavedSearchTemplates().catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(SavedSearchTemplateStorageError);
    expect(error).toMatchObject({ code: 'read-failed', mutationStatus: 'not-attempted', cause });
    expect((error as Error).message).not.toContain(cause.message);
    expect(set).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it.each([undefined, []])('keeps successful empty storage distinct from failed storage (%j)', async (value) => {
    store[storageKey] = value;
    await expect(getSavedSearchTemplates()).resolves.toEqual([]);
    expect(get).toHaveBeenCalledExactlyOnceWith(storageKey);
  });

  it('treats a genuinely absent storage key as an empty library', async () => {
    get.mockResolvedValueOnce({});
    await expect(getSavedSearchTemplates()).resolves.toEqual([]);
    expect(set).not.toHaveBeenCalled();
  });

  it('preserves valid historical optional fields and canonicalization without rewriting stored data', async () => {
    const legacy = {
      id: ' legacy ', name: ' Historical ', createdAt: ' 2026-01-01 ',
      model: {
        id: 42, searchType: ' customer ', columns: [],
        criteria: [{ headers: [12, ' Header '], rows: [[false, null, ' Value ']] }],
      },
    };
    store[storageKey] = [legacy];
    await expect(getSavedSearchTemplates()).resolves.toEqual([{
      id: 'legacy', name: 'Historical', createdAt: '2026-01-01', searchType: '',
      model: {
        id: '42', searchType: 'customer', columns: [],
        criteria: [{ title: '', headers: ['12', 'Header'], rows: [['false', '', 'Value']] }],
      },
    }]);
    expect(store[storageKey]).toEqual([legacy]);
    expect(set).not.toHaveBeenCalled();
  });

  const malformedLibraries: Array<[string, unknown]> = [
    ['null', null],
    ['object', {}],
    ['string', 'not a library'],
    ['invalid template', [{ id: 'invalid', name: '' }]],
    ['mixed valid and invalid templates', [template, null]],
    ['duplicate templates', [template, { ...template, name: 'Duplicate' }]],
    ['excess templates', Array.from({ length: 31 }, (_, index) => ({ ...template, id: `stored-${index}` }))],
    ['invalid section', [{ ...template, model: { ...template.model, criteria: [null] } }]],
    ['invalid row', [{ ...template, model: { ...template.model, criteria: [{ title: '', headers: [], rows: [null] }] } }]],
    ['excess headers', [{ ...template, model: { ...template.model, criteria: [{ title: '', headers: Array.from({ length: 51 }, () => 'Header'), rows: [] }] } }]],
    ['excess rows', [{ ...template, model: { ...template.model, criteria: [{ title: '', headers: [], rows: Array.from({ length: 101 }, () => []) }] } }]],
    ['excess cells', [{ ...template, model: { ...template.model, criteria: [{ title: '', headers: [], rows: [Array.from({ length: 51 }, () => 'Cell')] }] } }]],
    ['truncated cell', [{ ...template, model: { ...template.model, criteria: [{ title: '', headers: [], rows: [['c'.repeat(501)]] }] } }]],
    ['truncated name', [{ ...template, name: 'n'.repeat(121) }]],
    ['truncated section title', [{ ...template, model: { ...template.model, criteria: [{ title: 't'.repeat(161), headers: [], rows: [] }] } }]],
    ['truncated model identifier', [{ ...template, model: { ...template.model, id: 's'.repeat(81) } }]],
  ];

  it.each(malformedLibraries)('rejects persisted %s instead of silently exporting a partial or empty library', async (_label, stored) => {
    store[storageKey] = stored;
    await expect(getSavedSearchTemplates()).rejects.toMatchObject({ code: 'read-failed', mutationStatus: 'not-attempted' });
    expect(store[storageKey]).toBe(stored);
    expect(get).toHaveBeenCalledExactlyOnceWith(storageKey);
    expect(set).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('keeps tolerant import normalization separate from strict persisted reads', async () => {
    await expect(importSavedSearchTemplates({ ...importPayload, templates: [null, template, { ...template, name: 'Duplicate' }] })).resolves.toEqual([template]);
    await expect(getSavedSearchTemplates()).resolves.toEqual([template]);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it.each(['save', 'remove'] as const)('retains confirmed %s status if the following read contains malformed data', async (operation) => {
    store[storageKey] = operation === 'save' ? [] : [template];
    get.mockResolvedValueOnce({ [storageKey]: store[storageKey] }).mockResolvedValueOnce({ [storageKey]: [template, null] });
    const pending = operation === 'save' ? saveSavedSearchTemplate(template) : removeSavedSearchTemplate(template.id);
    await expect(pending).rejects.toMatchObject({ code: 'read-failed', mutationStatus: 'confirmed' });
    expect(set).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each(['save', 'remove'] as const)('marks the %s mutation confirmed when only its following read fails', async (operation) => {
    store[storageKey] = operation === 'save' ? [] : [template];
    const cause = new Error('private read-after-write diagnostic');
    get.mockResolvedValueOnce({ [storageKey]: store[storageKey] }).mockRejectedValueOnce(cause);

    const result = operation === 'save'
      ? saveSavedSearchTemplate(template)
      : removeSavedSearchTemplate(template.id);
    await expect(result).rejects.toMatchObject({
      code: 'read-failed',
      mutationStatus: 'confirmed',
      cause,
    });
    expect(store[storageKey]).toEqual(operation === 'save' ? [template] : []);
    expect(set).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it.each(['save', 'remove', 'import'] as const)('preserves a %s mutation failure without a read or retry after rejection', async (operation) => {
    store[storageKey] = [template];
    const cause = new Error('private quota diagnostic');
    set.mockRejectedValueOnce(cause);

    const result = operation === 'save'
      ? saveSavedSearchTemplate({ ...template, name: 'Changed' })
      : operation === 'remove'
        ? removeSavedSearchTemplate(template.id)
        : importSavedSearchTemplates(importPayload);
    const error = await result.catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(SavedSearchTemplateStorageError);
    expect(error).toMatchObject({ code: 'mutation-unconfirmed', mutationStatus: 'unknown', cause });
    expect((error as Error).message).not.toContain(cause.message);
    expect(store[storageKey]).toEqual([template]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('returns the confirmed import subset without adding a fallible acknowledgement read', async () => {
    store[storageKey] = [{ ...template, id: 'existing', name: 'Existing' }];
    await expect(importSavedSearchTemplates(importPayload)).resolves.toEqual([template]);
    expect(store[storageKey]).toHaveLength(2);
    expect(get).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid save input before reading or attempting a mutation', async () => {
    await expect(saveSavedSearchTemplate({ ...template, name: '' })).rejects.toMatchObject({
      code: 'invalid-input', mutationStatus: 'not-attempted',
    });
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it.each(['', '   ', '__proto__', 'constructor', 'prototype', 'unsafe\u0000id'])('rejects invalid removal id %j without reporting successful storage', async (id) => {
    await expect(removeSavedSearchTemplate(id)).rejects.toMatchObject({
      code: 'invalid-input', mutationStatus: 'not-attempted',
    });
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('preserves the no-valid-import result without attempting storage', async () => {
    await expect(importSavedSearchTemplates({ ...importPayload, templates: [{ id: '' }] })).resolves.toEqual([]);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it('uses the existing request byte limit to reject oversized input before dispatch', async () => {
    const oversized = {
      ...template,
      model: {
        ...template.model,
        criteria: [{
          title: '',
          headers: [],
          rows: Array.from({ length: 41 }, () => Array.from({ length: 50 }, () => 'a'.repeat(500))),
        }],
      },
    };
    await expect(importSavedSearchTemplates({ ...importPayload, templates: [oversized] })).rejects.toMatchObject({
      code: 'invalid-input', mutationStatus: 'not-attempted',
    });
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});

describe('Saved Search template storage acknowledgement boundary', () => {
  beforeEach(() => {
    uninstallExecutor?.();
    uninstallExecutor = undefined;
    sendMessage.mockImplementation((request) => runCollectionStorageMutationInBackground(
      request, { id: 'saved-search-template-test' }, executor,
    ));
  });

  it('retains the successful API shapes through the real client and background receiver', async () => {
    await expect(saveSavedSearchTemplate(template)).resolves.toEqual([template]);
    await expect(importSavedSearchTemplates(importPayload)).resolves.toEqual([template]);
    await expect(removeSavedSearchTemplate(template.id)).resolves.toEqual([]);
    expect(sendMessage).toHaveBeenCalledTimes(3);
  });

  it.each(['save', 'remove', 'import'] as const)('refuses %s if storage becomes malformed after the initial library read', async (operation) => {
    store[storageKey] = [template];
    await expect(getSavedSearchTemplates()).resolves.toEqual([template]);
    const corrupted = [template, { id: 'damaged', name: 'Must be preserved' }];
    store[storageKey] = corrupted;

    const pending = operation === 'save'
      ? saveSavedSearchTemplate({ ...template, name: 'Updated' })
      : operation === 'remove'
        ? removeSavedSearchTemplate(template.id)
        : importSavedSearchTemplates(importPayload);
    await expect(pending).rejects.toMatchObject({ code: 'mutation-unconfirmed', mutationStatus: 'unknown' });
    expect(store[storageKey]).toBe(corrupted);
    expect(set).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('accepts a valid historical library at the queued mutation boundary', async () => {
    const legacy = { ...template, id: ' historical ', searchType: undefined };
    store[storageKey] = [legacy];
    await expect(saveSavedSearchTemplate(template)).resolves.toEqual([template, { ...legacy, id: 'historical', searchType: '' }]);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('keeps a receiver rejection unknown with sanitized public text', async () => {
    set.mockRejectedValueOnce(new Error('private receiver diagnostic'));
    const error = await saveSavedSearchTemplate(template).catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      code: 'mutation-unconfirmed',
      mutationStatus: 'unknown',
      cause: { message: 'private receiver diagnostic' },
    });
    expect((error as Error).message).not.toContain('private receiver diagnostic');
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('reports unknown when the acknowledgement is lost after a completed mutation', async () => {
    const cause = new Error('private response channel diagnostic');
    sendMessage.mockImplementationOnce(async (request) => {
      await runCollectionStorageMutationInBackground(request, { id: 'saved-search-template-test' }, executor);
      throw cause;
    });
    await expect(importSavedSearchTemplates(importPayload)).rejects.toMatchObject({
      code: 'mutation-unconfirmed', mutationStatus: 'unknown', cause,
    });
    expect(store[storageKey]).toEqual([template]);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('rejects a mismatched acknowledgement without blindly retrying the completed mutation', async () => {
    sendMessage.mockImplementationOnce(async (request) => ({
      ...await runCollectionStorageMutationInBackground(request, { id: 'saved-search-template-test' }, executor),
      correlationId: 'wrong-correlation',
    }));
    await expect(saveSavedSearchTemplate(template)).rejects.toMatchObject({
      code: 'mutation-unconfirmed', mutationStatus: 'unknown',
    });
    expect(store[storageKey]).toEqual([template]);
    expect(get).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('exposes the real client timeout as unknown without a second dispatch', async () => {
    vi.useFakeTimers();
    sendMessage.mockImplementationOnce(() => new Promise(() => {}));
    const result = expect(removeSavedSearchTemplate(template.id)).rejects.toMatchObject({
      code: 'mutation-unconfirmed',
      mutationStatus: 'unknown',
      cause: { message: 'Collection storage mutation timed out.' },
    });
    await vi.advanceTimersByTimeAsync(10_000);
    await result;
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Saved Search template bounded read lifetime', () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it('ends a never-settling read at eight seconds without retrying or accepting its late result', async () => {
    let complete!: (value: Record<string, unknown>) => void;
    get.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve; }));
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, 'addEventListener');
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    let settled = false;
    const pending = getSavedSearchTemplates(controller.signal).catch((error: unknown) => { settled = true; return error; });

    await vi.advanceTimersByTimeAsync(7_999);
    expect(settled).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    const error = await pending;
    expect(error).toMatchObject({
      code: 'read-failed', mutationStatus: 'not-attempted', cause: { message: 'Template read timed out.' },
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', addListener.mock.calls[0][1]);
    complete({ [storageKey]: [template] });
    await vi.advanceTimersByTimeAsync(0);
    expect(await pending).toBe(error);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('cancels a pending read and removes its timeout and abort listener', async () => {
    get.mockImplementationOnce(() => new Promise(() => {}));
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, 'addEventListener');
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const pending = getSavedSearchTemplates(controller.signal).catch((error: unknown) => error);
    expect(vi.getTimerCount()).toBe(1);
    controller.abort();
    await expect(pending).resolves.toMatchObject({
      code: 'read-failed', mutationStatus: 'not-attempted', cause: { name: 'AbortError' },
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', addListener.mock.calls[0][1]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does not start an already-cancelled read', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(getSavedSearchTemplates(controller.signal)).rejects.toMatchObject({
      code: 'read-failed', mutationStatus: 'not-attempted', cause: { name: 'AbortError' },
    });
    expect(get).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['success', 'rejection', 'synchronous-throw'] as const)('cleans the timer and listener on read %s', async (outcome) => {
    const cause = new Error('read diagnostic');
    if (outcome === 'rejection') get.mockRejectedValueOnce(cause);
    if (outcome === 'synchronous-throw') get.mockImplementationOnce(() => { throw cause; });
    const controller = new AbortController();
    const addListener = vi.spyOn(controller.signal, 'addEventListener');
    const removeListener = vi.spyOn(controller.signal, 'removeEventListener');
    const pending = getSavedSearchTemplates(controller.signal);
    if (outcome === 'success') await expect(pending).resolves.toEqual([]);
    else await expect(pending).rejects.toMatchObject({ code: 'read-failed', mutationStatus: 'not-attempted', cause });
    expect(vi.getTimerCount()).toBe(0);
    expect(removeListener).toHaveBeenCalledWith('abort', addListener.mock.calls[0][1]);
  });

  it.each(['save', 'remove'] as const)('refuses an already-cancelled %s before mutation dispatch', async (operation) => {
    const controller = new AbortController(); controller.abort();
    const pending = operation === 'save'
      ? saveSavedSearchTemplate(template, controller.signal)
      : removeSavedSearchTemplate(template.id, controller.signal);
    await expect(pending).rejects.toMatchObject({ code: 'aborted', mutationStatus: 'not-attempted' });
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['save', 'remove'] as const)('retains confirmed %s status when its following read times out', async (operation) => {
    store[storageKey] = operation === 'save' ? [] : [template];
    get.mockResolvedValueOnce({ [storageKey]: store[storageKey] }).mockImplementationOnce(() => new Promise(() => {}));
    const pending = (operation === 'save' ? saveSavedSearchTemplate(template) : removeSavedSearchTemplate(template.id))
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(0);
    expect(set).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(8_000);
    await expect(pending).resolves.toMatchObject({
      code: 'read-failed', mutationStatus: 'confirmed', cause: { message: 'Template read timed out.' },
    });
    expect(store[storageKey]).toEqual(operation === 'save' ? [template] : []);
    expect(get).toHaveBeenCalledTimes(2);
    expect(set).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['save', 'remove'] as const)('lets dispatched %s settle after cancellation without a subsequent read or retry', async (operation) => {
    store[storageKey] = operation === 'save' ? [] : [template];
    let finishMutation!: () => void;
    const mutation = new Promise<void>((resolve) => { finishMutation = resolve; });
    set.mockImplementationOnce(async (value: Record<string, unknown>) => { await mutation; Object.assign(store, value); });
    const controller = new AbortController();
    let settled = false;
    const pending = (operation === 'save'
      ? saveSavedSearchTemplate(template, controller.signal)
      : removeSavedSearchTemplate(template.id, controller.signal))
      .catch((error: unknown) => { settled = true; return error; });
    await vi.advanceTimersByTimeAsync(0);
    expect(set).toHaveBeenCalledTimes(1);
    controller.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    finishMutation();
    await expect(pending).resolves.toMatchObject({
      code: 'read-failed', mutationStatus: 'confirmed', cause: { name: 'AbortError' },
    });
    expect(store[storageKey]).toEqual(operation === 'save' ? [template] : []);
    expect(get).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
