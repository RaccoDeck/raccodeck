// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { LifecycleScope } from '../src/platform/contracts';
import definition from '../src/modules/suiteql-query-visualizer/module.definition';
import {
  analyzeSuiteQl,
  buildSuiteQlErdGraph,
  ensureSafeLimit,
  extractSuiteQlTablesAndJoins,
  formatSuiteQlQuery,
  hasSafeLimitGuard,
} from '../src/modules/suiteql-query-visualizer/analyzer';
import { renderSuiteQlErdSvg } from '../src/modules/suiteql-query-visualizer/erd-renderer';
import {
  createVisualizerDrawer,
  createVisualizerTrigger,
} from '../src/modules/suiteql-query-visualizer/module.entry';

describe('suiteql-query-visualizer analyzer', () => {
  it('formats raw lowercase SuiteQL and uppercases keywords', () => {
    const raw = 'select id, tranid from transaction where type = \'CustInvc\' order by trandate desc';
    const formatted = formatSuiteQlQuery(raw);

    expect(formatted).toContain('SELECT');
    expect(formatted).toContain('FROM transaction');
    expect(formatted).toContain('WHERE type = \'CustInvc\'');
    expect(formatted).toContain('ORDER BY trandate DESC');
  });

  it('extracts tables and joins accurately', () => {
    const query = `
      SELECT t.id, t.tranid, tl.item
      FROM transaction t
      INNER JOIN transactionline tl ON t.id = tl.transaction
      LEFT OUTER JOIN customer c ON t.entity = c.id
      WHERE t.trandate >= '2026-01-01'
    `;
    const joins = extractSuiteQlTablesAndJoins(query);

    expect(joins).toHaveLength(3);
    expect(joins[0]).toEqual({ type: 'FROM', table: 'TRANSACTION', alias: 'T' });
    expect(joins[1]).toEqual({
      type: 'INNER JOIN',
      table: 'TRANSACTIONLINE',
      alias: 'TL',
      onClause: 'T.ID = TL.TRANSACTION',
    });
    expect(joins[2]).toEqual({
      type: 'LEFT OUTER JOIN',
      table: 'CUSTOMER',
      alias: 'C',
      onClause: 'T.ENTITY = C.ID',
    });
  });

  it('detects missing safe limit and appends FETCH FIRST clause', () => {
    const unbounded = 'SELECT id FROM customer WHERE isinactive = \'F\'';
    expect(hasSafeLimitGuard(unbounded)).toBe(false);

    const guarded = ensureSafeLimit(unbounded, 50);
    expect(hasSafeLimitGuard(guarded)).toBe(true);
    expect(guarded).toContain('FETCH FIRST 50 ROWS ONLY');

    // Should not append if already present
    const alreadyGuarded = ensureSafeLimit(guarded, 100);
    expect(alreadyGuarded).toBe(guarded);
  });

  it('performs full SuiteQL analysis and generates SuiteScript 2.1 snippets', () => {
    const query = 'SELECT id, companyname FROM customer';
    const analysis = analyzeSuiteQl(query);

    expect(analysis.tables).toContain('CUSTOMER');
    expect(analysis.hasSafeLimit).toBe(false);
    expect(analysis.safeQuery).toContain('FETCH FIRST 50 ROWS ONLY');
    expect(analysis.suiteScriptStandard).toContain('query.runSuiteQL');
    expect(analysis.suiteScriptPaged).toContain('query.runSuiteQLPaged');
  });
});

describe('suiteql-query-visualizer UI & lifecycle', () => {
  it('creates trigger button with Redwood SVG icon and handles toggle', () => {
    const doc = document.implementation.createHTMLDocument('NetSuite');
    const trigger = createVisualizerTrigger(doc);
    doc.body.append(trigger);

    expect(trigger.id).toBe('nsp-suiteql-visualizer-trigger');
    expect(trigger.querySelector('svg[data-nsp-icon="database"]')).not.toBeNull();

    // Clicking trigger opens drawer
    trigger.click();
    const drawer = doc.getElementById('nsp-suiteql-visualizer-drawer');
    expect(drawer).not.toBeNull();

    // Clicking trigger again closes drawer
    trigger.click();
    expect(doc.getElementById('nsp-suiteql-visualizer-drawer')).toBeNull();
  });

  it('mounts drawer with actions, textarea, and close button', () => {
    const doc = document.implementation.createHTMLDocument('NetSuite');
    const drawer = createVisualizerDrawer(doc);
    doc.body.append(drawer);

    const textarea = drawer.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();
    expect(textarea.value).toContain('SELECT');

    // Format button works
    textarea.value = 'select id from item';
    const buttons = Array.from(drawer.querySelectorAll('button'));
    const formatBtn = buttons.find((b) => b.textContent?.includes('Format'));
    expect(formatBtn).toBeDefined();
    formatBtn?.click();
    expect(textarea.value).toContain('SELECT');
    expect(textarea.value).toContain('FROM item');

    // Close button removes drawer
    const closeBtn = buttons.find((b) => b.getAttribute('aria-label') === 'Close');
    expect(closeBtn).toBeDefined();
    closeBtn?.click();
    expect(doc.getElementById('nsp-suiteql-visualizer-drawer')).toBeNull();
  });

  it('integrates with Workbench panel and exposes onAction trigger', async () => {
    const entry = await definition.loaders.content!();
    expect(entry.onAction).toBeDefined();

    const doc = document.implementation.createHTMLDocument('NetSuite Host');
    const container = doc.createElement('div');
    entry.renderPanel?.(container, { url: 'https://test.netsuite.com', document: doc } as any, {} as any);

    expect(container.querySelector('textarea')).not.toBeNull();
    expect(container.querySelector('.nsp-suiteql-visualizer-body')).not.toBeNull();
    expect(container.textContent).toContain('Presets:');
  });

  it('builds ERD graph structure and renders SVG diagram with nodes and joins', () => {
    const query = `
      SELECT t.id, t.tranid, tl.item, tl.quantity
      FROM transaction t
      INNER JOIN transactionline tl ON t.id = tl.transaction
    `;
    const graph = buildSuiteQlErdGraph(query);

    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes[0].name).toBe('TRANSACTION');
    expect(graph.nodes[0].isFromRoot).toBe(true);
    expect(graph.nodes[1].name).toBe('TRANSACTIONLINE');
    expect(graph.nodes[1].isFromRoot).toBe(false);

    // Columns extraction & key detection
    const tCols = graph.nodes[0].columns.map((c) => c.name);
    expect(tCols).toContain('id');
    expect(tCols).toContain('tranid');
    const idCol = graph.nodes[0].columns.find((c) => c.name === 'id');
    expect(idCol?.isKey).toBe(true);

    // Relationship extraction
    expect(graph.relationships).toHaveLength(1);
    expect(graph.relationships[0].fromTable).toBe('TRANSACTION');
    expect(graph.relationships[0].toTable).toBe('TRANSACTIONLINE');
    expect(graph.relationships[0].joinType).toBe('INNER JOIN');

    // SVG rendering
    const doc = document.implementation.createHTMLDocument('NetSuite');
    const svgContainer = renderSuiteQlErdSvg(doc, graph);

    expect(svgContainer.className).toBe('nsp-suiteql-erd-container');
    expect(svgContainer.textContent).toContain('Query-derived joins diagram (2 tables, 1 joins)');
    expect(svgContainer.querySelector('svg')).not.toBeNull();
    expect(svgContainer.querySelectorAll('rect').length).toBeGreaterThan(0);
    expect(svgContainer.querySelector('path')).not.toBeNull();
  });
});

