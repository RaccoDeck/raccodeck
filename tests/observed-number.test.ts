import { describe, expect, it } from 'vitest';
import { parseObservedMoney, parseObservedNumber } from '../src/core/utils/observed-number';

describe('observed scalar numbers', () => {
  it.each([
    ['1,234.50', 'en-US', 1234.5],
    ['1,234', 'en', 1234],
    ['1 234,50', 'fr-FR', 1234.5],
    ['1\u00a0234,50', 'fr', 1234.5],
    ['1\u202f234,50', 'fr', 1234.5],
    ['1,234', 'fr', 1.234],
    ['0', undefined, 0],
    [0, undefined, 0],
    ['0,00', 'fr', 0],
    ['0.00', 'en', 0],
    ['-12.5', undefined, -12.5],
    ['12,5', undefined, 12.5],
  ] as const)('parses the complete value %s in %s', (raw, locale, expected) => {
    expect(parseObservedNumber(raw, locale)).toBe(expected);
  });

  it.each([
    undefined, null, '', ' ', NaN, Infinity, -Infinity, 'Infinity',
    '12 widgets', '12.5junk', '12-3', '--1', '1.2.3', '1,234', '1.234',
    '1,500.00', '1.500,00', '$12.50', 'USD 12.50',
  ])('keeps absent, invalid or ambiguous %s unknown', (raw) => {
    expect(parseObservedNumber(raw)).toBeUndefined();
  });

  it.each([
    ['1,23', 'en'], ['1.234,50', 'fr'], ['1,234.50', 'fr'],
    ['1 23,50', 'fr'], ['1 234.50', 'en'], ['1,234.50tail', 'en'],
  ])('rejects incomplete or mismatched locale syntax %s / %s', (raw, locale) => {
    expect(parseObservedNumber(raw, locale)).toBeUndefined();
  });
});

describe('bounded observed money syntax', () => {
  it.each([
    ['$1,234.50', 'en', 1234.5], ['USD 1,234.50', 'en-US', 1234.5],
    ['1 234,50 €', 'fr-FR', 1234.5], ['EUR 1\u202f234,50', 'fr', 1234.5],
    ['($1,234.50)', 'en', -1234.5], ['(1\u00a0234,50 EUR)', 'fr', -1234.5],
    ['-1 234,50 €', 'fr', -1234.5], ['0.00 USD', 'en', 0], [0, undefined, 0],
    ['-$1,234.50', 'en', -1234.5], ['-EUR 1 234,50', 'fr', -1234.5],
  ] as const)('parses complete monetary %s in %s', (raw, locale, expected) => {
    expect(parseObservedMoney(raw, locale)).toBe(expected);
  });
  it.each([null, undefined, NaN, Infinity, '-Infinity', '', '1,234', '$1,234', 'amount 12', '$12.50tail', '$USD12', 'USD12EUR', '(12', '12)', '(-12)', '(+12)', '$1,500.00'])('retains unknown or malformed %s', (raw) => {
    expect(parseObservedMoney(raw)).toBeUndefined();
  });
});
