// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-background';
import { installLocalCollectionStorageMutationExecutor } from '../src/core/storage/collection-storage-client';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { LifecycleScope } from '../src/platform/contracts';
import { disposeLocaleRuntime, initializeLocale, setLocalePreference } from '../src/ui/i18n';
import recentNetSuitePagesEntry, {
  buildContextStack,
  cleanPageTitle,
  createRecentNetSuitePageEntry,
  formatJourneyMarkdown,
  normalizeRecentNetSuitePageEntry,
  normalizeRecentNetSuitePages,
  normalizeStoredRecentNetSuitePages,
  type RecentNetSuitePageEntry,
} from '../src/modules/recent-netSuite-pages/module.entry';
import { recentNetSuitePagesManifest } from '../src/modules/recent-netSuite-pages/module.manifest';

const storage = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  get: vi.fn(async (keys?: string | string[]) => {
    const requested = keys === undefined
      ? Object.keys(storage.data)
      : Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(requested.map((key) => [key, storage.data[key]]));
  }),
  set: vi.fn(async (value: Record<string, unknown>) => {
    Object.assign(storage.data, value);
  }),
}));

vi.mock('wxt/browser', () => ({
  browser: {
    storage: {
      local: {
        get: storage.get,
        set: storage.set,
      },
    },
  },
}));

const HOME_URL = 'https://td3050000.app.netsuite.com/app/center/card.nl';
const scopes: LifecycleScope[] = [];
const helpers = { close() {}, async openFeature() {}, setBusy() {}, setStatus() {} };
vi.mock('../src/core/storage/ui-language-preference', () => ({
  readUiLanguagePreference: async () => ({ preference: 'en' }),
  setUiLanguagePreference: async () => undefined,
  subscribeToUiLanguagePreference: () => () => undefined,
}));
let uninstallMutationExecutor: (() => void) | undefined;

function setNetSuiteDocument(title = 'Projects - NetSuite (Example Company)'): void {
  document.title = title;
  document.documentElement.setAttribute('data-page-theme', 'redwood');
  document.body.setAttribute('data-page-theme', 'redwood');
}

