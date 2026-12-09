// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { attachDateTimeFormatAssistant, cleanupDateTimeFormatAssistant, findDateTimeFormatTargets } from '../src/modules/datetime-format-assistant/module.entry';

const URL = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1670';
afterEach(() => { cleanupDateTimeFormatAssistant(); document.body.innerHTML = ''; });

describe('field-local date evidence in the real module', () => {
  it('uses the unambiguous native value rather than browser date order', () => {
    document.body.innerHTML = '<label for="fromdate">From Date</label><input id="fromdate" value="19/10/2026">';
    const [target] = findDateTimeFormatTargets(document, URL);
    expect(target.example).toBe('13/06/2026');
    expect(target.parsedPreview).toBe('2026-10-19');
  });

  it('does not propagate an inferred order to an ambiguous adjacent field', () => {
    document.body.innerHTML = '<input id="startdate" value="19/10/2026"><input id="enddate" value="05/06/2026">';
    const targets = findDateTimeFormatTargets(document, URL);
    const ambiguous = targets.find(target => target.id === 'enddate')!;
    expect(ambiguous.example).toBe('');
    expect(ambiguous.parsedPreview).toBe('');
    attachDateTimeFormatAssistant(document, URL);
    expect(document.getElementById('enddate')!.nextElementSibling!.textContent).toContain('Format could not be determined');
  });

  it('accepts an exact field-local format placeholder and preserves value and focus', () => {
    document.body.innerHTML = '<input id="startdate" placeholder="DD/MM/YYYY" value="05/06/2026">';
    const input = document.querySelector('input')!;
    input.focus();
    const [target] = findDateTimeFormatTargets(document, URL);
    expect(target.parsedPreview).toBe('2026-06-05');
    attachDateTimeFormatAssistant(document, URL);
    expect(input.value).toBe('05/06/2026');
    expect(document.activeElement).toBe(input);
  });

  it('excludes the native period selector even when its field label says Date', () => {
    document.body.innerHTML = '<div class="uir-field-wrapper"><label>Date</label><div class="selector-filter-container"><input class="dropdownInput selector-filter-input" value="this week"></div></div>';
    expect(attachDateTimeFormatAssistant(document, URL)).toBe(0);
    expect(document.querySelector('[data-nsp-datetime-format-assistant]')).toBeNull();
  });

  it('excludes the native Date Format choice dropdown through both field and raw candidate discovery', () => {
    document.body.innerHTML = `
      <span class="uir-field">
        <span id="DATEFORMAT_fs_lbl">Date Format</span>
        <span id="DATEFORMAT_fs" class="uir-field-input nldropdown">
          <div class="uir-select-input-container uir-field--medium-size">
            <input id="inpt_DATEFORMAT_9" name="inpt_DATEFORMAT" type="text" role="combobox"
              class="dropdownInput textbox" value="DD/MM/YYYY">
          </div>
        </span>
      </span>`;

    const input = document.querySelector<HTMLInputElement>('#inpt_DATEFORMAT_9')!;
    expect(findDateTimeFormatTargets(document, URL)).toEqual([]);
    expect(attachDateTimeFormatAssistant(document, URL)).toBe(0);
    expect(input.hasAttribute('data-nsp-datetime-format-assistant')).toBe(false);
    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint]')).toBeNull();
    expect(input.value).toBe('DD/MM/YYYY');
  });

  it('revokes inference when the same field changes to an ambiguous value', () => {
    document.body.innerHTML = '<input id="startdate" value="19/10/2026">';
    attachDateTimeFormatAssistant(document, URL);
    const input = document.querySelector('input')!;
    input.value = '05/06/2026';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const text = input.nextElementSibling!.textContent!;
    expect(text).toContain('Format could not be determined');
    expect(text).not.toContain('2026-06-05');
    expect(text).not.toContain('2026-05-06');
  });

  it('excludes a native period selector resolved from a raw date wrapper', () => {
    document.body.innerHTML = '<div data-fieldtype="date"><div class="selector-filter-container"><input class="dropdownInput selector-filter-input" value="this week"></div></div>';
    expect(findDateTimeFormatTargets(document, URL)).toEqual([]);
    expect(attachDateTimeFormatAssistant(document, URL)).toBe(0);
    expect(document.querySelector('[data-nsp-datetime-format-assistant]')).toBeNull();
    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint]')).toBeNull();
    expect(document.querySelector('input')!.value).toBe('this week');
  });

  it('keeps native and calendar-backed date entry fields eligible with maxlength and releases them on cleanup', () => {
    document.body.innerHTML = `
      <label for="native-date">Start Date</label>
      <input id="native-date" type="date" maxlength="10" value="2026-06-13">
      <span id="trandate_fs_lbl">Transaction Date</span>
      <span id="trandate_fs" class="uir-field-input">
        <input id="inpt_trandate" name="inpt_trandate" type="text" role="combobox"
          class="input textbox" maxlength="10" value="13/06/2026">
      </span>`;

    const nativeDate = document.querySelector<HTMLInputElement>('#native-date')!;
    const calendarDate = document.querySelector<HTMLInputElement>('#inpt_trandate')!;
    calendarDate.focus();

    expect(findDateTimeFormatTargets(document, URL).map(({ element }) => element.id))
      .toEqual(['native-date', 'inpt_trandate']);
    expect(attachDateTimeFormatAssistant(document, URL)).toBe(2);
    expect(nativeDate.value).toBe('2026-06-13');
    expect(calendarDate.value).toBe('13/06/2026');
    expect(calendarDate.maxLength).toBe(10);
    expect(document.activeElement).toBe(calendarDate);

    cleanupDateTimeFormatAssistant();
    expect(document.querySelector('[data-nsp-datetime-format-assistant]')).toBeNull();
    expect(document.querySelector('[data-nsp-datetime-format-assistant-hint]')).toBeNull();
    expect(calendarDate.value).toBe('13/06/2026');
    expect(calendarDate.maxLength).toBe(10);
  });
});
