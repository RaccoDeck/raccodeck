// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const storageState = vi.hoisted(() => ({
  suiteQlScratchpadHistory: [] as unknown[],
  suiteQlScratchpadSnippets: [] as unknown[],
  suiteQlScratchpadVariables: [] as unknown[],
}));

const runReadOnlySuiteQlMock = vi.hoisted(() => vi.fn());

const browserMock = vi.hoisted(() => ({
  storage: {
    local: {
      get: vi.fn(async (keys?: string | string[]) => {
        if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, (storageState as any)[key]]));
        if (typeof keys === 'string') return { [keys]: (storageState as any)[keys] };
        return { ...storageState };
      }),
      set: vi.fn(async (value: Record<string, unknown>) => {
        Object.assign(storageState, value);
      }),
    },
  },
}));

vi.mock('wxt/browser', () => ({ browser: browserMock }));
vi.mock('../src/core/page-bridge/page-bridge', () => ({
  runReadOnlySuiteQl: runReadOnlySuiteQlMock,
}));

import { LifecycleScope } from '../src/core/lifecycle-scope';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';

import suiteQlScratchpadEntry, {
  clearSuiteQlHistory,
  clearSuiteQlSnippets,
  clearSuiteQlVariables,
  createSuiteQlHistoryEntry,
  createSuiteQlSnippetEntry,
  createSuiteQlVariableEntry,
  renderSuiteQlResults,
} from '../src/modules/suiteql-scratchpad-readonly/module.entry';
import { suiteQlScratchpadReadonlyManifest } from '../src/modules/suiteql-scratchpad-readonly/module.manifest';

let uninstallMutationExecutor: (() => void) | undefined;

function flush(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, reject, resolve };
}

