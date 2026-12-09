// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Storage is the asynchronous external boundary; retain the real insertion
// service, target reader and native event sequence. No page receiver is mocked.
const audit = vi.hoisted(() => ({ begin: vi.fn(), complete: vi.fn() }));
vi.mock('../src/core/storage/write-power-mode', async importOriginal => ({
  ...await importOriginal<typeof import('../src/core/storage/write-power-mode')>(),
  beginHighRiskAction: audit.begin,
  completeHighRiskAction: audit.complete,
}));
import entry from '../src/modules/search-formula-autocomplete/module.entry';

const SEARCH_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?searchtype=Transaction';
const SAVED_SEARCH_URL = 'https://td3050000.app.netsuite.com/app/common/search/search.nl?id=796&e=T&cu=T&whence=';
const DROPDOWN = 'nsp-formula-autocomplete-dropdown';
const STATUS = 'nsp-formula-autocomplete-status';

function mountLegacy(value = '{Acc'): HTMLTextAreaElement {
  document.body.innerHTML = '<table><tbody><tr><td><textarea id="formula"></textarea></td></tr></tbody></table>';
  const source = document.createElement('div');
  source.className = 'ns-dropdown';
  source.dataset.name = 'field';
  source.dataset.options = JSON.stringify([{ value: 'Account.BALANCE', text: 'Account Balance' }]);
  document.body.append(source);
  const field = document.querySelector<HTMLTextAreaElement>('#formula')!;
  field.value = value;
  field.setSelectionRange(value.length, value.length);
  return field;
}

function focus(field: HTMLElement): void {
  field.focus();
  field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
}

function mountResults(value = '{'): HTMLInputElement {
  document.body.innerHTML = '<form id="returnfields_form"><div id="returnfields_splits"><table><tbody><tr><td><input id="rfformula" name="rfformula"></td></tr></tbody></table></div></form>';
  const field = document.querySelector<HTMLInputElement>('#rfformula')!;
  field.value = value; field.setSelectionRange(value.length, value.length);
  return field;
}

function mountNativeSearchHeader(href = '/app/common/search/search.nl?searchtype=Transaction&Transaction_TYPE=SalesOrd', sibling = false): HTMLAnchorElement {
  const ordinarySibling = sibling ? '<li class="ns-menuitem"><a href="/app/common/custom/custom.nl">Customize</a></li>' : '';
  document.body.insertAdjacentHTML('afterbegin', `<div class="uir-page-title-firstline uir-page-title-firstline-record"><div class="page-title-menu noprint page-title-menu-context"><ul class="ns-menu"><li class="ns-menuitem"><a href="${href}">Search</a></li>${ordinarySibling}</ul></div></div>`);
  return document.querySelector<HTMLAnchorElement>('.uir-page-title-firstline-record .page-title-menu-context .ns-menuitem a')!;
}

function invalidateNativeSearchHeader(anchor: HTMLAnchorElement, change: 'removal' | 'replacement' | 'href change' | 'base change'): void {
  if (change === 'removal') anchor.remove();
  if (change === 'replacement') anchor.replaceWith(anchor.cloneNode(true));
  if (change === 'href change') anchor.href = '/app/common/search/search.nl?searchtype=Transaction&Transaction_TYPE=Invoice';
  if (change === 'base change') document.head.insertAdjacentHTML('beforeend', '<base href="https://td3050000.app.netsuite.com/app/common/custom/">');
}

function formulaResponse(options: unknown, base = true): Response {
  const editor = base ? '<textarea id="formula" name="formula">1</textarea>' : '<input id="inpt_field_2">';
  const html = `<form>${editor}<div class="ns-dropdown" data-name="field" data-options='${JSON.stringify(options)}'></div><button>Cancel</button></form>`;
  return new Response(html, { headers: { 'content-type': 'text/html', 'content-length': String(html.length) } });
}

function requestSignal(init: RequestInit | undefined): AbortSignal {
  if (!init?.signal) throw new Error('Results catalogue request must carry an AbortSignal');
  return init.signal;
}

