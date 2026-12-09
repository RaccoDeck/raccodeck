// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ClassicUiAdapter, resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { collectNetSuiteFieldIdentityAnchors } from '../src/core/netsuite/field-identity-anchors';

function load(): void {
  document.documentElement.innerHTML = readFileSync('tests/fixtures/semantic-field-identity.html', 'utf8');
}

describe('UI-only field identity anchors', () => {
  afterEach(() => { vi.restoreAllMocks(); document.documentElement.innerHTML = ''; delete (window as any).NS; });

  it('keeps each row, grid and body match distinct with exact own-cell values', () => {
    load();
    const result = collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document));
    const cells = [...document.querySelectorAll<HTMLElement>('td')];
    expect(result).toMatchObject({ status: 'available', complete: false });
    expect(result.items.filter(({ id }) => id === 'grossamt')).toHaveLength(5);
    for (const [index, value] of ['GROSS_A', 'TAX_A', 'GROSS_B', 'TAX_B', 'OTHER_GRID'].entries()) {
      const field = result.items.find(({ labelElement }) => labelElement === cells[index])!;
      expect(field.valueElement).toBe(cells[index]);
      expect(field.value).toBe(value);
      expect(field.label).toBe(index < 4 ? (index % 2 ? 'Tax Amount' : 'Gross Amount') : 'grossamt');
    }
    expect(result.items.filter(({ labelElement }) => labelElement.tagName === 'TH').map(({ value }) => value)).toEqual(['', '']);
    expect(result.items.find(({ value }) => value === 'BODY_ONLY')?.valueElement).toBe(document.getElementById('grossamt'));
  });

  it.each(['missing', 'duplicate', 'nested'] as const)('uses the technical ID for %s same-grid header evidence', (kind) => {
    load();
    const head = document.querySelector('thead')!;
    if (kind === 'missing') head.remove();
    if (kind === 'duplicate') {
      const duplicate = document.createElement('th');
      duplicate.setAttribute('data-ns-column-id', 'grossamt');
      duplicate.textContent = 'Unrelated duplicate';
      head.querySelector('tr')!.append(duplicate);
    }
    if (kind === 'nested') head.innerHTML = '<tr><td><table><tr><th data-ns-column-id="grossamt">Nested heading</th></tr></table></td></tr>';
    const cell = document.querySelector<HTMLElement>('tbody td[data-field-id="grossamt"]')!;
    const field = collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document)).items.find(({ labelElement }) => labelElement === cell)!;
    expect(field.label).toBe('grossamt');
    expect(field.value).toBe('GROSS_A');
  });

  it('preserves explicit case/custom prefixes, role cells and excludes owned badge text', () => {
    document.body.className = 'uir-classic';
    document.body.innerHTML = `<div role="grid"><div role="row"><div role="columnheader" data-column-id="custpage_Mixed">Custom label<span data-nsp-injected="test">BADGE_TEXT</span></div></div>
      <div role="row"><div role="gridcell" data-field-id="custpage_Mixed">OWN<span data-nsp-field-id-badge="1">BADGE_TEXT</span></div></div></div>
      <div data-nsp-injected="test"><table><tr><td data-field-id="owned">NO</td></tr></table></div>`;
    const fields = collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document)).items;
    expect(fields.map(({ id, label, value }) => [id, label, value])).toEqual([
      ['custpage_Mixed', 'Custom label', ''], ['custpage_Mixed', 'Custom label', 'OWN'],
    ]);
    const host = document.querySelector('[data-nsp-injected]')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<table><tr><td data-field-id="secret">NO</td></tr></table>';
    expect(collectNetSuiteFieldIdentityAnchors(new ClassicUiAdapter(document, shadow)).items).toEqual([]);
  });

  it('honors root scope and a total zero/one cap', () => {
    load();
    const root = document.getElementById('other_splits')!;
    const adapter = new ClassicUiAdapter(document, root);
    expect(collectNetSuiteFieldIdentityAnchors(adapter, 0).items).toEqual([]);
    expect(collectNetSuiteFieldIdentityAnchors(adapter, 1).items.map(({ value }) => value)).toEqual(['OTHER_GRID']);
    expect(collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document), 1).items).toHaveLength(1);
  });

  it('uses only an eligible native control belonging to the exact cell', () => {
    document.body.className = 'uir-classic';
    document.body.innerHTML = `<input id="grossamt" value="BODY_ONLY"><table><tr>
      <td data-field-id="grossamt"><span data-nsp-injected="other"><input value="OWNED_VALUE"></span>
        <input id="native-cell-value" value="GROSS_A"></td>
      <td data-field-id="tax1amt"><input value="TAX_A"></td></tr></table>`;
    const cell = document.querySelector<HTMLElement>('td')!;
    const field = collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document)).items.find(({ labelElement }) => labelElement === cell)!;
    expect(field.valueElement).toBe(document.getElementById('native-cell-value'));
    expect(field).toMatchObject({ id: 'grossamt', label: 'grossamt', value: 'GROSS_A', fieldKind: 'input' });
  });

  it('respects real pending and unsupported adapter outcomes', () => {
    load();
    (window as any).NS = { form: { isInited: () => false } };
    expect(collectNetSuiteFieldIdentityAnchors(resolveNetSuiteUiAdapter(document))).toMatchObject({ status: 'pending', items: [] });
    delete (window as any).NS;
    document.documentElement.innerHTML = '<body data-page-theme="next"><oj-form-layout></oj-form-layout></body>';
    const adapter = resolveNetSuiteUiAdapter(document);
    expect(collectNetSuiteFieldIdentityAnchors(adapter).status).toBe(adapter.collectFieldsResult().status);
    expect(collectNetSuiteFieldIdentityAnchors(adapter).items).toEqual([]);
  });

  it('fails closed when the real content document changes during collection', () => {
    document.body.innerHTML = '<div data-page-theme="next"></div><iframe id="classicIframe"></iframe>';
    const frame = document.querySelector('iframe')!;
    const content = frame.contentDocument!;
    Object.defineProperty(content, 'location', { configurable: true, value: new URL('https://123456.app.netsuite.com/app/common/entity/custjob.nl?id=1') });
    content.body.className = 'uir-classic';
    content.body.innerHTML = '<table><tr><td data-field-id="grossamt">GROSS_A</td></tr></table>';
    const adapter = resolveNetSuiteUiAdapter(document);
    const query = adapter.queryContentAll.bind(adapter);
    vi.spyOn(adapter, 'queryContentAll').mockImplementation((selector) => {
      const found = query(selector);
      frame.remove();
      return found;
    });
    expect(collectNetSuiteFieldIdentityAnchors(adapter)).toMatchObject({ status: 'pending', items: [] });
  });
});
