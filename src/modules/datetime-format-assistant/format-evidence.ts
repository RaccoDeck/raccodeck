export type DateFormatOrder = 'dmy' | 'mdy' | 'ymd';

export interface DateFormatEvidenceInput {
  value: string;
  kind: 'date' | 'datetime';
  inputType?: string;
  /** An attested numeric format belonging to this field, never a locale guess. */
  explicitFormat?: string;
}

export type DateFormatEvidence = {
  status: 'known';
  order: DateFormatOrder;
  source: 'native-input' | 'explicit-format' | 'field-value';
  example: string;
  parsedPreview: string;
} | {
  status: 'ambiguous' | 'unknown' | 'invalid';
  example: '';
  parsedPreview: '';
};

const unresolved = (status: 'ambiguous' | 'unknown' | 'invalid'): DateFormatEvidence =>
  ({ status, example: '', parsedPreview: '' });

function explicitDateFormat(value: string | undefined): { order: DateFormatOrder; separator: string } | undefined {
  const match = /^(DD|MM|YYYY)([-/.])(DD|MM|YYYY)\2(DD|MM|YYYY)$/.exec(value?.trim().toUpperCase() ?? '');
  if (!match) return undefined;
  const order = [match[1], match[3], match[4]].map((token) => token[0].toLowerCase()).join('');
  return order === 'dmy' || order === 'mdy' || order === 'ymd' ? { order, separator: match[2] } : undefined;
}

function validDate(year: number, month: number, day: number): boolean {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

function canonicalTime(value: string): string | undefined {
  const match = /^(\d{1,2})(?::([0-5]\d))?(?::([0-5]\d)(\.\d{1,3})?)?\s*(am|pm)?$/i.exec(value);
  if (!match) return undefined;
  let hours = Number(match[1]);
  const meridiem = match[5]?.toLowerCase();
  if (meridiem ? hours < 1 || hours > 12 : hours > 23) return undefined;
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${match[2] ?? '00'}${match[3] ? `:${match[3]}${match[4] ?? ''}` : ''}`;
}

/** Resolve only the current field value; never consult locale or retain prior inference. */
export function resolveDateFormatEvidence(input: DateFormatEvidenceInput): DateFormatEvidence {
  const value = input.value.trim();
  if (!value) return unresolved('unknown');

  const native = input.inputType === 'date' || input.inputType === 'datetime-local';
  if (native) {
    const nativePattern = input.inputType === 'date'
      ? /^\d{4}-\d{2}-\d{2}$/
      : /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;
    if ((input.inputType === 'date') !== (input.kind === 'date') || !nativePattern.test(value)) return unresolved('invalid');
  }

  let dateText = value;
  let time = '';
  let entryClock = '';
  if (input.kind === 'datetime') {
    const parts = /^(.+?)[T\s]+(.+)$/.exec(value);
    if (!parts) return unresolved('invalid');
    dateText = parts[1];
    const parsedTime = canonicalTime(parts[2]);
    if (!parsedTime) return unresolved('invalid');
    time = parsedTime;
    // Entry guidance retains the observed clock convention; only the preview is normalized.
    entryClock = parts[2];
  }

  const match = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})$/.exec(dateText);
  if (!match) {
    return unresolved(/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(dateText) ? 'invalid' : 'unknown');
  }
  const first = Number(match[1]);
  const second = Number(match[3]);
  const third = Number(match[4]);
  const separator = match[2];
  const explicit = explicitDateFormat(input.explicitFormat);
  let order: DateFormatOrder;
  let year: number;
  let month: number;
  let day: number;

  if (match[1].length === 4 && match[4].length <= 2) {
    order = 'ymd';
    [year, month, day] = [first, second, third];
    if (explicit && (explicit.order !== order || explicit.separator !== separator)) return unresolved('invalid');
  } else if (match[1].length <= 2 && match[4].length === 4) {
    year = third;
    if (explicit) {
      if (explicit.order === 'ymd' || explicit.separator !== separator) return unresolved('invalid');
      order = explicit.order;
    } else {
      const dmy = validDate(year, second, first);
      const mdy = validDate(year, first, second);
      if (!dmy && !mdy) return unresolved('invalid');
      if (dmy && mdy) return unresolved('ambiguous');
      order = dmy ? 'dmy' : 'mdy';
    }
    [month, day] = order === 'dmy' ? [second, first] : [first, second];
  } else {
    return unresolved('unknown');
  }
  if (!validDate(year, month, day)) return unresolved('invalid');

  const datePreview = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const sampleParts = order === 'ymd' ? ['2026', '06', '13'] : order === 'dmy' ? ['13', '06', '2026'] : ['06', '13', '2026'];
  return {
    status: 'known',
    order,
    source: native ? 'native-input' : explicit ? 'explicit-format' : 'field-value',
    example: `${sampleParts.join(separator)}${entryClock ? ` ${entryClock}` : ''}`,
    parsedPreview: `${datePreview}${time ? ` ${time}` : ''}`,
  };
}

/**
 * NetSuite choice selectors are not date-entry controls, even if their field
 * label contains "date". Keep this structural evidence narrow: native date
 * pickers may expose a combobox role, but do not use the native nldropdown
 * input-container hierarchy reserved for option selectors.
 */
export function isDateSelectorFilterInput(element: Element): boolean {
  return element.matches('input.selector-filter-input') ||
    (element.matches('input.dropdownInput') && Boolean(element.closest('.selector-filter-container'))) ||
    (element.matches('input.dropdownInput[role="combobox"]') &&
      Boolean(element.closest('.uir-select-input-container')) &&
      Boolean(element.closest('.uir-field-input.nldropdown')));
}
