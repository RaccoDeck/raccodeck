// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { collectPageLocalIndex, renderPageLocalIndexPanel } from '../src/modules/page-local-index/module.entry';
import { resolveNetSuiteUiAdapter } from '../src/core/netsuite/ui-adapter';
import { disposeLocaleRuntime, setTestLocale } from '../src/ui/i18n';

const URL = 'https://12345.app.netsuite.com/app/common/search/search.nl?id=796&e=T';
const hiddenStates = ['hidden', 'aria-hidden="true"', 'style="display:none"', 'style="visibility:hidden"', 'style="visibility:collapse"', 'class="css-hidden"'];

describe('Page Local Index visible-only contract', () => {
  beforeEach(() => {
    document.head.innerHTML = '<style>.css-hidden { display:none }</style>';
    document.body.innerHTML = '';
    setTestLocale('en');
  });
  afterEach(() => {
    document.head.innerHTML = '';
    document.body.innerHTML = '';
    disposeLocaleRuntime();
  });

  it.each(hiddenStates)('excludes labels inside a hidden ancestor (%s)', state => {
    document.body.innerHTML = `<div ${state}><span id="translation_fs_lbl">Hidden translation</span><input id="translation" value="Not visible"></div>
      <div><span id="memo_fs_lbl">Memo</span><input id="memo" value="Visible"></div>`;
    expect(collectPageLocalIndex(document, URL).filter(item => item.kind === 'field')).toEqual([
      { kind: 'field', id: 'memo', label: 'Memo', value: 'Visible' },
    ]);
  });

  it.each(hiddenStates)('excludes a hidden value even with a visible label (%s)', state => {
    document.body.innerHTML = `<div><span id="translation_fs_lbl">Translation</span><div ${state}><input id="translation" value="Not visible"></div></div>`;
    expect(collectPageLocalIndex(document, URL).filter(item => item.kind === 'field')).toEqual([]);
  });

  describe.each([
    'data-nsp-injected="1"',
    'data-nsp-shadow-surface="1"',
    'data-nsp-placement-slot="toolbar"',
    'data-nsp-field-finder-launcher="1"',
    'class="nsp-field-finder-launcher"',
  ])('explicit ownership (%s)', marker => {
    it.each(['self', 'ancestor'])('excludes owned fields, sublists, buttons, tabs and links via %s', placement => {
      const own = placement === 'self' ? marker : '';
      const ownedMarkup = `<span id="owned_fs_lbl" ${own}>Owned field</span><input id="owned" value="Excluded" ${own}>
        <table id="owned_splits" aria-label="Owned sublist" ${own}><tr><th>Owned</th></tr><tr><td>Excluded</td></tr></table>
        <button id="owned-button" ${own}>Owned button</button>
        <a id="owned_lnk" href="#owned" ${own}>Owned tab</a>
        <a id="owned-link" href="/app/common/entity/custjob.nl?id=900" ${own}>Owned link</a>`;
      document.body.innerHTML = `${placement === 'ancestor' ? `<section ${marker}>${ownedMarkup}</section>` : ownedMarkup}
        <div><span id="memo_fs_lbl">Memo</span><input id="memo" value="Keep me"></div>
        <table id="item_splits" aria-label="Items"><tr><th>Item</th></tr><tr><td>Widget</td></tr></table>
        <button id="print">Print</button><a id="notes_lnk" href="#notes">Notes</a>
        <a id="customer" href="/app/common/entity/custjob.nl?id=42">Customer</a>`;

      expect(collectPageLocalIndex(document, URL)).toEqual([
        { kind: 'button', id: 'print', label: 'Print' },
        { kind: 'field', id: 'memo', label: 'Memo', value: 'Keep me' },
        { kind: 'link', id: 'customer', label: 'Customer', href: 'https://12345.app.netsuite.com/app/common/entity/custjob.nl?id=42' },
        { kind: 'link', id: 'notes_lnk', label: 'Notes', href: `${URL}#notes` },
        { kind: 'sublist', id: 'item', label: 'Items', value: '1 rows, 1 columns' },
        { kind: 'tab', id: 'notes_lnk', label: 'Notes', href: `${URL}#notes` },
      ]);
    });
  });

  it('keeps visible readonly/disabled/missing values but excludes hidden controls and owned fields', () => {
    document.body.innerHTML = `<div><span id="disabled_fs_lbl">Disabled</span><input id="disabled" disabled value="Kept"></div>
      <div><span id="readonly_fs_lbl">Readonly</span><input id="readonly" readonly value="Kept too"></div>
      <div><span id="absent_fs_lbl">Label only</span></div>
      <div><span id="secret_fs_lbl">Hidden control</span><input id="secret" type="hidden" value="Not visible"></div>
      <div data-nsp-workbench-host><span id="own_fs_lbl">Owned</span><input id="own" value="Excluded"></div>`;
    const input = document.querySelector<HTMLInputElement>('#readonly')!;
    let events = 0;
    document.body.addEventListener('input', () => events++);
    document.body.addEventListener('change', () => events++);
    const html = document.body.innerHTML;
    expect(collectPageLocalIndex(document, URL).filter(item => item.kind === 'field')).toEqual([
      { kind: 'field', id: 'disabled', label: 'Disabled', value: 'Kept' },
      { kind: 'field', id: 'absent', label: 'Label only', value: '' },
      { kind: 'field', id: 'readonly', label: 'Readonly', value: 'Kept too' },
    ]);
    expect(document.body.innerHTML).toBe(html);
    expect(document.getElementById('readonly')).toBe(input);
    expect(input.value).toBe('Kept too');
    expect(events).toBe(0);
  });

  it.each(hiddenStates)('excludes hidden sublists and keeps visible ones (%s)', state => {
    document.body.innerHTML = `<div ${state}><table id="hidden_splits"><tr><th>Item</th></tr><tr><td>Hidden</td></tr></table></div>
      <table id="item_splits"><tr><th>Item</th></tr><tr><td>Visible</td></tr></table>
      <div data-nsp-workbench-host><table id="owned_splits"><tr><th>Owned</th></tr></table></div>`;
    expect(collectPageLocalIndex(document, URL).filter(item => item.kind === 'sublist').map(item => item.id)).toEqual(['item']);
  });

  it('uses computed visibility in the Next content document while rendering in its host', () => {
    document.body.innerHTML = '<div data-page-theme="next"><iframe id="classicIframe"></iframe></div><section id="panel" data-nsp-workbench-host></section>';
    const child = document.querySelector<HTMLIFrameElement>('iframe')!.contentDocument!;
    child.head.innerHTML = '<style>.child-hidden {display:none}</style>';
    child.body.innerHTML = '<div class="child-hidden"><span id="hidden_fs_lbl">Hidden child marker</span><input id="hidden" value="No"></div><div><span id="memo_fs_lbl">Memo</span><input id="memo" value="Visible child marker"></div>';
    const native = child.getElementById('memo');
    const panel = document.getElementById('panel')!;
    renderPageLocalIndexPanel(panel, { url: URL, uiAdapter: resolveNetSuiteUiAdapter(document) });
    expect(panel.textContent).toContain('Visible child marker');
    expect(panel.textContent).not.toContain('Hidden child marker');
    expect(child.querySelector('table')).toBeNull();
    expect(child.getElementById('memo')).toBe(native);
  });

  it.each([
    ['en', 'No indexed items match this filter.'],
    ['fr', 'Aucun élément indexé ne correspond à ce filtre.'],
  ] as const)('explains no matches in %s, then clears the status without replacing the search input', (locale, message) => {
    setTestLocale(locale);
    document.body.innerHTML = '<div><span id="memo_fs_lbl">Memo</span><input id="memo" value="Keep me"></div><section id="panel" data-nsp-workbench-host></section>';
    const native = document.getElementById('memo');
    const panel = document.getElementById('panel')!;
    renderPageLocalIndexPanel(panel, { url: URL });
    const filter = panel.querySelector<HTMLInputElement>('input[type="search"]')!;
    filter.focus();
    filter.value = 'zz-no-such-item';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    const status = panel.querySelector<HTMLElement>('[role="status"]')!;
    expect(status?.textContent).toBe(message);
    expect(filter.getAttribute('aria-label') ?? '').not.toBe('');
    expect(status.hidden).toBe(false);
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(panel.querySelectorAll('tbody tr')).toHaveLength(0);
    filter.value = '';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    expect(status.textContent).toBe('');
    expect(status.hidden).toBe(true);
    expect(panel.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(panel.querySelectorAll('th[scope="col"]')).toHaveLength(5);
    expect(panel.querySelector('input[type="search"]')).toBe(filter);
    expect(document.activeElement).toBe(filter);
    expect(document.getElementById('memo')).toBe(native);
  });

  it.each([
    ['en', 'No visible items were indexed on this page.'],
    ['fr', 'Aucun élément visible n’a été indexé sur cette page.'],
  ] as const)('distinguishes an empty inventory from a failed filter in %s', (locale, message) => {
    setTestLocale(locale);
    const panel = document.createElement('section');
    panel.setAttribute('data-nsp-workbench-host', '');
    document.body.append(panel);
    renderPageLocalIndexPanel(panel, { url: URL });
    expect(panel.querySelector('[role="status"]')?.textContent).toBe(message);
    expect(panel.querySelectorAll('tbody tr')).toHaveLength(0);
  });
});
