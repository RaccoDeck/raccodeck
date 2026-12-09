// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildResultsFormulaCatalogueUrl,
  buildResultsFormulaJoinUrl,
  isResultsFormulaContextCurrent,
  parseFormulaJoinCatalogueDocument,
  parseResultsFormulaCatalogueDocument,
  resolveResultsFormulaContext,
} from '../src/modules/search-formula-autocomplete/formula-catalogue';
import entry from '../src/modules/search-formula-autocomplete/module.entry';

const PAGE = 'https://example.app.netsuite.com/app/common/search/search.nl?searchtype=Item';
const ID_ONLY_PAGE = 'https://example.app.netsuite.com/app/common/search/search.nl?id=796&e=T&cu=T&whence=';

afterEach(async () => {
  await entry.onDisable?.();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.head.querySelectorAll('base').forEach(base => base.remove());
});

function nativeDocument(options: unknown): Document {
  document.body.innerHTML = `<form><textarea id="formula" name="formula">1</textarea><div class="ns-dropdown" data-name="field"></div></form>`;
  document.querySelector<HTMLElement>('.ns-dropdown')!.dataset.options = JSON.stringify(options);
  return document;
}

function nativeSearchHeader(href = '/app/common/search/search.nl?searchtype=Transaction&Transaction_TYPE=SalesOrd', attributes = ''): void {
  document.body.insertAdjacentHTML('beforeend', `<div class="uir-page-title-firstline uir-page-title-firstline-record"><div class="page-title-menu noprint page-title-menu-context"><ul class="ns-menu"><li class="ns-menuitem"><a ${attributes} href="${href}">Search</a></li></ul></div></div>`);
}

function nativeHeaderSibling(): HTMLAnchorElement {
  document.querySelector('.ns-menu')!.insertAdjacentHTML('beforeend', '<li class="ns-menuitem"><a href="/app/common/custom/custom.nl">Customize</a></li>');
  return document.querySelector<HTMLAnchorElement>('.ns-menuitem:last-child a')!;
}

function setDocumentUrl(url: string): void {
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(url);
}

