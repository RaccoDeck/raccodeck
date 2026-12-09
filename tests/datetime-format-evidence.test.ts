// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  isDateSelectorFilterInput,
  resolveDateFormatEvidence,
} from '../src/modules/datetime-format-assistant/format-evidence';

const NativeDateTimeFormat = Intl.DateTimeFormat;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('field-local numeric date evidence', () => {
  it.each(['en-US', 'fr-FR'])('does not let browser locale %s override unambiguous field values', (locale) => {
    vi.spyOn(Intl, 'DateTimeFormat').mockImplementation((_, options) => new NativeDateTimeFormat(locale, options));
    expect(resolveDateFormatEvidence({ value: '19/10/2026', kind: 'date' })).toEqual({
      status: 'known', order: 'dmy', source: 'field-value',
      example: '13/06/2026', parsedPreview: '2026-10-19',
    });
    expect(resolveDateFormatEvidence({ value: '10/25/2026', kind: 'date' })).toEqual({
      status: 'known', order: 'mdy', source: 'field-value',
      example: '06/13/2026', parsedPreview: '2026-10-25',
    });
  });

  it('keeps conflicting fields independent and forgets an inference when the value becomes ambiguous', () => {
    expect(resolveDateFormatEvidence({ value: '19/10/2026', kind: 'date' }).parsedPreview).toBe('2026-10-19');
    expect(resolveDateFormatEvidence({ value: '10/25/2026', kind: 'date' }).parsedPreview).toBe('2026-10-25');
    expect(resolveDateFormatEvidence({ value: '03/04/2026', kind: 'date' })).toEqual({
      status: 'ambiguous', example: '', parsedPreview: '',
    });
    expect(resolveDateFormatEvidence({ value: '04/04/2026', kind: 'date' }).status).toBe('ambiguous');
  });

  it.each([
    ['2026/6/3', '2026/06/13', '2026-06-03'],
    ['19.10.2026', '13.06.2026', '2026-10-19'],
    ['6-13-2026', '06-13-2026', '2026-06-13'],
    ['2000-02-29', '2026-06-13', '2000-02-29'],
    ['0001-01-01', '2026-06-13', '0001-01-01'],
  ])('recognizes valid numeric date %s and preserves its separator', (value, example, parsedPreview) => {
    expect(resolveDateFormatEvidence({ value, kind: 'date' })).toMatchObject({ status: 'known', example, parsedPreview });
  });

  it.each(['31/04/2026', '29/02/2026', '02/29/1900', '2026-02-30', '2026-13-01', '2026-00-01', '0000-01-01', '32/14/2026', '2026/06-13'])('rejects impossible or contradictory date %s', (value) => {
    expect(resolveDateFormatEvidence({ value, kind: 'date' })).toEqual({ status: 'invalid', example: '', parsedPreview: '' });
  });

  it.each(['', ' ', 'this week', '03/04/26'])('does not assert a format for empty or unsupported value %s', (value) => {
    expect(resolveDateFormatEvidence({ value, kind: 'date' })).toEqual({ status: 'unknown', example: '', parsedPreview: '' });
  });

  it('uses only an attested field format to resolve an otherwise ambiguous date', () => {
    expect(resolveDateFormatEvidence({ value: '03/04/2026', kind: 'date', explicitFormat: 'DD/MM/YYYY' })).toEqual({
      status: 'known', order: 'dmy', source: 'explicit-format', example: '13/06/2026', parsedPreview: '2026-04-03',
    });
    expect(resolveDateFormatEvidence({ value: '03/04/2026', kind: 'date', explicitFormat: 'MM/DD/YYYY' }).parsedPreview).toBe('2026-03-04');
    expect(resolveDateFormatEvidence({ value: '06/13/2026', kind: 'date', explicitFormat: 'DD/MM/YYYY' }).status).toBe('invalid');
    expect(resolveDateFormatEvidence({ value: '03/04/2026', kind: 'date', explicitFormat: 'en-US' }).status).toBe('ambiguous');
    expect(resolveDateFormatEvidence({ value: '', kind: 'date', explicitFormat: 'DD/MM/YYYY' }).status).toBe('unknown');
  });

  it('recognizes native ISO date evidence without accepting a locale-shaped native value', () => {
    expect(resolveDateFormatEvidence({ value: '2026-03-04', kind: 'date', inputType: 'date' })).toEqual({
      status: 'known', order: 'ymd', source: 'native-input', example: '2026-06-13', parsedPreview: '2026-03-04',
    });
    for (const value of ['03/04/2026', '2026-3-4', '2026-02-29']) {
      expect(resolveDateFormatEvidence({ value, kind: 'date', inputType: 'date' }).status).toBe('invalid');
    }
    expect(resolveDateFormatEvidence({ value: '', kind: 'date', inputType: 'date' }).status).toBe('unknown');
    expect(resolveDateFormatEvidence({ value: '2026-03-04', kind: 'date', inputType: 'date', explicitFormat: 'DD/MM/YYYY' }).status).toBe('invalid');
  });

  it.each([
    ['2026-03-04T14:30', 'datetime-local', '2026-03-04 14:30', '2026-06-13 14:30'],
    ['2024-02-29T23:59:58.123', 'datetime-local', '2024-02-29 23:59:58.123', '2026-06-13 23:59:58.123'],
    ['19/10/2026 2:30 PM', 'text', '2026-10-19 14:30', '13/06/2026 2:30 PM'],
    ['10/25/2026 12:05 AM', 'text', '2026-10-25 00:05', '06/13/2026 12:05 AM'],
    ['19/10/2026 2:30PM', 'text', '2026-10-19 14:30', '13/06/2026 2:30PM'],
    ['19/10/2026 12:00 AM', 'text', '2026-10-19 00:00', '13/06/2026 12:00 AM'],
    ['19/10/2026 12:00 PM', 'text', '2026-10-19 12:00', '13/06/2026 12:00 PM'],
    ['19/10/2026 12:00:15.50 am', 'text', '2026-10-19 00:00:15.50', '13/06/2026 12:00:15.50 am'],
  ])('normalizes preview but preserves the validated entry clock for %s', (value, inputType, parsedPreview, example) => {
    expect(resolveDateFormatEvidence({ value, kind: 'datetime', inputType })).toMatchObject({ status: 'known', parsedPreview, example });
  });

  it.each(['19/10/2026 0:30 AM', '19/10/2026 13:30 PM', '19/10/2026 12:00:60 AM'])('does not illustrate invalid 12-hour clock %s', (value) => {
    expect(resolveDateFormatEvidence({ value, kind: 'datetime' })).toEqual({ status: 'invalid', example: '', parsedPreview: '' });
  });

  it.each(['2026-03-04T24:00', '2026-03-04T12:60', '2026-03-04T12:00:60', '2026-02-29T14:30', '2026-03-04T14:30Z', '2026-03-04T2:30 PM', '2026/03/04T14:30', '2026-03-04'])('rejects invalid native datetime %s', (value) => {
    expect(resolveDateFormatEvidence({ value, kind: 'datetime', inputType: 'datetime-local' })).toEqual({ status: 'invalid', example: '', parsedPreview: '' });
  });

  it('does not use valid time to resolve an ambiguous date or a valid date to excuse invalid time', () => {
    expect(resolveDateFormatEvidence({ value: '03/04/2026 14:30', kind: 'datetime' }).status).toBe('ambiguous');
    expect(resolveDateFormatEvidence({ value: '19/10/2026 14:70', kind: 'datetime' }).status).toBe('invalid');
  });
});

