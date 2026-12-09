// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { buildSuiteQlErdGraph } from '../src/modules/suiteql-query-visualizer/analyzer';
import { renderSuiteQlErdSvg } from '../src/modules/suiteql-query-visualizer/erd-renderer';
it('labels name-derived key candidates and joins as estimates from query text', () => {
  const graph = buildSuiteQlErdGraph('SELECT t.id, tl.item FROM transaction t JOIN transactionline tl ON t.id = tl.transaction');
  const panel = renderSuiteQlErdSvg(document, graph);
  expect(panel.dataset.resultSource).toBe('query-text'); expect(panel.dataset.resultState).toBe('estimated');
  expect(panel.textContent).toContain('not verified schema'); expect(panel.textContent).not.toContain('[PK/FK]');
  expect(panel.querySelector('svg[role="img"]')).not.toBeNull();
});