describe('SuiteQL Scratchpad privacy controls', () => {
  beforeEach(() => {
    storageState.suiteQlScratchpadHistory = [];
    storageState.suiteQlScratchpadSnippets = [];
    storageState.suiteQlScratchpadVariables = [];
    browserMock.storage.local.get.mockClear();
    browserMock.storage.local.set.mockClear();
    runReadOnlySuiteQlMock.mockReset();
    const executor = new CollectionStorageMutationExecutor(browserMock.storage.local);
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor((mutation) =>
      executor.execute(mutation),
    );
  });

  afterEach(() => {
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = undefined;
  });

  it('clears local SuiteQL query history from storage', async () => {
    storageState.suiteQlScratchpadHistory = [
      createSuiteQlHistoryEntry('select id from customer', 1, new Date('2026-05-01T00:00:00.000Z')),
    ];

    await clearSuiteQlHistory();

    expect(storageState.suiteQlScratchpadHistory).toEqual([]);
  });

  it('declares explicit shell support and lifecycle requirements', () => {
    expect(suiteQlScratchpadReadonlyManifest.uiSupport).toEqual({
      classic: 'supported',
      next: 'needs-uat',
      redwood: 'supported',
    });
    expect(suiteQlScratchpadReadonlyManifest.requiredUiCapabilities).toEqual([
      'overlay-host',
      'route-lifecycle',
    ]);
  });

  it('renders results entirely in the panel owner document', () => {
    document.body.innerHTML = '<iframe id="panel"></iframe>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    renderSuiteQlResults(container, [{ id: 123, entityid: 'Acme' }], {
      query: 'select id, entityid from customer',
      sourceUrl: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    });

    expect(panelDocument.querySelector('.suiteql-preview')).toBeTruthy();
    expect(document.querySelector('.suiteql-preview')).toBeNull();
    expect(Array.from(container.querySelectorAll('*')).every((node) => node.ownerDocument === panelDocument)).toBe(true);
  });

  it('handles delegated panel actions across document realms', async () => {
    storageState.suiteQlScratchpadVariables = [
      createSuiteQlVariableEntry('limit', '9', new Date('2026-05-01T00:00:00.000Z')),
    ];
    document.body.innerHTML = '<iframe id="panel"></iframe>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    await suiteQlScratchpadEntry.renderPanel?.(container, {
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    const loadPattern = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Customer identifiers')!;
    loadPattern.dispatchEvent(new panelDocument.defaultView!.MouseEvent('click', { bubbles: true }));

    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toContain('FETCH FIRST 9 ROWS ONLY');
    expect(document.body.textContent).not.toContain('SuiteQL scratchpad');
  });

  it('renders a clear history action and updates the panel', async () => {
    storageState.suiteQlScratchpadHistory = [
      createSuiteQlHistoryEntry('select id from customer', 1, new Date('2026-05-01T00:00:00.000Z')),
    ];
    const container = document.createElement('div');
    const statuses: unknown[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    const clear = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Clear query history');
    expect(clear).toBeInstanceOf(HTMLButtonElement);
    expect(container.textContent).toContain('select id from customer');

    clear?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(storageState.suiteQlScratchpadHistory).toEqual([]);
    expect(container.textContent).toContain('No local query history yet.');
    expect(statuses.at(-1)).toMatchObject({ text: 'SuiteQL query history cleared.' });
  });

  it('prefills a query from panelInput without executing or adding history', async () => {
    const container = document.createElement('div');
    const queryText = "SELECT * FROM salesorder WHERE id = '1'";

    await suiteQlScratchpadEntry.renderPanel?.(container, {
      panelInput: { query: queryText },
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(container.querySelector<HTMLTextAreaElement>('textarea')?.value).toBe(queryText);
    expect(container.textContent).not.toContain('Running...');
    expect(storageState.suiteQlScratchpadHistory).toEqual([]);
  });

  it('ignores a SuiteQL result and skips history after the panel lifecycle is revoked', async () => {
    const pendingResult = deferred<{
      ok: true;
      data: { columns: string[]; rows: Record<string, unknown>[] };
    }>();
    runReadOnlySuiteQlMock.mockReturnValueOnce(pendingResult.promise);
    const scope = new LifecycleScope();
    const container = document.createElement('div');
    const statuses: unknown[] = [];
    const busyStates: boolean[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, {
      scope,
      url: 'https://td3050000.app.netsuite.com/app/center/card.nl',
    }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn((busy) => busyStates.push(busy)),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    const query = container.querySelector('textarea')!;
    query.value = 'select id from customer';
    const run = Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === 'Run SELECT')!;
    run.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(runReadOnlySuiteQlMock).toHaveBeenCalledWith('select id from customer');
    expect(statuses.at(-1)).toBe('Running SuiteQL...');
    expect(busyStates).toEqual([true]);
    const htmlAtRevocation = container.innerHTML;
    const statusCountAtRevocation = statuses.length;
    const busyCountAtRevocation = busyStates.length;

    await scope.dispose();
    pendingResult.resolve({
      data: { columns: ['id'], rows: [{ id: '123' }] },
      ok: true,
    });
    await flush();
    await flush();

    expect(scope.signal.aborted).toBe(true);
    expect(container.innerHTML).toBe(htmlAtRevocation);
    expect(statuses).toHaveLength(statusCountAtRevocation);
    expect(busyStates).toHaveLength(busyCountAtRevocation);
    expect(storageState.suiteQlScratchpadHistory).toEqual([]);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
  });

  it('clears local SuiteQL snippets from storage', async () => {
    storageState.suiteQlScratchpadSnippets = [
      createSuiteQlSnippetEntry('select id from customer', 'Customer ids', new Date('2026-05-01T00:00:00.000Z')),
    ];

    await clearSuiteQlSnippets();

    expect(storageState.suiteQlScratchpadSnippets).toEqual([]);
  });

  it('saves, loads, and deletes local SuiteQL snippets from the panel', async () => {
    const container = document.createElement('div');
    const statuses: unknown[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    const query = container.querySelector('textarea')!;
    const name = container.querySelector('input[placeholder="Optional snippet name"]') as HTMLInputElement;
    query.value = 'select id, entityid from customer';
    name.value = 'Customer lookup';

    const save = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Save snippet')!;
    save.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(storageState.suiteQlScratchpadSnippets).toHaveLength(1);
    expect((storageState.suiteQlScratchpadSnippets[0] as any).name).toBe('Customer lookup');
    expect(container.textContent).toContain('Customer lookup');
    expect(statuses.at(-1)).toMatchObject({ text: 'SuiteQL snippet saved locally.' });

    query.value = '';
    const load = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Customer lookup')!;
    load.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(query.value).toBe('select id, entityid from customer');

    const remove = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Delete snippet')!;
    remove.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(storageState.suiteQlScratchpadSnippets).toEqual([]);
    expect(container.textContent).toContain('No saved SuiteQL snippets yet.');
    expect(statuses.at(-1)).toMatchObject({ text: 'SuiteQL snippet deleted.' });
  });

  it('reports an atomic snippet storage-budget rejection and restores the save action', async () => {
    const container = document.createElement('div');
    const statuses: unknown[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    uninstallMutationExecutor?.();
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(async () => {
      throw new Error('SuiteQL snippet storage budget would be exceeded.');
    });

    const query = container.querySelector('textarea')!;
    query.value = 'select id from customer';
    const save = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Save snippet')!;
    save.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(statuses.at(-1)).toEqual({
      text: 'SuiteQL snippet storage budget would be exceeded.',
      tone: 'error',
    });
    expect(container.textContent).toContain('SuiteQL snippet storage budget would be exceeded.');
    expect(save.disabled).toBe(false);
    expect(storageState.suiteQlScratchpadSnippets).toEqual([]);
  });

  it('filters unsafe stored snippets before rendering and blocks unsafe saves', async () => {
    storageState.suiteQlScratchpadSnippets = [
      createSuiteQlSnippetEntry('delete from customer', 'Unsafe', new Date('2026-05-01T00:00:00.000Z')),
      createSuiteQlSnippetEntry('select id from customer', 'Safe', new Date('2026-05-02T00:00:00.000Z')),
    ];
    const container = document.createElement('div');
    const statuses: unknown[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    expect(container.textContent).toContain('Safe');
    expect(container.textContent).not.toContain('Unsafe');

    const query = container.querySelector('textarea')!;
    query.value = 'delete from customer';
    const save = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Save snippet')!;
    save.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(statuses.at(-1)).toMatchObject({ text: 'Only one SELECT/WITH statement can be saved as a snippet.' });
    expect(storageState.suiteQlScratchpadSnippets).toHaveLength(2);
  });

  it('stores local variables and applies them to built-in SuiteQL patterns', async () => {
    storageState.suiteQlScratchpadVariables = [
      createSuiteQlVariableEntry('limit', '7', new Date('2026-05-01T00:00:00.000Z')),
    ];
    const container = document.createElement('div');
    const statuses: unknown[] = [];

    await suiteQlScratchpadEntry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/app/center/card.nl' }, {
      close: vi.fn(),
      openFeature: vi.fn(),
      setBusy: vi.fn(),
      setStatus: vi.fn((status) => statuses.push(status)),
    });

    const query = container.querySelector('textarea')!;
    expect(container.textContent).toContain('{{limit}} = 7');

    const loadPattern = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Customer identifiers')!;
    loadPattern.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(query.value).toContain('FETCH FIRST 7 ROWS ONLY');
    expect(statuses.at(-1)).toMatchObject({ text: 'SuiteQL pattern loaded locally.' });

    const name = container.querySelector('input[placeholder="Variable name"]') as HTMLInputElement;
    const value = container.querySelector('input[placeholder="Variable value"]') as HTMLInputElement;
    name.value = 'startDate';
    value.value = '2026-01-01';
    const save = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Save variable')!;
    save.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await flush();

    expect(storageState.suiteQlScratchpadVariables).toHaveLength(2);
    expect(container.textContent).toContain('{{startdate}} = 2026-01-01');
    expect(statuses.at(-1)).toMatchObject({ text: 'SuiteQL variable saved locally.' });

    await clearSuiteQlVariables();
    expect(storageState.suiteQlScratchpadVariables).toEqual([]);
  });
});