describe('observed selector filter exclusion', () => {
  it('excludes the native period selector while leaving actual text date fields eligible and unchanged', () => {
    document.body.innerHTML = `
      <input id="ScriptNote_DATEfrom" name="ScriptNote_DATEfrom" type="text" maxlength="20" placeholder=" " class="input uir-field--auto-size uir-input-text" value="19/10/2026">
      <input id="ScriptNote_DATEto" name="ScriptNote_DATEto" type="text" maxlength="20" placeholder=" " class="input uir-field--auto-size uir-input-text" value="25/10/2026">
      <div class="uir-select-input-container selector-filter-container"><input class="dropdownInput selector-filter-input" value="this week"></div>
      <div class="selector-filter-container"><input class="dropdownInput" value="Date option"></div>
      <input id="period_date" class="dropdownInput" value="19/10/2026">
    `;
    const [from, to, period, relatedPeriod, outside] = Array.from(document.querySelectorAll('input'));
    from.focus();
    expect(isDateSelectorFilterInput(period)).toBe(true);
    expect(isDateSelectorFilterInput(relatedPeriod)).toBe(true);
    expect(isDateSelectorFilterInput(from)).toBe(false);
    expect(isDateSelectorFilterInput(to)).toBe(false);
    expect(isDateSelectorFilterInput(outside)).toBe(false);
    expect(resolveDateFormatEvidence({ value: from.value, kind: 'date', inputType: from.type }).parsedPreview).toBe('2026-10-19');
    expect(resolveDateFormatEvidence({ value: to.value, kind: 'date', inputType: to.type }).parsedPreview).toBe('2026-10-25');
    expect(from.value).toBe('19/10/2026');
    expect(to.value).toBe('25/10/2026');
    expect(document.activeElement).toBe(from);
  });
});
