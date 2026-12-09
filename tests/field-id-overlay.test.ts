// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { formatSuiteScriptSnippet } from '../src/modules/field-id-overlay/module.entry';

describe('field id overlay', () => {
  afterEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it('does not interpolate field ids through innerHTML', () => {
    const source = readFileSync(join('src', 'modules', 'field-id-overlay', 'module.entry.ts'), 'utf8');

    expect(source).not.toContain('id.innerHTML');
    expect(source).toContain('code.textContent = field.id');
  });

  it('formats SuiteScript 2.1 snippets correctly', () => {
    expect(formatSuiteScriptSnippet('custbody_memo', 'field_id')).toBe('custbody_memo');
    expect(formatSuiteScriptSnippet('custbody_memo', 'suitescript_get')).toBe("record.getValue({ fieldId: 'custbody_memo' });");
    expect(formatSuiteScriptSnippet('custbody_memo', 'suitescript_set')).toBe("record.setValue({ fieldId: 'custbody_memo', value: '' });");
    expect(formatSuiteScriptSnippet('custbody_memo')).toBe("record.getValue({ fieldId: 'custbody_memo' });");
  });

  it('uses createNetSuitePlacementLease on anchor field.label with clean lifecycle and exposes SS2.1 button', async () => {
    const source = readFileSync(join('src', 'modules', 'field-id-overlay', 'module.entry.ts'), 'utf8');
    expect(source).toContain("anchorId: 'field.label'");
    expect(source).toContain("ownerId: 'field-id-overlay'");

    const entry = (await import('../src/modules/field-id-overlay/module.entry')).default;
    document.body.innerHTML = `
      <div class="uir-field-wrapper">
        <span class="uir-label" id="custbody_test_fs_lbl">Test Field</span>
        <input id="custbody_test" value="123">
      </div>
    `;

    await entry.onEnable?.({
      url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
      settings: { visibility: 'show_all' },
    });

    const slot = document.querySelector('[data-nsp-placement-slot="after"]');
    expect(slot).not.toBeNull();
    const badge = slot?.querySelector('[data-nsp-field-id-badge="1"]');
    expect(badge).not.toBeNull();
    expect(badge?.getAttribute('data-nsp-injected')).toBe('field-id-overlay');

    // Shadow DOM checks for badge buttons
    const shadowRoot = badge?.shadowRoot;
    expect(shadowRoot).not.toBeNull();
    const scriptBtn = shadowRoot?.querySelector('.nsp-field-id-script-btn');
    expect(scriptBtn).not.toBeNull();
    expect(scriptBtn?.textContent).toContain('SS2.1');

    const valBtn = shadowRoot?.querySelector('.nsp-field-id-val-btn');
    expect(valBtn).not.toBeNull();
    expect(valBtn?.textContent).toContain('Val');

    const lblBtn = shadowRoot?.querySelector('.nsp-field-id-lbl-btn');
    expect(lblBtn).not.toBeNull();
    expect(lblBtn?.textContent).toContain('Lbl');

    await entry.onDisable?.({
      url: 'https://1234567.app.netsuite.com/app/accounting/transactions/salesord.nl?id=42',
    });

    expect(document.querySelector('[data-nsp-field-id-badge]')).toBeNull();
    expect(document.querySelector('[data-nsp-placement-slot]')).toBeNull();
    expect(document.querySelector('[data-nsp-shadow-surface]')).toBeNull();
    expect(document.querySelector('[data-nsp-injected]')).toBeNull();
  });
});
