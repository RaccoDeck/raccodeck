// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fieldMaxlengthCounterEntry, {
  attachCounterToField,
  collectMaxlengthFields,
  extractFieldMaxLength,
  renderMaxlengthPanel,
  scanAndAttachCounters,
  teardownCounters,
  updateFieldCounter,
} from '../src/modules/field-maxlength-counter/module.entry';
import { fieldMaxlengthCounterManifest } from '../src/modules/field-maxlength-counter/module.manifest';

describe('field-maxlength-counter', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    teardownCounters(document);
    document.body.innerHTML = '';
  });

  it('has valid manifest configuration', () => {
    expect(fieldMaxlengthCounterManifest.id).toBe('field-maxlength-counter');
    expect(fieldMaxlengthCounterManifest.riskLevel).toBe('read');
    expect(fieldMaxlengthCounterManifest.categoryKey).toBe('categoryUi');
    expect(fieldMaxlengthCounterManifest.uiSupport).toEqual({
      classic: 'supported',
      redwood: 'supported',
      next: 'supported',
    });
  });

  it('extracts field max length correctly from various NetSuite attribute patterns', () => {
    const input = document.createElement('input');
    input.maxLength = 120;
    expect(extractFieldMaxLength(input)).toBe(120);

    const textarea = document.createElement('textarea');
    textarea.maxLength = 4000;
    expect(extractFieldMaxLength(textarea)).toBe(4000);

    const dataInput = document.createElement('input');
    dataInput.setAttribute('data-maxlength', '250');
    expect(extractFieldMaxLength(dataInput)).toBe(250);

    const onchangeInput = document.createElement('input');
    onchangeInput.setAttribute('onchange', 'setWindowChanged(window, true); onchange_field_maxlen(this, 300);');
    expect(extractFieldMaxLength(onchangeInput)).toBe(300);

    // Ignored input types
    const hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.maxLength = 50;
    expect(extractFieldMaxLength(hidden)).toBe(0);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.maxLength = 1;
    expect(extractFieldMaxLength(checkbox)).toBe(0);

    // No limit
    const unrestricted = document.createElement('input');
    expect(extractFieldMaxLength(unrestricted)).toBe(0);
  });

  it('attaches a counter element and updates dynamically on input', () => {
    const wrapper = document.createElement('div');
    const input = document.createElement('input');
    input.id = 'custbody_memo';
    input.name = 'custbody_memo';
    input.maxLength = 100;
    input.value = 'RaccoDeck';
    wrapper.append(input);
    document.body.append(wrapper);

    const counter = attachCounterToField(input);
    expect(counter).not.toBeNull();
    expect(counter?.getAttribute('data-nsp-maxlength-counter')).toBe('1');
    expect(counter?.textContent).toBe('9 / 100');
    expect(counter?.title).toContain('91 characters remaining');

    // Update value and fire input event
    input.value = 'A'.repeat(92);
    input.dispatchEvent(new Event('input'));
    expect(counter?.textContent).toBe('92 / 100');
    // >= 90% should be styled warning (orange)
    expect(['#d97706', 'rgb(217, 119, 6)']).toContain(counter?.style.color);

    // Over 100% should be styled error (red)
    input.value = 'A'.repeat(100);
    input.dispatchEvent(new Event('input'));
    expect(counter?.textContent).toBe('100 / 100');
    expect(['#dc2626', 'rgb(220, 38, 38)']).toContain(counter?.style.color);

    // Attaching again returns the existing counter
    const second = attachCounterToField(input);
    expect(second).toBe(counter);
    expect(document.querySelectorAll('[data-nsp-maxlength-counter="1"]').length).toBe(1);
  });

  it('scans and attaches counters to all bounded fields in DOM', () => {
    document.body.innerHTML = `
      <form>
        <div><input id="f1" maxLength="50" value="abc" /></div>
        <div><textarea id="f2" maxLength="300">hello</textarea></div>
        <div><input id="f3" data-maxlength="80" /></div>
        <div><input id="unbounded" /></div>
      </form>
    `;

    const count = scanAndAttachCounters(document);
    expect(count).toBe(3);
    const counters = document.querySelectorAll('[data-nsp-maxlength-counter="1"]');
    expect(counters.length).toBe(3);

    const fields = collectMaxlengthFields(document);
    expect(fields.length).toBe(3);
    expect(fields.map((f) => f.id)).toEqual(['f1', 'f2', 'f3']);
  });

  it('tears down counters cleanly with zero residual DOM elements or attributes', () => {
    document.body.innerHTML = `
      <div><input id="f1" maxLength="50" value="abc" /></div>
      <div><textarea id="f2" maxLength="300">hello</textarea></div>
    `;

    scanAndAttachCounters(document);
    expect(document.querySelectorAll('[data-nsp-maxlength-counter="1"]').length).toBe(2);
    expect(document.querySelectorAll('[data-nsp-mlc-field="1"]').length).toBe(2);

    teardownCounters(document);
    expect(document.querySelectorAll('[data-nsp-maxlength-counter="1"]').length).toBe(0);
    expect(document.querySelectorAll('[data-nsp-mlc-field="1"]').length).toBe(0);
  });

  it('handles onEnable and onDisable lifecycle hooks properly', () => {
    document.body.innerHTML = `
      <div><input id="f1" maxLength="50" value="test" /></div>
    `;

    const context = {
      url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=1',
      uiAdapter: { hostDocument: document },
    };

    fieldMaxlengthCounterEntry.onEnable?.(context as any);
    expect(document.querySelectorAll('[data-nsp-maxlength-counter="1"]').length).toBe(1);

    fieldMaxlengthCounterEntry.onDisable?.(context as any);
    expect(document.querySelectorAll('[data-nsp-maxlength-counter="1"]').length).toBe(0);
  });

  it('renders informative workbench panel with field limits', () => {
    document.body.innerHTML = `
      <div><input id="custcol_memo" name="Memo" maxLength="300" value="Sample note" /></div>
      <div><textarea id="custbody_desc" name="Description" maxLength="1000"></textarea></div>
    `;

    scanAndAttachCounters(document);

    const panelContainer = document.createElement('div');
    renderMaxlengthPanel(panelContainer, document);

    expect(panelContainer.textContent).toContain('Field Character Limits');
    expect(panelContainer.textContent).toContain('Tracking character limits for 2 field(s)');
    expect(panelContainer.textContent).toContain('Memo');
    expect(panelContainer.textContent).toContain('Description');
    expect(panelContainer.textContent).toContain('300');
    expect(panelContainer.textContent).toContain('1,000');
  });

  it('keeps a Suitelet form intact and shows one out-of-flow counter for the focused field', async () => {
    document.body.innerHTML = `
      <form style="display:grid">
        <label>Plan name <input maxlength="110"></label>
        <label>Location <select><option>Warehouse</option></select></label>
      </form>
    `;
    const form = document.querySelector('form')!;
    const input = form.querySelector('input')!;
    const select = form.querySelector('select')!;
    const originalMarkup = form.outerHTML;
    const counterSelector = '[data-nsp-maxlength-counter="1"]';
    const context = { url: 'https://fixture.netsuite.com/app/site/hosting/scriptlet.nl?script=123&deploy=2' };

    vi.spyOn(input, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 24, 200, 36));
    await fieldMaxlengthCounterEntry.onEnable?.(context);
    try {
      expect(document.querySelector(counterSelector)).toBeNull();
      expect(collectMaxlengthFields()).toMatchObject([{ maxLength: 110, currentLength: 0 }]);

      input.focus();
      const counter = document.querySelector<HTMLElement>(counterSelector)!;
      const overlay = counter.parentElement!;
      expect(overlay.getAttribute('data-nsp-overlay-owner')).toBe('field-maxlength-counter');
      expect(overlay.style.position).toBe('fixed');
      expect(overlay.style.pointerEvents).toBe('none');
      expect(counter.textContent).toBe('0 / 110');
      expect(form.outerHTML).toBe(originalMarkup);

      input.value = 'Count A';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      expect(counter.textContent).toBe('7 / 110');

      select.focus();
      expect(document.querySelector(counterSelector)).toBeNull();
      expect(overlay.isConnected).toBe(false);
      input.focus();
      expect(document.querySelector(counterSelector)).toBe(counter);
      input.remove();
      await vi.waitFor(() => expect(document.querySelector(counterSelector)).toBeNull());
    } finally {
      await fieldMaxlengthCounterEntry.onDisable?.(context);
    }
  });
});
