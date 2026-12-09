// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { buildTableSelectQuery } from '../src/modules/suiteql-schema-explorer-lite/module.entry';
import { renderSuiteQlResults } from '../src/modules/suiteql-scratchpad-readonly/module.entry';

describe('suiteql table interaction and schema query builder', () => {
  describe('buildTableSelectQuery', () => {
    it('generates a formatted SELECT query from table fields', () => {
      const fields = [
        { id: 'id', label: 'Internal ID' },
        { id: 'entityid', label: 'Entity ID' },
        { id: 'companyname', label: 'Company Name' },
      ];
      const sql = buildTableSelectQuery('customer', fields, 10);
      expect(sql).toContain('SELECT');
      expect(sql).toContain('id,\n  entityid,\n  companyname');
      expect(sql).toContain('FROM customer');
      expect(sql).toContain('FETCH FIRST 10 ROWS ONLY');
    });

    it('falls back to selecting id if no fields are provided', () => {
      const sql = buildTableSelectQuery('customrecord_test', []);
      expect(sql).toContain('SELECT\n  id\nFROM customrecord_test');
    });
  });

  describe('renderSuiteQlResults interactive features', () => {
    const rows = [
      { id: '10', name: 'Zebra Corp', balance: '500' },
      { id: '2', name: 'Alpha LLC', balance: '1200' },
      { id: '35', name: 'Beta Ltd', balance: '50' },
    ];

    it('renders elapsed timing in results summary when elapsedMs is provided', () => {
      const container = document.createElement('div');
      renderSuiteQlResults(container, rows, { elapsedMs: 145 });
      expect(container.textContent).toContain('returned in 145ms');
    });

    it('renders Copy SuiteScript 2.1 action button', () => {
      const container = document.createElement('div');
      renderSuiteQlResults(container, rows, { query: 'SELECT id FROM customer' });
      const buttons = Array.from(container.querySelectorAll('button'));
      const suiteScriptBtn = buttons.find((b) => b.textContent?.includes('Copy SuiteScript 2.1'));
      expect(suiteScriptBtn).toBeDefined();
    });

    it('renders live filter input and filters rows dynamically', () => {
      const container = document.createElement('div');
      renderSuiteQlResults(container, rows);

      const filterInput = container.querySelector<HTMLInputElement>('.suiteql-result-filter');
      expect(filterInput).toBeTruthy();

      const previewTable = container.querySelector<HTMLTableElement>('.suiteql-preview');
      expect(previewTable?.querySelectorAll('tbody tr').length).toBe(3);

      // Filter for 'Alpha'
      filterInput!.value = 'Alpha';
      filterInput!.dispatchEvent(new Event('input'));

      expect(previewTable?.querySelectorAll('tbody tr').length).toBe(1);
      expect(previewTable?.textContent).toContain('Alpha LLC');
      expect(previewTable?.textContent).not.toContain('Zebra Corp');

      // Clear filter
      filterInput!.value = '';
      filterInput!.dispatchEvent(new Event('input'));
      expect(previewTable?.querySelectorAll('tbody tr').length).toBe(3);
    });

    it('sorts rows when clicking on a column header (numeric and text sorting)', () => {
      const container = document.createElement('div');
      renderSuiteQlResults(container, rows);

      const previewTable = container.querySelector<HTMLTableElement>('.suiteql-preview');
      const headers = Array.from(previewTable!.querySelectorAll('th'));
      const idHeader = headers.find((th) => th.textContent?.trim() === 'id');
      expect(idHeader).toBeDefined();

      // Click on 'id' header -> sort ascending numerically: 2, 10, 35
      idHeader!.click();
      let renderedRows = Array.from(previewTable!.querySelectorAll('tbody tr'));
      let firstCell = renderedRows[0].querySelector('td')?.textContent;
      expect(firstCell).toBe('2');

      // Click on 'id' header again -> sort descending numerically: 35, 10, 2
      idHeader!.click();
      renderedRows = Array.from(previewTable!.querySelectorAll('tbody tr'));
      firstCell = renderedRows[0].querySelector('td')?.textContent;
      expect(firstCell).toBe('35');

      // Sort by name alphabetically
      const nameHeader = headers.find((th) => th.textContent?.includes('name'));
      nameHeader!.click();
      renderedRows = Array.from(previewTable!.querySelectorAll('tbody tr'));
      const firstNameCell = renderedRows[0].querySelectorAll('td')[1]?.textContent;
      expect(firstNameCell).toBe('Alpha LLC');
    });
  });
});