describe('Results Formula catalogue acquisition contract', () => {
  it('builds the fixed base request solely from one public URL searchtype', () => {
    expect(buildResultsFormulaCatalogueUrl(PAGE)).toBe(
      'https://example.app.netsuite.com/app/common/search/search.nl?formula=1&mach=returnfields&searchtype=Item&ifrmcntnr=T',
    );
    expect(buildResultsFormulaCatalogueUrl('https://example.app.netsuite.com/app/common/search/search.nl')).toBeUndefined();
    expect(buildResultsFormulaCatalogueUrl(`${PAGE}&searchtype=Account`)).toBeUndefined();
  });

  it('builds only the attested child request from a native underscore group', () => {
    expect(buildResultsFormulaJoinUrl(PAGE, '_SN')).toBe(
      'https://example.app.netsuite.com/app/common/search/search.nl?formulajoin=SN&filterformula=F&field=formula&useids=F&searchtype=Item&ifrmcntnr=T',
    );
    expect(buildResultsFormulaJoinUrl(PAGE, 'SN')).toBeUndefined();
    expect(buildResultsFormulaJoinUrl(PAGE, '_SN&formula=private')).toBeUndefined();
  });

  it('resolves an id-only Saved Search only from its unique visible native header anchor', () => {
    setDocumentUrl(ID_ONLY_PAGE);
    nativeSearchHeader();
    expect(resolveResultsFormulaContext(ID_ONLY_PAGE, document)).toMatchObject({
      origin: 'https://example.app.netsuite.com', searchType: 'Transaction',
    });
  });

  it('keeps a qualifying Search source unique when the native header has an ordinary sibling', () => {
    setDocumentUrl(ID_ONLY_PAGE);
    nativeSearchHeader();
    nativeHeaderSibling();
    expect(resolveResultsFormulaContext(ID_ONLY_PAGE, document)).toMatchObject({ searchType: 'Transaction' });
  });

  it('keeps a qualifying Search source current when an ordinary native sibling changes', () => {
    setDocumentUrl(ID_ONLY_PAGE);
    nativeSearchHeader();
    const sibling = nativeHeaderSibling();
    const context = resolveResultsFormulaContext(ID_ONLY_PAGE, document);
    sibling.href = '/app/common/custom/customrecord.nl';
    expect(isResultsFormulaContextCurrent(context!, ID_ONLY_PAGE, document)).toBe(true);
  });

  it('refuses a header with zero qualifying Search sources', () => {
    setDocumentUrl(ID_ONLY_PAGE);
    nativeSearchHeader('/app/common/custom/custom.nl');
    expect(resolveResultsFormulaContext(ID_ONLY_PAGE, document)).toBeUndefined();
  });

  it('retires a relative Search source when the document base URI changes', () => {
    setDocumentUrl(ID_ONLY_PAGE);
    nativeSearchHeader('search.nl?searchtype=Transaction&Transaction_TYPE=SalesOrd');
    const context = resolveResultsFormulaContext(ID_ONLY_PAGE, document);
    expect(context).toBeDefined();
    document.head.insertAdjacentHTML('beforeend', '<base href="https://example.app.netsuite.com/app/common/custom/">');
    expect(isResultsFormulaContextCurrent(context!, ID_ONLY_PAGE, document)).toBe(false);
  });

  it.each([
    ['conflicting explicit URL type', PAGE, '/app/common/search/search.nl?searchtype=Transaction&Transaction_TYPE=SalesOrd', ''],
    ['duplicate anchors', ID_ONLY_PAGE, '/app/common/search/search.nl?searchtype=Transaction', ''],
    ['hidden anchor', ID_ONLY_PAGE, '/app/common/search/search.nl?searchtype=Transaction', 'hidden'],
    ['owned anchor', ID_ONLY_PAGE, '/app/common/search/search.nl?searchtype=Transaction', 'data-nsp-injected'],
    ['foreign anchor', ID_ONLY_PAGE, 'https://other.app.netsuite.com/app/common/search/search.nl?searchtype=Transaction', ''],
    ['duplicate anchor searchtype', ID_ONLY_PAGE, '/app/common/search/search.nl?searchtype=Transaction&searchtype=Item', ''],
    ['duplicate page URL searchtype', `${ID_ONLY_PAGE}&searchtype=Transaction&searchtype=Item`, '/app/common/search/search.nl?searchtype=Transaction', ''],
  ])('refuses %s as native header context', (_name, pageUrl, href, attributes) => {
    setDocumentUrl(pageUrl);
    nativeSearchHeader(href, attributes);
    if (_name === 'duplicate anchors') nativeSearchHeader(href, attributes);
    expect(resolveResultsFormulaContext(pageUrl, document)).toBeUndefined();
  });

  it('keeps exact direct tokens, records native groups, and excludes the empty placeholder', () => {
    const result = parseResultsFormulaCatalogueDocument(nativeDocument([
      { value: '', text: '' },
      { value: 'price', text: 'Base Price' },
      { value: 'cseg_paactivitycode', text: 'Activity Code Custom' },
      { value: '_SN', text: 'System Notes Fields...' },
    ]));
    expect(result?.options.map(option => option.value)).toEqual(['price', 'cseg_paactivitycode']);
    expect(result?.groups.map(option => option.value)).toEqual(['_SN']);
  });

  it('rejects ambiguous or extension-owned response markup', () => {
    const ambiguous = nativeDocument([{ value: 'price', text: 'Base Price' }]);
    ambiguous.body.insertAdjacentHTML('beforeend', '<div class="ns-dropdown" data-name="field" data-options="[]"></div>');
    expect(parseResultsFormulaCatalogueDocument(ambiguous)).toBeUndefined();
    const owned = nativeDocument([{ value: 'price', text: 'Base Price' }]);
    owned.querySelector('.ns-dropdown')!.setAttribute('data-nsp-injected', '');
    expect(parseResultsFormulaCatalogueDocument(owned)).toBeUndefined();
  });

  it('accepts a native child catalogue without the base Formula textarea', () => {
    document.body.innerHTML = '<form><input id="inpt_field_2"><div class="ns-dropdown" data-name="field" data-options="[{&quot;value&quot;:&quot;systemnotes.date&quot;,&quot;text&quot;:&quot;Date&quot;}]"></div><button>Cancel</button></form>';
    expect(parseFormulaJoinCatalogueDocument(document)?.options.map(option => option.value)).toEqual(['systemnotes.date']);
    expect(parseResultsFormulaCatalogueDocument(document)).toBeUndefined();
  });

  it('acquires proven Results tokens from the fixed native request after late mount', async () => {
    (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(PAGE);
    const fetcher = vi.fn(async () => new Response(`
      <form><textarea id="formula" name="formula">1</textarea>
      <div class="ns-dropdown" data-name="field" data-options='[
        {"value":"","text":""},
        {"value":"price","text":"Base Price"},
        {"value":"cseg_paactivitycode","text":"Activity Code Custom"},
        {"value":"_SN","text":"System Notes Fields..."}
      ]'></div></form>`, { headers: { 'content-type': 'text/html', 'content-length': '400' } }));
    vi.stubGlobal('fetch', fetcher);
    await entry.onPageLoad?.({ url: PAGE });
    document.body.innerHTML = '<form id="returnfields_form"><div id="returnfields_splits"><table><tbody><tr><td><input id="rfformula" name="rfformula" value="{"></td></tr></tbody></table></div></form>';
    const field = document.querySelector<HTMLInputElement>('#rfformula')!;
    field.setSelectionRange(1, 1);
    field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    await vi.waitFor(() => expect(document.getElementById('nsp-formula-autocomplete-dropdown')?.textContent).toContain('{price}'));
    expect(document.getElementById('nsp-formula-autocomplete-dropdown')?.textContent).toContain('{cseg_paactivitycode}');
    expect(document.getElementById('nsp-formula-autocomplete-dropdown')?.textContent).not.toContain('{_SN}');
    expect(fetcher).toHaveBeenCalledWith(
      'https://example.app.netsuite.com/app/common/search/search.nl?formula=1&mach=returnfields&searchtype=Item&ifrmcntnr=T',
      expect.objectContaining({ credentials: 'same-origin', method: 'GET', redirect: 'error' }),
    );
  });
});
