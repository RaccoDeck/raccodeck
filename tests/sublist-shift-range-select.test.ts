// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cleanupSublistShiftRangeSelect,
  enableSublistShiftRangeSelect,
  fillCheckboxRange,
  getColumnCheckboxes,
  resolveCheckboxFromTarget,
} from '../src/modules/sublist-shift-range-select/module.entry';
import { sublistShiftRangeSelectManifest } from '../src/modules/sublist-shift-range-select/module.manifest';

describe('sublist-shift-range-select', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    cleanupSublistShiftRangeSelect();
    document.body.innerHTML = '';
  });

  it('declares manifest metadata conforming to UI standards', () => {
    expect(sublistShiftRangeSelectManifest.id).toBe('sublist-shift-range-select');
    expect(sublistShiftRangeSelectManifest.type).toBe('auto');
    expect(sublistShiftRangeSelectManifest.runtime).toBe('content');
    expect(sublistShiftRangeSelectManifest.cleanupRequired).toBe(true);
  });

  it('resolves checkbox from input or checkbox wrapper', () => {
    document.body.innerHTML = `
      <div class="uir-checkbox">
        <input type="checkbox" id="chk1" />
        <span class="checkboximage"></span>
      </div>
    `;

    const input = document.getElementById('chk1') as HTMLInputElement;
    const img = document.querySelector('.checkboximage') as HTMLElement;

    expect(resolveCheckboxFromTarget(input)).toBe(input);
    expect(resolveCheckboxFromTarget(img)).toBe(input);
    expect(resolveCheckboxFromTarget(document.body)).toBeNull();
  });

  it('finds all column checkboxes in a table column', () => {
    document.body.innerHTML = `
      <table class="uir-machine-table">
        <tbody>
          <tr>
            <td><input type="checkbox" id="row0" /></td>
            <td><input type="text" value="Item 1" /></td>
          </tr>
          <tr>
            <td><input type="checkbox" id="row1" /></td>
            <td><input type="text" value="Item 2" /></td>
          </tr>
          <tr>
            <td><input type="checkbox" id="row2" /></td>
            <td><input type="text" value="Item 3" /></td>
          </tr>
        </tbody>
      </table>
    `;

    const chk0 = document.getElementById('row0') as HTMLInputElement;
    const colCheckboxes = getColumnCheckboxes(chk0);

    expect(colCheckboxes).toHaveLength(3);
    expect(colCheckboxes.map((c) => c.id)).toEqual(['row0', 'row1', 'row2']);
  });

  it('fills checkbox range between anchor and target', () => {
    document.body.innerHTML = `
      <table class="uir-machine-table">
        <tbody>
          <tr><td><input type="checkbox" id="row0" /></td></tr>
          <tr><td><input type="checkbox" id="row1" /></td></tr>
          <tr><td><input type="checkbox" id="row2" /></td></tr>
          <tr><td><input type="checkbox" id="row3" /></td></tr>
        </tbody>
      </table>
    `;

    const chk0 = document.getElementById('row0') as HTMLInputElement;
    const chk1 = document.getElementById('row1') as HTMLInputElement;
    const chk2 = document.getElementById('row2') as HTMLInputElement;
    const chk3 = document.getElementById('row3') as HTMLInputElement;
    const col = [chk0, chk1, chk2, chk3];

    chk3.checked = true;
    const changed = fillCheckboxRange(col, chk0, chk3);

    expect(changed).toBe(3); // chk0, chk1, chk2 were false, now true
    expect(chk0.checked).toBe(true);
    expect(chk1.checked).toBe(true);
    expect(chk2.checked).toBe(true);
    expect(chk3.checked).toBe(true);
  });

  it('interactively handles shift+click and unregisters on disable', () => {
    document.body.innerHTML = `
      <table class="uir-machine-table">
        <tbody>
          <tr><td><input type="checkbox" id="c0" /></td></tr>
          <tr><td><input type="checkbox" id="c1" /></td></tr>
          <tr><td><input type="checkbox" id="c2" /></td></tr>
          <tr><td><input type="checkbox" id="c3" /></td></tr>
        </tbody>
      </table>
    `;

    enableSublistShiftRangeSelect();

    const c0 = document.getElementById('c0') as HTMLInputElement;
    const c3 = document.getElementById('c3') as HTMLInputElement;

    // First click on c0 without shift sets anchor and checks it
    c0.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(c0.checked).toBe(true);

    // Second click on c3 with shift checks c3 and fills range
    c3.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(c3.checked).toBe(true);

    const c1 = document.getElementById('c1') as HTMLInputElement;
    const c2 = document.getElementById('c2') as HTMLInputElement;

    expect(c1.checked).toBe(true);
    expect(c2.checked).toBe(true);

    // Now disable
    cleanupSublistShiftRangeSelect();

    // Reset c1 and c2
    c1.checked = false;
    c2.checked = false;

    // Shift click should do nothing now
    c0.checked = false;
    c0.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    c3.checked = false;
    c3.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));

    expect(c1.checked).toBe(false);
  });

  it('operates cleanly without injecting invasive badges into sublist table rows', () => {
    document.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-machine-table">
          <thead><tr class="uir-machine-headerrow"><th>#</th></tr></thead>
          <tbody><tr><td><input type="checkbox" id="c0" /></td></tr></tbody>
        </table>
      </div>
    `;

    enableSublistShiftRangeSelect({
      url: 'https://123.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    });

    const injected = document.querySelector('[data-nsp-injected="sublist-shift-range-select"]');
    expect(injected).toBeNull();

    cleanupSublistShiftRangeSelect();

    expect(document.querySelector('[data-nsp-injected="sublist-shift-range-select"]')).toBeNull();
  });
});

