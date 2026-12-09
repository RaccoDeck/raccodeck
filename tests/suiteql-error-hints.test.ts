import { describe, expect, it } from 'vitest';
import { getSuiteQlErrorHint } from '../src/modules/suiteql-scratchpad-readonly/error-hints';

describe('getSuiteQlErrorHint', () => {
  it('identifies unexposed transaction fields when UNEXPECTED_ERROR occurs', () => {
    const error = 'An unexpected error occurred: UNEXPECTED_ERROR';
    const query = 'SELECT subsidiary, createdfrom FROM transaction';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('transactionline');
    expect(hint).toContain('mainline');
  });

  it('identifies invalid or unsupported search when BUILTIN.DF is used on standard non-list fields', () => {
    const error = 'Failed to execute query: invalid or unsupported search';
    const query = 'SELECT BUILTIN.DF(memo) FROM transaction';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('BUILTIN.DF');
  });

  it('suggests checking custom field prefixes when unknown identifier occurs', () => {
    const error = 'Field custbody_my_field is an unknown identifier';
    const query = 'SELECT custbody_my_field FROM transaction';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('custom field');
  });

  it('hints that SuiteQL uses FETCH FIRST ... ROWS ONLY instead of LIMIT', () => {
    const error = 'Syntax error near LIMIT';
    const query = 'SELECT id FROM customer LIMIT 10';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('FETCH FIRST');
  });

  it('hints that SuiteQL uses ROWNUM pagination instead of OFFSET', () => {
    const error = 'Syntax error near OFFSET';
    const query = 'SELECT id FROM customer OFFSET 10';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('ROWNUM');
  });

  it('returns generic hint for general syntax error', () => {
    const error = 'SQL parse error: syntax error encountered';
    const query = 'SELECT FROM customer';
    const hint = getSuiteQlErrorHint(error, query);
    expect(hint).toBeTruthy();
    expect(hint).toContain('syntax');
  });

  it('returns null when no pattern matches and error is empty', () => {
    expect(getSuiteQlErrorHint('', 'SELECT 1')).toBeNull();
  });
});
