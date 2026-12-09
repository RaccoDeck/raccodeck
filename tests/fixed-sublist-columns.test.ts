// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fixedSublistColumnsManifest } from '../src/modules/fixed-sublist-columns/module.manifest';
import {
  applyFixedSublists,
  cleanupFixedSublists,
  isNetSuitePage,
} from '../src/modules/fixed-sublist-columns/module.entry';

describe('fixed-sublist-columns', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    cleanupFixedSublists(document);
    document.documentElement.innerHTML = '';
  });

  it('declares expected manifest configuration', () => {
    expect(fixedSublistColumnsManifest).toMatchObject({
      categoryKey: 'categoryUi',
      defaultEnabled: false,
      id: 'fixed-sublist-columns',
      pack: 'form-layout',
      riskLevel: 'read',
      runtime: 'content',
      surface: 'inline',
      type: 'auto',
      uiIsolation: 'native-bridge',
      version: '0.1.0',
    });
    expect(fixedSublistColumnsManifest.settings?.length).toBe(3);
  });

  it('detects NetSuite application pages', () => {
    expect(isNetSuitePage('https://td3050000.app.netsuite.com/app/accounting/transactions/salesord.nl')).toBe(true);
    expect(isNetSuitePage('https://system.netsuite.com/pages/customer.nl')).toBe(true);
    expect(isNetSuitePage('https://google.com')).toBe(false);
  });

  it('applies sticky classes and injects segregated CSS styles', () => {
    document.body.innerHTML = `
      <div class="uir-machine-table-container">
        <table class="uir-list-table">
          <thead>
            <tr class="uir-machine-headerrow">
              <th>Item</th>
              <th>Description</th>
              <th>Quantity</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>ACC-1001</td>
              <td>Assembly Component 1</td>
              <td>10</td>
            </tr>
          </tbody>
        </table>
      </div>
    `;

    const count = applyFixedSublists(document, {
      freezeFirstColumn: true,
      freezeHeader: true,
      maxSublistHeightVh: 75,
    });

    expect(count).toBe(1);
    const container = document.querySelector('.uir-machine-table-container');
    expect(container?.classList.contains('nsp-fixed-sublist-active')).toBe(true);

    const style = document.querySelector<HTMLStyleElement>('style[data-nsp-native-bridge="fixed-sublist-columns"]');
    expect(style).toBeTruthy();
    const css = style?.textContent ?? '';
    expect(css).toContain('1. Base / Common Styles');
    expect(css).toContain('2. Classic NetSuite Theme');
    expect(css).toContain('3. Redwood NetSuite Theme');
    expect(css).toContain('4. NetSuite Next / SuiteExperience');
    expect(css).toContain('75vh');
    expect(container?.hasAttribute('data-nsp-fixed-sublist-columns')).toBe(true);

    cleanupFixedSublists(document);
    expect(container?.classList.contains('nsp-fixed-sublist-active')).toBe(false);
    expect(document.querySelector('style[data-nsp-native-bridge="fixed-sublist-columns"]')).toBeNull();
    expect(container?.hasAttribute('data-nsp-fixed-sublist-columns')).toBe(false);
  });
});
