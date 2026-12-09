import { describe, expect, it } from 'vitest';
import {
  generateSuiteScript21MappedQuery,
  generateSuiteScript21PagedQuery,
  generateSuiteScript21Snippet,
} from '../src/modules/suiteql-scratchpad-readonly/suitescript-generator';

describe('suiteql suitescript generator', () => {
  const sampleSql = 'SELECT id, entityid, email FROM customer WHERE isinactive = \'F\' FETCH FIRST 50 ROWS ONLY';

  describe('generateSuiteScript21MappedQuery', () => {
    it('generates an AMD module using N/query and asMappedResults', () => {
      const code = generateSuiteScript21MappedQuery(sampleSql);
      expect(code).toContain('@NApiVersion 2.1');
      expect(code).toContain('@NModuleScope SameAccount');
      expect(code).toContain("define(['N/query'], (query) => {");
      expect(code).toContain('query.runSuiteQL({ query: sql }).asMappedResults()');
      expect(code).toContain('const runSuiteQlQuery = () => {');
      expect(code).toContain('return { runSuiteQlQuery };');
    });

    it('formats the embedded SQL query with uppercase keywords and indentation', () => {
      const code = generateSuiteScript21MappedQuery('select id, name from customer');
      expect(code).toContain('SELECT');
      expect(code).toContain('FROM customer');
    });

    it('escapes template string backticks and interpolations inside SQL literals', () => {
      const sqlWithSpecials = "SELECT id FROM customer WHERE notes = '`value` and ${test}'";
      const code = generateSuiteScript21MappedQuery(sqlWithSpecials);
      expect(code).toContain('\\`value\\`');
      expect(code).toContain('\\${test}');
    });

    it('supports custom function name option', () => {
      const code = generateSuiteScript21MappedQuery(sampleSql, { functionName: 'fetchActiveCustomers' });
      expect(code).toContain('const fetchActiveCustomers = () => {');
      expect(code).toContain('return { fetchActiveCustomers };');
    });
  });

  describe('generateSuiteScript21PagedQuery', () => {
    it('generates an AMD module using query.runSuiteQLPaged and iterator callback', () => {
      const code = generateSuiteScript21PagedQuery(sampleSql, { pageSize: 500 });
      expect(code).toContain('@NApiVersion 2.1');
      expect(code).toContain("query.runSuiteQLPaged({");
      expect(code).toContain('pageSize: 500,');
      expect(code).toContain('pagedData.pageRanges.forEach((pageRange) => {');
      expect(code).toContain('pagedData.fetch({ index: pageRange.index })');
      expect(code).toContain('page.data.asMappedResults()');
      expect(code).toContain('const forEachQueryResult = (callback) => {');
    });
  });

  describe('generateSuiteScript21Snippet', () => {
    it('generates a compact one-liner invocation', () => {
      const snippet = generateSuiteScript21Snippet('select id from item');
      expect(snippet).toContain('query.runSuiteQL({ query: `');
      expect(snippet).toContain('` }).asMappedResults();');
    });
  });
});