beforeEach(() => {
  document.head.querySelectorAll('base').forEach(base => base.remove());
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SEARCH_URL);
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
  document.body.innerHTML = '';
  audit.begin.mockReset().mockImplementation(async input => ({
    ...input, account: '3050000', environment: 'test-drive', id: 'autocomplete-intent',
    profile: 'classic', role: 'unknown', schemaVersion: 2, status: 'intent-recorded',
    resultPreview: input.result, targetLabel: input.target, timestamp: new Date().toISOString(),
  }));
  audit.complete.mockReset().mockImplementation(async (intent, outcome) => ({ ...intent, ...outcome }));
});

afterEach(async () => {
  await entry.onDisable?.();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.head.querySelectorAll('base').forEach(base => base.remove());
});

describe('Formula autocomplete late target and catalogue boundaries', () => {
  it('uses the unique visible native header context for an id-only Saved Search without forwarding header filters', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('formulajoin=SN')
      ? formulaResponse([{ value: 'systemnotes.date', text: 'Date' }], false)
      : formulaResponse([{ value: 'price', text: 'Base Price' }, { value: '_SN', text: 'System Notes Fields...' }]));
    vi.stubGlobal('fetch', fetcher);
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SAVED_SEARCH_URL);
    await entry.onPageLoad?.({ url: SAVED_SEARCH_URL });
    const field = mountResults('{systemnotes');
    mountNativeSearchHeader(undefined, true);
    focus(field);
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{systemnotes.date}'));
    expect(fetcher.mock.calls.map(([input]) => String(input))).toEqual([
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?formula=1&mach=returnfields&searchtype=Transaction&ifrmcntnr=T',
      'https://td3050000.app.netsuite.com/app/common/search/search.nl?formulajoin=SN&filterformula=F&field=formula&useids=F&searchtype=Transaction&ifrmcntnr=T',
    ]);
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(field.value).toBe('{systemnotes.date}'));
    expect([field.selectionStart, field.selectionEnd]).toEqual([18, 18]);
    expect(audit.begin).toHaveBeenCalledTimes(1);
    expect(audit.complete).toHaveBeenCalledTimes(1);
    expect(audit.begin.mock.calls[0][0]).toMatchObject({ pageUrl: SAVED_SEARCH_URL, targetUrl: SAVED_SEARCH_URL });
  });

  it.each(['removal', 'replacement', 'href change', 'base change'] as const)(
    'does not adopt a pending id-only Saved Search catalogue after header %s',
    async change => {
      let release!: (response: Response) => void;
      const pending = new Promise<Response>(resolve => { release = resolve; });
      const fetcher = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => pending);
      vi.stubGlobal('fetch', fetcher);
      (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SAVED_SEARCH_URL);
      await entry.onPageLoad?.({ url: SAVED_SEARCH_URL });
      const field = mountResults('{pr');
      const anchor = mountNativeSearchHeader();
      focus(field);
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

      invalidateNativeSearchHeader(anchor, change);
      release(formulaResponse([{ value: 'price', text: 'Base Price' }]));

      await vi.waitFor(() => expect(document.getElementById(STATUS)?.textContent).toMatch(/catalogue.*unavailable/i));
      expect(document.getElementById(DROPDOWN)).toBeNull();
      expect(field.value).toBe('{pr');
      expect(audit.begin).not.toHaveBeenCalled();
    },
  );

  it.each(['removal', 'replacement', 'href change', 'base change'] as const)('blocks an id-only Saved Search insertion when its captured header %s changes during audit intent', async change => {
    let releaseIntent!: () => void;
    audit.begin.mockImplementationOnce(async input => {
      await new Promise<void>(resolve => { releaseIntent = resolve; });
      return { ...input, id: 'waiting-intent' };
    });
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => formulaResponse([{ value: 'price', text: 'Base Price' }])));
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(SAVED_SEARCH_URL);
    await entry.onPageLoad?.({ url: SAVED_SEARCH_URL });
    const field = mountResults('{pr');
    const anchor = mountNativeSearchHeader();
    focus(field);
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{price}'));
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(audit.begin).toHaveBeenCalledTimes(1));
    invalidateNativeSearchHeader(anchor, change);
    releaseIntent();
    await vi.waitFor(() => expect(audit.complete).toHaveBeenCalledTimes(1));
    expect(field.value).toBe('{pr');
    expect([field.selectionStart, field.selectionEnd]).toEqual([3, 3]);
  });

  it.each([
    ['price', '{pr'],
    ['cseg_paactivitycode', '{cseg'],
    ['systemnotes.date', '{systemnotes'],
  ])('inserts one request-acquired %s token through the real audited Results boundary', async (token, draft) => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('formulajoin=SN')
      ? formulaResponse([{ value: 'systemnotes.date', text: 'Date' }], false)
      : formulaResponse([{ value: 'price', text: 'Base Price' }, { value: 'cseg_paactivitycode', text: 'Activity' }, { value: '_SN', text: 'System Notes Fields...' }]));
    vi.stubGlobal('fetch', fetcher);
    await entry.onPageLoad?.({ url: SEARCH_URL });
    const field = mountResults(draft);
    focus(field);
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain(`{${token}}`));
    const row = [...document.getElementById(DROPDOWN)!.children].find(node => node.textContent?.includes(`{${token}}`))!;
    row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(field.value).toBe(`{${token}}`));
    expect([field.selectionStart, field.selectionEnd]).toEqual([token.length + 2, token.length + 2]);
    expect(audit.begin).toHaveBeenCalledTimes(1);
    expect(audit.complete).toHaveBeenCalledTimes(1);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(audit.begin).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls.filter(([url]) => String(url).includes('formulajoin=SN'))).toHaveLength(1);
  });

  it('coalesces unchanged Results events and aborts the prior base request before a changed draft refetches', async () => {
    let releaseFirst!: (response: Response) => void;
    const firstResponse = new Promise<Response>(resolve => { releaseFirst = resolve; });
    const fetcher = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => fetcher.mock.calls.length === 1
      ? firstResponse
      : Promise.resolve(formulaResponse([{ value: 'price', text: 'Base Price' }])));
    vi.stubGlobal('fetch', fetcher);
    await entry.onPageLoad?.({ url: SEARCH_URL });
    const field = mountResults('{p');
    focus(field);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const firstSignal = requestSignal(fetcher.mock.calls[0][1]);

    focus(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(fetcher).toHaveBeenCalledTimes(1);

    field.value = '{pr';
    field.setSelectionRange(3, 3);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(firstSignal.aborted).toBe(true);
    releaseFirst(formulaResponse([{ value: 'price', text: 'Base Price' }]));
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{price}'));
  });

  it('reuses an adopted Results DTO across query and caret edits without refetching', async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => formulaResponse([
      { value: 'price', text: 'Base Price' },
      { value: 'cseg_paactivitycode', text: 'Activity' },
    ]));
    vi.stubGlobal('fetch', fetcher);
    await entry.onPageLoad?.({ url: SEARCH_URL });
    const field = mountResults('{p');
    focus(field);
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{price}'));
    expect(fetcher).toHaveBeenCalledTimes(1);

    field.value = '{cseg';
    field.setSelectionRange(5, 5);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{cseg_paactivitycode}'));
    expect(document.getElementById(DROPDOWN)?.textContent).not.toContain('{price}');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('aborts a pending Results request on disable and does not retain stale listeners through re-enable', async () => {
    let releaseFirst!: (response: Response) => void;
    let releaseSecond!: (response: Response) => void;
    const firstResponse = new Promise<Response>(resolve => { releaseFirst = resolve; });
    const secondResponse = new Promise<Response>(resolve => { releaseSecond = resolve; });
    const fetcher = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => {
      if (fetcher.mock.calls.length === 1) return firstResponse;
      if (fetcher.mock.calls.length === 2) return secondResponse;
      return Promise.resolve(formulaResponse([{ value: 'price', text: 'Base Price' }]));
    });
    vi.stubGlobal('fetch', fetcher);
    const field = mountResults('{p');
    const firstLoad = entry.onPageLoad?.({ url: SEARCH_URL });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const firstSignal = requestSignal(fetcher.mock.calls[0][1]);

    field.setSelectionRange(1, 1);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    expect(firstSignal.aborted).toBe(true);
    const secondSignal = requestSignal(fetcher.mock.calls[1][1]);

    await entry.onDisable?.();
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(secondSignal.aborted).toBe(true);
    releaseFirst(formulaResponse([{ value: 'price', text: 'Base Price' }]));
    releaseSecond(formulaResponse([{ value: 'price', text: 'Base Price' }]));
    await firstLoad;
    await Promise.resolve();
    expect(document.getElementById(DROPDOWN)).toBeNull();

    await entry.onPageLoad?.({ url: SEARCH_URL });
    focus(field);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(document.getElementById(DROPDOWN)?.textContent).toContain('{price}'));
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(document.querySelectorAll(`#${DROPDOWN}`)).toHaveLength(1);
  });
  it('discovers a Formula field and its exact-token catalogue mounted after page load on focus', async () => {
    await entry.onPageLoad?.({ url: SEARCH_URL });
    const field = mountLegacy();
    focus(field);
    expect(document.getElementById(DROPDOWN)?.textContent).toContain('{Account.BALANCE}');
  });

  it('discovers a replaced Formula input through delegated input rather than a detached listener', async () => {
    mountLegacy();
    await entry.onPageLoad?.({ url: SEARCH_URL });
    const replacement = mountLegacy();
    replacement.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)?.textContent).toContain('{Account.BALANCE}');
    await entry.onDisable?.();
    replacement.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeNull();
  });

  it('reports Results catalogue unavailable without deriving Formula tokens from rffield IDs', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html><body>unavailable</body></html>', {
      headers: { 'content-type': 'text/html', 'content-length': '37' },
    })));
    await entry.onPageLoad?.({ url: SEARCH_URL });
    document.body.innerHTML = '<form id="returnfields_form"><div id="returnfields_splits"><table><tbody><tr><td><input id="rfformula" name="rfformula" value="{Acc"></td></tr></tbody></table><div class="ns-dropdown" data-name="rffield"></div></div></form>';
    document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = JSON.stringify([
      { value: 'Account_BALANCE', text: 'Balance' },
      { value: 'SN_SystemNote_DATE', text: 'System Note Date' },
    ]);
    const field = document.querySelector<HTMLInputElement>('#rfformula')!;
    field.setSelectionRange(4, 4);
    focus(field);
    await vi.waitFor(() => expect(document.getElementById(STATUS)?.textContent).toMatch(/catalogue.*unavailable/i));
    expect(document.getElementById(DROPDOWN)).toBeNull();
    expect(field.value).toBe('{Acc');
  });

  it('keeps native Results rows and ids intact while unavailable feedback is mounted and cleaned', async () => {
    const previousField = mountLegacy();
    document.querySelector('.ns-dropdown')!.remove();
    await entry.onPageLoad?.({ url: SEARCH_URL });
    expect(document.getElementById(STATUS)?.tagName).toBe('TR');
    previousField.remove();
    document.body.insertAdjacentHTML('beforeend', '<form id="returnfields_form"><div id="returnfields_splits"><table><tbody><tr id="returnfields_row0"><td>Existing column</td></tr><tr id="returnfields_row1"><td><input id="rfformula" name="rfformula" value="{Acc"></td></tr></tbody></table></div></form>');
    const machine = document.getElementById('returnfields_splits')!;
    const nativeMarkup = machine.innerHTML;
    focus(document.querySelector<HTMLInputElement>('#rfformula')!);
    expect(document.getElementById(STATUS)).toBeTruthy();
    expect(document.getElementById(STATUS)?.closest('#returnfields_splits')).toBeNull();
    expect(machine.querySelectorAll('tr')).toHaveLength(2);
    expect([...machine.querySelectorAll('tr')].map(row => row.id)).toEqual(['returnfields_row0', 'returnfields_row1']);
    expect(machine.innerHTML).toBe(nativeMarkup);
    await entry.onDisable?.();
    expect(document.getElementById(STATUS)).toBeNull();
    expect(machine.innerHTML).toBe(nativeMarkup);
  });

  it('refuses ambiguous historical Formula catalogues instead of choosing the first', async () => {
    const field = mountLegacy();
    document.body.append(document.querySelector('.ns-dropdown')!.cloneNode(true));
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeNull();
    expect(document.getElementById(STATUS)?.textContent).toMatch(/catalogue.*unavailable/i);
  });

  it('replaces unavailable feedback when the attested catalogue arrives after the native Formula editor', async () => {
    const field = mountLegacy();
    const source = document.querySelector('.ns-dropdown')!;
    source.remove();
    await entry.onPageLoad?.({ url: SEARCH_URL });
    focus(field);
    expect(document.getElementById(STATUS)?.textContent).toMatch(/catalogue.*unavailable/i);
    document.body.append(source);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)?.textContent).toContain('{Account.BALANCE}');
    expect(document.getElementById(STATUS)).toBeNull();
  });

  it('closes suggestions when focus leaves the Formula editor', async () => {
    const field = mountLegacy();
    const other = document.createElement('input');
    document.body.append(other);
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeTruthy();
    focus(other);
    expect(document.getElementById(DROPDOWN)).toBeNull();
  });

  it('does not reopen a dismissed menu after pending historical join loading finishes', async () => {
    const field = mountLegacy('{');
    document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = JSON.stringify([
      { value: 'tranid', text: 'Document Number' }, { value: '_entity', text: 'Entity join' },
    ]);
    let resolveResponse!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { resolveResponse = resolve; })));
    const loading = entry.onPageLoad?.({ url: SEARCH_URL });
    focus(field);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    resolveResponse(new Response('<div class="ns-dropdown" data-name="field" data-options=\'[{"value":"Entity.ID","text":"Entity ID"}]\'></div>'));
    await loading;
    await Promise.resolve();
    expect(document.getElementById(DROPDOWN)).toBeNull();
  });

  it('removes each closed dropdown listener so detached suggestions cannot change the selection', async () => {
    const field = mountLegacy();
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    const oldRow = document.getElementById(DROPDOWN)!.firstElementChild!;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    oldRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(field.selectionStart).toBe(4);
    expect(field.selectionEnd).toBe(4);
  });

  it.each(['value', 'selection', 'cell', 'form', 'identity', 'name', 'url', 'catalogue', 'duplicate-catalogue', 'target'] as const)(
    'blocks a rendered suggestion when its %s changes before selection', async change => {
      const field = mountLegacy();
      await entry.onPageLoad?.({ url: SEARCH_URL });
      field.dispatchEvent(new Event('input', { bubbles: true }));
      const row = document.getElementById(DROPDOWN)!.firstElementChild!;
      if (change === 'value') field.value = 'new draft';
      if (change === 'selection') field.setSelectionRange(1, 1);
      if (change === 'cell') {
        const cell = document.createElement('td');
        field.closest('tr')!.append(cell);
        cell.append(field);
      }
      if (change === 'form') {
        const form = document.createElement('form');
        form.id = 'new-owner';
        document.body.append(form);
        field.setAttribute('form', form.id);
      }
      if (change === 'identity') field.id = 'memo';
      if (change === 'name') field.name = 'another-formula';
      if (change === 'url') history.replaceState(null, '', `${SEARCH_URL}&id=99`);
      if (change === 'catalogue') document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = '[]';
      if (change === 'duplicate-catalogue') document.body.append(document.querySelector('.ns-dropdown')!.cloneNode(true));
      if (change === 'target') {
        const replacement = field.cloneNode() as HTMLTextAreaElement;
        replacement.value = 'replacement';
        field.replaceWith(replacement);
      }
      const value = field.value;
      const selection = [field.selectionStart, field.selectionEnd];
      row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await Promise.resolve();
      expect(field.value).toBe(value);
      expect([field.selectionStart, field.selectionEnd]).toEqual(selection);
      expect(document.getElementById(DROPDOWN)).toBeNull();
      expect(document.getElementById(STATUS)).toBeNull();
      expect(audit.begin).not.toHaveBeenCalled();
    },
  );

  it('keeps selection untouched while durable intent waits and inserts the exact original token', async () => {
    const field = mountLegacy('NVL({Acc');
    let release!: () => void;
    audit.begin.mockImplementationOnce(async input => {
      await new Promise<void>(resolve => { release = resolve; });
      return { ...input, id: 'waiting-intent' };
    });
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(field.value).toBe('NVL({Acc');
    expect([field.selectionStart, field.selectionEnd]).toEqual([8, 8]);
    release();
    await vi.waitFor(() => expect(field.value).toBe('NVL({Account.BALANCE}'));
    expect([field.selectionStart, field.selectionEnd]).toEqual([21, 21]);
  });

  it('rejects a route change during audit intent even when the lifecycle context URL is cached', async () => {
    const field = mountLegacy();
    let release!: () => void;
    audit.begin.mockImplementationOnce(async input => {
      await new Promise<void>(resolve => { release = resolve; });
      return { ...input, id: 'waiting-intent' };
    });
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    history.replaceState(null, '', `${SEARCH_URL}&id=other`);
    release();
    await vi.waitFor(() => expect(audit.complete).toHaveBeenCalled());
    expect(field.value).toBe('{Acc');
    expect([field.selectionStart, field.selectionEnd]).toEqual([4, 4]);
    expect(document.getElementById(STATUS)?.textContent).not.toContain('inserted into the active');
  });

  it('locks subsequent insertions in this page session after a pending terminal audit', async () => {
    const field = mountLegacy();
    audit.complete.mockRejectedValueOnce(new Error('Local audit storage unavailable'));
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(document.getElementById(STATUS)?.textContent).toContain('audit is pending'));
    field.value = '{Acc';
    field.setSelectionRange(4, 4);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeNull();
    expect(audit.begin).toHaveBeenCalledTimes(1);
  });

  it('shows review and locks the generation after native input changes the captured form owner', async () => {
    const field = mountLegacy();
    const form = document.createElement('form');
    form.id = 'new-native-owner';
    document.body.append(form);
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.addEventListener('input', () => field.setAttribute('form', form.id), { once: true });
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(audit.complete).toHaveBeenCalled());
    expect(document.getElementById(STATUS)?.textContent).toContain('requires review');
    expect(field.value).toBe('{Account.BALANCE}');
    field.removeAttribute('form');
    field.value = '{Acc';
    field.setSelectionRange(4, 4);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeNull();
    expect(audit.begin).toHaveBeenCalledTimes(1);
  });

  it('shows review and locks the generation if the draft changes during terminal audit storage', async () => {
    const field = mountLegacy();
    let release!: () => void;
    audit.complete.mockImplementationOnce(async (intent, outcome) => {
      await new Promise<void>(resolve => { release = resolve; });
      return { ...intent, ...outcome };
    });
    await entry.onPageLoad?.({ url: SEARCH_URL });
    field.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById(DROPDOWN)!.firstElementChild!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await vi.waitFor(() => expect(audit.complete).toHaveBeenCalled());
    field.value = '{Acc';
    field.setSelectionRange(4, 4);
    release();
    await vi.waitFor(() => expect(document.getElementById(STATUS)?.textContent).toContain('requires review'));
    field.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.getElementById(DROPDOWN)).toBeNull();
    expect(audit.begin).toHaveBeenCalledTimes(1);
  });
});
