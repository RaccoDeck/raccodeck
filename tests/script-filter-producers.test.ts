// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { attachDateTimeFormatAssistant, cleanupDateTimeFormatAssistant } from '../src/modules/datetime-format-assistant/module.entry';
import { scanAndAttachCounters, teardownCounters } from '../src/modules/field-maxlength-counter/module.entry';
const URL = 'https://td3050000.app.netsuite.com/app/common/scripting/script.nl?id=1670';
const HINT = '[data-nsp-datetime-format-assistant-hint]';
const COUNTER = '[data-nsp-maxlength-counter]';
const RESERVE = '[data-nsp-script-filter-decorations]';
function fixture() {
  document.body.innerHTML = `<form id="scriptnote_main_form" class="uir-machine-form"><table><tbody><tr style="display:flex">${['from', 'to'].map(suffix => `<td><div class="uir-field-wrapper"><label for="ScriptNote_DATE${suffix}">Date ${suffix}</label><span class="uir-field"><span id="scriptnote_ScriptNote_DATE${suffix}_fs" class="effectStatic uir-field-input"><input id="ScriptNote_DATE${suffix}" class="input uir-field--auto-size uir-input-text" type="text" maxlength="20" value="19/10/2026"><span class="field_widget_pos uir-field-widget">Calendar</span></span></span></div></td>`).join('')}</tr></tbody></table><div class="uir-list-control-bar">Native bar</div></form>`;
  return document.querySelector('input')!;
}
function wrappedFixture() {
  document.body.innerHTML = `<form id="scriptnote_main_form" class="uir-machine-form"><div class="uir-list-filters"><table><tbody><tr style="display:flex">${['from', 'to'].map(suffix => `<td><div class="uir-field-wrapper"><label for="ScriptNote_DATE${suffix}">Date ${suffix}</label><span class="uir-field"><span id="scriptnote_ScriptNote_DATE${suffix}_fs" class="effectStatic uir-field-input"><input id="ScriptNote_DATE${suffix}" class="input uir-field--auto-size uir-input-text" type="text" maxlength="20" value="19/10/2026"><span class="field_widget_pos uir-field-widget">Calendar</span></span></span></div></td>`).join('')}</tr></tbody></table></div><div class="uir-list-control-bar">Native bar</div><div></div></form>`;
  return document.querySelector('input')!;
}
afterEach(() => { cleanupDateTimeFormatAssistant(); teardownCounters(document); document.body.innerHTML = ''; });
describe('actual Script date and counter producers', () => {
  it.each(['direct', 'wrapped'] as const)('keeps an unrelated result table after the native bar outside %s filter discovery', (shape) => {
    const field = shape === 'direct' ? fixture() : wrappedFixture();
    const form = document.querySelector('form')!;
    const bar = form.querySelector<HTMLElement>(':scope > .uir-list-control-bar')!;
    const result = document.createElement('table');
    result.innerHTML = '<tbody><tr><td>unrelated result</td></tr></tbody>';
    form.append(result);
    const nativeResult = result.outerHTML;
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, URL);
    const reserve = document.querySelector<HTMLElement>(RESERVE)!;
    expect(reserve).not.toBeNull();
    expect(reserve.nextElementSibling).toBe(bar);
    expect([...form.children].indexOf(result)).toBeGreaterThan([...form.children].indexOf(bar));
    expect(result.parentElement).toBe(form);
    expect(result.outerHTML).toBe(nativeResult);
    expect(reserve.querySelectorAll(HINT)).toHaveLength(2);
    expect(reserve.querySelectorAll(COUNTER)).toHaveLength(2);
    expect(field.value).toBe('19/10/2026');
  });

  it.each(['date-first', 'counter-first'])('uses the shared reserve for the attested wrapped native filters (%s)', order => {
    const field = wrappedFixture();
    const form = document.querySelector('form')!;
    const block = form.querySelector<HTMLElement>(':scope > .uir-list-filters')!;
    const table = block.querySelector('table')!;
    const bar = form.querySelector<HTMLElement>(':scope > .uir-list-control-bar')!;
    const nativeParent = field.parentElement;
    const calendar = field.nextElementSibling;
    if (order === 'date-first') attachDateTimeFormatAssistant(document, URL);
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, URL);
    const reserve = document.querySelector<HTMLElement>(RESERVE)!;
    expect(reserve).not.toBeNull();
    expect(reserve.previousElementSibling).toBe(block);
    expect(reserve.nextElementSibling).toBe(bar);
    expect(reserve.parentElement).toBe(form);
    expect(reserve.querySelectorAll(HINT)).toHaveLength(2);
    expect(reserve.querySelectorAll(COUNTER)).toHaveLength(2);
    expect(table.querySelector(HINT)).toBeNull();
    expect(table.querySelector(COUNTER)).toBeNull();
    expect(field.parentElement).toBe(nativeParent);
    expect(field.nextElementSibling).toBe(calendar);
    expect(field.value).toBe('19/10/2026');
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let i = 0; i < 4; i++) { scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL); }
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    cleanupDateTimeFormatAssistant();
    expect(reserve.querySelectorAll(COUNTER)).toHaveLength(2);
    teardownCounters(document);
    expect(document.querySelector(RESERVE)).toBeNull();
  });

  it.each(['date-first', 'counter-first'])('uses the shared reserve without changing native geometry inputs (%s)', order => {
    const field = fixture();
    const table = document.querySelector('table')!;
    const nativeParent = field.parentElement;
    const calendar = field.nextElementSibling;
    field.focus();
    if (order === 'date-first') attachDateTimeFormatAssistant(document, URL);
    scanAndAttachCounters(document);
    attachDateTimeFormatAssistant(document, URL);
    const reserve = document.querySelector(RESERVE)!;
    expect(reserve).not.toBeNull();
    expect(reserve.querySelectorAll(HINT)).toHaveLength(2);
    expect(reserve.querySelectorAll(COUNTER)).toHaveLength(2);
    expect(table.querySelector(HINT)).toBeNull();
    expect(table.querySelector(COUNTER)).toBeNull();
    expect(field.parentElement).toBe(nativeParent);
    expect(field.nextElementSibling).toBe(calendar);
    expect(field.value).toBe('19/10/2026');
    expect(document.activeElement).toBe(field);
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    for (let i = 0; i < 8; i++) { scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL); }
    expect(observer.takeRecords()).toHaveLength(0);
    observer.disconnect();
    cleanupDateTimeFormatAssistant();
    expect(reserve.querySelectorAll(COUNTER)).toHaveLength(2);
    expect(reserve.querySelector(HINT)).toBeNull();
    teardownCounters(document);
    expect(document.querySelector(RESERVE)).toBeNull();
  });
  it('keeps date annotations when counter owner is disabled first', () => {
    fixture(); scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL);
    teardownCounters(document);
    expect(document.querySelector(RESERVE)?.querySelectorAll(HINT)).toHaveLength(2);
    expect(document.querySelector(COUNTER)).toBeNull();
    cleanupDateTimeFormatAssistant();
    expect(document.querySelector(RESERVE)).toBeNull();
  });
  it.each(['counter-first', 'date-first'])('retires the former binding after a native input replacement (%s)', order => {
    const old = fixture(); scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL);
    const oldSlot = document.querySelector('[data-nsp-script-filter-decoration-slot]')!;
    const oldHint = oldSlot.querySelector(HINT)!;
    const oldCounter = oldSlot.querySelector(COUNTER)!;
    const replacement = old.cloneNode(true) as HTMLInputElement;
    old.replaceWith(replacement);
    if (order === 'date-first') attachDateTimeFormatAssistant(document, URL);
    scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL);
    expect(oldHint.isConnected).toBe(false);
    expect(oldCounter.isConnected).toBe(false);
    expect(document.querySelectorAll(HINT)).toHaveLength(2);
    expect(document.querySelectorAll(COUNTER)).toHaveLength(2);
    replacement.value = '20/10/2026';
    replacement.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.querySelector(RESERVE)!.textContent).toContain('2026-10-20');
    const retiredText = oldCounter.textContent;
    for (const event of ['input', 'keyup', 'change']) {
      old.value = event;
      old.dispatchEvent(new Event(event));
      expect(oldCounter.textContent).toBe(retiredText);
    }
    expect(document.querySelector(COUNTER)!.textContent).toBe('10 / 20');
  });
  it('tears down a retired field even after date reconciliation detached its counter', () => {
    const old = fixture(); scanAndAttachCounters(document); attachDateTimeFormatAssistant(document, URL);
    const oldCounter = document.querySelector(COUNTER)!;
    const replacement = old.cloneNode(true) as HTMLInputElement;
    old.replaceWith(replacement);
    attachDateTimeFormatAssistant(document, URL);
    expect(oldCounter.isConnected).toBe(false);
    teardownCounters(document);
    const retiredText = oldCounter.textContent;
    for (const event of ['input', 'keyup', 'change']) {
      old.value = event;
      old.dispatchEvent(new Event(event));
      expect(oldCounter.textContent).toBe(retiredText);
    }
    expect(old.hasAttribute('data-nsp-mlc-field')).toBe(false);
    expect(document.querySelectorAll(HINT)).toHaveLength(2);
    expect(document.querySelector(COUNTER)).toBeNull();
    replacement.value = '20/10/2026';
    replacement.dispatchEvent(new Event('input'));
    expect(document.querySelector(RESERVE)!.textContent).toContain('2026-10-20');
  });
  it('keeps cleanup scoped to its owning document', () => {
    fixture(); scanAndAttachCounters(document);
    const otherDocument = document.implementation.createHTMLDocument();
    otherDocument.body.innerHTML = '<input maxlength="15" value="other">';
    const otherField = otherDocument.querySelector('input')!;
    try {
      scanAndAttachCounters(otherDocument);
      const otherCounter = otherDocument.querySelector(COUNTER)!;
      teardownCounters(document);
      expect(document.querySelector(COUNTER)).toBeNull();
      expect(otherCounter.isConnected).toBe(true);
      otherField.value = 'active';
      otherField.dispatchEvent(new Event('keyup'));
      expect(otherCounter.textContent).toBe('6 / 15');
    } finally { teardownCounters(otherDocument); }
  });
});