describe('recent NetSuite pages', () => {
  beforeEach(() => {
    disposeLocaleRuntime();
    storage.data = {};
    storage.get.mockClear();
    storage.set.mockClear();
    setNetSuiteDocument();
    const executor = new CollectionStorageMutationExecutor({
      get: storage.get,
      set: storage.set,
    });
    uninstallMutationExecutor = installLocalCollectionStorageMutationExecutor(
      (mutation) => executor.execute(mutation),
    );
  });

  afterEach(async () => {
    for (const scope of scopes.splice(0)) await scope.dispose();
    disposeLocaleRuntime();
    uninstallMutationExecutor?.();
    uninstallMutationExecutor = undefined;
    document.body.innerHTML = '';
    document.documentElement.removeAttribute('data-page-theme');
    document.body.removeAttribute('data-page-theme');
  });

  it('creates and normalizes account-scoped recent page entries', () => {
    const first = createRecentNetSuitePageEntry(HOME_URL, 'Home', new Date('2026-05-22T08:00:00Z'), document)!;
    const second = createRecentNetSuitePageEntry(HOME_URL, 'Home', new Date('2026-05-22T08:10:00Z'), document)!;

    expect(first).toMatchObject({
      accountId: 'TD3050000',
      environment: 'test-drive',
      pageType: 'home',
      title: 'Home',
      uiMode: 'redwood',
      visits: 1,
    });
    expect(normalizeRecentNetSuitePages([first], second)).toMatchObject([{ visits: 2, url: HOME_URL }]);
  });

  it('preserves input and focus when switching EN/FR and makes disposed controls inert', async () => {
    await initializeLocale(); const scope = new LifecycleScope(); scopes.push(scope);
    const root = document.createElement('section'); document.body.append(root);
    await recentNetSuitePagesEntry.renderPanel?.(root, { url: HOME_URL, scope }, helpers);
    const input = root.querySelector('input')!; input.value = 'Projects'; input.focus();
    await setLocalePreference('fr');
    expect(root.querySelector('input')).toBe(input); expect(input.value).toBe('Projects'); expect(document.activeElement).toBe(input);
    expect(root.textContent).toContain('Copier les liens récents');
    const copy = Array.from(root.querySelectorAll('button')).find((button) => button.textContent === 'Copier les liens récents')!;
    const writeText = vi.fn(); Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await scope.dispose(); copy.click(); expect(writeText).not.toHaveBeenCalled();
  });

  it('suppresses late storage results after the panel scope ends', async () => {
    const scope = new LifecycleScope(); scopes.push(scope);
    const root = document.createElement('section'); document.body.append(root);
    let finish!: (value: Record<string, unknown>) => void;
    storage.get.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const pending = recentNetSuitePagesEntry.renderPanel?.(root, { url: HOME_URL, scope }, helpers);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await scope.dispose(); finish({}); await pending;
    expect(root.childElementCount).toBe(0);
  });

  it('shows read and clipboard errors without false success', async () => {
    storage.get.mockRejectedValueOnce(new Error('Storage unavailable'));
    const root = document.createElement('section'); document.body.append(root);
    await recentNetSuitePagesEntry.renderPanel?.(root, { url: HOME_URL }, helpers);
    expect(root.textContent).toContain('Could not load recent pages');
    await recentNetSuitePagesEntry.renderPanel?.(root, { url: HOME_URL }, helpers);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => { throw new Error('denied'); }) } });
    const copy = Array.from(root.querySelectorAll('button')).find((button) => button.textContent === 'Copy recent links')!;
    copy.click(); await new Promise((resolve) => setTimeout(resolve, 0));
    expect(root.textContent).toContain('Could not copy these links'); expect(root.textContent).not.toContain('Recent page links copied.');
  });

  it('bounds long NetSuite titles before the strict storage mutation', () => {
    const entry = createRecentNetSuitePageEntry(
      HOME_URL,
      `Long ${'x'.repeat(800)}`,
      new Date('2026-05-22T08:00:00Z'),
      document,
    )!;

    expect(entry.title).toHaveLength(500);
    expect(normalizeRecentNetSuitePageEntry(entry, { strict: true })).toEqual(entry);
  });

  it('does not create entries for unknown or account-switcher pages', () => {
    expect(createRecentNetSuitePageEntry(
      'https://td3050000.app.netsuite.com/',
      'Unknown',
      new Date('2026-05-22T08:00:00Z'),
      document,
    )).toBeUndefined();
    expect(createRecentNetSuitePageEntry(
      'https://td3050000.app.netsuite.com/app/login/secure/myroles/roles.nl',
      'Roles',
      new Date('2026-05-22T08:00:00Z'),
      document,
    )).toBeUndefined();
  });
  it('preserves long legacy display metadata in compatibility mode only', () => {
    const entry = createRecentNetSuitePageEntry(
      HOME_URL,
      'Home',
      new Date('2026-05-22T08:00:00Z'),
      document,
    )!;
    const legacy = {
      ...entry,
      accountId: 'a'.repeat(200),
      title: 'x'.repeat(600),
    };

    expect(normalizeRecentNetSuitePageEntry(legacy)).toEqual(legacy);
    expect(normalizeRecentNetSuitePageEntry(legacy, { strict: true })).toBeUndefined();
  });

  it('normalizes legacy storage without retaining malformed or duplicate rows', () => {
    const first = createRecentNetSuitePageEntry(
      HOME_URL,
      'First',
      new Date('2026-05-22T08:00:00Z'),
      document,
    )!;
    const latest = {
      ...first,
      lastVisited: '2026-05-22T08:10:00.000Z',
      title: 'Latest',
      visits: 4,
    };

    expect(normalizeStoredRecentNetSuitePages([
      first,
      { ...first, visits: 0 },
      latest,
      { title: 'partial legacy row', url: HOME_URL },
    ])).toEqual([latest]);
  });

  it('rejects unsafe and host-incoherent URLs, including in strict mode', () => {
    const entry = createRecentNetSuitePageEntry(
      HOME_URL,
      'Home',
      new Date('2026-05-22T08:00:00Z'),
      document,
    )!;

    expect(normalizeRecentNetSuitePageEntry({
      ...entry,
      url: 'javascript:alert(1)',
    })).toBeUndefined();
    expect(normalizeRecentNetSuitePageEntry({
      ...entry,
      hostname: '123456.app.netsuite.com',
    })).toBeUndefined();
    expect(normalizeRecentNetSuitePageEntry({
      ...entry,
      extra: true,
    }, { strict: true })).toBeUndefined();
    expect(normalizeRecentNetSuitePageEntry(
      Object.assign(Object.create({ inherited: true }), entry),
      { strict: true },
    )).toBeUndefined();
  });

  it('clears the rendered list without immediately re-recording the current page', async () => {
    const existing: RecentNetSuitePageEntry = {
      accountId: '3050000',
      environment: 'test-drive',
      hostname: 'td3050000.app.netsuite.com',
      lastVisited: '2026-05-22T08:00:00.000Z',
      pageType: 'home',
      title: 'Projects - NetSuite (Example Company)',
      uiMode: 'redwood',
      url: HOME_URL,
      visits: 1,
    };
    storage.data.recentNetSuitePages = [existing];
    const container = document.createElement('section');
    document.body.append(container);

    await recentNetSuitePagesEntry.renderPanel?.(container, { url: HOME_URL }, {
      close: () => undefined,
      openFeature: async () => undefined,
      setBusy: () => undefined,
      setStatus: () => undefined,
    });
    const clear = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Clear recent pages');
    expect(clear).toBeTruthy();

    clear!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(container.textContent).toContain('No recent NetSuite pages recorded yet.');
    expect(container.textContent).not.toContain('Copy URL');
    expect(storage.data.recentNetSuitePages).toEqual([]);
  });

  it('records the Next host route and renders the list in the panel document', async () => {
    document.documentElement.innerHTML = `
      <head><title>Sales Order 6606 - NetSuite Next</title></head>
      <body data-page-theme="next"><iframe id="classicIframe"></iframe></body>
    `;
    const contentDocument = document.querySelector<HTMLIFrameElement>('#classicIframe')!.contentDocument!;
    contentDocument.title = 'Embedded Classic title';
    const context = {
      uiAdapter: resolveNetSuiteUiAdapter(document),
      url: 'https://td3050000.app.netsuite.com/next/sales-order/6606',
    };

    await recentNetSuitePagesEntry.onEnable?.(context);

    const recorded = (storage.data.recentNetSuitePages as RecentNetSuitePageEntry[])[0];
    expect(recorded.title).toBe('Sales Order 6606 - NetSuite Next');
    expect(recorded.url).toBe(context.url);

    const panel = contentDocument.createElement('section');
    contentDocument.body.append(panel);
    await recentNetSuitePagesEntry.renderPanel?.(panel, context, {
      close() {},
      async openFeature() {},
      setBusy() {},
      setStatus() {},
    });
    expect(panel.firstElementChild?.ownerDocument).toBe(contentDocument);
    expect(Array.from(panel.querySelectorAll('*')).every((node) => node.ownerDocument === contentDocument)).toBe(true);
    expect(recentNetSuitePagesManifest.uiSupport).toEqual({
      classic: 'needs-uat',
      redwood: 'needs-uat',
      next: 'needs-uat',
    });
    expect(recentNetSuitePagesManifest.requiredUiCapabilities).toEqual(['host-document']);
  });

  it('cleans NetSuite page titles and builds context stack items', () => {
    expect(cleanPageTitle('Acme Corp - Customer - NetSuite (Example Company)')).toBe('Acme Corp - Customer');
    expect(cleanPageTitle('Sales Order 1002 - NetSuite Next')).toBe('Sales Order 1002');
    expect(cleanPageTitle('Item Fulfillment')).toBe('Item Fulfillment');

    const entries: RecentNetSuitePageEntry[] = [
      {
        accountId: '3050000',
        environment: 'test-drive',
        hostname: 'td3050000.app.netsuite.com',
        lastVisited: '2026-05-22T08:00:00.000Z',
        pageType: 'record',
        title: 'Acme Corp - NetSuite (Example Company)',
        uiMode: 'redwood',
        url: 'https://td3050000.app.netsuite.com/app/common/entity/cust.nl?id=10',
        visits: 1,
      },
      {
        accountId: '3050000',
        environment: 'test-drive',
        hostname: 'td3050000.app.netsuite.com',
        lastVisited: '2026-05-22T08:05:00.000Z',
        pageType: 'record',
        title: 'Sales Order #SO-101 - NetSuite (Example Company)',
        uiMode: 'redwood',
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=50',
        visits: 1,
      },
    ];

    const stack = buildContextStack(entries);
    expect(stack).toHaveLength(2);
    expect(stack[0].cleanTitle).toBe('Acme Corp');
    expect(stack[1].cleanTitle).toBe('Sales Order #SO-101');

    const md = formatJourneyMarkdown(entries);
    expect(md).toBe('[Acme Corp](<https://td3050000.app.netsuite.com/app/common/entity/cust.nl?id=10>)\n[Sales Order #SO-101](<https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=50>)');
  });

  it('renders context stack breadcrumb card with SVG icons and filters pages dynamically', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const entries: RecentNetSuitePageEntry[] = [
      {
        accountId: '3050000',
        environment: 'test-drive',
        hostname: 'td3050000.app.netsuite.com',
        lastVisited: '2026-05-22T08:00:00.000Z',
        pageType: 'record',
        title: 'Customer Alpha - NetSuite (Example Company)',
        uiMode: 'redwood',
        url: 'https://td3050000.app.netsuite.com/app/common/entity/cust.nl?id=1',
        visits: 2,
      },
      {
        accountId: '3050000',
        environment: 'test-drive',
        hostname: 'td3050000.app.netsuite.com',
        lastVisited: '2026-05-22T08:10:00.000Z',
        pageType: 'record',
        title: 'Invoice Beta - NetSuite (Example Company)',
        uiMode: 'redwood',
        url: 'https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl?id=2',
        visits: 1,
      },
    ];
    storage.data.recentNetSuitePages = entries;
    const container = document.createElement('section');
    document.body.append(container);
    const setStatus = vi.fn();

    await recentNetSuitePagesEntry.renderPanel?.(container, { url: HOME_URL }, {
      close: () => undefined,
      openFeature: async () => undefined,
      setBusy: () => undefined,
      setStatus,
    });

    // Check Context Stack title & icons
    expect(container.textContent).toContain('stored locally across sessions and accounts');
    expect(container.querySelector('nav')?.getAttribute('aria-label')).toBe('Recent links');

    // Check Copy Journey button
    const copyJourneyBtn = Array.from(container.querySelectorAll('button'))
      .find((btn) => btn.textContent?.includes('Copy recent links'));
    expect(copyJourneyBtn).toBeDefined();
    copyJourneyBtn!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Customer Alpha'));
    expect(setStatus).toHaveBeenCalledWith(expect.objectContaining({ text: 'Recent page links copied.' }));

    // Check search filter input
    const filterInput = container.querySelector<HTMLInputElement>('input[type="search"]');
    expect(filterInput).toBeDefined();

    const articles = Array.from(container.querySelectorAll('article'));
    expect(articles).toHaveLength(3);

    // Simulate search typing "invoice"
    filterInput!.value = 'invoice';
    filterInput!.dispatchEvent(new Event('input'));

    const visibleArticles = articles.filter((a) => !a.hidden);
    expect(visibleArticles).toHaveLength(1);
    expect(visibleArticles[0].textContent).toContain('Invoice Beta');
  });
});
