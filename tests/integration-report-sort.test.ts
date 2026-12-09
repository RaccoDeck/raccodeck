import { describe, expect, it } from 'vitest';
import type { IntegrationLogColumn, IntegrationLogRow } from '../src/modules/integration-log-reporting/report-reader';
import { sortIntegrationLogRows, type IntegrationLogSortDirection } from '../src/modules/integration-log-reporting/report-sort';

const timestamp = { key: 'timestamp', label: 'Timestamp' };
function rows(values: string[], column: IntegrationLogColumn = timestamp): IntegrationLogRow[] {
  return values.map((value, index) => ({
    id: String(index), type: 'MCP', time: '', duration: null, status: '', user: '', httpStatus: '',
    url: '', method: '', name: '', resource: '', fields: [{ ...column, value }],
  }));
}
function sorted(values: string[], column = timestamp, direction: IntegrationLogSortDirection = 'ascending', dateFormat?: string): string[] {
  return sortIntegrationLogRows(rows(values, column), column, direction, { dateFormat }).map((row) => row.fields![0].value);
}

describe('integration report local row sorting', () => {
  it('sorts natural text and preserves case-insensitive ties in both directions', () => {
    const column = { key: 'tool-name', label: 'Tool name' };
    const values = ['Tool 10', 'tool 2', 'Tool 2', 'Tool 1'];
    expect(sorted(values, column)).toEqual(['Tool 1', 'tool 2', 'Tool 2', 'Tool 10']);
    expect(sorted(values, column, 'descending')).toEqual(['Tool 10', 'tool 2', 'Tool 2', 'Tool 1']);
  });

  it.each(['ascending', 'descending'] as const)('keeps blank and missing native values last for %s', (direction) => {
    const source = rows(['', '2', '   ', '10']);
    source.push({ ...source[0], id: 'missing', fields: [{ key: 'other', label: 'Other', value: '1' }] });
    expect(sortIntegrationLogRows(source, timestamp, direction).map((row) => row.id))
      .toEqual(direction === 'ascending' ? ['1', '3', '0', '2', 'missing'] : ['3', '1', '0', '2', 'missing']);
  });

  it('does not mutate the array, rows or field values', () => {
    const source = rows(['10', '2']);
    const snapshot = structuredClone(source);
    source.forEach((row) => { Object.freeze(row.fields![0]); Object.freeze(row.fields); Object.freeze(row); });
    Object.freeze(source);
    const result = sortIntegrationLogRows(source, timestamp, 'ascending');
    expect(result).not.toBe(source);
    expect(result[0]).toBe(source[1]);
    expect(source).toEqual(snapshot);
  });

  it('sorts durations as numbers including decimal commas and keeps equivalent values stable', () => {
    const column = { key: 'duration', label: 'Duration' };
    expect(sorted(['10', '2,5', '0', '-1', '2.50'], column)).toEqual(['-1', '0', '2,5', '2.50', '10']);
    expect(sorted(['1 s', '200 ms', '2 min', '1000 ms'], column)).toEqual(['200 ms', '1 s', '1000 ms', '2 min']);
    expect(sorted(['500', '1 s', '20'], { key: 'duration', label: 'Duration (ms)' })).toEqual(['20', '500', '1 s']);
  });

  it('sorts HTTP status and grouped counts numerically', () => {
    expect(sorted(['500', '99', '200'], { key: 'http-response', label: 'HTTP Response' })).toEqual(['99', '200', '500']);
    expect(sorted(['1,000', '20', '2,000'], { key: 'request-count', label: 'Request Count' })).toEqual(['20', '1,000', '2,000']);
    expect(sorted(['2\u202f000', '100', '1\u00a0000'], { key: 'count', label: 'Count' })).toEqual(['100', '1\u00a0000', '2\u202f000']);
  });

  it('uses one natural comparator for mixed numeric/text data', () => {
    const values = ['10', '2!', '2', '1.5', 'FAILED'];
    const expected = [...values].sort(new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare);
    expect(sorted(values, { key: 'status', label: 'Status' })).toEqual(expected);
    // An unsupported duration suffix prevents per-pair numeric/text mixing too.
    expect(sorted(['-2', 'unknown', '-10'], { key: 'duration', label: 'Duration' }))
      .toEqual(['-2', '-10', 'unknown']);
  });

  it('sorts ISO and year-first timestamps across dates, years and AM/PM boundaries', () => {
    const values = ['2026-01-01 12:00 AM', '2025-12-31 11:59 PM', '2026-01-01 12:01 AM', '2026-01-01 2:00 PM'];
    expect(sorted(values)).toEqual([values[1], values[0], values[2], values[3]]);
    expect(sorted(['2026/9/10 09:00', '2026/9/2 12:00'])).toEqual(['2026/9/2 12:00', '2026/9/10 09:00']);
    expect(sorted(['2026-01-01T00:00:00.020Z', '2026-01-01T00:00:00.003Z']))
      .toEqual(['2026-01-01T00:00:00.003Z', '2026-01-01T00:00:00.020Z']);
  });

  it('sorts explicit offsets as instants and preserves equivalent instants', () => {
    const values = ['2026-09-10T09:00:00-04:00', '2026-09-10T12:30:00Z', '2026-09-10T14:00:00+01:00'];
    expect(sorted(values)).toEqual([values[1], values[0], values[2]]);
  });

  it('sorts clock-only values chronologically', () => {
    expect(sorted(['12:01 AM', '11:59 PM', '12:00 AM', '12:00 PM', '9:00 AM']))
      .toEqual(['12:00 AM', '12:01 AM', '9:00 AM', '12:00 PM', '11:59 PM']);
  });

  it('uses only a uniquely valid day/month order across the entire column', () => {
    expect(sorted(['01/02/2026 9:00 AM', '31/01/2026 10:00 AM', '01/01/2026 1:00 PM']))
      .toEqual(['01/01/2026 1:00 PM', '31/01/2026 10:00 AM', '01/02/2026 9:00 AM']);
    expect(sorted(['02/01/2026', '01/31/2026', '01/01/2026']))
      .toEqual(['01/01/2026', '01/31/2026', '02/01/2026']);
  });

  it('resolves ambiguous dates using an explicitly supplied native preference', () => {
    const values = ['01/02/2026', '02/01/2026'];
    expect(sorted(values, timestamp, 'ascending', 'DD/MM/YYYY')).toEqual([values[1], values[0]]);
    expect(sorted(values, timestamp, 'ascending', 'M/D/YYYY')).toEqual(values);
    expect(sorted(values, timestamp, 'descending', 'DD/MM/YYYY')).toEqual(values);
  });

  it('sorts ambiguous dates chronologically when both interpretations agree on ordering and ties', () => {
    const values = ['9/9/2026 2:27 pm', '9/10/2026 6:59 am', '9/9/2026 11:40 am', '09/09/2026 14:27'];
    expect(sorted(values)).toEqual([values[2], values[0], values[3], values[1]]);
    expect(sorted(values, timestamp, 'descending')).toEqual([values[1], values[0], values[3], values[2]]);
  });

  it('keeps natural ordering when valid date interpretations imply opposite ranks', () => {
    const values = ['10/9/2026 2:27 pm', '9/10/2026 11:40 am'];
    expect(sorted(values)).toEqual([values[1], values[0]]);
  });

  it.each(['2026-09-10 11:40 AM', '2026-10-09 11:40 AM'])('falls back when date interpretations disagree on a tie with %s', (iso) => {
    const values = [iso, '9/10/2026 11:40 AM'];
    expect(sorted(values)).toEqual([values[1], values[0]]);
    expect(sorted(values, timestamp, 'descending')).toEqual(values);
  });

  it('falls back to text for ambiguous dates without guessing browser or UI locale', () => {
    const values = ['02/01/2026', '01/02/2026'];
    expect(sorted(values)).toEqual([values[1], values[0]]);
    expect(sorted(values, timestamp, 'ascending', 'unknown')).toEqual([values[1], values[0]]);
  });

  it.each([
    ['2026-02-30 9:00 AM', '2026-02-28 10:00 AM'],
    ['31/01/2026', '01/31/2026'],
    ['2026-09-10 24:01', '2026-09-10 12:30'],
    ['2026-09-10 12:30Z', '2026-09-10 9:00'],
    ['10/09/26', '09/10/26'],
  ])('uses text for invalid, incompatible or unsupported date input: %j', (...values) => {
    const expected = [...values].sort(new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare);
    expect(sorted(values)).toEqual(expected);
  });

  it('keeps duplicate native headers separate by exact key', () => {
    const source = rows(['9', '2'], { key: 'count', label: 'Count' });
    source[0].fields!.push({ key: 'count-2', label: 'Count', value: '1' });
    source[1].fields!.push({ key: 'count-2', label: 'Count', value: '10' });
    expect(sortIntegrationLogRows(source, { key: 'count-2', label: 'Count' }, 'ascending').map((row) => row.id)).toEqual(['0', '1']);
  });

  it('supports legacy semantic fields without replacing blank native data', () => {
    const source = rows(['', '']);
    source[0].duration = 10; source[1].duration = 2;
    source.forEach((row) => { delete row.fields; });
    expect(sortIntegrationLogRows(source, { key: 'duration', label: 'Duration' }, 'ascending').map((row) => row.id)).toEqual(['1', '0']);
    source.forEach((row) => { row.fields = [{ key: 'duration', label: 'Duration', value: '' }]; });
    expect(sortIntegrationLogRows(source, { key: 'duration', label: 'Duration' }, 'ascending').map((row) => row.id)).toEqual(['0', '1']);
  });

  it('returns a new empty array for empty services', () => {
    const source: IntegrationLogRow[] = [];
    expect(sortIntegrationLogRows(source, timestamp, 'ascending')).toEqual([]);
    expect(sortIntegrationLogRows(source, timestamp, 'ascending')).not.toBe(source);
  });
});
