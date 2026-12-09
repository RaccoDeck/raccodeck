// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest';
import {
  collectNetSuiteFields,
  getNetSuiteColumnIdFromHeader,
  hasRecognizedNetSuiteFieldStructure,
  isRecognizedNetSuiteFieldLabel,
} from '../src/core/netsuite/dom-fields';

describe('NetSuite DOM field ownership boundaries', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = '<head></head><body></body>';
  });

  it.each([
    'data-nsp-injected',
    'data-nsp-shadow-surface',
    'data-nsp-placement-slot',
  ])('does not recognize labels inside a PowerToys %s surface', (ownedAttribute) => {
    document.body.innerHTML = `
      <section ${ownedAttribute}="test-owner">
        <label for="nsp-search">Search</label>
        <input id="nsp-search" value="query">
        <span data-field-id="nsp-panel-field">Panel field</span>
      </section>`;

    const label = document.querySelector('label') as HTMLLabelElement;
    expect(isRecognizedNetSuiteFieldLabel(document, label)).toBe(false);
    expect(hasRecognizedNetSuiteFieldStructure(document)).toBe(false);
    expect(collectNetSuiteFields(document)).toEqual([]);
  });

  it('removes owned descendants when reading native field labels and values', () => {
    document.body.innerHTML = `
      <div id="memo_fs_lbl_uir_label">
        Memo
        <span data-nsp-injected="field-id-overlay">memo</span>
        <span data-nsp-shadow-surface="test-panel">Panel search</span>
        <span data-nsp-placement-slot="append">Injected action</span>
      </div>
      <span id="memo_val">
        Native value
        <span data-nsp-injected="other-feature">Injected value</span>
      </span>`;

    expect(collectNetSuiteFields(document)).toEqual([
      expect.objectContaining({
        id: 'memo',
        label: 'Memo',
        value: 'Native value',
      }),
    ]);
  });

  it('crosses an iframe Shadow Root boundary without recognizing owned labels or losing the native sibling value', () => {
    document.body.innerHTML = '<iframe id="classicIframe"></iframe>';
    const frame = document.getElementById('classicIframe') as HTMLIFrameElement;
    const childDocument = frame.contentDocument!;
    childDocument.body.innerHTML = `
      <span data-field-id="custbody_iframe">Iframe field</span>
      <span id="iframe-native-value">Iframe native value</span>`;
    const nativeValue = childDocument.getElementById('iframe-native-value')!;
    const ownedHost = childDocument.createElement('span');
    ownedHost.setAttribute('data-nsp-shadow-surface', 'field-id-overlay');
    const ownedRoot = ownedHost.attachShadow({ mode: 'open' });
    ownedRoot.innerHTML = '<label for="owned-search">PowerToys search</label><input id="owned-search">';
    nativeValue.before(ownedHost);

    const ownedLabel = ownedRoot.querySelector('label') as HTMLLabelElement;
    expect(isRecognizedNetSuiteFieldLabel(ownedRoot, ownedLabel)).toBe(false);
    expect(hasRecognizedNetSuiteFieldStructure(ownedRoot)).toBe(false);
    expect(collectNetSuiteFields(document)).toEqual([
      expect.objectContaining({
        id: 'custbody_iframe',
        label: 'Iframe field',
        value: 'Iframe native value',
      }),
    ]);
  });

  it('keeps the native sibling value before and after an owned badge host is inserted', () => {
    document.body.innerHTML = `
      <div data-field-id="memo">Memo</div>
      <span class="native-value">Native value</span>`;

    expect(collectNetSuiteFields(document)[0]?.value).toBe('Native value');

    const badgeHost = document.createElement('span');
    badgeHost.setAttribute('data-nsp-injected', 'field-id-overlay');
    badgeHost.attachShadow({ mode: 'open' }).textContent = 'memo';
    document.querySelector('.native-value')?.before(badgeHost);

    expect(collectNetSuiteFields(document)[0]?.value).toBe('Native value');
  });

  it('preserves custpage_ and declared casing for explicit attributes and recognized header suffixes', () => {
    const explicit = document.createElement('th');
    explicit.setAttribute('data-ns-column-id', ' custpage_MixedCase ');
    expect(getNetSuiteColumnIdFromHeader(explicit)).toBe('custpage_MixedCase');

    const suffixed = document.createElement('th');
    suffixed.id = 'custpage_Rate_header';
    expect(getNetSuiteColumnIdFromHeader(suffixed)).toBe('custpage_Rate');
  });

  it('does not infer a column ID from visible text or an unrecognized element ID', () => {
    const textOnly = document.createElement('th');
    textOnly.textContent = 'Transaction Date';
    expect(getNetSuiteColumnIdFromHeader(textOnly)).toBeUndefined();

    const arbitraryId = document.createElement('th');
    arbitraryId.id = 'transaction-date-heading';
    arbitraryId.textContent = 'Transaction Date';
    expect(getNetSuiteColumnIdFromHeader(arbitraryId)).toBeUndefined();
  });
});
