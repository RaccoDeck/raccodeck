// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  entry,
  generateSuiteQlJoinQuery,
  NETSUITE_ERD_TABLES,
} from '../src/modules/erd-schema-visualizer/module.entry';
import { erdSchemaVisualizerManifest } from '../src/modules/erd-schema-visualizer/module.manifest';

const PAGE_FIXTURES = ['recent-modules-classic.html', 'recent-modules-redwood.html'].map(
  (name) => [name, readFileSync(join('tests', 'fixtures', name), 'utf8')] as const,
);

describe('erd-schema-visualizer module', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('declares shell-agnostic support across all NetSuite interfaces', () => {
    expect(erdSchemaVisualizerManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
    expect(erdSchemaVisualizerManifest.requiredUiCapabilities).toEqual(['overlay-host']);
  });

  it('contains core NetSuite SuiteQL tables and foreign key relationships', () => {
    expect(erdSchemaVisualizerManifest.defaultEnabled).toBe(false);
    expect(NETSUITE_ERD_TABLES.length).toBeGreaterThanOrEqual(8);

    const tranTable = NETSUITE_ERD_TABLES.find((t) => t.name === 'transaction');
    expect(tranTable).toBeDefined();

    const tranLineTable = NETSUITE_ERD_TABLES.find((t) => t.name === 'transactionLine');
    expect(tranLineTable).toBeDefined();

    const fkToTran = tranLineTable?.fields.find((f) => f.fkTarget?.table === 'transaction');
    expect(fkToTran).toBeDefined();
  });

  it('generates accurate SuiteQL JOIN queries between related tables', () => {
    const query = generateSuiteQlJoinQuery('transaction', 'transactionLine');
    expect(query).toContain('FROM transaction');
    expect(query).toContain('JOIN transactionLine');
    expect(query).toContain('ON');

    const accountingJoin = generateSuiteQlJoinQuery(
      'transactionAccountingLine',
      'transactionLine',
    );
    expect(accountingJoin).toContain('tl.transaction = tal.transaction');
    expect(accountingJoin).toContain('tl.linesequencenumber = tal.transactionline');

    const unreviewed = generateSuiteQlJoinQuery('account', 'subsidiary');
    expect(unreviewed).toContain('No reviewed direct relationship');
    expect(unreviewed).not.toContain('JOIN subsidiary');
    expect(unreviewed).not.toContain('1=1');
  });

  it('renders interactive visualizer panel with cards and query preview', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const helpers = {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    };

    entry.renderPanel?.(container, {
      url: window.location.href,
      settings: {},
    }, helpers);

    const panel = container.querySelector('[data-testid="erd-schema-visualizer-panel"]');
    expect(panel).not.toBeNull();

    const searchInput = container.querySelector('[data-testid="erd-search-input"]') as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    const queryTextarea = container.querySelector('[data-testid="erd-query-textarea"]') as HTMLTextAreaElement;
    expect(queryTextarea.value).toContain('SELECT');

    const copyBtn = container.querySelector('[data-testid="erd-copy-query-btn"]') as HTMLButtonElement;
    expect(copyBtn).not.toBeNull();

    const transactionCard = container.querySelector(
      '[data-testid="erd-table-card-transaction"]',
    );
    expect(transactionCard?.tagName).toBe('BUTTON');

    const scratchpadBtn = container.querySelector(
      '[data-testid="erd-open-scratchpad-btn"]',
    ) as HTMLButtonElement;
    scratchpadBtn.click();
    expect(helpers.openFeature).toHaveBeenCalledWith('suiteql-scratchpad-readonly', {
      panelInput: { query: queryTextarea.value },
    });
  });

  it('renders exclusively in a Next-style panel owner document', () => {
    document.documentElement.innerHTML = '<head></head><body data-page-theme="next"><iframe id="panel"></iframe></body>';
    const panelDocument = document.querySelector<HTMLIFrameElement>('#panel')!.contentDocument!;
    const container = panelDocument.createElement('section');
    panelDocument.body.append(container);

    entry.renderPanel?.(container, { url: 'https://td3050000.app.netsuite.com/next/sales-order/6606' }, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });

    expect(panelDocument.querySelector('[data-testid="erd-schema-visualizer-panel"]')).toBeTruthy();
    expect(document.querySelector('[data-testid="erd-schema-visualizer-panel"]')).toBeNull();
  });

  it.each(PAGE_FIXTURES)('renders without mutating the host shell in %s', (_name, html) => {
    document.body.innerHTML = html;
    const originalGlLink = document.querySelector('[data-fixture="gl-impact"]');
    const container = document.createElement('div');
    document.body.appendChild(container);
    entry.renderPanel?.(container, { url: window.location.href, settings: {} }, {
      close: vi.fn(),
      openFeature: vi.fn().mockResolvedValue(undefined),
      setBusy: vi.fn(),
      setStatus: vi.fn(),
    });
    expect(container.querySelector('[data-testid="erd-schema-visualizer-panel"]')).not.toBeNull();
    expect(document.querySelector('[data-fixture="gl-impact"]')).toBe(originalGlLink);
  });
});
