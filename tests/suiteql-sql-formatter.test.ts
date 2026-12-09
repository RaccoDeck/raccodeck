import { describe, expect, it } from 'vitest';
import { formatSuiteQl } from '../src/modules/suiteql-scratchpad-readonly/sql-formatter';

describe('formatSuiteQl', () => {
  it('returns empty string for empty input', () => {
    expect(formatSuiteQl('')).toBe('');
    expect(formatSuiteQl('   ')).toBe('');
  });

  it('formats basic SELECT query with keyword capitalization and indentation', () => {
    const raw = 'select id, name, email from customer where id = 123';
    const formatted = formatSuiteQl(raw);
    expect(formatted).toBe([
      'SELECT',
      '  id,',
      '  name,',
      '  email',
      'FROM customer',
      'WHERE id = 123',
    ].join('\n'));
  });

  it('preserves identifiers containing keyword substrings (e.g. createdfrom, order_type)', () => {
    const raw = 'select t.id, t.createdfrom, t.custbody_order_type from transaction t where t.createdfrom is not null';
    const formatted = formatSuiteQl(raw);
    expect(formatted).toContain('t.createdfrom');
    expect(formatted).toContain('t.custbody_order_type');
    expect(formatted).not.toContain('createdFROM');
    expect(formatted).not.toContain('created FROM');
  });

  it('preserves string literals without modifying their case or contents', () => {
    const raw = "select id from transaction where type = 'CustInvc' and status = 'open select from where'";
    const formatted = formatSuiteQl(raw);
    expect(formatted).toContain("'CustInvc'");
    expect(formatted).toContain("'open select from where'");
  });

  it('preserves line comments and block comments intact', () => {
    const raw = `
      -- this is a line comment with select from
      /* block comment with where */
      select id from customer
    `;
    const formatted = formatSuiteQl(raw);
    expect(formatted).toContain('-- this is a line comment with select from');
    expect(formatted).toContain('/* block comment with where */');
    expect(formatted).toContain('SELECT');
    expect(formatted).toContain('FROM customer');
  });

  it('formats complex queries with JOINs, GROUP BY, ORDER BY, and FETCH FIRST', () => {
    const raw = 'select e.id, count(t.id) as cnt from entity e inner join transaction t on e.id = t.entity where e.isinactive = \'F\' group by e.id order by cnt desc fetch first 10 rows only';
    const formatted = formatSuiteQl(raw);
    expect(formatted).toBe([
      'SELECT',
      '  e.id,',
      '  COUNT(t.id) AS cnt',
      'FROM entity e',
      'INNER JOIN transaction t ON e.id = t.entity',
      'WHERE e.isinactive = \'F\'',
      'GROUP BY e.id',
      'ORDER BY cnt DESC',
      'FETCH FIRST 10 ROWS ONLY',
    ].join('\n'));
  });

  it('handles BUILTIN functions properly', () => {
    const raw = 'select builtin.df(item) as item_name from transactionline';
    const formatted = formatSuiteQl(raw);
    expect(formatted).toContain('BUILTIN.DF(item) AS item_name');
  });
});
