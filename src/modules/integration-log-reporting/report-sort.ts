import type { IntegrationLogColumn, IntegrationLogRow } from './report-reader';

export type IntegrationLogSortDirection = 'ascending' | 'descending';
export interface IntegrationLogSort { key: string; direction: IntegrationLogSortDirection }
export interface IntegrationLogSortOptions {
  /** An explicitly known native account date format, never the RaccoDeck UI locale. */
  dateFormat?: string;
}

type DateOrder = 'dmy' | 'mdy' | 'ymd';
interface SortNumber { value: number; kind: 'number' | 'duration' | 'clock' | 'date' | 'zoned-date' }
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const clean = (value: string) => value.replace(/\s+/g, ' ').trim();
const semantic = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function fieldValue(row: IntegrationLogRow, key: string): string {
  // Native fields remain authoritative, including intentionally empty cells.
  if (row.fields?.length) return row.fields.find((field) => field.key === key)?.value ?? '';
  const legacy: Record<string, string | number | null> = {
    time: row.time, duration: row.duration, status: row.status, user: row.user,
    httpStatus: row.httpStatus, url: row.url, method: row.method, name: row.name, resource: row.resource,
  };
  return String(legacy[key] ?? '');
}

function numericValue(value: string, count: boolean): number | undefined {
  let normalized = value;
  if (/^[+-]?\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(normalized)) normalized = normalized.replace(/ /g, '');
  if (count && /^[+-]?\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(normalized)) normalized = normalized.replace(/[.,]/g, '');
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(normalized)) return undefined;
  const number = Number(normalized.replace(',', '.'));
  return Number.isFinite(number) ? number : undefined;
}

function durationUnit(value: string): number | undefined {
  if (/^(?:ms|milliseconds?|millisecondes?)$/.test(value)) return 0.001;
  if (/^(?:s|sec|secs|seconds?|secondes?)$/.test(value)) return 1;
  if (/^(?:m|min|mins|minutes?)$/.test(value)) return 60;
  if (/^(?:h|hr|hrs|hours?|heures?)$/.test(value)) return 3600;
  return undefined;
}

function numberForColumn(value: string, column: IntegrationLogColumn): SortNumber | undefined {
  const description = semantic(column.key + ' ' + column.label);
  const count = /\b(?:count|number|nombre|total)\b/.test(description);
  const duration = /\b(?:duration|duree|elapsed)\b/.test(description);
  const headerUnit = duration ? description.split(' ').map(durationUnit).find((unit) => unit !== undefined) : undefined;
  const plain = numericValue(value, count);
  if (plain !== undefined) return { value: plain * (headerUnit ?? 1), kind: headerUnit === undefined ? 'number' : 'duration' };
  if (!duration) return undefined;
  const withUnit = /^(.+?)\s*([a-z]+)$/i.exec(value);
  const number = withUnit ? numericValue(withUnit[1].trim(), false) : undefined;
  const unit = withUnit ? durationUnit(withUnit[2].toLowerCase()) : undefined;
  return number !== undefined && unit !== undefined ? { value: number * unit, kind: 'duration' } : undefined;
}

function explicitDateOrder(format: string | undefined): DateOrder | undefined {
  if (!format) return undefined;
  const tokens = format.trim().toLowerCase().split(/[-/.\s]+/);
  if (tokens.length !== 3 || tokens.some((token) => !/^(?:d{1,2}|m{1,2}|yyyy)$/.test(token))) return undefined;
  const order = tokens.map((token) => token[0]).join('');
  return order === 'dmy' || order === 'mdy' || order === 'ymd' ? order : undefined;
}

function clockValue(value: string): { milliseconds: number; offset?: number } | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(am|pm)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(value);
  if (!match) return undefined;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] || '0');
  if (minutes > 59 || seconds > 59 || hours > (match[5] ? 12 : 23) || (match[5] && hours === 0)) return undefined;
  if (match[5]) hours = hours % 12 + (match[5].toLowerCase() === 'pm' ? 12 : 0);
  let offset: number | undefined;
  if (match[6]) {
    const zone = match[6].replace(':', '').toUpperCase();
    const zoneHours = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
    const zoneMinutes = zone === 'Z' ? 0 : Number(zone.slice(3));
    if (zoneHours > 23 || zoneMinutes > 59) return undefined;
    offset = (zoneHours * 60 + zoneMinutes) * 60_000 * (zone.startsWith('-') ? -1 : 1);
  }
  return { milliseconds: ((hours * 60 + minutes) * 60 + seconds) * 1000 + Number((match[4] || '').padEnd(3, '0')), offset };
}

function dateValue(value: string, order: DateOrder): SortNumber | undefined {
  const match = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})(?:[T ](.+))?$/.exec(value);
  if (!match) {
    const clock = clockValue(value);
    return clock && clock.offset === undefined ? { value: clock.milliseconds, kind: 'clock' } : undefined;
  }
  const parts = [Number(match[1]), Number(match[3]), Number(match[4])];
  // Four-digit year-first dates have an unambiguous Y/M/D interpretation.
  const actualOrder = match[1].length === 4 ? 'ymd' : order;
  if (actualOrder !== 'ymd' && match[4].length !== 4) return undefined;
  if (actualOrder === 'ymd' && match[1].length !== 4) return undefined;
  const year = parts[actualOrder.indexOf('y')];
  const month = parts[actualOrder.indexOf('m')];
  const day = parts[actualOrder.indexOf('d')];
  if (year < 1000 || month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  const clock = match[5] ? clockValue(match[5]) : { milliseconds: 0, offset: undefined };
  if (!clock) return undefined;
  return {
    value: date.getTime() + clock.milliseconds - (clock.offset ?? 0),
    kind: clock.offset === undefined ? 'date' : 'zoned-date',
  };
}

function homogeneous(values: readonly string[], parse: (value: string) => SortNumber | undefined): number[] | undefined {
  const parsed = values.map(parse);
  if (!parsed.length || parsed.some((value) => !value || !Number.isFinite(value.value) || value.kind !== parsed[0]?.kind)) return undefined;
  return parsed.map((value) => value!.value);
}

function sameOrdering(left: readonly number[], right: readonly number[]): boolean {
  const indexes = left.map((_, index) => index).sort((a, b) => left[a] - left[b] || a - b);
  // Adjacent comparisons in one sorted order prove that both candidates share
  // every ordering and tie group, without a quadratic comparison of all pairs.
  return indexes.every((index, position) => position === 0
    || Math.sign(left[index] - left[indexes[position - 1]]) === Math.sign(right[index] - right[indexes[position - 1]]));
}

/**
 * Sort one service's loaded rows without mutating rows or requesting data.
 * A single inferred comparator applies to every nonblank cell. When possible
 * date interpretations disagree on ordering or ties, dates use natural text
 * order, as do unsupported date formats and mixed numeric/text values.
 * Local dates compare as wall-clock values; zoned dates compare instants. Mixing
 * the two falls back to text because the account time zone is not established.
 */
export function sortIntegrationLogRows(
  rows: readonly IntegrationLogRow[], column: IntegrationLogColumn,
  direction: IntegrationLogSortDirection, options: IntegrationLogSortOptions = {},
): IntegrationLogRow[] {
  const entries = rows.map((row, index) => ({ row, index, text: clean(fieldValue(row, column.key)), numeric: undefined as number | undefined }));
  const nonblank = entries.filter((entry) => entry.text);
  const values = nonblank.map((entry) => entry.text);
  let numbers = homogeneous(values, (value) => numberForColumn(value, column));
  if (!numbers) {
    const order = explicitDateOrder(options.dateFormat);
    if (order) numbers = homogeneous(values, (value) => dateValue(value, order));
    else {
      const dmy = homogeneous(values, (value) => dateValue(value, 'dmy'));
      const mdy = homogeneous(values, (value) => dateValue(value, 'mdy'));
      if (!dmy || !mdy) numbers = dmy ?? mdy;
      else if (sameOrdering(dmy, mdy)) numbers = dmy;
    }
  }
  nonblank.forEach((entry, index) => { entry.numeric = numbers?.[index]; });
  const sign = direction === 'descending' ? -1 : 1;
  return entries.sort((left, right) => {
    if (!left.text || !right.text) return Number(!left.text) - Number(!right.text) || left.index - right.index;
    const comparison = left.numeric !== undefined && right.numeric !== undefined
      ? left.numeric - right.numeric : natural.compare(left.text, right.text);
    return comparison * sign || left.index - right.index;
  }).map((entry) => entry.row);
}
